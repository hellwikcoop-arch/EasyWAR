# EasyFLY «Календар» Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Особистий календар «я» на рік: власні позначки (нова колекція `marks`, схема 2) і автоматичні події з наявних даних; «Календар» замість «МІЙ»; картка «Мої відпустки» з реальних даних.

**Architecture:** Модель і перевірка — `fly-store.js` (схема 2, міграція, `marks`); мутації — `fly-state.js`; чиста логіка календаря — новий `calendar-core.js` (без DOM); розмітка — `views/calendar.js`; ДАШБОРД бере відпустки з `calendar-core.js`. Резервна копія профілю перед міграцією — чиста функція в `fly-state.js` + виклик у `app.js`.

**Tech Stack:** vanilla ES modules, `node --test`, Vite, CSS-змінні `--ef-*`.

**Spec:** `docs/superpowers/specs/2026-12-05-easyfly-calendar-design.md`

## Global Constraints

- Українська мова інтерфейсу; лише синтетичні дані в тестах; жодних мережевих запитів.
- Позначки лише для «я» (`unit.settings.mePersonId`); колективів немає.
- Типи позначок: Відпустка, Відрядження, Лікарняний, Навчання, Особисте.
- `marks`: `{ id, personId, kind, from, to, note? }`, `to ≥ from`, проміжок ≤ 366 днів, `note` ≤ 500.
- `SCHEMA_VERSION` 1 → 2; `MIGRATIONS[1]` додає `marks: []`.
- Резервна копія: ключ `easyfly.backup.v1`, пишеться лише якщо його ще немає.
- «Мої польоти» = `flightsOfPerson(flights, me)` (як на ДАШБОРДІ).
- Ціль натискання ≥ 44 px, контраст ≥ 4.5:1, `prefers-reduced-motion`, сітка року читається на 320 px.
- Правила `fly-core.js` (строки, стани) не змінюються; Rust-шар не змінюється.
- Коміти українською «EasyFLY: …» з рядками співавторства сесії.

## Review Focus

1. Позначка через Новий рік (28.12–03.01) — видна в обох роках, у кожному лише свої дні.
2. «Я» змінено на іншу особу — позначки попередньої особи не показуються ні в Календарі, ні на ДАШБОРДІ.
3. Прострочений строк у минулому — показується в день свого `dueDate` червоним, а не зникає.
4. Тиждень починається з понеділка; лютий високосного року має 29 днів.
5. Повторний запуск після міграції не перезаписує вже наявну резервну копію.

---

### Task 1: Формат файлу — схема 2 і колекція `marks`

**Files:**
- Modify: `src/workspace/easyfly/fly-core.js` (додати `MARK_KINDS`, `markKindById`)
- Modify: `src/workspace/easyfly/fly-store.js` (`SCHEMA_VERSION`, `COLLECTIONS`, `createEmpty`, `MIGRATIONS`, `validate`, `removePerson`, коментар у шапці)
- Test: `tests/easyfly-core.test.mjs`

**Interfaces:**
- Produces: `MARK_KINDS: ReadonlyArray<{id, label}>` = `[{vacation,'Відпустка'},{trip,'Відрядження'},{sick,'Лікарняний'},{study,'Навчання'},{personal,'Особисте'}]` (порядок саме такий); `markKindById(id) → {id,label}|null`; `MAX_MARK_DAYS = 366` (fly-store); `SCHEMA_VERSION === 2`; `createEmpty().marks` = `[]`.

- [ ] **Step 1: Write failing tests** у `tests/easyfly-core.test.mjs`; тест «navFlights: … SCHEMA_VERSION лишається 1» змінити на очікування 2 (назву теж).

