# Вбудований сервер EasyWAR для колективів — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** користувач не вводить адрес і ключів: засновник вмикає один перемикач, учасники
отримують обмін через сервер самі.

**Architecture:** вузол отримує відкритий режим `RELAY_COLLECTIVES = "*"`; клієнт має вбудовані
адресу й відбиток вузла (Rust-константи) і два нові шляхи поверх наявних `relay_connect` /
`relay_sync`: «увімкнути вбудований» (засновник) і «автоперевірка під час дії учасника».

**Tech Stack:** Rust (collective-core, src-tauri, relay-worker на workers-rs 0.9), SQLite-міграції,
vanilla JS (`src/workspace/collectives/`), node --test.

**Spec:** `docs/superpowers/specs/2026-12-05-collective-cloudflare-relay-design.md`, розділ
«Доповнення 05.12.2026: сервер EasyWAR вшито в застосунок».

## Global Constraints

- Вбудована адреса `https://easywar-relay.easywar.workers.dev`, відбиток ключа вузла `SUVUQT5A62` —
  лише Rust-константи; JS не може задати іншу адресу для вбудованого шляху.
- Відкритий режим вузла: значення `RELAY_COLLECTIVES` рівно `*` (після trim). Засновник — учасник
  першого запису `Join` (`founder()` у `relay_node.rs`), перший журнал приймається лише від нього.
- Формати `EWINV1/EWJOIN1/EWKEYS1/EWSYNC1` і протокол `/v1/relay/*` не змінюються.
- Без фонових опитувань: мережевий запит лише під час дії користувача (перемикач, вступ, «Оновити
  таблицю», «Синхронізувати»).
- Автоматичне ввімкнення в учасника — лише якщо для колективу немає рядка `collective_relays` і
  учасник не вимикав ретранслятор сам; `not-hosted` → нічого не змінюється й нічого не показується
  як помилка.
- Вимкнення користувачем запам'ятовується (sticky), автоперевірка після нього не виконується.
- На ретранслятор — лише шифротекст і поля К4, без імен (як і раніше). `PeerWan`/`Base44` для D —
  відмова; `/v1/pair/*` — за `wan_transport_accepted = false`.
- Українська мова; синтетичні дані; без облікових даних Cloudflare в репозиторії.
- `cargo fmt --all --check`, `cargo clippy --locked --all-targets --all-features -D warnings`,
  `cargo test --locked --workspace`, wasm-збірки, `npm run test:unit`, `npm run build`.
- Коміти «Модуль: що зроблено» з рядками `Co-Authored-By`/`Claude-Session` сесії.

## Review Focus

1. Учасник вступив раніше, ніж засновник увімкнув сервер → автоперевірка дає `not-hosted`, нічого
   не зберігається; після ввімкнення засновником наступне «Оновити таблицю» вмикає ретранслятор.
2. Учасник вимкнув сервер → наступні дії не вмикають його знову.
3. Вбудований вузол повернув інший відбиток, ніж `SUVUQT5A62` → відмова з поясненням, нічого не
   зберігається (захист від підміни адреси/DNS).
4. Мережа недоступна під час автоперевірки → дія учасника (вступ, імпорт пакета, збирання таблиці)
   все одно завершується; помилка автоперевірки не показується як збій дії.
5. Відкритий режим: сторонній (не засновник) не може першим принести журнал колективу.

---

### Task 1: Відкритий режим вузла

**Files:** `src-tauri/crates/collective-core/src/relay_node.rs` (список дозволених → режим «усі»
або «список»), `relay-worker/src/config.rs`, `relay-worker/src/lib.rs` (Worker не фільтрує за
списком у відкритому режимі), `src-tauri/src/pair_relay.rs` / CLI `--relay-server`, якщо там
розбирається список; `docs/RELAY_CLOUDFLARE.md`, `relay-worker/README.md`.

**Interfaces — Produces:** `enum HostedPolicy { Any, Listed(Vec<HostedCollective>) }` (або
еквівалент), `HostedPolicy::parse(text)`: `*` → `Any`, інакше рядки як зараз, порожньо → `Listed(vec![])`.

- [ ] Тести (обидва сховища, спільні тести вузла): `open_mode_accepts_any_founder_journal`;
  `open_mode_still_refuses_non_founder_first_journal` (`not-founder`); `parse("*")`, `parse(" * ")`,
  `parse("*,ABCDE-FGHIJ/…")` → помилка (зірочку не змішують зі списком). Worker: `listed`/відкритий
  режим не відсікає колектив до Durable Object.
- [ ] Реалізація, RED→GREEN, fmt/clippy/test, wasm-збірки collective-core і relay-worker.
- [ ] Docs: відкритий режим і прийнятий ризик у `RELAY_CLOUDFLARE.md`.
- [ ] Commit `Колективи: відкритий режим ретранслятора («*»)`, push.

### Task 2: Вбудований сервер у клієнті (Rust)

**Files:** `src-tauri/src/collective_sync/relay.rs`, нова міграція
`src-tauri/migrations/0026_collective_relay_origin.sql` (+ `database.rs`, тест міграції,
`docs/DATABASE.md`, `migrations/README.md`), `src-tauri/src/lib.rs` (команди), `build.rs`,
`capabilities/office-editor.json`, `src/workspace/workspace-host.js`.

