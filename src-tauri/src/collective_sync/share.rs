//! Пакет оновлення `EWSYNC1.` (рішення власника 30.10.2026: змінювати таблицю можуть усі
//! учасники; дві команди вікна «Колективи» — створити й прийняти пакет). Поки немає
//! передачі локальною мережею, текст пакета люди передають самі, як запрошення.
//!
//! Пакет зашифровано чинним ключем епохи колективу (XChaCha20-Poly1305), тож прочитати
//! його може лише учасник. Усередині — увесь журнал складу (записи самоперевірні), підписані
//! власниками записи таблиць і запечатані конверти пакетів змін. Під час приймання кожна
//! частина перевіряється так само, як власна: журнал — повним застосуванням, запис таблиці —
//! підписом власника, що є в журналі, конверт — `replay::receive` з правом запису за записом
//! таблиці. Що не пройшло — не зберігається й лише рахується.
//!
//! Відкрите: `collective_id ‖ u32 епоха ‖ nonce(24) ‖ шифротекст`; AAD =
//! `"easywar/collective/v1/sync-package" ‖ collective_id ‖ u32 епоха`. Зміст:
//! `collective_id ‖ u32 n ‖ n×var(запис журналу) ‖ u32 t ‖ t×var(запис таблиці) ‖
//! u32 e ‖ e×var(конверт)`.

use std::collections::HashSet;

use chacha20poly1305::aead::{Aead, KeyInit, Payload as AeadPayload};
use chacha20poly1305::{Key, XChaCha20Poly1305, XNonce};

use super::*;
use crate::collective::envelope::Envelope;
use crate::collective::labels;
use crate::collective::table_record::{PURPOSE_AFTER_FACT, PURPOSE_PLANNED};

const SYNC_PREFIX: &str = "EWSYNC1.";
/// Найбільший пакет (до кодування в текст).
pub const MAX_SYNC_BYTES: usize = 4 * 1024 * 1024;
const SYNC_NONCE_LEN: usize = 24;

/// «Пакет оновлення»: текст для передачі й що в ньому.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncText {
    pub text: String,
    pub records: usize,
    pub tables: usize,
    pub changes: usize,
}

/// Підсумок приймання пакета.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncOutcome {
    pub collective: String,
    /// Нові записи журналу складу (нові учасники, імена, пристрої).
    pub new_records: usize,
    /// Нові або оновлені таблиці.
    pub tables: usize,
    pub new_changes: usize,
    /// Пакети змін, які вже були на цьому комп'ютері.
    pub known_changes: usize,
    /// Частини, що не пройшли перевірку й не збережені.
    pub rejected: usize,
}

/// Підсумок приймання конвертів: нові (записані) і вже відомі номери, відкладені (ще не можна
/// перевірити: журнал складу, таблиця або ключ епохи ще не дійшли) і відхилені назавжди.
#[derive(Debug, Default)]
pub(super) struct Accepted {
    pub fresh: Vec<[u8; ID_LEN]>,
    pub known: Vec<[u8; ID_LEN]>,
    pub pending: Vec<[u8; ID_LEN]>,
    pub rejected: usize,
}

/// Розбір порції конвертів без бази.
#[derive(Default)]
struct Verified {
    fresh: Vec<([u8; ID_LEN], [u8; ID_LEN], Vec<u8>)>,
    seen: Vec<[u8; ID_LEN]>,
    pending: Vec<[u8; ID_LEN]>,
    rejected: usize,
}

/// Чи може відмова стати прийняттям пізніше: ключ епохи ще не дійшов або журнал складу
/// відстає більше, ніж на `DEFER_HORIZON`. Конверт автора чи таблиці з журналу, що ще не
/// дійшов, `replay` і так відкладає (`Deferred`): запис таблиці приходить пакетом разом із
/// журналом, де її `GrantTable`.
fn retry_later(reason: &crate::collective::Reason) -> bool {
    use crate::collective::Reason;
    matches!(reason, Reason::UnknownEpoch | Reason::DeferLimit)
}

