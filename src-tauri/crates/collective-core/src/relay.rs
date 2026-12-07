//! Черга `EnvelopeV1` над сховищем [`MailboxStore`]. Жодного IPC, сокета чи дозволу WAN.
//! Клас операції захований у ciphertext: цю чергу не можна використовувати як
//! доказ дозволу маршруту. Rust-перевірка класу, членства й права потрібна до send.
//!
//! [`OfflineMailbox`] — та сама черга у файлі (`EWRELAY1`, фіча `fs`); у пам'яті —
//! [`MemoryMailboxStore`](super::store::MemoryMailboxStore).

use std::io;
#[cfg(feature = "fs")]
use std::path::Path;

use super::codec::{Reader, Writer};
use super::envelope::Envelope;
#[cfg(feature = "fs")]
use super::identity::DeviceIdentity;
#[cfg(feature = "fs")]
use super::receipt::StoredReceipt;
#[cfg(feature = "fs")]
use super::store::FileMailboxStore;
pub use super::store::RELAY_MAX_TTL_SECONDS;
use super::store::{MailboxLimits, MailboxStore, StoredEntry};
use super::{sha256, Reason, ID_LEN, KEY_LEN};

pub const MAX_ENVELOPE_BYTES: usize = 1024 * 1024;
pub const MAX_CAPACITY_BYTES: usize = 100 * 1024 * 1024;
pub(crate) const MAX_RECORDS: usize = 10_000;

/// Квота черги: від 1 байта до [`MAX_CAPACITY_BYTES`].
pub(crate) fn check_capacity(capacity_bytes: usize) -> Result<(), MailboxError> {
    if capacity_bytes == 0 || capacity_bytes > MAX_CAPACITY_BYTES {
        return Err(MailboxError::Capacity);
    }
    Ok(())
}

#[derive(Debug, thiserror::Error)]
pub enum MailboxError {
    #[error("локальна черга пошкоджена")]
    Corrupt,
    #[error("недійсний зашифрований конверт")]
    InvalidEnvelope,
    #[error("недійсний строк зберігання")]
    InvalidExpiry,
    #[error("конверт або черга перевищує квоту")]
    Capacity,
    #[error("ідентифікатор конверта вже має інший вміст")]
    ConflictingEnvelope,
    #[error("локальна черга вже відкрита іншим процесом")]
    Busy,
    #[error("помилка локальної черги: {0}")]
    Io(#[from] io::Error),
}

/// Локальний результат запису. Він не є підписаною квитанцією relay чи `APPLIED`.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum PutResult {
    Stored,
    AlreadyStored,
}

/// Результат видалення за підтвердженням.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RemoveResult {
    Removed,
    /// Немає такого пакета (уже видалено або минув TTL): повторне підтвердження безпечне.
    NotFound,
}

/// Результат `put` разом із підписаною квитанцією `STORED` (див. [`StoredReceipt`]).
#[cfg(feature = "fs")]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SignedPut {
    pub result: PutResult,
    pub receipt: StoredReceipt,
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Page {
    pub envelopes: Vec<Vec<u8>>,
    pub next_cursor: u64,
    pub has_more: bool,
}

impl Page {
    /// Мережеве кодування (етап 2б): курсор ‖ ще є ‖ кількість ‖ конверти (var).
    pub fn to_bytes(&self) -> Vec<u8> {
        let size = 13 + self.envelopes.iter().map(|e| e.len() + 4).sum::<usize>();
        let mut w = Writer::with_capacity(size);
        w.u64(self.next_cursor)
            .u8(u8::from(self.has_more))
            .u32(self.envelopes.len() as u32);
        for envelope in &self.envelopes {
            w.var(envelope);
        }
        w.finish()
    }

    pub fn from_bytes(bytes: &[u8]) -> Result<Self, Reason> {
        let mut r = Reader::new(bytes);
        let next_cursor = r.u64()?;
        let has_more = match r.u8()? {
            0 => false,
            1 => true,
            _ => return Err(Reason::Malformed),
        };
        let count = r.u32()? as usize;
        if count > 100 {
            return Err(Reason::Malformed);
        }
        let mut envelopes = Vec::with_capacity(count);
        for _ in 0..count {
            let envelope = r.var()?;
            if envelope.len() > MAX_ENVELOPE_BYTES {
                return Err(Reason::Malformed);
            }
            envelopes.push(envelope.to_vec());
        }
        r.finish()?;
        Ok(Self {
            envelopes,
            next_cursor,
            has_more,
        })
    }
}

