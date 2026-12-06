# EasyFLY «тепле світіння»: оболонка і ДАШБОРД — план реалізації

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** EasyFLY отримує теплу тему, меню ДАШБОРД · МІЙ · Польоти · Штурман · Ще і новий початковий екран «ДАШБОРД» на справжніх даних.

**Architecture:** Чиста логіка дашборда — `dashboard-core.js` (без DOM, тестується `node --test`), екран — `views/dashboard.js` за наявним контрактом `render(ctx) → HTMLElement`. Тема — заміна змінних `--ef-*` і нові правила в `easyfly.css`; меню — наявні `NAV_ITEMS`/`PHONE_NAV` у `fly-state.js` і `buildShell()` в `app.js`. «Мій позивний» — поле `unit.settings.mePersonId`, без зміни схеми файлу.

**Tech Stack:** ванільний JS (ES-модулі), Vite, `node --test`, Playwright (скіл `run-easywar`).

**Spec:** `docs/superpowers/specs/2026-12-05-easyfly-glow-shell-design.md`

## Global Constraints

- Інтерфейс лише українською; дані в тестах — синтетичні (`fly-demo.js`, `createEmpty()`).
- Жодних мережевих запитів: Manrope — локальні `.woff2` у `src/workspace/easyfly/fonts/` + `OFL.txt`; `package-lock.json` не чіпати.
- Правила `fly-core.js` не змінювати; наявні маршрути (`#/pilot/…`, `#/navigator/…`) працюють як раніше.
- Демо-дані ніколи не пишуться в профіль (наявна поведінка `app.js`).
- Контраст тексту ≥ 4.5:1, ціль натискання ≥ 44 px, `prefers-reduced-motion` вимикає переходи.
- Палітра: тло `#141414`, світіння `rgba(230,106,55,.52)`, акцент-градієнт `#e66a37 → #f89654`, текст на акценті `#1a0d06`, «скоро» `#fec38a`, прострочено `#f9623b`, капсула «чинний» `#eddbd8`, «немає» `#262422`, приглушений текст `rgba(255,255,255,.66)`, радіус карток 24 px.
- Невідоме значення показується як «—» (`DASH` з `fly-core.js`).
- Коміти українською «EasyFLY: що зроблено» з рядками `Co-Authored-By`/`Claude-Session`.

## Review Focus

- «Я» вказує на видаленого пілота → дашборд показує заклик обрати себе, не падає (тест у Task 1 і Task 2).
- Пілот без жодних записів строків → усі капсули «немає», дуга порожня, бейдж прихований, підпис «Строків ще не внесено» (Task 1).
- Найближчий строк уже прострочений → число — дні прострочки, підпис «днів прострочено», тон червоний (Task 1).
- ЛШ або борттехнік: груп «Дублі»/«Пар» для ролі немає → капсула «немає», не помилка (Task 1).
- Довгий позивний у чипі → обрізається трикрапкою, заголовок не переноситься (CSS у Task 4, текстовий контракт у Task 5).

---

### Task 1: Чиста логіка дашборда

**Files:**
- Create: `src/workspace/easyfly/dashboard-core.js`
- Test: `tests/easyfly-dashboard.test.mjs`