```js
test('схема 2: міграція 1 → 2 додає marks', () => {
  const r = store.parse(new TextEncoder().encode(JSON.stringify({ version: 1, persons: [] })));
  assert.equal(r.ok, true); assert.equal(r.migratedFrom, 1);
  assert.deepEqual(r.data.marks, []); assert.equal(r.data.version, 2);
});
test('схема 2: файл версії 3 — відмова з порадою оновити EasyWAR', () => {
  const r = store.parse(new TextEncoder().encode(JSON.stringify({ version: 3 })));
  assert.equal(r.ok, false); assert.match(r.errors[0], /новішою версією/);
});
test('marks: перевірка полів', () => {
  const base = () => { const d = store.createEmpty(); d.persons.push({ id: 'p1', callsign: 'Тест-01', role: 'КЕ' }); return d; };
  const ok = base(); ok.marks.push({ id: 'm1', personId: 'p1', kind: 'vacation', from: '2026-07-01', to: '2026-07-14' });
  assert.equal(store.validate(ok).ok, true);
  for (const bad of [
    { kind: 'party' }, { to: '2026-06-30' }, { to: '2027-07-03' }, { personId: 'p9' }, { note: 'х'.repeat(501) }, { from: '2026-13-01' },
  ]) {
    const d = base(); d.marks.push({ id: 'm1', personId: 'p1', kind: 'vacation', from: '2026-07-01', to: '2026-07-14', ...bad });
    assert.equal(store.validate(d).ok, false, JSON.stringify(bad));
  }
});
test('marks: видалення пілота прибирає його позначки', () => {
  const d = store.createEmpty(); d.persons.push({ id: 'p1', callsign: 'Тест-01', role: 'КЕ' });
  d.marks.push({ id: 'm1', personId: 'p1', kind: 'trip', from: '2026-07-01', to: '2026-07-01' });
  assert.deepEqual(store.removePerson(d, 'p1').marks, []);
});
test('MARK_KINDS у порядку специфікації', () => {
  assert.deepEqual(core.MARK_KINDS.map(k => k.label), ['Відпустка', 'Відрядження', 'Лікарняний', 'Навчання', 'Особисте']);
});
```

- [ ] **Step 2: Run** `node --test tests/easyfly-core.test.mjs` — Expected: FAIL (marks undefined / версія 1).
- [ ] **Step 3: Implement.** `marks` — обов'язкова колекція (не в `OPTIONAL_COLLECTIONS`); `fillDefaults` доповнює `[]` як інші. Помилки перевірки — українською за зразком наявних (`marks[i].to: Дата «по» раніше за «з».`, `… довше за 366 днів.`). Проміжок рахувати включно: `to − from + 1 ≤ 366`.
- [ ] **Step 4: Run** `node --test tests/easyfly-*.test.mjs` — Expected: PASS (інші тести з `version: 1` у фікстурах мігрують самі; тести, що порівнюють `SCHEMA_VERSION` чи вміст `serialize` з версією 1, оновити до 2).
- [ ] **Step 5: Commit** `EasyFLY: схема 2 — колекція позначок marks і міграція`.

### Task 2: Мутації позначок і резервна копія міграції

**Files:**
- Modify: `src/workspace/easyfly/fly-state.js`
- Modify: `src/workspace/easyfly/app.js` (`loadStored` повертає ще `raw: record.value`; `bootstrap`)
- Test: `tests/easyfly-app.test.mjs`

**Interfaces:**
- Consumes: `MARK_KINDS`, `markKindById` (Task 1).
- Produces:
  - `addMark(data, { kind, from, to, note }) → {ok:true, data, id}|{ok:false, errors}` — `personId` = поточне «я»; без «я» → `'Спершу оберіть себе в Налаштуваннях.'`; `to` порожнє → `to = from`.
  - `updateMark(data, id, patch) → {ok, data}|{ok:false, errors}` — лише позначки поточного «я», інакше `'Позначку не знайдено.'`.
  - `deleteMark(data, id, { confirmed }) → {ok, data}|{ok:false, errors}` — без `confirmed` → `'Видалення потрібно підтвердити.'`.
  - `MIGRATION_BACKUP_KEY = 'easyfly.backup.v1'`; `migrationBackup({ migratedFrom, raw, existing }) → {key, value}|null` — `null`, якщо `migratedFrom !== 1`, `raw` порожній або `existing` уже є.

- [ ] **Step 1: Write failing tests**

```js
test('позначки: додати, змінити, видалити лише свої', () => {
  const data = createDemo(); data.unit.settings = { ...data.unit.settings, mePersonId: 'p01' };
  const a = addMark(data, { kind: 'vacation', from: '2026-11-02', to: '2026-11-15', note: 'море' });
  assert.equal(a.ok, true);
  const m = a.data.marks.find(x => x.id === a.id);
  assert.deepEqual({ p: m.personId, k: m.kind, f: m.from, t: m.to }, { p: 'p01', k: 'vacation', f: '2026-11-02', t: '2026-11-15' });
  assert.equal(addMark(data, { kind: 'trip', from: '2026-11-02' }).data.marks.at(-1).to, '2026-11-02');
  assert.equal(updateMark(a.data, a.id, { to: '2026-11-01' }).ok, false);
  const other = structuredClone(a.data); other.unit.settings.mePersonId = 'p02';
  assert.deepEqual(updateMark(other, a.id, { note: 'x' }).errors, ['Позначку не знайдено.']);
  assert.equal(deleteMark(a.data, a.id).ok, false);
  assert.equal(deleteMark(a.data, a.id, { confirmed: true }).data.marks.some(x => x.id === a.id), false);
});
test('позначки: без «я» — відмова', () => {
  assert.deepEqual(addMark(createEmpty(), { kind: 'vacation', from: '2026-11-02' }).errors, ['Спершу оберіть себе в Налаштуваннях.']);
});
test('резервна копія міграції: лише для 1 → 2 і лише один раз', () => {
  assert.deepEqual(migrationBackup({ migratedFrom: 1, raw: '{"version":1}', existing: null }), { key: 'easyfly.backup.v1', value: '{"version":1}' });
  assert.equal(migrationBackup({ migratedFrom: 1, raw: '{"version":1}', existing: { value: 'old' } }), null);
  assert.equal(migrationBackup({ migratedFrom: null, raw: '{}', existing: null }), null);
});
```