/// Черга над сховищем `S`: строк, квота, ідемпотентний `put`, видалення лише з тим самим
/// digest. Доступ до мережі та автентифікація одержувача навмисно відсутні; викликач має
/// забезпечити їх до будь-якого транспорту.
pub struct Mailbox<S: MailboxStore> {
    store: S,
    limits: MailboxLimits,
}

/// Черга у файлі `EWRELAY1` (формат не змінився відносно версії до трейтів).
#[cfg(feature = "fs")]
pub type OfflineMailbox = Mailbox<FileMailboxStore>;

#[cfg(feature = "fs")]
impl Mailbox<FileMailboxStore> {
    /// Черга з найдовшим строком [`RELAY_MAX_TTL_SECONDS`].
    pub fn open(path: impl AsRef<Path>, capacity_bytes: usize) -> Result<Self, MailboxError> {
        Self::open_with(path, capacity_bytes, Some(RELAY_MAX_TTL_SECONDS))
    }

    /// Черга без строку (локальна черга відправки): приймає й `expires_at = i64::MAX`.
    pub fn open_unbounded(
        path: impl AsRef<Path>,
        capacity_bytes: usize,
    ) -> Result<Self, MailboxError> {
        Self::open_with(path, capacity_bytes, None)
    }

    fn open_with(
        path: impl AsRef<Path>,
        capacity_bytes: usize,
        max_ttl_seconds: Option<i64>,
    ) -> Result<Self, MailboxError> {
        let store = FileMailboxStore::open(path, capacity_bytes)?;
        Self::new(
            store,
            MailboxLimits {
                capacity_bytes,
                max_ttl_seconds,
            },
        )
    }

    /// Підписує `STORED` лише після успішного запису конверта. Для повторного
    /// `put` підписує фактичний TTL уже збереженого запису, а не новий запит.
    pub fn put_with_receipt(
        &mut self,
        bytes: &[u8],
        expires_at: i64,
        now: i64,
        relay: &DeviceIdentity,
    ) -> Result<SignedPut, MailboxError> {
        let result = self.put(bytes, expires_at, now)?;
        let envelope = Envelope::from_bytes(bytes).map_err(|_| MailboxError::InvalidEnvelope)?;
        let stored = self
            .store
            .live_entry(
                envelope.header.recipient_scope,
                envelope.header.envelope_id,
                now,
            )
            .ok_or(MailboxError::Corrupt)?;
        Ok(SignedPut {
            result,
            receipt: StoredReceipt::sign(relay, &envelope, stored.digest, stored.expires_at),
        })
    }
}

impl<S: MailboxStore> Mailbox<S> {
    pub fn new(store: S, limits: MailboxLimits) -> Result<Self, MailboxError> {
        check_capacity(limits.capacity_bytes)?;
        if matches!(limits.max_ttl_seconds, Some(ttl) if ttl < 1) {
            return Err(MailboxError::InvalidExpiry);
        }
        Ok(Self { store, limits })
    }

    pub fn limits(&self) -> MailboxLimits {
        self.limits
    }

    fn expiry_allowed(&self, expires_at: i64, now: i64) -> bool {
        match (expires_at.checked_sub(now), self.limits.max_ttl_seconds) {
            (Some(ttl), Some(max)) => (1..=max).contains(&ttl),
            (_, None) => expires_at > now,
            (None, Some(_)) => false,
        }
    }

