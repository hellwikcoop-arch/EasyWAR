//! Вузол EasyWAR Relay (E8, обмін між містами, етап 2б; рішення JE від 30.10.2026 09:30Z і
//! 09:47Z): стан сервера для кількох колективів без мережі. HTTP — у `pair_relay.rs`.
//!
//! - Вузол обслуговує лише колективи зі списку оператора: відбиток колективу й відбиток
//!   учасника-засновника (як у вікні «Колективи»: `XXXXX-XXXXX/YYYYY-YYYYY`). Сторонні не
//!   можуть зберігати на ньому пакети.
//! - Журнал складу вузлу приносить учасник. Вузол перевіряє кожен запис сам: перший журнал —
//!   лише від засновника, наступні — лише від чинного учасника з дійсним пристроєм і лише як
//!   продовження вже відомого журналу (розбіжність відхиляється, нічого не змінюючи).
//! - Пакети — запечатані конверти [`EnvelopeV1`](super::envelope). Ключів епох на вузлі немає,
//!   тож вміст він не читає; квитанцію `STORED` підписує ключ вузла, що зберігається в теці
//!   даних і переживає перезапуск.
//! - Квота й строк зберігання — з [`Mailbox`](super::relay::Mailbox): ≤ 100 МБ, ≤ 7 діб
//!   ([`RELAY_MAX_TTL_SECONDS`](super::store::RELAY_MAX_TTL_SECONDS)).
//! - Де лежить стан — вирішує [`NodeStore`]: тека даних ([`FileNodeStore`], `--relay-server`)
//!   або сховище Durable Object (один об'єкт — один колектив, [`RelayNode::with_store`]).

use std::collections::HashMap;
#[cfg(feature = "fs")]
use std::path::Path;

use super::epoch::CollectiveId;
use super::identity::{DeviceIdentity, MemberId};
use super::relay::{Mailbox, MailboxError, MAX_ENVELOPE_BYTES};
use super::relay_auth::{
    AckRequest, AuthenticatedRelay, FetchRequest, JournalRequest, PutRequest, RelayDenied,
    RelayError,
};
use super::replay::{InMemoryMembership, MembershipRecord, MembershipView};
#[cfg(feature = "fs")]
use super::store::FileNodeStore;
#[cfg(feature = "fs")]
use super::store::RELAY_MAX_TTL_SECONDS;
use super::store::{MailboxLimits, NodeStore};
use super::{ID_LEN, KEY_LEN};
use crate::fingerprint;

/// Колектив, який оператор дозволив обслуговувати. Відбитки — як [`fingerprint`] (10
/// символів base32, без роздільника), щоб порівнюватись із обчисленими.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct HostedCollective {
    pub collective: String,
    pub founder: String,
}

impl HostedCollective {
    /// Розбір `XXXXX-XXXXX/YYYYY-YYYYY` (регістр не важливий; роздільник `-` можна
    /// пропустити — вікно «Колективи» показує відбиток без нього).
    pub fn parse(text: &str) -> Result<Self, String> {
        let canonical = |part: &str| {
            let part = match part.len() {
                11 if part.as_bytes()[5] == b'-' => format!("{}{}", &part[..5], &part[6..]),
                10 => part.to_owned(),
                _ => return None,
            };
            part.bytes()
                .all(|b| matches!(b, b'A'..=b'Z' | b'2'..=b'7'))
                .then_some(part)
        };
        let upper = text.trim().to_ascii_uppercase();
        let parsed = upper
            .split_once('/')
            .and_then(|(collective, founder)| Some((canonical(collective)?, canonical(founder)?)));
        match parsed {
            Some((collective, founder)) => Ok(Self {
                collective,
                founder,
            }),
            _ => Err(format!(
                "«{text}» — очікується відбиток колективу й засновника: XXXXX-XXXXX/YYYYY-YYYYY"
            )),
        }
    }
}

/// Що вузол обслуговує: будь-який колектив («відкритий режим», значення `*`) або лише
/// колективи зі списку оператора. У обох режимах перший журнал колективу приймається лише від
/// його засновника (першого `Join`).
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum HostedPolicy {
    Any,
    Listed(Vec<HostedCollective>),
}

impl From<Vec<HostedCollective>> for HostedPolicy {
    fn from(list: Vec<HostedCollective>) -> Self {
        Self::Listed(list)
    }
}

impl HostedPolicy {
    /// Текст `RELAY_COLLECTIVES`: рівно `*` (після trim) — відкритий режим; інакше рядки
    /// `XXXXX-XXXXX/YYYYY-YYYYY` через кому чи перенесення; порожньо — нікого. Зірочку зі
    /// списком не змішують.
    pub fn parse(text: &str) -> Result<Self, String> {
        if text.trim() == "*" {
            return Ok(Self::Any);
        }
        let lines = || {
            text.split([',', '\n', '\r'])
                .map(str::trim)
                .filter(|line| !line.is_empty())
        };
        if lines().any(|line| line.contains('*')) {
            return Err(
                "«*» (відкритий режим) не можна поєднувати зі списком колективів".to_owned(),
            );
        }
        lines()
            .map(HostedCollective::parse)
            .collect::<Result<_, _>>()
            .map(Self::Listed)
    }

    /// Чи є колектив у списку (за відбитком); відкритий режим не відсікає нікого.
    pub fn lists_collective(&self, collective: &str) -> bool {
        match self {
            Self::Any => true,
            Self::Listed(list) => list.iter().any(|entry| entry.collective == collective),
        }
    }

    fn allows(&self, collective: &str, founder: &str) -> bool {
        match self {
            Self::Any => true,
            Self::Listed(list) => list
                .iter()
                .any(|entry| entry.collective == collective && entry.founder == founder),
        }
    }
}