- [ ] **Step 2: Run** `node --test tests/easyfly-app.test.mjs` — Expected: FAIL (функцій немає).
- [ ] **Step 3: Implement** функції в `fly-state.js` (перевіряти через `validate` з fly-store, як інші мутації; id — тим самим генератором, що `addNavFlight`). У `app.js` → `bootstrap`: якщо `stored.migratedFrom`, прочитати `host.profile.read(MIGRATION_BACKUP_KEY)` (помилку читання вважати «немає»), записати `migrationBackup(...)`, якщо не `null`, і лише потім `persist()`; помилка запису копії — `toast` з попередженням, `persist()` не скасовується.
- [ ] **Step 4: Run** `node --test tests/easyfly-app.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `EasyFLY: позначки календаря і резервна копія даних перед оновленням`.

### Task 3: `calendar-core.js` — події, рік, день, відпустки

**Files:**
- Create: `src/workspace/easyfly/calendar-core.js`
- Test: `tests/easyfly-calendar.test.mjs`

**Interfaces:**
- Consumes: `mePerson` (dashboard-core), `personItems`, `flightsOfPerson`, `checkTypeById`, `MARK_KINDS`, `coreCtx`, `pluralDays`.
- Produces:
  - `CATEGORIES = ['mark','flight','shift','done','due']`.
  - `collectEvents(data, from, to, today) → Item[]`, `Item = { date, category, label, detail, tone: 'valid'|'soon'|'overdue'|null, link: {route, params}|null, markId: string|null }`, відсортовано за `date`, потім за порядком `CATEGORIES`. Позначка дає Item на кожен свій день у межах `[from,to]`. Польоти одного дня — один Item «N польотів» (відмінювання як у dashboard-core). Зміни — «Льотна зміна». Пройдене: перевірки «я» (назва типу), ВЛК/ПМО (`kind`), Стаття 205, ОВП, стрибки — `category 'done'`. Строки з `personItems` — `category 'due'`, `tone` = стан, у день `dueDate`. Без «я» — `[]`.
  - `yearView(data, year, today) → { state: 'no-me'|'ok', year, months: [{ ym, label, weeks: Array<Array<Day|null>> }] }`, `Day = { date, today: boolean, categories: string[], markKind: string|null }`; 12 місяців, тижні з понеділка, `null` — клітинки поза місяцем.
  - `dayItems(data, date, today) → Item[]`.
  - `upcomingLeaves(data, today, limit = 3) → [{ id, from, to, days }]` — позначки «я» типу `vacation` з `to ≥ today`, за `from`; `days` — включно.

- [ ] **Step 1: Write failing tests** (дані — `createDemo()` з `mePersonId: 'p01'` та `withNew` як у `easyfly-dashboard.test.mjs`):

```js
test('рік: 12 місяців, тиждень з понеділка, високосний лютий', () => {
  const y = yearView(meData(), 2028, '2028-01-10');
  assert.equal(y.months.length, 12);
  const feb = y.months[1].weeks.flat().filter(Boolean);
  assert.equal(feb.length, 29);
  assert.equal(y.months[0].weeks[0].indexOf(y.months[0].weeks[0].find(Boolean)), 5); // 01.01.2028 — субота
});
test('позначка через Новий рік — у кожному році лише свої дні', () => {
  const d = withMark({ kind: 'vacation', from: '2026-12-28', to: '2027-01-03' });
  const days = (yr) => yearView(d, yr, '2026-12-01').months.flatMap(m => m.weeks.flat()).filter(x => x?.markKind === 'vacation').length;
  assert.equal(days(2026), 4); assert.equal(days(2027), 3);
});
test('день: польоти «я» групою, зміна, пройдене, строк', () => {
  const items = dayItems(meData(), DEMO_TODAY, DEMO_TODAY);
  assert.ok(items.some(i => i.category === 'flight' && /\d+ політ/.test(i.label)));
  assert.ok(items.some(i => i.category === 'shift' && i.label === 'Льотна зміна'));
});
test('прострочений строк — у день dueDate червоним', () => {
  const d = withNewMe({}, { medical: [{ kind: 'ВЛК', date: '2026-04-10' }] });
  const due = collectEvents(d, '2026-01-01', '2026-12-31', '2026-10-20').find(i => i.category === 'due');
  assert.equal(due.tone, 'overdue'); assert.equal(due.date, '2026-10-10');
});
test('інше «я» — чужі позначки не видно', () => {
  const d = withMark({ kind: 'vacation', from: '2026-11-02', to: '2026-11-05' });
  d.unit.settings.mePersonId = otherPersonId(d);
  assert.equal(collectEvents(d, '2026-11-01', '2026-11-30', '2026-10-20').some(i => i.category === 'mark'), false);
  assert.deepEqual(upcomingLeaves(d, '2026-10-20'), []);
});
test('відпустки: майбутні й поточні, до трьох, дні включно', () => {
  const l = upcomingLeaves(withMark({ kind: 'vacation', from: '2026-11-02', to: '2026-11-15' }), '2026-10-20');
  assert.deepEqual(l.map(x => x.days), [14]);
});
test('без «я» — no-me і порожньо', () => {
  assert.equal(yearView(createEmpty(), 2026, '2026-10-20').state, 'no-me');
  assert.deepEqual(dayItems(createEmpty(), '2026-10-20', '2026-10-20'), []);
});
```

Хелпери `meData`, `withMark`, `withNewMe`, `otherPersonId` — у самому тестовому файлі (через `addMark` з Task 2).

- [ ] **Step 2: Run** `node --test tests/easyfly-calendar.test.mjs` — Expected: FAIL (модуля немає).
- [ ] **Step 3: Implement** `calendar-core.js`. Дати — ISO-рядки, `addDays` з fly-core, без `Date` у локальному часі (UTC-обчислення дня тижня). `link`: позначка → `null` (відкривається формою), політ/зміна → `{route:'chrono'}`, пройдене/строк → `{route:'pilot', params:{id: me.id}}`.
- [ ] **Step 4: Run** `node --test tests/easyfly-calendar.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `EasyFLY: логіка календаря — події «я», рік, день, відпустки`.

