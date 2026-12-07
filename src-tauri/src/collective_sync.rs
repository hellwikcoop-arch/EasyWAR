//! Обмін у колективі на вузлі (E8, C3b, другий зріз; рішення JE 29.10.2026 23:19Z «Так:
//! команди і 0020»). Поверх `CollectiveStore` (#205) і бібліотеки `collective::`:
//!
//! - таблиці колективу з класом і призначенням, підтвердженими власником (міграція 0020); з
//!   них `send_gate` рахує чинний клас;
//! - вступ за запрошенням без мережі: талон, відповідь і пакет ключів передаються як текст
//!   (`EWINV1.` / `EWJOIN1.` / `EWKEYS1.`), який люди пересилають самі;
//! - «Доповісти»: операція підписується пристроєм, проходить `authorize_send` з
//!   `GatePolicy::CURRENT` і кладеться в **локальну** чергу відправки (`OfflineMailbox`, без
//!   строку). Адресат — власник таблиці (`member_scope`), а зміни самого власника — усім
//!   (`COLLECTIVE_SCOPE`). Черга передається лише через ретранслятор колективу (`relay_sync`,
//!   рішення власника 05.12.2026), коли адресу й ключ вузла задав користувач.
//!
//! - дані таблиці (міграція 0023): власник задає стовпці, зміна рядків — операція
//!   `{"v":1,"rows":[…]}`; запечатаний конверт кожної доповіді зберігається локально, а
//!   «Оновити таблицю» відкриває конверти паролем і перевіряє їх `replay::receive`.
//!
//! Назовні (у JS) — лише відбитки, назви, лічильники, коди відмов і тексти для пересилання;
//! жодного секрету чи ключа епохи у відкритому вигляді.

use std::path::PathBuf;

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sqlx::{Row, Sqlite, Transaction};
use zeroize::Zeroizing;

use crate::collective::codec::{Reader, Writer};
use crate::collective::envelope::Payload;
use crate::collective::epoch::{CollectiveId, EpochKey, EpochWrap};
use crate::collective::identity::{DeviceIdentity, MemberId, MemberIdentity};
use crate::collective::invite::{self, Invitation, InvitationLedger, JoinRequest};
use crate::collective::relay::OfflineMailbox;
use crate::collective::relay_auth::{member_scope, COLLECTIVE_SCOPE};
use crate::collective::replay::{
    self, Decision, InMemoryMembership, Journals, MembershipRecord, MembershipView, RevokedPolicy,
};
use crate::collective::secret_store::UnlockedStore;
use crate::collective::send_gate::{
    authorize_send, preflight, GatePolicy, OutboundPolicy, SendRequest, ShareConsent,
    TableAttestation, TableClass, TablePurpose, Transport,
};
use crate::collective::table_record::{TableRecord, TableRights};
use crate::collective::{random_array, sha256, ID_LEN, KEY_LEN};
use crate::collective_store::{
    check_password, collective_name, epoch_purpose, fingerprint, identities, normalize_member_name,
    orphan_epoch_purposes, CollectiveStore, CollectiveStoreError, CollectiveSummary,
    MAX_COLLECTIVES, ORPHAN_SWEEP_FAILED,
};

const INVITE_PREFIX: &str = "EWINV1.";
const JOIN_PREFIX: &str = "EWJOIN1.";
const KEYS_PREFIX: &str = "EWKEYS1.";
/// Найбільший текст для вставки (пакет ключів з журналом складу).
const MAX_TEXT_BYTES: usize = 256 * 1024;
/// Найбільша операція «Доповісти».
pub const MAX_OPERATION_BYTES: usize = 64 * 1024;
/// Строк конверта в локальній черзі відправки: без строку (лежить до квитанції вузла).
const OUTBOX_EXPIRES_AT: i64 = i64::MAX;
/// Квота локальної черги відправки одного колективу.
const OUTBOX_CAPACITY_BYTES: usize = 16 * 1024 * 1024;
const OUTBOX_FILE_LABEL: &[u8] = b"easywar/collective/v1/outbox-file";
/// Строк дії підготовленої доповіді (SEC-003).
pub const INTENT_TTL_SECONDS: i64 = 60;
/// Скільки підготовлених доповідей одночасно тримає один профіль; старіші витісняються.
const MAX_INTENTS_PER_PROFILE: usize = 8;
const INTENT_ID_LEN: usize = 16;
const INTENT_LABEL: &[u8] = b"easywar/collective/v1/report-intent";
/// Стовпців у таблиці колективу не більше.
pub const MAX_TABLE_COLUMNS: usize = 32;
const MAX_COLUMN_CHARS: usize = 40;
/// Рядків в одній доповіді не більше.
pub const MAX_ROWS_PER_CHANGE: usize = 500;
const MAX_ROW_KEY_CHARS: usize = 64;
const MAX_CELL_CHARS: usize = 1000;

type Result<T> = std::result::Result<T, CollectiveStoreError>;

mod easyfly;
mod lan;
mod relay;
mod share;
pub use easyfly::{
    CellChange, ShareInbox, SharePushResult, ShareSessions, ShareState, ShareUpdate,
};
pub use lan::{LanNode, LanRanges, LanRound, LanSecrets, LanStatus};
pub use relay::{
    RelayAutoOutcome, RelayProbe, RelayStatus, RelaySyncOutcome, BUILTIN_RELAY_FINGERPRINT,
    BUILTIN_RELAY_URL,
};
pub use share::{SyncOutcome, SyncText};

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableSummary {
    pub fingerprint: String,
    pub title: String,
    /// Чинний клас (непідтверджене власником або планове — D).
    pub class: char,
    /// Клас, який вказав власник.
    pub declared_class: char,
    pub purpose: &'static str,
    /// Таблиця цього профілю: лише власник змінює клас і призначення.
    pub mine: bool,
    /// Цей профіль має право запису за журналом складу.
    pub can_write: bool,
    /// Стовпці таблиці (задає власник).
    pub columns: Vec<String>,
    /// Збережені на цьому вузлі пакети змін (конверти доповідей).
    pub changes: usize,
}

/// Зміна рядків таблиці колективу — зміст операції доповіді.
#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct TableChange {
    pub v: u8,
    pub rows: Vec<RowChange>,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct RowChange {
    pub key: String,
    pub kind: RowKind,
    #[serde(default)]
    pub values: std::collections::BTreeMap<String, String>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RowKind {
    Upsert,
    Delete,
}

/// Перевірений пакет змін: хто, коли (за годинником автора) і що змінив.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableChangeEntry {
    pub author: String,
    pub author_name: Option<String>,
    pub mine: bool,
    pub client_time: i64,
    pub rows: Vec<RowChange>,
}

/// «Оновити таблицю»: стовпці й усі перевірені пакети змін у порядку запису.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableData {
    pub fingerprint: String,
    pub title: String,
    pub columns: Vec<String>,
    pub changes: Vec<TableChangeEntry>,
    /// Пакети, які не пройшли перевірку (підпис, права, епоха, формат) і не застосовані.
    pub rejected: usize,
}

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectiveDetail {
    pub fingerprint: String,
    pub name: String,
    pub epoch: u32,
    pub latest_seq: u64,
    pub members: Vec<MemberSummary>,
    pub tables: Vec<TableSummary>,
    /// Конверти в локальній черзі відправки.
    pub outbox: usize,
    /// Чинна політика транспортів: обидва `false`, доки власник не прийме транспорт.
    pub wan_accepted: bool,
    pub base44_accepted: bool,
}