/// Відмова вузла. Код іде в тілі відповіді, текст — для користувача.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum NodeDenied {
    /// Колективу немає в списку оператора або вузол ще не має його журналу.
    NotHosted,
    /// Запит не розбирається.
    Malformed,
    /// Перевірка запиту не пройдена.
    Relay(RelayDenied),
    /// Запис журналу недійсний.
    JournalInvalid,
    /// Журнал не продовжує відомий вузлу.
    JournalDiverged,
    /// Перший журнал приніс не засновник або засновник не той, що в списку оператора.
    NotFounder,
    /// Квота вузла вичерпана.
    Capacity,
    /// Строк зберігання поза межами.
    InvalidExpiry,
    /// Під тим самим номером уже інший пакет.
    ConflictingEnvelope,
    /// Помилка диска на вузлі.
    Storage,
    /// У журналі є імена учасників (`SetName`): на вузол вони не потрапляють (рішення 3,
    /// 05.12.2026 — на ретрансляторі лише шифротекст і мінімум службових полів).
    NamesRefused,
}

const RELAY_CODES: [(RelayDenied, &str); 12] = [
    (RelayDenied::Stale, "stale"),
    (RelayDenied::BadSignature, "bad-signature"),
    (RelayDenied::Replay, "replay"),
    (RelayDenied::Busy, "busy"),
    (RelayDenied::MemberRevoked, "member-revoked"),
    (RelayDenied::DeviceNotValid, "device-not-valid"),
    (RelayDenied::ScopeForbidden, "scope-forbidden"),
    (RelayDenied::WrongCollective, "wrong-collective"),
    (RelayDenied::InvalidEnvelope, "invalid-envelope"),
    (RelayDenied::BadLimit, "bad-limit"),
    (RelayDenied::UntrustedRelay, "untrusted-relay"),
    (RelayDenied::ReceiptMismatch, "receipt-mismatch"),
];

const NODE_CODES: [(NodeDenied, &str); 10] = [
    (NodeDenied::NotHosted, "not-hosted"),
    (NodeDenied::Malformed, "bad-request"),
    (NodeDenied::JournalInvalid, "journal-invalid"),
    (NodeDenied::JournalDiverged, "journal-diverged"),
    (NodeDenied::NotFounder, "not-founder"),
    (NodeDenied::Capacity, "capacity"),
    (NodeDenied::InvalidExpiry, "invalid-expiry"),
    (NodeDenied::ConflictingEnvelope, "conflicting-envelope"),
    (NodeDenied::Storage, "storage"),
    (NodeDenied::NamesRefused, "names-refused"),
];

impl NodeDenied {
    pub fn code(self) -> &'static str {
        if let NodeDenied::Relay(denied) = self {
            return RELAY_CODES
                .iter()
                .find(|(known, _)| *known == denied)
                .map(|(_, code)| *code)
                .unwrap_or("bad-request");
        }
        NODE_CODES
            .iter()
            .find(|(known, _)| *known == self)
            .map(|(_, code)| *code)
            .unwrap_or("bad-request")
    }

    pub fn from_code(code: &str) -> Option<Self> {
        RELAY_CODES
            .iter()
            .find(|(_, known)| *known == code)
            .map(|(denied, _)| NodeDenied::Relay(*denied))
            .or_else(|| {
                NODE_CODES
                    .iter()
                    .find(|(_, known)| *known == code)
                    .map(|(denied, _)| *denied)
            })
    }

    /// HTTP-статус відповіді з цим кодом — однаковий для `--relay-server` і Cloudflare Worker.
    pub fn http_status(self) -> u16 {
        match self {
            NodeDenied::NotHosted => 404,
            NodeDenied::Malformed
            | NodeDenied::JournalInvalid
            | NodeDenied::InvalidExpiry
            | NodeDenied::NamesRefused => 400,
            NodeDenied::JournalDiverged | NodeDenied::ConflictingEnvelope => 409,
            NodeDenied::Capacity => 507,
            NodeDenied::Storage => 500,
            NodeDenied::Relay(RelayDenied::Busy) => 503,
            NodeDenied::Relay(RelayDenied::InvalidEnvelope | RelayDenied::BadLimit) => 400,
            NodeDenied::NotFounder | NodeDenied::Relay(_) => 403,
        }
    }

    pub fn message(self) -> &'static str {
        match self {
            NodeDenied::NotHosted => "вузол не обслуговує цей колектив",
            NodeDenied::Malformed => "вузол не зрозумів запит",
            NodeDenied::Relay(denied) => denied.message(),
            NodeDenied::JournalInvalid => "журнал складу містить недійсний запис",
            NodeDenied::JournalDiverged => "журнал складу розходиться з відомим вузлу",
            NodeDenied::NotFounder => "перший журнал може принести лише засновник колективу",
            NodeDenied::Capacity => "на вузлі закінчилось місце для пакетів",
            NodeDenied::InvalidExpiry => "недійсний строк зберігання пакета",
            NodeDenied::ConflictingEnvelope => "під цим номером на вузлі вже інший пакет",
            NodeDenied::Storage => "помилка диска на вузлі",
            NodeDenied::NamesRefused => "вузол не приймає імен учасників",
        }
    }
}

impl From<RelayDenied> for NodeDenied {
    fn from(denied: RelayDenied) -> Self {
        NodeDenied::Relay(denied)
    }
}

impl From<RelayError> for NodeDenied {
    fn from(error: RelayError) -> Self {
        match error {
            RelayError::Denied(denied) => NodeDenied::Relay(denied),
            RelayError::Mailbox(error) => mailbox_denied(error),
        }
    }
}

