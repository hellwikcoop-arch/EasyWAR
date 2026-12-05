//! Сховище вузла Relay у SQLite Durable Object: один об'єкт — один колектив.
//!
//! Таблиці (план, Task 3):
//! - `journal(seq INTEGER PRIMARY KEY, record BLOB)` — журнал складу від `seq = 1`;
//! - `mailbox(seq INTEGER PRIMARY KEY, expires_at INTEGER, scope BLOB, id BLOB, digest BLOB,
//!   bytes BLOB)` — черга конвертів;
//! - `meta(key TEXT PRIMARY KEY, value BLOB)` — `collective` (16 байтів) і `next_seq` (u64 BE).
//!
//! Ключ вузла — із секрету Worker `RELAY_NODE_KEY`, у таблицях його немає.
//!
//! SQL API Durable Object синхронний (`ctx.storage.sql.exec`), тож трейти
//! [`NodeStore`]/[`MailboxStore`] реалізуються прямо, без попереднього завантаження рядків.
//! Атомарність: записи без проміжного `await` Durable Object фіксує однією транзакцією, а
//! `RelayNode::handle` синхронний — увесь запит лягає разом або не лягає зовсім.
//!
//! Сама мова запитів відокремлена трейтом [`Sql`]: у Worker — `worker::SqlStorage`, у тестах
//! на хості — `rusqlite` (той самий SQLite), щоб перевіряти сховище без середовища Cloudflare.

use collective_core::epoch::CollectiveId;
use collective_core::relay::{MailboxError, Page};
use collective_core::relay_node::NodeDenied;
use collective_core::store::{MailboxLimits, MailboxStore, NodeStore, StoredEntry};
use collective_core::{ID_LEN, KEY_LEN};

/// Значення комірки SQLite (лише ті типи, що вживає сховище).
#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Null,
    Integer(i64),
    Text(String),
    Blob(Vec<u8>),
}

/// Синхронне виконання одного SQL-оператора з параметрами `?`; відповідь — рядки.
pub trait Sql {
    fn exec(&self, query: &str, params: &[Value]) -> Result<Vec<Vec<Value>>, String>;
}

const SCHEMA: [&str; 5] = [
    "CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY, record BLOB)",
    "CREATE TABLE IF NOT EXISTS mailbox(seq INTEGER PRIMARY KEY, expires_at INTEGER, \
     scope BLOB, id BLOB, digest BLOB, bytes BLOB)",
    "CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value BLOB)",
    "CREATE INDEX IF NOT EXISTS mailbox_scope ON mailbox(scope, seq)",
    "CREATE INDEX IF NOT EXISTS mailbox_id ON mailbox(scope, id)",
];

/// Створити таблиці (ідемпотентно).
pub fn migrate(sql: &impl Sql) -> Result<(), String> {
    for statement in SCHEMA {
        sql.exec(statement, &[])?;
    }
    Ok(())
}

fn blob<const N: usize>(value: &Value) -> Option<[u8; N]> {
    match value {
        Value::Blob(bytes) => bytes.as_slice().try_into().ok(),
        _ => None,
    }
}

fn integer(value: &Value) -> Option<i64> {
    match value {
        Value::Integer(n) => Some(*n),
        _ => None,
    }
}

fn seq_value(seq: u64) -> Result<Value, MailboxError> {
    i64::try_from(seq)
        .map(Value::Integer)
        .map_err(|_| MailboxError::Capacity)
}

fn corrupt(_: String) -> MailboxError {
    MailboxError::Corrupt
}

fn meta(sql: &impl Sql, key: &str) -> Result<Option<Vec<u8>>, String> {
    let rows = sql.exec(
        "SELECT value FROM meta WHERE key = ?",
        &[Value::Text(key.to_owned())],
    )?;
    match rows.first().and_then(|row| row.first()) {
        None => Ok(None),
        Some(Value::Blob(bytes)) => Ok(Some(bytes.clone())),
        Some(_) => Err(format!("meta.{key}: не BLOB")),
    }
}

fn set_meta(sql: &impl Sql, key: &str, value: &[u8]) -> Result<(), String> {
    sql.exec(
        "INSERT INTO meta(key, value) VALUES (?, ?) \
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        &[Value::Text(key.to_owned()), Value::Blob(value.to_vec())],
    )
    .map(drop)
}

/// Черга колективу в таблиці `mailbox`.
#[derive(Clone)]
pub struct SqlMailboxStore<Q: Sql + Clone> {
    sql: Q,
}

impl<Q: Sql + Clone> SqlMailboxStore<Q> {
    /// Над уже створеними таблицями ([`migrate`]).
    pub fn new(sql: Q) -> Self {
        Self { sql }
    }

