//! Сховище вузла Relay і черги конвертів як трейти (Task 2 плану «Колективи: ретранслятор на
//! Cloudflare»). Логіка черги ([`Mailbox`](super::relay::Mailbox)) і вузла
//! ([`RelayNode`](super::relay_node::RelayNode)) одна; змінюється лише, де лежать байти:
//!
//! - файли (фіча `fs`): [`FileMailboxStore`] — знімок `EWRELAY1`, [`FileNodeStore`] — тека з
//!   `node.key`, `*.journal` і `*.mailbox`; формати ті самі, що до виділення трейтів;
//! - пам'ять: [`MemoryMailboxStore`], [`MemoryNodeStore`] — для тестів і як зразок для
//!   SQLite-сховища Durable Object (один об'єкт — один колектив). Клон ділить той самий стан,
//!   тож «перезапуск» вузла над клоном бачить усе записане раніше.
//!
//! Методи синхронні: і файл, і SQLite Durable Object відповідають без очікування.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, MutexGuard};

use super::epoch::CollectiveId;
use super::relay::{MailboxError, Page};
use super::relay_node::NodeDenied;
use super::{random_array, ID_LEN, KEY_LEN};

#[cfg(feature = "fs")]
mod file;
#[cfg(feature = "fs")]
pub use file::{FileMailboxStore, FileNodeStore};

/// Спільна перевірка контракту [`MailboxStore`] для кожної реалізації (пам'ять, файл,
/// SQLite Durable Object у `relay-worker/`).
#[cfg(any(test, feature = "test-support"))]
pub mod contract;

/// Скільки байтів конвертів вузол віддає в одній сторінці `fetch` (завжди принаймні один
/// конверт, щоб курсор просувався). Тримає відповідь і пам'ять Durable Object у межах.
pub const PAGE_MAX_BYTES: usize = 4 * 1024 * 1024;

/// Найдовший строк зберігання пакета на вузлі Relay: 7 діб.
pub const RELAY_MAX_TTL_SECONDS: i64 = 7 * 24 * 60 * 60;

/// Один збережений конверт. `digest` — SHA-256 байтів конверта.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct StoredEntry {
    pub seq: u64,
    pub expires_at: i64,
    pub scope: [u8; ID_LEN],
    pub id: [u8; ID_LEN],
    pub digest: [u8; KEY_LEN],
    pub bytes: Vec<u8>,
}

/// Межі черги. `max_ttl_seconds: None` — черга без строку (локальна черга відправки
/// клієнта): приймає будь-який строк у майбутньому, зокрема `i64::MAX`.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct MailboxLimits {
    pub capacity_bytes: usize,
    pub max_ttl_seconds: Option<i64>,
}

/// Де лежать конверти однієї черги. Перевірки (строк, квота, конфлікт) робить
/// [`Mailbox`](super::relay::Mailbox); сховище лише зберігає й шукає.
pub trait MailboxStore {
    /// Номер, під яким ляже наступний запис (≥ 1).
    fn next_seq(&self) -> Result<u64, MailboxError>;
    /// Чинний (не прострочений на `now`) запис із цим адресатом і номером конверта.
    fn find_live(
        &self,
        scope: [u8; ID_LEN],
        id: [u8; ID_LEN],
        now: i64,
    ) -> Result<Option<(u64, [u8; KEY_LEN])>, MailboxError>;
    /// Чинні на `now` записи: (кількість, байтів).
    fn live_usage(&self, now: i64) -> Result<(usize, usize), MailboxError>;
    /// Зберегти запис. `entry.seq` має дорівнювати [`Self::next_seq`] (інакше
    /// [`MailboxError::Corrupt`] і нічого не змінюється: так виявляється і повтор номера, і
    /// пропуск — втрачене оновлення між читанням `next_seq` і записом). Разом із записом
    /// `next_seq` стає `entry.seq + 1` (атомарно: або обидва, або нічого).
    fn insert(&mut self, entry: StoredEntry) -> Result<(), MailboxError>;
    /// Видалити запис за номером (немає — не помилка).
    fn delete(&mut self, seq: u64) -> Result<(), MailboxError>;
    /// Чинні записи адресата з номером > `after`, за зростанням номера, не більше `limit`.
    fn page(
        &self,
        scope: [u8; ID_LEN],
        after: u64,
        limit: usize,
        now: i64,
    ) -> Result<Page, MailboxError>;
    /// Прибрати прострочені записи. Вони й так невидимі: усі читання фільтрують за `now`.
    fn purge_expired(&mut self, now: i64) -> Result<(), MailboxError>;
}

