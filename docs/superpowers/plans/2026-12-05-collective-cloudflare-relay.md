# Колективи: ретранслятор на Cloudflare — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** конверти колективу йдуть між учасниками через ретранслятор на Cloudflare (Worker +
Durable Objects) з тим самим протоколом `/v1/relay/*` і тією самою Rust-логікою вузла.

**Architecture:** логіка колективів виноситься з крейта Tauri в крейт `collective-core`
(збирається і для `wasm32`). Сховище вузла й черги стає трейтом із трьома реалізаціями: файли
(`--relay-server`, локальна черга), пам'ять (тести), SQLite Durable Object (Worker). Клієнт
отримує транспорт `Relay`, налаштування ретранслятора на колектив і команду «Синхронізувати»:
`journal` → `put` черги → `fetch` → перевірка `replay::receive` → `ack`.

**Tech Stack:** Rust 1.90 (Tauri 2, sqlx/SQLite, reqwest), `workers-rs` + `worker-build`,
`wrangler`, Vite/JS (вікно «Колективи»), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-collective-cloudflare-relay-design.md`

## Global Constraints

- Протокол `POST /v1/relay/<node|journal|put|fetch|ack>`, тіло `колектив (16) ‖ підписаний запит` — без змін формату.
- Квота на колектив ≤ 100 МБ (`MAX_CAPACITY_BYTES`); конверт ≤ `MAX_ENVELOPE_BYTES` (1 МіБ).
- Строк зберігання на вузлі — 7 днів: `RELAY_MAX_TTL_SECONDS = 604_800` (замінює 24 год).
- Локальна черга відправки без строку.
- Доповідь учасника адресується власнику таблиці (`member_scope(collective, owner)`); зміни самого власника — усьому колективу (`COLLECTIVE_SCOPE`).
- `Transport::Relay` дозволений для класів A–D лише з адресою й закріпленим ключем вузла, заданими користувачем для колективу; `PeerWan` і `Base44` для D — як і раніше відмова.
- Клієнт сервера зустрічі (`/v1/pair/*`) лишається за `wan_transport_accepted = false`.
- Безкоштовний план Cloudflare: лише Durable Objects із SQLite; ≤ 5 ГБ на обліковий запис; 100 000 запитів/добу; ≈ 10 мс CPU на виклик Worker.
- Українська мова інтерфейсу; лише синтетичні дані; жодних ключів чи облікових даних Cloudflare в репозиторії.
- `cargo fmt --check`, `cargo clippy --locked --all-targets --all-features -D warnings`, `cargo test --locked`, `npm run test:unit`, `npm run build`.
- Коміти українською «Модуль: що зроблено» з рядками `Co-Authored-By`/`Claude-Session` з налаштувань сесії.

## Review Focus

1. Ключ вузла змінився (Worker розгорнуто з новим секретом) → синхронізація відмовляє з поясненням «ключ ретранслятора змінився», черга не чіпається (Task 6).
2. Обрив мережі чи ліміт Cloudflare посеред вивантаження → передані з перевіреною квитанцією видалені з черги, решта лишилась; повтор не дублює (`AlreadyStored`) (Task 6).
3. Отримано конверт від учасника, якого ще немає в журналі отримувача → не зберігається, не підтверджується (`ack`), рахується як відхилений і лишається на вузлі до наступного разу (Task 6).
4. Учасник синхронізується раніше, ніж засновник підключив колектив (`NotHosted`) → текст «Командир ще не підключив колектив до ретранслятора», нічого не втрачено (Task 6).
5. Годинник комп'ютера розходиться з вузлом більш ніж на `FRESHNESS_SECONDS` (300 с) → зрозумілий текст «перевірте час на комп'ютері», черга ціла (Task 6).

---

### Task 1: Крейт `collective-core` у робочому просторі Cargo

**Files:**
- Modify: `src-tauri/Cargo.toml` (додати `[workspace] members = [".", "crates/collective-core"]`, `default-members` — обидва; залежність `collective-core = { path = "crates/collective-core" }`)
- Create: `src-tauri/crates/collective-core/Cargo.toml`, `src-tauri/crates/collective-core/src/lib.rs`
- Move (git mv): `src-tauri/src/collective/{codec,envelope,epoch,identity,invite,pairing,relay,relay_auth,relay_node,rendezvous,replay,send_gate,table_record,vectors}.rs` і вміст `mod.rs`, крім `secret_store`
- Modify: `src-tauri/src/collective/mod.rs` → `pub use collective_core::*; pub mod secret_store;`
- Move: `fingerprint` і `base32` з `src-tauri/src/collective_store.rs` у `collective-core` (`collective_core::fingerprint`), у `collective_store.rs` — реекспорт
- Modify: `.github/workflows/desktop-build.yml` (додати крок `cargo build --locked --manifest-path src-tauri/crates/collective-core/Cargo.toml --target wasm32-unknown-unknown --no-default-features`)

**Interfaces:**
- Produces: крейт `collective_core` з тими самими модулями й шляхами (`collective_core::relay_node::RelayNode` тощо); усі `crate::collective::…` у крейті Tauri працюють без змін. Фіча `fs` (за замовчуванням увімкнена) вмикає `fs2`, `tempfile` і файлові реалізації; без неї крейт збирається для `wasm32-unknown-unknown`.
- `OsRng` береться з `rand_core` (через `getrandom`); для `wasm32` — фіча `getrandom` для JS-середовища (назву фічі звірити з версією `getrandom` у `Cargo.lock`, Context7).

- [ ] **Step 1:** Зафіксувати базу: `cargo test --locked --manifest-path src-tauri/Cargo.toml 2>&1 | tail -3` → запам'ятати кількість тестів N.
- [ ] **Step 2:** Створити крейт, перенести модулі `git mv`, виправити `use crate::collective::` → `use crate::` усередині крейта, `crate::collective_store::fingerprint` → `crate::fingerprint`.
- [ ] **Step 3:** Run: `cargo test --manifest-path src-tauri/Cargo.toml` (оновить `Cargo.lock`, лише нові записи крейта). Expected: PASS, сумарно ті самі N тестів (частина — у `collective-core`).
- [ ] **Step 4:** Run: `rustup target add wasm32-unknown-unknown && cargo build --manifest-path src-tauri/crates/collective-core/Cargo.toml --target wasm32-unknown-unknown --no-default-features`. Expected: збірка без помилок (файлові частини під `#[cfg(feature = "fs")]`).
- [ ] **Step 5:** `cargo fmt --check`, `cargo clippy --locked --all-targets --all-features -- -D warnings` (обидва крейти) → чисто.
- [ ] **Step 6:** Commit `Колективи: ядро в окремому крейті collective-core (збірка для wasm32)`.

### Task 2: Сховище вузла й черги як трейти; строк 7 днів; черга без строку

**Files:**
- Modify: `src-tauri/crates/collective-core/src/relay.rs`, `relay_auth.rs`, `relay_node.rs`
- Create: `src-tauri/crates/collective-core/src/store.rs`
- Test: у тих самих файлах (`#[cfg(test)]`), спільні тести через макрос/узагальнену функцію для двох сховищ

**Interfaces:**
- Produces (`store.rs`):

```rust
pub struct StoredEntry { pub seq: u64, pub expires_at: i64, pub scope: [u8; ID_LEN],
    pub id: [u8; ID_LEN], pub digest: [u8; KEY_LEN], pub bytes: Vec<u8> }

pub trait MailboxStore {
    fn next_seq(&self) -> Result<u64, MailboxError>;
    fn find_live(&self, scope: [u8; ID_LEN], id: [u8; ID_LEN], now: i64)
        -> Result<Option<(u64, [u8; KEY_LEN])>, MailboxError>;
    fn live_usage(&self, now: i64) -> Result<(usize, usize), MailboxError>; // (записів, байтів)
    fn insert(&mut self, entry: StoredEntry) -> Result<(), MailboxError>;    // seq = next_seq, атомарно
    fn delete(&mut self, seq: u64) -> Result<(), MailboxError>;
    fn page(&self, scope: [u8; ID_LEN], after: u64, limit: usize, now: i64)
        -> Result<Page, MailboxError>;
    fn purge_expired(&mut self, now: i64) -> Result<(), MailboxError>;
}

pub trait NodeStore {
    type Mailbox: MailboxStore;
    fn node_secret(&mut self) -> Result<[u8; KEY_LEN], String>;           // створює один раз
    fn journals(&self) -> Result<Vec<(CollectiveId, Vec<Vec<u8>>)>, String>;
    fn write_journal(&mut self, id: &CollectiveId, records: &[Vec<u8>]) -> Result<(), NodeDenied>;
    fn mailbox(&mut self, id: &CollectiveId, limits: MailboxLimits) -> Result<Self::Mailbox, NodeDenied>;
}

pub struct MailboxLimits { pub capacity_bytes: usize, pub max_ttl_seconds: Option<i64> }
pub const RELAY_MAX_TTL_SECONDS: i64 = 7 * 24 * 60 * 60;
```

- `Mailbox<S: MailboxStore>` — логіка `put/remove/fetch` з `OfflineMailbox` над трейтом; `pub type OfflineMailbox = Mailbox<FileMailboxStore>` з тим самим `open(path, capacity)` і форматом файлу `EWRELAY1` (сумісність наявних черг). `OfflineMailbox::open_unbounded(path, capacity)` — `max_ttl_seconds: None`, приймає `expires_at = i64::MAX`.
- `MemoryMailboxStore`, `MemoryNodeStore` — у пам'яті, для тестів і як зразок для Durable Object (не під `fs`).
- `RelayNode<S: NodeStore>`: `RelayNode::with_store(store: S, allowed: Vec<HostedCollective>, limits: MailboxLimits) -> Result<Self, String>`; `RelayNode::open(dir, allowed, capacity)` лишається як `RelayNode<FileNodeStore>` з `max_ttl_seconds: Some(RELAY_MAX_TTL_SECONDS)`.
- `AuthenticatedRelay<M: MailboxStore>` — над `Mailbox<M>`.
- Ruling у коді (коментар): кеш одноразових номерів лишається в пам'яті — усі дії ідемпотентні (`put` → `AlreadyStored`, `fetch` лише читає, `ack`/`journal` повторно безпечні), тож скидання кешу при вивантаженні Durable Object не дає нічого понад повтор.

- [ ] **Step 1: Failing tests.** `mailbox_accepts_seven_day_expiry_and_rejects_longer` (`put(.., now + RELAY_MAX_TTL_SECONDS, now)` → `Stored`; `+1` → `InvalidExpiry`); `unbounded_mailbox_keeps_entry_forever` (`expires_at = i64::MAX`, `fetch(.., now = i64::MAX - 1)` повертає конверт); `node_logic_is_the_same_on_memory_and_file_store` — наявні тести `relay_node`/`relay_auth` прогнати для `MemoryNodeStore` і `FileNodeStore` (узагальнена функція `fn scenario<S: NodeStore>(make: impl Fn() -> S)`); `file_mailbox_reads_snapshot_written_by_previous_format` (байти файлу з поточної версії — фікстура, згенерована тестом до рефакторингу).
- [ ] **Step 2:** Run `cargo test -p collective-core relay` → FAIL (немає `RELAY_MAX_TTL_SECONDS`, `MemoryNodeStore`).
- [ ] **Step 3:** Реалізувати трейти й узагальнення, як в Interfaces; файлова реалізація зберігає теперішню поведінку (знімок, `sync_all`, `persist`, блокування `.lock`).
- [ ] **Step 4:** Run `cargo test --manifest-path src-tauri/Cargo.toml` → PASS (усі наявні + нові); wasm-збірка з Task 1 Step 4 → OK.
- [ ] **Step 5:** fmt, clippy → чисто. Commit `Колективи: сховище вузла як трейт, строк на вузлі 7 днів`.

### Task 3: Worker на Cloudflare (`relay-worker/`)

**Files:**
- Create: `relay-worker/Cargo.toml` (окремий робочий простір, свій `Cargo.lock`; залежності `worker` (workers-rs, з фічею SQLite Durable Objects), `collective-core = { path = "../src-tauri/crates/collective-core", default-features = false }`), `relay-worker/src/lib.rs`, `relay-worker/src/sql_store.rs`, `relay-worker/wrangler.toml`, `relay-worker/README.md`
- Create: `src-tauri/examples/relay_node_key.rs` (генерує секрет і друкує `RELAY_NODE_KEY=<64 hex>` та відбиток `fingerprint(node_pub)`), `src-tauri/examples/relay_smoke.rs` (синтетичний засновник + учасник: `journal → put → fetch → ack` проти URL з аргументу, друкує `OK` або код відмови)
- Create: `docs/RELAY_CLOUDFLARE.md` (розгортання на безкоштовному плані: обліковий запис, `wrangler login`, `wrangler secret put RELAY_NODE_KEY`, змінна `RELAY_COLLECTIVES`, `wrangler deploy`, як додати колектив, як перевірити відбиток)
- Modify: `.github/workflows/desktop-build.yml` (крок `cargo build --locked --manifest-path relay-worker/Cargo.toml --target wasm32-unknown-unknown --release`)

**Interfaces:**
- Consumes: `RelayNode::with_store`, `NodeStore`, `MailboxStore`, `MailboxLimits`, `RELAY_MAX_TTL_SECONDS`, `HostedCollective::parse`, `NodeDenied::code` (Task 2).
- Worker `fetch`: лише `POST /v1/relay/<дія>`; `node` (порожнє тіло) відповідає відкритим ключем із секрету `RELAY_NODE_KEY` без Durable Object; решта — перші 16 байтів тіла → `idFromName(hex(колектив))` → Durable Object `RelayCollective`, що будує `RelayNode<SqlNodeStore>` з одним колективом (список — з `RELAY_COLLECTIVES`, рядки `XXXXX-XXXXX/YYYYY-YYYYY` через кому чи перенесення) і викликає `handle(action, body, now)`. Помилка → статус 4xx/5xx і тіло `NodeDenied::code()`, як у `pair_relay.rs`. `/v1/pair/*` та інше → 404.
- `SqlNodeStore`: таблиці `journal(seq INTEGER PRIMARY KEY, record BLOB)`, `mailbox(seq INTEGER PRIMARY KEY, expires_at INTEGER, scope BLOB, id BLOB, digest BLOB, bytes BLOB)`, `meta(key TEXT PRIMARY KEY, value BLOB)`; `node_secret` з env, не з таблиці. Якщо SQL API workers-rs асинхронний, а трейт синхронний — завантаження потрібних рядків до виклику `handle` і запис після; рішення записати в ledger як Ruling.
- `wrangler.toml`: `[[durable_objects.bindings]] name = "RELAY" class_name = "RelayCollective"`, `[[migrations]] tag = "v1" new_sqlite_classes = ["RelayCollective"]`, збірка `worker-build --release`.

- [ ] **Step 1:** Звірити з Context7 актуальний API `workers-rs` для Durable Objects зі SQLite (`state.storage().sql()`), версію і фічі; записати версії в `relay-worker/README.md`.
- [ ] **Step 2: Failing smoke.** Запустити локальний вузол: `cargo run --manifest-path src-tauri/Cargo.toml -- --relay-server 127.0.0.1:8790 --data $SCRATCH/relay --collective <відбитки з relay_smoke --print-hosted>`; `cargo run --example relay_smoke -- http://127.0.0.1:8790` → FAIL (прикладу ще немає).
- [ ] **Step 3:** Написати `relay_node_key.rs`, `relay_smoke.rs` (прапорець `--print-hosted` друкує рядок `RELAY_COLLECTIVES` для своїх синтетичних ідентичностей, детермінованих від фіксованого зерна). Smoke проти `--relay-server` → `OK`.
- [ ] **Step 4:** Написати Worker і `SqlNodeStore`. Run: `cargo build --manifest-path relay-worker/Cargo.toml --target wasm32-unknown-unknown --release` → OK; розмір `.wasm` після `worker-build` записати (ліміт скрипта безкоштовного плану).
- [ ] **Step 5:** Якщо `npx wrangler dev` працює в контейнері: `RELAY_NODE_KEY=… RELAY_COLLECTIVES=… npx wrangler dev --port 8787` і `relay_smoke -- http://127.0.0.1:8787` → `OK`. Якщо ні — записати в «не перевірено» з причиною. Ліміт ≈ 10 мс CPU локально не застосовується: записати час обробки `put` у логах `wrangler dev` як орієнтир, остаточна перевірка — після розгортання власником.
- [ ] **Step 6:** `docs/RELAY_CLOUDFLARE.md`. fmt/clippy для `relay-worker` (`--target wasm32-unknown-unknown`). Commit `Ретранслятор: Cloudflare Worker із Durable Objects (той самий вузол)`.

### Task 4: Транспорт `Relay` у воротах відправки

**Files:**
- Modify: `src-tauri/crates/collective-core/src/send_gate.rs`, `src-tauri/src/pair_relay.rs`, `src-tauri/src/collective_sync.rs` (`transport_text`/розбір `"relay"`)

**Interfaces:**
- Produces: `Transport::Relay`; `GatePolicy { wan_transport_accepted, base44_accepted, relay_accepted }`, `GatePolicy::CURRENT.relay_accepted = true` (коментар: рішення власника 05.12.2026 «1 вмикати»). `authorize`: `Relay` → `explicit_user_choice` обов'язковий (`SendDenied::RelayNotConfigured`, код `relay-not-configured`, текст «Ретранслятор для цього колективу не налаштовано»), далі `relay_accepted`; клас не блокує.
- `RelayClient::new(base, policy, collective_id)` перевіряє `policy.relay_accepted` (не `wan_transport_accepted`); `PairServer::new` — як і раніше `wan_transport_accepted`. Коментар модуля `pair_relay.rs` про огляд безпеки оновити посиланням на рішення власника.

- [ ] **Step 1: Failing tests.** `relay_allows_class_d_only_with_configured_relay` (D + `Relay` + `explicit_user_choice: true` → Ok; `false` → `RelayNotConfigured`); `class_d_still_denied_for_base44_and_peer_wan` (оновлений G09: усі транспорти перебрано, лише `Lan` і `Relay` допускають D); `relay_client_needs_relay_policy_not_wan` (`RelayClient::new("http://127.0.0.1:1", &GatePolicy::CURRENT, id)` → Ok; `PairServer::new` з `CURRENT` → `WanDisabled`).
- [ ] **Step 2:** Run → FAIL (немає варіанта). **Step 3:** реалізувати. **Step 4:** `cargo test` → PASS.
- [ ] **Step 5:** fmt/clippy. Commit `Колективи: транспорт Relay у воротах відправки (рішення власника 05.12.2026)`.

### Task 5: Налаштування ретранслятора колективу (міграція 0024)

**Files:**
- Create: `src-tauri/migrations/0024_collective_relay.sql`; реєстрація в `src-tauri/src/database.rs` поруч з `0023`
- Create: `src-tauri/src/collective_sync/relay.rs` (підмодуль, як `share.rs`)
- Modify: `docs/DATABASE.md`, `src-tauri/migrations/README.md`

**Interfaces:**
- Таблиця `collective_relays(profile_id TEXT, collective_id BLOB, url TEXT NOT NULL, node_key BLOB NOT NULL, cursor_member INTEGER NOT NULL DEFAULT 0, cursor_collective INTEGER NOT NULL DEFAULT 0, last_sync_at TEXT, last_code TEXT, PRIMARY KEY (profile_id, collective_id))`, каскад із колективом.
- Методи `CollectiveStore`:
  - `relay_probe(&self, url: &str) -> Result<RelayProbe>` — виклик `node`, повертає `{ url, node_fingerprint }` (засновник звіряє відбиток з тим, що надрукував `relay_node_key`).
  - `relay_connect(&self, profile_id, collective: &str, url: &str, node_fingerprint: &str) -> Result<RelayStatus>` — повторно бере `node`, порівнює відбиток (інакше `CollectiveStoreError::Rejected("відбиток ретранслятора не збігається")`), зберігає `node_key`.
  - `relay_share(&self, profile_id, collective) -> Result<String>` — текст `EWRELAY1.` + base64url(`var(url) ‖ node_key(32)`).
  - `relay_join(&self, profile_id, collective, text: &str) -> Result<RelayStatus>` — розбір `EWRELAY1.`, збереження без мережі.
  - `relay_disable(&self, profile_id, collective) -> Result<()>`; `relay_status(&self, profile_id, collective) -> Result<Option<RelayStatus>>`.
  - `RelayStatus { url, node_fingerprint, last_sync_at: Option<String>, last_code: Option<String>, outbox: usize }` (serde camelCase).

- [ ] **Step 1: Failing tests** (синтетика, локальний `serve` з `pair_relay` на loopback): `migration_0024_creates_relay_table` (тест міграції за зразком 0023); `connect_pins_node_key_and_rejects_wrong_fingerprint`; `share_and_join_round_trip` (засновник → `relay_share` → гість `relay_join` → однаковий `node_fingerprint`); `damaged_share_text_is_rejected`; `disable_removes_settings`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** реалізувати. **Step 4:** `cargo test` → PASS.
- [ ] **Step 5:** docs (`DATABASE.md`, `migrations/README.md`), fmt/clippy. Commit `Колективи: налаштування ретранслятора колективу (міграція 0024)`.

### Task 6: Адресат доповіді, черга без строку й синхронізація через ретранслятор

**Files:**
- Modify: `src-tauri/src/collective_sync.rs` (`seal_and_queue`, хеш наміру, `OUTBOX_TTL_SECONDS` прибрати, черга — `OfflineMailbox::open_unbounded`), `src-tauri/src/collective_sync/share.rs` (винести перевірку конвертів), `src-tauri/src/collective_sync/relay.rs`

**Interfaces:**
- Consumes: `RelayClient` (`journal/put/fetch/ack`), `PutRequest::sign`, `FetchRequest::sign`, `AckRequest::sign`, `JournalRequest::sign`, `StoredReceipt::verify`, `member_scope`, `COLLECTIVE_SCOPE`, `RELAY_MAX_TTL_SECONDS`, `Transport::Relay`, `relay_status` (Task 5).
- Адресат у `seal_and_queue`: `member_scope(&collective_id, &table.attestation.owner)`, якщо автор ≠ власник; інакше `COLLECTIVE_SCOPE`. Той самий адресат — у хеші наміру замість `COLLECTIVE_SCOPE`. Для `transport == Relay` `explicit_user_choice` = наявність запису в `collective_relays` (з бази, не з JS).
- `share.rs`: `async fn accept_envelopes(&self, tx, profile_id, collective_id, membership, tables, envelopes: Vec<Vec<u8>>) -> Result<Accepted>`, `Accepted { fresh: Vec<[u8; ID_LEN]>, known: Vec<[u8; ID_LEN]>, rejected: usize }` — та сама перевірка й `INSERT OR IGNORE`, що зараз у `sync_import`; `sync_import` переходить на неї.
- `relay_sync(&self, profile_id, password, collective: &str, now_unix: i64) -> Result<RelaySyncOutcome>`:
  1. `journal` з усіма записами журналу (підписаний пристроєм);
  2. кожен конверт локальної черги → `put(expires_at = now + RELAY_MAX_TTL_SECONDS - 60)` → `StoredReceipt::verify(node_key, …)` → лише тоді `remove` з черги; перша мережева відмова зупиняє вивантаження, решта лишається;
  3. `fetch` сторінками для `member_scope(me)` від `cursor_member` і для `COLLECTIVE_SCOPE` від `cursor_collective` → `accept_envelopes` → `ack` для `fresh`+`known` лише в особистому адресаті; курсори зберегти;
  4. `last_sync_at`, `last_code`.
- `RelaySyncOutcome { allowed: bool, code: &'static str, message: String, sent: usize, received: usize, rejected: usize, outbox: usize }`. Коди й тексти: `ok`; `not-configured`; `not-hosted` «Командир ще не підключив колектив до ретранслятора»; `node-key-changed` «Ключ ретранслятора змінився — звірте його з командиром»; `stale-clock` «Час на комп'ютері розходиться з ретранслятором — перевірте годинник»; `unreachable` «Ретранслятор недоступний — доповіді лишаються в черзі»; `limit` «Ретранслятор тимчасово відмовляє (ліміт) — спробуйте пізніше».

- [ ] **Step 1: Failing tests** (синтетика; вузол — `pair_relay::serve` + `RelayNode::open` на loopback, як у наявних тестах `pair_session`):
  - `guest_report_reaches_owner_through_relay` — гість «Доповісти» (transport `relay`) → `relay_sync` гостя (`sent == 1`, `outbox == 0`) → `relay_sync` власника (`received == 1`) → `read_table` власника містить зміну; повторний `relay_sync` власника → `received == 0` (видалено `ack`).
  - `report_scope_is_table_owner_and_owner_changes_go_to_everyone` — заголовок конверта: `recipient_scope == member_scope(owner)` для гостя, `COLLECTIVE_SCOPE` для власника.
  - `outbox_entry_survives_more_than_a_day_offline` — `report_confirm(now)`, далі `relay_status(now + 3 * 86_400).outbox == 1`.
  - Review Focus 1: `changed_node_key_stops_sync_and_keeps_queue` (вузол перезапущено з іншим ключем → `code == "node-key-changed"`, `outbox` без змін).
  - Review Focus 2: `partial_upload_removes_only_confirmed_envelopes` (вузол зупинено після першого `put` → `sent == 1`, `outbox == n - 1`; повтор після запуску → `sent == n - 1`, на вузлі без дублів).
  - Review Focus 3: `envelope_from_unknown_member_is_not_acked` (журнал отримувача без нового учасника → `rejected == 1`; після `sync_import` журналу наступний `relay_sync` → `received == 1`).
  - Review Focus 4: `member_before_founder_gets_not_hosted` (`code == "not-hosted"`, `outbox` без змін).
  - Review Focus 5: `skewed_clock_gets_stale_clock_code` (`now_unix` = час вузла + 600 → `code == "stale-clock"`).
  - Наявні тести `report_*`, `intent_*`, `sync_package_*` проходять (оновити очікування адресата, де перевірялось `COLLECTIVE_SCOPE`).
- [ ] **Step 2:** Run `cargo test collective_sync` → FAIL. **Step 3:** реалізувати. **Step 4:** `cargo test --manifest-path src-tauri/Cargo.toml` → PASS.
- [ ] **Step 5:** fmt/clippy. Commit `Колективи: доповіді через ретранслятор (адресат — власник таблиці, черга без строку)`.

### Task 7: Команди Tauri і вікно «Колективи»

**Files:**
- Modify: `src-tauri/src/lib.rs` (команди `collective_relay_probe`, `collective_relay_connect`, `collective_relay_share`, `collective_relay_join`, `collective_relay_disable`, `collective_relay_status`, `collective_relay_sync` — за зразком `collective_sync_import`, лише з головного вікна, пароль через `collective_password` там, де потрібні ключі), реєстрація в `invoke_handler`
- Modify: `src/workspace/workspace-host.js` (`host.collectives.relayProbe/relayConnect/relayShare/relayJoin/relayDisable/relayStatus/relaySync`)
- Modify: `src/workspace/collectives/secure-core.js` (чисті функції), `src/workspace/collectives/app.js`, `src/workspace/collectives/collectives.css`
- Test: `tests/collectives-relay.test.mjs` (новий), `tests/desktop-frontend.test.mjs` (текстові контракти, якщо торкаються сторінки)

**Interfaces:**
- `secure-core.js`: `relaySummary(status) -> { state: 'off'|'on', lines: string[] }` (адреса, «Останній обмін: dd.mm.yyyy hh:mm» або «ще не було», «У черзі: N»); `relaySyncText(outcome) -> string` («Надіслано N, отримано M» + відхилені, або `outcome.message`); `isRelayShareText(text) -> boolean` (префікс `EWRELAY1.`).
- Секція «Ретранслятор» у деталях колективу: вимкнено → засновник: поле «Адреса (https://…)» → «Перевірити» (показує відбиток) → «Підключити»; учасник: поле «Рядок ретранслятора від командира» → «Підключити». Увімкнено → `relaySummary`, кнопки «Синхронізувати», «Рядок для учасників» (засновник; копіювання), «Вимкнути» (підтвердження). Автоматичний `relaySync` при відкритті деталей колективу, якщо увімкнено (пароль — той самий запит, що для «Оновити таблицю»; якщо пароля в сесії немає — лише показ стану, без автосинхронізації). Вибір транспорту «Доповісти»: `relay`, коли увімкнено, інакше як зараз.
- Текст користувача — лише `textContent`.

- [ ] **Step 1: Failing tests** `tests/collectives-relay.test.mjs`: `relaySummary(null).state === 'off'`; для `{url:'https://r.example.workers.dev', lastSyncAt:'2026-12-05T10:15:00Z', outbox:2}` рядки містять адресу, «Останній обмін: 05.12.2026», «У черзі: 2»; `relaySyncText({allowed:true, sent:1, received:2, rejected:0})` → «Надіслано 1, отримано 2»; з `rejected:1` → додає «, відхилено 1»; `allowed:false` → `message`; `isRelayShareText('EWRELAY1.abc') === true`, `isRelayShareText('EWSYNC1.abc') === false`.
- [ ] **Step 2:** `node --test tests/collectives-relay.test.mjs` → FAIL. **Step 3:** реалізувати core, команди, host, UI. **Step 4:** `npm run test:unit` → PASS; `cargo test` → PASS.
- [ ] **Step 5:** Браузерна перевірка через скіл `run-easywar` (Tauri-команди підмінено, як там прийнято): секція «Ретранслятор» у станах «вимкнено/увімкнено», 390 і 1280 px. Commit `Колективи: ретранслятор у вікні «Колективи»`.

### Task 8: Документація й підсумкові перевірки

**Files:**
- Modify: `docs/USER_GUIDE.md` (розділ «Ретранслятор колективу»: що йде на Cloudflare — шифротекст, відбитки колективу/учасника/пристрою, розмір, час; куди — адреса, яку задав командир; строк 7 днів; як підключити, синхронізувати, вимкнути)
- Modify: `docs/COLLECTIVES_PLAN.md` (правило 7а: реалізовано, параметри; правило 7 і G09 — виняток `Relay`), `docs/adr/collective-store-forward.md` (зріз 05.12.2026: Cloudflare, 7 днів, адресат — власник таблиці), `docs/BACKLOG.md` (відмітити, якщо є пункт)
- Run: `node script/assistant_index.mjs` (індекс знань після зміни документації)

- [ ] **Step 1:** Оновити документи. **Step 2:** Повний прогін: `cargo fmt --check`, `cargo clippy --locked … -D warnings`, `cargo test --locked`, wasm-збірки (`collective-core`, `relay-worker`), `npm run test:unit`, `npm run build`, `node script/release_version.mjs` → усе зелене.
- [ ] **Step 3:** Commit `Колективи: документація ретранслятора на Cloudflare` і push.
