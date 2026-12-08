# EasyWAR Relay — Cloudflare Worker

Той самий вузол EasyWAR Relay, що й `easywar --relay-server`, зібраний у WebAssembly для
Cloudflare Workers. Логіка вузла — `collective-core` (`RelayNode`); тут лише вхід HTTP,
Durable Object на колектив і сховище SQLite (`src/sql_store.rs`).

Розгортання для власника — [`docs/RELAY_CLOUDFLARE.md`](../docs/RELAY_CLOUDFLARE.md).

## Будова

- `POST /v1/relay/node` (порожнє тіло) — відкритий ключ вузла із секрету `RELAY_NODE_KEY`.
- `POST /v1/relay/{journal,put,fetch,ack}` — перші 16 байтів тіла (колектив) →
  `idFromName(hex(колектив))` → Durable Object `RelayCollective` → `RelayNode::handle`.
  Колектив поза `RELAY_COLLECTIVES` отримує `404 not-hosted` ще у Worker. Значення `*` —
  відкритий режим: Worker не фільтрує, перший журнал приймається лише від засновника
  (див. `docs/RELAY_CLOUDFLARE.md`, «Відкритий режим»). Ризик: будь-хто, хто знає
  ідентифікатор колективу, може першим зареєструвати його; вміст лишається зашифрованим.
- Помилка — статус 4xx/5xx (`NodeDenied::http_status`) і код (`NodeDenied::code`) у тілі,
  як у `src-tauri/src/pair_relay.rs`. Інші шляхи — `404`.
- `POST /v1/pair/<дія>` (`open`, `join`, `post`, `take`, `close`) — сервер зустрічі для вступу
  до колективу за кодом (рішення власника 07.12.2026). Один Durable Object `RelayPair`, стан лише в
  пам'яті, межі `RendezvousLimits::worker()`, `open`/`join` обмежені за адресою клієнта
  (`config::PairLimiter`). Протокол — `collective_core::rendezvous::handle_request`. Див.
  `docs/RELAY_CLOUDFLARE.md`, «Вступ за кодом».
- Таблиці Durable Object: `journal`, `mailbox`, `meta` (див. заголовок `src/sql_store.rs`).
- SQL API Durable Object синхронний, тож `NodeStore`/`MailboxStore` реалізовані прямо;
  запит обробляється без `await` між читанням і записом — Durable Object фіксує його однією
  транзакцією.

## Версії (перевірено 05.12.2026)

| Що | Версія |
|---|---|
| `worker` (workers-rs) | 0.9.0 (SQLite Durable Objects: `state.storage().sql()`, без окремої фічі) |
| `wasm-bindgen` | 0.2.130 (має збігатися з тією, що завантажує `worker-build`) |
| `worker-build` | 0.9.0 (`cargo install worker-build --version 0.9.0 --locked`) |
| `wrangler` | 4.171.0 (`npx wrangler@4.171.0 …`) |
| Rust | stable, ціль `wasm32-unknown-unknown` |

## Команди

```bash
cargo fmt --all --manifest-path relay-worker/Cargo.toml --check
cargo clippy --locked --manifest-path relay-worker/Cargo.toml --target wasm32-unknown-unknown -- -D warnings
cargo test --locked --manifest-path relay-worker/Cargo.toml        # сховище на хості через rusqlite
cargo build --locked --manifest-path relay-worker/Cargo.toml --target wasm32-unknown-unknown --release
cd relay-worker && worker-build --release                           # build/index.js + build/index_bg.wasm
```

Розмір після `worker-build --release` (05.12.2026): `index_bg.wasm` 487 446 байтів
(≈ 176 КБ у gzip), `index.js` ≈ 27 КБ.

## Локальна перевірка

```bash
# секрет — лише в тимчасовій теці, не в репозиторії
cargo run --manifest-path src-tauri/Cargo.toml --example relay_node_key > "$TMP/node_key.txt"
KEY=$(grep RELAY_NODE_KEY "$TMP/node_key.txt" | cut -d= -f2)
HOSTED=$(cargo run -q --manifest-path src-tauri/Cargo.toml --example relay_smoke -- --print-hosted)
cd relay-worker
npx wrangler@4.171.0 dev --port 8787 --ip 127.0.0.1 --persist-to "$TMP/wrangler-state" \
  --var RELAY_NODE_KEY:$KEY --var RELAY_COLLECTIVES:$HOSTED
# в іншому терміналі
cargo run --manifest-path src-tauri/Cargo.toml --example relay_smoke -- http://127.0.0.1:8787   # → OK
```

`.dev.vars`, `build/`, `target/`, `node_modules/` і `.wrangler/` у `.gitignore`.