/// Де лежить стан вузла Relay: ключ вузла, журнали складу й черги колективів.
pub trait NodeStore {
    type Mailbox: MailboxStore;
    /// Секрет ключа вузла; створюється один раз і далі не змінюється.
    fn node_secret(&mut self) -> Result<[u8; KEY_LEN], String>;
    /// Усі збережені журнали складу (сирі записи від `seq = 1`).
    // Сигнатура з інтерфейсу плану (Task 3 реалізує її на Durable Object) — без псевдоніма.
    #[allow(clippy::type_complexity)]
    fn journals(&self) -> Result<Vec<(CollectiveId, Vec<Vec<u8>>)>, String>;
    /// Замінити журнал колективу цілком.
    fn write_journal(&mut self, id: &CollectiveId, records: &[Vec<u8>]) -> Result<(), NodeDenied>;
    /// Черга колективу (створюється за потреби).
    fn mailbox(
        &mut self,
        id: &CollectiveId,
        limits: MailboxLimits,
    ) -> Result<Self::Mailbox, NodeDenied>;
}

/// Облік обмежень сторінки: кількість ([`Page`] не більше `limit`) і байти
/// ([`PAGE_MAX_BYTES`]; перший конверт беремо завжди — прогрес гарантований). Спільне для
/// пам'яті, файлу й SQLite Durable Object.
#[derive(Debug)]
pub struct PageBudget {
    limit: usize,
    taken: usize,
    bytes: usize,
}

impl PageBudget {
    pub fn new(limit: usize) -> Self {
        Self {
            limit,
            taken: 0,
            bytes: 0,
        }
    }

    /// Чи вміститься ще один конверт довжини `len`; якщо так — враховує його.
    pub fn admit(&mut self, len: usize) -> bool {
        if self.taken == self.limit
            || (self.taken > 0 && self.bytes.saturating_add(len) > PAGE_MAX_BYTES)
        {
            return false;
        }
        self.taken += 1;
        self.bytes = self.bytes.saturating_add(len);
        true
    }
}

/// Сторінка з упорядкованих за номером записів (спільне для пам'яті й файлу).
pub(crate) fn page_of<'a>(
    entries: impl IntoIterator<Item = &'a StoredEntry>,
    scope: [u8; ID_LEN],
    after: u64,
    limit: usize,
    now: i64,
) -> Page {
    let mut page = Page {
        envelopes: Vec::new(),
        next_cursor: after,
        has_more: false,
    };
    let mut budget = PageBudget::new(limit);
    for entry in entries
        .into_iter()
        .filter(|entry| entry.scope == scope && entry.seq > after && entry.expires_at > now)
    {
        if !budget.admit(entry.bytes.len()) {
            page.has_more = true;
            break;
        }
        page.next_cursor = entry.seq;
        page.envelopes.push(entry.bytes.clone());
    }
    page
}

pub(crate) fn find_live_in<'a>(
    entries: impl IntoIterator<Item = &'a StoredEntry>,
    scope: [u8; ID_LEN],
    id: [u8; ID_LEN],
    now: i64,
) -> Option<(u64, [u8; KEY_LEN])> {
    entries
        .into_iter()
        .find(|entry| entry.expires_at > now && entry.scope == scope && entry.id == id)
        .map(|entry| (entry.seq, entry.digest))
}

pub(crate) fn live_usage_of<'a>(
    entries: impl IntoIterator<Item = &'a StoredEntry>,
    now: i64,
) -> (usize, usize) {
    entries
        .into_iter()
        .filter(|entry| entry.expires_at > now)
        .fold((0, 0), |(count, bytes), entry| {
            (count + 1, bytes + entry.bytes.len())
        })
}

fn locked<T>(state: &Mutex<T>) -> MutexGuard<'_, T> {
    // Отруєний м'ютекс означає паніку в іншому потоці посеред зміни простих колекцій;
    // стан лишається узгодженим (кожна зміна — одна операція над Vec/BTreeMap).
    state
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Debug)]
struct MemoryMailboxState {
    next_seq: u64,
    entries: Vec<StoredEntry>,
}

/// Черга в пам'яті. Клон — та сама черга.
#[derive(Clone, Debug)]
pub struct MemoryMailboxStore {
    state: Arc<Mutex<MemoryMailboxState>>,
}

impl MemoryMailboxStore {
    pub fn new() -> Self {
        Self {
            state: Arc::new(Mutex::new(MemoryMailboxState {
                next_seq: 1,
                entries: Vec::new(),
            })),
        }
    }
}