/// Учасник за журналом складу: відбиток, ім'я, яке він вказав сам (якщо вказав), і роль.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberSummary {
    pub fingerprint: String,
    pub name: Option<String>,
    /// Роль у колективі: `leader`, `junior_leader` або `user`.
    pub role: &'static str,
    /// Це ви (профіль цього вузла).
    pub me: bool,
    /// Перший запис `Join` журналу — той, хто створив колектив.
    pub founder: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InvitationText {
    pub text: String,
    pub expires_at: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinRequestText {
    pub text: String,
    pub collective_fingerprint: String,
    /// Відбиток запрошувача: звірте його особисто.
    pub inviter_fingerprint: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdmissionText {
    pub member_fingerprint: String,
    /// Ім'я, яке запрошений вказав сам; звірте його разом із відбитком.
    pub member_name: Option<String>,
    /// Пакет ключів для запрошеного; відкритих ключів у ньому немає.
    pub text: String,
    pub latest_seq: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JoinedCollective {
    pub collective: CollectiveSummary,
    /// Учасники за перевіреним журналом: звірте відбитки із запрошувачем.
    pub members: Vec<MemberSummary>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportOutcome {
    pub allowed: bool,
    pub code: &'static str,
    pub message: &'static str,
    pub outbox: usize,
}

impl ReportOutcome {
    fn denied(code: &'static str, message: &'static str) -> Self {
        Self {
            allowed: false,
            code,
            message,
            outbox: 0,
        }
    }
}

/// Відповідь кроку «Підготувати»: ідентифікатор наміру й підсумок для показу людині.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareOutcome {
    pub allowed: bool,
    pub code: &'static str,
    pub message: &'static str,
    pub intent: Option<String>,
    pub table: String,
    pub class: char,
    pub transport: &'static str,
    pub recipients: &'static str,
    pub bytes: usize,
    pub expires_in: i64,
}

impl PrepareOutcome {
    fn denied(code: &'static str, message: &'static str) -> Self {
        Self {
            allowed: false,
            code,
            message,
            intent: None,
            table: String::new(),
            class: 'D',
            transport: "",
            recipients: "",
            bytes: 0,
            expires_in: 0,
        }
    }
}

/// Намір «Доповісти», який тримає Rust між кроками (SEC-003). У JS не потрапляє нічого,
/// крім ідентифікатора.
pub(crate) struct ReportIntent {
    profile_id: String,
    collective_id: CollectiveId,
    table_id: [u8; ID_LEN],
    transport: Transport,
    explicit_wan: bool,
    operation: Vec<u8>,
    binding: [u8; KEY_LEN],
    expires_at: i64,
    created_at: i64,
}

/// Сховище намірів одного процесу; доступ лише під цим замком.
pub(crate) type IntentStore =
    std::sync::Mutex<std::collections::HashMap<[u8; INTENT_ID_LEN], ReportIntent>>;

struct Me {
    member_id: MemberId,
    device_pub: [u8; KEY_LEN],
}

struct StoredTable {
    title: String,
    columns: Vec<String>,
    changes: usize,
    attestation: TableAttestation,
    /// Підписаний власником запис таблиці (є в чужих таблицях і в своїх після пакета).
    record: Option<Vec<u8>>,
}

impl StoredTable {
    /// Хто може писати за підписаним записом; без запису — усі учасники (рішення власника
    /// 30.10.2026).
    fn writers(&self) -> Vec<MemberId> {
        self.record
            .as_deref()
            .and_then(|bytes| TableRecord::from_bytes(bytes).ok())
            .map(|record| record.writers)
            .unwrap_or_default()
    }

    fn rights(&self) -> [([u8; ID_LEN], MemberId, Vec<MemberId>); 1] {
        [(
            self.attestation.table_id,
            self.attestation.owner,
            self.writers(),
        )]
    }
}

/// Як запечатати операцію: політика відправки, згода й адресати (кожен — окремий конверт).
struct SealPlan {
    pub policy: OutboundPolicy,
    pub consent: ShareConsent,
    pub scopes: Vec<[u8; ID_LEN]>,
    /// Окрема операція для кожного адресата (той самий порядок, що й `scopes`): дані EasyFLY,
    /// запечатані кожному одержувачу. `None` — одна операція всім.
    pub per_scope: Option<Vec<Vec<u8>>>,
}

impl CollectiveStore {
    /// Ідентифікатор учасника цього профілю (для сеансу вступу за кодом).
    pub async fn member_id(&self, profile_id: &str) -> Result<MemberId> {
        Ok(self.me(profile_id).await?.member_id)
    }

    async fn me(&self, profile_id: &str) -> Result<Me> {
        let row = sqlx::query(
            "SELECT member_id, device_pub FROM collective_identities WHERE profile_id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or(CollectiveStoreError::IdentityMissing)?;
        Ok(Me {
            member_id: blob(row.get(0))?,
            device_pub: blob(row.get(1))?,
        })
    }

    /// Колектив за відбитком (як його бачить людина на екрані).
    async fn find_collective(
        &self,
        profile_id: &str,
        wanted: &str,
    ) -> Result<(CollectiveId, String)> {
        let rows = sqlx::query("SELECT collective_id, name FROM collectives WHERE profile_id = ?")
            .bind(profile_id)
            .fetch_all(&self.pool)
            .await?;
        for row in rows {
            let Ok(id) = blob::<ID_LEN>(row.get(0)) else {
                continue;
            };
            if fingerprint(&id) == wanted {
                return Ok((id, row.get(1)));
            }
        }
        Err(CollectiveStoreError::CollectiveNotFound)
    }

    async fn tables(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
    ) -> Result<Vec<StoredTable>> {
        let rows = sqlx::query(
            "SELECT t.table_id, t.title, t.owner, t.class, t.class_confirmed_by, t.purpose,
                    t.purpose_confirmed_by, t.columns, t.record,
                    (SELECT count(*) FROM collective_table_ops o
                     WHERE o.profile_id = t.profile_id AND o.collective_id = t.collective_id
                       AND o.table_id = t.table_id)
             FROM collective_tables t WHERE t.profile_id = ? AND t.collective_id = ?
             ORDER BY t.updated_at, t.table_id",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_all(&self.pool)
        .await?;
        rows.into_iter()
            .map(|row| {
                let class: String = row.get(3);
                let purpose: String = row.get(5);
                let columns: String = row.get(7);
                let changes: i64 = row.get(9);
                Ok(StoredTable {
                    title: row.get(1),
                    columns: serde_json::from_str(&columns)
                        .map_err(|_| CollectiveStoreError::InvalidColumns)?,
                    changes: usize::try_from(changes).unwrap_or(0),
                    record: row.get(8),
                    attestation: TableAttestation {
                        table_id: blob(row.get(0))?,
                        owner: blob(row.get(2))?,
                        class: parse_class(&class)?,
                        class_confirmed_by: optional_blob(row.get(4))?,
                        purpose: parse_purpose(&purpose)?,
                        purpose_confirmed_by: optional_blob(row.get(6))?,
                    },
                })
            })
            .collect()
    }

    /// Секрети учасника під паролем, звірені з відкритими ключами в базі.
    async fn with_secrets<T, F>(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        work: F,
    ) -> Result<T>
    where
        T: Send + 'static,
        F: FnOnce(&mut UnlockedStore, &MemberIdentity, &DeviceIdentity) -> Result<T>
            + Send
            + 'static,
    {
        check_password(&password)?;
        let row = sqlx::query(
            "SELECT sign_pub, exchange_pub, device_pub FROM collective_identities WHERE profile_id = ?",
        )
        .bind(profile_id)
        .fetch_optional(&self.pool)
        .await?
        .ok_or(CollectiveStoreError::IdentityMissing)?;
        let expected: (Vec<u8>, Vec<u8>, Vec<u8>) = (row.get(0), row.get(1), row.get(2));
        let store = self.secret_store(profile_id);
        tokio::task::spawn_blocking(move || {
            let mut unlocked = store.unlock(password.as_bytes())?;
            let (member, device) = identities(&unlocked)?;
            let public = member.public();
            if public.sign.as_slice() != expected.0
                || public.exchange.as_slice() != expected.1
                || device.public().0.as_slice() != expected.2
            {
                return Err(CollectiveStoreError::StoreDamaged);
            }
            work(&mut unlocked, &member, &device)
        })
        .await
        .map_err(|error| CollectiveStoreError::Io(error.to_string()))?
    }

    /// Компенсація після невдалого SQL: прибрати щойно записані секрети. Помилку прибирання
    /// не підміняє первинну помилку; залишок після збою процесу між записом ключів і `commit`
    /// недосяжний (ключі читаються лише для колективів, що є в базі) і перезаписується при
    /// повторній спробі.
    pub(crate) async fn forget_secrets(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        purposes: Vec<String>,
    ) {
        let _ = self
            .with_secrets(profile_id, password, move |unlocked, _, _| {
                unlocked.delete_many(&purposes)?;
                Ok(())
            })
            .await;
    }

    fn outbox_path(&self, profile_id: &str, collective_id: &CollectiveId) -> PathBuf {
        let digest = sha256(&[OUTBOX_FILE_LABEL, profile_id.as_bytes(), collective_id]);
        let name: String = digest[..16].iter().map(|b| format!("{b:02x}")).collect();
        self.secrets_dir
            .with_file_name("collective-outbox")
            .join(format!("{name}.queue"))
    }

    async fn outbox_len(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        now: i64,
    ) -> Result<usize> {
        let path = self.outbox_path(profile_id, collective_id);
        tokio::task::spawn_blocking(move || {
            if !path.exists() {
                return Ok(0);
            }
            let mailbox = OfflineMailbox::open_unbounded(&path, OUTBOX_CAPACITY_BYTES)
                .map_err(|error| CollectiveStoreError::Io(error.to_string()))?;
            mailbox
                .len(now)
                .map_err(|error| CollectiveStoreError::Io(error.to_string()))
        })
        .await
        .map_err(|error| CollectiveStoreError::Io(error.to_string()))?
    }

    /// Склад, таблиці й черга відправки одного колективу.
    pub async fn detail(
        &self,
        profile_id: &str,
        collective_fp: &str,
        now: i64,
    ) -> Result<CollectiveDetail> {
        let (collective_id, name) = self.find_collective(profile_id, collective_fp).await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        let latest = membership.latest_seq();
        let mut members: Vec<MemberSummary> = membership
            .records()
            .iter()
            .filter_map(|record| match record {
                MembershipRecord::Join(binding) => binding.verify(&collective_id).ok(),
                _ => None,
            })
            .filter(|bound| membership.revoked_at(&bound.member_id()).is_none())
            .map(|bound| member_summary(&membership, &bound.member_id(), &me.member_id))
            .collect();
        members.dedup();
        let tables = self
            .tables(profile_id, &collective_id)
            .await?
            .into_iter()
            .map(|table| summary(&table, &me, &membership, latest))
            .collect();
        Ok(CollectiveDetail {
            fingerprint: fingerprint(&collective_id),
            name,
            epoch: membership.current_epoch(),
            latest_seq: latest,
            members,
            tables,
            outbox: self.outbox_len(profile_id, &collective_id, now).await?,
            wan_accepted: GatePolicy::CURRENT.wan_transport_accepted,
            base44_accepted: GatePolicy::CURRENT.base44_accepted,
        })
    }

    /// Нова таблиця колективу (власник — цей профіль, право запису — записом журналу) або
    /// зміна класу, призначення, назви й стовпців своєї таблиці. Клас і призначення
    /// підтверджує той, хто їх ставить, тобто власник. `columns: None` залишає стовпці як є
    /// (у нової таблиці — без стовпців).
    #[allow(clippy::too_many_arguments)]
    pub async fn set_table(
        &self,
        profile_id: &str,
        collective_fp: &str,
        table_fp: Option<&str>,
        title: &str,
        class: &str,
        purpose: &str,
        columns: Option<&[String]>,
        now: &str,
    ) -> Result<TableSummary> {
        let title = collective_name(title).map_err(|_| CollectiveStoreError::InvalidTitle)?;
        let columns = columns.map(table_columns).transpose()?;
        let class = parse_class(class)?;
        let purpose = parse_purpose(purpose)?;
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let me = self.me(profile_id).await?;
        let (mut membership, _) = self.load_journal(profile_id, &collective_id).await?;
        if membership.bound_member(&me.member_id).is_none() {
            return Err(CollectiveStoreError::NotAMember);
        }
        // Пошук своєї таблиці — до транзакції: вона тримає з'єднання.
        let existing = match table_fp {
            None => None,
            Some(wanted) => {
                let table = self
                    .tables(profile_id, &collective_id)
                    .await?
                    .into_iter()
                    .find(|table| fingerprint(&table.attestation.table_id) == wanted)
                    .ok_or(CollectiveStoreError::TableNotFound)?;
                if table.attestation.owner != me.member_id {
                    return Err(CollectiveStoreError::NotTableOwner);
                }
                Some(table)
            }
        };
        let mut tx = self.pool.begin().await?;
        let attestation = match existing {
            None => {
                let table_id: [u8; ID_LEN] = random_array();
                let seq = membership.grant_table(&me.member_id, table_id);
                append_records(
                    &mut tx,
                    profile_id,
                    &collective_id,
                    &membership,
                    seq,
                    seq,
                    now,
                )
                .await?;
                let columns = columns.unwrap_or_default();
                sqlx::query(
                    "INSERT INTO collective_tables (profile_id, collective_id, table_id, title, owner,
                         class, class_confirmed_by, purpose, purpose_confirmed_by, updated_at,
                         columns)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(profile_id)
                .bind(collective_id.as_slice())
                .bind(table_id.as_slice())
                .bind(&title)
                .bind(me.member_id.as_slice())
                .bind(class_text(class))
                .bind(me.member_id.as_slice())
                .bind(purpose_text(purpose))
                .bind(me.member_id.as_slice())
                .bind(now)
                .bind(columns_json(&columns))
                .execute(&mut *tx)
                .await?;
                (
                    columns,
                    0,
                    TableAttestation {
                        table_id,
                        owner: me.member_id,
                        class,
                        class_confirmed_by: Some(me.member_id),
                        purpose,
                        purpose_confirmed_by: Some(me.member_id),
                    },
                )
            }
            Some(table) => {
                let columns = columns.unwrap_or(table.columns);
                sqlx::query(
                    "UPDATE collective_tables SET title = ?, class = ?, class_confirmed_by = ?,
                         purpose = ?, purpose_confirmed_by = ?, updated_at = ?, columns = ?,
                         record = NULL
                     WHERE profile_id = ? AND collective_id = ? AND table_id = ?",
                )
                .bind(&title)
                .bind(class_text(class))
                .bind(me.member_id.as_slice())
                .bind(purpose_text(purpose))
                .bind(me.member_id.as_slice())
                .bind(now)
                .bind(columns_json(&columns))
                .bind(profile_id)
                .bind(collective_id.as_slice())
                .bind(table.attestation.table_id.as_slice())
                .execute(&mut *tx)
                .await?;
                (
                    columns,
                    table.changes,
                    TableAttestation {
                        class,
                        class_confirmed_by: Some(me.member_id),
                        purpose,
                        purpose_confirmed_by: Some(me.member_id),
                        ..table.attestation
                    },
                )
            }
        };
        tx.commit().await?;
        let (columns, changes, attestation) = attestation;
        let table = StoredTable {
            title,
            columns,
            changes,
            attestation,
            record: None,
        };
        Ok(summary(&table, &me, &membership, membership.latest_seq()))
    }

    /// Одноразовий талон запрошення від учасника цього профілю.
    pub async fn create_invitation(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        collective_fp: &str,
        hours: i64,
        now_unix: i64,
    ) -> Result<InvitationText> {
        if !(1..=168).contains(&hours) {
            return Err(CollectiveStoreError::InvalidInvitationHours);
        }
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        self.with_secrets(profile_id, password, move |_, member, _| {
            let invitation =
                Invitation::issue(member, collective_id, now_unix, now_unix + hours * 3600)
                    .map_err(rejected)?;
            invitation.verify(&membership, now_unix).map_err(rejected)?;
            Ok(InvitationText {
                text: encode(INVITE_PREFIX, &invitation.to_bytes()),
                expires_at: invitation.expires_at,
            })
        })
        .await
    }

    /// Запрошений: відповідь на талон (зв'язування ключа обміну й перший пристрій).
    pub async fn join_request(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        invitation_text: &str,
        member_name: &str,
        now_unix: i64,
    ) -> Result<JoinRequestText> {
        let member_name = normalize_member_name(member_name)?;
        let invitation = Invitation::from_bytes(&decode(INVITE_PREFIX, invitation_text)?)
            .map_err(|_| CollectiveStoreError::InvalidText)?;
        if self
            .find_collective(profile_id, &fingerprint(&invitation.collective_id))
            .await
            .is_ok()
        {
            return Err(CollectiveStoreError::AlreadyJoined);
        }
        self.with_secrets(profile_id, password, move |_, member, device| {
            let request = JoinRequest::build_named(
                invitation,
                member,
                &device.public(),
                &member_name,
                now_unix,
            )
            .map_err(|_| CollectiveStoreError::InvalidMemberName)?;
            Ok(JoinRequestText {
                text: encode(JOIN_PREFIX, &request.to_bytes()),
                collective_fingerprint: fingerprint(&invitation.collective_id),
                inviter_fingerprint: fingerprint(&invitation.inviter),
            })
        })
        .await
    }

    /// Вузол із журналом впускає запрошеного й повертає пакет ключів для нього.
    pub async fn admit(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        collective_fp: &str,
        request_text: &str,
        now: &str,
        now_unix: i64,
    ) -> Result<AdmissionText> {
        let request = JoinRequest::from_bytes(&decode(JOIN_PREFIX, request_text)?)
            .map_err(|_| CollectiveStoreError::InvalidText)?;
        let nonce = request.invitation.nonce;
        let (collective_id, name) = self.find_collective(profile_id, collective_fp).await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        if membership.bound_member(&me.member_id).is_none() {
            return Err(CollectiveStoreError::NotAMember);
        }
        let used: Vec<[u8; ID_LEN]> = sqlx::query_scalar::<_, Vec<u8>>(
            "SELECT nonce FROM collective_invitations_used WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_all(&self.pool)
        .await?
        .into_iter()
        .filter_map(|nonce| blob(nonce).ok())
        .collect();
        let (membership, admission) = self
            .with_secrets(profile_id, password, move |unlocked, _, _| {
                let mut membership = membership;
                let keys = epoch_keys(unlocked, &collective_id, membership.current_epoch())?;
                let mut ledger = InvitationLedger::from_used(used);
                let admission =
                    invite::admit(&mut membership, &mut ledger, &keys, &request, now_unix)
                        .map_err(rejected)?;
                Ok((membership, admission))
            })
            .await?;
        let mut tx = self.pool.begin().await?;
        append_records(
            &mut tx,
            profile_id,
            &collective_id,
            &membership,
            admission.join_seq,
            admission.last_seq(),
            now,
        )
        .await?;
        sqlx::query(
            "INSERT INTO collective_invitations_used (profile_id, collective_id, nonce, used_at)
             VALUES (?, ?, ?, ?)",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(nonce.as_slice())
        .bind(now)
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        Ok(AdmissionText {
            member_fingerprint: fingerprint(&admission.member),
            member_name: membership.member_name(&admission.member).map(str::to_owned),
            text: encode(
                KEYS_PREFIX,
                &bundle(&collective_id, &name, &membership, &admission.wraps),
            ),
            latest_seq: membership.latest_seq(),
        })
    }

    /// Запрошений приймає пакет ключів: журнал складу перевіряється повністю, профіль має бути
    /// в ньому з цим пристроєм, ключі всіх епох мають розгорнутися його ключем обміну.
    pub async fn join_accept(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        keys_text: &str,
        now: &str,
    ) -> Result<JoinedCollective> {
        let (collective_id, name, records, wraps) = unbundle(&decode(KEYS_PREFIX, keys_text)?)?;
        let name = collective_name(&name).map_err(|_| CollectiveStoreError::InvalidText)?;
        if self
            .find_collective(profile_id, &fingerprint(&collective_id))
            .await
            .is_ok()
        {
            return Err(CollectiveStoreError::AlreadyJoined);
        }
        let count: i64 =
            sqlx::query_scalar("SELECT count(*) FROM collectives WHERE profile_id = ?")
                .bind(profile_id)
                .fetch_one(&self.pool)
                .await?;
        if count >= MAX_COLLECTIVES {
            return Err(CollectiveStoreError::TooManyCollectives);
        }
        let mut membership = InMemoryMembership::new(collective_id);
        for (index, record) in records.iter().enumerate() {
            let seq = index as u64 + 1;
            if membership.apply(seq, record.clone()) != Ok(seq) {
                return Err(CollectiveStoreError::Rejected(
                    "журнал складу не пройшов перевірку",
                ));
            }
        }
        let me = self.me(profile_id).await?;
        let latest = membership.latest_seq();
        if membership.bound_member(&me.member_id).is_none()
            || !membership.device_valid_at(latest, &me.member_id, &me.device_pub)
        {
            return Err(CollectiveStoreError::NotAMember);
        }
        if wraps.len() != membership.current_epoch() as usize + 1
            || wraps.iter().any(|wrap| wrap.collective_id != collective_id)
        {
            return Err(CollectiveStoreError::Rejected(
                "ключі епох не відповідають журналу",
            ));
        }
        let members: Vec<MemberSummary> = membership
            .records()
            .iter()
            .filter_map(|record| match record {
                MembershipRecord::Join(binding) => binding
                    .verify(&collective_id)
                    .ok()
                    .map(|bound| member_summary(&membership, &bound.member_id(), &me.member_id)),
                _ => None,
            })
            .collect();
        // Ключі — до SQL: запис колективу в базі завжди означає, що його ключі вже в сховищі
        // секретів. Якщо SQL не вдався, записані ключі прибираються (E8-SEC-001).
        let purposes: Vec<String> = (0..wraps.len())
            .map(|epoch| epoch_purpose(&collective_id, epoch as u32))
            .collect();
        let retry = password.clone();
        let to_write = purposes.clone();
        let known = self
            .known_collective_ids(profile_id)
            .await
            .map(|mut known| {
                known.insert(collective_id);
                known
            });
        self.with_secrets(profile_id, password, move |unlocked, member, _| {
            let keys = invite::accept(member, &wraps).map_err(rejected)?;
            // Після автентифікації прибрати осиротілі ключі цього профілю (SEC-004). Невдале
            // прибирання зупиняє вступ до запису ключів і рядків бази.
            let orphans = orphan_epoch_purposes(unlocked.purposes(), known.as_ref());
            unlocked
                .delete_many(&orphans)
                .map_err(|_| CollectiveStoreError::Rejected(ORPHAN_SWEEP_FAILED))?;
            let entries: Vec<(String, &[u8])> = to_write
                .into_iter()
                .zip(keys.iter().map(|key| key.as_bytes().as_slice()))
                .collect();
            unlocked.write_many(&entries)?;
            Ok(())
        })
        .await?;
        let stored = async {
            let mut tx = self.pool.begin().await?;
            sqlx::query(
                "INSERT INTO collectives (profile_id, collective_id, name, created_at) VALUES (?, ?, ?, ?)",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(&name)
            .bind(now)
            .execute(&mut *tx)
            .await?;
            append_records(
                &mut tx,
                profile_id,
                &collective_id,
                &membership,
                1,
                latest,
                now,
            )
            .await?;
            tx.commit().await?;
            Ok::<_, CollectiveStoreError>(())
        }
        .await;
        if let Err(error) = stored {
            self.forget_secrets(profile_id, retry, purposes).await;
            return Err(error);
        }
        Ok(JoinedCollective {
            collective: CollectiveSummary {
                fingerprint: fingerprint(&collective_id),
                name,
                created_at: now.to_owned(),
                members: membership.active_members(),
                latest_seq: latest,
                rejected_records: 0,
            },
            members,
        })
    }

    /// Крок «Підготувати» (SEC-003, варіант А): Rust перевіряє маршрут і права на поточному
    /// журналі й запам'ятовує намір — операцію, таблицю, маршрут, адресатів і прив'язку до
    /// поточного стану — у своїй пам'яті. JS отримує лише ідентифікатор наміру й підсумок
    /// для показу. Пароль тут не потрібен: нічого не підписується й не запечатується.
    #[allow(clippy::too_many_arguments)]
    pub async fn report_prepare(
        &self,
        profile_id: &str,
        collective_fp: &str,
        table_fp: &str,
        transport: &str,
        explicit_wan: bool,
        operation: &str,
        now_unix: i64,
    ) -> Result<PrepareOutcome> {
        if operation.is_empty() || operation.len() > MAX_OPERATION_BYTES {
            return Err(CollectiveStoreError::OperationSize);
        }
        let transport = parse_transport(transport)?;
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let explicit_wan = self
            .explicit_choice(profile_id, &collective_id, transport, explicit_wan)
            .await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        let table = self
            .tables(profile_id, &collective_id)
            .await?
            .into_iter()
            .find(|table| fingerprint(&table.attestation.table_id) == table_fp)
            .ok_or(CollectiveStoreError::TableNotFound)?;
        parse_change(operation.as_bytes(), &table.columns)?;
        if let Err(denied) = preflight(
            &GatePolicy::CURRENT,
            &TableRights {
                membership: &membership,
                tables: &table.rights(),
            },
            &collective_id,
            &table.attestation,
            transport,
            OutboundPolicy::ReviewEachReport,
            ShareConsent::None,
            explicit_wan,
            &me.member_id,
            &me.device_pub,
        ) {
            return Ok(PrepareOutcome::denied(denied.code(), denied.message()));
        }
        let operation = operation.as_bytes().to_vec();
        let binding = report_binding(
            profile_id,
            &collective_id,
            &me,
            &membership,
            &table,
            transport,
            explicit_wan,
            &operation,
        );
        let intent_id: [u8; INTENT_ID_LEN] = random_array();
        let bytes = operation.len();
        let recipients = if report_scope(&collective_id, &me.member_id, &table) == COLLECTIVE_SCOPE
        {
            "усі учасники колективу"
        } else {
            "власник таблиці"
        };
        let intent = ReportIntent {
            profile_id: profile_id.to_owned(),
            collective_id,
            table_id: table.attestation.table_id,
            transport,
            explicit_wan,
            operation,
            binding,
            expires_at: now_unix.saturating_add(INTENT_TTL_SECONDS),
            created_at: now_unix,
        };
        {
            let mut intents = self.intents.lock().map_err(|_| poisoned())?;
            intents.retain(|_, held| held.expires_at > now_unix);
            let mut mine: Vec<([u8; INTENT_ID_LEN], i64)> = intents
                .iter()
                .filter(|(_, held)| held.profile_id == profile_id)
                .map(|(id, held)| (*id, held.created_at))
                .collect();
            mine.sort_by_key(|(_, created)| *created);
            while mine.len() >= MAX_INTENTS_PER_PROFILE {
                let (oldest, _) = mine.remove(0);
                intents.remove(&oldest);
            }
            intents.insert(intent_id, intent);
        }
        Ok(PrepareOutcome {
            allowed: true,
            code: "prepared",
            message: "Перевірте підсумок і підтвердьте паролем протягом 60 секунд",
            intent: Some(hex(&intent_id)),
            table: table.title,
            class: table.attestation.effective_class().code() as char,
            transport: transport_text(transport),
            recipients,
            bytes,
            expires_in: INTENT_TTL_SECONDS,
        })
    }

    /// Крок «Доповісти» (SEC-003): намір забирається зі сховища під замком одразу, тож його
    /// можна використати лише раз, навіть за паралельних викликів. Операція, таблиця, маршрут
    /// і адресати беруться з наміру, а не з JS. Стан перечитується з бази; якщо прив'язка
    /// змінилася (таблиця, клас, призначення, журнал складу, права, пристрій, епоха, профіль) —
    /// відмова. Підтвердження `reviewed` ставить Rust, а не викликач. Це прив'язка
    /// підтвердження до операції, а не доказ фізичного натискання людиною.
    pub async fn report_confirm(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        intent_text: &str,
        now_unix: i64,
    ) -> Result<ReportOutcome> {
        let intent_id = parse_intent(intent_text)?;
        let intent = {
            let mut intents = self.intents.lock().map_err(|_| poisoned())?;
            match intents.get(&intent_id) {
                Some(held) if held.profile_id == profile_id => intents.remove(&intent_id),
                _ => None,
            }
        };
        let Some(intent) = intent else {
            return Ok(ReportOutcome::denied(
                "intent-unknown",
                "Підготовленої доповіді немає або її вже використано: підготуйте знову",
            ));
        };
        if now_unix >= intent.expires_at {
            return Ok(ReportOutcome::denied(
                "intent-expired",
                "Минуло 60 секунд після підготовки: підготуйте доповідь знову",
            ));
        }
        let stale = || {
            ReportOutcome::denied(
                "intent-stale",
                "Таблиця, склад або права змінилися після підготовки: підготуйте знову",
            )
        };
        let Ok((collective_id, _)) = self
            .find_collective(profile_id, &fingerprint(&intent.collective_id))
            .await
        else {
            return Ok(stale());
        };
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        let Some(table) = self
            .tables(profile_id, &collective_id)
            .await?
            .into_iter()
            .find(|table| table.attestation.table_id == intent.table_id)
        else {
            return Ok(stale());
        };
        // Для Relay явний вибір — запис ретранслятора в базі зараз, а не на кроці підготовки:
        // вимкнений між кроками ретранслятор робить намір застарілим.
        let explicit_wan = self
            .explicit_choice(
                profile_id,
                &collective_id,
                intent.transport,
                intent.explicit_wan,
            )
            .await?;
        let binding = report_binding(
            profile_id,
            &collective_id,
            &me,
            &membership,
            &table,
            intent.transport,
            explicit_wan,
            &intent.operation,
        );
        if binding != intent.binding {
            return Ok(stale());
        }
        self.seal_and_queue(
            profile_id,
            password,
            collective_id,
            membership,
            table,
            intent.transport,
            explicit_wan,
            intent.operation,
            now_unix,
        )
        .await
    }

    /// Явний вибір маршруту. Для Relay — лише запис ретранслятора колективу в базі (адресу й
    /// ключ вузла задав користувач); прапорець від JS для Relay не враховується.
    async fn explicit_choice(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        transport: Transport,
        from_js: bool,
    ) -> Result<bool> {
        if transport == Transport::Relay {
            return Ok(self.load_relay(profile_id, collective_id).await?.is_some());
        }
        Ok(from_js)
    }

    /// Підпис, авторитетний допуск, локальна історія таблиці й черга відправки для «Доповісти».
    /// Викликається лише з [`Self::report_confirm`], тому `reviewed_by_human` тут виставляє Rust.
    #[allow(clippy::too_many_arguments)]
    async fn seal_and_queue(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        collective_id: CollectiveId,
        membership: InMemoryMembership,
        table: StoredTable,
        transport: Transport,
        explicit_wan: bool,
        operation: Vec<u8>,
        now_unix: i64,
    ) -> Result<ReportOutcome> {
        let me = self.me(profile_id).await?;
        let plan = SealPlan {
            policy: OutboundPolicy::ReviewEachReport,
            consent: ShareConsent::None,
            scopes: vec![report_scope(&collective_id, &me.member_id, &table)],
            per_scope: None,
        };
        self.seal_and_queue_to(
            profile_id,
            password,
            collective_id,
            membership,
            table,
            transport,
            explicit_wan,
            operation,
            now_unix,
            plan,
        )
        .await
    }

    /// Один підпис операції, авторитетний допуск і запечатування для кожного адресата з
    /// `plan.scopes`, локальна історія таблиці (перший конверт) і черга відправки (усі).
    /// Запечатаний конверт спершу записується в `collective_table_ops` (з нього «Оновити
    /// таблицю» відновлює дані на цьому вузлі), потім кладеться в чергу відправки. Політику
    /// й згоду задає лише Rust: «Доповісти» (людина переглянула) або автоматична відправка
    /// EasyFLY зі згодою, прочитаною з бази.
    #[allow(clippy::too_many_arguments)]
    async fn seal_and_queue_to(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        collective_id: CollectiveId,
        membership: InMemoryMembership,
        table: StoredTable,
        transport: Transport,
        explicit_wan: bool,
        operation: Vec<u8>,
        now_unix: i64,
        plan: SealPlan,
    ) -> Result<ReportOutcome> {
        if plan.scopes.is_empty() {
            return Err(CollectiveStoreError::Rejected("немає адресатів"));
        }
        if plan
            .per_scope
            .as_ref()
            .is_some_and(|ops| ops.len() != plan.scopes.len())
        {
            return Err(CollectiveStoreError::Rejected(
                "операцій не стільки, скільки адресатів",
            ));
        }
        let me = self.me(profile_id).await?;
        let author = me.member_id;
        let table_id = table.attestation.table_id;
        let sealed = self
            .with_secrets(profile_id, password, move |unlocked, _, device| {
                if device.public().0 != me.device_pub {
                    return Err(CollectiveStoreError::StoreDamaged);
                }
                let epoch = membership.current_epoch();
                let key = epoch_keys(unlocked, &collective_id, epoch)?
                    .pop()
                    .ok_or(CollectiveStoreError::EpochKeyMissing)?;
                let sign = |op: Vec<u8>| {
                    Payload {
                        op,
                        author_member_id: author,
                        device_pub: device.public().0,
                        client_time: now_unix,
                        class: table.attestation.effective_class().code(),
                        table_id: table.attestation.table_id,
                        op_id: random_array(),
                        membership_seq: membership.latest_seq(),
                        expiry: None,
                    }
                    .sign(device)
                };
                let shared = plan.per_scope.is_none().then(|| sign(operation));
                let mut envelopes = Vec::with_capacity(plan.scopes.len());
                for (index, scope) in plan.scopes.iter().enumerate() {
                    let own;
                    let signed = match (&shared, &plan.per_scope) {
                        (Some(signed), _) => signed,
                        (None, Some(ops)) => {
                            own = sign(ops[index].clone());
                            &own
                        }
                        (None, None) => unreachable!("одна операція або по одній на адресата"),
                    };
                    let request = SendRequest {
                        table: &table.attestation,
                        transport,
                        outbound_policy: plan.policy,
                        reviewed_by_human: plan.policy == OutboundPolicy::ReviewEachReport,
                        explicit_user_choice: explicit_wan,
                        signed,
                        recipient_scope: *scope,
                        share_consent: plan.consent,
                        now: now_unix,
                    };
                    let mut permit = match authorize_send(
                        &GatePolicy::CURRENT,
                        &TableRights {
                            membership: &membership,
                            tables: &table.rights(),
                        },
                        &collective_id,
                        &key,
                        &request,
                    ) {
                        Ok(permit) => permit,
                        Err(denied) => {
                            return Ok(Err(ReportOutcome::denied(denied.code(), denied.message())))
                        }
                    };
                    let envelope_id = *permit.envelope_id();
                    let bytes = permit
                        .take(now_unix)
                        .ok_or(CollectiveStoreError::Rejected("допуск прострочено"))?;
                    envelopes.push((envelope_id, bytes));
                }
                Ok(Ok(envelopes))
            })
            .await?;
        let envelopes = match sealed {
            Ok(sealed) => sealed,
            Err(denied) => return Ok(denied),
        };
        // Локальна історія: кожна копія для свого адресата (спільна операція — читання бачить її
        // раз; окремі записи EasyFLY для кожного одержувача `read_table` зводить в один). Так «Пакет оновлення» несе кожному одержувачу саме його конверт: чужі копії
        // таблиці EasyFLY одержувач не зберігає (`accept_envelopes`).
        for (envelope_id, bytes) in &envelopes {
            sqlx::query(
                "INSERT INTO collective_table_ops
                     (profile_id, collective_id, table_id, envelope_id, envelope, recorded_at)
                 VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(table_id.as_slice())
            .bind(envelope_id.as_slice())
            .bind(bytes.as_slice())
            .bind(unix_text(now_unix))
            .execute(&self.pool)
            .await?;
        }
        let outbox = self.outbox_path(profile_id, &collective_id);
        tokio::task::spawn_blocking(move || {
            if let Some(dir) = outbox.parent() {
                std::fs::create_dir_all(dir)
                    .map_err(|error| CollectiveStoreError::Io(error.to_string()))?;
            }
            let io = |error: crate::collective::relay::MailboxError| {
                CollectiveStoreError::Io(error.to_string())
            };
            let mut mailbox =
                OfflineMailbox::open_unbounded(&outbox, OUTBOX_CAPACITY_BYTES).map_err(io)?;
            for (_, bytes) in &envelopes {
                mailbox.put(bytes, OUTBOX_EXPIRES_AT, now_unix).map_err(io)?;
            }
            Ok(ReportOutcome {
                allowed: true,
                code: "queued",
                message: if transport == Transport::Relay {
                    "Зміни збережено в таблиці колективу й покладено в чергу; ретранслятор передасть їх під час синхронізації"
                } else {
                    "Зміни збережено в таблиці колективу й покладено в локальну чергу відправки"
                },
                outbox: mailbox.len(now_unix).map_err(io)?,
            })
        })
        .await
        .map_err(|error| CollectiveStoreError::Io(error.to_string()))?
    }

    /// «Оновити таблицю»: стовпці й пакети змін, збережені на цьому вузлі. Кожен конверт
    /// відкривається ключем своєї епохи й проходить ті самі перевірки, що й вхідний пакет
    /// (`replay::receive`: підпис пристрою, пристрій і право запису на `membership_seq`,
    /// володіння епохою, відкликання, повтори). Що не пройшло — не застосовується й лише
    /// рахується в `rejected`.
    pub async fn read_table(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        collective_fp: &str,
        table_fp: &str,
    ) -> Result<TableData> {
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        if membership.bound_member(&me.member_id).is_none() {
            return Err(CollectiveStoreError::NotAMember);
        }
        let table = self
            .tables(profile_id, &collective_id)
            .await?
            .into_iter()
            .find(|table| fingerprint(&table.attestation.table_id) == table_fp)
            .ok_or(CollectiveStoreError::TableNotFound)?;
        let table_id = table.attestation.table_id;
        let envelopes: Vec<Vec<u8>> = sqlx::query_scalar(
            "SELECT envelope FROM collective_table_ops
             WHERE profile_id = ? AND collective_id = ? AND table_id = ?
             ORDER BY recorded_at, rowid",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(table_id.as_slice())
        .fetch_all(&self.pool)
        .await?;
        let columns = table.columns.clone();
        let rights = table.rights();
        let my_id = me.member_id;
        let sealed_rows =
            table_id == crate::collective::send_gate::easyfly_updates_table_id(&collective_id);
        let (changes, rejected) = self
            .with_secrets(profile_id, password, move |unlocked, member, _| {
                let keys = epoch_keys(unlocked, &collective_id, membership.current_epoch())?;
                let mut journals = Journals::new();
                let mut changes = Vec::new();
                let mut rejected = 0usize;
                for bytes in &envelopes {
                    let decision = replay::receive(
                        &mut journals,
                        &TableRights {
                            membership: &membership,
                            tables: &rights,
                        },
                        RevokedPolicy::Reject,
                        |epoch| {
                            keys.get(epoch as usize)
                                .map(|key| EpochKey::from_bytes(*key.as_bytes()))
                        },
                        bytes,
                    );
                    let signed = match decision {
                        Decision::Apply(signed) => signed,
                        Decision::SkipDuplicateEnvelope | Decision::Idempotent => continue,
                        _ => {
                            rejected += 1;
                            continue;
                        }
                    };
                    let payload = signed.payload;
                    let Ok(change) = parse_change(&payload.op, &columns) else {
                        rejected += 1;
                        continue;
                    };
                    if payload.table_id != table_id {
                        rejected += 1;
                        continue;
                    }
                    let author = payload.author_member_id;
                    let rows = if sealed_rows {
                        // Дані EasyFLY: лише значення, запечатані мені (одержувачу чи автору).
                        let rows = easyfly::open_rows(&collective_id, member, change.rows);
                        if rows.is_empty() {
                            continue;
                        }
                        rows
                    } else {
                        change.rows
                    };
                    changes.push(TableChangeEntry {
                        author: fingerprint(&author),
                        author_name: membership.member_name(&author).map(str::to_owned),
                        mine: author == my_id,
                        client_time: payload.client_time,
                        rows,
                    });
                }
                // Порядок — за часом автора (потім автор і порядок запису): той самий на всіх
                // вузлах, хоч би в якому порядку пакети дійшли.
                changes.sort_by(|a, b| (a.client_time, &a.author).cmp(&(b.client_time, &b.author)));
                if sealed_rows {
                    // Автор EasyFLY підписує окремий запис для кожного одержувача; у своїй історії
                    // він бачить ту саму зміну по разу, а не стільки, скільки одержувачів.
                    let mut seen = std::collections::HashSet::new();
                    changes.retain(|entry| {
                        seen.insert((
                            entry.author.clone(),
                            entry.client_time,
                            serde_json::to_string(&entry.rows).unwrap_or_default(),
                        ))
                    });
                }
                Ok((changes, rejected))
            })
            .await?;
        Ok(TableData {
            fingerprint: fingerprint(&table_id),
            title: table.title,
            columns: table.columns,
            changes,
            rejected,
        })
    }
}

/// Стовпці таблиці: обрізані пробіли, 0..=32 різні назви по 1..=40 символів без керівних
/// знаків.
fn table_columns(columns: &[String]) -> Result<Vec<String>> {
    if columns.len() > MAX_TABLE_COLUMNS {
        return Err(CollectiveStoreError::InvalidColumns);
    }
    let mut out: Vec<String> = Vec::with_capacity(columns.len());
    for column in columns {
        let column = column.trim();
        let chars = column.chars().count();
        if chars == 0
            || chars > MAX_COLUMN_CHARS
            || column.chars().any(char::is_control)
            || out.iter().any(|known| known == column)
        {
            return Err(CollectiveStoreError::InvalidColumns);
        }
        out.push(column.to_owned());
    }
    Ok(out)
}

fn columns_json(columns: &[String]) -> String {
    serde_json::to_string(columns).unwrap_or_else(|_| "[]".to_owned())
}

/// Зміст доповіді: `{"v":1,"rows":[{"key":…,"kind":"upsert"|"delete","values":{…}}]}`.
/// Значення — лише в наявних стовпцях; ключі рядків у пакеті не повторюються.
fn parse_change(bytes: &[u8], columns: &[String]) -> Result<TableChange> {
    let invalid = || CollectiveStoreError::InvalidTableChange;
    let change: TableChange = serde_json::from_slice(bytes).map_err(|_| invalid())?;
    if change.v != 1 || change.rows.is_empty() || change.rows.len() > MAX_ROWS_PER_CHANGE {
        return Err(invalid());
    }
    let mut keys = std::collections::HashSet::new();
    for row in &change.rows {
        let chars = row.key.chars().count();
        if chars == 0
            || chars > MAX_ROW_KEY_CHARS
            || row.key.chars().any(char::is_control)
            || !keys.insert(row.key.as_str())
        {
            return Err(invalid());
        }
        match row.kind {
            RowKind::Delete if !row.values.is_empty() => return Err(invalid()),
            RowKind::Delete => {}
            RowKind::Upsert => {
                for (column, value) in &row.values {
                    if !columns.iter().any(|known| known == column)
                        || value.chars().count() > MAX_CELL_CHARS
                        || value
                            .chars()
                            .any(|c| c.is_control() && c != '\n' && c != '\t')
                    {
                        return Err(invalid());
                    }
                }
            }
        }
    }
    Ok(change)
}

/// Хто запрошує (з тексту запрошення `EWINV1`) — для сеансу вступу за кодом.
pub fn invitation_inviter(invitation_text: &str) -> Result<MemberId> {
    Invitation::from_bytes(&decode(INVITE_PREFIX, invitation_text)?)
        .map(|invitation| invitation.inviter)
        .map_err(|_| CollectiveStoreError::InvalidText)
}

/// Сторони заявки на вступ `EWJOIN1` для запрошувача, що вирішує, чи впускати.
#[derive(Clone, Debug)]
pub struct JoinParties {
    pub inviter: MemberId,
    pub guest: MemberId,
    /// Відбиток нового учасника.
    pub fingerprint: String,
    /// Ім'я, яке новий учасник вказав сам (лише підказка; підпис перевіряє `admit`).
    pub name: Option<String>,
}

/// Розібрати заявку на вступ: хто запрошує, хто вступає, як він назвався.
pub fn join_request_parties(request_text: &str) -> Result<JoinParties> {
    let request = JoinRequest::from_bytes(&decode(JOIN_PREFIX, request_text)?)
        .map_err(|_| CollectiveStoreError::InvalidText)?;
    let guest = request
        .binding
        .verify(&request.invitation.collective_id)
        .map_err(|_| CollectiveStoreError::InvalidText)?
        .member_id();
    let name = request
        .name
        .as_ref()
        .filter(|record| record.member_id == guest)
        .map(|record| record.name.clone());
    Ok(JoinParties {
        inviter: request.invitation.inviter,
        guest,
        fingerprint: fingerprint(&guest),
        name,
    })
}

fn unix_text(unix: i64) -> String {
    chrono::DateTime::from_timestamp(unix, 0)
        .map(|time| time.to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
        .unwrap_or_default()
}

/// Прив'язка наміру до стану (SEC-003, уточнення J5 00:09Z): не лише номер останнього запису
/// журналу, а й фактичний зміст дозволів автора на цьому записі та повна атестація таблиці.
#[allow(clippy::too_many_arguments)]
fn report_binding(
    profile_id: &str,
    collective_id: &CollectiveId,
    me: &Me,
    membership: &InMemoryMembership,
    table: &StoredTable,
    transport: Transport,
    explicit_wan: bool,
    operation: &[u8],
) -> [u8; KEY_LEN] {
    let latest = membership.latest_seq();
    let recipient = report_scope(collective_id, &me.member_id, table);
    let a = &table.attestation;
    let confirmed = |who: &Option<MemberId>| -> Vec<u8> {
        match who {
            Some(id) => [&[1u8][..], id.as_slice()].concat(),
            None => vec![0],
        }
    };
    let bound = membership.bound_member(&me.member_id);
    let exchange = bound
        .map(|b| [b.public().exchange.as_slice(), &b.issued_at().to_be_bytes()].concat())
        .unwrap_or_default();
    let facts = [
        u8::from(membership.revoked_at(&me.member_id).is_some()),
        u8::from(membership.device_valid_at(latest, &me.member_id, &me.device_pub)),
        u8::from(
            TableRights {
                membership,
                tables: &table.rights(),
            }
            .can_write_at(latest, &me.member_id, &a.table_id),
        ),
        u8::from(explicit_wan),
        a.class.code(),
        a.effective_class().code(),
    ];
    sha256(&[
        INTENT_LABEL,
        profile_id.as_bytes(),
        collective_id,
        &me.member_id,
        &me.device_pub,
        &a.table_id,
        &a.owner,
        &confirmed(&a.class_confirmed_by),
        purpose_text(a.purpose).as_bytes(),
        &confirmed(&a.purpose_confirmed_by),
        table.title.as_bytes(),
        columns_json(&table.columns).as_bytes(),
        transport_text(transport).as_bytes(),
        &recipient,
        &latest.to_be_bytes(),
        &membership.current_epoch().to_be_bytes(),
        &exchange,
        &facts,
        &sha256(&[operation]),
    ])
}

fn poisoned() -> CollectiveStoreError {
    CollectiveStoreError::Io("сховище намірів пошкоджене".into())
}

/// Засновник колективу: автор першого запису вступу в журналі складу.
pub(crate) fn founder_of(membership: &InMemoryMembership) -> Option<MemberId> {
    membership.records().iter().find_map(|record| match record {
        MembershipRecord::Join(binding) => binding
            .verify(membership.collective_id())
            .ok()
            .map(|bound| bound.member_id()),
        _ => None,
    })
}

fn member_summary(
    membership: &InMemoryMembership,
    member: &MemberId,
    me: &MemberId,
) -> MemberSummary {
    let is_founder = founder_of(membership).as_ref() == Some(member);
    let role = membership
        .member_role(member)
        .map(|r| r.as_str())
        .unwrap_or(if is_founder { "leader" } else { "user" });
    MemberSummary {
        fingerprint: fingerprint(member),
        name: membership.member_name(member).map(str::to_owned),
        role,
        me: member == me,
        founder: is_founder,
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn parse_intent(text: &str) -> Result<[u8; INTENT_ID_LEN]> {
    let text = text.trim();
    if text.len() != INTENT_ID_LEN * 2 || !text.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(CollectiveStoreError::InvalidText);
    }
    let mut out = [0u8; INTENT_ID_LEN];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[i * 2..i * 2 + 2], 16)
            .map_err(|_| CollectiveStoreError::InvalidText)?;
    }
    Ok(out)
}

fn transport_text(transport: Transport) -> &'static str {
    match transport {
        Transport::Lan => "lan",
        Transport::PeerWan => "peer_wan",
        Transport::Base44 => "base44",
        Transport::Relay => "relay",
    }
}

fn summary(
    table: &StoredTable,
    me: &Me,
    membership: &InMemoryMembership,
    latest: u64,
) -> TableSummary {
    let a = &table.attestation;
    TableSummary {
        fingerprint: fingerprint(&a.table_id),
        title: table.title.clone(),
        class: a.effective_class().code() as char,
        declared_class: a.class.code() as char,
        purpose: purpose_text(a.purpose),
        mine: a.owner == me.member_id,
        can_write: TableRights {
            membership,
            tables: &table.rights(),
        }
        .can_write_at(latest, &me.member_id, &a.table_id),
        columns: table.columns.clone(),
        changes: table.changes,
    }
}

/// Адресат доповіді: власник таблиці, якщо доповідає інший учасник; зміни самого власника —
/// усім учасникам.
fn report_scope(
    collective_id: &CollectiveId,
    author: &MemberId,
    table: &StoredTable,
) -> [u8; ID_LEN] {
    if *author == table.attestation.owner {
        COLLECTIVE_SCOPE
    } else {
        member_scope(collective_id, &table.attestation.owner)
    }
}

/// Записи журналу `first..=last` (з уже застосованого префікса) — у базу.
async fn append_records(
    tx: &mut Transaction<'_, Sqlite>,
    profile_id: &str,
    collective_id: &CollectiveId,
    membership: &InMemoryMembership,
    first: u64,
    last: u64,
    now: &str,
) -> Result<()> {
    for seq in first..=last {
        let record = &membership.records()[(seq - 1) as usize];
        sqlx::query(
            "INSERT INTO collective_membership_log (profile_id, collective_id, seq, record, recorded_at)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(seq as i64)
        .bind(record.to_bytes())
        .bind(now)
        .execute(&mut **tx)
        .await?;
    }
    Ok(())
}

fn epoch_keys(
    unlocked: &UnlockedStore,
    collective_id: &CollectiveId,
    current: u32,
) -> Result<Vec<EpochKey>> {
    (0..=current)
        .map(|epoch| {
            let bytes = unlocked
                .read(&epoch_purpose(collective_id, epoch))?
                .ok_or(CollectiveStoreError::EpochKeyMissing)?;
            let key: [u8; KEY_LEN] = bytes
                .as_slice()
                .try_into()
                .map_err(|_| CollectiveStoreError::StoreDamaged)?;
            Ok(EpochKey::from_bytes(key))
        })
        .collect()
}

/// Пакет ключів: `collective_id ‖ var(назва) ‖ u32 n ‖ n×var(запис журналу) ‖ u32 m ‖ m×var(обгортка)`.
fn bundle(
    collective_id: &CollectiveId,
    name: &str,
    membership: &InMemoryMembership,
    wraps: &[EpochWrap],
) -> Vec<u8> {
    let mut w = Writer::with_capacity(4096);
    w.fixed(collective_id).var(name.as_bytes());
    w.u32(membership.records().len() as u32);
    for record in membership.records() {
        w.var(&record.to_bytes());
    }
    w.u32(wraps.len() as u32);
    for wrap in wraps {
        w.var(&wrap.to_bytes());
    }
    w.finish()
}

type Bundle = (CollectiveId, String, Vec<MembershipRecord>, Vec<EpochWrap>);

fn unbundle(bytes: &[u8]) -> Result<Bundle> {
    let invalid = |_| CollectiveStoreError::InvalidText;
    let mut r = Reader::new(bytes);
    let collective_id: CollectiveId = r.fixed().map_err(invalid)?;
    let name = String::from_utf8(r.var().map_err(invalid)?.to_vec())
        .map_err(|_| CollectiveStoreError::InvalidText)?;
    let count = r.u32().map_err(invalid)? as usize;
    if count == 0 || count > 10_000 {
        return Err(CollectiveStoreError::InvalidText);
    }
    let records = (0..count)
        .map(|_| MembershipRecord::from_bytes(r.var().map_err(invalid)?).map_err(invalid))
        .collect::<Result<Vec<_>>>()?;
    let wraps_count = r.u32().map_err(invalid)? as usize;
    if wraps_count == 0 || wraps_count > 10_000 {
        return Err(CollectiveStoreError::InvalidText);
    }
    let wraps = (0..wraps_count)
        .map(|_| EpochWrap::from_bytes(r.var().map_err(invalid)?).map_err(invalid))
        .collect::<Result<Vec<_>>>()?;
    r.finish().map_err(invalid)?;
    Ok((collective_id, name, records, wraps))
}

fn encode(prefix: &str, bytes: &[u8]) -> String {
    format!("{prefix}{}", URL_SAFE_NO_PAD.encode(bytes))
}

/// Текст для вставки: пробіли й переноси ігноруються; інший префікс — відмова.
fn decode(prefix: &str, text: &str) -> Result<Vec<u8>> {
    if text.len() > MAX_TEXT_BYTES {
        return Err(CollectiveStoreError::InvalidText);
    }
    let compact: String = text.split_whitespace().collect();
    let body = compact
        .strip_prefix(prefix)
        .ok_or(CollectiveStoreError::InvalidText)?;
    URL_SAFE_NO_PAD
        .decode(body)
        .map_err(|_| CollectiveStoreError::InvalidText)
}

fn rejected(reason: crate::collective::Reason) -> CollectiveStoreError {
    CollectiveStoreError::Rejected(reason.message())
}

fn blob<const N: usize>(bytes: Vec<u8>) -> Result<[u8; N]> {
    bytes
        .as_slice()
        .try_into()
        .map_err(|_| CollectiveStoreError::StoreDamaged)
}

fn optional_blob<const N: usize>(bytes: Option<Vec<u8>>) -> Result<Option<[u8; N]>> {
    bytes.map(blob).transpose()
}

fn parse_class(text: &str) -> Result<TableClass> {
    match text {
        "A" => Ok(TableClass::A),
        "B" => Ok(TableClass::B),
        "C" => Ok(TableClass::C),
        "D" => Ok(TableClass::D),
        _ => Err(CollectiveStoreError::InvalidChoice),
    }
}

fn class_text(class: TableClass) -> &'static str {
    match class {
        TableClass::A => "A",
        TableClass::B => "B",
        TableClass::C => "C",
        TableClass::D => "D",
    }
}

fn parse_purpose(text: &str) -> Result<TablePurpose> {
    match text {
        "after-fact" => Ok(TablePurpose::AfterFact),
        "planned" => Ok(TablePurpose::Planned),
        _ => Err(CollectiveStoreError::InvalidChoice),
    }
}

fn purpose_text(purpose: TablePurpose) -> &'static str {
    match purpose {
        TablePurpose::AfterFact => "after-fact",
        TablePurpose::Planned => "planned",
    }
}

fn parse_transport(text: &str) -> Result<Transport> {
    match text {
        "lan" => Ok(Transport::Lan),
        "peer_wan" => Ok(Transport::PeerWan),
        "base44" => Ok(Transport::Base44),
        "relay" => Ok(Transport::Relay),
        _ => Err(CollectiveStoreError::InvalidChoice),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::{
        COLLECTIVES_SQL, COLLECTIVE_LAN_CURSORS_SQL, COLLECTIVE_RELAY_ORIGIN_SQL,
        COLLECTIVE_RELAY_RETRIES_SQL, COLLECTIVE_RELAY_SQL, COLLECTIVE_SHARE_SQL,
        COLLECTIVE_SYNC_SQL, COLLECTIVE_TABLE_DATA_SQL, LOCAL_PROFILES_SQL,
    };
    use sqlx::sqlite::SqlitePoolOptions;

    pub(super) const OWNER: &str = "profile-aaaaaaaaaaaaaaaaaaaaaaaa";
    pub(super) const GUEST: &str = "profile-bbbbbbbbbbbbbbbbbbbbbbbb";
    pub(super) const T1: &str = "2026-10-29T23:30:00Z";
    pub(super) const UNIX: i64 = 1_761_780_600;
    const PASSWORD: &str = "синтетичний-пароль";
    /// Синтетична зміна, дійсна для будь-якої таблиці (видалення рядка).
    const OP: &str = r#"{"v":1,"rows":[{"key":"r1","kind":"delete"}]}"#;

    pub(super) fn password() -> Zeroizing<String> {
        Zeroizing::new(PASSWORD.to_owned())
    }

    /// Два профілі на двох «вузлах» (окремі бази й теки ключів).
    pub(super) async fn node(profile: &str) -> (CollectiveStore, tempfile::TempDir) {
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
            COLLECTIVE_SHARE_SQL,
        ] {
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

    /// «Підготувати» й одразу «Доповісти» тим самим наміром.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn report(
        store: &CollectiveStore,
        profile: &str,
        password: Zeroizing<String>,
        collective: &str,
        table: &str,
        transport: &str,
        explicit: bool,
        operation: &str,
        now: i64,
    ) -> Result<ReportOutcome> {
        let prepared = store
            .report_prepare(
                profile, collective, table, transport, explicit, operation, now,
            )
            .await?;
        if !prepared.allowed {
            return Ok(ReportOutcome::denied(prepared.code, prepared.message));
        }
        store
            .report_confirm(profile, password, prepared.intent.as_deref().unwrap(), now)
            .await
    }

    pub(super) async fn owner_with_collective() -> (CollectiveStore, tempfile::TempDir, String) {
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

    #[tokio::test]
    async fn owner_table_class_is_confirmed_and_report_goes_to_the_local_outbox() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = store
            .set_table(
                OWNER,
                &collective,
                None,
                "Облік після факту",
                "B",
                "after-fact",
                Some(&["Стан".to_owned()]),
                T1,
            )
            .await
            .unwrap();
        assert_eq!((table.class, table.declared_class), ('B', 'B'));
        assert!(table.mine && table.can_write);
        let detail = store.detail(OWNER, &collective, UNIX).await.unwrap();
        assert_eq!(
            detail.latest_seq, 4,
            "вступ, пристрій, ім'я, право на таблицю"
        );
        assert_eq!(detail.tables, vec![table.clone()]);
        assert_eq!(detail.outbox, 0);
        assert!(!detail.wan_accepted && !detail.base44_accepted);

        let outcome = report(
            &store,
            OWNER,
            password(),
            &collective,
            &table.fingerprint,
            "lan",
            false,
            r#"{"v":1,"rows":[{"key":"r1","kind":"upsert","values":{"Стан":"synthetic"}}]}"#,
            UNIX,
        )
        .await
        .unwrap();
        assert!(outcome.allowed, "{}", outcome.message);
        assert_eq!((outcome.code, outcome.outbox), ("queued", 1));
        assert_eq!(
            store.detail(OWNER, &collective, UNIX).await.unwrap().outbox,
            1
        );
        // Конверт у черзі — шифротекст: синтетичного рядка відкритим текстом немає.
        let (collective_id, _) = store.find_collective(OWNER, &collective).await.unwrap();
        let path = store.outbox_path(OWNER, &collective_id);
        assert!(!std::fs::read(path)
            .unwrap()
            .windows(b"synthetic".len())
            .any(|part| part == b"synthetic"));
        // Той самий конверт — у локальній історії таблиці, теж шифротекстом.
        let stored: Vec<u8> = sqlx::query_scalar("SELECT envelope FROM collective_table_ops")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert!(!stored
            .windows(b"synthetic".len())
            .any(|part| part == b"synthetic"));
        let data = store
            .read_table(OWNER, password(), &collective, &table.fingerprint)
            .await
            .unwrap();
        assert_eq!(data.columns, vec!["Стан".to_owned()]);
        assert_eq!(data.rejected, 0);
        assert_eq!(data.changes.len(), 1);
        assert!(data.changes[0].mine);
        assert_eq!(data.changes[0].client_time, UNIX);
        assert_eq!(
            data.changes[0].rows[0]
                .values
                .get("Стан")
                .map(String::as_str),
            Some("synthetic")
        );
        assert_eq!(
            store.detail(OWNER, &collective, UNIX).await.unwrap().tables[0].changes,
            1
        );
    }

    #[tokio::test]
    async fn columns_and_changes_are_validated_and_bad_packages_are_not_applied() {
        let (store, _dir, collective) = owner_with_collective().await;
        let columns = |names: &[&str]| names.iter().map(|n| (*n).to_owned()).collect::<Vec<_>>();
        for bad in [
            columns(&["Стан", "Стан"]),
            columns(&[" "]),
            columns(&["а\u{7}"]),
            columns(&[&"я".repeat(41)]),
            (0..33).map(|i| format!("с{i}")).collect(),
        ] {
            assert!(matches!(
                store
                    .set_table(
                        OWNER,
                        &collective,
                        None,
                        "Облік",
                        "C",
                        "after-fact",
                        Some(&bad),
                        T1
                    )
                    .await,
                Err(CollectiveStoreError::InvalidColumns)
            ));
        }
        let table = store
            .set_table(
                OWNER,
                &collective,
                None,
                "Облік",
                "C",
                "after-fact",
                Some(&columns(&[" Підрозділ ", "Стан"])),
                T1,
            )
            .await
            .unwrap();
        assert_eq!(table.columns, columns(&["Підрозділ", "Стан"]));
        // `None` залишає стовпці, нові — замінюють.
        let renamed = store
            .set_table(
                OWNER,
                &collective,
                Some(&table.fingerprint),
                "Облік 2",
                "C",
                "after-fact",
                None,
                T1,
            )
            .await
            .unwrap();
        assert_eq!(renamed.columns, table.columns);

        for bad in [
            "{}",
            r#"{"v":2,"rows":[{"key":"r1","kind":"delete"}]}"#,
            r#"{"v":1,"rows":[]}"#,
            r#"{"v":1,"rows":[{"key":"","kind":"delete"}]}"#,
            r#"{"v":1,"rows":[{"key":"r1","kind":"delete"},{"key":"r1","kind":"delete"}]}"#,
            r#"{"v":1,"rows":[{"key":"r1","kind":"upsert","values":{"Невідомий":"1"}}]}"#,
            r#"{"v":1,"rows":[{"key":"r1","kind":"delete","values":{"Стан":"1"}}]}"#,
            r#"{"v":1,"rows":[{"key":"r1","kind":"move"}]}"#,
            r#"{"v":1,"rows":[{"key":"r1","kind":"delete"}],"extra":1}"#,
        ] {
            assert!(
                matches!(
                    store
                        .report_prepare(
                            OWNER,
                            &collective,
                            &table.fingerprint,
                            "lan",
                            false,
                            bad,
                            UNIX
                        )
                        .await,
                    Err(CollectiveStoreError::InvalidTableChange)
                ),
                "{bad}"
            );
        }

        for (i, op) in [
            r#"{"v":1,"rows":[{"key":"r1","kind":"upsert","values":{"Підрозділ":"1 рота","Стан":"готова"}}]}"#,
            r#"{"v":1,"rows":[{"key":"r1","kind":"upsert","values":{"Стан":"на марші"}},{"key":"r2","kind":"upsert","values":{"Підрозділ":"2 рота"}}]}"#,
            r#"{"v":1,"rows":[{"key":"r2","kind":"delete"}]}"#,
        ]
        .into_iter()
        .enumerate()
        {
            let outcome = report(
                &store, OWNER, password(), &collective, &table.fingerprint, "lan", false, op,
                UNIX + i as i64,
            )
            .await
            .unwrap();
            assert!(outcome.allowed, "{}", outcome.message);
        }
        let (collective_id, _) = store.find_collective(OWNER, &collective).await.unwrap();
        // Пошкоджений конверт у локальній історії: не застосовується, лише рахується.
        let mut tampered: Vec<u8> =
            sqlx::query_scalar("SELECT envelope FROM collective_table_ops LIMIT 1")
                .fetch_one(&store.pool)
                .await
                .unwrap();
        // Інший envelope_id у заголовку (2 + 2 + 16 байтів від початку): не дублікат, але
        // заголовок входить в AAD, тож розшифрування не проходить.
        tampered[20..36].copy_from_slice(&[7u8; 16]);
        sqlx::query(
            "INSERT INTO collective_table_ops
                 (profile_id, collective_id, table_id, envelope_id, envelope, recorded_at)
             SELECT profile_id, collective_id, table_id, ?, ?, ?
             FROM collective_table_ops LIMIT 1",
        )
        .bind([7u8; 16].as_slice())
        .bind(tampered.as_slice())
        .bind("2026-10-30T09:00:00Z")
        .execute(&store.pool)
        .await
        .unwrap();
        let data = store
            .read_table(OWNER, password(), &collective, &table.fingerprint)
            .await
            .unwrap();
        assert_eq!(data.title, "Облік 2");
        assert_eq!(data.changes.len(), 3);
        assert_eq!(data.rejected, 1);
        assert_eq!(
            data.changes
                .iter()
                .map(|c| c.client_time)
                .collect::<Vec<_>>(),
            vec![UNIX, UNIX + 1, UNIX + 2]
        );
        assert_eq!(data.changes[2].rows[0].kind, RowKind::Delete);
        assert!(matches!(
            store
                .read_table(
                    OWNER,
                    Zeroizing::new("не-той-пароль".into()),
                    &collective,
                    &table.fingerprint
                )
                .await,
            Err(CollectiveStoreError::WrongPassword)
        ));
        assert!(matches!(
            store
                .read_table(OWNER, password(), &collective, "AAAAAAAAAA")
                .await,
            Err(CollectiveStoreError::TableNotFound)
        ));
        // Видалення колективу забирає й історію таблиць (каскад).
        sqlx::query("DELETE FROM collectives WHERE collective_id = ?")
            .bind(collective_id.as_slice())
            .execute(&store.pool)
            .await
            .unwrap();
        let left: i64 = sqlx::query_scalar("SELECT count(*) FROM collective_table_ops")
            .fetch_one(&store.pool)
            .await
            .unwrap();
        assert_eq!(left, 0);
    }

    #[tokio::test]
    async fn js_cannot_enable_relay_with_explicit_wan() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = store
            .set_table(
                OWNER,
                &collective,
                None,
                "Облік",
                "C",
                "after-fact",
                None,
                T1,
            )
            .await
            .unwrap();
        let outcome = store
            .report_prepare(
                OWNER,
                &collective,
                &table.fingerprint,
                "relay",
                true,
                OP,
                UNIX,
            )
            .await
            .unwrap();
        assert_eq!(
            (outcome.allowed, outcome.code),
            (false, "relay-not-configured")
        );
        assert_eq!(
            store.detail(OWNER, &collective, UNIX).await.unwrap().outbox,
            0
        );
    }

    /// Явний вибір Relay — запис ретранслятора в базі (адресу й ключ задав користувач), а не
    /// прапорець від JS; ретранслятор, вимкнений між кроками, робить намір застарілим.
    #[tokio::test]
    async fn relay_row_enables_relay_transport() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = store
            .set_table(
                OWNER,
                &collective,
                None,
                "Облік",
                "C",
                "after-fact",
                None,
                T1,
            )
            .await
            .unwrap();
        let (collective_id, _) = store.find_collective(OWNER, &collective).await.unwrap();
        sqlx::query(
            "INSERT INTO collective_relays (profile_id, collective_id, url, node_key)
             VALUES (?, ?, 'https://relay.invalid/', ?)",
        )
        .bind(OWNER)
        .bind(collective_id.as_slice())
        .bind([7u8; 32].as_slice())
        .execute(&store.pool)
        .await
        .unwrap();
        // JS каже «не явно» — для Relay це не має значення.
        let outcome = report(
            &store,
            OWNER,
            password(),
            &collective,
            &table.fingerprint,
            "relay",
            false,
            OP,
            UNIX,
        )
        .await
        .unwrap();
        assert_eq!((outcome.allowed, outcome.code), (true, "queued"));
        assert_eq!(outcome.outbox, 1);

        let prepared = store
            .report_prepare(
                OWNER,
                &collective,
                &table.fingerprint,
                "relay",
                true,
                OP,
                UNIX,
            )
            .await
            .unwrap();
        assert!(prepared.allowed);
        sqlx::query("DELETE FROM collective_relays")
            .execute(&store.pool)
            .await
            .unwrap();
        let stale = store
            .report_confirm(OWNER, password(), prepared.intent.as_deref().unwrap(), UNIX)
            .await
            .unwrap();
        assert_eq!((stale.allowed, stale.code), (false, "intent-stale"));
        assert_eq!(
            store.detail(OWNER, &collective, UNIX).await.unwrap().outbox,
            1
        );
    }

    #[tokio::test]
    async fn report_denials_come_back_as_codes_and_nothing_is_queued() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = store
            .set_table(
                OWNER,
                &collective,
                None,
                "Облік",
                "C",
                "after-fact",
                None,
                T1,
            )
            .await
            .unwrap();
        let cases = [
            ("peer_wan", true, "wan-not-ready"),
            ("peer_wan", false, "wan-needs-user-choice"),
            ("base44", false, "base44-not-ready"),
            // Явний вибір від JS для Relay ігнорується (Task 4, виправлення 1).
            ("relay", true, "relay-not-configured"),
            ("relay", false, "relay-not-configured"),
        ];
        for (transport, explicit, code) in cases {
            let outcome = report(
                &store,
                OWNER,
                password(),
                &collective,
                &table.fingerprint,
                transport,
                explicit,
                OP,
                UNIX,
            )
            .await
            .unwrap();
            assert_eq!(
                (outcome.allowed, outcome.code),
                (false, code),
                "{transport}"
            );
        }
        // Планова таблиця — клас D: у хмару ні, а між учасниками клас не блокує (SEC-005).
        let planned = store
            .set_table(
                OWNER,
                &collective,
                Some(&table.fingerprint),
                "Облік",
                "C",
                "planned",
                None,
                T1,
            )
            .await
            .unwrap();
        assert_eq!(planned.class, 'D');
        let outcome = report(
            &store,
            OWNER,
            password(),
            &collective,
            &table.fingerprint,
            "peer_wan",
            true,
            OP,
            UNIX,
        )
        .await
        .unwrap();
        assert_eq!(outcome.code, "wan-not-ready");
        assert_eq!(
            store.detail(OWNER, &collective, UNIX).await.unwrap().outbox,
            0
        );
        assert!(matches!(
            report(
                &store,
                OWNER,
                password(),
                &collective,
                &table.fingerprint,
                "ftp",
                false,
                OP,
                UNIX
            )
            .await,
            Err(CollectiveStoreError::InvalidChoice)
        ));
        assert!(matches!(
            report(
                &store,
                OWNER,
                password(),
                &collective,
                &table.fingerprint,
                "lan",
                false,
                "",
                UNIX
            )
            .await,
            Err(CollectiveStoreError::OperationSize)
        ));
        assert!(matches!(
            report(
                &store,
                OWNER,
                Zeroizing::new("не-той-пароль".into()),
                &collective,
                &table.fingerprint,
                "lan",
                false,
                OP,
                UNIX
            )
            .await,
            Err(CollectiveStoreError::WrongPassword)
        ));
    }

    /// Учасник у колективі власника (два вузли, вступ за запрошенням).
    async fn owner_and_guest() -> (
        CollectiveStore,
        CollectiveStore,
        tempfile::TempDir,
        tempfile::TempDir,
        String,
    ) {
        let (owner, a, collective) = owner_with_collective().await;
        let (guest, b) = node(GUEST).await;
        let invitation = owner
            .create_invitation(OWNER, password(), &collective, 24, UNIX)
            .await
            .unwrap();
        let request = guest
            .join_request(
                GUEST,
                password(),
                &invitation.text,
                "Синтетик Гість",
                UNIX + 1,
            )
            .await
            .unwrap();
        let admission = owner
            .admit(OWNER, password(), &collective, &request.text, T1, UNIX + 2)
            .await
            .unwrap();
        guest
            .join_accept(GUEST, password(), &admission.text, T1)
            .await
            .unwrap();
        (owner, guest, a, b, collective)
    }

    /// Рішення власника 30.10.2026: таблиця й зміни доходять до інших учасників пакетом
    /// оновлення, і змінювати таблицю може кожен учасник.
    #[tokio::test]
    async fn sync_package_carries_table_and_changes_both_ways() {
        let (owner, guest, _a, _b, collective) = owner_and_guest().await;
        let columns = vec!["Підрозділ".to_owned(), "Стан".to_owned()];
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
        let first = r#"{"v":1,"rows":[{"key":"r1","kind":"upsert","values":{"Підрозділ":"1 рота","Стан":"готова"}}]}"#;
        let outcome = report(
            &owner,
            OWNER,
            password(),
            &collective,
            &table.fingerprint,
            "lan",
            false,
            first,
            UNIX + 10,
        )
        .await
        .unwrap();
        assert!(outcome.allowed, "{}", outcome.message);
        // До пакета учасник таблиці не бачить.
        assert!(guest
            .detail(GUEST, &collective, UNIX)
            .await
            .unwrap()
            .tables
            .is_empty());

        let package = owner
            .sync_export(OWNER, password(), &collective, UNIX + 20)
            .await
            .unwrap();
        assert!(package.text.starts_with("EWSYNC1."));
        assert_eq!((package.tables, package.changes), (1, 1));
        // Пакет зашифровано: назви таблиці й значень відкритим текстом немає.
        let raw = decode(
            "EWSYNC1.",
            &package.text[..package.text.len().min(MAX_TEXT_BYTES)],
        )
        .unwrap();
        for word in ["Облік", "готова", "Підрозділ"] {
            assert!(
                !raw.windows(word.len()).any(|w| w == word.as_bytes()),
                "{word}"
            );
        }

        let got = guest
            .sync_import(GUEST, password(), &package.text, UNIX + 30)
            .await
            .unwrap();
        assert_eq!(
            (
                got.collective.as_str(),
                got.tables,
                got.new_changes,
                got.rejected
            ),
            (collective.as_str(), 1, 1, 0)
        );
        let detail = guest.detail(GUEST, &collective, UNIX).await.unwrap();
        let seen = &detail.tables[0];
        assert_eq!(
            (seen.fingerprint.as_str(), seen.mine, seen.can_write),
            (table.fingerprint.as_str(), false, true)
        );
        assert_eq!(seen.columns, columns);
        let data = guest
            .read_table(GUEST, password(), &collective, &table.fingerprint)
            .await
            .unwrap();
        assert_eq!(data.changes.len(), 1);
        assert_eq!(
            data.changes[0].author_name.as_deref(),
            Some("Синтетик Власник")
        );

        // Той самий пакет удруге нічого не додає.
        let again = guest
            .sync_import(GUEST, password(), &package.text, UNIX + 31)
            .await
            .unwrap();
        assert_eq!(
            (again.tables, again.new_changes, again.known_changes),
            (0, 0, 1)
        );

        // Учасник доповідає свою зміну, власник приймає його пакет.
        let second = r#"{"v":1,"rows":[{"key":"r1","kind":"upsert","values":{"Підрозділ":"1 рота","Стан":"на марші"}}]}"#;
        let outcome = report(
            &guest,
            GUEST,
            password(),
            &collective,
            &table.fingerprint,
            "lan",
            false,
            second,
            UNIX + 40,
        )
        .await
        .unwrap();
        assert!(outcome.allowed, "{}", outcome.message);
        let back = guest
            .sync_export(GUEST, password(), &collective, UNIX + 50)
            .await
            .unwrap();
        let got = owner
            .sync_import(OWNER, password(), &back.text, UNIX + 60)
            .await
            .unwrap();
        assert_eq!(
            (got.tables, got.new_changes, got.known_changes, got.rejected),
            (0, 1, 1, 0)
        );
        let data = owner
            .read_table(OWNER, password(), &collective, &table.fingerprint)
            .await
            .unwrap();
        assert_eq!(data.rejected, 0);
        assert_eq!(
            data.changes.iter().map(|c| c.mine).collect::<Vec<_>>(),
            vec![true, false]
        );
        assert_eq!(
            data.changes[1].rows[0]
                .values
                .get("Стан")
                .map(String::as_str),
            Some("на марші")
        );

        // Власник змінює стовпці — новий підписаний запис доходить до учасника.
        let renamed = vec![
            "Підрозділ".to_owned(),
            "Стан".to_owned(),
            "Примітка".to_owned(),
        ];
        owner
            .set_table(
                OWNER,
                &collective,
                Some(&table.fingerprint),
                "Облік",
                "C",
                "after-fact",
                Some(&renamed),
                T1,
            )
            .await
            .unwrap();
        let package = owner
            .sync_export(OWNER, password(), &collective, UNIX + 70)
            .await
            .unwrap();
        let got = guest
            .sync_import(GUEST, password(), &package.text, UNIX + 80)
            .await
            .unwrap();
        assert_eq!(got.tables, 1);
        let detail = guest.detail(GUEST, &collective, UNIX).await.unwrap();
        assert_eq!(detail.tables[0].columns, renamed);
    }

    #[tokio::test]
    async fn damaged_or_foreign_sync_packages_change_nothing() {
        let (owner, guest, _a, _b, collective) = owner_and_guest().await;
        owner
            .set_table(
                OWNER,
                &collective,
                None,
                "Облік",
                "C",
                "after-fact",
                Some(&["Стан".to_owned()]),
                T1,
            )
            .await
            .unwrap();
        let package = owner
            .sync_export(OWNER, password(), &collective, UNIX + 20)
            .await
            .unwrap();
        // Пошкоджений шифротекст — відмова цілком.
        let mut bytes = decode("EWSYNC1.", &package.text).unwrap();
        *bytes.last_mut().unwrap() ^= 1;
        let damaged = format!("EWSYNC1.{}", URL_SAFE_NO_PAD.encode(&bytes));
        assert!(matches!(
            guest.sync_import(GUEST, password(), &damaged, UNIX).await,
            Err(CollectiveStoreError::InvalidText)
        ));
        assert!(matches!(
            guest
                .sync_import(GUEST, password(), "EWINV1.AAAA", UNIX)
                .await,
            Err(CollectiveStoreError::InvalidText)
        ));
        assert!(matches!(
            guest
                .sync_import(
                    GUEST,
                    Zeroizing::new("не-той-пароль".into()),
                    &package.text,
                    UNIX
                )
                .await,
            Err(CollectiveStoreError::WrongPassword)
        ));
        assert!(guest
            .detail(GUEST, &collective, UNIX)
            .await
            .unwrap()
            .tables
            .is_empty());

        // Колектив, якого немає в профілі, — пакет не приймається.
        let (stranger, _c, _) = owner_with_collective().await;
        assert!(matches!(
            stranger
                .sync_import(OWNER, password(), &package.text, UNIX)
                .await,
            Err(CollectiveStoreError::CollectiveNotFound)
        ));
    }

    #[tokio::test]
    async fn invitation_round_trip_between_two_nodes() {
        let (owner, _a, collective) = owner_with_collective().await;
        let (guest, _b) = node(GUEST).await;
        let invitation = owner
            .create_invitation(OWNER, password(), &collective, 24, UNIX)
            .await
            .unwrap();
        assert!(invitation.text.starts_with(INVITE_PREFIX));
        let request = guest
            .join_request(
                GUEST,
                password(),
                &format!(" {}\n", invitation.text),
                "  Синтетик   Гість ",
                UNIX + 10,
            )
            .await
            .unwrap();
        assert_eq!(request.collective_fingerprint, collective);
        let owner_fp = owner
            .status(OWNER)
            .await
            .unwrap()
            .identity
            .unwrap()
            .fingerprint;
        assert_eq!(request.inviter_fingerprint, owner_fp);

        let admission = owner
            .admit(OWNER, password(), &collective, &request.text, T1, UNIX + 20)
            .await
            .unwrap();
        assert_eq!(admission.latest_seq, 6);
        let guest_fp = guest
            .status(GUEST)
            .await
            .unwrap()
            .identity
            .unwrap()
            .fingerprint;
        assert_eq!(admission.member_fingerprint, guest_fp);
        assert_eq!(admission.member_name.as_deref(), Some("Синтетик Гість"));
        // Той самий талон удруге не впускає.
        assert!(matches!(
            owner
                .admit(OWNER, password(), &collective, &request.text, T1, UNIX + 21)
                .await,
            Err(CollectiveStoreError::Rejected(_))
        ));

        let joined = guest
            .join_accept(GUEST, password(), &admission.text, T1)
            .await
            .unwrap();
        assert_eq!(joined.collective.fingerprint, collective);
        assert_eq!(joined.collective.members, 2);
        let expected = vec![
            MemberSummary {
                fingerprint: owner_fp,
                name: Some("Синтетик Власник".into()),
                role: "leader",
                me: false,
                founder: true,
            },
            MemberSummary {
                fingerprint: guest_fp,
                name: Some("Синтетик Гість".into()),
                role: "user",
                me: true,
                founder: false,
            },
        ];
        assert_eq!(joined.members, expected);
        let detail = guest.detail(GUEST, &collective, UNIX).await.unwrap();
        assert_eq!(detail.members, expected);
        assert_eq!(detail.latest_seq, 6);
        assert!(matches!(
            guest
                .join_accept(GUEST, password(), &admission.text, T1)
                .await,
            Err(CollectiveStoreError::AlreadyJoined)
        ));
        // Учасник має ключ епохи: може створити свою таблицю й доповісти в чергу.
        let table = guest
            .set_table(
                GUEST,
                &collective,
                None,
                "Таблиця гостя",
                "A",
                "after-fact",
                None,
                T1,
            )
            .await
            .unwrap();
        let outcome = report(
            &guest,
            GUEST,
            password(),
            &collective,
            &table.fingerprint,
            "lan",
            false,
            OP,
            UNIX,
        )
        .await
        .unwrap();
        assert!(outcome.allowed, "{}", outcome.message);
        // Чужу таблицю власник не перекласифікує.
        let owner_detail = owner.detail(OWNER, &collective, UNIX).await.unwrap();
        assert!(
            owner_detail.tables.is_empty(),
            "таблиці гостя — на вузлі гостя"
        );
    }

    #[tokio::test]
    async fn tampered_texts_and_foreign_profiles_are_rejected() {
        let (owner, _a, collective) = owner_with_collective().await;
        let (guest, _b) = node(GUEST).await;
        let (stranger, _c) = node(GUEST).await;
        assert!(matches!(
            guest
                .join_request(GUEST, password(), "EWJOIN1.AAAA", "Синтетик Гість", UNIX)
                .await,
            Err(CollectiveStoreError::InvalidText)
        ));
        let invitation = owner
            .create_invitation(OWNER, password(), &collective, 1, UNIX)
            .await
            .unwrap();
        let request = guest
            .join_request(GUEST, password(), &invitation.text, "Синтетик Гість", UNIX)
            .await
            .unwrap();
        // Прострочений талон.
        assert!(matches!(
            owner
                .admit(
                    OWNER,
                    password(),
                    &collective,
                    &request.text,
                    T1,
                    UNIX + 3600
                )
                .await,
            Err(CollectiveStoreError::Rejected(_))
        ));
        let admission = owner
            .admit(OWNER, password(), &collective, &request.text, T1, UNIX + 1)
            .await
            .unwrap();
        // Пакет ключів, адресований гостю, не приймає інший профіль.
        assert!(matches!(
            stranger
                .join_accept(GUEST, password(), &admission.text, T1)
                .await,
            Err(CollectiveStoreError::NotAMember)
        ));
        // Підмінений пакет не розбирається або не проходить перевірку журналу.
        let mut bytes = decode(KEYS_PREFIX, &admission.text).unwrap();
        let middle = bytes.len() / 2;
        bytes[middle] ^= 1;
        let tampered = encode(KEYS_PREFIX, &bytes);
        assert!(guest
            .join_accept(GUEST, password(), &tampered, T1)
            .await
            .is_err());
        assert!(guest.status(GUEST).await.unwrap().collectives.is_empty());
        assert!(matches!(
            owner
                .create_invitation(OWNER, password(), &collective, 169, UNIX)
                .await,
            Err(CollectiveStoreError::InvalidInvitationHours)
        ));
    }

    #[tokio::test]
    async fn only_the_owner_changes_a_table_and_choices_are_validated() {
        let (store, _dir, collective) = owner_with_collective().await;
        for (title, class, purpose) in [
            ("", "A", "after-fact"),
            ("Т", "E", "after-fact"),
            ("Т", "A", "draft"),
        ] {
            assert!(store
                .set_table(OWNER, &collective, None, title, class, purpose, None, T1)
                .await
                .is_err());
        }
        assert!(matches!(
            store
                .set_table(
                    OWNER,
                    &collective,
                    Some("AAAAA-AAAAA"),
                    "Т",
                    "A",
                    "after-fact",
                    None,
                    T1
                )
                .await,
            Err(CollectiveStoreError::TableNotFound)
        ));
        assert!(matches!(
            store.detail(OWNER, "ZZZZZ-ZZZZZ", UNIX).await,
            Err(CollectiveStoreError::CollectiveNotFound)
        ));
    }

    fn epoch_secrets(store: &CollectiveStore, profile: &str) -> Vec<String> {
        store
            .secret_store(profile)
            .unlock(PASSWORD.as_bytes())
            .unwrap()
            .purposes()
            .filter(|purpose| purpose.starts_with("collective/epoch/"))
            .map(str::to_owned)
            .collect()
    }

    async fn fail_inserts(store: &CollectiveStore, table: &str) {
        sqlx::raw_sql(&format!(
            "CREATE TRIGGER fail_{table} BEFORE INSERT ON {table}
             BEGIN SELECT RAISE(ABORT, 'синтетична відмова'); END;"
        ))
        .execute(&store.pool)
        .await
        .unwrap();
    }

    async fn heal_inserts(store: &CollectiveStore, table: &str) {
        sqlx::raw_sql(&format!("DROP TRIGGER fail_{table};"))
            .execute(&store.pool)
            .await
            .unwrap();
    }

    /// E8-SEC-001: відмова SQL після запису ключів не лишає ключів без колективу.
    #[tokio::test]
    async fn create_collective_sql_failure_leaves_no_epoch_key() {
        let (store, _dir) = node(OWNER).await;
        // Відмова на другій вставці тієї самої транзакції: рядок колективу відкочується.
        fail_inserts(&store, "collective_membership_log").await;
        assert!(store
            .create_collective(
                OWNER,
                password(),
                "Навчальна група",
                "Синтетик Власник",
                T1,
                UNIX
            )
            .await
            .is_err());
        assert!(epoch_secrets(&store, OWNER).is_empty());
        assert!(store.status(OWNER).await.unwrap().collectives.is_empty());
        heal_inserts(&store, "collective_membership_log").await;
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
        assert_eq!(epoch_secrets(&store, OWNER).len(), 1);
        assert_eq!(store.status(OWNER).await.unwrap().collectives.len(), 1);
        assert_eq!(created.latest_seq, 3);
    }

    /// E8-SEC-001: join_accept з відмовою SQL прибирає ключі епох; повтор проходить.
    #[tokio::test]
    async fn join_accept_sql_failure_leaves_no_epoch_keys() {
        let (owner, _a, collective) = owner_with_collective().await;
        let (guest, _b) = node(GUEST).await;
        let invitation = owner
            .create_invitation(OWNER, password(), &collective, 24, UNIX)
            .await
            .unwrap();
        let request = guest
            .join_request(
                GUEST,
                password(),
                &invitation.text,
                "Синтетик Гість",
                UNIX + 10,
            )
            .await
            .unwrap();
        let admission = owner
            .admit(OWNER, password(), &collective, &request.text, T1, UNIX + 20)
            .await
            .unwrap();
        for table in ["collectives", "collective_membership_log"] {
            fail_inserts(&guest, table).await;
            assert!(guest
                .join_accept(GUEST, password(), &admission.text, T1)
                .await
                .is_err());
            assert!(epoch_secrets(&guest, GUEST).is_empty(), "{table}");
            assert!(guest.status(GUEST).await.unwrap().collectives.is_empty());
            heal_inserts(&guest, table).await;
        }
        let joined = guest
            .join_accept(GUEST, password(), &admission.text, T1)
            .await
            .unwrap();
        assert_eq!(joined.collective.fingerprint, collective);
        assert_eq!(epoch_secrets(&guest, GUEST).len(), 1);
    }

    async fn owner_table(store: &CollectiveStore, collective: &str) -> TableSummary {
        store
            .set_table(
                OWNER,
                collective,
                None,
                "Облік",
                "C",
                "after-fact",
                None,
                T1,
            )
            .await
            .unwrap()
    }

    async fn prepare(store: &CollectiveStore, collective: &str, table: &str) -> String {
        let prepared = store
            .report_prepare(OWNER, collective, table, "lan", false, OP, UNIX)
            .await
            .unwrap();
        assert!(prepared.allowed, "{}", prepared.message);
        assert_eq!(prepared.expires_in, INTENT_TTL_SECONDS);
        prepared.intent.unwrap()
    }

    /// SEC-003: два одночасні «Доповісти» одним наміром — рівно один конверт у черзі.
    #[tokio::test]
    async fn intent_is_single_use_even_for_parallel_confirms() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = owner_table(&store, &collective).await;
        let intent = prepare(&store, &collective, &table.fingerprint).await;
        let (first, second) = tokio::join!(
            store.report_confirm(OWNER, password(), &intent, UNIX + 1),
            store.report_confirm(OWNER, password(), &intent, UNIX + 1),
        );
        let mut codes = vec![first.unwrap().code, second.unwrap().code];
        codes.sort();
        assert_eq!(codes, vec!["intent-unknown", "queued"]);
        let again = store
            .report_confirm(OWNER, password(), &intent, UNIX + 2)
            .await
            .unwrap();
        assert_eq!(again.code, "intent-unknown");
        assert_eq!(
            store.detail(OWNER, &collective, UNIX).await.unwrap().outbox,
            1
        );
    }

    /// SEC-003: строк 60 секунд; прострочений намір не оживає.
    #[tokio::test]
    async fn intent_expires_after_sixty_seconds() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = owner_table(&store, &collective).await;
        let intent = prepare(&store, &collective, &table.fingerprint).await;
        let late = store
            .report_confirm(OWNER, password(), &intent, UNIX + INTENT_TTL_SECONDS)
            .await
            .unwrap();
        assert_eq!((late.allowed, late.code), (false, "intent-expired"));
        let retry = store
            .report_confirm(OWNER, password(), &intent, UNIX)
            .await
            .unwrap();
        assert_eq!(retry.code, "intent-unknown");
        assert_eq!(
            store.detail(OWNER, &collective, UNIX).await.unwrap().outbox,
            0
        );
    }

    /// SEC-003: зміна класу, призначення або журналу складу після «Підготувати» — відмова.
    #[tokio::test]
    async fn changed_table_or_journal_makes_the_intent_stale() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = owner_table(&store, &collective).await;
        for change in ["class", "purpose", "journal"] {
            let intent = prepare(&store, &collective, &table.fingerprint).await;
            match change {
                "class" => {
                    store
                        .set_table(
                            OWNER,
                            &collective,
                            Some(&table.fingerprint),
                            "Облік",
                            "A",
                            "after-fact",
                            None,
                            T1,
                        )
                        .await
                        .unwrap();
                }
                "purpose" => {
                    store
                        .set_table(
                            OWNER,
                            &collective,
                            Some(&table.fingerprint),
                            "Облік",
                            "A",
                            "planned",
                            None,
                            T1,
                        )
                        .await
                        .unwrap();
                }
                _ => {
                    // Нове право на іншу таблицю — новий запис журналу складу.
                    store
                        .set_table(
                            OWNER,
                            &collective,
                            None,
                            "Інша",
                            "B",
                            "after-fact",
                            None,
                            T1,
                        )
                        .await
                        .unwrap();
                }
            }
            let outcome = store
                .report_confirm(OWNER, password(), &intent, UNIX + 1)
                .await
                .unwrap();
            assert_eq!(
                (outcome.allowed, outcome.code),
                (false, "intent-stale"),
                "{change}"
            );
        }
        assert_eq!(
            store.detail(OWNER, &collective, UNIX).await.unwrap().outbox,
            0
        );
    }

    /// SEC-003: намір іншого профілю не видно і не витрачається; некоректний текст — помилка.
    #[tokio::test]
    async fn intent_of_another_profile_is_unknown_and_not_burned() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = owner_table(&store, &collective).await;
        let intent = prepare(&store, &collective, &table.fingerprint).await;
        let foreign = store
            .report_confirm(GUEST, password(), &intent, UNIX + 1)
            .await
            .unwrap();
        assert_eq!(foreign.code, "intent-unknown");
        assert!(matches!(
            store
                .report_confirm(OWNER, password(), "не-намір", UNIX + 1)
                .await,
            Err(CollectiveStoreError::InvalidText)
        ));
        let mine = store
            .report_confirm(OWNER, password(), &intent, UNIX + 1)
            .await
            .unwrap();
        assert_eq!(mine.code, "queued");
    }

    /// SEC-003: відмова на кроці «Підготувати» не створює наміру; хибний пароль на кроці
    /// «Доповісти» намір теж спалює (одноразовість навіть при відмові).
    #[tokio::test]
    async fn denied_prepare_gives_no_intent_and_wrong_password_burns_it() {
        let (store, _dir, collective) = owner_with_collective().await;
        let table = owner_table(&store, &collective).await;
        let denied = store
            .report_prepare(
                OWNER,
                &collective,
                &table.fingerprint,
                "peer_wan",
                true,
                OP,
                UNIX,
            )
            .await
            .unwrap();
        assert_eq!((denied.allowed, denied.code), (false, "wan-not-ready"));
        assert!(denied.intent.is_none());
        let intent = prepare(&store, &collective, &table.fingerprint).await;
        assert!(matches!(
            store
                .report_confirm(
                    OWNER,
                    Zeroizing::new("не-той-пароль".into()),
                    &intent,
                    UNIX + 1
                )
                .await,
            Err(CollectiveStoreError::WrongPassword)
        ));
        let after = store
            .report_confirm(OWNER, password(), &intent, UNIX + 1)
            .await
            .unwrap();
        assert_eq!(after.code, "intent-unknown");
    }

    /// SEC-004: аварія між записом ключів і `commit`, перезапуск. Осиротілий ключ не дає
    /// доступу до колективу й прибирається після наступної автентифікації; ключі чинного
    /// колективу лишаються.
    #[tokio::test]
    async fn crash_orphan_key_gives_no_access_and_is_swept_after_login() {
        let (store, dir, collective) = owner_with_collective().await;
        let orphan: CollectiveId = random_array();
        {
            let mut unlocked = store
                .secret_store(OWNER)
                .unlock(PASSWORD.as_bytes())
                .unwrap();
            let key = EpochKey::generate();
            let entries = vec![(epoch_purpose(&orphan, 0), key.as_bytes().as_slice())];
            unlocked.write_many(&entries).unwrap();
        }
        // «Перезапуск»: новий екземпляр над тією самою базою й текою ключів.
        let restarted = CollectiveStore::for_tests(store.pool.clone(), store.secrets_dir.clone());
        drop(store);
        let status = restarted.status(OWNER).await.unwrap();
        assert_eq!(status.collectives.len(), 1);
        assert!(matches!(
            restarted.detail(OWNER, &fingerprint(&orphan), UNIX).await,
            Err(CollectiveStoreError::CollectiveNotFound)
        ));
        assert!(matches!(
            restarted
                .report_prepare(
                    OWNER,
                    &fingerprint(&orphan),
                    "AAAAA-AAAAA",
                    "lan",
                    false,
                    OP,
                    UNIX
                )
                .await,
            Err(CollectiveStoreError::CollectiveNotFound)
        ));
        assert_eq!(epoch_secrets(&restarted, OWNER).len(), 2);
        restarted
            .create_collective(
                OWNER,
                password(),
                "Друга група",
                "Синтетик Власник",
                T1,
                UNIX,
            )
            .await
            .unwrap();
        let left = epoch_secrets(&restarted, OWNER);
        assert_eq!(
            left.len(),
            2,
            "осиротілий прибрано, два чинні колективи лишились"
        );
        assert!(!left.contains(&epoch_purpose(&orphan, 0)));
        // Чинний колектив і далі працює зі своїм ключем.
        let table = owner_table(&restarted, &collective).await;
        let intent = prepare(&restarted, &collective, &table.fingerprint).await;
        let outcome = restarted
            .report_confirm(OWNER, password(), &intent, UNIX + 1)
            .await
            .unwrap();
        assert_eq!(outcome.code, "queued");
        drop(dir);
    }

    /// SEC-004: аварія посеред `join_accept` (ключ записано, рядка колективу немає) —
    /// повторний вступ тим самим пакетом після перезапуску проходить і перезаписує ключ.
    #[tokio::test]
    async fn rejoin_after_crash_overwrites_the_leftover_key() {
        let (owner, _a, collective) = owner_with_collective().await;
        let (guest, _b) = node(GUEST).await;
        let invitation = owner
            .create_invitation(OWNER, password(), &collective, 24, UNIX)
            .await
            .unwrap();
        let request = guest
            .join_request(
                GUEST,
                password(),
                &invitation.text,
                "Синтетик Гість",
                UNIX + 10,
            )
            .await
            .unwrap();
        let admission = owner
            .admit(OWNER, password(), &collective, &request.text, T1, UNIX + 20)
            .await
            .unwrap();
        let (collective_id, ..) = unbundle(&decode(KEYS_PREFIX, &admission.text).unwrap()).unwrap();
        {
            let mut unlocked = guest
                .secret_store(GUEST)
                .unlock(PASSWORD.as_bytes())
                .unwrap();
            let garbage = [7u8; KEY_LEN];
            let entries = vec![(epoch_purpose(&collective_id, 0), garbage.as_slice())];
            unlocked.write_many(&entries).unwrap();
        }
        let restarted = CollectiveStore::for_tests(guest.pool.clone(), guest.secrets_dir.clone());
        assert!(restarted
            .status(GUEST)
            .await
            .unwrap()
            .collectives
            .is_empty());
        restarted
            .join_accept(GUEST, password(), &admission.text, T1)
            .await
            .unwrap();
        let unlocked = restarted
            .secret_store(GUEST)
            .unlock(PASSWORD.as_bytes())
            .unwrap();
        let key = unlocked
            .read(&epoch_purpose(&collective_id, 0))
            .unwrap()
            .unwrap();
        assert_ne!(key.as_slice(), [7u8; KEY_LEN].as_slice());
        assert_eq!(epoch_secrets(&restarted, GUEST).len(), 1);
    }

    /// SEC-004: без списку колективів з бази нічого не прибирається; прибирання лише ключів
    /// епох невідомих колективів.
    #[test]
    fn orphan_sweep_skips_on_read_failure_and_keeps_known_keys() {
        let known: CollectiveId = [1; ID_LEN];
        let orphan: CollectiveId = [2; ID_LEN];
        let purposes = [
            epoch_purpose(&known, 0),
            epoch_purpose(&known, 1),
            epoch_purpose(&orphan, 0),
            "collective/member-sign".to_owned(),
        ];
        let refs = || purposes.iter().map(String::as_str);
        assert!(orphan_epoch_purposes(refs(), None).is_empty());
        let set: std::collections::HashSet<_> = [known].into_iter().collect();
        assert_eq!(
            orphan_epoch_purposes(refs(), Some(&set)),
            vec![epoch_purpose(&orphan, 0)]
        );
        let empty = std::collections::HashSet::new();
        assert_eq!(orphan_epoch_purposes(refs(), Some(&empty)).len(), 3);
    }

    /// Робить збереження сховища секретів неможливим: на місці тимчасового файлу — тека.
    fn block_store_writes(store: &CollectiveStore, profile: &str) -> PathBuf {
        let tmp = crate::collective::secret_store::tmp_path(store.secret_store(profile).path());
        std::fs::create_dir(&tmp).unwrap();
        tmp
    }

    /// SEC-004 (зауваження J5 00:45Z): невдале прибирання осиротілих ключів зупиняє і вступ, і
    /// створення з контрольованою помилкою; нічого не записано; після усунення причини
    /// повтор проходить і прибирає залишок.
    #[tokio::test]
    async fn failed_orphan_sweep_stops_join_and_create_without_writing() {
        let (owner, _a, collective) = owner_with_collective().await;
        let (guest, _b) = node(GUEST).await;
        let invitation = owner
            .create_invitation(OWNER, password(), &collective, 24, UNIX)
            .await
            .unwrap();
        let request = guest
            .join_request(
                GUEST,
                password(),
                &invitation.text,
                "Синтетик Гість",
                UNIX + 10,
            )
            .await
            .unwrap();
        let admission = owner
            .admit(OWNER, password(), &collective, &request.text, T1, UNIX + 20)
            .await
            .unwrap();
        let orphan: CollectiveId = random_array();
        {
            let mut unlocked = guest
                .secret_store(GUEST)
                .unlock(PASSWORD.as_bytes())
                .unwrap();
            let key = EpochKey::generate();
            let entries = vec![(epoch_purpose(&orphan, 0), key.as_bytes().as_slice())];
            unlocked.write_many(&entries).unwrap();
        }
        let blocked = block_store_writes(&guest, GUEST);
        let failed = |result: Result<()>| match result {
            Err(CollectiveStoreError::Rejected(message)) => message == ORPHAN_SWEEP_FAILED,
            _ => false,
        };
        assert!(failed(
            guest
                .join_accept(GUEST, password(), &admission.text, T1)
                .await
                .map(|_| ())
        ));
        assert!(failed(
            guest
                .create_collective(
                    GUEST,
                    password(),
                    "Група гостя",
                    "Синтетик Власник",
                    T1,
                    UNIX
                )
                .await
                .map(|_| ())
        ));
        assert!(guest.status(GUEST).await.unwrap().collectives.is_empty());
        assert_eq!(
            epoch_secrets(&guest, GUEST),
            vec![epoch_purpose(&orphan, 0)],
            "ні нових ключів, ні втраченого залишку"
        );
        std::fs::remove_dir(blocked).unwrap();
        guest
            .join_accept(GUEST, password(), &admission.text, T1)
            .await
            .unwrap();
        let left = epoch_secrets(&guest, GUEST);
        assert_eq!(left.len(), 1);
        assert!(!left.contains(&epoch_purpose(&orphan, 0)));
    }

    /// SEC-003 (вимога J5 00:50Z): справді паралельні «Доповісти» одним наміром з різних
    /// потоків багатопотокового runtime — рівно один конверт у черзі, решта `intent-unknown`.
    #[tokio::test(flavor = "multi_thread", worker_threads = 8)]
    async fn parallel_confirms_from_threads_queue_exactly_one_envelope() {
        const CALLERS: usize = 16;
        for round in 0..5 {
            let (store, _dir, collective) = owner_with_collective().await;
            let table = owner_table(&store, &collective).await;
            let intent = prepare(&store, &collective, &table.fingerprint).await;
            let store = std::sync::Arc::new(store);
            // Кожен виклик — на власному потоці ОС: усі 16 блокуються на бар'єрі одночасно, тож
            // потоки неминуче різні, і замок наміру береться з різних потоків.
            let barrier = std::sync::Arc::new(std::sync::Barrier::new(CALLERS));
            let runtime = tokio::runtime::Handle::current();
            let mut handles = Vec::new();
            for _ in 0..CALLERS {
                let (store, barrier, intent, runtime) = (
                    store.clone(),
                    barrier.clone(),
                    intent.clone(),
                    runtime.clone(),
                );
                handles.push(tokio::task::spawn_blocking(move || {
                    barrier.wait();
                    let thread = std::thread::current().id();
                    let outcome = runtime
                        .block_on(store.report_confirm(OWNER, password(), &intent, UNIX + 1))
                        .unwrap();
                    (outcome.code, thread)
                }));
            }
            let mut queued = 0;
            let mut threads = std::collections::HashSet::new();
            for handle in handles {
                let (code, thread) = handle.await.unwrap();
                threads.insert(thread);
                match code {
                    "queued" => queued += 1,
                    "intent-unknown" => {}
                    other => panic!("неочікуваний код {other}"),
                }
            }
            assert_eq!(queued, 1, "раунд {round}");
            assert_eq!(threads.len(), CALLERS, "кожен виклик — з власного потоку");
            assert_eq!(
                store.detail(OWNER, &collective, UNIX).await.unwrap().outbox,
                1,
                "раунд {round}"
            );
        }
    }
}
