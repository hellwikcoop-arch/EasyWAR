//! Обмін колективу в локальній мережі: один захід для одного колективу (рішення власника
//! 07.12.2026, опис — `collective_lan.rs`). Свої конверти — у власний вузол, чужі — з вузлів
//! сусідів тим самим шляхом перевірки, що й через сервер EasyWAR.

use std::sync::{Arc, Mutex};

use super::relay::{
    join_error, journal_for_relay, outbox_envelopes, remove_from_outbox, Session, Tally,
    RELAY_EXPIRY_MARGIN_SECONDS,
};
use super::*;
use crate::collective::envelope::Envelope;
use crate::collective::relay::RELAY_MAX_TTL_SECONDS;
use crate::collective::relay_auth::{JournalRequest, PutRequest};
use crate::collective::relay_node::RelayNode;
use crate::collective::store::FileNodeStore;
use crate::collective_lan::{beacon_key, LanPeer};
use crate::pair_relay::RelayClient;

/// Вузол обміну в застосунку учасника.
pub type LanNode = Arc<Mutex<RelayNode<FileNodeStore>>>;

/// Секрети колективу для заходів у локальній мережі: читаються паролем один раз на епоху.
pub struct LanSecrets {
    pub epoch: u32,
    device_secret: Zeroizing<[u8; KEY_LEN]>,
    keys: Vec<Zeroizing<[u8; KEY_LEN]>>,
}

impl LanSecrets {
    /// Ключі міток маяка для всіх відомих епох (остання — та, якою маяк підписується).
    pub fn beacon_keys(&self, collective_id: &CollectiveId) -> Vec<[u8; KEY_LEN]> {
        self.keys
            .iter()
            .map(|key| beacon_key(key, collective_id))
            .collect()
    }
}

/// Підсумок заходу: скільки конвертів лягло у власний вузол, скільки нових прийшло від
/// сусідів, скільки з черги доставлено локально і зі скількома сусідами вдалось обмінятися.
#[derive(Clone, Copy, Debug, Default, Eq, PartialEq)]
pub struct LanRound {
    pub published: usize,
    pub received: usize,
    pub delivered: usize,
    pub peers: usize,
}

/// Стан локальної мережі для інтерфейсу.
#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LanStatus {
    /// Чи триває обмін у цьому сеансі (пароль уже вводили).
    pub active: bool,
    /// Скільки застосунків учасників колективу зараз поруч.
    pub nearby: usize,
    /// Відбитки учасників, чиї застосунки щойно зверталися до вузла цього комп'ютера: про них
    /// точно відомо, що вони поруч. Може бути менше за `nearby` (системний брандмауер не
    /// пускає вхідні з'єднання — тоді сусідів видно, але не видно, хто вони).
    pub nearby_members: Vec<String>,
}

/// Учасники журналу (усі `Join`).
fn bound_members(collective_id: &CollectiveId, membership: &InMemoryMembership) -> Vec<MemberId> {
    membership
        .records()
        .iter()
        .filter_map(|record| match record {
            MembershipRecord::Join(binding) => binding
                .verify(collective_id)
                .ok()
                .map(|bound| bound.member_id()),
            _ => None,
        })
        .collect()
}

impl CollectiveStore {
    /// Колективи профілю (для фонового обміну).
    pub async fn lan_collectives(&self, profile_id: &str) -> Vec<CollectiveId> {
        let mut ids: Vec<CollectiveId> = self
            .known_collective_ids(profile_id)
            .await
            .map(|ids| ids.into_iter().collect())
            .unwrap_or_default();
        ids.sort_unstable();
        ids
    }

    /// Поточна епоха колективу (дешево: лише журнал із бази).
    pub async fn lan_epoch(&self, profile_id: &str, collective_id: &CollectiveId) -> Result<u32> {
        let (membership, _) = self.load_journal(profile_id, collective_id).await?;
        Ok(membership.current_epoch())
    }