    fn entries(&self, query: &str, params: &[Value]) -> Result<Vec<StoredEntry>, MailboxError> {
        self.sql
            .exec(query, params)
            .map_err(corrupt)?
            .iter()
            .map(|row| match row.as_slice() {
                [seq, expires_at, scope, id, digest, Value::Blob(bytes)] => Some(StoredEntry {
                    seq: u64::try_from(integer(seq)?).ok()?,
                    expires_at: integer(expires_at)?,
                    scope: blob(scope)?,
                    id: blob(id)?,
                    digest: blob(digest)?,
                    bytes: bytes.clone(),
                }),
                _ => None,
            })
            .collect::<Option<Vec<_>>>()
            .ok_or(MailboxError::Corrupt)
    }
}

const ENTRY_COLUMNS: &str = "seq, expires_at, scope, id, digest, bytes";

impl<Q: Sql + Clone> MailboxStore for SqlMailboxStore<Q> {
    fn next_seq(&self) -> Result<u64, MailboxError> {
        match meta(&self.sql, "next_seq").map_err(corrupt)? {
            None => Ok(1),
            Some(bytes) => bytes
                .as_slice()
                .try_into()
                .map(u64::from_be_bytes)
                .map_err(|_| MailboxError::Corrupt),
        }
    }

    fn find_live(
        &self,
        scope: [u8; ID_LEN],
        id: [u8; ID_LEN],
        now: i64,
    ) -> Result<Option<(u64, [u8; KEY_LEN])>, MailboxError> {
        let rows = self
            .sql
            .exec(
                "SELECT seq, digest FROM mailbox \
                 WHERE scope = ? AND id = ? AND expires_at > ? ORDER BY seq LIMIT 1",
                &[
                    Value::Blob(scope.to_vec()),
                    Value::Blob(id.to_vec()),
                    Value::Integer(now),
                ],
            )
            .map_err(corrupt)?;
        match rows.first().map(Vec::as_slice) {
            None => Ok(None),
            Some([seq, digest]) => {
                let seq = integer(seq).and_then(|seq| u64::try_from(seq).ok());
                match (seq, blob(digest)) {
                    (Some(seq), Some(digest)) => Ok(Some((seq, digest))),
                    _ => Err(MailboxError::Corrupt),
                }
            }
            Some(_) => Err(MailboxError::Corrupt),
        }
    }

    fn live_usage(&self, now: i64) -> Result<(usize, usize), MailboxError> {
        let rows = self
            .sql
            .exec(
                "SELECT COUNT(*), COALESCE(SUM(LENGTH(bytes)), 0) FROM mailbox WHERE expires_at > ?",
                &[Value::Integer(now)],
            )
            .map_err(corrupt)?;
        match rows.first().map(Vec::as_slice) {
            Some([count, bytes]) => {
                let as_usize = |value: &Value| integer(value).and_then(|n| usize::try_from(n).ok());
                match (as_usize(count), as_usize(bytes)) {
                    (Some(count), Some(bytes)) => Ok((count, bytes)),
                    _ => Err(MailboxError::Corrupt),
                }
            }
            _ => Err(MailboxError::Corrupt),
        }
    }

    fn insert(&mut self, entry: StoredEntry) -> Result<(), MailboxError> {
        // Номер — лише той, що видало сховище: повтор чи пропуск означає, що між читанням
        // `next_seq` і записом стан змінився (втрачене оновлення), і нічого не пишеться.
        let next_seq = entry.seq.checked_add(1).ok_or(MailboxError::Capacity)?;
        if entry.seq != self.next_seq()? {
            return Err(MailboxError::Corrupt);
        }
        self.sql
            .exec(
                &format!("INSERT INTO mailbox({ENTRY_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)"),
                &[
                    seq_value(entry.seq)?,
                    Value::Integer(entry.expires_at),
                    Value::Blob(entry.scope.to_vec()),
                    Value::Blob(entry.id.to_vec()),
                    Value::Blob(entry.digest.to_vec()),
                    Value::Blob(entry.bytes),
                ],
            )
            .map_err(corrupt)?;
        set_meta(&self.sql, "next_seq", &next_seq.to_be_bytes()).map_err(corrupt)
    }

    fn delete(&mut self, seq: u64) -> Result<(), MailboxError> {
        let Ok(seq) = i64::try_from(seq) else {
            return Ok(());
        };
        self.sql
            .exec("DELETE FROM mailbox WHERE seq = ?", &[Value::Integer(seq)])
            .map(drop)
            .map_err(corrupt)
    }

