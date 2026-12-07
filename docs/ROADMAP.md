# EasyWAR roadmap

## Наступний етап після 2.3.2 (чернетка, 06.12.2026)

Стан на 06.12.2026: `main` 4ffc228, v2.3.2 опублікований (теги в обох репозиторіях, нотатки
`releases/v2.3.2.md`); міграції до 0028, наступна вільна — 0029; відкриті PR: #290 (easyWIKI
окремим пакетом), #279 (відеоаватар КОМБАТ). Активні гілки без PR: `claude/e8-c2-crypto-engine`
(easyBASE), `claude/design-pe6yf6` (EasyFLY → колектив), `claude/project-thread-uldxoi`
(лаунчер), `claude/project-thread-0gvr7p` (порядок дашбордів). Ніде не перевірено: справжнє вікно
macOS/Windows після #306–#312, міграція 0023→0028 на копії бази, автооновлення 2.3.1→2.3.2.

### А. Робити зараз, рішення власника не потрібне

1. **Стабілізація 2.3.2 → 2.3.3.** Після великих злиттів (#306 інтерфейс, #309 EasyFLY,
   #310 easyBASE) пройти сценарії ПС, РВ, «Таблиці», «Колективи», EasyFLY у `vite preview`
   (скіл `run-easywar`) і зібрати хвіст дефектів в одну гілку; регенерувати індекс помічника;
   довести `USER_GUIDE.md` і `UNIFIED_FRONTEND.md` до коду (easyBASE, «Таблиці», «Оновлення
   EasyFLY»). Випуск 2.3.3 — лише з дозволу власника.
2. **Ланцюжок міграцій у тестах.** Тест, що проганяє 0001→0028 на синтетичній базі з даними
   кожного етапу (сьогодні перевіряються окремі міграції). Знімає найбільший «не перевірено».
3. **Залежності.** Прибрати невикористані `spake2`, `x25519-dalek`, `ed25519-dalek` з ядра
   (беклог, розділ «Продукт»); перевірити, чи закривається RUSTSEC-2026-0620 без ignore в
   `.cargo/audit.toml`; `npm audit` без відкритих high.
4. **Документація дрейфу.** `ROADMAP.md` розділ 0.6 (Signal) і `docs/SIGNAL_INTAKE.md` позначити
   «заморожено до рішення» (див. В.1); `AGENTS.md` — абзац про шар DIMAP (P2-24) підготувати
   текстом у PR, застосування — власник.
5. **Довести гілки без PR до стану «злито або закрито».** `uldxoi` (лаунчер) і `0gvr7p`
   (дашборди) — підготувати PR, коли власник скаже; решта — у В.3.

### Б. Чекає рішення власника

| Питання | Що потрібно | Чому зараз |
|---|---|---|
| **#290 easyWIKI окремим zip** | «Зливай» | Повертає інсталятор до ~760 МБ / ~380 МБ (P2-22); інакше 2.3.3 знову 1 ГБ. |
| **#279 відеоаватар КОМБАТ** | «Зливай» або «закрий» | Гілка Cursor, висить з листопада. |
| **CSP головного вікна (P2-25)** | Чи прибирати `'unsafe-inline'`; це рефакторинг inline-скриптів `air.html`/`rocket.html` (великий обсяг) | До рішення LAN-приймач колективів лишається заблокованим (JE-21). |
| **WAN / ретранслятор колективів** | Гейт JE-WAN-GO: security review PASS, SEC-005, fail-closed, квота Worker, перевірка pairing; реальний `wrangler deploy`; після нього — відкликати токен Cloudflare | Код у `main`, обмін між двома справжніми ПК не перевірявся. |
| **Конструктор дашбордів** | Порядок черги: картки метрик ПС як блоки каталогу → cross-filter → lazy loading → «Глибина» на всіх дашбордах | Бачення власника: ПС і РВ — еталон, новий користувач збирає дашборд із готових шматків. Кожен блок — окреме «так». |
| **Телефони EasyFLY** | Android: секрет `ANDROID_DEBUG_KEYSTORE_B64` → стабільний підпис APK; iOS: Apple Developer акаунт для TestFlight; перевірка на справжніх телефонах | Обидва застосунки є, жоден не тримали в руках. |
| **Підпис збірок** | Apple Developer ID + нотаризація, Windows Authenticode | Відкрито з 1.0; Gatekeeper/SmartScreen лякають користувачів. |
| **Профілі** | P2-11 відновлення при забутому паролі; P2-10 шифрування таблиць ключем із пароля | Сьогодні забутий пароль = втрата таблиць профілю. |
| **Excel-форми / easyBASE на Windows** | Перевірка в справжньому Excel із відкритим файлом (sharing violation, `~$`) | Код у `main` (#288, #310), перевірено лише на Linux. |

#### Відповіді власника 07.12.2026

| Пункт | Рішення | Стан |
|---|---|---|
| #290 easyWIKI | «Зливай» | Злито 07.12 (3d6910d). |
| #279 КОМБАТ | Відкласти | Не чіпаємо. |
| CSP (P2-25) | «Вже реалізували» | Злито, не перевірено: `'unsafe-inline'` у головному вікні лишається. |
| WAN | «Вже реалізували» | Злито, не перевірено: гейт вимкнений, обмін ПК↔ПК не перевірявся. |
| Конструктор дашбордів | Перевірити блоки | 26 шаблонів малюються (браузер, синтетичні дані); виправлено обрізані підписи смуг і невидиму кнопку «Каталог модулів» (гілка `claude/dashboard-blocks-check`). |
| Телефони, підпис збірок | Власник не знає | Відкладено. |
| Профілі P2-11 | Робити | Гілка `claude/profile-password-recovery`: крок «Код відновлення» в реєстрації, пропозиція після входу, «Зберегти у файл» (нова команда `save_recovery_code`, дозвіл власника). Пошта / Google — відмовились (потребує серверу й депонування ключа). |
| easyBASE на Windows | Власник перевіряє сам | Інструкція не потрібна. |

### В. Свідомо закрити або викинути

1. **Signal.** Власник 19.10.2026: «непотрібно». Окрема гілка: прибрати адаптер, сесію, UI,
   тести, `SIGNAL_INTAKE.md`, пункти P2-4, P2-15, P3-5, P3-7 — після «так». Мінус ~15 % Rust-коду
   і один зовнішній процес.
2. **Base44 як сховище даних.** EasyFLY і колективи пішли офлайн + ретранслятор; `BASE44_SANDBOX.md`
   і `plans/easyfly-base44.md` позначити «закрито», sandbox лишити як є.
3. **Гілки.** ~85 гілок `claude/*`, `codex/*`, `cursor/*`, `circleci-project-setup` злиті squash
   і лише «відстають»; список на видалення — окремим файлом у PR, видалення — власник.
4. **Чернетки релізів 0.8.0/0.9.0** в `easywar-releases` (P1-6) — видалити.
5. **Вкладка «Файли»** (прихована з #286): або прибрати код сховища `.ewf`, або повернути вкладку.
   Рішення власника.
6. **Застарілі документи**: `HANDOFF_tiles-core.md`, `J3_DASHBOARD_MODULE_CONTEXT.md`, `docs/codex/` —
   перенести в `docs/archive/` або видалити.

### Порядок

1. Зараз: А.1–А.3 в одній гілці; злиття #290 (Б, перший рядок).
2. Після «так»: В.1 Signal, В.3 гілки, А.4.
3. Далі по одному блоку: конструктор дашбордів (Б) ↔ перевірка easyBASE на Windows (Б).
4. Потім: WAN-гейт, телефони, підпис збірок — кожне окремим рішенням і окремою ниткою.

---

## 0.5 — Desktop foundation

**Goal:** establish the canonical desktop application.

- [x] Tauri 2 project scaffold
- [x] preserve current HTML/CSS/JS UI as first frontend
- [x] Rust application core scaffold
- [x] SQLite plugin / schema / migrations
- [x] repository layer
- [x] settings store
- [x] audit log
- [x] import path for current EasyWAR/XLSX workflow
- [x] macOS build/run path
- [x] Windows-ready project structure
- [x] synthetic desktop-shell smoke test

**Exit condition:** application opens as a desktop app, local database initializes, existing intake logic can be exercised without real data.

## 0.6 — Signal intake

- [ ] signal-cli local adapter
  - [x] local-only daemon endpoint and deny-by-default policy
  - [x] explicit read-only HTTP loopback discovery of local accounts and groups
  - [ ] live daemon connector
    - [x] bounded SSE framing and manual-receive notification decoder (synthetic only)
    - [x] bounded event-stream connection and subscribe/unsubscribe lifecycle (synthetic loopback)
    - [x] fail-closed allowlist-gated provenance capture bridge (synthetic only)
    - [x] desktop-managed bounded receive session with explicit Start/Stop (synthetic loopback)
    - [ ] acceptance of the receive session with an installed real signal-cli
- [ ] linked-account setup UX
  - [x] short-lived local QR workflow with synthetic `startLink` / `finishLink` coverage
  - [ ] acceptance with an installed real signal-cli and primary phone
- [ ] account/group discovery
  - [x] user-triggered HTTP multi-account discovery (no receive or persistence)
- [ ] allowlist
  - [x] exact sender and group match policy; deny by default
  - [x] validated local settings persistence
  - [x] local allowlist management UI (intake remains disabled)
- [x] explicit disconnected/no-intake state in desktop UI
- [ ] Signal Inbox
  - [x] synthetic status transitions with a reviewer identifier
  - [x] clearly labelled synthetic-only UI preview (no persistence)
  - [x] read-only provenance-backed local list and Ukrainian empty state (synthetic tests only)
  - [x] explicit persisted-message bridge to the legacy parser for manual review without auto-append
  - [x] persist parser output and explicit `PARSED` → `NEEDS_REVIEW` transition
  - [x] persist explicit reviewer-bound `APPROVED` / `REJECTED` decisions
  - [x] persist bounded field-level manual corrections and corrected revision snapshots
- [x] status model: NEW / PARSED / NEEDS_REVIEW / APPROVED / REJECTED
- [x] import message into intake parser
- [x] commands: /help, /status, /ping, /queue, /last
- [x] no automatic approval by default

## 0.7 — XLSX compatibility

- [x] reject ambiguous duplicate required headers (synthetic regression)
- [x] import current `Зведена`
  - [x] user-selected, read-only desktop compatibility preflight
  - [x] explicit user-selected atomic SQLite staging with idempotent retry
- [x] export compatible XLSX
- [x] preserve legacy field mapping
  - [x] verify all 15 serialized names against legacy CORE with synthetic records
- [x] exact parsed-payload duplicate detection with immutable provenance links
- [x] reference workbook support
- [x] regression comparison against legacy parser
  - [x] match nine synthetic XLSX date cases across legacy CORE and Rust

## 0.8 — Analytics

- [x] dashboard model from SQLite
- [x] period filters (direct `from`/`to`, inclusive bounds, global date/quality context)
- [x] effectiveness calculations
- [x] aircraft / munitions / unit breakdowns
- [x] data-quality view
- [x] map abstraction (provider-neutral readiness, no geometry)
- [x] export views (structured aggregate contract; no file writer or UI wiring)

Примітка: SQLite-якість позначає порожній текст координат; непорожній текст,
який не розпізнає клієнтський `parsePoints`, лишається відомою розбіжністю з XLSX.

## 0.9 — Roles and templates

- [x] local profiles
- [x] role-based workspace templates
- [x] position-specific empty database/template generation
- [x] backup / restore
  - [x] user-selected, non-overwriting local SQLite backup with integrity check
  - [x] read-only compatibility preflight for a selected backup
  - [x] non-overwriting, revalidated staging primitive
  - [x] synthetic-tested offline swap and interrupted-swap rollback primitive
  - [x] in-app restore with preflight and controlled restart
- [x] update/migration UX (local verified schema/app status and pre-update backup guidance; no network updater)

## 1.0 — Production release

- [x] stable migration path
- [ ] signed macOS build
- [ ] notarization
- [ ] Windows installer
- [x] release checklist
- [x] recovery/backup guide
- [x] user documentation

## 1.1 — Presentations

Деталі: `docs/PRESENTATIONS.md`.

Звірено з кодом 21.10.2026 (`docs/PRESENTATIONS.md`, `src/presentation-*.js`).

- [x] deck model і рушій висновків (детермінований, без LLM)
- [x] PPTX-рендерер: титул, тиждень, місяць, весь період (тиждень і місяць — 7 і 30 діб), також PDF
- [x] профіль УДШВ; ПВК виключено з цієї цілі рішенням власника
- [x] локальне збереження через системний діалог, кнопка в дашбордах УДШВ, ПС і РВ
- [x] візуальна перевірка через LibreOffice (лише dev, `script/preview_presentation.mjs`)

Нові етапи ведуться не тут: [`MODULES_ROADMAP.md`](MODULES_ROADMAP.md) (модулі, E0–E8) і
[`plans/2026-10-21-easywar-codex-roadmap.md`](plans/2026-10-21-easywar-codex-roadmap.md) (зведений маршрут).