impl Default for MemoryMailboxStore {
    fn default() -> Self {
        Self::new()
    }
}

impl MailboxStore for MemoryMailboxStore {
    fn next_seq(&self) -> Result<u64, MailboxError> {
        Ok(locked(&self.state).next_seq)
    }

    fn find_live(
        &self,
        scope: [u8; ID_LEN],
        id: [u8; ID_LEN],
        now: i64,
    ) -> Result<Option<(u64, [u8; KEY_LEN])>, MailboxError> {
        Ok(find_live_in(&locked(&self.state).entries, scope, id, now))
    }

    fn live_usage(&self, now: i64) -> Result<(usize, usize), MailboxError> {
        Ok(live_usage_of(&locked(&self.state).entries, now))
    }

    fn insert(&mut self, entry: StoredEntry) -> Result<(), MailboxError> {
        let mut state = locked(&self.state);
        let next_seq = entry.seq.checked_add(1).ok_or(MailboxError::Capacity)?;
        if entry.seq != state.next_seq {
            return Err(MailboxError::Corrupt);
        }
        state.next_seq = next_seq;
        state.entries.push(entry);
        Ok(())
    }

    fn delete(&mut self, seq: u64) -> Result<(), MailboxError> {
        locked(&self.state).entries.retain(|entry| entry.seq != seq);
        Ok(())
    }

    fn page(
        &self,
        scope: [u8; ID_LEN],
        after: u64,
        limit: usize,
        now: i64,
    ) -> Result<Page, MailboxError> {
        Ok(page_of(
            &locked(&self.state).entries,
            scope,
            after,
            limit,
            now,
        ))
    }

    fn purge_expired(&mut self, now: i64) -> Result<(), MailboxError> {
        locked(&self.state)
            .entries
            .retain(|entry| entry.expires_at > now);
        Ok(())
    }
}

#[derive(Debug, Default)]
struct MemoryNodeState {
    secret: Option<[u8; KEY_LEN]>,
    journals: BTreeMap<CollectiveId, Vec<Vec<u8>>>,
    mailboxes: BTreeMap<CollectiveId, MemoryMailboxStore>,
}

/// Стан вузла в пам'яті. Клон — той самий вузол (як сховище Durable Object, що переживає
/// вивантаження об'єкта).
#[derive(Clone, Debug, Default)]
pub struct MemoryNodeStore {
    state: Arc<Mutex<MemoryNodeState>>,
}

impl MemoryNodeStore {
    pub fn new() -> Self {
        Self::default()
    }
}

impl NodeStore for MemoryNodeStore {
    type Mailbox = MemoryMailboxStore;

    fn node_secret(&mut self) -> Result<[u8; KEY_LEN], String> {
        Ok(*locked(&self.state).secret.get_or_insert_with(random_array))
    }

    fn journals(&self) -> Result<Vec<(CollectiveId, Vec<Vec<u8>>)>, String> {
        Ok(locked(&self.state)
            .journals
            .iter()
            .map(|(id, records)| (*id, records.clone()))
            .collect())
    }

    fn write_journal(&mut self, id: &CollectiveId, records: &[Vec<u8>]) -> Result<(), NodeDenied> {
        locked(&self.state).journals.insert(*id, records.to_vec());
        Ok(())
    }

    fn mailbox(
        &mut self,
        id: &CollectiveId,
        _limits: MailboxLimits,
    ) -> Result<Self::Mailbox, NodeDenied> {
        Ok(locked(&self.state)
            .mailboxes
            .entry(*id)
            .or_default()
            .clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_mailbox_store_keeps_the_contract() {
        contract::mailbox_store(MemoryMailboxStore::new());
    }

    #[test]
    fn memory_mailbox_store_caps_page_bytes() {
        contract::page_byte_budget(MemoryMailboxStore::new());
    }

    #[cfg(feature = "fs")]
    #[test]
    fn file_mailbox_store_keeps_the_contract() {
        let dir = tempfile::tempdir().unwrap();
        contract::mailbox_store(FileMailboxStore::open(dir.path().join("queue"), 1 << 20).unwrap());
    }

    #[cfg(feature = "fs")]
    #[test]
    fn file_mailbox_store_caps_page_bytes() {
        let dir = tempfile::tempdir().unwrap();
        contract::page_byte_budget(
            FileMailboxStore::open(dir.path().join("queue"), 64 << 20).unwrap(),
        );
    }
}