/// Права запису (таблиця, власник, хто пише) і стовпці таблиць, за якими перевіряються конверти.
pub(super) type Rights = Vec<([u8; ID_LEN], MemberId, Vec<MemberId>)>;
pub(super) type Columns = Vec<([u8; ID_LEN], Vec<String>)>;

/// Права й стовпці збережених таблиць.
pub(super) fn rules(tables: &[StoredTable]) -> (Rights, Columns) {
    (
        tables.iter().map(|t| t.rights()[0].clone()).collect(),
        tables
            .iter()
            .map(|t| (t.attestation.table_id, t.columns.clone()))
            .collect(),
    )
}

/// Перевірити конверти (без бази): колектив, `replay::receive` (підпис пристрою, право запису
/// на `membership_seq`, епоха, повтори) і формат зміни за стовпцями таблиці. Повертає нові
/// `(номер, таблиця, байти)`, уже відомі й відкладені номери та кількість відхилених.
#[allow(clippy::too_many_arguments)]
fn verify_envelopes(
    collective_id: &CollectiveId,
    membership: &InMemoryMembership,
    rights: &Rights,
    columns: &Columns,
    keys: &[EpochKey],
    known: &HashSet<Vec<u8>>,
    envelopes: &[Vec<u8>],
    my_scope: &[u8; ID_LEN],
) -> Verified {
    let view = TableRights {
        membership,
        tables: rights,
    };
    let mut journals = Journals::new();
    let mut out = Verified::default();
    // Копії однієї зміни, запечатані різним одержувачам, журнал повторів вважає однією:
    // спершу перевіряємо адресовані мені, щоб застосувалась саме моя копія, а не чужа
    // (чужу копію таблиці EasyFLY далі відкидає `accept_envelopes`).
    let mut ordered: Vec<&Vec<u8>> = envelopes.iter().collect();
    ordered.sort_by_key(|bytes| {
        !Envelope::from_bytes(bytes)
            .is_ok_and(|envelope| &envelope.header.recipient_scope == my_scope)
    });
    for bytes in ordered {
        let Ok(envelope) = Envelope::from_bytes(bytes) else {
            out.rejected += 1;
            continue;
        };
        if &envelope.header.collective_id != collective_id {
            out.rejected += 1;
            continue;
        }
        let id = envelope.header.envelope_id;
        if known.contains(id.as_slice()) {
            out.seen.push(id);
            continue;
        }
        let decision = replay::receive(
            &mut journals,
            &view,
            RevokedPolicy::Reject,
            |epoch| {
                keys.get(epoch as usize)
                    .map(|key| EpochKey::from_bytes(*key.as_bytes()))
            },
            bytes,
        );
        let signed = match decision {
            Decision::Apply(signed) => signed,
            Decision::SkipDuplicateEnvelope | Decision::Idempotent => {
                out.seen.push(id);
                continue;
            }
            Decision::Deferred(_) => {
                out.pending.push(id);
                continue;
            }
            Decision::Rejected(reason) if retry_later(&reason) => {
                out.pending.push(id);
                continue;
            }
            Decision::Quarantine(_) | Decision::Rejected(_) => {
                out.rejected += 1;
                continue;
            }
        };
        let table_id = signed.payload.table_id;
        let valid = columns
            .iter()
            .find(|(id, _)| id == &table_id)
            .is_some_and(|(_, cols)| parse_change(&signed.payload.op, cols).is_ok());
        if !valid {
            out.rejected += 1;
            continue;
        }
        out.fresh.push((id, table_id, bytes.clone()));
    }
    out
}

struct TableUpsert {
    record: TableRecord,
    bytes: Vec<u8>,
}

fn sync_aad(collective_id: &CollectiveId, epoch: u32) -> Vec<u8> {
    [
        labels::SYNC_PACKAGE,
        collective_id.as_slice(),
        &epoch.to_be_bytes(),
    ]
    .concat()
}

