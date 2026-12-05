//! Налаштування ретранслятора колективу (міграція 0024).
//!
//! Тут лише адреса вузла EasyWAR Relay і його закріплений ключ (`node_key`): ключ, яким вузол
//! підписує квитанції, довіряється не з відповіді вузла, а зі звірки відбитка. Засновник
//! називає адресу, програма бере ключ вузла (`relay_probe`) і показує відбиток; засновник
//! звіряє його з тим, що надрукував оператор, і лише тоді закріплює (`relay_connect`).
//! Решта учасників отримує текст `EWRELAY1.` (адреса й ключ) і закріплює його без мережі
//! (`relay_join`). Передачі даних тут немає — це Завдання 6.

use super::*;
use crate::pair_relay::RelayClient;

const RELAY_PREFIX: &str = "EWRELAY1.";
/// Найдовша адреса вузла.
const MAX_RELAY_URL_BYTES: usize = 512;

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
        self.store_relay(profile_id, &collective_id, url, &key)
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
                self.store_relay(profile_id, &collective_id, &url, &key)
                    .await?
            }
        }
        self.relay_status_at(profile_id, collective, now_unix())
            .await?
            .ok_or(CollectiveStoreError::Rejected(RELAY_NOT_SET))
    }

    pub async fn relay_disable(&self, profile_id: &str, collective: &str) -> Result<()> {
        let (collective_id, _) = self.find_collective(profile_id, collective).await?;
        sqlx::query("DELETE FROM collective_relays WHERE profile_id = ? AND collective_id = ?")
            .bind(profile_id)
            .bind(collective_id.as_slice())
            .execute(&self.pool)
            .await?;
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
            "SELECT url, node_key, last_sync_at, last_code FROM collective_relays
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
        Ok(Some(RelayStatus {
            url: row.get(0),
            node_fingerprint: fingerprint(&key),
            last_sync_at: row.get(2),
            last_code: row.get(3),
            outbox: self.outbox_len(profile_id, &collective_id, now).await?,
        }))
    }

    /// Зберегти або замінити налаштування; новий вузол — нові курсори й порожній журнал обміну.
    async fn store_relay(
        &self,
        profile_id: &str,
        collective_id: &CollectiveId,
        url: &str,
        key: &[u8; KEY_LEN],
    ) -> Result<()> {
        sqlx::query(
            "INSERT INTO collective_relays (profile_id, collective_id, url, node_key)
             VALUES (?, ?, ?, ?)
             ON CONFLICT (profile_id, collective_id) DO UPDATE SET
                 url = excluded.url, node_key = excluded.node_key,
                 cursor_member = 0, cursor_collective = 0,
                 last_sync_at = NULL, last_code = NULL",
        )
        .bind(profile_id)
        .bind(collective_id.as_slice())
        .bind(url)
        .bind(key.as_slice())
        .execute(&self.pool)
        .await?;
        Ok(())
    }

    async fn load_relay(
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
    use crate::collective::relay_node::{HostedCollective, RelayNode};
    use crate::database::{
        COLLECTIVES_SQL, COLLECTIVE_RELAY_SQL, COLLECTIVE_SYNC_SQL, COLLECTIVE_TABLE_DATA_SQL,
        LOCAL_PROFILES_SQL,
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
                "last_code"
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
}