    fn page(
        &self,
        scope: [u8; ID_LEN],
        after: u64,
        limit: usize,
        now: i64,
    ) -> Result<Page, MailboxError> {
        let mut page = Page {
            envelopes: Vec::new(),
            next_cursor: after,
            has_more: false,
        };
        // Курсор поза діапазоном i64 — за останнім можливим номером: записів після нього немає.
        let Ok(after_value) = i64::try_from(after) else {
            return Ok(page);
        };
        let fetch = i64::try_from(limit.saturating_add(1)).unwrap_or(i64::MAX);
        let entries = self.entries(
            &format!(
                "SELECT {ENTRY_COLUMNS} FROM mailbox \
                 WHERE scope = ? AND seq > ? AND expires_at > ? ORDER BY seq LIMIT ?"
            ),
            &[
                Value::Blob(scope.to_vec()),
                Value::Integer(after_value),
                Value::Integer(now),
                Value::Integer(fetch),
            ],
        )?;
        for entry in entries {
            if page.envelopes.len() == limit {
                page.has_more = true;
                break;
            }
            page.next_cursor = entry.seq;
            page.envelopes.push(entry.bytes);
        }
        Ok(page)
    }

    fn purge_expired(&mut self, now: i64) -> Result<(), MailboxError> {
        self.sql
            .exec(
                "DELETE FROM mailbox WHERE expires_at <= ?",
                &[Value::Integer(now)],
            )
            .map(drop)
            .map_err(corrupt)
    }
}

/// Стан вузла для одного колективу (`collective` — той, за чиїм ідентифікатором Worker
/// направив запит до цього Durable Object).
#[derive(Clone)]
pub struct SqlNodeStore<Q: Sql + Clone> {
    sql: Q,
    node_secret: [u8; KEY_LEN],
    collective: CollectiveId,
}

impl<Q: Sql + Clone> SqlNodeStore<Q> {
    /// Створює таблиці за потреби. Якщо об'єкт уже належить іншому колективу — помилка
    /// (запит направлено не туди), нічого не змінюючи.
    pub fn open(
        sql: Q,
        node_secret: [u8; KEY_LEN],
        collective: CollectiveId,
    ) -> Result<Self, String> {
        migrate(&sql)?;
        if let Some(stored) = meta(&sql, "collective")? {
            if stored != collective {
                return Err("Durable Object належить іншому колективу".to_owned());
            }
        }
        Ok(Self {
            sql,
            node_secret,
            collective,
        })
    }

    fn check(&self, id: &CollectiveId) -> Result<(), NodeDenied> {
        if *id == self.collective {
            Ok(())
        } else {
            Err(NodeDenied::NotHosted)
        }
    }
}

impl<Q: Sql + Clone> NodeStore for SqlNodeStore<Q> {
    type Mailbox = SqlMailboxStore<Q>;

    fn node_secret(&mut self) -> Result<[u8; KEY_LEN], String> {
        Ok(self.node_secret)
    }

    fn journals(&self) -> Result<Vec<(CollectiveId, Vec<Vec<u8>>)>, String> {
        let rows = self
            .sql
            .exec("SELECT seq, record FROM journal ORDER BY seq", &[])?;
        let mut records = Vec::with_capacity(rows.len());
        for (index, row) in rows.iter().enumerate() {
            match row.as_slice() {
                [Value::Integer(seq), Value::Blob(record)] if *seq == index as i64 + 1 => {
                    records.push(record.clone());
                }
                _ => return Err("журнал у Durable Object пошкоджено".to_owned()),
            }
        }
        Ok(if records.is_empty() {
            Vec::new()
        } else {
            vec![(self.collective, records)]
        })
    }

    fn write_journal(&mut self, id: &CollectiveId, records: &[Vec<u8>]) -> Result<(), NodeDenied> {
        self.check(id)?;
        let storage = |_| NodeDenied::Storage;
        self.sql.exec("DELETE FROM journal", &[]).map_err(storage)?;
        for (index, record) in records.iter().enumerate() {
            self.sql
                .exec(
                    "INSERT INTO journal(seq, record) VALUES (?, ?)",
                    &[
                        Value::Integer(index as i64 + 1),
                        Value::Blob(record.clone()),
                    ],
                )
                .map_err(storage)?;
        }
        set_meta(&self.sql, "collective", id).map_err(storage)
    }

    fn mailbox(
        &mut self,
        id: &CollectiveId,
        _limits: MailboxLimits,
    ) -> Result<Self::Mailbox, NodeDenied> {
        self.check(id)?;
        Ok(SqlMailboxStore::new(self.sql.clone()))
    }
}