    /// Приймає тільки синтаксично коректний `EnvelopeV1`; ciphertext не розкриває.
    /// Пакет одержувача лишається в черзі до строку: неперевірений ACK його не видаляє.
    pub fn put(
        &mut self,
        bytes: &[u8],
        expires_at: i64,
        now: i64,
    ) -> Result<PutResult, MailboxError> {
        if !self.expiry_allowed(expires_at, now) {
            return Err(MailboxError::InvalidExpiry);
        }
        if bytes.len() > MAX_ENVELOPE_BYTES {
            return Err(MailboxError::Capacity);
        }
        let envelope = Envelope::from_bytes(bytes).map_err(|_| MailboxError::InvalidEnvelope)?;
        let digest = sha256(&[bytes]);
        let scope = envelope.header.recipient_scope;
        let id = envelope.header.envelope_id;
        if let Some((_, old)) = self.store.find_live(scope, id, now)? {
            return if old == digest {
                Ok(PutResult::AlreadyStored)
            } else {
                Err(MailboxError::ConflictingEnvelope)
            };
        }
        let (records, used) = self.store.live_usage(now)?;
        if records >= MAX_RECORDS || bytes.len() > self.limits.capacity_bytes.saturating_sub(used) {
            return Err(MailboxError::Capacity);
        }
        let seq = self.store.next_seq()?;
        seq.checked_add(1).ok_or(MailboxError::Capacity)?;
        self.store.purge_expired(now)?;
        self.store.insert(StoredEntry {
            seq,
            expires_at,
            scope,
            id,
            digest,
            bytes: bytes.to_vec(),
        })?;
        Ok(PutResult::Stored)
    }

    /// Видаляє конверт за перевіреним підтвердженням одержувача (ADR store-forward, `ack`).
    /// Інший digest — відмова без видалення: чужий чи підмінений пакет не зникає.
    pub fn remove(
        &mut self,
        scope: [u8; ID_LEN],
        id: [u8; ID_LEN],
        digest: &[u8; KEY_LEN],
        now: i64,
    ) -> Result<RemoveResult, MailboxError> {
        let Some((seq, stored)) = self.store.find_live(scope, id, now)? else {
            return Ok(RemoveResult::NotFound);
        };
        if &stored != digest {
            return Err(MailboxError::ConflictingEnvelope);
        }
        self.store.purge_expired(now)?;
        self.store.delete(seq)?;
        Ok(RemoveResult::Removed)
    }

    /// Скільки чинних на `now` конвертів у черзі — усіх адресатів разом.
    pub fn len(&self, now: i64) -> Result<usize, MailboxError> {
        Ok(self.store.live_usage(now)?.0)
    }