pub(crate) fn mailbox_denied(error: MailboxError) -> NodeDenied {
    match error {
        MailboxError::Capacity => NodeDenied::Capacity,
        MailboxError::InvalidExpiry => NodeDenied::InvalidExpiry,
        MailboxError::InvalidEnvelope => NodeDenied::Relay(RelayDenied::InvalidEnvelope),
        MailboxError::ConflictingEnvelope => NodeDenied::ConflictingEnvelope,
        MailboxError::Corrupt | MailboxError::Busy | MailboxError::Io(_) => NodeDenied::Storage,
    }
}

/// Журнал із сирих записів: усі мають застосуватися суцільно від `seq = 1`.
fn rebuild(
    collective_id: CollectiveId,
    records: &[Vec<u8>],
) -> Result<InMemoryMembership, NodeDenied> {
    let mut membership = InMemoryMembership::new(collective_id);
    for (index, bytes) in records.iter().enumerate() {
        let seq = index as u64 + 1;
        let record = MembershipRecord::from_bytes(bytes).map_err(|_| NodeDenied::JournalInvalid)?;
        if membership.apply(seq, record) != Ok(seq) {
            return Err(NodeDenied::JournalInvalid);
        }
    }
    Ok(membership)
}

/// Засновник — учасник першого запису журналу.
fn founder(collective_id: &CollectiveId, membership: &InMemoryMembership) -> Option<MemberId> {
    match membership.records().first()? {
        MembershipRecord::Join(binding) => {
            binding.verify(collective_id).ok().map(|b| b.member_id())
        }
        _ => None,
    }
}

struct Hosted<M: super::store::MailboxStore> {
    records: Vec<Vec<u8>>,
    membership: InMemoryMembership,
    relay: AuthenticatedRelay<M>,
}

/// Стан вузла: ключ, список оператора й колективи, чий журнал уже відомий.
pub struct RelayNode<S: NodeStore> {
    store: S,
    node_secret: [u8; KEY_LEN],
    allowed: HostedPolicy,
    limits: MailboxLimits,
    hosted: HashMap<CollectiveId, Hosted<S::Mailbox>>,
}

#[cfg(feature = "fs")]
impl RelayNode<FileNodeStore> {
    /// Відкрити теку даних: ключ вузла (створюється один раз), журнали й черги колективів зі
    /// списку. Журнал колективу, якого вже немає в списку, не завантажується й не видаляється.
    pub fn open(
        dir: impl AsRef<Path>,
        allowed: impl Into<HostedPolicy>,
        capacity_bytes: usize,
    ) -> Result<Self, String> {
        Self::with_store(
            FileNodeStore::open(dir)?,
            allowed,
            MailboxLimits {
                capacity_bytes,
                max_ttl_seconds: Some(RELAY_MAX_TTL_SECONDS),
            },
        )
    }
}

impl<S: NodeStore> RelayNode<S> {
    /// Вузол над сховищем `store`: ключ вузла (створюється один раз), журнали й черги
    /// колективів зі списку. Журнал колективу поза списком не завантажується й не видаляється.
    pub fn with_store(
        mut store: S,
        allowed: impl Into<HostedPolicy>,
        limits: MailboxLimits,
    ) -> Result<Self, String> {
        let node_secret = store.node_secret()?;
        let journals = store.journals()?;
        let mut node = Self {
            store,
            node_secret,
            allowed: allowed.into(),
            limits,
            hosted: HashMap::new(),
        };
        for (collective_id, records) in journals {
            let membership = rebuild(collective_id, &records)
                .map_err(|_| format!("журнал {} недійсний", fingerprint(&collective_id)))?;
            if !node.is_allowed(&collective_id, &membership) {
                continue;
            }
            let relay = node
                .relay_for(&collective_id)
                .map_err(|denied| denied.message().to_owned())?;
            node.hosted.insert(
                collective_id,
                Hosted {
                    records,
                    membership,
                    relay,
                },
            );
        }
        Ok(node)
    }

    /// Відкритий ключ вузла: учасники звіряють його відбиток з оператором і вносять у довірені.
    pub fn node_public(&self) -> [u8; KEY_LEN] {
        DeviceIdentity::from_secret(&self.node_secret).public().0
    }

    /// Скільки колективів вузол уже обслуговує.
    pub fn hosted_len(&self) -> usize {
        self.hosted.len()
    }

    fn is_allowed(&self, collective_id: &CollectiveId, membership: &InMemoryMembership) -> bool {
        let Some(founder) = founder(collective_id, membership) else {
            return false;
        };
        let (collective, founder) = (fingerprint(collective_id), fingerprint(&founder));
        self.allowed.allows(&collective, &founder)
    }

    fn relay_for(
        &mut self,
        collective_id: &CollectiveId,
    ) -> Result<AuthenticatedRelay<S::Mailbox>, NodeDenied> {
        let store = self.store.mailbox(collective_id, self.limits)?;
        let mailbox = Mailbox::new(store, self.limits).map_err(mailbox_denied)?;
        Ok(AuthenticatedRelay::new(
            *collective_id,
            DeviceIdentity::from_secret(&self.node_secret),
            mailbox,
        ))
    }