    /// Прочитати паролем ключ пристрою й ключі епох колективу.
    pub async fn lan_secrets(
        &self,
        profile_id: &str,
        password: Zeroizing<String>,
        collective_id: CollectiveId,
    ) -> Result<LanSecrets> {
        let epoch = self.lan_epoch(profile_id, &collective_id).await?;
        let (device_secret, keys) = self
            .with_secrets(profile_id, password, move |unlocked, _, device| {
                Ok((
                    device.secret(),
                    epoch_keys(unlocked, &collective_id, epoch)?,
                ))
            })
            .await?;
        Ok(LanSecrets {
            epoch,
            device_secret: Zeroizing::new(*device_secret),
            keys: keys
                .iter()
                .map(|key| Zeroizing::new(*key.as_bytes()))
                .collect(),
        })
    }

    /// Стан локальної мережі колективу для інтерфейсу.
    pub async fn lan_status(
        &self,
        profile_id: &str,
        session: u64,
        collective: &str,
        now_unix: i64,
    ) -> Result<LanStatus> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        let nearby_members = bound_members(&collective_id, &membership)
            .into_iter()
            .filter(|member| {
                *member != me.member_id && self.lan.member_nearby(&collective_id, member, now_unix)
            })
            .map(|member| crate::collective::fingerprint(&member))
            .collect();
        Ok(LanStatus {
            active: self.lan.held(profile_id, session).is_some(),
            nearby: self.lan.nearby(&collective_id, now_unix),
            nearby_members,
        })
    }

    /// Один захід обміну в локальній мережі. Помилка одного сусіда не зупиняє решту.
    pub async fn lan_round(
        &self,
        profile_id: &str,
        collective_id: CollectiveId,
        secrets: &LanSecrets,
        node: &LanNode,
        peers: &[LanPeer],
        now: i64,
    ) -> Result<LanRound> {
        let me = self.me(profile_id).await?;
        let (membership, _) = self.load_journal(profile_id, &collective_id).await?;
        if membership.bound_member(&me.member_id).is_none() {
            return Err(CollectiveStoreError::NotAMember);
        }
        let device = || DeviceIdentity::from_secret(&secrets.device_secret);
        let mut round = LanRound::default();

        // Власний вузол обслуговує колектив за журналом, який цей застосунок уже перевірив.
        let journal = journal_for_relay(&membership);
        let hosted = {
            let (node, journal) = (node.clone(), journal.clone());
            tokio::task::spawn_blocking(move || {
                node.lock()
                    .map(|mut node| node.host_verified(collective_id, journal).is_ok())
                    .unwrap_or(false)
            })
            .await
            .map_err(join_error)?
        };

        let members = bound_members(&collective_id, &membership);
        if hosted {
            let mut scopes = vec![COLLECTIVE_SCOPE];
            scopes.extend(
                members
                    .iter()
                    .map(|member| member_scope(&collective_id, member)),
            );
            let outbox = self.outbox_path(profile_id, &collective_id);
            let _outbox = self.outbox_lock.lock().await;
            let queued = {
                let path = outbox.clone();
                tokio::task::spawn_blocking(move || outbox_envelopes(path, scopes, now))
                    .await
                    .map_err(join_error)??
            };
            let expires_at = now + RELAY_MAX_TTL_SECONDS - RELAY_EXPIRY_MARGIN_SECONDS;
            for envelope in queued {
                let Ok(parsed) = Envelope::from_bytes(&envelope) else {
                    continue;
                };
                let id = parsed.header.envelope_id;
                if self.lan.put_at(&id).is_none() {
                    let request = PutRequest::sign(
                        &collective_id,
                        me.member_id,
                        &device(),
                        envelope.clone(),
                        expires_at,
                        now,
                    );
                    let body = [collective_id.as_slice(), &request.to_bytes()].concat();
                    let node = node.clone();
                    let stored = tokio::task::spawn_blocking(move || {
                        node.lock()
                            .map(|mut node| node.handle("put", &body, now).is_ok())
                            .unwrap_or(false)
                    })
                    .await
                    .map_err(join_error)?;
                    if !stored {
                        continue;
                    }
                    self.lan.note_put(id, now);
                    round.published += 1;
                }
                // Доставлено локально: адресат підтвердив, або всі інші учасники дочитали
                // «усіх» на нашому вузлі вже після того, як конверт туди ліг.
                let put_at = self.lan.put_at(&id).unwrap_or(now);
                let delivered = if parsed.header.recipient_scope == COLLECTIVE_SCOPE {
                    let others: Vec<&MemberId> = members
                        .iter()
                        .filter(|member| **member != me.member_id)
                        .collect();
                    !others.is_empty()
                        && others.iter().all(|member| {
                            self.lan
                                .fetched_at(&collective_id, member)
                                .is_some_and(|at| at > put_at)
                        })
                } else {
                    self.lan.acked(&id)
                };
                if delivered {
                    let path = outbox.clone();
                    tokio::task::spawn_blocking(move || remove_from_outbox(path, envelope, now))
                        .await
                        .map_err(join_error)??;
                    round.delivered += 1;
                }
            }
        }

        // Забрати з вузлів сусідів: свій адресат (з підтвердженням) і «усіх».
        let keys: Vec<EpochKey> = secrets
            .keys
            .iter()
            .map(|key| EpochKey::from_bytes(**key))
            .collect();
        let mine = member_scope(&collective_id, &me.member_id);
        for peer in peers {
            let Ok(client) = RelayClient::new_lan(peer.addr, collective_id) else {
                continue;
            };
            // Вузол за цією адресою має назвати той самий ключ, що й у підписаному маяку.
            if !matches!(client.node_key().await, Ok(key) if key == peer.node_key) {
                continue;
            }
            let request = JournalRequest::sign(
                &collective_id,
                me.member_id,
                &device(),
                journal.clone(),
                now,
            );
            if client.journal(&request).await.is_err() {
                continue;
            }
            let session = Session {
                client,
                collective_id,
                member_id: me.member_id,
                device: device(),
                node_key: peer.node_key,
                now,
                track_retries: false,
            };
            let mut cursors = self
                .lan_cursors(profile_id, &collective_id, &peer.node_key)
                .await?;
            let mut tally = Tally::default();
            let mut reached = true;
            for (scope, ack) in [(mine, true), (COLLECTIVE_SCOPE, false)] {
                let cursor = if ack { &mut cursors.0 } else { &mut cursors.1 };
                if self
                    .relay_pull(profile_id, &session, &keys, scope, ack, cursor, &mut tally)
                    .await?
                    .is_some()
                {
                    reached = false;
                    break;
                }
            }
            round.received += tally.received;
            round.peers += usize::from(reached);
            let cursor = |value: u64| i64::try_from(value).unwrap_or(i64::MAX);
            sqlx::query(
                "INSERT INTO collective_lan_cursors
                     (profile_id, collective_id, node_key, cursor_member, cursor_collective,
                      last_seen_at)
                 VALUES (?, ?, ?, ?, ?, ?)
                 ON CONFLICT (profile_id, collective_id, node_key)
                 DO UPDATE SET cursor_member = excluded.cursor_member,
                     cursor_collective = excluded.cursor_collective,
                     last_seen_at = excluded.last_seen_at",
            )
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .bind(peer.node_key.as_slice())
            .bind(cursor(cursors.0))
            .bind(cursor(cursors.1))
            .bind(unix_text(now))
            .execute(&self.pool)
            .await?;
        }
        Ok(round)
    }

    async fn lan_cursors(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        node_key: &[u8; KEY_LEN],
    ) -> Result<(u64, u64)> {
        let row = sqlx::query(
            "SELECT cursor_member, cursor_collective FROM collective_lan_cursors
             WHERE profile_id = ? AND collective_id = ? AND node_key = ?",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(node_key.as_slice())
        .fetch_optional(&self.pool)
        .await?;
        let cursor = |value: i64| u64::try_from(value).unwrap_or(0);
        Ok(row
            .map(|row| (cursor(row.get(0)), cursor(row.get(1))))
            .unwrap_or((0, 0)))
    }
}