**Interfaces — Consumes:** `relay_probe`, `relay_connect`, `relay_sync`, `relay_disable`,
`relay_status` (наявні). **Produces:**
- `const BUILTIN_RELAY_URL: &str = "https://easywar-relay.easywar.workers.dev";`
  `const BUILTIN_RELAY_FINGERPRINT: &str = "SUVUQT5A62";`
- `relay_enable_builtin(profile_id, collective, password, now) -> Result<RelaySyncOutcome>`:
  probe вбудованого → відбиток ≠ константи → помилка «Сервер EasyWAR відповів іншим ключем —
  обмін не ввімкнено»; інакше connect (origin `user`) + `relay_sync`.
- `relay_auto_check(profile_id, collective, password, now) -> Result<RelayAutoOutcome>`, де
  `RelayAutoOutcome = Skipped | NotHosted | Enabled(RelaySyncOutcome)`: нічого не робить, якщо є
  рядок або sticky-вимкнення; інакше перевіряє вузол (probe + підписаний fetch/sync) і при успіху
  зберігає рядок з origin `founder`. Будь-яка мережна помилка → `Ok(Skipped)` (не помилка дії).
- Міграція 0026: колонка `origin TEXT NOT NULL DEFAULT 'user' CHECK (origin IN ('user','founder'))`
  у `collective_relays` і таблиця/колонка sticky-вимкнення (`collective_relay_optout(profile_id,
  collective, at)` або еквівалент); `relay_disable` записує opt-out, `relay_enable_builtin` і
  ручне підключення його знімають.
- `RelayStatus` отримує `builtin: bool` (адреса = вбудована) і `origin`.
- Tauri: `collective_relay_enable_builtin`, `collective_relay_auto_check`; `host.collectives.*`.
  *(Примітка після виконання: команду `collective_relay_auto_check` прибрано — автоперевірку виконує
  Rust на шляхах дій учасника, JS її не викликає.)*
- Автоперевірка викликається з Rust-шляхів дій учасника: після успішного вступу за `EWKEYS1` і в
  командах «Оновити таблицю»/`sync_import`-потоці, які вже мають пароль (обери точку з найменшою
  зміною; JS лише показує результат).

- [ ] Тести (локальний тестовий вузол, як у наявних тестах `relay.rs`): enable_builtin із
  правильним/хибним відбитком (вбудовану адресу в тестах підміняє тестова точка входу, напр.
  `relay_enable_at(url, fingerprint, …)`, а публічна функція — тонка обгортка з константами);
  auto_check: not-hosted → нічого; hosted → рядок origin `founder`; є opt-out → Skipped без
  мережі; мережа недоступна → Skipped, дія завершується; Review Focus 1–4.
- [ ] Міграція + тест міграції; fmt/clippy/test.
- [ ] Commit `Колективи: вбудований сервер EasyWAR у клієнті`, push.

### Task 3: Вікно «Колективи» — один перемикач

**Files:** `src/workspace/collectives/app.js`, `secure-core.js`, `collectives.css`,
`tests/collectives-relay.test.mjs` (+ інші текстові контракти, які зачепить), `docs/USER_GUIDE.md`,
`docs/UNIFIED_FRONTEND.md` за потреби.

- [ ] Засновник: перемикач «Обмін через сервер EasyWAR» + рядок «На сервер іде лише зашифроване,
  без імен; зберігається до 7 днів»; увімкнення питає пароль (як «Синхронізувати») і викликає
  `relayEnableBuiltin`; вимкнення — `relayDisable`. Учасник: той самий перемикач; при origin
  `founder` — «Обмін через сервер: увімкнено засновником». Помилки — українським текстом
  (`relaySyncText`), сирих кодів у UI немає.
- [ ] Наявні поля адреси, «Перевірити», «Рядок для учасників», вставка `EWRELAY1.` — у згорнутому
  `<details>` «Для розробників».
- [ ] Тести логіки (`secure-core`) і текстових контрактів; скриншот вікна (скіл `run-easywar`).
- [ ] USER_GUIDE: розділ ретранслятора спрощено до перемикача; технічне — у «Для розробників»;
  речення, що накопичена раніше черга теж піде через сервер.
- [ ] Commit `Колективи: один перемикач «Обмін через сервер EasyWAR»`, push.

### Task 4: Правила, розгортання, підсумкові перевірки

**Files:** `AGENTS.md` (рішення власника 05.12.2026: вбудований сервер EasyWAR, вмикає засновник
одним перемикачем, учасники — автоматично під час власних дій), `docs/COLLECTIVES_PLAN.md`,
`docs/adr/collective-store-forward.md`, `docs/BACKLOG.md`; `node script/assistant_index.mjs`.

- [ ] Docs. Повний прогін (Global Constraints). Commit `Колективи: правила й документація вбудованого
  сервера`, push. Розгортання Worker з `RELAY_COLLECTIVES:"*"` і перевірка `relay_smoke` виконує
  контролер, не виконавець.
