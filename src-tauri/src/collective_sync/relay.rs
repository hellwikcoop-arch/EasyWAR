//! Налаштування ретранслятора колективу (міграція 0024).
//!
//! Тут лише адреса вузла EasyWAR Relay і його закріплений ключ (`node_key`): ключ, яким вузол
//! підписує квитанції, довіряється не з відповіді вузла, а зі звірки відбитка. Засновник
//! називає адресу, програма бере ключ вузла (`relay_probe`) і показує відбиток; засновник
//! звіряє його з тим, що надрукував оператор, і лише тоді закріплює (`relay_connect`).
//! Решта учасників отримує текст `EWRELAY1.` (адреса й ключ) і закріплює його без мережі
//! (`relay_join`).
//!
//! Обмін (`relay_sync`): журнал складу без імен учасників (рішення 3 від 05.12.2026: на вузлі
//! лише шифротекст і мінімум службових полів), конверти локальної черги — до підписаної
//! квитанції вузла (лише тоді конверт зникає з черги), потім вхідні конверти свого адресата
//! й адресата «усі» з тією ж перевіркою, що й у пакета оновлення. Підтвердження (`ack`) —
//! лише для свого адресата й лише для прийнятих або вже відомих конвертів.

use super::share::{rules, Accepted};
use super::*;
use crate::collective::identity::DeviceIdentity;
use crate::collective::relay::{MailboxError, RELAY_MAX_TTL_SECONDS};
use crate::collective::relay_auth::{
    AckRequest, FetchRequest, JournalRequest, PutRequest, RelayDenied, FRESHNESS_SECONDS,
};
use crate::collective::relay_node::NodeDenied;
use crate::pair_relay::{PairClientError, RelayClient, RelayClientError};

const RELAY_PREFIX: &str = "EWRELAY1.";
/// Найдовша адреса вузла.
const MAX_RELAY_URL_BYTES: usize = 512;

/// Вбудований сервер EasyWAR (рішення власника 05.12.2026): адреса й відбиток ключа вузла
/// задані лише тут; JS не може підставити іншу адресу для вбудованого шляху.
pub const BUILTIN_RELAY_URL: &str = "https://easywar-relay.easywar.workers.dev";
pub const BUILTIN_RELAY_FINGERPRINT: &str = "SUVUQT5A62";
const BUILTIN_KEY_MISMATCH: &str = "Сервер EasyWAR відповів іншим ключем — обмін не ввімкнено";
/// Хто ввімкнув ретранслятор (міграція 0026): сам користувач чи автоперевірка, бо колектив
/// уже на вбудованому сервері (його ввімкнув засновник).
const ORIGIN_USER: &str = "user";
const ORIGIN_FOUNDER: &str = "founder";
/// Власний строк автоперевірки на кожен запит (ключ вузла, підписаний `fetch`): дія учасника
/// не чекає 20 с клієнта, якщо мережа «чорна діра».
const AUTO_CHECK_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(4);

const RELAY_NOT_SET: &str = "ретранслятор колективу не налаштовано";
const RELAY_FINGERPRINT_MISMATCH: &str = "відбиток ретранслятора не збігається";

/// Що відповів вузол: адреса й відбиток його ключа. Засновник звіряє відбиток з тим, що
/// надрукував оператор вузла, перш ніж закріпити (`relay_connect`).
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayProbe {
    pub url: String,
    pub node_fingerprint: String,
}

/// Налаштування ретранслятора колективу на цьому вузлі.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelayStatus {
    pub url: String,
    pub node_fingerprint: String,
    pub last_sync_at: Option<String>,
    pub last_code: Option<String>,
    /// Конверти в локальній черзі відправки цього колективу.
    pub outbox: usize,
    /// Адреса — вбудований сервер EasyWAR.
    pub builtin: bool,
    /// `user` — увімкнув сам користувач; `founder` — автоперевірка (колектив увімкнув засновник).
    pub origin: String,
}

/// Підсумок автоперевірки вбудованого сервера під час дії учасника. `Skipped` — нічого не
/// перевірялося або мережа/вузол не відповіли як слід (дію це не зупиняє); `NotHosted` —
/// засновник ще не ввімкнув сервер, нічого не змінено; `Enabled` — ретранслятор увімкнено з
/// поміткою «увімкнено засновником» і виконано першу синхронізацію.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "state", content = "outcome", rename_all = "kebab-case")]
pub enum RelayAutoOutcome {
    Skipped,
    NotHosted,
    Enabled(RelaySyncOutcome),
}

/// Підсумок синхронізації через ретранслятор. `code`: `ok`, `not-configured`, `not-hosted`,
/// `node-key-changed`, `stale-clock`, `unreachable`, `limit`, `not-yet-known`, `relay-denied`.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelaySyncOutcome {
    pub allowed: bool,
    pub code: &'static str,
    pub message: String,
    /// Конверти, які вузол підтвердив квитанцією (і які зникли з черги).
    pub sent: usize,
    /// Нові конверти, записані в таблиці цього вузла.
    pub received: usize,
    /// Отримані конверти, що не пройшли перевірку (лишаються на вузлі до строку).
    pub rejected: usize,
    /// Конверти, які ще не можна перевірити (журнал або таблиця ще не дійшли): курсор стоїть,
    /// наступний обмін забере їх знову (не довше `RELAY_RETRY_LIMIT` обмінів).
    pub pending: usize,
    /// Відкладені конверти, яких більше не чекаємо (межа спроб): курсор пройшов далі, а
    /// історію таблиці принесе пакет оновлення. Не помилка.
    pub skipped: usize,
    /// Конверти в локальній черзі після обміну.
    pub outbox: usize,
}

const NOT_HOSTED: &str = "Командир ще не підключив колектив до ретранслятора";
const NODE_KEY_CHANGED: &str = "Ключ ретранслятора змінився — звірте його з командиром";
const STALE_CLOCK: &str = "Час на комп'ютері розходиться з ретранслятором — перевірте годинник";
const UNREACHABLE: &str = "Ретранслятор недоступний — доповіді лишаються в черзі";
const LIMIT: &str = "Ретранслятор тимчасово відмовляє (ліміт) — спробуйте пізніше";
const NOT_YET_KNOWN: &str =
    "Сервер ще не знає вас — обмін запрацює після наступної синхронізації засновника";
/// Скільки обмінів поспіль відкладений конверт тримає курсор, перш ніж його пропустити.
/// Крім того, вузол зберігає конверт не довше 7 діб.
pub(super) const RELAY_RETRY_LIMIT: u32 = 5;
/// Сторінка вхідних конвертів (найбільша, яку приймає вузол).
const FETCH_PAGE: u32 = 100;
/// Запас строку на вузлі, щоб `put` не впирався в межу 7 діб через розбіжність годинників:
/// не менший за вікно свіжості запиту, інакше годинник, що йде попереду в межах свіжості,
/// давав би строк за межею 7 діб за годинником вузла.
pub(super) const RELAY_EXPIRY_MARGIN_SECONDS: i64 = FRESHNESS_SECONDS + 60;

/// Чому обмін зупинився: код і текст для людини.
pub(super) struct Stop {
    code: &'static str,
    message: String,
}

impl Stop {
    fn new(code: &'static str, message: &str) -> Self {
        Self {
            code,
            message: message.to_owned(),
        }
    }

    /// Відмова мережі, платформи чи вузла → код для людини.
    fn from_client(error: &RelayClientError) -> Self {
        match error {
            RelayClientError::Connection(PairClientError::Unreachable) => {
                Self::new("unreachable", UNREACHABLE)
            }
            RelayClientError::Refused(_)
            | RelayClientError::Denied(NodeDenied::Capacity)
            | RelayClientError::Denied(NodeDenied::Relay(RelayDenied::Busy)) => {
                Self::new("limit", LIMIT)
            }
            RelayClientError::Denied(
                NodeDenied::Relay(RelayDenied::Stale) | NodeDenied::InvalidExpiry,
            ) => Self::new("stale-clock", STALE_CLOCK),
            RelayClientError::Denied(NodeDenied::NotHosted | NodeDenied::NotFounder) => {
                Self::new("not-hosted", NOT_HOSTED)
            }
            // Колектив на вузлі є, але журнал вузла ще без цього учасника (вступив після
            // ввімкнення). Сам себе він не допише: записи вступу підписує сам учасник, тож вузол
            // приймає продовження журналу лише від того, кого вже знає. Це очікування, не заборона.
            RelayClientError::Denied(NodeDenied::Relay(RelayDenied::DeviceNotValid)) => {
                Self::new("not-yet-known", NOT_YET_KNOWN)
            }
            other => Self {
                code: "relay-denied",
                message: format!("Ретранслятор відмовив: {}", other.message()),
            },
        }
    }
}

fn mailbox_io(error: MailboxError) -> CollectiveStoreError {
    CollectiveStoreError::Io(error.to_string())
}

pub(super) fn join_error(error: tokio::task::JoinError) -> CollectiveStoreError {
    CollectiveStoreError::Io(error.to_string())
}

/// Журнал для вузла: без записів імен (рішення 3). Фільтр детермінований, тож кожен учасник
/// надсилає той самий префікс і вузол не бачить розбіжності.
pub(super) fn journal_for_relay(membership: &InMemoryMembership) -> Vec<Vec<u8>> {
    membership
        .records()
        .iter()
        .filter(|record| !matches!(record, MembershipRecord::SetName(_)))
        .map(MembershipRecord::to_bytes)
        .collect()
}

/// Конверти локальної черги для відомих адресатів: «усі» й кожен учасник журналу.
pub(super) fn outbox_envelopes(
    path: PathBuf,
    scopes: Vec<[u8; ID_LEN]>,
    now: i64,
) -> Result<Vec<Vec<u8>>> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let mailbox =
        OfflineMailbox::open_unbounded(&path, OUTBOX_CAPACITY_BYTES).map_err(mailbox_io)?;
    let mut out = Vec::new();
    for scope in scopes {
        let mut cursor = 0;
        loop {
            let page = mailbox.fetch(scope, cursor, 100, now).map_err(mailbox_io)?;
            out.extend(page.envelopes);
            if !page.has_more {
                break;
            }
            cursor = page.next_cursor;
        }
    }
    Ok(out)
}

/// Прибрати з черги конверт, на який вузол дав перевірену квитанцію.
pub(super) fn remove_from_outbox(path: PathBuf, envelope: Vec<u8>, now: i64) -> Result<()> {
    let parsed = crate::collective::envelope::Envelope::from_bytes(&envelope)
        .map_err(|_| CollectiveStoreError::Io("пошкоджений конверт у черзі".into()))?;
    let mut mailbox =
        OfflineMailbox::open_unbounded(&path, OUTBOX_CAPACITY_BYTES).map_err(mailbox_io)?;
    mailbox
        .remove(
            parsed.header.recipient_scope,
            parsed.header.envelope_id,
            &crate::collective::sha256(&[&envelope]),
            now,
        )
        .map_err(mailbox_io)?;
    Ok(())
}

/// Що треба для підписаних запитів до вузла в межах одного обміну.
pub(super) struct Session {
    pub(super) client: RelayClient,
    pub(super) collective_id: CollectiveId,
    pub(super) member_id: MemberId,
    pub(super) device: DeviceIdentity,
    pub(super) node_key: [u8; KEY_LEN],
    pub(super) now: i64,
    /// Чи вести облік відкладених конвертів у `collective_relay_retries` (лише для вузла з
    /// рядком у `collective_relays`; сусіди в локальній мережі його не мають).
    pub(super) track_retries: bool,
}

#[derive(Default)]
pub(super) struct Tally {
    pub(super) sent: usize,
    pub(super) received: usize,
    pub(super) rejected: usize,
    pub(super) pending: usize,
    pub(super) skipped: usize,
}

fn io_error(error: crate::pair_relay::RelayClientError) -> CollectiveStoreError {
    CollectiveStoreError::Rejected(error.message())
}

/// Адреса придатна для вузла: ті самі правила, що й у клієнта (https, loopback для
/// перевірок), без жодного звернення до мережі.
fn check_url(url: &str) -> Result<()> {
    if url.is_empty() || url.len() > MAX_RELAY_URL_BYTES || url.chars().any(char::is_control) {
        return Err(CollectiveStoreError::InvalidText);
    }
    RelayClient::new(url, &GatePolicy::CURRENT, [0; ID_LEN])
        .map_err(|_| CollectiveStoreError::InvalidText)?;
    // Адреса потрапляє в інтерфейс і в текст для інших учасників: без облікових даних,
    // запиту й фрагмента.
    let parsed = reqwest::Url::parse(url).map_err(|_| CollectiveStoreError::InvalidText)?;
    if !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
    {
        return Err(CollectiveStoreError::InvalidText);
    }
    Ok(())
}

fn encode_relay(url: &str, node_key: &[u8]) -> String {
    let mut w = Writer::with_capacity(url.len() + node_key.len() + 4);
    w.var(url.as_bytes()).fixed(node_key);
    encode(RELAY_PREFIX, &w.finish())
}

fn decode_relay(text: &str) -> Result<(String, [u8; KEY_LEN])> {
    let bytes = decode(RELAY_PREFIX, text)?;
    let mut r = Reader::new(&bytes);
    let invalid = |_| CollectiveStoreError::InvalidText;
    let url = std::str::from_utf8(r.var().map_err(invalid)?)
        .map_err(|_| CollectiveStoreError::InvalidText)?
        .to_owned();
    let key = r.fixed::<KEY_LEN>().map_err(invalid)?;
    r.finish().map_err(invalid)?;
    check_url(&url)?;
    Ok((url, key))
}

/// Відбиток із введеного тексту: без роздільника й регістру.
fn normalize_fingerprint(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect::<String>()
        .to_ascii_uppercase()
}

/// Засновник — учасник першого запису журналу (те саме правило, що й на вузлі).
fn journal_founder(
    collective_id: &CollectiveId,
    membership: &InMemoryMembership,
) -> Option<MemberId> {
    match membership.records().first()? {
        MembershipRecord::Join(binding) => binding
            .verify(collective_id)
            .ok()
            .map(|bound| bound.member_id()),
        _ => None,
    }
}

fn now_unix() -> i64 {
    chrono::Utc::now().timestamp()
}

impl CollectiveStore {
    /// Запитати в вузла його ключ (єдине, що робить `relay_probe`). Закріплення — окремо.
    pub async fn relay_probe(&self, url: &str) -> Result<RelayProbe> {
        check_url(url)?;
        let client = RelayClient::new(url, &GatePolicy::CURRENT, [0; ID_LEN]).map_err(io_error)?;
        let key = client.node_key().await.map_err(io_error)?;
        Ok(RelayProbe {
            url: url.to_owned(),
            node_fingerprint: fingerprint(&key),
        })
    }