fn purpose_code(purpose: TablePurpose) -> u8 {
    match purpose {
        TablePurpose::AfterFact => PURPOSE_AFTER_FACT,
        TablePurpose::Planned => PURPOSE_PLANNED,
    }
}

fn purpose_from_code(code: u8) -> TablePurpose {
    if code == PURPOSE_PLANNED {
        TablePurpose::Planned
    } else {
        TablePurpose::AfterFact
    }
}

fn decode_sync(text: &str) -> Result<Vec<u8>> {
    if text.len() > MAX_SYNC_BYTES / 3 * 4 + 1024 {
        return Err(CollectiveStoreError::SyncTooLarge);
    }
    let compact: String = text.split_whitespace().collect();
    let body = compact
        .strip_prefix(SYNC_PREFIX)
        .ok_or(CollectiveStoreError::InvalidText)?;
    URL_SAFE_NO_PAD
        .decode(body)
        .map_err(|_| CollectiveStoreError::InvalidText)
}

fn read_list(r: &mut Reader<'_>, limit: usize) -> Result<Vec<Vec<u8>>> {
    let invalid = |_| CollectiveStoreError::InvalidText;
    let n = r.u32().map_err(invalid)? as usize;
    if n > limit {
        return Err(CollectiveStoreError::InvalidText);
    }
    (0..n)
        .map(|_| r.var().map(<[u8]>::to_vec).map_err(invalid))
        .collect()
}

