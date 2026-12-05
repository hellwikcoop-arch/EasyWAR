//! Файлові сховища (фіча `fs`). Формати не змінились відносно версії до трейтів:
//! черга — знімок `EWRELAY1` (тимчасовий файл → `sync_all` → `persist`, блокування `.lock`),
//! вузол — тека з `node.key`, `<hex>.journal` (`EWRJRNL1`) і `<hex>.mailbox`.

use std::collections::HashSet;
use std::ffi::OsString;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};

use fs2::FileExt;

use super::{
    find_live_in, live_usage_of, page_of, MailboxLimits, MailboxStore, NodeStore, StoredEntry,
};
use crate::codec::{Reader, Writer};
use crate::envelope::Envelope;
use crate::epoch::CollectiveId;
use crate::relay::{
    check_capacity, MailboxError, Page, MAX_CAPACITY_BYTES, MAX_ENVELOPE_BYTES, MAX_RECORDS,
};
use crate::relay_node::NodeDenied;
use crate::{random_array, sha256, ID_LEN, KEY_LEN};

const MAGIC: &[u8; 8] = b"EWRELAY1";
const MAX_FILE_BYTES: u64 = (MAX_CAPACITY_BYTES + MAX_RECORDS * 20 + 20) as u64;
const JOURNAL_MAGIC: &[u8; 8] = b"EWRJRNL1";
const NODE_KEY_FILE: &str = "node.key";

/// Черга у файлі. Один власник файлу одночасно (блокування `<файл>.lock`).
///
/// Прострочені записи [`MailboxStore::purge_expired`] прибирає з пам'яті; з файлу вони
/// зникають із наступним знімком (`insert`/`delete`). До того вони лежать у файлі, але
/// невидимі: кожне читання фільтрує за `now`.
pub struct FileMailboxStore {
    path: PathBuf,
    _lock_file: File,
    capacity_bytes: usize,
    next_seq: u64,
    entries: Vec<StoredEntry>,
}

impl FileMailboxStore {
    pub fn open(path: impl AsRef<Path>, capacity_bytes: usize) -> Result<Self, MailboxError> {
        check_capacity(capacity_bytes)?;
        let path = path.as_ref().to_path_buf();
        let mut lock_name: OsString = path.as_os_str().to_os_string();
        lock_name.push(".lock");
        let lock_file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(PathBuf::from(lock_name))?;
        match FileExt::try_lock_exclusive(&lock_file) {
            Ok(()) => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                return Err(MailboxError::Busy);
            }
            Err(error) => return Err(error.into()),
        }
        let mut store = Self {
            path,
            _lock_file: lock_file,
            capacity_bytes,
            next_seq: 1,
            entries: Vec::new(),
        };
        match fs::metadata(&store.path) {
            Ok(metadata) => {
                if metadata.len() > MAX_FILE_BYTES {
                    return Err(MailboxError::Corrupt);
                }
                store.read_snapshot(&fs::read(&store.path)?)?;
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(error) => return Err(error.into()),
        }
        Ok(store)
    }

    fn read_snapshot(&mut self, bytes: &[u8]) -> Result<(), MailboxError> {
        let mut reader = Reader::new(bytes);
        if reader.fixed::<8>().map_err(|_| MailboxError::Corrupt)? != *MAGIC {
            return Err(MailboxError::Corrupt);
        }
        let next_seq = reader.u64().map_err(|_| MailboxError::Corrupt)?;
        let count = reader.u32().map_err(|_| MailboxError::Corrupt)? as usize;
        if count > MAX_RECORDS || next_seq == 0 {
            return Err(MailboxError::Corrupt);
        }
        let mut entries = Vec::with_capacity(count);
        let mut seen = HashSet::with_capacity(count);
        let mut total = 0usize;
        let mut last_seq = 0;
        for _ in 0..count {
            let seq = reader.u64().map_err(|_| MailboxError::Corrupt)?;
            let expires_at = reader.i64().map_err(|_| MailboxError::Corrupt)?;
            let raw = reader.var().map_err(|_| MailboxError::Corrupt)?;
            if seq <= last_seq || seq >= next_seq || raw.len() > MAX_ENVELOPE_BYTES {
                return Err(MailboxError::Corrupt);
            }
            total = total.checked_add(raw.len()).ok_or(MailboxError::Corrupt)?;
            if total > self.capacity_bytes {
                return Err(MailboxError::Corrupt);
            }
            let envelope = Envelope::from_bytes(raw).map_err(|_| MailboxError::Corrupt)?;
            if !seen.insert((envelope.header.recipient_scope, envelope.header.envelope_id)) {
                return Err(MailboxError::Corrupt);
            }
            entries.push(StoredEntry {
                seq,
                expires_at,
                scope: envelope.header.recipient_scope,
                id: envelope.header.envelope_id,
                digest: sha256(&[raw]),
                bytes: raw.to_vec(),
            });
            last_seq = seq;
        }
        reader.finish().map_err(|_| MailboxError::Corrupt)?;
        self.next_seq = next_seq;
        self.entries = entries;
        Ok(())
    }