    /// Закріпити вузол, якщо його ключ має відбиток, який засновник звірив з оператором.
    pub async fn relay_connect(
        &self,
        profile_id: &str,
        collective: &str,
        url: &str,
        node_fingerprint: &str,
    ) -> Result<RelayStatus> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        check_url(url)?;
        let client =
            RelayClient::new(url, &GatePolicy::CURRENT, collective_id).map_err(io_error)?;
        let key = client.node_key().await.map_err(io_error)?;
        if fingerprint(&key) != normalize_fingerprint(node_fingerprint) {
            return Err(CollectiveStoreError::Rejected(RELAY_FINGERPRINT_MISMATCH));
        }
        self.store_relay(profile_id, &collective_id, url, &key, ORIGIN_USER)
            .await?;
        self.relay_status_at(profile_id, collective, now_unix())
            .await?
            .ok_or(CollectiveStoreError::Rejected(RELAY_NOT_SET))
    }

    /// Текст `EWRELAY1.` для інших учасників: адреса й закріплений ключ вузла.
    pub async fn relay_share(&self, profile_id: &str, collective: &str) -> Result<String> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        let (url, key) = self
            .load_relay(profile_id, &collective_id)
            .await?
            .ok_or(CollectiveStoreError::Rejected(RELAY_NOT_SET))?;
        Ok(encode_relay(&url, &key))
    }

    /// Закріпити вузол із тексту засновника без звернення до мережі.
    pub async fn relay_join(
        &self,
        profile_id: &str,
        collective: &str,
        text: &str,
    ) -> Result<RelayStatus> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        let (url, key) = decode_relay(text)?;
        match self.load_relay(profile_id, &collective_id).await? {
            Some((old_url, old_key)) if old_url == url && old_key == key => {}
            Some(_) => {
                return Err(CollectiveStoreError::Rejected(
                    "Ретранслятор уже підключено з іншим ключем — спершу вимкніть його",
                ))
            }
            None => {
                self.store_relay(profile_id, &collective_id, &url, &key, ORIGIN_USER)
                    .await?
            }
        }
        self.relay_status_at(profile_id, collective, now_unix())
            .await?
            .ok_or(CollectiveStoreError::Rejected(RELAY_NOT_SET))
    }

    /// Перемикач «Обмін через сервер EasyWAR» (засновник, або учасник, який раніше вимкнув
    /// обмін і вмикає його знову): звірити ключ вбудованого вузла з константою, закріпити його
    /// (origin `user`, знімає вимкнення) і виконати першу синхронізацію. Журнал засновника
    /// реєструє колектив на вузлі; учасник до того отримує код `not-hosted`.
    pub async fn relay_enable_builtin(
        &self,
        profile_id: &str,
        collective: &str,
        password: Zeroizing<String>,
        now_unix: i64,
    ) -> Result<RelaySyncOutcome> {
        self.relay_enable_at(
            profile_id,
            collective,
            password,
            BUILTIN_RELAY_URL,
            BUILTIN_RELAY_FINGERPRINT,
            now_unix,
        )
        .await
    }

    /// [`Self::relay_enable_builtin`] з іншою адресою вузла — лише для перевірок.
    pub(super) async fn relay_enable_at(
        &self,
        profile_id: &str,
        collective: &str,
        password: Zeroizing<String>,
        url: &str,
        expected_fingerprint: &str,
        now_unix: i64,
    ) -> Result<RelaySyncOutcome> {
        match self
            .relay_connect(profile_id, collective, url, expected_fingerprint)
            .await
        {
            Err(CollectiveStoreError::Rejected(RELAY_FINGERPRINT_MISMATCH)) => {
                return Err(CollectiveStoreError::Rejected(BUILTIN_KEY_MISMATCH))
            }
            other => other?,
        };
        self.relay_sync(profile_id, password, collective, now_unix)
            .await
    }

    /// Автоперевірка під час дії учасника (вступ, «Оновити таблицю», пакет оновлення): якщо
    /// ретранслятора для колективу немає й учасник не вимикав його сам, спитати вбудований
    /// вузол підписаним `fetch` (журнал не надсилається, тож перевірка не реєструє колектив).
    /// Вузол знає колектив → рядок з origin `founder` і перша синхронізація; `not-hosted` →
    /// нічого. Мережа, чужий ключ вузла чи інша відмова → `Skipped`, не помилка дії.
    pub async fn relay_auto_check(
        &self,
        profile_id: &str,
        collective: &str,
        password: Zeroizing<String>,
        now_unix: i64,
    ) -> Result<RelayAutoOutcome> {
        self.relay_auto_check_at(
            profile_id,
            collective,
            password,
            BUILTIN_RELAY_URL,
            BUILTIN_RELAY_FINGERPRINT,
            now_unix,
        )
        .await
    }

    /// [`Self::relay_auto_check`] з іншою адресою вузла — лише для перевірок.
    pub(super) async fn relay_auto_check_at(
        &self,
        profile_id: &str,
        collective: &str,
        password: Zeroizing<String>,
        url: &str,
        expected_fingerprint: &str,
        now_unix: i64,
    ) -> Result<RelayAutoOutcome> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        if !self.relay_auto_allowed(profile_id, &collective_id).await? {
            return Ok(RelayAutoOutcome::Skipped);
        }
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        // Лише учасник: колектив засновника може бути на вузлі лише після його перемикача
        // (тоді рядок уже є), тож засновнику перевірка нічого не дає й не йде в мережу.
        if membership.bound_member(&me.member_id).is_none()
            || journal_founder(&collective_id, &membership) == Some(me.member_id)
        {
            return Ok(RelayAutoOutcome::Skipped);
        }
        let Ok(client) = RelayClient::new(url, &GatePolicy::CURRENT, collective_id) else {
            return Ok(RelayAutoOutcome::Skipped);
        };
        let Ok(Ok(key)) = tokio::time::timeout(AUTO_CHECK_TIMEOUT, client.node_key()).await else {
            return Ok(RelayAutoOutcome::Skipped);
        };
        // Інший ключ за вбудованою адресою (підміна адреси чи DNS) — нічого не надсилати.
        if fingerprint(&key) != normalize_fingerprint(expected_fingerprint) {
            return Ok(RelayAutoOutcome::Skipped);
        }
        // Ключі пристрою відкриваються лише тоді, коли вузол відповів своїм ключем.
        let device_secret = self
            .with_secrets(profile_id, password.clone(), |_, _, device| {
                Ok(device.secret())
            })
            .await?;
        let request = FetchRequest::sign(
            &collective_id,
            me.member_id,
            &DeviceIdentity::from_secret(&device_secret),
            member_scope(&collective_id, &me.member_id),
            0,
            1,
            now_unix,
        );
        let Ok(fetched) = tokio::time::timeout(AUTO_CHECK_TIMEOUT, client.fetch(&request)).await
        else {
            return Ok(RelayAutoOutcome::Skipped);
        };
        match fetched {
            // Колектив на вузлі є; `DeviceNotValid` — учасника ще немає в журналі вузла (його
            // донесе обмін іншого учасника), але колектив засновник уже ввімкнув.
            Ok(_)
            | Err(RelayClientError::Denied(NodeDenied::Relay(RelayDenied::DeviceNotValid))) => {}
            Err(RelayClientError::Denied(NodeDenied::NotHosted)) => {
                return Ok(RelayAutoOutcome::NotHosted)
            }
            Err(_) => return Ok(RelayAutoOutcome::Skipped),
        }
        // Поки йшов запит, користувач міг увімкнути чи вимкнути сам — його вибір головний.
        if !self.relay_auto_allowed(profile_id, &collective_id).await? {
            return Ok(RelayAutoOutcome::Skipped);
        }
        self.store_relay(profile_id, &collective_id, url, &key, ORIGIN_FOUNDER)
            .await?;
        let outcome = self
            .relay_sync(profile_id, password, collective, now_unix)
            .await?;
        Ok(RelayAutoOutcome::Enabled(outcome))
    }

    /// Автоперевірка доречна: рядка ретранслятора немає й користувач не вимикав його сам.
    async fn relay_auto_allowed(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<bool> {
        let blocked: i64 = sqlx::query_scalar(
            "SELECT (SELECT count(*) FROM collective_relays
                     WHERE profile_id = ?1 AND collective_id = ?2)
                  + (SELECT count(*) FROM collective_relay_optout
                     WHERE profile_id = ?1 AND collective_id = ?2)",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_one(&self.pool)
        .await?;
        Ok(blocked == 0)
    }

    /// Обмін через ретранслятор колективу (див. опис модуля). Мережеві відмови не є
    /// помилкою: вони повертаються кодом, а черга лишається.
    pub async fn relay_sync(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        collective: &str,
        now_unix: i64,
    ) -> Result<RelaySyncOutcome> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        let Some((url, node_key, cursors)) = self.relay_row(profile_id, &collective_id).await?
        else {
            return Ok(RelaySyncOutcome {
                allowed: false,
                code: "not-configured",
                message: RELAY_NOT_SET.to_owned(),
                sent: 0,
                received: 0,
                rejected: 0,
                pending: 0,
                skipped: 0,
                outbox: self
                    .outbox_len(profile_id, &collective_id, now_unix)
                    .await?,
            });
        };
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        if membership.bound_member(&me.member_id).is_none() {
            return Err(CollectiveStoreError::NotAMember);
        }
        let epoch = membership.current_epoch();
        let (device_secret, keys) = self
            .with_secrets(profile_id, password, move |unlocked, _, device| {
                Ok((
                    device.secret(),
                    epoch_keys(unlocked, &collective_id, epoch)?,
                ))
            })
            .await?;
        let session = Session {
            client: RelayClient::new(&url, &GatePolicy::CURRENT, collective_id)
                .map_err(io_error)?,
            collective_id,
            member_id: me.member_id,
            device: DeviceIdentity::from_secret(&device_secret),
            node_key,
            now: now_unix,
            track_retries: true,
        };
        // Облік спроб старший за строк конверта на вузлі (і добу запасу) уже не потрібен.
        sqlx::query(
            "DELETE FROM collective_relay_retries
             WHERE profile_id = ? AND collective_id = ? AND first_seen_at < ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(now_unix.saturating_sub(RELAY_MAX_TTL_SECONDS + 86_400))
        .execute(&self.pool)
        .await?;
        let mut tally = Tally::default();
        let mut cursors_after = cursors;
        let stop = self
            .relay_exchange(
                profile_id,
                &session,
                &membership,
                &keys,
                &mut cursors_after,
                &mut tally,
            )
            .await?;
        let (code, message) = match &stop {
            None => ("ok", "Обмін через ретранслятор завершено".to_owned()),
            Some(stop) => (stop.code, stop.message.clone()),
        };
        let cursor = |value: u64| i64::try_from(value).unwrap_or(i64::MAX);
        sqlx::query(
            "UPDATE collective_relays SET cursor_member = ?, cursor_collective = ?,
                 last_code = ?, last_sync_at = CASE WHEN ? THEN ? ELSE last_sync_at END
             WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(cursor(cursors_after.0))
        .bind(cursor(cursors_after.1))
        .bind(code)
        .bind(stop.is_none())
        .bind(unix_text(now_unix))
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .execute(&self.pool)
        .await?;
        Ok(RelaySyncOutcome {
            allowed: stop.is_none(),
            code,
            message,
            sent: tally.sent,
            received: tally.received,
            rejected: tally.rejected,
            pending: tally.pending,
            skipped: tally.skipped,
            outbox: self
                .outbox_len(profile_id, &collective_id, now_unix)
                .await?,
        })
    }

    /// Кроки обміну; `Some(stop)` — обмін зупинено з цим кодом (зроблене до того зберігається).
    async fn relay_exchange(
        &self,
        profile_id: &str,
        session: &Session,
        membership: &InMemoryMembership,
        keys: &[EpochKey],
        cursors: &mut (u64, u64),
        tally: &mut Tally,
    ) -> Result<Option<Stop>> {
        let Session {
            client,
            collective_id,
            member_id,
            device,
            node_key,
            now,
            ..
        } = session;
        // Вузол за тією самою адресою з іншим ключем — нічого не надсилати.
        match client.node_key().await {
            Ok(key) if key == *node_key => {}
            Ok(_) => return Ok(Some(Stop::new("node-key-changed", NODE_KEY_CHANGED))),
            Err(error) => return Ok(Some(Stop::from_client(&error))),
        }
        let journal = JournalRequest::sign(
            collective_id,
            *member_id,
            device,
            journal_for_relay(membership),
            *now,
        );
        if let Err(error) = client.journal(&journal).await {
            return Ok(Some(Stop::from_client(&error)));
        }

        // Вивантаження: конверт зникає з черги лише після перевіреної квитанції.
        let outbox = self.outbox_path(profile_id, collective_id);
        let mut scopes = vec![COLLECTIVE_SCOPE];
        scopes.extend(membership.records().iter().filter_map(|record| {
            match record {
                MembershipRecord::Join(binding) => binding
                    .verify(collective_id)
                    .ok()
                    .map(|bound| member_scope(collective_id, &bound.member_id())),
                _ => None,
            }
        }));
        // Відкликання згоди EasyFLY не прибере з черги те, що ця відправка вже взяла.
        let _outbox = self.outbox_lock.lock().await;
        let queued = {
            let path = outbox.clone();
            let now = *now;
            tokio::task::spawn_blocking(move || outbox_envelopes(path, scopes, now))
                .await
                .map_err(join_error)??
        };
        let expires_at = now + RELAY_MAX_TTL_SECONDS - RELAY_EXPIRY_MARGIN_SECONDS;
        for envelope in queued {
            // LAN спершу: поки поруч є учасники колективу, конверт чекає локальної доставки.
            if let Ok(parsed) = crate::collective::envelope::Envelope::from_bytes(&envelope) {
                if self
                    .lan
                    .hold_for_lan(collective_id, &parsed.header.envelope_id, *now)
                {
                    continue;
                }
            }
            let request = PutRequest::sign(
                collective_id,
                *member_id,
                device,
                envelope.clone(),
                expires_at,
                *now,
            );
            let receipt = match client.put(&request).await {
                Ok(receipt) => receipt,
                Err(error) => return Ok(Some(Stop::from_client(&error))),
            };
            if receipt.verify(node_key, &envelope).is_err()
                || receipt.collective_id != *collective_id
            {
                return Ok(Some(Stop::new("node-key-changed", NODE_KEY_CHANGED)));
            }
            let path = outbox.clone();
            let now = *now;
            tokio::task::spawn_blocking(move || remove_from_outbox(path, envelope, now))
                .await
                .map_err(join_error)??;
            tally.sent += 1;
        }
        drop(_outbox);

        // Отримання: свій адресат (з підтвердженням) і «усі» (без підтвердження).
        let mine = member_scope(collective_id, member_id);
        for (scope, ack) in [(mine, true), (COLLECTIVE_SCOPE, false)] {
            let cursor = if ack { &mut cursors.0 } else { &mut cursors.1 };
            if let Some(stop) = self
                .relay_pull(profile_id, session, keys, scope, ack, cursor, tally)
                .await?
            {
                return Ok(Some(stop));
            }
        }
        Ok(None)
    }

    /// Сторінки одного адресата від `cursor`. Курсор просувається лише за сторінки без
    /// відкладених конвертів (автор, таблиця чи ключ епохи ще не дійшли), але не довше
    /// `RELAY_RETRY_LIMIT` обмінів; відхилені назавжди й пропущені курсор не тримають. Коли
    /// пакет оновлення приносить новий журнал, таблиці чи ключі, курсори починаються спочатку
    /// (`rewind_relay`), тож пропущене, що ще лежить на вузлі, забирається знову.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn relay_pull(
        &self,
        profile_id: &str,
        session: &Session,
        keys: &[EpochKey],
        scope: [u8; ID_LEN],
        ack: bool,
        cursor: &mut u64,
        tally: &mut Tally,
    ) -> Result<Option<Stop>> {
        let Session {
            client,
            collective_id,
            member_id,
            device,
            now,
            ..
        } = session;
        let mut next = *cursor;
        let mut stuck = false;
        loop {
            let request = FetchRequest::sign(
                collective_id,
                *member_id,
                device,
                scope,
                next,
                FETCH_PAGE,
                *now,
            );
            let page = match client.fetch(&request).await {
                Ok(page) => page,
                Err(error) => return Ok(Some(Stop::from_client(&error))),
            };
            if page.envelopes.is_empty() {
                break;
            }
            let (membership, _) = self.load_journal(profile_id, collective_id).await?;
            let tables = self.tables(profile_id, collective_id).await?;
            let keys: Vec<EpochKey> = keys
                .iter()
                .map(|key| EpochKey::from_bytes(*key.as_bytes()))
                .collect();
            let my_scope = member_scope(collective_id, &self.me(profile_id).await?.member_id);
            let mut tx = self.pool.begin().await?;
            let Accepted {
                fresh,
                known,
                pending,
                rejected,
            } = self
                .accept_envelopes(
                    &mut tx,
                    profile_id,
                    *collective_id,
                    membership,
                    rules(&tables),
                    keys,
                    page.envelopes.clone(),
                    my_scope,
                    *now,
                )
                .await?;
            let (held, given_up) = if session.track_retries {
                self.count_retries(&mut tx, profile_id, collective_id, &pending, &fresh, *now)
                    .await?
            } else {
                (pending.len(), 0)
            };
            tx.commit().await?;
            tally.received += fresh.len();
            tally.rejected += rejected;
            tally.pending += held;
            tally.skipped += given_up;
            if ack {
                let accepted: std::collections::HashSet<[u8; ID_LEN]> =
                    fresh.into_iter().chain(known).collect();
                for envelope in &page.envelopes {
                    let Ok(parsed) = crate::collective::envelope::Envelope::from_bytes(envelope)
                    else {
                        continue;
                    };
                    if !accepted.contains(&parsed.header.envelope_id) {
                        continue;
                    }
                    let Ok(request) =
                        AckRequest::sign(collective_id, *member_id, device, envelope, *now)
                    else {
                        continue;
                    };
                    if let Err(error) = client.ack(&request).await {
                        return Ok(Some(Stop::from_client(&error)));
                    }
                }
            }
            // Курсор тримають лише відкладені конверти (і не довше `RELAY_RETRY_LIMIT`
            // обмінів); відхилені назавжди й пропущені не забираються вдруге.
            stuck |= held > 0;
            next = page.next_cursor;
            if !stuck {
                *cursor = next;
            }
            if !page.has_more {
                break;
            }
        }
        Ok(None)
    }

    /// Почати обмін через ретранслятор спочатку: обидва курсори в 0, облік спроб очищено.
    /// Викликається, коли до колективу додано записи журналу, таблиці або ключі епох: тоді
    /// пропущені раніше конверти (≤ 7 діб на вузлі) можуть уже пройти перевірку; уже відомі
    /// відсіюються за `envelope_id` і підтверджуються як відомі. Без ретранслятора — нічого.
    pub(super) async fn rewind_relay(
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<()> {
        sqlx::query(
            "UPDATE collective_relays SET cursor_member = 0, cursor_collective = 0
             WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .execute(&mut **tx)
        .await?;
        sqlx::query(
            "UPDATE collective_lan_cursors SET cursor_member = 0, cursor_collective = 0
             WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .execute(&mut **tx)
        .await?;
        sqlx::query(
            "DELETE FROM collective_relay_retries WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .execute(&mut **tx)
        .await?;
        Ok(())
    }

    /// Облік відкладених конвертів: ще одна спроба кожному; повертає, скільки з них ще
    /// тримають курсор і скільки досягли межі `RELAY_RETRY_LIMIT` (пропускаються). Прийняті
    /// конверти з обліку прибираються.
    async fn count_retries(
        &self,
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
        profile_id: &str,
        collective_id: &CollectiveId,
        pending: &[[u8; ID_LEN]],
        fresh: &[[u8; ID_LEN]],
        now: i64,
    ) -> Result<(usize, usize)> {
        let (mut held, mut given_up) = (0usize, 0usize);
        for envelope_id in pending {
            let attempts: i64 = sqlx::query_scalar(
                "INSERT INTO collective_relay_retries
                     (profile_id, collective_id, envelope_id, attempts, first_seen_at)
                 VALUES (?, ?, ?, 1, ?)
                 ON CONFLICT (profile_id, collective_id, envelope_id)
                 DO UPDATE SET attempts = attempts + 1
                 RETURNING attempts",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(envelope_id.as_slice())
            .bind(now)
            .fetch_one(&mut **tx)
            .await?;
            if attempts >= i64::from(RELAY_RETRY_LIMIT) {
                given_up += 1;
            } else {
                held += 1;
            }
        }
        for envelope_id in fresh {
            sqlx::query(
                "DELETE FROM collective_relay_retries
                 WHERE profile_id = ? AND collective_id = ? AND envelope_id = ?",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(envelope_id.as_slice())
            .execute(&mut **tx)
            .await?;
        }
        Ok((held, given_up))
    }

    /// Адреса, ключ вузла й курсори (свій адресат, «усі»).
    async fn relay_row(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<Option<(String, [u8; KEY_LEN], (u64, u64))>> {
        let row = sqlx::query(
            "SELECT url, node_key, cursor_member, cursor_collective FROM collective_relays
             WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_optional(&self.pool)
        .await?;
        row.map(|row| {
            let cursor = |value: i64| u64::try_from(value).unwrap_or(0);
            Ok((
                row.get(0),
                blob::<KEY_LEN>(row.get(1))?,
                (cursor(row.get(2)), cursor(row.get(3))),
            ))
        })
        .transpose()
    }

    /// Вимкнути ретранслятор і запам'ятати це (sticky): автоперевірка його більше не вмикає,
    /// доки користувач не ввімкне обмін сам.
    pub async fn relay_disable(&self, profile_id: &str, collective: &str) -> Result<()> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        let mut tx = self.pool.begin().await?;
        sqlx::query("DELETE FROM collective_relays WHERE profile_id = ? AND collective_id = ?")
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .execute(&mut *tx)
            .await?;
        sqlx::query(
            "INSERT INTO collective_relay_optout (profile_id, collective_id, at) VALUES (?, ?, ?)
             ON CONFLICT (profile_id, collective_id) DO UPDATE SET at = excluded.at",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(now_unix())
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(())
    }

    pub async fn relay_status(
        &self,
        profile_id: &str,
        collective: &str,
    ) -> Result<Option<RelayStatus>> {
        self.relay_status_at(profile_id, collective, now_unix())
            .await
    }

    async fn relay_status_at(
        &self,
        profile_id: &str,
        collective: &str,
        now: i64,
    ) -> Result<Option<RelayStatus>> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        let row = sqlx::query(
            "SELECT url, node_key, last_sync_at, last_code, origin FROM collective_relays
             WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_optional(&self.pool)
        .await?;
        let Some(row) = row else {
            return Ok(None);
        };
        let key = blob::<KEY_LEN>(row.get(1))?;
        let url: String = row.get(0);
        Ok(Some(RelayStatus {
            builtin: url == BUILTIN_RELAY_URL,
            origin: row.get(4),
            url,
            node_fingerprint: fingerprint(&key),
            last_sync_at: row.get(2),
            last_code: row.get(3),
            outbox: self.outbox_len(profile_id, &collective_id, now).await?,
        }))
    }

    /// Зберегти або замінити налаштування; новий вузол — нові курсори й порожній журнал обміну.
    /// Увімкнення самим користувачем (`origin` = `user`) знімає його попереднє вимкнення.
    async fn store_relay(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        url: &str,
        key: &[u8; KEY_LEN],
        origin: &str,
    ) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        sqlx::query(
            "INSERT INTO collective_relays (profile_id, collective_id, url, node_key, origin)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (profile_id, collective_id) DO UPDATE SET
                 url = excluded.url, node_key = excluded.node_key, origin = excluded.origin,
                 cursor_member = 0, cursor_collective = 0,
                 last_sync_at = NULL, last_code = NULL",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(url)
        .bind(key.as_slice())
        .bind(origin)
        .execute(&mut *tx)
        .await?;
        if origin == ORIGIN_USER {
            sqlx::query(
                "DELETE FROM collective_relay_optout WHERE profile_id = ? AND collective_id = ?",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .execute(&mut *tx)
            .await?;
        }
        tx.commit().await?;
        Ok(())
    }

    pub(super) async fn load_relay(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<Option<(String, [u8; KEY_LEN])>> {
        let row = sqlx::query(
            "SELECT url, node_key FROM collective_relays
             WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_optional(&self.pool)
        .await?;
        row.map(|row| Ok((row.get(0), blob::<KEY_LEN>(row.get(1))?)))
            .transpose()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::collective::envelope::Envelope;
    use crate::collective::relay_node::{HostedCollective, RelayNode};
    use crate::collective_lan::LanPeer;
    use crate::database::{
        COLLECTIVES_SQL, COLLECTIVE_LAN_CURSORS_SQL, COLLECTIVE_RELAY_ORIGIN_SQL,
        COLLECTIVE_RELAY_RETRIES_SQL, COLLECTIVE_RELAY_SQL, COLLECTIVE_SYNC_SQL,
        COLLECTIVE_TABLE_DATA_SQL, LOCAL_PROFILES_SQL,
    };
    use crate::pair_relay::serve;
    use sqlx::sqlite::SqlitePoolOptions;
    use tokio::net::TcpListener;

    const OWNER: &str = "profile-aaaaaaaaaaaaaaaaaaaaaaaa";
    const GUEST: &str = "profile-bbbbbbbbbbbbbbbbbbbbbbbb";
    const T1: &str = "2026-10-29T23:30:00Z";
    const UNIX: i64 = 1_761_780_600;
    const PASSWORD: &str = "синтетичний-пароль";

    fn password() -> Zeroizing<String> {
        Zeroizing::new(PASSWORD.to_owned())
    }

    async fn node(profile: &str) -> (CollectiveStore, tempfile::TempDir) {
        node_with(profile, true).await
    }

    /// Вузол на схемі до міграції 0026 (`with_origin = false`) — для перевірки оновлення.
    async fn node_with(profile: &str, with_origin: bool) -> (CollectiveStore, tempfile::TempDir) {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        for sql in [
            LOCAL_PROFILES_SQL,
            COLLECTIVES_SQL,
            COLLECTIVE_SYNC_SQL,
            COLLECTIVE_TABLE_DATA_SQL,
            COLLECTIVE_RELAY_SQL,
            COLLECTIVE_RELAY_RETRIES_SQL,
            COLLECTIVE_LAN_CURSORS_SQL,
            COLLECTIVE_RELAY_ORIGIN_SQL,
        ] {
            if !with_origin && sql == COLLECTIVE_RELAY_ORIGIN_SQL {
                continue;
            }
            sqlx::raw_sql(sql).execute(&pool).await.unwrap();
        }
        sqlx::query(
            "INSERT INTO local_profiles (id, display_name, name_key, created_at, updated_at)
             VALUES (?, 'Синтетичний', 'синтетичний', ?, ?)",
        )
        .bind(profile)
        .bind(T1)
        .bind(T1)
        .execute(&pool)
        .await
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let store = CollectiveStore::for_tests(pool, dir.path().join("collective-keys"));
        store
            .create_identity(profile, password(), T1)
            .await
            .unwrap();
        (store, dir)
    }

    async fn owner_with_collective() -> (CollectiveStore, tempfile::TempDir, String) {
        let (store, dir) = node(OWNER).await;
        let created = store
            .create_collective(
                OWNER,
                password(),
                "Навчальна група",
                "Синтетик Власник",
                T1,
                UNIX,
            )
            .await
            .unwrap();
        (store, dir, created.fingerprint)
    }

    /// Локальний вузол на loopback; повертає адресу, ключ вузла й керування зупинкою.
    async fn local_node() -> (
        String,
        [u8; 32],
        tokio::sync::oneshot::Sender<()>,
        tempfile::TempDir,
    ) {
        let dir = tempfile::tempdir().unwrap();
        let hosted = HostedCollective {
            collective: "AAAAAAAAAA".to_owned(),
            founder: "BBBBBBBBBB".to_owned(),
        };
        let node = RelayNode::open(dir.path(), vec![hosted], 1 << 20).unwrap();
        let key = node.node_public();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/", listener.local_addr().unwrap());
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        tokio::spawn(serve(listener, Some(node), async {
            let _ = stopped.await;
        }));
        (base, key, stop, dir)
    }

    #[tokio::test]
    async fn migration_0025_creates_retry_table_cascading_with_relay() {
        let (store, _dir, collective) = owner_with_collective().await;
        let columns: Vec<String> =
            sqlx::query_scalar("SELECT name FROM pragma_table_info('collective_relay_retries')")
                .fetch_all(&store.pool)
                .await
                .unwrap();
        assert_eq!(
            columns,
            [
                "profile_id",
                "collective_id",
                "envelope_id",
                "attempts",
                "first_seen_at"
            ]
        );
        let (collective_id, _) = store.find_collective(OWNER, &collective).await.unwrap();
        let retry = |envelope: Vec<u8>| {
            sqlx::query(
                "INSERT INTO collective_relay_retries
                     (profile_id, collective_id, envelope_id, attempts, first_seen_at)
                 VALUES (?, ?, ?, 1, 0)",
            )
            .bind(OWNER)
            .bind(collective_id.as_slice().to_vec())
            .bind(envelope)
        };
        // Без ретранслятора обліку спроб немає.
        assert!(retry(vec![1; 16]).execute(&store.pool).await.is_err());
        sqlx::query(
            "INSERT INTO collective_relays (profile_id, collective_id, url, node_key)
             VALUES (?, ?, 'https://relay.invalid/', ?)",
        )
        .bind(OWNER)
        .bind(collective_id.as_slice())
        .bind([1u8; 32].as_slice())
        .execute(&store.pool)
        .await
        .unwrap();
        assert!(retry(vec![1; 15]).execute(&store.pool).await.is_err());
        retry(vec![1; 16]).execute(&store.pool).await.unwrap();
        store.relay_disable(OWNER, &collective).await.unwrap();
        let left: i64 = sqlx::query_scalar("SELECT count(*) FROM collective_relay_retries")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert_eq!(left, 0);
    }

    #[tokio::test]
    async fn migration_0024_creates_relay_table() {
        let (store, _dir, collective) = owner_with_collective().await;
        let columns: Vec<String> =
            sqlx::query_scalar("SELECT name FROM pragma_table_info('collective_relays')")
                .fetch_all(&store.pool)
                .await
                .unwrap();
        assert_eq!(
            columns,
            [
                "profile_id",
                "collective_id",
                "url",
                "node_key",
                "cursor_member",
                "cursor_collective",
                "last_sync_at",
                "last_code",
                // Міграція 0026.
                "origin"
            ]
        );
        // Каскад із колективом: без колективу налаштування не існує.
        assert!(sqlx::query(
            "INSERT INTO collective_relays (profile_id, collective_id, url, node_key)
             VALUES (?, ?, 'https://relay.invalid/', ?)",
        )
        .bind(OWNER)
        .bind([9u8; 16].as_slice())
        .bind([1u8; 32].as_slice())
        .execute(&store.pool)
        .await
        .is_err());
        let (collective_id, _) = store.find_collective(OWNER, &collective).await.unwrap();
        sqlx::query(
            "INSERT INTO collective_relays (profile_id, collective_id, url, node_key)
             VALUES (?, ?, 'https://relay.invalid/', ?)",
        )
        .bind(OWNER)
        .bind(collective_id.as_slice())
        .bind([1u8; 32].as_slice())
        .execute(&store.pool)
        .await
        .unwrap();
        sqlx::query("DELETE FROM collectives WHERE profile_id = ?")
            .bind(OWNER)
            .execute(&store.pool)
            .await
            .unwrap();
        let left: i64 = sqlx::query_scalar("SELECT count(*) FROM collective_relays")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert_eq!(left, 0);
    }

    #[tokio::test]
    async fn connect_pins_node_key_and_rejects_wrong_fingerprint() {
        let (store, _dir, collective) = owner_with_collective().await;
        let (base, key, stop, _node_dir) = local_node().await;

        let probe = store.relay_probe(&base).await.unwrap();
        assert_eq!(probe.url, base);
        assert_eq!(probe.node_fingerprint, fingerprint(&key));

        // Чужий відбиток: нічого не закріплюється.
        let wrong = store
            .relay_connect(OWNER, &collective, &base, "AAAAAAAAAA")
            .await;
        assert!(matches!(
            wrong,
            Err(CollectiveStoreError::Rejected(
                "відбиток ретранслятора не збігається"
            ))
        ));
        assert_eq!(store.relay_status(OWNER, &collective).await.unwrap(), None);

        // Правильний (із роздільником і малими літерами) — закріплюється.
        let spaced = format!(
            "{}-{}",
            &probe.node_fingerprint[..5],
            &probe.node_fingerprint[5..]
        )
        .to_ascii_lowercase();
        let status = store
            .relay_connect(OWNER, &collective, &base, &spaced)
            .await
            .unwrap();
        assert_eq!(status.url, base);
        assert_eq!(status.node_fingerprint, fingerprint(&key));
        assert_eq!(
            (status.last_sync_at, status.last_code, status.outbox),
            (None, None, 0)
        );
        assert_eq!(
            store
                .relay_status(OWNER, &collective)
                .await
                .unwrap()
                .unwrap()
                .url,
            base
        );
        let _ = stop.send(());
    }

    #[tokio::test]
    async fn share_and_join_round_trip() {
        let (founder, _d1, collective) = owner_with_collective().await;
        let (base, key, stop, _node_dir) = local_node().await;
        let probe = founder.relay_probe(&base).await.unwrap();
        let connected = founder
            .relay_connect(OWNER, &collective, &base, &probe.node_fingerprint)
            .await
            .unwrap();
        let text = founder.relay_share(OWNER, &collective).await.unwrap();
        assert!(text.starts_with("EWRELAY1."));
        // Вузол вимкнено: приєднання не ходить у мережу.
        let _ = stop.send(());
        tokio::task::yield_now().await;

        // Гість: окремий вузол і база, у якій колектив з'являється вже з приєднанням.
        let (guest, _d2) = node(GUEST).await;
        let (guest_collective, _) = (&guest, ());
        let (collective_id, name) = founder.find_collective(OWNER, &collective).await.unwrap();
        sqlx::query(
            "INSERT INTO collectives (profile_id, collective_id, name, created_at)
             VALUES (?, ?, ?, ?)",
        )
        .bind(GUEST)
        .bind(collective_id.as_slice())
        .bind(name)
        .bind(T1)
        .execute(&guest_collective.pool)
        .await
        .unwrap();
        let joined = guest
            .relay_join(GUEST, &collective, &format!("  {text}\n"))
            .await
            .unwrap();
        assert_eq!(joined.node_fingerprint, connected.node_fingerprint);
        assert_eq!(joined.node_fingerprint, fingerprint(&key));
        assert_eq!(joined.url, base);
        // Той самий текст повторно оновлює налаштування, а не множить рядки.
        guest.relay_join(GUEST, &collective, &text).await.unwrap();
        let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM collective_relays")
            .fetch_one(&guest.pool)
            .await
            .unwrap();
        assert_eq!(rows, 1);
    }

    #[tokio::test]
    async fn damaged_share_text_is_rejected() {
        let (store, _dir, collective) = owner_with_collective().await;
        let valid = encode_relay("https://relay.invalid/", &[7; 32]);
        for bad in [
            String::new(),
            "EWSYNC1.AAAA".to_owned(),
            "EWRELAY1.!!!".to_owned(),
            // не той розмір ключа
            encode_relay("https://relay.invalid/", &[7; 31]),
            // небезпечна адреса
            encode_relay("http://relay.example/", &[7; 32]),
            encode_relay("ftp://relay.example/", &[7; 32]),
            // облікові дані, запит і фрагмент в адресі
            encode_relay("https://user:pass@relay.example/", &[7; 32]),
            encode_relay("https://user@relay.example/", &[7; 32]),
            encode_relay("https://relay.example/?token=x", &[7; 32]),
            encode_relay("https://relay.example/#frag", &[7; 32]),
            // зайвий хвіст
            format!("{valid}AA"),
        ] {
            assert!(
                matches!(
                    store.relay_join(OWNER, &collective, &bad).await,
                    Err(CollectiveStoreError::InvalidText)
                ),
                "{bad}"
            );
        }
        assert_eq!(store.relay_status(OWNER, &collective).await.unwrap(), None);
        assert!(matches!(
            store.relay_share(OWNER, &collective).await,
            Err(CollectiveStoreError::Rejected(_))
        ));
    }

    #[tokio::test]
    async fn disable_removes_settings() {
        let (store, _dir, collective) = owner_with_collective().await;
        store
            .relay_join(
                OWNER,
                &collective,
                &encode_relay("https://relay.invalid/", &[7; 32]),
            )
            .await
            .unwrap();
        assert!(store
            .relay_status(OWNER, &collective)
            .await
            .unwrap()
            .is_some());
        store.relay_disable(OWNER, &collective).await.unwrap();
        assert_eq!(store.relay_status(OWNER, &collective).await.unwrap(), None);
        // Повторне вимкнення — не помилка.
        store.relay_disable(OWNER, &collective).await.unwrap();
        assert!(matches!(
            store.relay_disable(OWNER, "ZZZZZZZZZZ").await,
            Err(CollectiveStoreError::CollectiveNotFound)
        ));
    }

    #[tokio::test]
    async fn join_does_not_repin_a_different_key() {
        let (store, _dir, collective) = owner_with_collective().await;
        let first = encode_relay("https://relay.invalid/", &[7; 32]);
        store.relay_join(OWNER, &collective, &first).await.unwrap();
        sqlx::query("UPDATE collective_relays SET cursor_member = 5, last_code = 'ok'")
            .execute(&store.pool)
            .await
            .unwrap();
        for other in [
            encode_relay("https://relay.invalid/", &[8; 32]),
            encode_relay("https://other.invalid/", &[7; 32]),
        ] {
            assert!(matches!(
                store.relay_join(OWNER, &collective, &other).await,
                Err(CollectiveStoreError::Rejected(
                    "Ретранслятор уже підключено з іншим ключем — спершу вимкніть його"
                ))
            ));
        }
        // Той самий ключ і адреса — без змін (курсори й журнал обміну цілі).
        let status = store.relay_join(OWNER, &collective, &first).await.unwrap();
        assert_eq!(status.last_code.as_deref(), Some("ok"));
        let key: Vec<u8> = sqlx::query_scalar("SELECT node_key FROM collective_relays")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert_eq!(key, vec![7u8; 32]);
        let cursor: i64 = sqlx::query_scalar("SELECT cursor_member FROM collective_relays")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert_eq!(cursor, 5);
        // Після вимкнення новий ключ приймається.
        store.relay_disable(OWNER, &collective).await.unwrap();
        let other = encode_relay("https://relay.invalid/", &[8; 32]);
        store.relay_join(OWNER, &collective, &other).await.unwrap();
    }

    // ---- Синхронізація через ретранслятор (Завдання 6) ----

    const NEWBIE: &str = "profile-cccccccccccccccccccccccc";
    const COLUMNS: [&str; 2] = ["Підрозділ", "Стан"];

    fn change(state: &str) -> String {
        format!(
            r#"{{"v":1,"rows":[{{"key":"r1","kind":"upsert","values":{{"Підрозділ":"1 рота","Стан":"{state}"}}}}]}}"#
        )
    }

    /// Справжній час: вузол перевіряє свіжість запиту своїм годинником.
    fn real_now() -> i64 {
        chrono::Utc::now().timestamp()
    }

    /// Ще один профіль у колективі: запрошення від `inviter` (будь-який учасник).
    async fn admit(
        inviter: &CollectiveStore,
        inviter_profile: &str,
        collective: &str,
        profile: &str,
        name: &str,
    ) -> (CollectiveStore, tempfile::TempDir) {
        let (store, dir) = node(profile).await;
        let invitation = inviter
            .create_invitation(inviter_profile, password(), collective, 24, UNIX)
            .await
            .unwrap();
        let request = store
            .join_request(profile, password(), &invitation.text, name, UNIX + 1)
            .await
            .unwrap();
        let admission = inviter
            .admit(
                inviter_profile,
                password(),
                collective,
                &request.text,
                T1,
                UNIX + 2,
            )
            .await
            .unwrap();
        store
            .join_accept(profile, password(), &admission.text, T1)
            .await
            .unwrap();
        (store, dir)
    }

    /// Власник, учасник і таблиця власника, яку учасник отримав пакетом оновлення.
    async fn owner_guest_table() -> (
        CollectiveStore,
        CollectiveStore,
        Vec<tempfile::TempDir>,
        String,
        String,
    ) {
        let (owner, a, collective) = owner_with_collective().await;
        let (guest, b) = admit(&owner, OWNER, &collective, GUEST, "Синтетик Гість").await;
        let columns: Vec<String> = COLUMNS.iter().map(|c| (*c).to_owned()).collect();
        let table = owner
            .set_table(
                OWNER,
                &collective,
                None,
                "Облік",
                "C",
                "after-fact",
                Some(&columns),
                T1,
            )
            .await
            .unwrap();
        share_package(&owner, OWNER, &guest, GUEST, &collective).await;
        (owner, guest, vec![a, b], collective, table.fingerprint)
    }

    async fn share_package(
        from: &CollectiveStore,
        from_profile: &str,
        to: &CollectiveStore,
        to_profile: &str,
        collective: &str,
    ) {
        let package = from
            .sync_export(from_profile, password(), collective, UNIX + 5)
            .await
            .unwrap();
        to.sync_import(to_profile, password(), &package.text, UNIX + 6)
            .await
            .unwrap();
    }

    async fn report_via(
        store: &CollectiveStore,
        profile: &str,
        collective: &str,
        table: &str,
        transport: &str,
        operation: &str,
        now: i64,
    ) -> ReportOutcome {
        let prepared = store
            .report_prepare(profile, collective, table, transport, false, operation, now)
            .await
            .unwrap();
        assert!(prepared.allowed, "{}", prepared.message);
        let outcome = store
            .report_confirm(
                profile,
                password(),
                prepared.intent.as_deref().unwrap(),
                now,
            )
            .await
            .unwrap();
        assert!(outcome.allowed, "{}", outcome.message);
        outcome
    }

    async fn sync(store: &CollectiveStore, profile: &str, collective: &str) -> RelaySyncOutcome {
        store
            .relay_sync(profile, password(), collective, real_now())
            .await
            .unwrap()
    }

    async fn founder_fingerprint(store: &CollectiveStore, collective: &str) -> String {
        store
            .detail(OWNER, collective, UNIX)
            .await
            .unwrap()
            .members
            .into_iter()
            .find(|member| member.founder)
            .unwrap()
            .fingerprint
    }

    /// Стан проксі перед вузлом: куди пересилати, скільки `put` пропустити і чи відповідати
    /// відмовою платформи (як Cloudflare на ліміті).
    struct ProxyState {
        upstream: std::sync::Mutex<String>,
        puts: std::sync::atomic::AtomicUsize,
        put_limit: std::sync::atomic::AtomicUsize,
        refuse: std::sync::Mutex<Option<u16>>,
    }

    /// Вузол Relay на loopback за проксі: адреса проксі незмінна, вузол можна замінити
    /// (новий ключ), обірвати з'єднання після n-го `put` або відповісти 429.
    struct TestRelay {
        url: String,
        key: [u8; KEY_LEN],
        hosted: HostedCollective,
        state: std::sync::Arc<ProxyState>,
        dirs: Vec<tempfile::TempDir>,
        stops: Vec<tokio::sync::oneshot::Sender<()>>,
    }

    async fn start_node(
        hosted: &HostedCollective,
    ) -> (
        String,
        [u8; KEY_LEN],
        tokio::sync::oneshot::Sender<()>,
        tempfile::TempDir,
    ) {
        let dir = tempfile::tempdir().unwrap();
        let node = RelayNode::open(dir.path(), vec![hosted.clone()], 1 << 20).unwrap();
        let key = node.node_public();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/", listener.local_addr().unwrap());
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        tokio::spawn(serve(listener, Some(node), async {
            let _ = stopped.await;
        }));
        (base, key, stop, dir)
    }

    async fn proxy(
        state: std::sync::Arc<ProxyState>,
        request: hyper::Request<hyper::body::Incoming>,
    ) -> std::result::Result<
        hyper::Response<http_body_util::Full<hyper::body::Bytes>>,
        std::io::Error,
    > {
        use http_body_util::BodyExt;
        use std::sync::atomic::Ordering;
        let path = request.uri().path().trim_start_matches('/').to_owned();
        if let Some(status) = *state.refuse.lock().unwrap() {
            return Ok(hyper::Response::builder()
                .status(status)
                .body(http_body_util::Full::new(hyper::body::Bytes::from_static(
                    b"error code: 1027",
                )))
                .unwrap());
        }
        if path.ends_with("/put")
            && state.puts.fetch_add(1, Ordering::SeqCst) >= state.put_limit.load(Ordering::SeqCst)
        {
            // Обрив з'єднання: клієнт бачить мережеву помилку.
            return Err(std::io::Error::other("обрив"));
        }
        let body = request
            .into_body()
            .collect()
            .await
            .map_err(std::io::Error::other)?
            .to_bytes();
        let upstream = state.upstream.lock().unwrap().clone();
        let response = reqwest::Client::new()
            .post(format!("{upstream}{path}"))
            .body(body.to_vec())
            .send()
            .await
            .map_err(std::io::Error::other)?;
        let status = response.status().as_u16();
        let bytes = response.bytes().await.map_err(std::io::Error::other)?;
        Ok(hyper::Response::builder()
            .status(status)
            .body(http_body_util::Full::new(bytes))
            .unwrap())
    }

    impl TestRelay {
        async fn start(owner: &CollectiveStore, collective: &str) -> Self {
            let hosted = HostedCollective {
                collective: collective.to_owned(),
                founder: founder_fingerprint(owner, collective).await,
            };
            let (base, key, stop, dir) = start_node(&hosted).await;
            let state = std::sync::Arc::new(ProxyState {
                upstream: std::sync::Mutex::new(base),
                puts: std::sync::atomic::AtomicUsize::new(0),
                put_limit: std::sync::atomic::AtomicUsize::new(usize::MAX),
                refuse: std::sync::Mutex::new(None),
            });
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}/", listener.local_addr().unwrap());
            let shared = state.clone();
            tokio::spawn(async move {
                loop {
                    let Ok((stream, _)) = listener.accept().await else {
                        return;
                    };
                    let state = shared.clone();
                    tokio::spawn(async move {
                        let service = hyper::service::service_fn(move |request| {
                            proxy(state.clone(), request)
                        });
                        let _ = hyper::server::conn::http1::Builder::new()
                            .serve_connection(hyper_util::rt::TokioIo::new(stream), service)
                            .await;
                    });
                }
            });
            Self {
                url,
                key,
                hosted,
                state,
                dirs: vec![dir],
                stops: vec![stop],
            }
        }

        /// Рядок `EWRELAY1.` з адресою проксі й ключем першого вузла.
        fn share_text(&self) -> String {
            encode_relay(&self.url, &self.key)
        }

        /// Пропустити лише `n` запитів `put`, далі обривати з'єднання.
        fn allow_puts(&self, n: usize) {
            use std::sync::atomic::Ordering;
            self.state.puts.store(0, Ordering::SeqCst);
            self.state.put_limit.store(n, Ordering::SeqCst);
        }

        fn refuse(&self, status: Option<u16>) {
            *self.state.refuse.lock().unwrap() = status;
        }

        /// Той самий адрес, інший вузол (інший ключ).
        async fn replace_node(&mut self) {
            let (base, key, stop, dir) = start_node(&self.hosted).await;
            assert_ne!(key, self.key);
            *self.state.upstream.lock().unwrap() = base;
            self.dirs.push(dir);
            self.stops.push(stop);
        }

        /// Усі байти, які вузли зберегли на диску.
        fn stored_bytes(&self) -> Vec<u8> {
            let mut out = Vec::new();
            for dir in &self.dirs {
                for entry in std::fs::read_dir(dir.path()).unwrap() {
                    let path = entry.unwrap().path();
                    if path.is_file() {
                        out.extend(std::fs::read(path).unwrap());
                    }
                }
            }
            out
        }
    }

    async fn join_relay(
        store: &CollectiveStore,
        profile: &str,
        collective: &str,
        relay: &TestRelay,
    ) {
        store
            .relay_join(profile, collective, &relay.share_text())
            .await
            .unwrap();
    }

    async fn outbox(store: &CollectiveStore, profile: &str, collective: &str) -> usize {
        store
            .relay_status(profile, collective)
            .await
            .unwrap()
            .unwrap()
            .outbox
    }

    #[tokio::test]
    async fn guest_report_reaches_owner_through_relay() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let relay = TestRelay::start(&owner, &collective).await;
        join_relay(&owner, OWNER, &collective, &relay).await;
        join_relay(&guest, GUEST, &collective, &relay).await;
        let first = sync(&owner, OWNER, &collective).await;
        assert_eq!(
            (first.allowed, first.code),
            (true, "ok"),
            "{}",
            first.message
        );

        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "relay",
            &change("на марші"),
            real_now(),
        )
        .await;
        assert_eq!(outbox(&guest, GUEST, &collective).await, 1);
        let sent = sync(&guest, GUEST, &collective).await;
        assert_eq!(
            (sent.code, sent.sent, sent.outbox),
            ("ok", 1, 0),
            "{}",
            sent.message
        );

        let got = sync(&owner, OWNER, &collective).await;
        assert_eq!((got.code, got.received, got.rejected), ("ok", 1, 0));
        let data = owner
            .read_table(OWNER, password(), &collective, &table)
            .await
            .unwrap();
        assert_eq!(data.rejected, 0);
        assert_eq!(data.changes.len(), 1);
        assert!(!data.changes[0].mine);
        assert_eq!(
            data.changes[0].rows[0]
                .values
                .get("Стан")
                .map(String::as_str),
            Some("на марші")
        );
        // Адресат підтвердив — на вузлі пакета більше немає.
        let again = sync(&owner, OWNER, &collective).await;
        assert_eq!((again.code, again.received), ("ok", 0));
        let status = owner
            .relay_status(OWNER, &collective)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(status.last_code.as_deref(), Some("ok"));
        assert!(status.last_sync_at.is_some());

        // Рішення 3: імена учасників на вузол не потрапили.
        let stored = relay.stored_bytes();
        assert!(!stored.is_empty());
        for name in ["Синтетик Гість", "Синтетик Власник"] {
            assert!(
                !stored.windows(name.len()).any(|w| w == name.as_bytes()),
                "{name}"
            );
        }
    }

    /// Живий WAN: дві бази, справжній вбудований сервер EasyWAR (Cloudflare). Засновник вмикає
    /// обмін, застосунок учасника вмикає його сам автоперевіркою, звіт учасника доходить
    /// засновнику. Синтетичний колектив; запуск лише явно:
    /// `EASYWAR_LIVE_RELAY=1 cargo test --locked live_builtin_relay -- --ignored`.
    #[tokio::test]
    #[ignore = "мережа: справжній сервер EasyWAR"]
    async fn live_builtin_relay_member_report_reaches_founder() {
        if std::env::var("EASYWAR_LIVE_RELAY").as_deref() != Ok("1") {
            return;
        }
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let enabled = owner
            .relay_enable_builtin(OWNER, &collective, password(), real_now())
            .await
            .unwrap();
        assert_eq!(
            (enabled.allowed, enabled.code),
            (true, "ok"),
            "{}",
            enabled.message
        );
        let auto = guest
            .relay_auto_check(GUEST, &collective, password(), real_now())
            .await
            .unwrap();
        assert!(matches!(auto, RelayAutoOutcome::Enabled(_)), "{auto:?}");
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "relay",
            &change("живий WAN"),
            real_now(),
        )
        .await;
        let sent = sync(&guest, GUEST, &collective).await;
        assert_eq!((sent.code, sent.sent), ("ok", 1), "{}", sent.message);
        let got = sync(&owner, OWNER, &collective).await;
        assert_eq!(
            (got.code, got.received, got.rejected),
            ("ok", 1, 0),
            "{}",
            got.message
        );
        let data = owner
            .read_table(OWNER, password(), &collective, &table)
            .await
            .unwrap();
        assert_eq!(
            data.changes[0].rows[0]
                .values
                .get("Стан")
                .map(String::as_str),
            Some("живий WAN")
        );
    }

    /// Вузол застосунку учасника на loopback (як `collective_lan::Service`): вузол, сусід
    /// для таблиці сусідів і тека даних.
    async fn lan_node(
        store: &CollectiveStore,
    ) -> (crate::collective_sync::LanNode, LanPeer, tempfile::TempDir) {
        let dir = tempfile::tempdir().unwrap();
        let node = RelayNode::open(dir.path(), Vec::<HostedCollective>::new(), 1 << 20).unwrap();
        let node_key = node.node_public();
        let node = std::sync::Arc::new(std::sync::Mutex::new(node));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let shared = store.lan.clone();
        let observer: crate::pair_relay::RelayObserver =
            std::sync::Arc::new(move |action, body, reply| {
                shared.observe(action, body, reply, real_now())
            });
        tokio::spawn(crate::pair_relay::serve_relay_only(
            listener,
            node.clone(),
            Some(observer),
            std::future::pending(),
        ));
        let peer = LanPeer {
            addr,
            node_key,
            seen_at: real_now(),
        };
        (node, peer, dir)
    }

    async fn lan_outbox(store: &CollectiveStore, profile: &str, collective: &str) -> usize {
        store
            .detail(profile, collective, UNIX)
            .await
            .unwrap()
            .outbox
    }

    #[tokio::test]
    async fn migration_0029_creates_lan_cursor_table_cascading_with_collective() {
        let (store, _dir, collective) = owner_with_collective().await;
        let columns: Vec<String> =
            sqlx::query_scalar("SELECT name FROM pragma_table_info('collective_lan_cursors')")
                .fetch_all(&store.pool)
                .await
                .unwrap();
        assert_eq!(
            columns,
            [
                "profile_id",
                "collective_id",
                "node_key",
                "cursor_member",
                "cursor_collective",
                "last_seen_at"
            ]
        );
        let (collective_id, _) = store.find_collective(OWNER, &collective).await.unwrap();
        sqlx::query(
            "INSERT INTO collective_lan_cursors
                 (profile_id, collective_id, node_key, last_seen_at)
             VALUES (?, ?, ?, '2026-12-07T00:00:00Z')",
        )
        .bind(OWNER)
        .bind(collective_id.as_slice())
        .bind(vec![7u8; KEY_LEN])
        .execute(&store.pool)
        .await
        .unwrap();
        sqlx::query("DELETE FROM collectives WHERE profile_id = ?")
            .bind(OWNER)
            .execute(&store.pool)
            .await
            .unwrap();
        let left: i64 = sqlx::query_scalar("SELECT count(*) FROM collective_lan_cursors")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert_eq!(left, 0);
    }

    /// Локальна мережа без жодного сервера: звіт учасника лягає в його власний вузол,
    /// застосунок засновника сам забирає його звідти й підтверджує; після підтвердження
    /// конверт зникає з черги відправки учасника.
    #[tokio::test]
    async fn lan_member_report_reaches_founder_without_any_server() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        let (owner_node, _owner_peer, _a) = lan_node(&owner).await;
        let (guest_node, guest_peer, _b) = lan_node(&guest).await;
        let owner_keys = owner
            .lan_secrets(OWNER, password(), collective_id)
            .await
            .unwrap();
        let guest_keys = guest
            .lan_secrets(GUEST, password(), collective_id)
            .await
            .unwrap();
        let now = real_now();

        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "lan",
            &change("у локальній мережі"),
            now,
        )
        .await;
        assert_eq!(lan_outbox(&guest, GUEST, &collective).await, 1);
        let published = guest
            .lan_round(GUEST, collective_id, &guest_keys, &guest_node, &[], now)
            .await
            .unwrap();
        assert_eq!((published.published, published.delivered), (1, 0));
        // Повторний захід нічого не дублює.
        let again = guest
            .lan_round(GUEST, collective_id, &guest_keys, &guest_node, &[], now)
            .await
            .unwrap();
        assert_eq!(again.published, 0);

        let got = owner
            .lan_round(
                OWNER,
                collective_id,
                &owner_keys,
                &owner_node,
                &[guest_peer],
                now,
            )
            .await
            .unwrap();
        assert_eq!((got.received, got.peers), (1, 1));
        let data = owner
            .read_table(OWNER, password(), &collective, &table)
            .await
            .unwrap();
        assert_eq!(data.rejected, 0);
        assert_eq!(
            data.changes[0].rows[0]
                .values
                .get("Стан")
                .map(String::as_str),
            Some("у локальній мережі")
        );
        // Той самий сусід удруге нічого нового не приносить (курсор і підтвердження).
        let twice = owner
            .lan_round(
                OWNER,
                collective_id,
                &owner_keys,
                &owner_node,
                &[guest_peer],
                now,
            )
            .await
            .unwrap();
        assert_eq!(twice.received, 0);

        // Вузол учасника бачив підписані запити засновника: інтерфейс знає, хто саме поруч.
        let status = guest.lan_status(GUEST, 1, &collective, now).await.unwrap();
        assert_eq!(
            status.nearby_members,
            vec![founder_fingerprint(&owner, &collective).await]
        );
        assert!(!status.active);
        let stale = guest
            .lan_status(
                GUEST,
                1,
                &collective,
                // Запас на час самого тесту: вузол позначає запит справжнім годинником.
                now + crate::collective_lan::PEER_TTL_SECONDS + 60,
            )
            .await
            .unwrap();
        assert!(stale.nearby_members.is_empty());

        // Засновник підтвердив на вузлі учасника — черга учасника порожня, WAN не потрібен.
        let done = guest
            .lan_round(GUEST, collective_id, &guest_keys, &guest_node, &[], now)
            .await
            .unwrap();
        assert_eq!(done.delivered, 1);
        assert_eq!(lan_outbox(&guest, GUEST, &collective).await, 0);
    }

    /// Увесь фоновий шлях на справжніх сокетах (loopback): два застосунки оголошують себе
    /// маяками UDP, знаходять одне одного за міткою колективу й обмінюються через свої вузли
    /// HTTP. Жодних адрес ніхто не задає, крім цілі маяка (у застосунку — широкомовна).
    #[tokio::test]
    async fn lan_services_find_each_other_by_beacon_and_exchange() {
        use crate::collective_lan::{tick, Service};
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let loopback: std::net::SocketAddr = "127.0.0.1:0".parse().unwrap();
        let (dir_a, dir_b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let a = Service::start(dir_a.path(), owner.lan.clone(), loopback)
            .await
            .unwrap();
        let b = Service::start(dir_b.path(), guest.lan.clone(), loopback)
            .await
            .unwrap();
        a.set_targets(vec![b.beacon_addr().unwrap()]);
        b.set_targets(vec![a.beacon_addr().unwrap()]);
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "lan",
            &change("знайшлися самі"),
            real_now(),
        )
        .await;
        let (mut keys_a, mut keys_b) = (Default::default(), Default::default());
        let mut delivered = false;
        for _ in 0..40 {
            tick(&guest, GUEST, &password(), &b, &mut keys_b, real_now()).await;
            tick(&owner, OWNER, &password(), &a, &mut keys_a, real_now()).await;
            let got = owner
                .read_table(OWNER, password(), &collective, &table)
                .await
                .unwrap();
            if got.changes.len() == 1 && lan_outbox(&guest, GUEST, &collective).await == 0 {
                assert_eq!(
                    got.changes[0].rows[0]
                        .values
                        .get("Стан")
                        .map(String::as_str),
                    Some("знайшлися самі")
                );
                delivered = true;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        assert!(delivered, "зміна не дійшла локальною мережею");
        // Обидва бачать одне одного поруч, і учасник знає, що поруч саме засновник.
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        assert_eq!(owner.lan.nearby(&collective_id, real_now()), 1);
        assert_eq!(guest.lan.nearby(&collective_id, real_now()), 1);
        let status = guest
            .lan_status(GUEST, 1, &collective, real_now())
            .await
            .unwrap();
        assert_eq!(
            status.nearby_members,
            vec![founder_fingerprint(&owner, &collective).await]
        );
    }

    /// Зміна засновника адресована всім: учасник забирає її з вузла засновника; щойно всі
    /// інші учасники дочитали вузол після появи конверта, він зникає з черги відправки.
    #[tokio::test]
    async fn lan_founder_change_reaches_member_and_leaves_the_queue() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        let (owner_node, owner_peer, _a) = lan_node(&owner).await;
        let (guest_node, _guest_peer, _b) = lan_node(&guest).await;
        let owner_keys = owner
            .lan_secrets(OWNER, password(), collective_id)
            .await
            .unwrap();
        let guest_keys = guest
            .lan_secrets(GUEST, password(), collective_id)
            .await
            .unwrap();
        let now = real_now();
        report_via(
            &owner,
            OWNER,
            &collective,
            &table,
            "lan",
            &change("від засновника"),
            now,
        )
        .await;
        // Конверт ліг у вузол засновника трохи раніше, ніж учасник його дочитав.
        let first = owner
            .lan_round(OWNER, collective_id, &owner_keys, &owner_node, &[], now - 5)
            .await
            .unwrap();
        assert_eq!((first.published, first.delivered), (1, 0));
        let got = guest
            .lan_round(
                GUEST,
                collective_id,
                &guest_keys,
                &guest_node,
                &[owner_peer],
                now,
            )
            .await
            .unwrap();
        assert_eq!((got.received, got.peers), (1, 1));
        let data = guest
            .read_table(GUEST, password(), &collective, &table)
            .await
            .unwrap();
        assert_eq!(
            data.changes[0].rows[0]
                .values
                .get("Стан")
                .map(String::as_str),
            Some("від засновника")
        );
        let done = owner
            .lan_round(OWNER, collective_id, &owner_keys, &owner_node, &[], now)
            .await
            .unwrap();
        assert_eq!(done.delivered, 1);
        assert_eq!(lan_outbox(&owner, OWNER, &collective).await, 0);
    }

    /// Передача далі: автора вже немає поруч, а третій учасник забирає його зміну з вузла
    /// того, хто встиг її отримати. Конверт одному адресатові так не передається.
    #[tokio::test]
    async fn lan_third_member_gets_the_change_from_a_member_who_already_has_it() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let (newbie, _n) = admit(&owner, OWNER, &collective, NEWBIE, "Синтетик Новачок").await;
        share_package(&owner, OWNER, &guest, GUEST, &collective).await;
        share_package(&owner, OWNER, &newbie, NEWBIE, &collective).await;
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        let (owner_node, owner_peer, _a) = lan_node(&owner).await;
        let (guest_node, guest_peer, _b) = lan_node(&guest).await;
        let (newbie_node, _newbie_peer, _c) = lan_node(&newbie).await;
        let mut keys = Vec::new();
        for (store, profile) in [(&owner, OWNER), (&guest, GUEST), (&newbie, NEWBIE)] {
            keys.push(
                store
                    .lan_secrets(profile, password(), collective_id)
                    .await
                    .unwrap(),
            );
        }
        let now = real_now();
        // Зміна засновника — усім; доповідь учасника — лише засновникові.
        report_via(
            &owner,
            OWNER,
            &collective,
            &table,
            "lan",
            &change("від засновника"),
            now,
        )
        .await;
        owner
            .lan_round(OWNER, collective_id, &keys[0], &owner_node, &[], now - 5)
            .await
            .unwrap();
        let got = guest
            .lan_round(
                GUEST,
                collective_id,
                &keys[1],
                &guest_node,
                &[owner_peer],
                now - 3,
            )
            .await
            .unwrap();
        // Отримане за цей самий захід ще не виставлене: воно лягає у вузол наступним.
        assert_eq!((got.received, got.forwarded), (1, 0));
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "lan",
            &change("від гостя"),
            now,
        )
        .await;
        let passed = guest
            .lan_round(GUEST, collective_id, &keys[1], &guest_node, &[], now - 2)
            .await
            .unwrap();
        assert_eq!((passed.published, passed.forwarded), (1, 1));
        // Повторний захід нічого не дублює.
        let again = guest
            .lan_round(GUEST, collective_id, &keys[1], &guest_node, &[], now - 1)
            .await
            .unwrap();
        assert_eq!((again.published, again.forwarded), (0, 0));

        // Засновника поруч уже немає: новачок бачить лише вузол гостя.
        let late = newbie
            .lan_round(
                NEWBIE,
                collective_id,
                &keys[2],
                &newbie_node,
                &[guest_peer],
                now,
            )
            .await
            .unwrap();
        assert_eq!((late.received, late.peers), (1, 1));
        let data = newbie
            .read_table(NEWBIE, password(), &collective, &table)
            .await
            .unwrap();
        assert_eq!(data.changes.len(), 1);
        assert_eq!(
            data.changes[0].rows[0]
                .values
                .get("Стан")
                .map(String::as_str),
            Some("від засновника")
        );
        // Доповідь гостя засновникові у вузлі гостя є, але новачкові вона не дісталась.
        let ops: i64 =
            sqlx::query_scalar("SELECT count(*) FROM collective_table_ops WHERE profile_id = ?")
                .bind(NEWBIE)
                .fetch_one(&newbie.pool)
                .await
                .unwrap();
        assert_eq!(ops, 1);
    }

    /// Вільний порт UDP на loopback для маяків запрошення в перевірці.
    async fn pair_lan() -> crate::collective_pair::PairLan {
        let probe = tokio::net::UdpSocket::bind("127.0.0.1:0").await.unwrap();
        let at = probe.local_addr().unwrap();
        drop(probe);
        crate::collective_pair::PairLan {
            listen_at: at,
            targets: vec![at],
        }
    }

    /// Вступ за кодом у локальній мережі: запрошувач показує код, новий учасник його вводить,
    /// запрошувач підтверджує — і новий учасник у колективі з таблицями, без пересланих текстів.
    #[tokio::test]
    async fn pair_by_code_in_lan_admits_the_guest_after_the_inviter_confirms() {
        use crate::collective_pair::{answer, guest_join, host_open, host_run};
        let (owner, _guest, _dirs, collective, table) = owner_guest_table().await;
        let (newbie, _n) = node(NEWBIE).await;
        let lan = pair_lan().await;
        let open = host_open(None).await.unwrap();
        assert!(!open.via_server());
        let code = open.code();
        assert_eq!(code.chars().filter(char::is_ascii_digit).count(), 6);
        // Запрошувач бачить, кого саме впускає.
        let asked = std::sync::Arc::new(std::sync::Mutex::new(None));
        let seen = asked.clone();
        let ask: crate::collective_pair::Asker = std::sync::Arc::new(move |who| {
            *seen.lock().unwrap() = Some(who);
            Box::pin(async { true })
        });
        let (admitted, joined) = tokio::join!(
            host_run(
                &owner,
                OWNER,
                password(),
                &collective,
                open,
                &lan.targets,
                ask
            ),
            guest_join(
                &newbie,
                NEWBIE,
                password(),
                &code,
                "Синтетик Новачок",
                &lan,
                None,
                std::time::Duration::from_secs(15),
            ),
        );
        let (admitted, joined) = (admitted.unwrap(), joined.unwrap());
        let asked = asked.lock().unwrap().clone().unwrap();
        assert_eq!(asked.name.as_deref(), Some("Синтетик Новачок"));
        assert_eq!(asked.fingerprint, admitted.fingerprint);
        assert_eq!(admitted.name.as_deref(), Some("Синтетик Новачок"));
        assert_eq!(joined.joined.collective.fingerprint, collective);
        assert!(joined.tables_received);
        assert_eq!(joined.via, "lan");
        let seen = owner.detail(OWNER, &collective, UNIX).await.unwrap();
        assert!(seen
            .members
            .iter()
            .any(|member| member.fingerprint == admitted.fingerprint));
        let detail = newbie.detail(NEWBIE, &collective, UNIX).await.unwrap();
        assert_eq!(detail.members.len(), 3);
        assert_eq!(detail.tables.len(), 1);
        assert_eq!(detail.tables[0].fingerprint, table);
        let _ = answer(true);
    }

    /// Запрошувач відхилив: ключів ніхто не отримує, у журналі нікого нового.
    #[tokio::test]
    async fn pair_by_code_declined_by_the_inviter_admits_nobody() {
        use crate::collective_pair::{answer, guest_join, host_open, host_run};
        let (owner, _guest, _dirs, collective, _table) = owner_guest_table().await;
        let (newbie, _n) = node(NEWBIE).await;
        let lan = pair_lan().await;
        let open = host_open(None).await.unwrap();
        let code = open.code();
        let (host, guest) = tokio::join!(
            host_run(
                &owner,
                OWNER,
                password(),
                &collective,
                open,
                &lan.targets,
                answer(false)
            ),
            guest_join(
                &newbie,
                NEWBIE,
                password(),
                &code,
                "Синтетик Чужий",
                &lan,
                None,
                std::time::Duration::from_secs(15),
            ),
        );
        assert!(host.unwrap_err().contains("не впустили"));
        assert!(guest.unwrap_err().contains("не підтвердив"));
        assert_eq!(
            owner
                .detail(OWNER, &collective, UNIX)
                .await
                .unwrap()
                .members
                .len(),
            2
        );
        assert!(newbie.lan_collectives(NEWBIE).await.is_empty());
    }

    /// Код одноразовий: одна спроба з не тим кодом закриває запрошення, ніхто не вступає,
    /// і запрошувача навіть не питають.
    #[tokio::test]
    async fn pair_by_code_wrong_code_closes_the_invitation_and_admits_nobody() {
        use crate::collective_pair::{answer, guest_join, host_open, host_run};
        let (owner, _guest, _dirs, collective, _table) = owner_guest_table().await;
        let (newbie, _n) = node(NEWBIE).await;
        let lan = pair_lan().await;
        let open = host_open(None).await.unwrap();
        let digits: Vec<char> = open.code().chars().filter(char::is_ascii_digit).collect();
        // Та сама скринька (перші дві цифри), інший секрет.
        let last = char::from_digit((digits[5].to_digit(10).unwrap() + 1) % 10, 10).unwrap();
        let wrong: String = digits[..5].iter().chain([&last]).collect();
        let (host, guest) = tokio::join!(
            host_run(
                &owner,
                OWNER,
                password(),
                &collective,
                open,
                &lan.targets,
                answer(true)
            ),
            guest_join(
                &newbie,
                NEWBIE,
                password(),
                &wrong,
                "Синтетик Чужий",
                &lan,
                None,
                std::time::Duration::from_secs(4),
            ),
        );
        assert!(host.unwrap_err().contains("не той код"));
        assert!(guest.unwrap_err().contains("Код не підійшов"));
        assert_eq!(
            owner
                .detail(OWNER, &collective, UNIX)
                .await
                .unwrap()
                .members
                .len(),
            2
        );
        assert!(newbie.lan_collectives(NEWBIE).await.is_empty());
    }

    /// Через сервер EasyWAR: поруч запрошувача немає, новий учасник знаходить скриньку на
    /// сервері за тим самим кодом (сервер зустрічі — локальний `pair_relay::serve`).
    #[tokio::test]
    async fn pair_by_code_through_the_server_when_the_inviter_is_not_nearby() {
        use crate::collective_pair::{answer, guest_join, host_open, host_run, PairWan};
        let (owner, _guest, _dirs, collective, _table) = owner_guest_table().await;
        let (newbie, _n) = node(NEWBIE).await;
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let wan = PairWan {
            base: format!("http://{}/", listener.local_addr().unwrap()),
        };
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        tokio::spawn(crate::pair_relay::serve(listener, None, async {
            let _ = stopped.await;
        }));
        let open = host_open(Some(&wan)).await.unwrap();
        assert!(open.via_server());
        let code = open.code();
        // Маяки запрошувача йдуть туди, де новий учасник не слухає: «не поруч».
        let host_lan = pair_lan().await;
        let guest_lan = pair_lan().await;
        let (admitted, joined) = tokio::join!(
            host_run(
                &owner,
                OWNER,
                password(),
                &collective,
                open,
                &host_lan.targets,
                answer(true)
            ),
            guest_join(
                &newbie,
                NEWBIE,
                password(),
                &code,
                "Синтетик Далекий",
                &guest_lan,
                Some(&wan),
                std::time::Duration::from_millis(600),
            ),
        );
        let (admitted, joined) = (admitted.unwrap(), joined.unwrap());
        assert_eq!(joined.via, "server");
        assert!(joined.tables_received);
        assert_eq!(admitted.name.as_deref(), Some("Синтетик Далекий"));
        assert_eq!(
            newbie
                .detail(NEWBIE, &collective, UNIX)
                .await
                .unwrap()
                .members
                .len(),
            3
        );
        let _ = stop.send(());
    }

    /// Сервер EasyWAR ще без `/v1/pair/*` (Worker не оновлено): запрошення не ламається, код
    /// діє поруч, а новий учасник не поруч отримує зрозумілу відмову.
    #[tokio::test]
    async fn pair_by_code_falls_back_to_lan_while_the_server_has_no_pairing() {
        use crate::collective_pair::{answer, guest_join, host_open, host_run, PairWan};
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let (owner, _guest, _dirs, collective, _table) = owner_guest_table().await;
        let (newbie, _n) = node(NEWBIE).await;
        // Старий Worker: на будь-який шлях — 404 not-found.
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let wan = PairWan {
            base: format!("http://{}/", listener.local_addr().unwrap()),
        };
        tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                tokio::spawn(async move {
                    let mut buffer = [0u8; 4096];
                    let _ = socket.read(&mut buffer).await;
                    let _ = socket
                        .write_all(b"HTTP/1.1 404 Not Found\r\ncontent-length: 9\r\nconnection: close\r\n\r\nnot-found")
                        .await;
                });
            }
        });
        let open = host_open(Some(&wan)).await.unwrap();
        assert!(
            !open.via_server(),
            "без маршруту на сервері код — лише поруч"
        );
        // Не поруч: новий учасник іде на сервер і чує, що запрошувача не знайдено.
        let far = guest_join(
            &newbie,
            NEWBIE,
            password(),
            &open.code(),
            "Синтетик",
            &pair_lan().await,
            Some(&wan),
            std::time::Duration::from_millis(500),
        )
        .await;
        assert!(far.unwrap_err().contains("ні поруч, ні через сервер"));
        // Поруч той самий код працює.
        let lan = pair_lan().await;
        let code = open.code();
        let (admitted, joined) = tokio::join!(
            host_run(
                &owner,
                OWNER,
                password(),
                &collective,
                open,
                &lan.targets,
                answer(true)
            ),
            guest_join(
                &newbie,
                NEWBIE,
                password(),
                &code,
                "Синтетик Поруч",
                &lan,
                Some(&wan),
                std::time::Duration::from_secs(15),
            ),
        );
        assert_eq!(admitted.unwrap().name.as_deref(), Some("Синтетик Поруч"));
        assert_eq!(joined.unwrap().via, "lan");
    }

    /// Справжній сервер EasyWAR: вступ за кодом через вбудований ретранслятор (після
    /// розгортання Worker з `/v1/pair/*`). Синтетичний колектив; запуск лише явно:
    /// `EASYWAR_LIVE_RELAY=1 cargo test --locked live_builtin_relay -- --ignored`.
    #[tokio::test]
    #[ignore = "мережа: справжній сервер EasyWAR"]
    async fn live_builtin_relay_pair_by_code_through_the_server() {
        use crate::collective_pair::{answer, guest_join, host_open, host_run, PairWan};
        if std::env::var("EASYWAR_LIVE_RELAY").as_deref() != Ok("1") {
            return;
        }
        let (owner, _guest, _dirs, collective, _table) = owner_guest_table().await;
        let (newbie, _n) = node(NEWBIE).await;
        let wan = PairWan::builtin();
        let open = host_open(Some(&wan)).await.unwrap();
        assert!(
            open.via_server(),
            "сервер EasyWAR не відкрив скриньку: Worker не оновлено?"
        );
        let code = open.code();
        let (host_lan, guest_lan) = (pair_lan().await, pair_lan().await);
        let (admitted, joined) = tokio::join!(
            host_run(
                &owner,
                OWNER,
                password(),
                &collective,
                open,
                &host_lan.targets,
                answer(true)
            ),
            guest_join(
                &newbie,
                NEWBIE,
                password(),
                &code,
                "Синтетик Далекий",
                &guest_lan,
                Some(&wan),
                std::time::Duration::from_millis(300),
            ),
        );
        let joined = joined.unwrap();
        assert_eq!(joined.via, "server");
        assert!(joined.tables_received);
        assert_eq!(admitted.unwrap().name.as_deref(), Some("Синтетик Далекий"));
    }

    /// Нікого поруч: зрозуміла відмова, а не зависання; хибний код відсіюється одразу.
    #[tokio::test]
    async fn pair_by_code_without_a_host_nearby_says_so() {
        use crate::collective_pair::guest_join;
        let (newbie, _n) = node(NEWBIE).await;
        let lan = pair_lan().await;
        let wait = std::time::Duration::from_millis(700);
        let alone = guest_join(
            &newbie,
            NEWBIE,
            password(),
            "12 3456",
            "Синтетик",
            &lan,
            None,
            wait,
        )
        .await;
        assert!(alone.unwrap_err().contains("Поруч не знайдено"));
        let malformed = guest_join(
            &newbie,
            NEWBIE,
            password(),
            "12345",
            "Синтетик",
            &lan,
            None,
            wait,
        )
        .await;
        assert!(malformed.unwrap_err().contains("6 цифр"));
    }

    /// Стандартно — лише приватні адреси; додаткові діапазони зберігаються в налаштуваннях,
    /// діють одразу, а непридатне не зберігається.
    #[tokio::test]
    async fn lan_ranges_default_to_private_and_extra_ones_are_validated() {
        let (store, _dir, _collective) = owner_with_collective().await;
        // Таблиця `settings` — з початкової схеми (у застосунку вона є завжди).
        sqlx::raw_sql(crate::database::INITIAL_SCHEMA_SQL)
            .execute(&store.pool)
            .await
            .unwrap();
        let start = store.lan_ranges().await.unwrap();
        assert_eq!(start.builtin.len(), 4);
        assert!(start.extra.is_empty() && store.lan.ranges().is_empty());

        let saved = store
            .lan_ranges_save(
                vec![
                    " 100.64.9.9/10 ".to_owned(),
                    String::new(),
                    "100.64.0.0/10".to_owned(),
                    "203.0.113.0/24".to_owned(),
                ],
                UNIX,
            )
            .await
            .unwrap();
        assert_eq!(saved.extra, ["100.64.0.0/10", "203.0.113.0/24"]);
        assert_eq!(store.lan.ranges().len(), 2);

        // Помилка в одному рядку — нічого не змінюється.
        let bad = store
            .lan_ranges_save(vec!["10.9.0.0/16".to_owned(), "0.0.0.0/0".to_owned()], UNIX)
            .await;
        assert!(
            matches!(bad, Err(CollectiveStoreError::InvalidLanRange(text)) if text == "0.0.0.0/0")
        );
        let many: Vec<String> = (1..=9).map(|n| format!("100.{n}.0.0/16")).collect();
        assert!(matches!(
            store.lan_ranges_save(many, UNIX).await,
            Err(CollectiveStoreError::TooManyLanRanges)
        ));
        assert_eq!(store.lan_ranges().await.unwrap().extra, saved.extra);

        // Записане в базі в обхід перевірки на читанні відсіюється.
        sqlx::query(
            "UPDATE settings SET value_json = ? WHERE key = 'collectives.lan.extra_ranges'",
        )
        .bind(r#"["0.0.0.0/0","100.64.0.0/10","не адреса"]"#)
        .execute(&store.pool)
        .await
        .unwrap();
        assert_eq!(store.lan_ranges().await.unwrap().extra, ["100.64.0.0/10"]);
        assert_eq!(store.lan.ranges().len(), 1);

        // Порожній список повертає стандартні межі.
        assert!(store
            .lan_ranges_save(Vec::new(), UNIX)
            .await
            .unwrap()
            .extra
            .is_empty());
        assert!(store.lan.ranges().is_empty());
    }

    /// Передаються далі лише конверти, записані тут за останні 7 діб.
    #[tokio::test]
    async fn lan_forwarding_skips_envelopes_older_than_a_week() {
        let (owner, _guest, _dirs, collective, table) = owner_guest_table().await;
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        let (owner_node, _peer, _a) = lan_node(&owner).await;
        let keys = owner
            .lan_secrets(OWNER, password(), collective_id)
            .await
            .unwrap();
        let now = real_now();
        report_via(
            &owner,
            OWNER,
            &collective,
            &table,
            "lan",
            &change("давня"),
            now - RELAY_MAX_TTL_SECONDS - 60,
        )
        .await;
        let round = owner
            .lan_round(OWNER, collective_id, &keys, &owner_node, &[], now)
            .await
            .unwrap();
        assert_eq!(round.forwarded, 0);
    }

    /// «LAN спершу, WAN запасний»: поки поруч є учасник колективу, конверт на сервер не йде;
    /// сусід зник — іде одразу.
    #[tokio::test]
    async fn wan_waits_while_a_member_is_nearby_and_sends_when_nobody_is() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        let relay = TestRelay::start(&owner, &collective).await;
        join_relay(&owner, OWNER, &collective, &relay).await;
        join_relay(&guest, GUEST, &collective, &relay).await;
        sync(&owner, OWNER, &collective).await;
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "relay",
            &change("запасний канал"),
            real_now(),
        )
        .await;
        let neighbour = |seen_at| LanPeer {
            addr: "192.168.1.20:40000".parse().unwrap(),
            node_key: [9; KEY_LEN],
            seen_at,
        };
        guest.lan.note_peer(collective_id, neighbour(real_now()));
        let held = sync(&guest, GUEST, &collective).await;
        assert_eq!((held.code, held.sent, held.outbox), ("ok", 0, 1));
        // Сусіда давно не чути: притримувати нема для кого.
        guest.lan.note_peer(
            collective_id,
            neighbour(real_now() - crate::collective_lan::PEER_TTL_SECONDS - 1),
        );
        let sent = sync(&guest, GUEST, &collective).await;
        assert_eq!((sent.code, sent.sent, sent.outbox), ("ok", 1, 0));
    }

    #[tokio::test]
    async fn report_scope_is_table_owner_and_owner_changes_go_to_everyone() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        let owner_id = owner.me(OWNER).await.unwrap().member_id;
        let last_scope = |store: &CollectiveStore, profile: &'static str| {
            let pool = store.pool.clone();
            async move {
                let bytes: Vec<u8> = sqlx::query_scalar(
                    "SELECT envelope FROM collective_table_ops WHERE profile_id = ?
                     ORDER BY rowid DESC LIMIT 1",
                )
                .bind(profile)
                .fetch_one(&pool)
                .await
                .unwrap();
                Envelope::from_bytes(&bytes).unwrap().header.recipient_scope
            }
        };
        let prepared = guest
            .report_prepare(GUEST, &collective, &table, "lan", false, &change("a"), UNIX)
            .await
            .unwrap();
        assert_eq!(prepared.recipients, "власник таблиці");
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "lan",
            &change("a"),
            UNIX,
        )
        .await;
        assert_eq!(
            last_scope(&guest, GUEST).await,
            member_scope(&collective_id, &owner_id)
        );
        let prepared = owner
            .report_prepare(OWNER, &collective, &table, "lan", false, &change("b"), UNIX)
            .await
            .unwrap();
        assert_eq!(prepared.recipients, "усі учасники колективу");
        report_via(
            &owner,
            OWNER,
            &collective,
            &table,
            "lan",
            &change("b"),
            UNIX,
        )
        .await;
        assert_eq!(last_scope(&owner, OWNER).await, COLLECTIVE_SCOPE);
    }

    #[tokio::test]
    async fn outbox_entry_survives_more_than_a_day_offline() {
        let (owner, _guest, _dirs, collective, table) = owner_guest_table().await;
        owner
            .relay_join(
                OWNER,
                &collective,
                &encode_relay("https://relay.invalid/", &[7; 32]),
            )
            .await
            .unwrap();
        report_via(
            &owner,
            OWNER,
            &collective,
            &table,
            "relay",
            &change("a"),
            UNIX,
        )
        .await;
        let later = owner
            .relay_status_at(OWNER, &collective, UNIX + 3 * 86_400)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(later.outbox, 1);
        assert_eq!(
            owner
                .detail(OWNER, &collective, UNIX + 30 * 86_400)
                .await
                .unwrap()
                .outbox,
            1
        );
    }

    /// Review Focus 1.
    #[tokio::test]
    async fn changed_node_key_stops_sync_and_keeps_queue() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let mut relay = TestRelay::start(&owner, &collective).await;
        join_relay(&owner, OWNER, &collective, &relay).await;
        join_relay(&guest, GUEST, &collective, &relay).await;
        assert_eq!(sync(&owner, OWNER, &collective).await.code, "ok");
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "relay",
            &change("a"),
            real_now(),
        )
        .await;

        relay.replace_node().await;
        let outcome = sync(&guest, GUEST, &collective).await;
        assert_eq!(
            (outcome.allowed, outcome.code, outcome.sent, outcome.outbox),
            (false, "node-key-changed", 0, 1)
        );
        assert_eq!(
            outcome.message,
            "Ключ ретранслятора змінився — звірте його з командиром"
        );
        assert_eq!(outbox(&guest, GUEST, &collective).await, 1);
        let status = guest
            .relay_status(GUEST, &collective)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(status.last_code.as_deref(), Some("node-key-changed"));
        assert_eq!(status.last_sync_at, None);
    }

    /// Review Focus 2.
    #[tokio::test]
    async fn partial_upload_removes_only_confirmed_envelopes() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let relay = TestRelay::start(&owner, &collective).await;
        join_relay(&owner, OWNER, &collective, &relay).await;
        join_relay(&guest, GUEST, &collective, &relay).await;
        assert_eq!(sync(&owner, OWNER, &collective).await.code, "ok");
        let n = 3;
        for i in 0..n {
            report_via(
                &guest,
                GUEST,
                &collective,
                &table,
                "relay",
                &change(&format!("крок {i}")),
                real_now(),
            )
            .await;
        }
        assert_eq!(outbox(&guest, GUEST, &collective).await, n);

        relay.allow_puts(1);
        let partial = sync(&guest, GUEST, &collective).await;
        assert_eq!(
            (partial.allowed, partial.code, partial.sent, partial.outbox),
            (false, "unreachable", 1, n - 1)
        );
        assert_eq!(
            partial.message,
            "Ретранслятор недоступний — доповіді лишаються в черзі"
        );

        relay.allow_puts(usize::MAX);
        let rest = sync(&guest, GUEST, &collective).await;
        assert_eq!((rest.code, rest.sent, rest.outbox), ("ok", n - 1, 0));

        // На вузлі кожен пакет один раз.
        let got = sync(&owner, OWNER, &collective).await;
        assert_eq!((got.code, got.received, got.rejected), ("ok", n, 0));
        assert_eq!(sync(&owner, OWNER, &collective).await.received, 0);
        let data = owner
            .read_table(OWNER, password(), &collective, &table)
            .await
            .unwrap();
        assert_eq!(data.changes.len(), n);
    }

    /// Review Focus 3.
    #[tokio::test]
    async fn envelope_from_unknown_member_is_not_acked() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        // Новачка впускає учасник: журнал власника про нього ще не знає.
        let (newbie, _n) = admit(&guest, GUEST, &collective, NEWBIE, "Синтетик Новачок").await;
        share_package(&guest, GUEST, &newbie, NEWBIE, &collective).await;

        let relay = TestRelay::start(&owner, &collective).await;
        for (store, profile) in [(&owner, OWNER), (&guest, GUEST), (&newbie, NEWBIE)] {
            join_relay(store, profile, &collective, &relay).await;
        }
        assert_eq!(sync(&owner, OWNER, &collective).await.code, "ok");
        // Учасник приносить вузлу журнал із новачком.
        assert_eq!(sync(&guest, GUEST, &collective).await.code, "ok");
        report_via(
            &newbie,
            NEWBIE,
            &collective,
            &table,
            "relay",
            &change("a"),
            real_now(),
        )
        .await;
        let sent = sync(&newbie, NEWBIE, &collective).await;
        assert_eq!((sent.code, sent.sent), ("ok", 1), "{}", sent.message);

        let unknown = sync(&owner, OWNER, &collective).await;
        assert_eq!(
            (
                unknown.code,
                unknown.received,
                unknown.pending,
                unknown.rejected
            ),
            ("ok", 0, 1, 0)
        );
        // Журнал із новачком — пакетом оновлення; пакет на вузлі лишився (не підтверджено).
        share_package(&guest, GUEST, &owner, OWNER, &collective).await;
        let known = sync(&owner, OWNER, &collective).await;
        assert_eq!(
            (known.code, known.received, known.pending, known.rejected),
            ("ok", 1, 0, 0)
        );
        assert_eq!(sync(&owner, OWNER, &collective).await.received, 0);
    }

    /// Виправлення 2: пакет, вирізаний до доповіді, приносить автора, але не його зміну.
    /// Після імпорту курсори ретранслятора починаються спочатку, тож пропущений раніше
    /// конверт (він ще на вузлі) забирається знову.
    #[tokio::test]
    async fn skipped_envelope_returns_after_an_older_package_brings_its_author() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        // Новачка впускає учасник; пакет для власника вирізано ДО доповіді новачка.
        let (newbie, _n) = admit(&guest, GUEST, &collective, NEWBIE, "Синтетик Новачок").await;
        share_package(&guest, GUEST, &newbie, NEWBIE, &collective).await;
        let old_package = guest
            .sync_export(GUEST, password(), &collective, UNIX + 5)
            .await
            .unwrap();

        let relay = TestRelay::start(&owner, &collective).await;
        for (store, profile) in [(&owner, OWNER), (&guest, GUEST), (&newbie, NEWBIE)] {
            join_relay(store, profile, &collective, &relay).await;
        }
        assert_eq!(sync(&owner, OWNER, &collective).await.code, "ok");
        assert_eq!(sync(&guest, GUEST, &collective).await.code, "ok");
        report_via(
            &newbie,
            NEWBIE,
            &collective,
            &table,
            "relay",
            &change("a"),
            real_now(),
        )
        .await;
        assert_eq!(sync(&newbie, NEWBIE, &collective).await.sent, 1);

        for _ in 1..RELAY_RETRY_LIMIT {
            assert_eq!(sync(&owner, OWNER, &collective).await.pending, 1);
        }
        let skipped = sync(&owner, OWNER, &collective).await;
        assert_eq!((skipped.received, skipped.skipped), (0, 1));
        assert_eq!(sync(&owner, OWNER, &collective).await.pending, 0);

        let imported = owner
            .sync_import(OWNER, password(), &old_package.text, UNIX + 6)
            .await
            .unwrap();
        assert!(imported.new_records > 0);
        assert_eq!(imported.new_changes, 0, "зміни новачка в пакеті немає");
        let back = sync(&owner, OWNER, &collective).await;
        assert_eq!(
            (back.code, back.received, back.pending, back.rejected),
            ("ok", 1, 0, 0)
        );
        let left: i64 = sqlx::query_scalar("SELECT count(*) FROM collective_relay_retries")
            .fetch_one(&owner.pool)
            .await
            .unwrap();
        assert_eq!(left, 0);
    }

    async fn cursor_collective(store: &CollectiveStore, profile: &str) -> i64 {
        sqlx::query_scalar("SELECT cursor_collective FROM collective_relays WHERE profile_id = ?")
            .bind(profile)
            .fetch_one(&store.pool)
            .await
            .unwrap()
    }

    /// Виправлення 1: конверт таблиці, якої учасник не має й не отримає ретранслятором (пакета
    /// з нею не було), тримає курсор «усіх» лише `RELAY_RETRY_LIMIT` обмінів, не рахується
    /// відхиленим, а історію таблиці потім приносить пакет оновлення.
    #[tokio::test]
    async fn envelope_for_table_not_held_does_not_pin_the_collective_cursor() {
        let (owner, guest, _dirs, collective, _table) = owner_guest_table().await;
        let columns: Vec<String> = COLUMNS.iter().map(|c| (*c).to_owned()).collect();
        // Друга таблиця власника — після пакета учасникові: її в учасника немає.
        let hidden = owner
            .set_table(
                OWNER,
                &collective,
                None,
                "Склад",
                "C",
                "after-fact",
                Some(&columns),
                T1,
            )
            .await
            .unwrap()
            .fingerprint;
        let relay = TestRelay::start(&owner, &collective).await;
        for (store, profile) in [(&owner, OWNER), (&guest, GUEST)] {
            join_relay(store, profile, &collective, &relay).await;
        }
        for state in ["a", "b"] {
            report_via(
                &owner,
                OWNER,
                &collective,
                &hidden,
                "relay",
                &change(state),
                real_now(),
            )
            .await;
        }
        assert_eq!(sync(&owner, OWNER, &collective).await.sent, 2);

        for attempt in 1..RELAY_RETRY_LIMIT {
            let got = sync(&guest, GUEST, &collective).await;
            assert_eq!(
                (
                    got.code,
                    got.received,
                    got.rejected,
                    got.pending,
                    got.skipped
                ),
                ("ok", 0, 0, 2, 0),
                "обмін {attempt}"
            );
            assert_eq!(cursor_collective(&guest, GUEST).await, 0, "обмін {attempt}");
        }
        let last = sync(&guest, GUEST, &collective).await;
        assert_eq!(
            (
                last.code,
                last.received,
                last.rejected,
                last.pending,
                last.skipped
            ),
            ("ok", 0, 0, 0, 2)
        );
        assert!(cursor_collective(&guest, GUEST).await > 0);
        // Курсор пройшов: ті самі конверти більше не забираються.
        let after = sync(&guest, GUEST, &collective).await;
        assert_eq!(
            (after.received, after.rejected, after.pending, after.skipped),
            (0, 0, 0, 0)
        );
        // Нічого не втрачено: пакет оновлення приносить таблицю разом з її змінами.
        let package = owner
            .sync_export(OWNER, password(), &collective, UNIX + 5)
            .await
            .unwrap();
        let imported = guest
            .sync_import(GUEST, password(), &package.text, UNIX + 6)
            .await
            .unwrap();
        assert_eq!((imported.new_changes, imported.rejected), (2, 0));
    }

    /// Review Focus 4.
    #[tokio::test]
    async fn member_before_founder_gets_not_hosted() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let relay = TestRelay::start(&owner, &collective).await;
        join_relay(&guest, GUEST, &collective, &relay).await;
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "relay",
            &change("a"),
            real_now(),
        )
        .await;
        let outcome = sync(&guest, GUEST, &collective).await;
        assert_eq!(
            (outcome.allowed, outcome.code, outcome.sent, outcome.outbox),
            (false, "not-hosted", 0, 1)
        );
        assert_eq!(
            outcome.message,
            "Командир ще не підключив колектив до ретранслятора"
        );
    }

    /// Review Focus 5.
    #[tokio::test]
    async fn skewed_clock_gets_stale_clock_code() {
        let (owner, _guest, _dirs, collective, _table) = owner_guest_table().await;
        let relay = TestRelay::start(&owner, &collective).await;
        join_relay(&owner, OWNER, &collective, &relay).await;
        let outcome = owner
            .relay_sync(OWNER, password(), &collective, real_now() + 600)
            .await
            .unwrap();
        assert_eq!((outcome.allowed, outcome.code), (false, "stale-clock"));
        assert_eq!(
            outcome.message,
            "Час на комп'ютері розходиться з ретранслятором — перевірте годинник"
        );
    }

    /// Годинник учасника на 200 с попереду (у межах свіжості 300 с): `put` проходить, а не
    /// отримує загальну відмову через строк зберігання.
    #[tokio::test]
    async fn clock_ahead_within_freshness_still_uploads() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let relay = TestRelay::start(&owner, &collective).await;
        join_relay(&owner, OWNER, &collective, &relay).await;
        join_relay(&guest, GUEST, &collective, &relay).await;
        assert_eq!(sync(&owner, OWNER, &collective).await.code, "ok");
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "relay",
            &change("годинник"),
            real_now(),
        )
        .await;
        let sent = guest
            .relay_sync(GUEST, password(), &collective, real_now() + 200)
            .await
            .unwrap();
        assert_ne!(sent.code, "relay-denied", "{}", sent.message);
        assert_eq!(
            (sent.code, sent.sent, sent.outbox),
            ("ok", 1, 0),
            "{}",
            sent.message
        );
    }

    #[test]
    fn invalid_expiry_is_reported_as_stale_clock() {
        let stop = Stop::from_client(&RelayClientError::Denied(NodeDenied::InvalidExpiry));
        assert_eq!(stop.code, "stale-clock");
        assert_eq!(stop.message, STALE_CLOCK);
    }

    #[tokio::test]
    async fn platform_refusal_is_limit_and_dead_node_is_unreachable() {
        let (owner, _guest, _dirs, collective, table) = owner_guest_table().await;
        let mut relay = TestRelay::start(&owner, &collective).await;
        join_relay(&owner, OWNER, &collective, &relay).await;
        report_via(
            &owner,
            OWNER,
            &collective,
            &table,
            "relay",
            &change("a"),
            real_now(),
        )
        .await;
        for status in [429, 503] {
            relay.refuse(Some(status));
            let outcome = sync(&owner, OWNER, &collective).await;
            assert_eq!(
                (outcome.allowed, outcome.code, outcome.outbox),
                (false, "limit", 1)
            );
            assert_eq!(
                outcome.message,
                "Ретранслятор тимчасово відмовляє (ліміт) — спробуйте пізніше"
            );
        }
        relay.refuse(None);
        assert_eq!(sync(&owner, OWNER, &collective).await.sent, 1);

        // Вузла немає взагалі.
        for stop in relay.stops.drain(..) {
            let _ = stop.send(());
        }
        let dead = TcpListener::bind("127.0.0.1:0").await.unwrap();
        *relay.state.upstream.lock().unwrap() = format!("http://{}/", dead.local_addr().unwrap());
        drop(dead);
        let outcome = sync(&owner, OWNER, &collective).await;
        assert_eq!((outcome.allowed, outcome.code), (false, "unreachable"));
    }

    /// Черга, записана до Завдання 6 (строк 24 год, відкриття з межею 7 діб), відкривається
    /// й вивантажується так само.
    #[tokio::test]
    async fn outbox_written_with_day_expiry_still_opens_and_uploads() {
        let (owner, _guest, _dirs, collective, table) = owner_guest_table().await;
        let relay = TestRelay::start(&owner, &collective).await;
        join_relay(&owner, OWNER, &collective, &relay).await;
        let now = real_now();
        report_via(
            &owner,
            OWNER,
            &collective,
            &table,
            "relay",
            &change("a"),
            now,
        )
        .await;
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        let path = owner.outbox_path(OWNER, &collective_id);
        let envelope: Vec<u8> = sqlx::query_scalar("SELECT envelope FROM collective_table_ops")
            .fetch_one(&owner.pool)
            .await
            .unwrap();
        std::fs::remove_file(&path).unwrap();
        OfflineMailbox::open(&path, OUTBOX_CAPACITY_BYTES)
            .unwrap()
            .put(&envelope, now + 24 * 60 * 60, now)
            .unwrap();
        assert_eq!(outbox(&owner, OWNER, &collective).await, 1);
        let outcome = sync(&owner, OWNER, &collective).await;
        assert_eq!((outcome.code, outcome.sent, outcome.outbox), ("ok", 1, 0));
    }

    #[tokio::test]
    async fn sync_without_relay_is_not_configured() {
        let (owner, _dir, collective) = owner_with_collective().await;
        let outcome = owner
            .relay_sync(OWNER, password(), &collective, UNIX)
            .await
            .unwrap();
        assert_eq!((outcome.allowed, outcome.code), (false, "not-configured"));
    }

    // ---- Вбудований сервер EasyWAR (доповнення 05.12.2026) ----

    /// Вузол у відкритому режимі (`RELAY_COLLECTIVES = "*"`), як вбудований сервер EasyWAR.
    async fn open_node() -> (
        String,
        [u8; KEY_LEN],
        tokio::sync::oneshot::Sender<()>,
        tempfile::TempDir,
    ) {
        use crate::collective::relay_node::HostedPolicy;
        let dir = tempfile::tempdir().unwrap();
        let node = RelayNode::open(dir.path(), HostedPolicy::Any, 1 << 20).unwrap();
        let key = node.node_public();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/", listener.local_addr().unwrap());
        let (stop, stopped) = tokio::sync::oneshot::channel::<()>();
        tokio::spawn(serve(listener, Some(node), async {
            let _ = stopped.await;
        }));
        (base, key, stop, dir)
    }

    async fn enable_at(
        store: &CollectiveStore,
        profile: &str,
        collective: &str,
        url: &str,
        expected: &str,
    ) -> Result<RelaySyncOutcome> {
        store
            .relay_enable_at(profile, collective, password(), url, expected, real_now())
            .await
    }

    async fn auto_at(
        store: &CollectiveStore,
        profile: &str,
        collective: &str,
        url: &str,
        expected: &str,
    ) -> RelayAutoOutcome {
        store
            .relay_auto_check_at(profile, collective, password(), url, expected, real_now())
            .await
            .unwrap()
    }

    async fn opted_out(store: &CollectiveStore, profile: &str) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM collective_relay_optout WHERE profile_id = ?")
            .bind(profile)
            .fetch_one(&store.pool)
            .await
            .unwrap()
    }

    #[test]
    fn builtin_relay_constants_are_fixed() {
        assert_eq!(
            BUILTIN_RELAY_URL,
            "https://easywar-relay.easywar.workers.dev"
        );
        assert_eq!(BUILTIN_RELAY_FINGERPRINT, "SUVUQT5A62");
        // Вбудована адреса проходить ті самі правила, що й введена вручну.
        check_url(BUILTIN_RELAY_URL).unwrap();
    }

    #[tokio::test]
    async fn migration_0026_adds_origin_and_optout() {
        let (store, _dir, collective) = owner_with_collective().await;
        let columns: Vec<String> =
            sqlx::query_scalar("SELECT name FROM pragma_table_info('collective_relays')")
                .fetch_all(&store.pool)
                .await
                .unwrap();
        assert_eq!(columns.last().map(String::as_str), Some("origin"));
        let (collective_id, _) = store.find_collective(OWNER, &collective).await.unwrap();
        let insert = |origin: Option<&'static str>| {
            let sql = match origin {
                Some(_) => {
                    "INSERT INTO collective_relays (profile_id, collective_id, url, node_key, origin)
                     VALUES (?, ?, 'https://relay.invalid/', ?, ?)"
                }
                None => {
                    "INSERT INTO collective_relays (profile_id, collective_id, url, node_key)
                     VALUES (?, ?, 'https://relay.invalid/', ?)"
                }
            };
            let query = sqlx::query(sql)
                .bind(OWNER)
                .bind(collective_id.as_slice().to_vec())
                .bind([1u8; 32].as_slice().to_vec());
            match origin {
                Some(origin) => query.bind(origin),
                None => query,
            }
        };
        assert!(insert(Some("somebody")).execute(&store.pool).await.is_err());
        insert(None).execute(&store.pool).await.unwrap();
        let origin: String = sqlx::query_scalar("SELECT origin FROM collective_relays")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert_eq!(origin, "user");
        // Opt-out каскадно зникає разом із колективом.
        sqlx::query(
            "INSERT INTO collective_relay_optout (profile_id, collective_id, at) VALUES (?, ?, 1)",
        )
        .bind(OWNER)
        .bind(collective_id.as_slice())
        .execute(&store.pool)
        .await
        .unwrap();
        assert!(sqlx::query(
            "INSERT INTO collective_relay_optout (profile_id, collective_id, at) VALUES (?, ?, 1)",
        )
        .bind(OWNER)
        .bind([9u8; 16].as_slice())
        .execute(&store.pool)
        .await
        .is_err());
        sqlx::query("DELETE FROM collectives WHERE profile_id = ?")
            .bind(OWNER)
            .execute(&store.pool)
            .await
            .unwrap();
        assert_eq!(opted_out(&store, OWNER).await, 0);
    }

    /// Review Focus 3.
    #[tokio::test]
    async fn enable_builtin_refuses_other_node_key_and_stores_nothing() {
        let (owner, _dir, collective) = owner_with_collective().await;
        let (base, _key, stop, _node_dir) = open_node().await;
        let refused = enable_at(&owner, OWNER, &collective, &base, "AAAAAAAAAA").await;
        assert!(matches!(
            refused,
            Err(CollectiveStoreError::Rejected(
                "Сервер EasyWAR відповів іншим ключем — обмін не ввімкнено"
            ))
        ));
        assert_eq!(owner.relay_status(OWNER, &collective).await.unwrap(), None);
        let _ = stop.send(());
    }

    #[tokio::test]
    async fn enable_builtin_connects_syncs_and_clears_optout() {
        let (owner, _dir, collective) = owner_with_collective().await;
        let (base, key, stop, _node_dir) = open_node().await;
        owner.relay_disable(OWNER, &collective).await.unwrap();
        assert_eq!(opted_out(&owner, OWNER).await, 1);

        let outcome = enable_at(&owner, OWNER, &collective, &base, &fingerprint(&key))
            .await
            .unwrap();
        assert_eq!(
            (outcome.allowed, outcome.code),
            (true, "ok"),
            "{}",
            outcome.message
        );
        let status = owner
            .relay_status(OWNER, &collective)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            (status.url.as_str(), status.origin.as_str(), status.builtin),
            (base.as_str(), "user", false)
        );
        assert_eq!(status.last_code.as_deref(), Some("ok"));
        assert_eq!(opted_out(&owner, OWNER).await, 0);
        let _ = stop.send(());
    }

    #[tokio::test]
    async fn status_marks_builtin_address() {
        let (owner, _dir, collective) = owner_with_collective().await;
        let (collective_id, _) = owner.find_collective(OWNER, &collective).await.unwrap();
        owner
            .store_relay(
                OWNER,
                &collective_id,
                BUILTIN_RELAY_URL,
                &[7; KEY_LEN],
                "founder",
            )
            .await
            .unwrap();
        let status = owner
            .relay_status(OWNER, &collective)
            .await
            .unwrap()
            .unwrap();
        assert!(status.builtin);
        assert_eq!(status.origin, "founder");
    }

    /// Review Focus 1: учасник раньше засновника — нічого; після засновника — увімкнено.
    #[tokio::test]
    async fn auto_check_waits_for_founder_then_enables_with_founder_origin() {
        let (owner, guest, _dirs, collective, table) = owner_guest_table().await;
        let (base, key, stop, _node_dir) = open_node().await;
        let expected = fingerprint(&key);

        // Засновник ще не вмикав: перевірка учасника нічого не зберігає і не реєструє колектив.
        assert_eq!(
            auto_at(&guest, GUEST, &collective, &base, &expected).await,
            RelayAutoOutcome::NotHosted
        );
        assert_eq!(guest.relay_status(GUEST, &collective).await.unwrap(), None);
        // Засновника автоперевірка не стосується: вона не йде в мережу й нічого не реєструє.
        assert_eq!(
            auto_at(&owner, OWNER, &collective, &base, &expected).await,
            RelayAutoOutcome::Skipped
        );
        assert_eq!(owner.relay_status(OWNER, &collective).await.unwrap(), None);
        assert_eq!(
            auto_at(&guest, GUEST, &collective, &base, &expected).await,
            RelayAutoOutcome::NotHosted
        );

        enable_at(&owner, OWNER, &collective, &base, &expected)
            .await
            .unwrap();
        let RelayAutoOutcome::Enabled(outcome) =
            auto_at(&guest, GUEST, &collective, &base, &expected).await
        else {
            panic!("ретранслятор мав увімкнутися");
        };
        assert_eq!(outcome.code, "ok", "{}", outcome.message);
        let status = guest
            .relay_status(GUEST, &collective)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            (status.origin.as_str(), status.url.as_str()),
            ("founder", base.as_str())
        );

        // Рядок з origin `founder` — явний вибір для допуску Relay (вибір засновника).
        report_via(
            &guest,
            GUEST,
            &collective,
            &table,
            "relay",
            &change("на марші"),
            real_now(),
        )
        .await;
        let sent = sync(&guest, GUEST, &collective).await;
        assert_eq!((sent.code, sent.sent), ("ok", 1), "{}", sent.message);
        let got = sync(&owner, OWNER, &collective).await;
        assert_eq!((got.code, got.received), ("ok", 1), "{}", got.message);

        // Рядок уже є — повторна перевірка нічого не робить.
        assert_eq!(
            auto_at(&guest, GUEST, &collective, &base, &expected).await,
            RelayAutoOutcome::Skipped
        );
        let _ = stop.send(());
    }

    /// Review Focus 2: вимкнення учасником запам'ятовується.
    #[tokio::test]
    async fn auto_check_respects_sticky_optout() {
        let (owner, guest, _dirs, collective, _table) = owner_guest_table().await;
        let (base, key, stop, _node_dir) = open_node().await;
        let expected = fingerprint(&key);
        enable_at(&owner, OWNER, &collective, &base, &expected)
            .await
            .unwrap();
        assert!(matches!(
            auto_at(&guest, GUEST, &collective, &base, &expected).await,
            RelayAutoOutcome::Enabled(_)
        ));
        guest.relay_disable(GUEST, &collective).await.unwrap();
        assert_eq!(opted_out(&guest, GUEST).await, 1);
        // Вузол живий і знає колектив, але перевірка не йде в мережу й не вмикає.
        for _ in 0..2 {
            assert_eq!(
                auto_at(&guest, GUEST, &collective, &base, &expected).await,
                RelayAutoOutcome::Skipped
            );
        }
        assert_eq!(guest.relay_status(GUEST, &collective).await.unwrap(), None);
        // Ручне ввімкнення знімає вимкнення.
        guest
            .relay_connect(GUEST, &collective, &base, &expected)
            .await
            .unwrap();
        assert_eq!(opted_out(&guest, GUEST).await, 0);
        let _ = stop.send(());
    }

    /// Review Focus 4 і 3 для автоперевірки: мережа й чужий ключ — `Skipped`, без помилки.
    #[tokio::test]
    async fn auto_check_network_failure_or_other_key_is_skipped() {
        let (owner, guest, _dirs, collective, _table) = owner_guest_table().await;
        let (base, key, stop, _node_dir) = open_node().await;
        let expected = fingerprint(&key);
        enable_at(&owner, OWNER, &collective, &base, &expected)
            .await
            .unwrap();
        // Інший відбиток (підміна адреси/DNS): нічого не зберігається.
        assert_eq!(
            auto_at(&guest, GUEST, &collective, &base, "AAAAAAAAAA").await,
            RelayAutoOutcome::Skipped
        );
        assert_eq!(guest.relay_status(GUEST, &collective).await.unwrap(), None);
        // Вузол недоступний.
        let _ = stop.send(());
        let dead = {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            format!("http://{}/", listener.local_addr().unwrap())
        };
        assert_eq!(
            auto_at(&guest, GUEST, &collective, &dead, &expected).await,
            RelayAutoOutcome::Skipped
        );
        assert_eq!(guest.relay_status(GUEST, &collective).await.unwrap(), None);
        assert_eq!(opted_out(&guest, GUEST).await, 0);
    }

    /// Учасник вступив після ввімкнення засновником: журнал вузла його ще не знає, але
    /// колектив на вузлі є — ретранслятор вмикається, а обмін запрацює, щойно засновник
    /// донесе новий журнал.
    #[tokio::test]
    async fn auto_check_enables_member_unknown_to_node_journal() {
        let (owner, _a, collective) = owner_with_collective().await;
        let (base, key, stop, _node_dir) = open_node().await;
        let expected = fingerprint(&key);
        enable_at(&owner, OWNER, &collective, &base, &expected)
            .await
            .unwrap();
        let (guest, _b) = admit(&owner, OWNER, &collective, GUEST, "Синтетик Гість").await;
        let RelayAutoOutcome::Enabled(first) =
            auto_at(&guest, GUEST, &collective, &base, &expected).await
        else {
            panic!("ретранслятор мав увімкнутися");
        };
        assert!(!first.allowed);
        assert_eq!(first.code, "not-yet-known", "{}", first.message);
        let status = guest
            .relay_status(GUEST, &collective)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(status.last_code.as_deref(), Some("not-yet-known"));
        assert_eq!(
            guest
                .relay_status(GUEST, &collective)
                .await
                .unwrap()
                .unwrap()
                .origin,
            "founder"
        );
        assert_eq!(sync(&owner, OWNER, &collective).await.code, "ok");
        let again = sync(&guest, GUEST, &collective).await;
        assert_eq!(again.code, "ok", "{}", again.message);
        let _ = stop.send(());
    }

    /// Засновник без перемикача: автоперевірка не робить жодного запиту (вузол не бачить
    /// колективу), навіть до живого вузла.
    #[tokio::test]
    async fn auto_check_skips_founder_without_network() {
        let (owner, _dir, collective) = owner_with_collective().await;
        let hits = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let counter = hits.clone();
        tokio::spawn(async move {
            while let Ok((_stream, _)) = listener.accept().await {
                counter.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            }
        });
        assert_eq!(
            auto_at(&owner, OWNER, &collective, &url, "AAAAAAAAAA").await,
            RelayAutoOutcome::Skipped
        );
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        assert_eq!(hits.load(std::sync::atomic::Ordering::SeqCst), 0);
        assert_eq!(owner.relay_status(OWNER, &collective).await.unwrap(), None);
    }

    /// Мережа-«чорна діра»: сервер приймає з'єднання й мовчить. Автоперевірка завершується
    /// за власний короткий строк (не 20 с клієнта) і дає `Skipped`.
    #[tokio::test]
    async fn auto_check_silent_server_is_skipped_quickly() {
        let (_owner, guest, _dirs, collective, _table) = owner_guest_table().await;
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let mut held = Vec::new();
            while let Ok((stream, _)) = listener.accept().await {
                held.push(stream);
            }
        });
        let started = std::time::Instant::now();
        assert_eq!(
            auto_at(&guest, GUEST, &collective, &url, "AAAAAAAAAA").await,
            RelayAutoOutcome::Skipped
        );
        let elapsed = started.elapsed();
        assert!(elapsed >= AUTO_CHECK_TIMEOUT, "{elapsed:?}");
        assert!(
            elapsed < AUTO_CHECK_TIMEOUT + std::time::Duration::from_secs(2),
            "{elapsed:?}"
        );
        assert!(AUTO_CHECK_TIMEOUT <= std::time::Duration::from_secs(5));
        assert_eq!(guest.relay_status(GUEST, &collective).await.unwrap(), None);
    }

    /// Оновлення бази v25 → v26: наявний рядок ретранслятора отримує origin `user`.
    #[tokio::test]
    async fn migration_0026_upgrades_existing_relay_row_to_user_origin() {
        let (store, _dir) = node_with(OWNER, false).await;
        let created = store
            .create_collective(
                OWNER,
                password(),
                "Навчальна група",
                "Синтетик Власник",
                T1,
                UNIX,
            )
            .await
            .unwrap();
        let (collective_id, _) = store
            .find_collective(OWNER, &created.fingerprint)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO collective_relays (profile_id, collective_id, url, node_key)
             VALUES (?, ?, 'https://relay.invalid/', ?)",
        )
        .bind(OWNER)
        .bind(collective_id.as_slice())
        .bind([1u8; 32].as_slice())
        .execute(&store.pool)
        .await
        .unwrap();
        sqlx::raw_sql(COLLECTIVE_RELAY_ORIGIN_SQL)
            .execute(&store.pool)
            .await
            .unwrap();
        let status = store
            .relay_status(OWNER, &created.fingerprint)
            .await
            .unwrap()
            .unwrap();
        assert_eq!((status.origin.as_str(), status.builtin), ("user", false));
        assert_eq!(opted_out(&store, OWNER).await, 0);
    }
}