    /// Прийняти журнал складу. Повертає номер останнього запису, відомого вузлу.
    fn journal(
        &mut self,
        collective_id: CollectiveId,
        request: &JournalRequest,
        now: i64,
    ) -> Result<u64, NodeDenied> {
        // Імена учасників на вузол не приймаються навіть від чинного учасника (рішення 3).
        if request.records.iter().any(|bytes| {
            matches!(
                MembershipRecord::from_bytes(bytes),
                Ok(MembershipRecord::SetName(_))
            )
        }) {
            return Err(NodeDenied::NamesRefused);
        }
        let membership = rebuild(collective_id, &request.records)?;
        if !self.is_allowed(&collective_id, &membership) {
            // Колектив поза списком і чужий засновник — однакова відповідь: вузол не підказує,
            // які колективи він обслуговує.
            return Err(if self.hosted.contains_key(&collective_id) {
                NodeDenied::JournalDiverged
            } else {
                NodeDenied::NotHosted
            });
        }
        if let Some(hosted) = self.hosted.get_mut(&collective_id) {
            let common = hosted.records.len().min(request.records.len());
            if hosted.records[..common] != request.records[..common] {
                return Err(NodeDenied::JournalDiverged);
            }
            // Приносить лише той, хто вже є в журналі вузла.
            hosted.relay.journal(&hosted.membership, request, now)?;
            if request.records.len() <= hosted.records.len() {
                return Ok(hosted.membership.latest_seq());
            }
            self.store.write_journal(&collective_id, &request.records)?;
            let latest = membership.latest_seq();
            let hosted = self
                .hosted
                .get_mut(&collective_id)
                .expect("колектив щойно знайдено");
            hosted.records = request.records.clone();
            hosted.membership = membership;
            return Ok(latest);
        }
        if Some(request.auth.member_id) != founder(&collective_id, &membership) {
            return Err(NodeDenied::NotFounder);
        }
        let mut relay = self.relay_for(&collective_id)?;
        relay.journal(&membership, request, now)?;
        self.store.write_journal(&collective_id, &request.records)?;
        let latest = membership.latest_seq();
        self.hosted.insert(
            collective_id,
            Hosted {
                records: request.records.clone(),
                membership,
                relay,
            },
        );
        Ok(latest)
    }

    /// Вузол у застосунку учасника (обмін у локальній мережі): обслуговувати колектив, чий
    /// журнал складу застосунок уже перевірив і тримає сам. Засновника на цьому вузлі не
    /// чекаємо (застосунок — учасник цього журналу); колектив додається до списку, тож далі
    /// журнал оновлюють лише чинні учасники звичайним `journal`. Імен журнал не містить,
    /// розходження з відомим вузлу — відмова, коротший журнал нічого не змінює.
    pub fn host_verified(
        &mut self,
        collective_id: CollectiveId,
        records: Vec<Vec<u8>>,
    ) -> Result<u64, NodeDenied> {
        if records.iter().any(|bytes| {
            matches!(
                MembershipRecord::from_bytes(bytes),
                Ok(MembershipRecord::SetName(_))
            )
        }) {
            return Err(NodeDenied::NamesRefused);
        }
        let membership = rebuild(collective_id, &records)?;
        let founder = founder(&collective_id, &membership).ok_or(NodeDenied::JournalInvalid)?;
        if let HostedPolicy::Listed(list) = &mut self.allowed {
            let entry = HostedCollective {
                collective: fingerprint(&collective_id),
                founder: fingerprint(&founder),
            };
            if !list.contains(&entry) {
                list.push(entry);
            }
        }
        if let Some(hosted) = self.hosted.get_mut(&collective_id) {
            let common = hosted.records.len().min(records.len());
            if hosted.records[..common] != records[..common] {
                return Err(NodeDenied::JournalDiverged);
            }
            if records.len() > hosted.records.len() {
                self.store.write_journal(&collective_id, &records)?;
                hosted.records = records;
                hosted.membership = membership;
            }
            return Ok(hosted.membership.latest_seq());
        }
        let relay = self.relay_for(&collective_id)?;
        self.store.write_journal(&collective_id, &records)?;
        let latest = membership.latest_seq();
        self.hosted.insert(
            collective_id,
            Hosted {
                records,
                membership,
                relay,
            },
        );
        Ok(latest)
    }