    fn write_snapshot(&self, next_seq: u64, entries: &[StoredEntry]) -> Result<(), MailboxError> {
        let size = 20
            + entries
                .iter()
                .map(|entry| 20 + entry.bytes.len())
                .sum::<usize>();
        let mut writer = Writer::with_capacity(size);
        writer.fixed(MAGIC).u64(next_seq).u32(entries.len() as u32);
        for entry in entries {
            writer
                .u64(entry.seq)
                .i64(entry.expires_at)
                .var(&entry.bytes);
        }
        let parent = self.path.parent().ok_or(MailboxError::Corrupt)?;
        let mut temp = tempfile::NamedTempFile::new_in(parent)?;
        temp.write_all(&writer.finish())?;
        temp.as_file_mut().sync_all()?;
        temp.persist(&self.path)
            .map_err(|error| MailboxError::Io(error.error))?;
        #[cfg(unix)]
        File::open(parent)?.sync_all()?;
        Ok(())
    }

    /// Чинний запис конверта (для підпису квитанції `STORED` з фактичним строком).
    pub(crate) fn live_entry(
        &self,
        scope: [u8; ID_LEN],
        id: [u8; ID_LEN],
        now: i64,
    ) -> Option<&StoredEntry> {
        self.entries
            .iter()
            .find(|entry| entry.expires_at > now && entry.scope == scope && entry.id == id)
    }
}

impl MailboxStore for FileMailboxStore {
    fn next_seq(&self) -> Result<u64, MailboxError> {
        Ok(self.next_seq)
    }

    fn find_live(
        &self,
        scope: [u8; ID_LEN],
        id: [u8; ID_LEN],
        now: i64,
    ) -> Result<Option<(u64, [u8; KEY_LEN])>, MailboxError> {
        Ok(find_live_in(&self.entries, scope, id, now))
    }

    fn live_usage(&self, now: i64) -> Result<(usize, usize), MailboxError> {
        Ok(live_usage_of(&self.entries, now))
    }

    fn insert(&mut self, entry: StoredEntry) -> Result<(), MailboxError> {
        let next_seq = entry.seq.checked_add(1).ok_or(MailboxError::Capacity)?;
        if entry.seq != self.next_seq {
            return Err(MailboxError::Corrupt);
        }
        let mut entries = self.entries.clone();
        entries.push(entry);
        self.write_snapshot(next_seq, &entries)?;
        self.next_seq = next_seq;
        self.entries = entries;
        Ok(())
    }

    fn delete(&mut self, seq: u64) -> Result<(), MailboxError> {
        let entries: Vec<StoredEntry> = self
            .entries
            .iter()
            .filter(|entry| entry.seq != seq)
            .cloned()
            .collect();
        self.write_snapshot(self.next_seq, &entries)?;
        self.entries = entries;
        Ok(())
    }

    fn page(
        &self,
        scope: [u8; ID_LEN],
        after: u64,
        limit: usize,
        now: i64,
    ) -> Result<Page, MailboxError> {
        Ok(page_of(&self.entries, scope, after, limit, now))
    }