    /// Cursor — локальний монотонний номер. Повторне читання без ACK є безпечним;
    /// лише одержувач із ключем епохи може перевірити й застосувати пакет.
    pub fn fetch(
        &self,
        scope: [u8; ID_LEN],
        cursor: u64,
        limit: usize,
        now: i64,
    ) -> Result<Page, MailboxError> {
        self.store.page(scope, cursor, limit.min(100), now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::envelope::{open, sample_payload, seal, EnvelopeHeader};
    use crate::epoch::EpochKey;
    use crate::identity::{DeviceIdentity, MemberIdentity};
    use crate::store::MemoryMailboxStore;
    #[cfg(feature = "fs")]
    use std::fs;

    fn sealed(key: &EpochKey, scope: [u8; ID_LEN], class: u8) -> Vec<u8> {
        let member = MemberIdentity::generate();
        let device = DeviceIdentity::generate();
        let mut payload = sample_payload(&device, member.member_id(), 1);
        payload.class = class;
        seal(
            key,
            EnvelopeHeader::new([1; ID_LEN], 1, scope),
            &payload.sign(&device),
        )
        .to_bytes()
    }

    fn relay_limits(capacity_bytes: usize) -> MailboxLimits {
        MailboxLimits {
            capacity_bytes,
            max_ttl_seconds: Some(RELAY_MAX_TTL_SECONDS),
        }
    }

    /// Логіка черги однакова для сховища в пам'яті й у файлі.
    macro_rules! on_both_stores {
        ($($scenario:ident),* $(,)?) => {
            mod memory {
                $(
                    #[test]
                    fn $scenario() {
                        super::$scenario(|capacity| {
                            Mailbox::new(MemoryMailboxStore::new(), super::relay_limits(capacity))
                                .unwrap()
                        });
                    }
                )*
                use super::*;
            }
            #[cfg(feature = "fs")]
            mod file {
                $(
                    #[test]
                    fn $scenario() {
                        let dir = tempfile::tempdir().unwrap();
                        super::$scenario(|capacity| {
                            OfflineMailbox::open(dir.path().join("queue"), capacity).unwrap()
                        });
                    }
                )*
                use super::*;
            }
        };
    }

    on_both_stores!(
        store_fetch_and_end_to_end_open,
        quota_ttl_conflict_and_invalid_wire_fail_closed,
        remove_needs_the_same_digest,
        cursor_pages_only_the_requested_recipient,
        seven_day_expiry_is_accepted_and_longer_rejected,
        len_counts_every_recipient,
    );

    /// Локальна черга відправки тримає конверти різним адресатам (власнику таблиці й усім):
    /// `len` рахує чинні конверти всіх адресатів.
    fn len_counts_every_recipient<S: MailboxStore>(open_mailbox: impl Fn(usize) -> Mailbox<S>) {
        let key = EpochKey::generate();
        let mut mailbox = open_mailbox(1 << 16);
        assert_eq!(mailbox.len(100).unwrap(), 0);
        for scope in [[0; ID_LEN], [2; ID_LEN], [3; ID_LEN]] {
            mailbox.put(&sealed(&key, scope, b'C'), 150, 100).unwrap();
        }
        mailbox
            .put(&sealed(&key, [2; ID_LEN], b'C'), 120, 100)
            .unwrap();
        assert_eq!(mailbox.len(100).unwrap(), 4);
        // Прострочене не рахується.
        assert_eq!(mailbox.len(130).unwrap(), 3);
    }

    fn store_fetch_and_end_to_end_open<S: MailboxStore>(
        open_mailbox: impl Fn(usize) -> Mailbox<S>,
    ) {
        let key = EpochKey::generate();
        let scope = [2; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let mut mailbox = open_mailbox(4096);
        assert_eq!(mailbox.put(&bytes, 1000, 1).unwrap(), PutResult::Stored);
        assert_eq!(
            mailbox.put(&bytes, 1000, 1).unwrap(),
            PutResult::AlreadyStored
        );
        assert!(mailbox
            .fetch([3; ID_LEN], 0, 10, 2)
            .unwrap()
            .envelopes
            .is_empty());
        let page = mailbox.fetch(scope, 0, 10, 2).unwrap();
        assert_eq!(page.envelopes, vec![bytes]);
        assert!(!page.has_more);
        assert!(mailbox
            .fetch(scope, page.next_cursor, 10, 2)
            .unwrap()
            .envelopes
            .is_empty());
        let parsed = Envelope::from_bytes(&page.envelopes[0]).unwrap();
        assert_eq!(open(&key, &parsed).unwrap().payload.class, b'C');
        assert!(mailbox
            .fetch(scope, 0, 10, 1000)
            .unwrap()
            .envelopes
            .is_empty());
    }

    fn quota_ttl_conflict_and_invalid_wire_fail_closed<S: MailboxStore>(
        open_mailbox: impl Fn(usize) -> Mailbox<S>,
    ) {
        let key = EpochKey::generate();
        let scope = [4; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let mut mailbox = open_mailbox(bytes.len());
        assert!(matches!(
            mailbox.put(&bytes, 1, 1),
            Err(MailboxError::InvalidExpiry)
        ));
        assert!(matches!(
            mailbox.put(&bytes, RELAY_MAX_TTL_SECONDS + 2, 1),
            Err(MailboxError::InvalidExpiry)
        ));
        assert!(matches!(
            mailbox.put(b"plaintext", 100, 1),
            Err(MailboxError::InvalidEnvelope)
        ));
        mailbox.put(&bytes, 100, 1).unwrap();
        let another = sealed(&key, scope, b'C');
        assert!(matches!(
            mailbox.put(&another, 100, 1),
            Err(MailboxError::Capacity)
        ));
        let mut conflicting = bytes.clone();
        *conflicting.last_mut().unwrap() ^= 1;
        assert!(matches!(
            mailbox.put(&conflicting, 100, 1),
            Err(MailboxError::ConflictingEnvelope)
        ));
        assert!(mailbox.fetch(scope, 0, 1, 2).unwrap().envelopes[0] == bytes);
        // Прострочений запис звільняє квоту.
        assert_eq!(mailbox.put(&another, 200, 100).unwrap(), PutResult::Stored);
    }

    fn remove_needs_the_same_digest<S: MailboxStore>(open_mailbox: impl Fn(usize) -> Mailbox<S>) {
        let key = EpochKey::generate();
        let scope = [5; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let envelope = Envelope::from_bytes(&bytes).unwrap();
        let id = envelope.header.envelope_id;
        let mut mailbox = open_mailbox(4096);
        mailbox.put(&bytes, 100, 1).unwrap();
        assert!(matches!(
            mailbox.remove(scope, id, &[0; KEY_LEN], 2),
            Err(MailboxError::ConflictingEnvelope)
        ));
        assert_eq!(
            mailbox.fetch(scope, 0, 10, 2).unwrap().envelopes,
            vec![bytes.clone()]
        );
        let digest = sha256(&[&bytes]);
        assert_eq!(
            mailbox.remove(scope, id, &digest, 2).unwrap(),
            RemoveResult::Removed
        );
        assert_eq!(
            mailbox.remove(scope, id, &digest, 2).unwrap(),
            RemoveResult::NotFound
        );
        assert!(mailbox.fetch(scope, 0, 10, 2).unwrap().envelopes.is_empty());
    }

    fn cursor_pages_only_the_requested_recipient<S: MailboxStore>(
        open_mailbox: impl Fn(usize) -> Mailbox<S>,
    ) {
        let key = EpochKey::generate();
        let first = [6; ID_LEN];
        let other = [7; ID_LEN];
        let mut mailbox = open_mailbox(4096);
        let a = sealed(&key, first, b'C');
        let b = sealed(&key, other, b'C');
        let c = sealed(&key, first, b'C');
        mailbox.put(&a, 100, 1).unwrap();
        mailbox.put(&b, 100, 1).unwrap();
        mailbox.put(&c, 100, 1).unwrap();
        let page = mailbox.fetch(first, 0, 1, 2).unwrap();
        assert_eq!(page.envelopes, vec![a]);
        assert!(page.has_more);
        let next = mailbox.fetch(first, page.next_cursor, 1, 2).unwrap();
        assert_eq!(next.envelopes, vec![c]);
        assert!(!next.has_more);
        assert_eq!(mailbox.fetch(other, 0, 1, 2).unwrap().envelopes, vec![b]);
    }

    fn seven_day_expiry_is_accepted_and_longer_rejected<S: MailboxStore>(
        open_mailbox: impl Fn(usize) -> Mailbox<S>,
    ) {
        let key = EpochKey::generate();
        let now = 1_900_000_000;
        let mut mailbox = open_mailbox(4096);
        let week = sealed(&key, [3; ID_LEN], b'C');
        let longer = sealed(&key, [3; ID_LEN], b'C');
        assert_eq!(
            mailbox
                .put(&week, now + RELAY_MAX_TTL_SECONDS, now)
                .unwrap(),
            PutResult::Stored
        );
        assert!(matches!(
            mailbox.put(&longer, now + RELAY_MAX_TTL_SECONDS + 1, now),
            Err(MailboxError::InvalidExpiry)
        ));
        assert!(matches!(
            mailbox.put(&longer, i64::MAX, now),
            Err(MailboxError::InvalidExpiry)
        ));
    }

    #[test]
    fn invalid_limits_are_rejected() {
        for capacity_bytes in [0, MAX_CAPACITY_BYTES + 1] {
            assert!(matches!(
                Mailbox::new(MemoryMailboxStore::new(), relay_limits(capacity_bytes)),
                Err(MailboxError::Capacity)
            ));
        }
        assert!(matches!(
            Mailbox::new(
                MemoryMailboxStore::new(),
                MailboxLimits {
                    capacity_bytes: 1,
                    max_ttl_seconds: Some(0),
                }
            ),
            Err(MailboxError::InvalidExpiry)
        ));
    }

    #[test]
    fn unbounded_memory_mailbox_keeps_entry_forever() {
        let key = EpochKey::generate();
        let scope = [8; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let mut mailbox = Mailbox::new(
            MemoryMailboxStore::new(),
            MailboxLimits {
                capacity_bytes: 4096,
                max_ttl_seconds: None,
            },
        )
        .unwrap();
        assert!(matches!(
            mailbox.put(&bytes, 1, 1),
            Err(MailboxError::InvalidExpiry)
        ));
        assert_eq!(mailbox.put(&bytes, i64::MAX, 1).unwrap(), PutResult::Stored);
        assert_eq!(
            mailbox.fetch(scope, 0, 10, i64::MAX - 1).unwrap().envelopes,
            vec![bytes]
        );
    }

    #[cfg(feature = "fs")]
    #[test]
    fn mailbox_accepts_seven_day_expiry_and_rejects_longer() {
        let dir = tempfile::tempdir().unwrap();
        let key = EpochKey::generate();
        let now = 1_900_000_000;
        let path = dir.path().join("queue");
        let mut mailbox = OfflineMailbox::open(&path, 4096).unwrap();
        let week = sealed(&key, [3; ID_LEN], b'C');
        let longer = sealed(&key, [3; ID_LEN], b'C');
        assert_eq!(
            mailbox
                .put(&week, now + RELAY_MAX_TTL_SECONDS, now)
                .unwrap(),
            PutResult::Stored
        );
        assert!(matches!(
            mailbox.put(&longer, now + RELAY_MAX_TTL_SECONDS + 1, now),
            Err(MailboxError::InvalidExpiry)
        ));
        drop(mailbox);
        // Строк переживає перезапуск: пакет видно до останньої секунди тижня.
        let mailbox = OfflineMailbox::open(&path, 4096).unwrap();
        let fetch_at = |at| mailbox.fetch([3; ID_LEN], 0, 10, at).unwrap().envelopes;
        assert_eq!(fetch_at(now + RELAY_MAX_TTL_SECONDS - 1), vec![week]);
        assert!(fetch_at(now + RELAY_MAX_TTL_SECONDS).is_empty());
    }

    #[cfg(feature = "fs")]
    #[test]
    fn unbounded_mailbox_keeps_entry_forever() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("outbox");
        let key = EpochKey::generate();
        let scope = [8; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let mut mailbox = OfflineMailbox::open_unbounded(&path, 4096).unwrap();
        assert_eq!(mailbox.put(&bytes, i64::MAX, 1).unwrap(), PutResult::Stored);
        drop(mailbox);
        let mailbox = OfflineMailbox::open_unbounded(&path, 4096).unwrap();
        assert_eq!(
            mailbox.fetch(scope, 0, 10, i64::MAX - 1).unwrap().envelopes,
            vec![bytes]
        );
    }

    /// Фікстура — знімок, записаний кодом до виділення трейтів (next_seq = 4; записи 1 і 3
    /// адресата 0x21 зі строками 1 900 050 000 і 1 900 040 000; запис 2 видалено).
    #[cfg(feature = "fs")]
    #[test]
    fn file_mailbox_reads_snapshot_written_by_previous_format() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("queue");
        fs::write(
            &path,
            crate::hex::decode(include_str!("../testdata/ewrelay1.hex")),
        )
        .unwrap();
        let a = crate::hex::decode(include_str!("../testdata/ewrelay1-a.hex"));
        let c = crate::hex::decode(include_str!("../testdata/ewrelay1-c.hex"));
        let now = 1_900_000_002;
        let mut mailbox = OfflineMailbox::open(&path, 1 << 20).unwrap();
        let page = mailbox.fetch([0x21; ID_LEN], 0, 10, now).unwrap();
        assert_eq!(page.envelopes, vec![a.clone(), c.clone()]);
        assert_eq!(page.next_cursor, 3);
        assert!(mailbox
            .fetch([0x22; ID_LEN], 0, 10, now)
            .unwrap()
            .envelopes
            .is_empty());
        // Строк кожного запису збережено: `c` минає раніше за `a`.
        assert_eq!(
            mailbox
                .fetch([0x21; ID_LEN], 0, 10, 1_900_040_000)
                .unwrap()
                .envelopes,
            vec![a.clone()]
        );
        // Наступний номер продовжується з файлу (4), а запис іде в той самий формат.
        assert_eq!(
            mailbox.put(&a, 1_900_050_000, now).unwrap(),
            PutResult::AlreadyStored
        );
        let key = EpochKey::generate();
        let d = sealed(&key, [0x21; ID_LEN], b'C');
        mailbox.put(&d, 1_900_050_000, now).unwrap();
        assert_eq!(
            mailbox.fetch([0x21; ID_LEN], 3, 10, now).unwrap(),
            Page {
                envelopes: vec![d.clone()],
                next_cursor: 4,
                has_more: false,
            }
        );
        drop(mailbox);
        let bytes = fs::read(&path).unwrap();
        assert_eq!(&bytes[..8], b"EWRELAY1");
        assert_eq!(bytes[8..16], 5u64.to_be_bytes());
        let mailbox = OfflineMailbox::open(&path, 1 << 20).unwrap();
        assert_eq!(
            mailbox.fetch([0x21; ID_LEN], 0, 10, now).unwrap().envelopes,
            vec![a, c, d]
        );
    }

    #[cfg(feature = "fs")]
    #[test]
    fn offline_store_survives_restart_without_plaintext() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("relay.queue");
        let key = EpochKey::generate();
        let scope = [2; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let mut mailbox = OfflineMailbox::open(&path, 4096).unwrap();
        assert_eq!(mailbox.put(&bytes, 1000, 1).unwrap(), PutResult::Stored);
        drop(mailbox);
        let mailbox = OfflineMailbox::open(&path, 4096).unwrap();
        assert_eq!(
            mailbox.fetch(scope, 0, 10, 2).unwrap().envelopes,
            vec![bytes]
        );
        assert!(!fs::read(path)
            .unwrap()
            .windows(b"synthetic".len())
            .any(|part| part == b"synthetic"));
    }

    #[cfg(feature = "fs")]
    #[test]
    fn remove_survives_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("queue");
        let key = EpochKey::generate();
        let scope = [5; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let id = Envelope::from_bytes(&bytes).unwrap().header.envelope_id;
        let mut mailbox = OfflineMailbox::open(&path, 4096).unwrap();
        mailbox.put(&bytes, 100, 1).unwrap();
        mailbox.remove(scope, id, &sha256(&[&bytes]), 2).unwrap();
        drop(mailbox);
        let mailbox = OfflineMailbox::open(&path, 4096).unwrap();
        assert!(mailbox.fetch(scope, 0, 10, 2).unwrap().envelopes.is_empty());
    }

    #[cfg(feature = "fs")]
    #[test]
    fn damaged_snapshot_is_rejected_without_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("queue");
        fs::write(&path, b"broken").unwrap();
        assert!(matches!(
            OfflineMailbox::open(&path, 1024),
            Err(MailboxError::Corrupt)
        ));
        assert_eq!(fs::read(path).unwrap(), b"broken");
    }

    #[cfg(feature = "fs")]
    #[test]
    fn concurrent_open_is_rejected_then_restart_keeps_the_first_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("queue");
        let key = EpochKey::generate();
        let scope = [9; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let mut first = OfflineMailbox::open(&path, 4096).unwrap();
        assert!(matches!(
            OfflineMailbox::open(&path, 4096),
            Err(MailboxError::Busy)
        ));
        first.put(&bytes, 100, 1).unwrap();
        drop(first);
        let second = OfflineMailbox::open(&path, 4096).unwrap();
        assert_eq!(second.fetch(scope, 0, 1, 2).unwrap().envelopes, vec![bytes]);
    }

    #[test]
    fn signed_stored_receipt_is_bound_to_relay_and_exact_ciphertext() {
        use crate::receipt::StoredReceipt;
        let dir = tempfile::tempdir().unwrap();
        let key = EpochKey::generate();
        let scope = [10; ID_LEN];
        let bytes = sealed(&key, scope, b'C');
        let relay = DeviceIdentity::generate();
        let mut mailbox = OfflineMailbox::open(dir.path().join("queue"), 4096).unwrap();
        let first = mailbox.put_with_receipt(&bytes, 100, 1, &relay).unwrap();
        assert_eq!(first.result, PutResult::Stored);
        first.receipt.verify(&relay.public(), &bytes, 2).unwrap();
        let parsed = StoredReceipt::from_bytes(&first.receipt.to_bytes()).unwrap();
        assert_eq!(parsed, first.receipt);
        let repeat = mailbox.put_with_receipt(&bytes, 200, 2, &relay).unwrap();
        assert_eq!(repeat.result, PutResult::AlreadyStored);
        assert_eq!(repeat.receipt, first.receipt);
        assert!(first
            .receipt
            .verify(&DeviceIdentity::generate().public(), &bytes, 2)
            .is_err());
        assert!(first.receipt.verify(&relay.public(), &bytes, 100).is_err());
        let mut tampered = bytes.clone();
        *tampered.last_mut().unwrap() ^= 1;
        assert!(first.receipt.verify(&relay.public(), &tampered, 2).is_err());
        let mut bad_signature = first.receipt.to_bytes();
        *bad_signature.last_mut().unwrap() ^= 1;
        let bad = StoredReceipt::from_bytes(&bad_signature).unwrap();
        assert!(bad.verify(&relay.public(), &bytes, 2).is_err());
        assert!(StoredReceipt::from_bytes(&bad_signature[..bad_signature.len() - 1]).is_err());
        assert_eq!(
            mailbox.fetch(scope, 0, 1, 2).unwrap().envelopes,
            vec![bytes]
        );
    }
}