    /// Обробити запит `дія` з тілом `колектив (16) ‖ запит`. `node` — без тіла.
    pub fn handle(&mut self, action: &str, body: &[u8], now: i64) -> Result<Vec<u8>, NodeDenied> {
        if action == "node" {
            return if body.is_empty() {
                Ok(self.node_public().to_vec())
            } else {
                Err(NodeDenied::Malformed)
            };
        }
        if body.len() < ID_LEN {
            return Err(NodeDenied::Malformed);
        }
        let (id, rest) = body.split_at(ID_LEN);
        let collective_id: CollectiveId = id.try_into().expect("довжина перевірена");
        if action == "journal" {
            let request = JournalRequest::from_bytes(rest).map_err(|_| NodeDenied::Malformed)?;
            return self
                .journal(collective_id, &request, now)
                .map(|latest| latest.to_be_bytes().to_vec());
        }
        let hosted = self
            .hosted
            .get_mut(&collective_id)
            .ok_or(NodeDenied::NotHosted)?;
        match action {
            "put" => {
                let request = PutRequest::from_bytes(rest).map_err(|_| NodeDenied::Malformed)?;
                if request.envelope.len() > MAX_ENVELOPE_BYTES {
                    return Err(NodeDenied::Capacity);
                }
                Ok(hosted
                    .relay
                    .put(&hosted.membership, &request, now)?
                    .to_bytes())
            }
            "fetch" => {
                let request = FetchRequest::from_bytes(rest).map_err(|_| NodeDenied::Malformed)?;
                Ok(hosted
                    .relay
                    .fetch(&hosted.membership, &request, now)?
                    .to_bytes())
            }
            "ack" => {
                let request = AckRequest::from_bytes(rest).map_err(|_| NodeDenied::Malformed)?;
                Ok(vec![hosted
                    .relay
                    .ack(&hosted.membership, &request, now)?
                    .code()])
            }
            _ => Err(NodeDenied::Malformed),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::envelope::{sample_payload, seal, EnvelopeHeader};
    use crate::epoch::EpochKey;
    use crate::identity::MemberIdentity;
    use crate::random_array;
    use crate::relay::Page;
    use crate::relay_auth::{member_scope, AckStatus, StoredReceipt};
    use crate::store::RELAY_MAX_TTL_SECONDS;

    const NOW: i64 = 1_761_900_000;

    struct Member {
        identity: MemberIdentity,
        device: DeviceIdentity,
    }

    impl Member {
        fn new() -> Self {
            Self {
                identity: MemberIdentity::generate(),
                device: DeviceIdentity::generate(),
            }
        }

        fn id(&self) -> MemberId {
            self.identity.member_id()
        }
    }

    struct World {
        collective: CollectiveId,
        membership: InMemoryMembership,
        founder: Member,
        bob: Member,
        key: EpochKey,
    }

    impl World {
        /// Засновник і один учасник (синтетичні ключі).
        fn new() -> Self {
            let collective: CollectiveId = random_array();
            let mut membership = InMemoryMembership::new(collective);
            let (founder, bob) = (Member::new(), Member::new());
            for (member, at) in [(&founder, NOW - 20), (&bob, NOW - 10)] {
                membership
                    .join(&member.identity.bind_exchange(collective, at))
                    .unwrap();
                membership
                    .add_device(&member.identity.issue_device(&member.device.public(), at))
                    .unwrap();
            }
            Self {
                collective,
                membership,
                founder,
                bob,
                key: EpochKey::generate(),
            }
        }

        fn allowed(&self) -> HostedCollective {
            HostedCollective {
                collective: fingerprint(&self.collective),
                founder: fingerprint(&self.founder.id()),
            }
        }

        fn records(&self, upto: usize) -> Vec<Vec<u8>> {
            self.membership.records()[..upto]
                .iter()
                .map(MembershipRecord::to_bytes)
                .collect()
        }

        fn body(&self, request: Vec<u8>) -> Vec<u8> {
            [self.collective.as_slice(), &request].concat()
        }

        fn journal(&self, by: &Member, upto: usize) -> Vec<u8> {
            self.body(
                JournalRequest::sign(
                    &self.collective,
                    by.id(),
                    &by.device,
                    self.records(upto),
                    NOW,
                )
                .to_bytes(),
            )
        }

        fn envelope(&self, author: &Member, scope: [u8; ID_LEN]) -> Vec<u8> {
            let mut payload =
                sample_payload(&author.device, author.id(), self.membership.latest_seq());
            payload.op_id = random_array();
            seal(
                &self.key,
                EnvelopeHeader::new(self.collective, 0, scope),
                &payload.sign(&author.device),
            )
            .to_bytes()
        }
    }

    fn limits() -> MailboxLimits {
        MailboxLimits {
            capacity_bytes: 1 << 20,
            max_ttl_seconds: Some(RELAY_MAX_TTL_SECONDS),
        }
    }

    fn node<S: NodeStore>(make: &impl Fn() -> S, world: &World) -> RelayNode<S> {
        RelayNode::with_store(make(), vec![world.allowed()], limits()).unwrap()
    }

    /// Логіка вузла однакова над сховищем у пам'яті й у теці даних. «Перезапуск» — новий
    /// вузол над тим самим сховищем (клон пам'яті ділить стан; тека та сама).
    mod node_logic_is_the_same_on_memory_and_file_store {
        macro_rules! on_both_stores {
            ($($scenario:ident),* $(,)?) => {
                mod memory {
                    $(
                        #[test]
                        fn $scenario() {
                            let store = crate::store::MemoryNodeStore::new();
                            super::super::$scenario(move || store.clone());
                        }
                    )*
                }
                #[cfg(feature = "fs")]
                mod file {
                    $(
                        #[test]
                        fn $scenario() {
                            let dir = tempfile::tempdir().unwrap();
                            super::super::$scenario(|| {
                                crate::store::FileNodeStore::open(dir.path()).unwrap()
                            });
                        }
                    )*
                }
            };
        }

        on_both_stores!(
            founder_journal_then_put_fetch_ack_survive_restart,
            member_app_hosts_verified_journal,
            only_listed_collectives_and_the_founder_start_a_journal,
            journal_grows_only_from_members_and_never_diverges,
            node_keeps_packets_up_to_seven_days,
            journal_with_member_names_is_refused,
            open_mode_accepts_any_founder_journal,
            open_mode_still_refuses_non_founder_first_journal,
        );
    }

    #[test]
    fn every_denial_has_an_error_status() {
        for denied in RELAY_CODES
            .iter()
            .map(|(relay, _)| NodeDenied::Relay(*relay))
            .chain(NODE_CODES.iter().map(|(node, _)| *node))
        {
            assert!((400..600).contains(&denied.http_status()), "{denied:?}");
        }
        assert_eq!(NodeDenied::NotHosted.http_status(), 404);
        assert_eq!(NodeDenied::Capacity.http_status(), 507);
        assert_eq!(NodeDenied::Relay(RelayDenied::Replay).http_status(), 403);
    }

    #[test]
    fn hosted_collective_text_is_validated() {
        assert_eq!(
            HostedCollective::parse(" mzxw6-ytboi/MZXW6-YTBOJ ").unwrap(),
            HostedCollective {
                collective: "MZXW6YTBOI".into(),
                founder: "MZXW6YTBOJ".into(),
            }
        );
        // Відбиток із вікна «Колективи» (без роздільника) дає той самий запис, що й
        // обчислений `fingerprint` — інакше вузол не впізнав би жодного колективу зі списку.
        assert_eq!(
            HostedCollective::parse("MZXW6YTBOI/mzxw6-ytboj").unwrap(),
            HostedCollective::parse("MZXW6-YTBOI/MZXW6-YTBOJ").unwrap()
        );
        assert_eq!(
            HostedCollective::parse("MZXW6-YTBOI/MZXW6-YTBOJ")
                .unwrap()
                .collective,
            fingerprint(b"foobar")
        );
        for bad in [
            "",
            "MZXW6-YTBOI",
            "MZXW-6YTBOI/MZXW6-YTBOJ",
            "MZXW6-YTBO1/MZXW6-YTBOJ",
            "MZXW6YTBOIX/MZXW6-YTBOJ",
            "MZXW6-YTBOI/MZXW6-YTBOJ/X",
        ] {
            assert!(HostedCollective::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn hosted_policy_text_is_validated() {
        assert_eq!(HostedPolicy::parse("*").unwrap(), HostedPolicy::Any);
        assert_eq!(HostedPolicy::parse(" * \n").unwrap(), HostedPolicy::Any);
        assert_eq!(
            HostedPolicy::parse("").unwrap(),
            HostedPolicy::Listed(vec![])
        );
        assert_eq!(
            HostedPolicy::parse("MZXW6-YTBOI/MZXW6-YTBOJ,\n mzxw6ytboa/MZXW6-YTBOB\r\n\n").unwrap(),
            HostedPolicy::Listed(vec![
                HostedCollective::parse("MZXW6-YTBOI/MZXW6-YTBOJ").unwrap(),
                HostedCollective::parse("MZXW6YTBOA/MZXW6YTBOB").unwrap(),
            ])
        );
        for bad in [
            "*,MZXW6-YTBOI/MZXW6-YTBOJ",
            "MZXW6-YTBOI/MZXW6-YTBOJ,*",
            "**",
            "* *",
            "MZXW6-YTBOI/MZXW6-YTBOJ, погано",
        ] {
            assert!(HostedPolicy::parse(bad).is_err(), "{bad}");
        }
    }

    fn open_node<S: NodeStore>(make: &impl Fn() -> S) -> RelayNode<S> {
        RelayNode::with_store(make(), HostedPolicy::Any, limits()).unwrap()
    }

    fn open_mode_accepts_any_founder_journal<S: NodeStore>(make: impl Fn() -> S) {
        // Два колективи, жодного у списку: обидва приймаються, а після «перезапуску» вузол
        // їх знову обслуговує.
        let (one, two) = (World::new(), World::new());
        let mut relay = open_node(&make);
        for world in [&one, &two] {
            assert!(relay
                .handle("journal", &world.journal(&world.founder, 4), NOW)
                .is_ok());
        }
        assert_eq!(relay.hosted_len(), 2);
        drop(relay);
        assert_eq!(open_node(&make).hosted_len(), 2);
        // Порожній список, як і раніше, не обслуговує нікого.
        let mut closed = RelayNode::with_store(make(), Vec::new(), limits()).unwrap();
        assert_eq!(
            closed.handle("journal", &one.journal(&one.founder, 4), NOW),
            Err(NodeDenied::NotHosted)
        );
    }

    fn open_mode_still_refuses_non_founder_first_journal<S: NodeStore>(make: impl Fn() -> S) {
        let world = World::new();
        let mut relay = open_node(&make);
        assert_eq!(
            relay.handle("journal", &world.journal(&world.bob, 4), NOW),
            Err(NodeDenied::NotFounder)
        );
        assert_eq!(relay.hosted_len(), 0);
    }

    /// Вузол у застосунку учасника: журнал дає сам застосунок (без засновника), далі
    /// звичайні put/fetch; коротший журнал нічого не змінює, розходження — відмова.
    fn member_app_hosts_verified_journal<S: NodeStore>(make: impl Fn() -> S) {
        let world = World::new();
        let mut relay = RelayNode::with_store(make(), Vec::new(), limits()).unwrap();
        assert_eq!(
            relay.host_verified(world.collective, world.records(4)),
            Ok(4)
        );
        assert_eq!(
            relay.host_verified(world.collective, world.records(2)),
            Ok(4)
        );
        let scope = member_scope(&world.collective, &world.founder.id());
        let envelope = world.envelope(&world.bob, scope);
        let put = world.body(
            PutRequest::sign(
                &world.collective,
                world.bob.id(),
                &world.bob.device,
                envelope.clone(),
                NOW + 3600,
                NOW,
            )
            .to_bytes(),
        );
        relay.handle("put", &put, NOW).unwrap();
        let fetch = world.body(
            FetchRequest::sign(
                &world.collective,
                world.founder.id(),
                &world.founder.device,
                scope,
                0,
                10,
                NOW + 1,
            )
            .to_bytes(),
        );
        let page = Page::from_bytes(&relay.handle("fetch", &fetch, NOW + 1).unwrap()).unwrap();
        assert_eq!(page.envelopes, vec![envelope]);
        // Чужий журнал із тим самим ідентифікатором не підміняє відомий.
        let other = World::new();
        let foreign: Vec<Vec<u8>> = other.records(4);
        assert_eq!(
            relay.host_verified(world.collective, foreign),
            Err(NodeDenied::JournalInvalid)
        );
        assert_eq!(relay.hosted_len(), 1);
    }

    fn founder_journal_then_put_fetch_ack_survive_restart<S: NodeStore>(make: impl Fn() -> S) {
        let world = World::new();
        let mut relay = node(&make, &world);
        let node_pub = relay.node_public();
        // Поки журналу немає, пакети не приймаються.
        let scope = member_scope(&world.collective, &world.bob.id());
        let envelope = world.envelope(&world.founder, scope);
        let put = world.body(
            PutRequest::sign(
                &world.collective,
                world.founder.id(),
                &world.founder.device,
                envelope.clone(),
                NOW + 3600,
                NOW,
            )
            .to_bytes(),
        );
        assert_eq!(relay.handle("put", &put, NOW), Err(NodeDenied::NotHosted));

        let latest = relay
            .handle("journal", &world.journal(&world.founder, 4), NOW)
            .unwrap();
        assert_eq!(latest, 4u64.to_be_bytes());
        let receipt = StoredReceipt::from_bytes(&relay.handle("put", &put, NOW).unwrap()).unwrap();
        receipt.verify(&node_pub, &envelope).unwrap();
        assert!(!receipt.already_stored);
        drop(relay);

        // Перезапуск: той самий ключ вузла, журнал і пакет на місці.
        let mut relay = node(&make, &world);
        assert_eq!(relay.node_public(), node_pub);
        assert_eq!(relay.hosted_len(), 1);
        assert_eq!(relay.handle("node", b"", NOW).unwrap(), node_pub.to_vec());
        let fetch = world.body(
            FetchRequest::sign(
                &world.collective,
                world.bob.id(),
                &world.bob.device,
                scope,
                0,
                10,
                NOW + 1,
            )
            .to_bytes(),
        );
        let page = Page::from_bytes(&relay.handle("fetch", &fetch, NOW + 1).unwrap()).unwrap();
        assert_eq!(page.envelopes, vec![envelope.clone()]);
        // Засновник чужу адресу не читає.
        let foreign = world.body(
            FetchRequest::sign(
                &world.collective,
                world.founder.id(),
                &world.founder.device,
                scope,
                0,
                10,
                NOW + 1,
            )
            .to_bytes(),
        );
        assert_eq!(
            relay.handle("fetch", &foreign, NOW + 1),
            Err(NodeDenied::Relay(RelayDenied::ScopeForbidden))
        );
        let ack = world.body(
            AckRequest::sign(
                &world.collective,
                world.bob.id(),
                &world.bob.device,
                &envelope,
                NOW + 2,
            )
            .unwrap()
            .to_bytes(),
        );
        let status = relay.handle("ack", &ack, NOW + 2).unwrap();
        assert_eq!(AckStatus::from_code(status[0]), Some(AckStatus::Removed));
        let fetch = world.body(
            FetchRequest::sign(
                &world.collective,
                world.bob.id(),
                &world.bob.device,
                scope,
                0,
                10,
                NOW + 3,
            )
            .to_bytes(),
        );
        let page = Page::from_bytes(&relay.handle("fetch", &fetch, NOW + 3).unwrap()).unwrap();
        assert!(page.envelopes.is_empty());
    }

    fn only_listed_collectives_and_the_founder_start_a_journal<S: NodeStore>(make: impl Fn() -> S) {
        let world = World::new();
        // Колектив поза списком.
        let other = World::new();
        let mut relay = RelayNode::with_store(make(), vec![other.allowed()], limits()).unwrap();
        assert_eq!(
            relay.handle("journal", &world.journal(&world.founder, 4), NOW),
            Err(NodeDenied::NotHosted)
        );
        // У списку той самий колектив, але інший засновник.
        let mut wrong = world.allowed();
        wrong.founder = fingerprint(&world.bob.id());
        let mut relay = RelayNode::with_store(make(), vec![wrong], limits()).unwrap();
        assert_eq!(
            relay.handle("journal", &world.journal(&world.founder, 4), NOW),
            Err(NodeDenied::NotHosted)
        );
        // Перший журнал приносить не засновник.
        let mut relay = node(&make, &world);
        assert_eq!(
            relay.handle("journal", &world.journal(&world.bob, 4), NOW),
            Err(NodeDenied::NotFounder)
        );
        // Сторонній пристрій від імені засновника.
        let stranger = DeviceIdentity::generate();
        let forged = world.body(
            JournalRequest::sign(
                &world.collective,
                world.founder.id(),
                &stranger,
                world.records(4),
                NOW,
            )
            .to_bytes(),
        );
        assert_eq!(
            relay.handle("journal", &forged, NOW),
            Err(NodeDenied::Relay(RelayDenied::DeviceNotValid))
        );
        assert_eq!(relay.hosted_len(), 0);
        assert_eq!(
            relay.handle("journal", b"short", NOW),
            Err(NodeDenied::Malformed)
        );
    }

    fn journal_grows_only_from_members_and_never_diverges<S: NodeStore>(make: impl Fn() -> S) {
        let world = World::new();
        let mut relay = node(&make, &world);
        // Засновник приносить лише себе (2 записи).
        assert_eq!(
            relay
                .handle("journal", &world.journal(&world.founder, 2), NOW)
                .unwrap(),
            2u64.to_be_bytes()
        );
        // Bob ще не в журналі вузла — сам себе не додасть.
        assert_eq!(
            relay.handle("journal", &world.journal(&world.bob, 4), NOW),
            Err(NodeDenied::Relay(RelayDenied::DeviceNotValid))
        );
        // Засновник продовжує журнал.
        assert_eq!(
            relay
                .handle("journal", &world.journal(&world.founder, 4), NOW)
                .unwrap(),
            4u64.to_be_bytes()
        );
        // Коротший журнал від учасника — без змін.
        assert_eq!(
            relay
                .handle("journal", &world.journal(&world.bob, 2), NOW)
                .unwrap(),
            4u64.to_be_bytes()
        );
        // Інша гілка журналу: третій запис — інший учасник.
        let mut fork = InMemoryMembership::new(world.collective);
        for record in &world.membership.records()[..2] {
            let seq = fork.latest_seq() + 1;
            fork.apply(seq, record.clone()).unwrap();
        }
        let carol = Member::new();
        fork.join(&carol.identity.bind_exchange(world.collective, NOW))
            .unwrap();
        let records: Vec<_> = fork
            .records()
            .iter()
            .map(MembershipRecord::to_bytes)
            .collect();
        let diverged = world.body(
            JournalRequest::sign(
                &world.collective,
                world.founder.id(),
                &world.founder.device,
                records,
                NOW,
            )
            .to_bytes(),
        );
        assert_eq!(
            relay.handle("journal", &diverged, NOW),
            Err(NodeDenied::JournalDiverged)
        );
        // Зіпсований запис.
        let mut broken = world.records(4);
        broken[3][5] ^= 1;
        let broken = world.body(
            JournalRequest::sign(
                &world.collective,
                world.founder.id(),
                &world.founder.device,
                broken,
                NOW,
            )
            .to_bytes(),
        );
        assert_eq!(
            relay.handle("journal", &broken, NOW),
            Err(NodeDenied::JournalInvalid)
        );
        drop(relay);
        assert_eq!(node(&make, &world).hosted_len(), 1);
    }

    fn node_keeps_packets_up_to_seven_days<S: NodeStore>(make: impl Fn() -> S) {
        let world = World::new();
        let mut relay = node(&make, &world);
        relay
            .handle("journal", &world.journal(&world.founder, 4), NOW)
            .unwrap();
        let scope = member_scope(&world.collective, &world.bob.id());
        let put = |expires_at: i64| {
            world.body(
                PutRequest::sign(
                    &world.collective,
                    world.founder.id(),
                    &world.founder.device,
                    world.envelope(&world.founder, scope),
                    expires_at,
                    NOW,
                )
                .to_bytes(),
            )
        };
        assert_eq!(
            relay.handle("put", &put(NOW + RELAY_MAX_TTL_SECONDS + 1), NOW),
            Err(NodeDenied::InvalidExpiry)
        );
        relay
            .handle("put", &put(NOW + RELAY_MAX_TTL_SECONDS), NOW)
            .unwrap();
        drop(relay);
        let mut relay = node(&make, &world);
        let fetch = |at: i64| {
            world.body(
                FetchRequest::sign(
                    &world.collective,
                    world.bob.id(),
                    &world.bob.device,
                    scope,
                    0,
                    10,
                    at,
                )
                .to_bytes(),
            )
        };
        let late = NOW + RELAY_MAX_TTL_SECONDS - 1;
        let page = Page::from_bytes(&relay.handle("fetch", &fetch(late), late).unwrap()).unwrap();
        assert_eq!(page.envelopes.len(), 1);
        let gone = NOW + RELAY_MAX_TTL_SECONDS;
        let page = Page::from_bytes(&relay.handle("fetch", &fetch(gone), gone).unwrap()).unwrap();
        assert!(page.envelopes.is_empty());
    }

    /// Рішення 3 (05.12.2026): імена учасників на вузол не потрапляють. Журнал із записом
    /// `SetName` відхиляється окремим кодом і нічого не змінює; той самий журнал без імен
    /// (самопідписані записи окремі) перевіряється й приймається.
    fn journal_with_member_names_is_refused<S: NodeStore>(make: impl Fn() -> S) {
        let mut world = World::new();
        let name = world
            .founder
            .identity
            .name_record(world.collective, "Синтетик Засновник", NOW - 5)
            .unwrap();
        world.membership.set_name(&name).unwrap();
        let with_names = world.records(5);
        assert!(matches!(
            MembershipRecord::from_bytes(&with_names[4]),
            Ok(MembershipRecord::SetName(_))
        ));
        let request = |records: Vec<Vec<u8>>| {
            world.body(
                JournalRequest::sign(
                    &world.collective,
                    world.founder.id(),
                    &world.founder.device,
                    records,
                    NOW,
                )
                .to_bytes(),
            )
        };
        let mut relay = node(&make, &world);
        assert_eq!(
            relay.handle("journal", &request(with_names.clone()), NOW),
            Err(NodeDenied::NamesRefused)
        );
        assert_eq!(relay.hosted_len(), 0);
        assert_eq!(NodeDenied::NamesRefused.code(), "names-refused");
        // Без імені журнал дійсний (ім'я — окремий самопідписаний запис).
        assert_eq!(
            relay
                .handle("journal", &request(world.records(4)), NOW)
                .unwrap(),
            4u64.to_be_bytes()
        );
        // І продовження з іменем після прийняття — так само відхиляється, журнал вузла цілий.
        assert_eq!(
            relay.handle("journal", &request(with_names), NOW),
            Err(NodeDenied::NamesRefused)
        );
        drop(relay);
        let relay = node(&make, &world);
        assert_eq!(relay.hosted_len(), 1);
    }

    #[test]
    fn denial_codes_round_trip() {
        for (denied, _) in RELAY_CODES {
            let denied = NodeDenied::Relay(denied);
            assert_eq!(NodeDenied::from_code(denied.code()), Some(denied));
        }
        for (denied, _) in NODE_CODES {
            assert_eq!(NodeDenied::from_code(denied.code()), Some(denied));
        }
        assert_eq!(NodeDenied::from_code("nope"), None);
    }
}