### Task 4: Меню, маршрут і екран «Календар»

**Files:**
- Modify: `src/workspace/easyfly/fly-state.js` (`NAV_ITEMS`, `PHONE_NAV`)
- Modify: `src/workspace/easyfly/app.js` (`VIEW_FILES.calendar`)
- Modify: `src/workspace/easyfly/icons.js` (іконка `kalendar` вже є — використати її)
- Create: `src/workspace/easyfly/views/calendar.js`
- Modify: `src/workspace/easyfly/easyfly.css` (`ef-cal-*`)
- Test: `tests/easyfly-app.test.mjs`, `tests/easyfly-theme.test.mjs`

**Interfaces:**
- Consumes: `yearView`, `dayItems` (Task 3); `addMark`, `updateMark`, `deleteMark`, `MARK_KINDS` (Tasks 1–2); `openModal`, `confirmDialog`, `field`, `select`, `dateInput`, `readDate`, `textArea`, `button`, `el` (ui.js).
- Produces: маршрут `calendar` (`#/calendar`, параметр `date` — обраний день, необов'язковий); `NAV_ITEMS` — `{ route:'calendar', label:'Календар', short:'Календар', icon:'kalendar' }` другим після `dashboard`; `pilots` втрачає `short`; `PHONE_NAV = ['dashboard','calendar','chrono','navigator']`.

- [ ] **Step 1: Write failing tests**

```js
test('меню: Календар замість МІЙ', () => {
  assert.deepEqual(PHONE_NAV, ['dashboard', 'calendar', 'chrono', 'navigator']);
  assert.equal(NAV_ITEMS[1].route, 'calendar'); assert.equal(NAV_ITEMS[1].short, 'Календар');
  assert.equal(NAV_ITEMS.find(i => i.route === 'pilots').short, undefined);
  assert.deepEqual(parseRoute('#/calendar'), { name: 'calendar', params: {} });
  assert.deepEqual(parseRoute('#/calendar/2026-11-02'), { name: 'calendar', params: { date: '2026-11-02' } });
  assert.equal(buildRoute('calendar', { date: '2026-11-02' }), '#/calendar/2026-11-02');
});
```

У `easyfly-theme.test.mjs` — текстовий контракт: `views/calendar.js` існує, використовує `yearView` і `dayItems`, у CSS є `.ef-cal-day` з `min-height: 44px` або ціль ≥ 44 px через `::after`/padding, і немає `https?://`.

- [ ] **Step 2: Run** `node --test tests/easyfly-app.test.mjs tests/easyfly-theme.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement.** Екран: заголовок «КАЛЕНДАР» (той самий стиль, що `.ef-dash-title`), перемикач ‹ рік › (кнопки з `aria-label` «Попередній рік»/«Наступний рік»); сітка місяців (1 колонка < 380 px, 2 — до 700 px, 3–4 — ширше); день — кнопка з `aria-label` «20 жовтня: 3 події» / «без подій», крапки категорій `aria-hidden`; позначений день — заливка кольором типу; сьогодні — обведення. Під сіткою — список `dayItems` обраного дня (за замовчуванням сьогодні або `params.date`) і кнопка «Додати позначку» → форма в `openModal` (тип, з, по, примітка; помилки мутації — у `errorBox`). Натискання на позначку у списку — та сама форма з кнопкою «Видалити» (через `confirmDialog`). Інші пункти списку — `ctx.go(link.route, link.params)`. Без «я» — заклик як на ДАШБОРДІ. Текст користувача — лише `textContent`.
- [ ] **Step 4: Run** ті самі тести — Expected: PASS; потім `npm run test:unit` — Expected: усі зелені (оновити наявні тести, що очікують `PHONE_NAV` з `pilots`).
- [ ] **Step 5: Commit** `EasyFLY: екран «Календар» замість «МІЙ» у меню`.

### Task 5: Картка «Мої відпустки» з реальних даних

**Files:**
- Modify: `src/workspace/easyfly/dashboard-core.js` (`dashboardView` додає `leaves`)
- Modify: `src/workspace/easyfly/views/dashboard.js` (`leavesCard`)
- Test: `tests/easyfly-dashboard.test.mjs`

**Interfaces:**
- Consumes: `upcomingLeaves` (Task 3).
- Produces: `dashboardView(...).leaves: [{ id, from, to, days }]` (у стані `no-me` — `null`).

- [ ] **Step 1: Write failing test**

```js
test('відпустки на дашборді — з позначок «я»', () => {
  const data = demoMe();
  const withLeave = addMark(data, { kind: 'vacation', from: '2026-11-02', to: '2026-11-15' }).data;
  assert.deepEqual(dashboardView(withLeave, DEMO_TODAY).leaves.map(l => [l.from, l.to, l.days]), [['2026-11-02', '2026-11-15', 14]]);
  assert.deepEqual(dashboardView(data, DEMO_TODAY).leaves, []);
});
```

- [ ] **Step 2: Run** `node --test tests/easyfly-dashboard.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement.** Картка: рядки «02.11 — 15.11 · 14 днів» (відмінювання `pluralDays`), рядок веде в `ctx.go('calendar', { date: from })`; порожньо — «Відпусток не заплановано» і кнопка «Відкрити календар». Прибрати текст «з'явиться в наступній версії».
- [ ] **Step 4: Run** `node --test tests/easyfly-dashboard.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `EasyFLY: «Мої відпустки» на ДАШБОРДІ з позначок календаря`.

### Task 6: Демо-дані, документація, перевірка в браузері

**Files:**
- Modify: `src/workspace/easyfly/fly-demo.js` (дві синтетичні позначки p01: відпустка й відрядження після `DEMO_TODAY`)
- Modify: `docs/USER_GUIDE.md`, `docs/WORKSPACE.md`, `src/assistant/knowledge/index.json` (`node script/assistant_index.mjs`)
- Test: повний набір

- [ ] **Step 1:** Додати демо-позначки; оновити тести, що рахують записи демо (якщо такі впадуть).
- [ ] **Step 2:** Документи: Календар (меню, позначки, що показується автоматично, «Мої пілоти» в «Ще»), схема 2 і резервна копія `easyfly.backup.v1` у `WORKSPACE.md`; перегенерувати індекс асистента.
- [ ] **Step 3: Run** `npm run test:unit` — Expected: 0 fail; `npm run build` — Expected: exit 0.
- [ ] **Step 4:** Знімки 320 / 390 / 1280 px екранів Календар і ДАШБОРД (dev-сервер `npx vite --port 5173`, `/workspace/app.html?app=easyfly`, демо); перевірити: сітка без горизонтальної прокрутки на 320 px, ціль дня ≥ 44 px (вимір `getBoundingClientRect`), форма позначки зберігає й видаляє.
- [ ] **Step 5: Commit** `EasyFLY: демо-позначки й документація Календаря`; push у `claude/design-pe6yf6`.