    fn purge_expired(&mut self, now: i64) -> Result<(), MailboxError> {
        self.entries.retain(|entry| entry.expires_at > now);
        Ok(())
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(text: &str) -> Option<CollectiveId> {
    if text.len() != 2 * ID_LEN {
        return None;
    }
    let mut id = [0; ID_LEN];
    for (i, byte) in id.iter_mut().enumerate() {
        *byte = u8::from_str_radix(text.get(2 * i..2 * i + 2)?, 16).ok()?;
    }
    Some(id)
}

/// Стан вузла в теці даних.
pub struct FileNodeStore {
    dir: PathBuf,
}

impl FileNodeStore {
    /// Створити (за потреби) теку даних із правами лише для власника.
    pub fn open(dir: impl AsRef<Path>) -> Result<Self, String> {
        let dir = dir.as_ref().to_path_buf();
        fs::create_dir_all(&dir).map_err(|error| format!("тека даних вузла: {error}"))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
        }
        Ok(Self { dir })
    }

    fn read_journal(path: &Path) -> Result<Vec<Vec<u8>>, ()> {
        let bytes = fs::read(path).map_err(|_| ())?;
        let mut r = Reader::new(&bytes);
        if &r.fixed::<8>().map_err(|_| ())? != JOURNAL_MAGIC {
            return Err(());
        }
        let count = r.u32().map_err(|_| ())? as usize;
        let mut records = Vec::with_capacity(count.min(4096));
        for _ in 0..count {
            records.push(r.var().map_err(|_| ())?.to_vec());
        }
        r.finish().map_err(|_| ())?;
        Ok(records)
    }
}

impl NodeStore for FileNodeStore {
    type Mailbox = FileMailboxStore;

    fn node_secret(&mut self) -> Result<[u8; KEY_LEN], String> {
        let path = self.dir.join(NODE_KEY_FILE);
        let secret: [u8; KEY_LEN];
        match File::open(&path) {
            Ok(mut file) => {
                let mut bytes = Vec::new();
                file.read_to_end(&mut bytes)
                    .map_err(|error| format!("ключ вузла: {error}"))?;
                secret = bytes
                    .as_slice()
                    .try_into()
                    .map_err(|_| "ключ вузла пошкоджений".to_owned())?;
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                secret = random_array();
                let mut options = OpenOptions::new();
                options.write(true).create_new(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    options.mode(0o600);
                }
                let mut file = options
                    .open(&path)
                    .map_err(|error| format!("ключ вузла: {error}"))?;
                file.write_all(&secret)
                    .and_then(|()| file.sync_all())
                    .map_err(|error| format!("ключ вузла: {error}"))?;
            }
            Err(error) => return Err(format!("ключ вузла: {error}")),
        }
        Ok(secret)
    }

    fn journals(&self) -> Result<Vec<(CollectiveId, Vec<Vec<u8>>)>, String> {
        let entries =
            fs::read_dir(&self.dir).map_err(|error| format!("тека даних вузла: {error}"))?;
        let mut journals = Vec::new();
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Some(collective_id) = name.strip_suffix(".journal").and_then(unhex) else {
                continue;
            };
            let records = Self::read_journal(&entry.path())
                .map_err(|_| format!("журнал {name} пошкоджений"))?;
            journals.push((collective_id, records));
        }
        Ok(journals)
    }

    fn write_journal(&mut self, id: &CollectiveId, records: &[Vec<u8>]) -> Result<(), NodeDenied> {
        let mut w = Writer::with_capacity(12 + records.iter().map(|r| r.len() + 4).sum::<usize>());
        w.fixed(JOURNAL_MAGIC).u32(records.len() as u32);
        for record in records {
            w.var(record);
        }
        let write = || -> io::Result<()> {
            let mut temp = tempfile::NamedTempFile::new_in(&self.dir)?;
            temp.write_all(&w.finish())?;
            temp.as_file_mut().sync_all()?;
            temp.persist(self.dir.join(format!("{}.journal", hex(id))))
                .map_err(|error| error.error)?;
            #[cfg(unix)]
            File::open(&self.dir)?.sync_all()?;
            Ok(())
        };
        write().map_err(|_| NodeDenied::Storage)
    }

    fn mailbox(
        &mut self,
        id: &CollectiveId,
        limits: MailboxLimits,
    ) -> Result<Self::Mailbox, NodeDenied> {
        FileMailboxStore::open(
            self.dir.join(format!("{}.mailbox", hex(id))),
            limits.capacity_bytes,
        )
        .map_err(crate::relay_node::mailbox_denied)
    }
}