**Interfaces:**
- Consumes: `medicalState`, `article205State`, `ovpState`, `checkStates`, `lastFlightDate`, `formatDate`, `DASH`, `STATUS` (`fly-core.js`); `effectiveSettings`, `coreCtx`, `personItems` через `fly-core`, `CHECK_GROUPS`, `logbookView`, `shiftReport` (`fly-state.js`).
- Produces:
  - `DASH_CAPSULES` — frozen `[{key:'medical',label:'ВЛК'},{key:'article205',label:'205'},{key:'ovp',label:'ОВП'},{key:'instruments',label:'Дублі'},{key:'gmv',label:'ГМВ'},{key:'technique',label:'Пар'}]`.
  - `mePerson(data) → person|null` — особа з `data.unit.settings.mePersonId`, якщо вона існує.
  - `dashboardView(data, today) → { state: 'no-me'|'ok', me, chip, shift, nearest, arc, capsules, badge, stats }`, де
    - `me` `{id, callsign}`; `chip` `"<позивний> · <дд.мм.рррр>"`;
    - `shift` `{ title, sub }`: є зміна на `today` → `title:'Льотна зміна сьогодні'`, `sub:'<N> польотів · <год:хв>'` (з `shiftReport(...).summary.takeoffs/airtime`, правильна форма слова «політ/польоти/польотів»); інакше найближча майбутня `data.shifts` → `title:'Найближча зміна <дд.мм>'`, `sub:'запланована'`; інакше `title:'Льотних змін не заплановано'`, `sub:''`;
    - `nearest` `{ label, dueDate, daysLeft, status } | null` — мій строк із найменшим `daysLeft` (з `personItems(me, today, coreCtx(data))`);
    - `arc` `{ value: string, caption: string, detail: string, fraction: number 0..1, tone: 'soon'|'valid'|'overdue'|'none' }`: `daysLeft ≥ 0` → `value=String(daysLeft)`, `caption='дні до найближчої події'`, `detail='<label> · <дд.мм.рррр>'`, `fraction=min(daysLeft, soonDays)/soonDays`; прострочено → `value=String(-daysLeft)`, `caption='днів прострочено'`, `fraction=1`, `tone='overdue'`; немає → `value=DASH`, `caption='Строків ще не внесено'`, `detail=''`, `fraction=0`, `tone='none'`;
    - `capsules` `[{ key, label, status: 'valid'|'soon'|'overdue'|null, daysLeft: number|null }]` у порядку `DASH_CAPSULES`; для груп — найгірший статус і найменший `daysLeft` серед перевірок групи (`CHECK_GROUPS`);
    - `badge` `{ text, tone } | null`: є прострочені капсули → `'<N> ПРОСТРОЧЕНО'`/`'overdue'`; є «скоро» → `'<N> СКОРО'`/`'soon'`; є хоч одна з даними → `'ВСЕ ДОБРЕ'`/`'valid'`; жодної → `null`;
    - `stats` `{ monthAirtime, monthLabel: 'наліт за <місяць>', yearAirtime, yearLabel: 'наліт за <рррр> рік', lastFlight: '<дд.мм>' }` — з `logbookView(me, data, today)` і `lastFlightDate`; `null` → `DASH`.
  - При `state:'no-me'` решта полів `null`, `chip` — лише дата.