impl CollectiveStore {
    /// «Пакет оновлення»: журнал складу, записи таблиць (свої — підписуються зараз, якщо ще
    /// не підписані або змінилися) і всі збережені пакети змін колективу.
    pub async fn sync_export(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        collective_fp: &str,
        now_unix: i64,
    ) -> Result<SyncText> {
        let (collective_id, _) = self.find_collective(profile_id, collective_fp).await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        if membership.bound_member(&me.member_id).is_none() {
            return Err(CollectiveStoreError::NotAMember);
        }
        let tables = self.tables(profile_id, &collective_id).await?;
        let envelopes: Vec<Vec<u8>> = sqlx::query_scalar(
            "SELECT envelope FROM collective_table_ops
             WHERE profile_id = ? AND collective_id = ? ORDER BY recorded_at, rowid",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_all(&self.pool)
        .await?;
        let records: Vec<Vec<u8>> = membership.records().iter().map(|r| r.to_bytes()).collect();
        let epoch = membership.current_epoch();
        let my_id = me.member_id;
        let summary = (records.len(), tables.len(), envelopes.len());
        let (bytes, signed) = self
            .with_secrets(profile_id, password, move |unlocked, member, _| {
                let mut signed = Vec::new();
                let mut table_bytes = Vec::with_capacity(tables.len());
                for table in &tables {
                    match &table.record {
                        Some(bytes) => table_bytes.push(bytes.clone()),
                        None if table.attestation.owner == my_id => {
                            let a = &table.attestation;
                            let record = member
                                .table_record(
                                    collective_id,
                                    a.table_id,
                                    &table.title,
                                    &table.columns,
                                    a.class.code(),
                                    purpose_code(a.purpose),
                                    &[],
                                    now_unix,
                                )
                                .map_err(rejected)?;
                            let bytes = record.to_bytes();
                            signed.push((a.table_id, bytes.clone()));
                            table_bytes.push(bytes);
                        }
                        // Чужа таблиця без запису — давня, лише з цього вузла: не передається.
                        None => {}
                    }
                }
                let mut w = Writer::with_capacity(4096);
                w.fixed(&collective_id).u32(records.len() as u32);
                for record in &records {
                    w.var(record);
                }
                w.u32(table_bytes.len() as u32);
                for bytes in &table_bytes {
                    w.var(bytes);
                }
                w.u32(envelopes.len() as u32);
                for bytes in &envelopes {
                    w.var(bytes);
                }
                let plain = Zeroizing::new(w.finish());
                if plain.len() > MAX_SYNC_BYTES {
                    return Err(CollectiveStoreError::SyncTooLarge);
                }
                let key = epoch_keys(unlocked, &collective_id, epoch)?
                    .pop()
                    .ok_or(CollectiveStoreError::EpochKeyMissing)?;
                let nonce: [u8; SYNC_NONCE_LEN] = random_array();
                let aad = sync_aad(&collective_id, epoch);
                let sealed = XChaCha20Poly1305::new(&Key::from(*key.as_bytes()))
                    .encrypt(
                        &XNonce::from(nonce),
                        AeadPayload {
                            msg: &plain,
                            aad: &aad,
                        },
                    )
                    .map_err(|_| CollectiveStoreError::Rejected("не вдалося зашифрувати пакет"))?;
                let mut out = Writer::with_capacity(sealed.len() + 64);
                out.fixed(&collective_id)
                    .u32(epoch)
                    .fixed(&nonce)
                    .fixed(&sealed);
                Ok((out.finish(), signed))
            })
            .await?;
        let updated = unix_text(now_unix);
        for (table_id, record) in &signed {
            sqlx::query(
                "UPDATE collective_tables SET record = ?, updated_at = ?
                 WHERE profile_id = ? AND collective_id = ? AND table_id = ? AND record IS NULL",
            )
            .bind(record.as_slice())
            .bind(&updated)
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(table_id.as_slice())
            .execute(&self.pool)
            .await?;
        }
        Ok(SyncText {
            text: format!("{SYNC_PREFIX}{}", URL_SAFE_NO_PAD.encode(&bytes)),
            records: summary.0,
            tables: summary.1,
            changes: summary.2,
        })
    }

    /// Приймання пакета оновлення. Нове дописується одним SQL-записом; що не пройшло
    /// перевірку — відкидається.
    pub async fn sync_import(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        text: &str,
        now_unix: i64,
    ) -> Result<SyncOutcome> {
        let bytes = decode_sync(text)?;
        let invalid = |_| CollectiveStoreError::InvalidText;
        let mut r = Reader::new(&bytes);
        let collective_id: CollectiveId = r.fixed().map_err(invalid)?;
        let epoch = r.u32().map_err(invalid)?;
        let nonce: [u8; SYNC_NONCE_LEN] = r.fixed().map_err(invalid)?;
        let sealed = r.rest().to_vec();
        let (found, _) = self
            .find_collective(profile_id, &fingerprint(&collective_id))
            .await?;
        if found != collective_id {
            return Err(CollectiveStoreError::CollectiveNotFound);
        }
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        if membership.bound_member(&me.member_id).is_none() {
            return Err(CollectiveStoreError::NotAMember);
        }
        let before = membership.latest_seq();
        let tables = self.tables(profile_id, &collective_id).await?;
        let my_id = me.member_id;
        let (membership, upserts, rights, columns, envelope_list, keys, rejected_parts) = self
            .with_secrets(profile_id, password, move |unlocked, _, _| {
                let mut membership = membership;
                let keys = epoch_keys(unlocked, &collective_id, membership.current_epoch())?;
                let key = keys
                    .get(epoch as usize)
                    .ok_or(CollectiveStoreError::EpochKeyMissing)?;
                let plain = Zeroizing::new(
                    XChaCha20Poly1305::new(&Key::from(*key.as_bytes()))
                        .decrypt(
                            &XNonce::from(nonce),
                            AeadPayload {
                                msg: &sealed,
                                aad: &sync_aad(&collective_id, epoch),
                            },
                        )
                        .map_err(|_| CollectiveStoreError::InvalidText)?,
                );
                let mut r = Reader::new(&plain);
                let inner: CollectiveId = r.fixed().map_err(invalid)?;
                if inner != collective_id {
                    return Err(CollectiveStoreError::InvalidText);
                }
                let records = read_list(&mut r, 1 << 20)?;
                let table_list = read_list(&mut r, 4096)?;
                let envelope_list = read_list(&mut r, 1 << 20)?;
                r.finish().map_err(invalid)?;

                // Журнал складу: увесь префікс з першого запису; розбіжність — відмова цілком.
                for (i, bytes) in records.iter().enumerate() {
                    let record = MembershipRecord::from_bytes(bytes).map_err(rejected)?;
                    membership
                        .apply(i as u64 + 1, record)
                        .map_err(|reason| match reason {
                            crate::collective::Reason::IntegrityViolation => {
                                CollectiveStoreError::JournalDiverged
                            }
                            other => rejected(other),
                        })?;
                }

                let mut rejected_parts = 0usize;
                // Права й стовпці: відомі таблиці плюс прийняті записи.
                let (mut rights, mut columns) = rules(&tables);
                let mut upserts: Vec<TableUpsert> = Vec::new();
                for bytes in &table_list {
                    let Ok(record) = TableRecord::from_bytes(bytes) else {
                        rejected_parts += 1;
                        continue;
                    };
                    let verified = membership
                        .bound_member(&record.owner)
                        .map(|owner| record.verify(owner.public(), &collective_id));
                    if verified != Some(Ok(())) {
                        rejected_parts += 1;
                        continue;
                    }
                    let existing = tables
                        .iter()
                        .find(|t| t.attestation.table_id == record.table_id);
                    if let Some(table) = existing {
                        if table.attestation.owner != record.owner {
                            rejected_parts += 1;
                            continue;
                        }
                        // Свою таблицю вузол власника знає сам; старіший запис не замінює новіший.
                        let stored_at = table
                            .record
                            .as_deref()
                            .and_then(|b| TableRecord::from_bytes(b).ok())
                            .map(|known| known.issued_at);
                        if table.attestation.owner == my_id
                            || stored_at.is_some_and(|at| at >= record.issued_at)
                        {
                            continue;
                        }
                    }
                    rights.retain(|(id, _, _)| id != &record.table_id);
                    rights.push((record.table_id, record.owner, record.writers.clone()));
                    columns.retain(|(id, _)| id != &record.table_id);
                    columns.push((record.table_id, record.columns.clone()));
                    upserts.push(TableUpsert {
                        record,
                        bytes: bytes.clone(),
                    });
                }

                Ok((
                    membership,
                    upserts,
                    rights,
                    columns,
                    envelope_list,
                    keys,
                    rejected_parts,
                ))
            })
            .await?;

        let now = unix_text(now_unix);
        let after = membership.latest_seq();
        // Адреса «мені» — до транзакції (у ній зайняте єдине з'єднання сховища).
        let my_scope = member_scope(&collective_id, &self.me(profile_id).await?.member_id);
        let mut tx = self.pool.begin().await?;
        if after > before {
            append_records(
                &mut tx,
                profile_id,
                &collective_id,
                &membership,
                before + 1,
                after,
                &now,
            )
            .await?;
        }
        for upsert in &upserts {
            let record = &upsert.record;
            let class =
                TableClass::from_code(record.class).ok_or(CollectiveStoreError::InvalidChoice)?;
            sqlx::query(
                "INSERT INTO collective_tables (profile_id, collective_id, table_id, title, owner,
                     class, class_confirmed_by, purpose, purpose_confirmed_by, updated_at, columns,
                     record)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (profile_id, collective_id, table_id) DO UPDATE SET
                     title = excluded.title, class = excluded.class,
                     class_confirmed_by = excluded.class_confirmed_by, purpose = excluded.purpose,
                     purpose_confirmed_by = excluded.purpose_confirmed_by,
                     updated_at = excluded.updated_at, columns = excluded.columns,
                     record = excluded.record",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(record.table_id.as_slice())
            .bind(&record.title)
            .bind(record.owner.as_slice())
            .bind(class_text(class))
            .bind(record.owner.as_slice())
            .bind(purpose_text(purpose_from_code(record.purpose)))
            .bind(record.owner.as_slice())
            .bind(&now)
            .bind(columns_json(&record.columns))
            .bind(upsert.bytes.as_slice())
            .execute(&mut *tx)
            .await?;
        }
        if after > before || !upserts.is_empty() {
            // Новий журнал або таблиці: пропущене ретранслятором може тепер пройти перевірку.
            Self::rewind_relay(&mut tx, profile_id, &collective_id).await?;
        }
        let accepted = self
            .accept_envelopes(
                &mut tx,
                profile_id,
                collective_id,
                membership,
                (rights, columns),
                keys,
                envelope_list,
                my_scope,
                now_unix,
            )
            .await?;
        tx.commit().await?;
        Ok(SyncOutcome {
            collective: fingerprint(&collective_id),
            new_records: (after - before) as usize,
            tables: upserts.len(),
            new_changes: accepted.fresh.len(),
            known_changes: accepted.known.len(),
            // У пакеті відкладених не буває корисно розрізняти: що не прийнято — відхилено.
            rejected: rejected_parts + accepted.rejected + accepted.pending.len(),
        })
    }

    /// Перевірити конверти й записати нові (`INSERT OR IGNORE` у `collective_table_ops`) у
    /// транзакції `tx`. Спільне для пакета оновлення й ретранслятора. Перевірка — у
    /// окремому потоці (підписи й розшифрування не тримають рушій).
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn accept_envelopes(
        &self,
        tx: &mut Transaction<'_, Sqlite>,
        profile_id: &str,
        collective_id: CollectiveId,
        membership: InMemoryMembership,
        (rights, columns): (Rights, Columns),
        keys: Vec<EpochKey>,
        envelopes: Vec<Vec<u8>>,
        my_scope: [u8; ID_LEN],
        now_unix: i64,
    ) -> Result<Accepted> {
        let known: HashSet<Vec<u8>> = sqlx::query_scalar(
            "SELECT envelope_id FROM collective_table_ops WHERE profile_id = ? AND collective_id = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .fetch_all(&mut **tx)
        .await?
        .into_iter()
        .collect();
        let Verified {
            fresh,
            seen: known,
            pending,
            rejected,
        } = tokio::task::spawn_blocking(move || {
            verify_envelopes(
                &collective_id,
                &membership,
                &rights,
                &columns,
                &keys,
                &known,
                &envelopes,
                &my_scope,
            )
        })
        .await
        .map_err(|error| CollectiveStoreError::Io(error.to_string()))?;
        // Дані EasyFLY запечатані кожному одержувачу окремо: чужий конверт цієї таблиці (з
        // пакета оновлення чи підроблений) не зберігаємо — його не мав би бачити ніхто, крім
        // адресата (рішення власника 05.12.2026, AGENTS.md).
        let easyfly = crate::collective::send_gate::easyfly_updates_table_id(&collective_id);
        let before = fresh.len();
        let fresh: Vec<_> = fresh
            .into_iter()
            .filter(|(_, table_id, bytes)| {
                *table_id != easyfly
                    || Envelope::from_bytes(bytes)
                        .is_ok_and(|envelope| envelope.header.recipient_scope == my_scope)
            })
            .collect();
        let rejected = rejected + (before - fresh.len());
        let now = unix_text(now_unix);
        for (envelope_id, table_id, bytes) in &fresh {
            sqlx::query(
                "INSERT OR IGNORE INTO collective_table_ops
                     (profile_id, collective_id, table_id, envelope_id, envelope, recorded_at)
                 VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(table_id.as_slice())
            .bind(envelope_id.as_slice())
            .bind(bytes.as_slice())
            .bind(&now)
            .execute(&mut **tx)
            .await?;
        }
        Ok(Accepted {
            fresh: fresh.into_iter().map(|(id, _, _)| id).collect(),
            known,
            pending,
            rejected,
        })
    }
}