- [ ] **Step 1: Write the failing tests** у `tests/easyfly-dashboard.test.mjs` (демо: `createDemo()` + `data.unit.settings.mePersonId = 'p01'`, дата `DEMO_TODAY`):
  - `test('без «я» — стан no-me')`: `dashboardView(createEmpty(), DEMO_TODAY).state === 'no-me'`; те саме для `mePersonId: 'p999'`.
  - `test('капсули в порядку макета')`: `view.capsules.map(c => c.label)` дорівнює `['ВЛК','205','ОВП','Дублі','ГМВ','Пар']`; кожен `status` ∈ `['valid','soon','overdue',null]`.
  - `test('найближча подія — мінімальний daysLeft')`: `view.nearest.daysLeft === Math.min(...personItems(p01, DEMO_TODAY, coreCtx(data)).map(i => i.daysLeft))`; `view.arc.value === String(view.nearest.daysLeft)` (або дні прострочки, якщо від'ємне).
  - `test('прострочений строк')`: синтетичний пілот із ВЛК, що минула 10 днів тому → `arc.value === '10'`, `arc.caption === 'днів прострочено'`, `arc.tone === 'overdue'`, `badge.tone === 'overdue'`.
  - `test('пілот без записів')`: новий пілот через `addPerson` → усі `status === null`, `badge === null`, `arc.caption === 'Строків ще не внесено'`, `stats.yearAirtime === '—'`, `stats.lastFlight === '—'`.
  - `test('ЛШ: групи без перевірок — null')`: пілот з роллю `'ЛШ'` → капсула `instruments` має `status === null`.
  - `test('статистика')`: `stats.yearLabel === 'наліт за 2026 рік'`; `stats.monthAirtime === logbookView(p01, data, DEMO_TODAY).monthAirtime ?? '—'`.
  - `test('зміна сьогодні')`: у демо є зміна на `DEMO_TODAY` → `shift.title === 'Льотна зміна сьогодні'`, `shift.sub` містить `'11:40'`.
- [ ] **Step 2: Run** `node --test tests/easyfly-dashboard.test.mjs` — Expected: FAIL (модуля немає).
- [ ] **Step 3: Implement** `dashboard-core.js` за інтерфейсом вище (лише імпорти з `fly-core.js`/`fly-state.js`, без DOM).
- [ ] **Step 4: Run** `node --test tests/easyfly-dashboard.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `EasyFLY: логіка дашборда (dashboard-core) з тестами`.

### Task 2: «Мій позивний» у налаштуваннях

**Files:**
- Modify: `src/workspace/easyfly/fly-state.js` (`updateUnit`, `effectiveSettings`)
- Modify: `src/workspace/easyfly/views/settings.js`
- Modify: `src/workspace/easyfly/fly-demo.js` (`unit.settings.mePersonId: 'p01'`)
- Test: `tests/easyfly-app.test.mjs`

**Interfaces:**
- Produces: `updateUnit(data, { settings: { mePersonId } })` — рядок id наявної особи або `null`/`''` (видаляє поле); інший id → помилка `'Пілота не знайдено.'`. `effectiveSettings(data).mePersonId → string|null` (null, якщо особи вже немає).

- [ ] **Step 1: Write the failing tests**: `test('мій позивний: збереження, очищення, неіснуючий')` — `updateUnit(d, {settings:{mePersonId:'p02'}}).data.unit.settings.mePersonId === 'p02'`; `''` → поля немає; `'p999'` → `ok === false`; після `deletePerson(…'p02', {confirmed:true})` `effectiveSettings(...).mePersonId === null`; `validate(createDemo()).ok === true` і `createDemo().unit.settings.mePersonId === 'p01'`.
- [ ] **Step 2: Run** `node --test tests/easyfly-app.test.mjs` — Expected: FAIL на новому тесті.
- [ ] **Step 3: Implement** у `updateUnit` і `effectiveSettings`; у `views/settings.js` — `select` «Мій позивний» (перший варіант «Не обрано», далі позивні за алфавітом) у наявній формі, збереження тим самим `updateUnit`; у демо — `mePersonId: 'p01'`.
- [ ] **Step 4: Run** `node --test tests/easyfly-app.test.mjs tests/easyfly-core.test.mjs` — Expected: PASS (лічильники демо 4 / 11 / 71 не змінились).
- [ ] **Step 5: Commit** `EasyFLY: «Мій позивний» у налаштуваннях`.

### Task 3: Маршрут «Дашборд» і нове меню

**Files:**
- Modify: `src/workspace/easyfly/fly-state.js:25-84` (`NAV_ITEMS`, `PHONE_NAV`, `parseRoute`, `buildRoute`, `navFor`)
- Modify: `src/workspace/easyfly/app.js` (`VIEW_FILES`, `navButton`, `buildShell`, `markActive`)
- Test: `tests/easyfly-app.test.mjs:21-43`

**Interfaces:**
- Produces: `NAV_ITEMS[0] = { route: 'dashboard', label: 'Дашборд', short: 'ДАШБОРД', icon: 'zvedennia' }`; у `pilots` — `short: 'МІЙ'`, `chrono` — `short: 'Польоти'`, `navigator` — `short: 'Штурман'`. `PHONE_NAV = ['dashboard', 'pilots', 'chrono', 'navigator']`. Невідомий або порожній маршрут → `{ name: 'dashboard', params: {} }`; `buildRoute('невідомий') === '#/dashboard'`; `navFor(undefined) === 'dashboard'`. `VIEW_FILES.dashboard = 'dashboard'`.

- [ ] **Step 1: Update tests** у блоці маршрутів: порожній і невідомий hash → `'dashboard'`; `buildRoute('невідомий') === '#/dashboard'`; `NAV_ITEMS.map(i => i.label)` починається з `'Дашборд'`, далі незмінний наявний список; `PHONE_NAV` дорівнює `['dashboard','pilots','chrono','navigator']`; `PHONE_NAV.map(r => NAV_ITEMS.find(i => i.route === r).short)` дорівнює `['ДАШБОРД','МІЙ','Польоти','Штурман']`.
- [ ] **Step 2: Run** `node --test tests/easyfly-app.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** у `fly-state.js`; в `app.js` нижнє меню показує `short` без іконки (клас `ef-bnav-item`, `aria-current="page"` на активному), кнопка «Ще» — текст «Ще» без іконки; бічне меню — `label` з іконкою, як було. До появи Task 5 маршрут `dashboard` показує наявну заглушку «У розробці».
- [ ] **Step 4: Run** `node --test tests/easyfly-app.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `EasyFLY: маршрут «Дашборд» і меню ДАШБОРД/МІЙ/Польоти/Штурман/Ще`.

### Task 4: Тема «тепле світіння» і шрифт Manrope

**Files:**
- Create: `src/workspace/easyfly/fonts/manrope-{cyrillic,latin}-{300,400,500,600}-normal.woff2`, `src/workspace/easyfly/fonts/OFL.txt` (копії з `@fontsource/manrope` 5.x — `files/` і `LICENSE`)
- Modify: `src/workspace/easyfly/easyfly.css` (змінні `.ef-host`, `@font-face`, тло, картки, нижнє меню)
- Test: `tests/easyfly-nav-views.test.mjs` (текстові контракти CSS)

**Interfaces:**
- Produces: CSS-змінні (нові імена, якими користується Task 5): `--ef-glow`, `--ef-accent-grad`, `--ef-on-accent`, `--ef-cap-ok`, `--ef-cap-none`, `--ef-soon`, `--ef-bad`, `--ef-radius-card: 24px`; класи `ef-bottom-nav` (пілюля 48 px, активний — `--ef-accent-grad`).

- [ ] **Step 1: Write the failing test** `test('тема: локальний Manrope, тепла палітра, без мережевих шрифтів')`: `easyfly.css` містить `@font-face` з `font-family: "Manrope"` і `url('./fonts/manrope-cyrillic-500-normal.woff2')` (відносні шляхи для всіх 8 файлів), містить `#141414`, `#e66a37`, `#f89654`; не містить `fonts.googleapis` і `http`; кожен із 8 `.woff2` і `OFL.txt` існує на диску; `.ef-bottom-nav` має `min-height: 48px` або `height: 48px` у пунктів.
- [ ] **Step 2: Run** `node --test tests/easyfly-nav-views.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** тему: змінні з «Global Constraints», `font-family: 'Manrope', system-ui, sans-serif` і `font-feature-settings: 'tnum' 1, 'lnum' 1` на `.ef-host`; тло — радіальне світіння вгорі над `#141414`; у вузькій розкладці нижнє меню — панель `#141414` з радіусом `24px 24px 0 0`, пункти-пілюлі; `.ef-dash-chip` з `text-overflow: ellipsis`; переходи вимкнені під `prefers-reduced-motion`. Перевірити контраст основних пар (текст / тло, `--ef-muted` / `#141414`, `#1a0d06` / `#e66a37`) — кожна ≥ 4.5:1.
- [ ] **Step 4: Run** `node --test tests/easyfly-nav-views.test.mjs` і `npm run build` — Expected: PASS, у `dist/` є `.woff2`.
- [ ] **Step 5: Commit** `EasyFLY: тема «тепле світіння» і локальний шрифт Manrope`.

### Task 5: Екран «ДАШБОРД»

**Files:**
- Create: `src/workspace/easyfly/views/dashboard.js`
- Modify: `src/workspace/easyfly/easyfly.css` (класи `ef-dash-*`)
- Test: `tests/easyfly-nav-views.test.mjs` (текстовий контракт екрана)

**Interfaces:**
- Consumes: `dashboardView`, `DASH_CAPSULES` (Task 1); `ctx.go(name, params)`, `ctx.data`, `ctx.today`; `el`, `button` з `ui.js`; змінні теми (Task 4).
- Produces: `render(ctx) → HTMLElement` (клас `ef-view ef-dash`).

Розмітка за артбордом Glow-Today: заголовок `h1` «ДАШБОРД» + чип; рядок зміни (кнопка → `ctx.go('chrono')`); SVG-дуга (`role="img"`, `aria-label` = `"<caption>: <value>. <detail>"`) з числом, підписом і деталлю; картка «Мої відпустки» — порожній стан «Відпусток ще немає. Облік відпусток з'явиться в наступній версії.»; картка «Чергові перевірки»: бейдж, рядок підписів капсул, рядок капсул (класи `cap-ok/cap-soon/cap-bad/cap-none`), рядок днів (`'<n> дн.'` або «—»), легенда «чинний · скоро · прострочено · немає», уся група — кнопка → `ctx.go('pilot', { id: me.id })` з `aria-label`, що перелічує всі шість станів словами; три числа (наліт за місяць і рік → `ctx.go('pilot', {id, tab:'logbook'})`, останній політ). Стан `no-me`: заголовок, чип із датою і картка «Оберіть себе у списку пілотів, щоб бачити свої строки» з кнопкою «Обрати в налаштуваннях» → `ctx.go('settings')`.

- [ ] **Step 1: Write the failing test** `test('ДАШБОРД: текстовий контракт')`: `views/dashboard.js` імпортує `dashboardView` з `'../dashboard-core.js'`, містить рядки `'ДАШБОРД'`, `'Мої відпустки'`, `'Чергові перевірки'`, `'Оберіть себе у списку пілотів'`, `"ctx.go('chrono')"`, `"role: 'img'"`; не містить `innerHTML` з даними користувача (лише `el(...)`).
- [ ] **Step 2: Run** `node --test tests/easyfly-nav-views.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** `views/dashboard.js` і стилі `ef-dash-*` (відступи й розміри — з артборда Glow-Today; заголовок Manrope 600).
- [ ] **Step 4: Run** `npm run test:unit` — Expected: PASS увесь набір.
- [ ] **Step 5: Verify in browser** за скілом `run-easywar`: `npm run build`, `vite preview`, відкрити EasyFLY → «Відкрити демо-дані»; знімки 390×844 і 1280×800 у `/tmp/easywar-shots/`. Expected: дашборд Сокіл-21, капсули, нижнє меню (на 390 px) з активним «ДАШБОРД»; у консолі немає помилок; немає мережевих запитів поза `localhost`. Додатково: у Налаштуваннях обрати «Не обрано» → дашборд показує заклик.
- [ ] **Step 6: Commit** `EasyFLY: екран «ДАШБОРД»`.

### Task 6: Документація і фінальна перевірка

**Files:**
- Modify: `docs/WORKSPACE.md` (розділ «EasyFLY»: тема, меню, дашборд, `mePersonId`, файли `dashboard-core.js`, `views/dashboard.js`, `fonts/`)
- Modify: `docs/USER_GUIDE.md` (EasyFLY: дашборд, «Мій позивний», нове меню)
- Modify: `docs/UNIFIED_FRONTEND.md` — лише якщо там перелічено екрани EasyFLY

- [ ] **Step 1: Оновити документи** (українською, коротко; згадати ліцензію Manrope SIL OFL 1.1 і `fonts/OFL.txt`).
- [ ] **Step 2: Run** `npm run test:unit` і `npm run build` — Expected: обидва зелені.
- [ ] **Step 3: Commit** `EasyFLY: документація оболонки й дашборда` і `git push -u origin claude/design-pe6yf6`.
