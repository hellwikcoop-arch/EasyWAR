// easyBASE, дашборд теки з модулів: чисті помічники easybase-dashboard-core.js (карта «Мого дашборда»,
// рядки сітки, значки, меню «⋯», пошук і фільтри каталогу, відлік каруселі, застарілі модулі) на малій
// синтетичній теці у формі відповіді читача, і текстові контракти DOM-частини easybase-dashboard.js.
// Лише вигадані дані.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

import { moduleSheetViews, MODULE_SHEET_FILES } from './helpers/easybase-module-sheets.mjs';
import { buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { COPY_LIMIT, LABELS, MSG, catalogFor } from '../src/workspace/easybase/easybase-catalog-core.js';
import { createEasybaseCore } from '../src/workspace/easybase/easybase-views-core.js';
import { MINE_TO_MODULE as MINE } from '../src/workspace/tables-mine-core.js';
import {
  CAT_FILTERS, CONSTRUCTOR_SOON, MINE_TO_MODULE, OUTLIERS_HIDE, OUTLIERS_LABEL, OUTLIERS_SHOW, OUTLIER_REASONS, OUTLIER_WHAT, PEOPLE_NO_FILTERS,
  PERIOD_CAPTION, PERSONAL_EDIT, PERSONAL_TEXT, PHONES_NOTE, SLIDE_TEXT, TITLE, TURN, addsText, artOptions, bannerNumberHint, bannerSourceOptions,
  canTable, cardBadges, catMatch, catPass, catalogMeta, catalogView, countdownText, decisionsChanged, filterText, focusTarget, gridRows, menuModel,
  normWord, outlierNote, outlierRows, peopleIgnoredText, peopleRefs, periodOptions, personalFields, personalGroupLabel, slideAddGroups,
  slideAddedText,
  slideEdgeText, slideKey, slideMovedText, slidePlan, slideRemovedText, stateText, staleInstances, stemOf, subLine, titleParts,
} from '../src/workspace/easybase/easybase-dashboard-core.js';
import {
  DRAG_THRESHOLD, DROP_PAUSE, EDGE_SCROLL, EDIT_TEXT, GRID_MARGIN, LEAVE, RESET, TALL_SHARE,
  discard, dropSlot, edgeScroll, edgeText, editKey, finishEdit, gridBoxes, handleLabel, isDirty, leaveText, liftText, nudgeKey, nudgePlan,
  persistable, placedText, positionText, resetToDefault, stayText, takeSnapshot,
} from '../src/workspace/easybase/easybase-edit-core.js';
import { DOC_MSG } from '../src/workspace/easybase/easybase-doc-core.js';
import { defaultLayout } from '../src/workspace/easybase/easybase-state-core.js';
import { linksFolder } from './helpers/easybase-links-folder.mjs';
import { columnsFolder } from './helpers/easybase-columns-folder.mjs';

const TODAY = '2026-12-07';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const dataset = buildDataset({ files: [], books: [], views: moduleSheetViews(), extras: [], errors: [] }, { today: TODAY });
const core = createEasybaseCore(dataset, { today: TODAY });
const plain = core.defaultState();
const idOf = (state, moduleId) => state.layout.instances.find(inst => inst.moduleId === moduleId)?.id;
const without = (state, moduleId) => state.layout.instances.filter(inst => inst.moduleId === moduleId).reduce((next, inst) => core.remove(next, inst.id), state);

test('тексти дашборда: період, стани, ліміт копій, «Не залежить від періоду», примітка про телефони', () => {
  assert.equal(TITLE, 'Основні показники');
  assert.equal(PERIOD_CAPTION, 'Спільний період');
  assert.deepEqual(periodOptions('month').map(option => option.label), ['Тиждень', 'Місяць', 'Весь доступний період', 'Обраний період']);
  assert.deepEqual(periodOptions('month').map(option => option.current), [false, true, false, false]);
  assert.deepEqual(['empty', 'loading', 'error', 'stale'].map(stateText),
    ['Немає даних', 'Дані завантажуються…', 'Не вдалося прочитати таблицю', 'Дані застаріли: таблицю змінено після читання']);
  assert.equal(stateText('щось інше'), 'Немає даних');
  assert.equal(MSG.copyLimit, 'Один модуль на одній таблиці можна поставити не більш як 4 рази.');
  assert.equal(MSG.notPeriod, 'Не залежить від періоду');
  assert.equal(PHONES_NOTE, 'Телефони й особисті графи на дашборді, у прев’ю та перевірках не показуються. У редакторі запису вони лишаються: це ваш файл.');
  assert.equal(CONSTRUCTOR_SOON, 'З’явиться в наступному кроці');
  assert.equal(TURN, 60);
  assert.deepEqual(CAT_FILTERS.map(([, label]) => label), ['Усі', 'Доступні', 'Недоступні', 'Прості', 'Складніші', 'Складні', 'Персоналізація']);
});

test('«Весь доступний період»: примітка «Не враховано …» з правильною формою, тексти переліку (рішення власника «Обріж»)', () => {
  assert.deepEqual([1, 2, 4, 5, 11, 21, 22, 25].map(outlierNote), [
    'Не враховано 1 дату — вона далеко від решти даних.',
    'Не враховано 2 дати — вони далеко від решти даних.',
    'Не враховано 4 дати — вони далеко від решти даних.',
    'Не враховано 5 дат — вони далеко від решти даних.',
    'Не враховано 11 дат — вони далеко від решти даних.',
    // 21 дата — «дату», але займенник відсилає до всіх 21 дат: «вони» (правка рецензії).
    'Не враховано 21 дату — вони далеко від решти даних.',
    'Не враховано 22 дати — вони далеко від решти даних.',
    'Не враховано 25 дат — вони далеко від решти даних.',
  ]);
  assert.deepEqual([OUTLIERS_SHOW, OUTLIERS_HIDE, OUTLIERS_LABEL], ['Показати', 'Сховати', 'Не враховані дати']);
  assert.deepEqual(OUTLIER_WHAT, {
    leave: 'Початок відпустки', leaveEnd: 'Кінець відпустки', parachute: 'Останній стрибок',
    fuel: 'Дата звіту ПММ', journal: 'Журнал змін', flights: 'Дата польоту', checks: 'Дата перевірки',
  });
  assert.deepEqual(OUTLIER_REASONS, { isolated: 'далеко від решти дат', window: 'поза межами −15 років … +3 роки' });
  assert.ok(Object.isFrozen(OUTLIER_WHAT) && Object.isFrozen(OUTLIER_REASONS));
});

test('«Весь доступний період»: рядки переліку — дата, що це, де (особа; таблиця й рядок), чому', () => {
  // Справжній набір даних: давній політ — «далеко від решти дат»; записи журналу змін 16 років тому й через 4 роки — поза
  // вікном (записи журналу «далеко від решти дат» не бувають: це час запису EasyWAR, а не набрана вручну дата).
  const journal = [
    { id: 1, fileName: MODULE_SHEET_FILES.roster, sheet: 'БР', recordKey: 'Тестенко Іван Петрович', cells: '["E5"]', writtenAt: '2010-05-01T08:00:00Z' },
    { id: 2, fileName: MODULE_SHEET_FILES.roster, sheet: 'БР', recordKey: 'Тестенко Іван Петрович', cells: '["E5"]', writtenAt: '2026-12-01T08:00:00Z' },
    { id: 3, fileName: 'Інша книга.xlsx', sheet: 'Аркуш', recordKey: 'Тестенко Іван Петрович', cells: '["A1"]', writtenAt: '2031-02-01T08:00:00Z' },
  ];
  const views = moduleSheetViews();
  views.find(item => item.fileName === MODULE_SHEET_FILES.flights).layout.records.push({
    row: 6, rows: 1, key: 'Тестенко Іван Петрович', section: [], vacant: false, values: { A: '3', B: 'Тестенко Іван Петрович', C: '01.05.2012', D: '1' },
  });
  const withJournal = buildDataset({ files: [], books: [], views, extras: [], errors: [], journal }, { today: TODAY });
  assert.deepEqual(outlierRows(withJournal), [
    { key: 'journal:w1:time', date: '2010-05-01', dateText: '01.05.2010', what: 'Журнал змін', where: 'Навчальний розрахунок',
      reason: 'window', reasonText: 'поза межами −15 років … +3 роки' },
    { key: 'flights:журнал польотів.xlsx|журнал|r6:date', date: '2012-05-01', dateText: '01.05.2012', what: 'Дата польоту',
      where: 'Журнал польотів, рядок 6', reason: 'isolated', reasonText: 'далеко від решти дат' },
    { key: 'journal:w3:time', date: '2031-02-01', dateText: '01.02.2031', what: 'Журнал змін', where: 'Інша книга · Аркуш',
      reason: 'window', reasonText: 'поза межами −15 років … +3 роки' },
  ]);
  assert.deepEqual(outlierRows(dataset), [], 'без не врахованих дат — порожньо');
  assert.deepEqual(outlierRows(null), []);
  // Решта джерел — на записі у формі набору даних: особа — скорочене ім'я; ПММ і журнал польотів — таблиця й рядок.
  const shaped = {
    people: [{ id: 'p1', short: 'ТЕСТЕНКО І.П.', name: 'Тестенко Іван Петрович' }],
    tables: [{ id: 'pmm|листопад', label: 'ПММ навчальна · Листопад' }],
    fuel: [{ id: 'pmm|листопад|r7', table: 'pmm|листопад', fileName: 'ПММ навчальна.xlsx', sheet: 'Листопад', row: 7 }],
    journal: [],
    moduleRows: { flights: [{ id: 'жп|журнал|r4', table: 'жп|журнал', fileName: 'Журнал польотів.xlsx', sheet: 'Журнал', row: 4 }], checks: [] },
    range: { outliers: [
      { date: '2001-10-10', source: 'person', id: 'p1', field: 'parachute', reason: 'window' },
      { date: '2016-02-09', source: 'person', id: 'p1', field: 'leave', reason: 'isolated' },
      { date: '2016-02-29', source: 'person', id: 'p1', field: 'leaveEnd', reason: 'isolated' },
      { date: '2016-05-31', source: 'fuel', id: 'pmm|листопад|r7', field: 'date', reason: 'isolated' },
      { date: '2030-03-01', source: 'flights', id: 'жп|журнал|r4', field: 'date', reason: 'window' },
      { date: '2030-04-01', source: 'checks', id: 'немає', field: 'date', reason: 'window' },
      { date: 'не дата', source: 'person', id: 'p1', field: 'leave', reason: 'isolated' },
    ] },
  };
  assert.deepEqual(outlierRows(shaped).map(row => [row.dateText, row.what, row.where, row.reasonText]), [
    ['10.10.2001', 'Останній стрибок', 'ТЕСТЕНКО І.П.', 'поза межами −15 років … +3 роки'],
    ['09.02.2016', 'Початок відпустки', 'ТЕСТЕНКО І.П.', 'далеко від решти дат'],
    ['29.02.2016', 'Кінець відпустки', 'ТЕСТЕНКО І.П.', 'далеко від решти дат'],
    ['31.05.2016', 'Дата звіту ПММ', 'ПММ навчальна · Листопад, рядок 7', 'далеко від решти дат'],
    ['01.03.2030', 'Дата польоту', 'Журнал польотів · Журнал, рядок 4', 'поза межами −15 років … +3 роки'],
    ['01.04.2030', 'Дата перевірки', '', 'поза межами −15 років … +3 роки'],
  ], 'зіпсований запис пропущено; таблиці немає — назва книги й аркуша; рядка немає — «де» порожнє');
});

test('посилання з «Мого дашборда»: перший екземпляр модуля, інакше його вкладка, інакше назва', () => {
  assert.equal(MINE_TO_MODULE, MINE);
  assert.deepEqual(focusTarget(plain, core.modules, 'records'), { kind: 'instance', id: idOf(plain, 'kpi-people'), moduleId: 'kpi-people' });
  // Копія стоїть далі — веде на перший екземпляр.
  const copied = core.copy(plain, idOf(plain, 'kpi-hours'));
  assert.equal(focusTarget(copied, core.modules, 'flight').id, idOf(plain, 'kpi-hours'));
  assert.deepEqual(focusTarget(without(plain, 'kpi-people'), core.modules, 'records'), { kind: 'tab', tab: 'people', moduleId: 'kpi-people' });
  assert.deepEqual(focusTarget(without(plain, 'kpi-fuel'), core.modules, 'fuel'), { kind: 'tab', tab: 'files', moduleId: 'kpi-fuel' });
  const none = focusTarget(without(plain, 'kpi-marks'), core.modules, 'marks');
  assert.equal(none.kind, 'none');
  assert.ok(none.title);
  assert.equal(focusTarget(plain, core.modules, 'невідомий'), null);
  assert.equal(focusTarget(plain, core.modules, ''), null);
});

test('сітка на 12 колонок: модулі по порядку, новий рядок, коли не влазить; ширина не більша за сітку', () => {
  const list = [{ id: 'a', w: 6 }, { id: 'b', w: 6 }, { id: 'c', w: 4 }, { id: 'd', w: 12 }, { id: 'e', w: 2 }, { id: 'f', w: 2 }];
  assert.deepEqual(gridRows(list).map(row => row.ids), [['a', 'b'], ['c'], ['d'], ['e', 'f']]);
  assert.deepEqual(gridRows(list).map(row => row.used), [12, 4, 12, 4]);
  assert.deepEqual(gridRows(list, 6).map(row => row.ids), [['a'], ['b'], ['c'], ['d'], ['e', 'f']]);
  assert.deepEqual(gridRows([]), []);
  // Типовий розклад: шість KPI по 2 колонки — один рядок.
  assert.deepEqual(gridRows(plain.layout.instances)[0].ids, plain.layout.instances.slice(0, 6).map(inst => inst.id));
});

test('картка: рядок під назвою, значки по порядку, назва-посилання не розриває «›», двійник «Таблицею»', () => {
  assert.equal(subLine({ table: 'Таблиця ГКП', periodText: 'грудень 2026' }), 'Таблиця ГКП · грудень 2026');
  assert.equal(subLine({ table: 'Таблиця ГКП' }), 'Таблиця ГКП');
  assert.equal(filterText({ label: 'Підрозділ', value: '1 АЕ' }), 'Підрозділ — 1 АЕ');
  assert.equal(filterText({ label: 'Підрозділ', value: '1 АЕ', via: 'ПММ' }), 'Підрозділ — 1 АЕ → ПММ');
  assert.deepEqual(titleParts('Наліт за місяць'), { head: 'Наліт за ', tail: 'місяць' });
  assert.deepEqual(titleParts('Наліт'), { head: '', tail: 'Наліт' });
  const kinds = meta => cardBadges(meta).map(item => item.kind);
  assert.deepEqual(kinds({ levelLabel: 'Простий', typeBadges: [LABELS.typeBadges.live], periodBound: true }), ['level', 'live']);
  assert.deepEqual(cardBadges({ levelLabel: 'Простий', periodBound: false }).map(item => item.text), ['Простий', 'Не залежить від періоду']);
  assert.deepEqual(kinds({ typeBadges: [LABELS.typeBadges.fixed], periodBound: false }), ['static'], 'статичний модуль не позначається «Не залежить від періоду»');
  assert.deepEqual(kinds({ periodBound: true, ownPeriod: true, ignoredTexts: ['Фільтр не діє'], copiesUsed: 2 }), ['ownperiod', 'ignored', 'copies']);
  assert.equal(cardBadges({ periodBound: true, copiesUsed: 3 }).at(-1).text, `копій 3 з ${COPY_LIMIT}`);
  assert.equal(cardBadges({ periodBound: true, ownPeriod: true })[0].text, MSG.ownPeriod);
  // вузька картка (2 з 12): «Без періоду» в один рядок, повний текст — для підказки й читача екрана
  assert.deepEqual(cardBadges({ periodBound: false }, { narrow: true }), [{ kind: 'noperiod', text: 'Без періоду', full: 'Не залежить від періоду' }]);
  assert.equal(cardBadges({ periodBound: false }, { narrow: false })[0].full, undefined);
  assert.equal(canTable({ status: 'ok', view: { kind: 'bars' } }), true);
  assert.equal(canTable({ status: 'ok', view: { kind: 'table' } }), false);
  assert.equal(canTable({ status: 'ok', view: { kind: 'kpi' } }), false);
  assert.equal(canTable({ status: 'ok', view: { kind: 'kpi', bars: [{ label: 'січ', value: 1 }] } }), true);
  assert.equal(canTable({ status: 'empty', view: null }), false);
});

test('карусель: відлік «наступний через 0:42», вимкнене гортання, один слайд — без відліку', () => {
  assert.equal(countdownText(42, true, 3), 'наступний через 0:42');
  assert.equal(countdownText(60, true, 2), 'наступний через 1:00');
  assert.equal(countdownText(5, true, 2), 'наступний через 0:05');
  assert.equal(countdownText(30, false, 2), 'гортання вимкнено');
  assert.equal(countdownText(30, true, 1), '');
  assert.equal(countdownText(30, true, 0), '');
});

test('меню «⋯»: усі пункти по порядку; у конструкторі без «Відкрити вкладку»; карусель — свій розділ', () => {
  const id = idOf(plain, 'kpi-people');
  const model = menuModel(core.menuFor(plain, id));
  assert.deepEqual(model.map(part => part.type), ['open', 'options', 'options', 'swatches', 'options', 'period', 'sep', 'copy', 'carousel-add', 'remove', 'note']);
  assert.deepEqual(model.filter(part => part.type === 'options').map(part => part.id), ['size', 'style', 'bg']);
  assert.equal(model[0].tab, 'people');
  assert.match(model[0].label, /^Відкрити вкладку «.+»$/u);
  assert.ok(model.find(part => part.type === 'size' || part.id === 'size').options.some(option => option.current));
  assert.equal(model.find(part => part.type === 'copy').small, `копій 1 з ${COPY_LIMIT}`);
  assert.equal(menuModel(core.menuFor(plain, id), { edit: true })[0].type, 'options');
  // Без вкладки (позначки) — примітка замість переходу.
  assert.equal(menuModel(core.menuFor(plain, idOf(plain, 'kpi-marks')))[0].type, 'note');
  // «Зв’язки» вкладки не мають, але відкривають шторку «Зв’язки таблиць»; у конструкторі — ні переходу, ні примітки.
  const two = linksFolder();
  const linked = two.core.place(two.state, 'kpi-links');
  assert.ok(linked.lastId, 'дві таблиці з П.І.Б. — «Зв’язки» ставляться');
  const links = menuModel(two.core.menuFor(linked, linked.lastId));
  assert.deepEqual(links[0], { type: 'open', label: 'Відкрити «Зв’язки таблиць»', panel: 'links' });
  assert.equal(menuModel(two.core.menuFor(linked, linked.lastId), { edit: true })[0].type, 'options');
  assert.equal(two.core.viewFor(linked.lastId, linked).meta.opensPanel, 'links');
  assert.equal(core.viewFor(id, plain).meta.opensPanel, null);
  const carousel = menuModel(core.menuFor(plain, idOf(plain, 'p-carousel')));
  assert.ok(carousel.some(part => part.type === 'carousel'));
  assert.ok(!carousel.some(part => part.type === 'carousel-add' || part.type === 'carousel-none'));
  // Без каруселі на дашборді — «Додати до каруселі» з поясненням.
  const bare = menuModel(core.menuFor(without(plain, 'p-carousel'), id));
  assert.deepEqual(bare.filter(part => part.type.startsWith('carousel')).map(part => [part.type, part.small]), [['carousel-none', 'каруселі ще немає']]);
  assert.equal(menuModel(null).length, 0);
});

test('меню «⋯» картки пального: після «Зв’язати» чи «Не зв’язувати» — «Відкрити «Зв’язки таблиць»», навіть без картки «Зв’язки»', () => {
  // Розрахунок + ПММ: картку «Зв’язки» не поставити (одна таблиця з П.І.Б.), смуга зникає після рішення.
  const f = columnsFolder();
  const placed = f.core.place(f.state, 'fuel-left');
  const id = placed.lastId;
  assert.equal(f.core.place(placed, 'kpi-links').notice?.tone, 'warn', 'картку «Зв’язки» тут не поставити');
  const parts = state => menuModel(f.core.menuFor(state, id)).filter(part => part.type === 'open');
  const open = parts(placed);
  assert.deepEqual(open.map(part => part.tab ?? part.panel), ['files'], 'до рішення — смуга на картці, у меню лише вкладка');
  const panel = { type: 'open', label: 'Відкрити «Зв’язки таблиць»', panel: 'links' };
  for (const decided of [f.core.acceptLink(placed, 'unit-unitCode'), f.core.declineLink(placed, 'unit-unitCode')]) {
    assert.deepEqual(parts(decided).map(part => part.tab ?? part.panel), ['files', 'links']);
    assert.deepEqual(parts(decided)[1], panel);
    assert.equal(menuModel(f.core.menuFor(decided, id), { edit: true }).some(part => part.type === 'open'), false, 'у конструкторі — без переходів');
  }
  // «Розірвати» в шторці повертає пропозицію — і смугу на картці, тож пункт меню зникає.
  const broken = f.core.breakLink(f.core.acceptLink(placed, 'unit-unitCode'), 'unit-unitCode');
  assert.deepEqual(parts(broken).map(part => part.tab ?? part.panel), ['files']);
  // Модуль без таблиці ПММ пункту не отримує.
  const people = f.core.place(f.core.acceptLink(f.state, 'unit-unitCode'), 'kpi-people');
  assert.equal(menuModel(f.core.menuFor(people, people.lastId)).some(part => part.panel), false);
});

test('P6 review: шторка «Зв’язки таблиць» — числа картки рядками, свій ключ фокуса пункту шторки; рядок KPI без самотнього слова', () => {
  const css = read('src/workspace/easybase/easybase-modules.css');
  assert.match(css, /\.ws-easybase \.ebc-kpi-note\{[^}]*text-wrap:balance/u);
  assert.match(css, /\.ws-easybase \.eb-links-card\{display:grid;gap:4px\}/u);
  // Кожен пункт меню «Відкрити…» має свій ключ фокуса: вкладка — :open, шторка — :panel.
  const dash = read('src/workspace/easybase/easybase-dashboard.js');
  assert.ok(dash.includes("part.panel ? `${p}panel` : `${p}open`"));
});

test('P6 review: проміжки панелі «Стовпці», кільце фокуса назви в шторці — var(--eb-focus); рішення «Файлів» пишуться одразу', () => {
  const css = read('src/workspace/easybase/easybase-modules.css');
  assert.ok(css.includes('.ws-easybase .ws-tables-columns-slot{margin-block:12px}'), 'панель «Стовпці» не прилипає до вкладок аркушів');
  assert.ok(css.includes('.ws-easybase .eb-links-head > b[tabindex]:focus-visible{outline:2px solid var(--eb-focus);'), 'кільце фокуса — var(--eb-focus)');
  assert.doesNotMatch(css, /focus-visible\{outline:2px solid var\(--accent\)/u, 'жодного кільця фокуса кольором акценту');
  // Рішення з вкладки «Файли» записуються в документ теки одразу (P6 review F1).
  const dash = read('src/workspace/easybase/easybase-dashboard.js');
  assert.ok(dash.includes('const ok = apply(next, { now: true });'));
});

test('каталог: пошук за основами слів, апостроф будь-якого написання, фільтри й лічильники', () => {
  assert.equal(normWord('З’ЯВИТЬСЯ'), normWord("з'явиться"));
  assert.equal(normWord('зʼявиться'), normWord("з'явиться"));
  assert.equal(stemOf('пального'), 'пальн');
  assert.equal(stemOf('пальне'), 'пальн');
  assert.equal(stemOf('наліт'), 'налі');
  assert.equal(stemOf('ЛЛК'), 'ЛЛК');
  const entry = { title: 'Залишок пального', about: 'Скільки пального лишилося', needsLabels: ['Залишок'], adds: [], viewLabels: ['Смуги'], typeBadges: [] };
  assert.ok(catMatch(entry, 'пальне'));
  assert.ok(catMatch(entry, '  ЗАЛИШОК   пальне '));
  assert.ok(catMatch(entry, ''));
  assert.ok(!catMatch(entry, 'наліт'));
  assert.ok(catMatch({ ...entry, about: 'Об’єм у тоннах' }, "об'єм"));
  assert.ok(catPass({ available: true, level: 'simple', group: 'data' }, 'simple'));
  assert.ok(!catPass({ available: true, level: 'simple', group: 'data' }, 'unavailable'));
  assert.ok(catPass({ available: true, level: 'simple', group: 'personal' }, 'personal'));
  assert.ok(!catPass({ available: true, level: 'simple', group: 'personal' }, 'available'), 'персоналізація не входить у «Доступні»');

  const entries = catalogFor(dataset, plain);
  const all = catalogView(entries, {});
  assert.equal(all.total, entries.length);
  assert.equal(all.countText, `Показано модулів: ${entries.length} з ${entries.length}.`);
  assert.equal(all.counts.all, entries.length);
  // «Доступні» рахує те саме, що й група «Доступні · N»: модулі з даних без персоналізації
  const groupOf = (view, id) => view.groups.find(group => group.id === id)?.items.length ?? 0;
  assert.equal(all.counts.available, groupOf(all, 'available'));
  assert.equal(all.counts.available + groupOf(all, 'personal') + all.counts.unavailable, all.counts.all);
  assert.deepEqual(catalogView(entries, { filter: 'available' }).groups.map(group => group.id), ['available'], 'фільтр «Доступні» — лише група «Доступні»');
  assert.equal(all.counts.simple + all.counts.composite + all.counts.complex, all.counts.all);
  assert.deepEqual(all.groups.map(group => group.id), ['available', 'personal', 'unavailable']);
  const missing = catalogView(entries, { filter: 'unavailable' });
  assert.ok(missing.items.length > 0 && missing.items.every(item => !item.available && item.reason));
  const fuel = catalogView(entries, { query: 'пальне' });
  assert.ok(fuel.items.length > 0 && fuel.items.length < entries.length);
  assert.equal(fuel.counts.all, fuel.items.length, 'лічильники кнопок рахують із запитом');
  assert.equal(catalogView(entries, { query: 'жодного-такого' }).items.length, 0);
});

test('каталог: рядки картки й «додасть: …» для недоступного модуля', () => {
  const entries = catalogFor(dataset, plain);
  const meta = catalogMeta(entries[0]);
  assert.deepEqual(meta.map(([label]) => label), ['Вид:', 'Потрібні стовпці:', 'Типовий розмір:', 'Таблиця:', 'Копії:']);
  assert.ok(meta.every(([, value]) => value));
  assert.equal(addsText({ available: false, reasonKind: 'columns', adds: ['Залишок', 'Норма'], placeLabel: 'у книгу ПММ' }), 'додасть: «Залишок», «Норма» — у книгу ПММ');
  assert.equal(addsText({ available: false, reasonKind: 'columns', adds: ['Залишок'] }), 'додасть: «Залишок»');
  assert.equal(addsText({ available: true, reasonKind: 'columns', adds: ['Залишок'] }), null);
  assert.equal(addsText({ available: false, reasonKind: 'file', adds: ['Залишок'] }), null);
  const unavailable = entries.find(entry => !entry.available);
  assert.ok(unavailable.reason, 'недоступний модуль каже чому');
});

test('застарілі модулі: змінений файл — модулі його таблиць; новий чи зниклий файл — усі з даних; персоналізація — ніколи', () => {
  assert.equal(staleInstances(dataset, plain, { added: [], removed: [], changed: [] }).size, 0);
  assert.equal(staleInstances(dataset, plain, null).size, 0);
  const roster = staleInstances(dataset, plain, { added: [], removed: [], changed: [MODULE_SHEET_FILES.roster] });
  assert.ok(roster.has(idOf(plain, 'kpi-people')), 'модуль осіб бере дані з розрахунку');
  assert.ok(!roster.has(idOf(plain, 'p-carousel')), 'карусель — персоналізація');
  const added = staleInstances(dataset, plain, { added: ['Нова.xlsx'], removed: [], changed: [] });
  const personal = new Set(['p-carousel', 'p-text', 'p-image']);
  for (const inst of plain.layout.instances) assert.equal(added.has(inst.id), !personal.has(inst.moduleId), inst.moduleId);
  const gone = staleInstances(dataset, plain, { added: [], removed: [MODULE_SHEET_FILES.fuel], changed: [] });
  assert.equal(gone.size, added.size);
});

test('рішення теки: набір даних будується заново лише коли змінилися рішення', () => {
  assert.equal(decisionsChanged(plain, core.setPeriod(plain, { mode: 'week' })), false);
  assert.equal(decisionsChanged(plain, { ...plain, decisions: { ...plain.decisions, links: { x: 'accepted' } } }), true);
  assert.equal(decisionsChanged(null, null), false);
});

/* ------------------------------------------------------------------ конструктор (easybase-edit-core.js) */

const MIXES = [
  [2, 2, 2, 2, 2, 2], [4, 4, 4], [6, 6], [8, 4], [4, 8], [12], [2, 4, 6], [6, 2, 4, 12, 8, 2, 2], [12, 6, 6, 2, 2, 8], [8, 2, 2, 12, 4, 4, 4],
];
const cardsOf = widths => widths.map((w, i) => ({ id: `c${i + 1}`, w }));
const idsOf = state => state.layout.instances.map(inst => inst.id);
const withDecisions = patch => ({ ...plain, decisions: { ...plain.decisions, ...patch } });
const withLayout = patch => ({ ...plain, layout: { ...plain.layout, ...patch } });

test('конструктор: місце модуля на сітці з 12 колонок — перед і після кожної картки за будь-якої суміші ширин 2/4/6/8/12', () => {
  for (const widths of MIXES) {
    const { boxes, grid } = gridBoxes(cardsOf(widths));
    assert.equal(boxes.length, widths.length);
    boxes.forEach((box, i) => {
      const tall = box.right - box.left > (grid.right - grid.left) * TALL_SHARE;
      // «Висока» лише картка на всю ширину (12): 8 колонок — 66 % сітки, тож там вирішує горизонталь.
      assert.equal(tall, widths[i] === 12, `${widths}: картка ${i}`);
      const midX = (box.left + box.right) / 2;
      const midY = (box.top + box.bottom) / 2;
      const before = tall ? { x: midX, y: box.top + 8 } : { x: box.left + 8, y: midY };
      const after = tall ? { x: midX, y: box.bottom - 8 } : { x: box.right - 8, y: midY };
      assert.equal(dropSlot(boxes, before, grid), i, `${widths}: перед карткою ${i}`);
      assert.equal(dropSlot(boxes, after, grid), i + 1, `${widths}: після картки ${i}`);
    });
  }
  // Ряди моделі — ті самі, що рахує gridRows для вирівнювання KPI.
  const instancesMix = cardsOf([8, 4, 12, 6, 6, 2, 2, 2, 2, 2, 2, 4]);
  const tops = [...new Set(gridBoxes(instancesMix).boxes.map(box => box.top))];
  assert.equal(tops.length, gridRows(instancesMix, 12).length);
});

test('конструктор: над проміжком вирішує найближча картка; поза сіткою модуль лишається на місці; порожня сітка — перше місце', () => {
  const { boxes, grid } = gridBoxes(cardsOf([4, 4, 2]));
  // Проміжок 16 px між першою й другою карткою: 4 px від першої — вирішує вона (точка праворуч від середини).
  assert.equal(dropSlot(boxes, { x: boxes[0].right + 4, y: 100 }, grid), 1);
  assert.equal(dropSlot(boxes, { x: boxes[1].left - 4, y: 100 }, grid), 1);
  // Порожнє місце праворуч від останньої картки неповного ряду — у кінець.
  assert.equal(dropSlot(boxes, { x: grid.right - 4, y: 100 }, grid), 3);
  // Під сіткою ще 80 px — найближча картка ряду; далі, ліворуч чи згори поза відступами — на місці (undefined).
  assert.equal(dropSlot(boxes, { x: boxes[1].left + 5, y: grid.bottom + GRID_MARGIN.bottom - 1 }, grid), 1);
  assert.equal(dropSlot(boxes, { x: 100, y: grid.bottom + GRID_MARGIN.bottom + 1 }, grid), undefined);
  assert.equal(dropSlot(boxes, { x: grid.left - GRID_MARGIN.side - 1, y: 100 }, grid), undefined);
  assert.equal(dropSlot(boxes, { x: grid.right + GRID_MARGIN.side + 1, y: 100 }, grid), undefined);
  assert.equal(dropSlot(boxes, { x: 100, y: grid.top - GRID_MARGIN.top - 1 }, grid), undefined);
  assert.equal(dropSlot(boxes, { x: grid.left - GRID_MARGIN.side + 1, y: 100 }, grid), 0);
  assert.equal(dropSlot([], { x: 10, y: 10 }, grid), 0);
  assert.equal(dropSlot(boxes, null, grid), undefined);
  assert.deepEqual({ ...GRID_MARGIN }, { side: 16, top: 40, bottom: 80 });
  assert.deepEqual([DRAG_THRESHOLD, EDGE_SCROLL, DROP_PAUSE, TALL_SHARE], [6, 84, 160, 0.7]);
  // Самопрокрутка біля країв вікна (84 px): чим ближче до краю, тим швидше; посередині — нічого.
  assert.deepEqual([edgeScroll(10, 800), edgeScroll(83, 800), edgeScroll(84, 800), edgeScroll(400, 800), edgeScroll(716, 800), edgeScroll(790, 800)],
    [-13, -1, 0, 0, 0, 13]);
});

test('конструктор: місце з dropSlot — це toIndex для move (карток без тієї, яку несуть)', () => {
  const list = plain.layout.instances;
  const source = list[0];
  const rest = list.filter(inst => inst.id !== source.id);
  const { boxes, grid } = gridBoxes(rest);
  // Під нижньою половиною «Бази даних» (12 колонок) — у кінець.
  const last = boxes[boxes.length - 1];
  const end = dropSlot(boxes, { x: (last.left + last.right) / 2, y: last.bottom - 5 }, grid);
  assert.equal(end, rest.length);
  assert.deepEqual(idsOf(core.move(plain, source.id, end)), [...rest.map(inst => inst.id), source.id]);
  // Перед третьою карткою.
  const third = boxes[2];
  const slot = dropSlot(boxes, { x: third.left + 4, y: (third.top + third.bottom) / 2 }, grid);
  assert.equal(slot, 2);
  assert.deepEqual(idsOf(core.move(plain, source.id, slot)).slice(0, 4), [rest[0].id, rest[1].id, source.id, rest[2].id]);
  // Відпущено там, де стояв: порядок той самий.
  assert.deepEqual(idsOf(core.move(plain, source.id, 0)), idsOf(plain));
});

test('конструктор: модуль із каталогу стає туди, куди його відпустили; п’ята копія — відмова з точним текстом', () => {
  const id = 'kpi-files';
  assert.equal(idOf(plain, id), undefined, 'модуля немає на типовому дашборді');
  const n = plain.layout.instances.length;
  for (const index of [0, 5, n]) {
    const next = core.place(plain, id, index);
    assert.equal(next.layout.instances.length, n + 1);
    assert.equal(next.layout.instances[index].moduleId, id, `місце ${index}`);
    assert.equal(next.lastId, next.layout.instances[index].id);
    assert.deepEqual(idsOf(next).filter(item => item !== next.lastId), idsOf(plain), 'решта — у тому самому порядку');
  }
  assert.equal(core.place(plain, id, 999).layout.instances[n].moduleId, id, 'далі за кінець — у кінець');
  assert.equal(core.place(plain, id).layout.instances[n].moduleId, id, 'без місця («Поставити») — у кінець');
  let full = plain;
  for (let i = 0; i < COPY_LIMIT; i += 1) full = core.place(full, id, 0);
  const fifth = core.place(full, id, 3);
  assert.equal(fifth.notice.text, MSG.copyLimit);
  assert.deepEqual(idsOf(fifth), idsOf(full));
  assert.equal(core.place(plain, 'немає-такого', 0).notice.text, MSG.unknownModule);
  assert.equal(placedText('Файли теки'), 'Модуль «Файли теки» поставлено на дашборд.');
});

test('конструктор: крок стрілками — ←/↑ назад, →/↓ уперед; на краях модуль стоїть, і про це сказано', () => {
  assert.deepEqual(['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End', 'Enter', ' '].map(nudgeKey), [-1, -1, 1, 1, 0, 0, 0, 0]);
  const list = plain.layout.instances;
  const n = list.length;
  const [first, last, mid] = [list[0].id, list[n - 1].id, list[3].id];
  assert.deepEqual(nudgePlan(list, first, -1), { from: 0, to: 0, n, edge: 'first' });
  assert.deepEqual(nudgePlan(list, last, 1), { from: n - 1, to: n - 1, n, edge: 'last' });
  assert.deepEqual(nudgePlan(list, first, 1), { from: 0, to: 1, n, edge: null });
  assert.deepEqual(nudgePlan(list, mid, -1), { from: 3, to: 2, n, edge: null });
  assert.deepEqual(nudgePlan(list, mid, 0), { from: 3, to: 3, n, edge: null });
  assert.equal(nudgePlan(list, 'немає', 1), null);
  assert.deepEqual([edgeText('first'), edgeText('last'), edgeText(null)], ['Модуль уже перший.', 'Модуль уже останній.', '']);
  // Ядро робить той самий крок, а на краю нічого не змінює.
  for (const [id, dir] of [[first, 1], [mid, -1], [mid, 1], [last, -1]]) {
    assert.equal(idsOf(core.nudge(plain, id, dir)).indexOf(id), nudgePlan(list, id, dir).to, `${id} ${dir}`);
  }
  assert.deepEqual(idsOf(core.nudge(plain, first, -1)), idsOf(plain));
  assert.deepEqual(idsOf(core.nudge(plain, last, 1)), idsOf(plain));
  assert.equal(positionText('Кадри', 2, 20), 'Модуль «Кадри» тепер 3-й із 20.');
});

test('конструктор: знімок — «Прийняти» лишає зміни, «Не приймати» повертає знімок дослівно, «Редагувати далі» нічого не міняє', () => {
  const snap = takeSnapshot(plain);
  assert.ok(Object.isFrozen(snap));
  assert.equal(isDirty(plain, snap), false);
  const list = plain.layout.instances;
  let edited = core.move(plain, list[0].id, 5);
  edited = core.resize(edited, list[1].id, 12);
  edited = core.setStyle(edited, list[1].id, 'branch');
  edited = core.remove(edited, list[10].id);
  edited = core.place(edited, 'kpi-files', 2);
  assert.equal(isDirty(edited, snap), true);
  // «Редагувати далі»: стан і знімок ті самі, зміни все ще не прийнято.
  assert.equal(isDirty(edited, snap), true);
  const accepted = finishEdit(edited, snap, true);
  assert.equal(accepted.state, edited);
  assert.deepEqual([accepted.changed, accepted.text], [true, EDIT_TEXT.accepted]);
  const dropped = finishEdit(edited, snap, false);
  assert.deepEqual(dropped.state, { ...plain, notice: null, lastId: null });
  assert.deepEqual(dropped.state, snap.state);
  assert.deepEqual([dropped.changed, dropped.text], [true, EDIT_TEXT.discarded]);
  dropped.state.layout.instances.pop();
  assert.equal(snap.state.layout.instances.length, list.length, 'знімок — окрема копія');
  // Нічого не змінено: без повідомлення.
  assert.deepEqual(finishEdit(plain, snap, true), { state: plain, changed: false, text: null });
  assert.equal(finishEdit(plain, snap, false).text, null);
  // Період, фільтри й зв'язки таблиць у конструкторі записуються одразу: «Не приймати» їх не чіпає.
  let mixed = core.setPeriod(edited, { mode: 'week' });
  mixed = core.addFilter(mixed, { role: 'unit', value: '1 АЕ' });
  mixed = { ...mixed, decisions: { ...mixed.decisions, links: { accepted: ['l1'], declined: [], maps: {} } } };
  const back = discard(mixed, snap);
  assert.deepEqual(back.layout.instances, list);
  assert.deepEqual(back.layout.period, { mode: 'week' });
  assert.deepEqual(back.layout.filters, mixed.layout.filters);
  assert.deepEqual(back.decisions.links, mixed.decisions.links);
  // Поки конструктор відкритий, документ теки отримує те, що дало б «Не приймати»; поза ним — сам стан.
  assert.deepEqual(persistable(mixed, snap), back);
  assert.equal(persistable(mixed, null), mixed);
  assert.equal(discard(mixed, null), mixed);
});

test('конструктор: «змінено» — модулі, каруселі, «Таблицею» й стовпці з документа теки (Q8); не період, фільтри, зв’язки й лічильник id', () => {
  const snap = takeSnapshot(plain);
  const list = plain.layout.instances;
  const carousel = idOf(plain, 'p-carousel');
  for (const [label, state] of [
    ['період', core.setPeriod(plain, { mode: 'week' })],
    ['фільтр', core.addFilter(plain, { role: 'unit', value: '1 АЕ' })],
    ['зв’язок', withDecisions({ links: { accepted: ['l1'], declined: [], maps: {} } })],
    ['лічильник id', withLayout({ seq: 99 })],
    ['службові поля', { ...plain, notice: { tone: 'warn', text: 'x' }, lastId: 'i3' }],
  ]) assert.equal(isDirty(state, snap), false, label);
  for (const [label, state] of [
    ['схований стовпець', withDecisions({ hiddenColumns: ['таблиця.xlsx|аркуш|наліт'] })],
    ['доданий стовпець', withDecisions({ addedColumns: [{ id: 'c1', tableKey: 'таблиця.xlsx|аркуш', label: 'Наліт', role: 'hours', addedBy: 'kpi-hours', place: 'main' }] })],
    ['роль стовпця', withDecisions({ roles: { 'таблиця.xlsx|аркуш|наліт': 'confirmed' } })],
    ['«Таблицею»', core.setTableView(plain, list[6].id, true)],
    ['карусель', core.setCarouselAuto(plain, carousel, false)],
    ['ширина', core.resize(plain, list[7].id, 8)],
    ['порядок', core.nudge(plain, list[0].id, 1)],
    ['новий модуль', core.place(plain, 'kpi-files', 0)],
    ['прибраний модуль', core.remove(plain, list[4].id)],
  ]) assert.equal(isDirty(state, snap), true, label);
  // Повернули модуль на старе місце — знову «не змінено».
  assert.equal(isDirty(core.nudge(core.nudge(plain, list[0].id, 1), list[0].id, -1), snap), false);
  // Порядок полів у записах і порядок схованих стовпців значення не мають.
  const reordered = withLayout({ instances: list.map(inst => Object.fromEntries(Object.entries(inst).reverse())) });
  assert.equal(editKey(reordered), editKey(plain));
  assert.equal(editKey(withDecisions({ hiddenColumns: ['б', 'а'] })), editKey(withDecisions({ hiddenColumns: ['а', 'б'] })));
  assert.equal(isDirty(core.nudge(plain, list[0].id, 1), null), false, 'без знімка конструктор закрито');
});

test('конструктор: «Повернути типовий дашборд» — типовий розклад; період, фільтри й рішення лишаються; «Не приймати» повертає все', () => {
  let custom = core.remove(plain, idOf(plain, 'records'));
  custom = core.place(custom, 'kpi-files', 0);
  custom = core.setPeriod(custom, { mode: 'month' });
  custom = core.addFilter(custom, { role: 'unit', value: '2 АЕ' });
  custom = { ...custom, decisions: { ...custom.decisions, hiddenColumns: ['таблиця.xlsx|аркуш|наліт'] } };
  const before = JSON.stringify(custom);
  const snap = takeSnapshot(custom);
  const reset = resetToDefault(custom, TODAY);
  const fresh = defaultLayout(TODAY);
  assert.equal(JSON.stringify(custom), before, 'вхідний стан не змінено');
  for (const key of ['instances', 'carousel', 'tables', 'seq']) assert.deepEqual(reset.layout[key], fresh[key], key);
  assert.deepEqual(reset.layout.period, { mode: 'month' });
  assert.deepEqual(reset.layout.filters, custom.layout.filters);
  assert.deepEqual(reset.decisions, custom.decisions);
  assert.equal(isDirty(reset, snap), true);
  assert.deepEqual(finishEdit(reset, snap, false).state, snap.state, '«Не приймати» скасовує повернення');
  assert.equal(isDirty(resetToDefault(plain, TODAY), takeSnapshot(plain)), false, 'типовий і так типовий');
  assert.equal(EDIT_TEXT.reset, 'Повернути типовий дашборд');
  assert.equal(RESET.title, 'Повернути типовий розклад?');
  assert.equal(`${RESET.title} ${RESET.text}`.startsWith(DOC_MSG.reset), true, 'текст плану, §1.8');
  assert.equal(RESET.text, 'Модулі й налаштування цієї теки зникнуть. Таблиці й ваші рішення про стовпці та зв’язки не зміняться. '
    + 'До того як ви приймете зміни, «Не приймати» поверне дашборд, який був до конструктора.');
  assert.deepEqual([RESET.cancel, RESET.confirm, RESET.done], ['Скасувати', 'Повернути', 'Повернуто типовий розклад. Зміни ще не прийнято.']);
});

test('конструктор: тексти — смуга, «Прийняти зміни?», «⠿», перетягування (дослівно з прототипу)', () => {
  assert.deepEqual({ ...LEAVE }, { title: 'Прийняти зміни?', stay: 'Редагувати далі', discard: 'Не приймати', accept: 'Прийняти' });
  const tail = 'Якщо не приймати, модулі, їхні налаштування й стовпці повернуться до того, що було до конструктора. Період, фільтри й зв’язки таблиць залишаться такими, як зараз.';
  assert.equal(leaveText(), `У конструкторі ви змінили дашборд. Прийняті зміни збережуться для цієї теки. ${tail}`);
  assert.equal(leaveText(true), `У конструкторі ви змінили дашборд. Дані профілю закриті: прийняті зміни діятимуть лише до кінця сеансу. ${tail}`);
  assert.equal(EDIT_TEXT.lead, 'Конструктор. ');
  assert.equal(EDIT_TEXT.bar, 'Перетягуйте модулі за «⠿» або рухайте кнопками «←» і «→». Розмір, вид і колір — у меню «⋯». Зміни ще не прийнято.');
  assert.equal(EDIT_TEXT.done, 'Завершити');
  assert.equal(EDIT_TEXT.catalog, 'Каталог модулів');
  assert.equal(EDIT_TEXT.enter, 'Конструктор увімкнено. Зміни зберігаються лише після того, як ви їх приймете.');
  assert.equal(EDIT_TEXT.accepted, 'Зміни прийнято.');
  assert.equal(EDIT_TEXT.discarded, 'Зміни не прийнято: модулі повернуто до вигляду, який був до конструктора. Період і фільтри залишилися як зараз.');
  assert.equal(EDIT_TEXT.cancelled, 'Перетягування скасовано.');
  assert.equal(EDIT_TEXT.outside, 'Модуль залишився на місці: його відпущено поза сіткою.');
  assert.equal(EDIT_TEXT.dropHere, 'Модуль стане тут');
  assert.deepEqual([EDIT_TEXT.handle, EDIT_TEXT.left, EDIT_TEXT.right, EDIT_TEXT.catalogDrag],
    ['Перетягнути', 'Пересунути ліворуч', 'Пересунути праворуч', 'Перетягнути на дашборд']);
  assert.equal(handleLabel('Кадри'), 'Перетягнути модуль «Кадри». Стрілки на клавіатурі пересувають його');
  assert.equal(liftText('Кадри'), 'Модуль «Кадри» піднято. Відпустіть його над потрібним місцем. Клавіша Esc скасовує.');
  assert.equal(stayText('Кадри'), 'Модуль «Кадри» залишився на місці.');
});

test('персоналізація на картці: поля банера, напису й зображення по порядку; число банера — лише з даних', () => {
  assert.deepEqual([...PERSONAL_EDIT], ['p-banner', 'p-text', 'p-image']);
  assert.deepEqual(personalFields('p-text'), [
    { type: 'text', key: 'heading', label: 'Заголовок', max: 80 },
    { type: 'area', key: 'text', label: 'Текст', max: 280 },
  ]);
  assert.deepEqual(personalFields('p-banner'), [
    { type: 'text', key: 'heading', label: 'Заголовок', max: 80 },
    { type: 'area', key: 'text', label: 'Текст', max: 280 },
    { type: 'source', key: 'source', label: 'Показник' },
    { type: 'number', key: 'number', label: 'Число', hint: 'Число береться з даних. Вписати його вручну не можна.' },
  ]);
  assert.equal(MSG.bannerNumber, 'Число береться з даних. Вписати його вручну не можна.');
  assert.deepEqual(personalFields('p-image'), [
    { type: 'art', key: 'art', label: 'Зображення' },
    { type: 'text', key: 'caption', label: 'Підпис', max: 80 },
  ]);
  for (const moduleId of ['p-carousel', 'p-smart', 'kpi-files', 'нема']) assert.deepEqual(personalFields(moduleId), [], moduleId);
  assert.equal(personalGroupLabel('Банер'), 'Налаштування модуля «Банер»');
  assert.equal(PERSONAL_TEXT.unavailable, ' — немає на цих таблицях');
  // «Показник»: недоступний видно, але обрати не можна; поточний позначено.
  const sources = core.bannerSources(plain);
  const options = bannerSourceOptions(sources, sources[0].id);
  assert.equal(options.length, sources.length);
  assert.ok(options.length > 2);
  for (const [i, option] of options.entries()) {
    assert.equal(option.id, sources[i].id);
    assert.equal(option.disabled, !sources[i].available);
    assert.equal(option.label, sources[i].available ? sources[i].title : `${sources[i].title} — немає на цих таблицях`);
    assert.equal(option.selected, i === 0);
  }
  assert.ok(options.some(option => option.disabled) && options.some(option => !option.disabled), 'на синтетичній теці є й доступні, й ні');
  assert.deepEqual(bannerSourceOptions(null, 'x'), []);
  // Число банера без показника: поле порожнє, підказка — чому, а з показником — лише «береться з даних».
  const missing = sources.find(source => !source.available);
  const present = sources.find(source => source.available);
  const placed = core.place(plain, 'p-banner');
  const bannerId = placed.layout.instances.at(-1).id;
  const gone = core.viewFor(bannerId, core.setSettings(placed, bannerId, { source: missing.id }));
  assert.notEqual(gone.status, 'ok');
  assert.equal(gone.view, null);
  assert.ok(gone.meta.hint, 'у виду є причина');
  assert.equal(bannerNumberHint(gone), `Число береться з даних. Вписати його вручну не можна. Зараз числа немає: ${gone.meta.hint}`);
  const shown = core.viewFor(bannerId, core.setSettings(placed, bannerId, { source: present.id }));
  assert.equal(shown.status, 'ok');
  assert.equal(bannerNumberHint(shown), MSG.bannerNumber);
  assert.equal(bannerNumberHint({ status: 'error', meta: { statusText: 'Не вдалося прочитати таблицю' } }),
    'Число береться з даних. Вписати його вручну не можна. Зараз числа немає: Не вдалося прочитати таблицю');
  assert.equal(bannerNumberHint({ status: 'empty', meta: {} }), MSG.bannerNumber);
  assert.equal(bannerNumberHint(null), MSG.bannerNumber);
  assert.equal(PERSONAL_TEXT.noNumber, 'Зараз числа немає:');
  // Зображення: три вбудовані малюнки, жодного завантаження.
  assert.deepEqual(artOptions('grid'), [
    { key: 'contour', label: 'Горизонталі', current: false }, { key: 'grid', label: 'Сітка', current: true }, { key: 'bars', label: 'Навскісні смуги', current: false },
  ]);
});

test('персоналізація на картці: правки — частина змін конструктора; «Не приймати» повертає, «Прийняти» лишає; число не вписати', () => {
  let state = core.place(plain, 'p-banner', 0);
  state = core.place(state, 'p-text', 1);
  state = core.place(state, 'p-image', 2);
  const banner = idOf(state, 'p-banner');
  const text = idOf(state, 'p-text');
  const image = idOf(state, 'p-image');
  const snap = takeSnapshot(state);
  for (const [label, next] of [
    ['заголовок банера', core.setSettings(state, banner, { heading: 'Наш банер' })],
    ['текст напису', core.setSettings(state, text, { text: 'Дрібний текст' })],
    ['зображення', core.setSettings(state, image, { art: 'bars' })],
    ['підпис', core.setSettings(state, image, { caption: 'Підпис' })],
  ]) assert.equal(isDirty(next, snap), true, label);
  // Задовгий текст обрізається ядром до меж полів.
  const long = core.setSettings(state, text, { heading: 'щ'.repeat(200), text: 'ю'.repeat(400) });
  const settings = long.layout.instances.find(inst => inst.id === text).settings;
  assert.deepEqual([settings.heading.length, settings.text.length], [80, 280]);
  // Число банера не є налаштуванням: його не вписати.
  const typed = core.setSettings(state, banner, { number: '999', valueText: '999' });
  assert.equal(isDirty(typed, snap), false);
  assert.equal(core.viewFor(banner, typed).view?.valueText, core.viewFor(banner, state).view?.valueText);
  // Повернули текст як був — знову «не змінено».
  const before = state.layout.instances.find(inst => inst.id === text).settings.heading ?? '';
  assert.equal(isDirty(core.setSettings(core.setSettings(state, text, { heading: 'інше' }), text, { heading: before }), snap), false);
  const edited = core.setSettings(state, banner, { heading: 'Наш банер', text: 'Дрібний текст' });
  assert.equal(finishEdit(edited, snap, false).state.layout.instances.find(inst => inst.id === banner).settings.heading,
    state.layout.instances.find(inst => inst.id === banner).settings.heading);
  assert.equal(finishEdit(edited, snap, true).state.layout.instances.find(inst => inst.id === banner).settings.heading, 'Наш банер');
  // Поки конструктор відкритий, у документ теки йде стан без правок.
  assert.deepEqual(persistable(edited, snap).layout.instances, state.layout.instances);
});

test('карусель у конструкторі: «↑» «↓» і стрілки, краї, «✕», «Додати» з дашборда й каталогу; усе — зміни конструктора', () => {
  assert.deepEqual([slideKey('ArrowUp'), slideKey('ArrowDown'), slideKey('ArrowLeft'), slideKey('Enter')], [-1, 1, 0, 0]);
  assert.deepEqual(slidePlan(3, 1, -1), { from: 1, to: 0, n: 3, edge: null });
  assert.deepEqual(slidePlan(3, 1, 1), { from: 1, to: 2, n: 3, edge: null });
  assert.deepEqual(slidePlan(3, 0, -1), { from: 0, to: 0, n: 3, edge: 'first' });
  assert.deepEqual(slidePlan(3, 2, 1), { from: 2, to: 2, n: 3, edge: 'last' });
  assert.equal(slidePlan(3, 3, 1), null);
  assert.equal(slidePlan(0, 0, 1), null);
  assert.deepEqual([slideEdgeText('first'), slideEdgeText('last')], ['Модуль уже перший у каруселі.', 'Модуль уже останній у каруселі.']);
  assert.equal(slideMovedText('Вислуга років', 0, 3), 'Модуль «Вислуга років» тепер 1-й з 3 у каруселі.');
  assert.equal(slideRemovedText('Вислуга років'), 'Модуль «Вислуга років» прибрано з каруселі.');
  assert.equal(slideAddedText('Вислуга років'), 'Модуль «Вислуга років» додано до каруселі.');
  assert.deepEqual([SLIDE_TEXT.up, SLIDE_TEXT.down, SLIDE_TEXT.remove, SLIDE_TEXT.add, SLIDE_TEXT.onDash, SLIDE_TEXT.fromCat],
    ['Вище', 'Нижче', 'Прибрати з каруселі', 'Додати', 'На дашборді', 'З каталогу']);
  // Що можна додати: екземпляри (без каруселей і вже доданих), доступні модулі каталогу (без каруселі й уже доданих).
  const carousel = idOf(plain, 'p-carousel');
  const slides = core.slidesOf(plain, carousel);
  assert.deepEqual(slides.map(slide => slide.ref), ['age', 'service', 'hours-unit']);
  const catalog = catalogFor(dataset, plain);
  const groups = slideAddGroups({ instances: plain.layout.instances, catalog, slides });
  assert.deepEqual(groups.map(group => group.label), ['На дашборді', 'З каталогу']);
  const dashRefs = groups[0].options.map(option => option.ref);
  assert.deepEqual(dashRefs, plain.layout.instances.filter(inst => inst.moduleId !== 'p-carousel').map(inst => inst.id));
  const catRefs = groups[1].options.map(option => option.ref);
  assert.ok(!catRefs.includes('p-carousel') && !catRefs.some(ref => ['age', 'service', 'hours-unit'].includes(ref)));
  assert.ok(catRefs.every(ref => catalog.find(entry => entry.id === ref)?.available));
  // Копія модуля на дашборді підписана; додане зникає зі списку; нема чого — немає груп.
  const copied = core.copy(plain, plain.layout.instances[0].id);
  const copyId = copied.lastId;
  const withCopy = slideAddGroups({ instances: copied.layout.instances, catalog, slides })[0].options;
  assert.match(withCopy.find(option => option.ref === copyId).label, / · копія 2$/u);
  const added = core.addSlide(plain, carousel, plain.layout.instances[0].id);
  assert.ok(!slideAddGroups({ instances: added.layout.instances, catalog, slides: core.slidesOf(added, carousel) })[0].options
    .some(option => option.ref === plain.layout.instances[0].id));
  assert.deepEqual(slideAddGroups({ instances: [], catalog: [], slides: [] }), []);
  // Кожна правка каруселі — «змінено»; «Не приймати» повертає порядок.
  const snap = takeSnapshot(plain);
  const moved = core.moveSlide(plain, carousel, 1, 0);
  assert.deepEqual(core.slidesOf(moved, carousel).map(slide => slide.ref), ['service', 'age', 'hours-unit']);
  for (const [label, next] of [['порядок', moved], ['прибрано', core.removeSlide(plain, carousel, 2)], ['додано', added],
    ['з каталогу', core.addSlide(plain, carousel, catRefs[0])]]) assert.equal(isDirty(next, snap), true, label);
  assert.deepEqual(core.slidesOf(finishEdit(moved, snap, false).state, carousel).map(slide => slide.ref), ['age', 'service', 'hours-unit']);
  // Карусель у карусель і повтор — відмова.
  assert.equal(core.addSlide(plain, carousel, carousel).notice?.tone, 'warn');
  assert.equal(core.addSlide(plain, carousel, 'age').notice?.tone, 'warn');
});

/* ------------------------------------------------------------------ текстові контракти DOM-частини */

const dash = read('src/workspace/easybase/easybase-dashboard.js');
const easybaseFiles = readdirSync(new URL('../src/workspace/easybase/', import.meta.url)).filter(name => /\.(?:js|css)$/u.test(name));

test('дашборд easyBASE: власні стилі, без каталогу модулів EasyWAR і без старого дашборда', () => {
  for (const name of easybaseFiles) {
    const source = read(`src/workspace/easybase/${name}`);
    assert.doesNotMatch(source, /dashboard-module-catalog\.css/u, name);
    assert.doesNotMatch(source, /from '\.\.\/tables-dashboard\.js'/u, name);
  }
  assert.match(read('src/workspace/easybase/app.js'), /import '\.\/easybase-modules\.css';/);
  assert.doesNotMatch(read('src/workspace/tables.js'), /tables-dashboard\.js/);
  assert.match(read('src/workspace/tables.js'), /import\('\.\/easybase\/easybase-dashboard\.js'\)/);
  assert.match(dash, /export function mountEasybaseDashboard\(root, \{/);
  assert.match(dash, /return \{ refresh, setView, checkStale, dispose, leave, isDirty: dirty, editing, files \};/);
  assert.match(dash, /raw = await loadFolder\(api, folderId, raw\);/);
  assert.match(dash, /createEasybaseStore\(\{ profile, folderId, today: ui\.today/);
});

test('дашборд easyBASE: шапка, період, фільтри, примітка, каталог', () => {
  for (const text of ["'Оновити'", "'Каталог модулів'", "'Конструктор'", 'store.saveUi({ motion: ui.motion })',
    'periodOptions(mode)', "class: 'eb-input eb-period-select'", "field('з', from), field('по', to)", 'range.text',
    "'Скинути всі'", 'filters.length >= 2', 'PHONES_NOTE', "'Назва модуля або стовпця…'", "'Поставити'", 'core.place(state, moduleId)',
    'charts.preview(', 'addsText(entry)', 'catalogMeta(entry)']) {
    assert.ok(dash.includes(text), `немає ${text}`);
  }
  // P6: «За стовпцями» вже не заглушка — перемикач вигляду каталогу, стовпці таблиці, «Додати стовпці…» на картці,
  // «Відкрити в EasyGreen» під «Немає даних»; діалог уміє попередження (alertdialog) і власний вміст.
  for (const text of ['COLUMNS_TEXT.modules', 'COLUMNS_TEXT.view', "'cat-view:columns'", "{ 'aria-pressed': String(byColumns) }", 'columns.fill(list)',
    'columns.addButton(entry)', 'columns.catalogNotes(entry)', 'columns.decorateState(chart, inst.moduleId, res,',
    "role: options.alert ? 'alertdialog' : 'dialog'", 'options.build?.(box, done)', "first ??= box.querySelector('[data-autofocus]')", 'api.openInEditor(folderId, fileName)']) {
    assert.ok(dash.includes(text), `немає ${text}`);
  }
  assert.ok(!dash.includes('CONSTRUCTOR_SOON') && !dash.includes("'aria-disabled': 'true', title"), '«За стовпцями» без заглушки «з’явиться в наступному кроці»');
  // Тости — одна ввічлива жива область.
  assert.match(dash, /el\('div', \{ class: 'eb-sr', 'aria-live': 'polite', 'aria-atomic': 'true' \}\)/);
  assert.equal((dash.match(/'aria-live'/g) ?? []).length, 1);
});

test('«Льотний склад»: фільтри дашборда — смужка, «Скинути всі», записи для карток, примітка про фільтри без граф', () => {
  assert.equal(PEOPLE_NO_FILTERS, 'Фільтрів немає. Їх додають на дашборді — натисканням на значення в модулі.');
  assert.equal(peopleRefs(core.peopleList(plain, '')), null, 'без фільтрів картки не відбираються');
  const rank = dataset.people.find(person => person.rank)?.rank;
  const filtered = core.addFilter(plain, { role: 'rank', value: rank });
  const list = core.peopleList(filtered, '');
  const refs = peopleRefs(list);
  assert.ok(refs instanceof Set && refs.size >= list.rows.length, 'кожен рядок дає свої записи');
  assert.ok([...refs].every(ref => /\|r\d+$/u.test(ref)), 'посилання — «<таблиця>|r<рядок>»');
  assert.equal(peopleIgnoredText(list, filtered.layout.filters), null);
  assert.equal(peopleIgnoredText({ ignoredFilters: [{ role: 'klass', label: 'Клас' }] }, [{ role: 'klass', value: '1 клас', label: '1 клас' }]),
    'На цій вкладці не діють фільтри: Клас — 1 клас.');

  for (const text of ["buildChips('p')", 'PEOPLE_NO_FILTERS', "prefix === 'p' ? 'people-search' : periodKey()", '`${prefix}chip:${filter.role}`',
    '`${prefix}chips-clear`', 'peopleRefs(list)', 'peopleIgnoredText(list, state.layout.filters)', "core.peopleList(state, '')",
    'filters: () => peopleFilters()']) {
    assert.ok(dash.includes(text), `дашборд: немає ${text}`);
  }
  const hero = read('src/workspace/easybase/easybase-hero.js');
  assert.ok(hero.includes('filters: filters()'), 'createPeople передає фільтри в peopleView');
  const view = read('src/workspace/tables-people.js');
  for (const text of ["'data-fk': 'people-search'", "only: filters?.only ?? null", 'filters?.chips ?? null', 'filters?.note']) {
    assert.ok(view.includes(text), `peopleView: немає ${text}`);
  }
  assert.match(view, /Показано \$\{filtered\.length\} з \$\{people\.length\}/u, 'лік карток — після фільтрів дашборда');
});

test('дашборд easyBASE: «Весь доступний період» — примітка «Не враховано …», «Показати» і розкривний перелік', () => {
  const period = dash.slice(dash.indexOf('function buildPeriod()'), dash.indexOf('function buildChips('));
  assert.ok(period.includes("const outliers = mode === 'all' ? buildOutliers() : null;"), 'лише у «Весь доступний період»');
  for (const text of ['const rows = outlierRows(dataset);', 'if (!rows.length) return null;', 'outlierNote(rows.length)',
    "open ? OUTLIERS_HIDE : OUTLIERS_SHOW, 'outliers-toggle'", "ui.outliers = !ui.outliers; render('outliers-toggle');",
    "'aria-expanded': String(open), 'aria-controls': OUTLIERS_ID", "id: OUTLIERS_ID, 'aria-label': OUTLIERS_LABEL, hidden: !open",
    'row.dateText', 'row.what', 'row.where', 'row.reasonText']) {
    assert.ok(period.includes(text), `перелік: немає ${text}`);
  }
  assert.ok(dash.includes("const OUTLIERS_ID = 'eb-outliers-list';") && dash.includes('outliers: false,'));
  const css = read('src/workspace/easybase/easybase-modules.css');
  assert.ok(css.includes('.ws-easybase .eb-outliers-list[hidden]{display:none}'));
  assert.ok(css.includes('.ws-easybase .eb-outliers{flex:1 1 100%;min-width:0}'));
  const phone = css.slice(css.indexOf('@media (max-width:700px){'), css.indexOf('}', css.indexOf('.ws-easybase .eb-period-hint{display:none}')) + 1);
  assert.doesNotMatch(phone, /eb-outliers/u, 'на телефоні примітку не сховано');
});

test('дашборд easyBASE: картки, стани, меню з клавіатури, карусель', () => {
  for (const text of ['stateText(\'loading\')', 'stateText(\'stale\')', 'charts.renderState(chart, res.status', 'meta.partial', 'meta.gap',
    'gotoTab(meta.opensTab)', "'aria-haspopup': 'dialog'", "event.key === 'Escape'", "event.key === 'ArrowDown' || event.key === 'ArrowUp'",
    'dropLayer(', "'Гортати самостійно'", 'countdownText(', "event.key === 'ArrowRight'", 'track.addEventListener(\'scroll\'',
    'document.hidden', "role: 'switch'", 'core.unitOptions()', "core.setSettings(state, id, { unit: select.value })"]) {
    assert.ok(dash.includes(text), `немає ${text}`);
  }
  // KPI-картка відкриває вкладку кліком, але не з кнопок, полів і позначок графіка.
  assert.ok(dash.includes("event.target.closest('button, a, input, select, textarea, label, [data-ebc-pick]')"));
  // Без руху карусель перескакує: плавне гортання вимикає CSS для data-motion="off" і «зменшити рух».
  assert.match(read('src/workspace/easybase/easybase-modules.css'), /\.ws-easybase\[data-motion="off"\] \*[^{]*\{[^}]*scroll-behavior:auto!important/);
});

test('дашборд easyBASE: конструктор — режим, «⠿» «←» «→», стрілки, смуга, вихід через «Прийняти зміни?»', () => {
  const slice = (from, to) => dash.slice(dash.indexOf(from), dash.indexOf(to));
  // «Конструктор» більше не заглушка: перемикач із aria-pressed; режим — data-mode="edit" на .ws-easybase.
  const head = slice('function buildHead()', 'function periodKey()');
  assert.ok(head.includes("button('eb-btn eb-btn--primary', 'Конструктор', 'edit-toggle', () => (ui.edit ? leave() : enterEdit()),"));
  assert.ok(head.includes("'aria-pressed': String(editing())"));
  assert.ok(!head.includes('CONSTRUCTOR_SOON') && !dash.includes("'eb-edit-soon'"));
  assert.ok(dash.includes("node.setAttribute('data-mode', 'edit')") && dash.includes("node.removeAttribute('data-mode')"));
  assert.match(read('src/workspace/easybase/easybase-modules.css'), /\.ws-easybase\[data-mode="edit"\] \.eb-mod\{border-style:dashed/);
  // Заглушка «Модуль стане тут» — на всю висоту рядка сітки (align-items:start лишав би порожнечу під нею):
  // інакше нерухомий вказівник над цією порожнечею перекидав її між двома місцями (рев'ю P5).
  assert.ok(read('src/workspace/easybase/easybase-modules.css').includes('.ws-easybase .eb-grid > .eb-drop{align-self:stretch}'));
  // Картка в конструкторі: «⠿» (перетягування й стрілки), «←» і «→» з назвами для читача екрана; назва не веде на вкладку.
  const card = slice('function buildCard(inst, jobs)', 'function drawChart(');
  for (const text of ["'⠿', `drag:${id}`", 'handleLabel(title)', "'←', `left:${id}`", "'→', `right:${id}`", '`${EDIT_TEXT.left}: ${title}`',
    '`${EDIT_TEXT.right}: ${title}`', 'const dir = nudgeKey(event.key);', "handle.addEventListener('pointerdown', event => startDrag(event,",
    'const canOpen = Boolean(meta.opensTab) && !edit;']) assert.ok(card.includes(text), `картка: немає ${text}`);
  // «Зв’язки» відкривають шторку «Зв’язки таблиць» (назва, клік по картці KPI, пункт меню), у конструкторі — ні;
  // смуга «Зв’язати» на картках пального — з easybase-links.js, шторка перемальовується разом із дашбордом.
  for (const text of ["const canPanel = !canOpen && meta.opensPanel === 'links' && !edit;", 'openLinks(`open:${id}`)', 'links.strip(inst, meta.linkSuggestion)']) {
    assert.ok(card.includes(text), `картка: немає ${text}`);
  }
  assert.ok(!dash.includes('function linkStrip('), 'смуга зв’язку — лише в easybase-links.js');
  assert.ok(dash.includes('if (part.panel) openLinks(`menu:${id}`); else gotoTab(part.tab);'));
  assert.ok(dash.includes('    syncMenu(menuTop);\n    links.sync();'), 'шторка зв’язків — з нового стану після перемальовування');
  assert.ok(dash.includes('if (options.back) layer.back = options.back;'), 'діалог повертає фокус туди, куди сказано');
  assert.ok(dash.includes('menuModel(m, { edit: editing(), style: inst.style })'), 'у конструкторі меню без «Відкрити вкладку»');
  // Смуга конструктора: текст прототипу, «Каталог модулів» (коли закритий), «Повернути типовий дашборд», «Завершити».
  const bar = slice('function buildEditBar()', 'function evenKpi(');
  for (const text of ["el('b', { text: EDIT_TEXT.lead }), EDIT_TEXT.bar", "EDIT_TEXT.catalog, 'edit-catalog'", "EDIT_TEXT.reset, 'edit-reset', askReset",
    "EDIT_TEXT.done, 'edit-done', () => leave()"]) assert.ok(bar.includes(text), `смуга: немає ${text}`);
  assert.ok(dash.includes('if (ui.edit) viewNode.append(buildEditBar());'));
  // Перетягування: вказівник (миша, перо, дотик), захоплення, поріг, самопрокрутка біля краю, Esc, «з’їдений» клік.
  const dnd = slice('function startDrag(event, src, capture)', '/* ------------------------------------------------------------------ читання теки */');
  for (const text of ['capture?.setPointerCapture?.(event.pointerId)', "window.addEventListener('pointermove', onDragMove, { passive: false });",
    "window.addEventListener('pointercancel', onDragCancel);", '< DRAG_THRESHOLD', 'edgeScroll(drag.y - view.top, view.height)', 'drag.scroller.scrollBy(0, step)', 'drag.scroller = scrollBox()', 'requestAnimationFrame(dragLoop)',
    'document.elementFromPoint(drag.x, drag.y)', 'dropSlot(cards.map(node => node.getBoundingClientRect())', 'now - drag.last < DROP_PAUSE',
    "src.el.setAttribute('data-dragging', '')", 'EDIT_TEXT.dropHere', "class: 'eb-mod eb-ghost'", 'say(liftText(src.title));',
    "window.addEventListener('click', eat, true);", 'toast(commit ? EDIT_TEXT.outside : EDIT_TEXT.cancelled);', 'core.move(state, src.id, index)',
    'stayText(src.title) : positionText(src.title, index, instances().length)', 'placeModule(src.id, index);', 'releasePointerCapture(d.pid)']) {
    assert.ok(dnd.includes(text), `перетягування: немає ${text}`);
  }
  assert.ok(dash.includes("if (drag && event.key === 'Escape') {"), 'Esc скасовує перетягування');
  assert.ok(dash.includes('if (drag) { renderLater = true; return; }'), 'поки модуль несуть, сітка не перебудовується');
  // Каталог у конструкторі: «⠿» і мишею за картку; з клавіатури — «Поставити»; модуль стає туди, куди відпустили.
  const cat = slice('function catCard(entry)', '/* ------------------------------------------------------------------ конструктор */');
  for (const text of ["'⠿', `cat-drag:${entry.id}`", "grip.addEventListener('pointerdown', event => startDrag(event, src, grip));", "card.setAttribute('draggable', 'true');",
    "event.pointerType !== 'mouse' || event.target.closest('button, input, select, a')", "'Поставити', `cat-place:${entry.id}`"]) assert.ok(cat.includes(text), `каталог: немає ${text}`);
  assert.ok(dash.includes('index == null ? core.place(state, moduleId) : core.place(state, moduleId, index)'));
  // Вихід: «Прийняти зміни?» з точними текстами і порядком кнопок; Escape у ньому = «Редагувати далі»; Escape поза шарами виходить.
  const leaveFn = slice('  function leave() {', '  function askReset() {');
  for (const text of ['title: LEAVE.title', 'text: leaveText(store.locked)', "{ label: LEAVE.stay, fk: 'leave-stay', run: () => resolve(false) }",
    "{ label: LEAVE.discard, cls: 'eb-btn--danger', fk: 'leave-discard', keepFocus: true,", "{ label: LEAVE.accept, cls: 'eb-btn--primary', fk: 'leave-accept', focus: true, keepFocus: true,",
    'cancel: () => resolve(false)', 'if (!dirty()) {']) assert.ok(leaveFn.includes(text), `вихід: немає ${text}`);
  assert.ok(leaveFn.indexOf('LEAVE.stay') < leaveFn.indexOf('LEAVE.discard') && leaveFn.indexOf('LEAVE.discard') < leaveFn.indexOf('LEAVE.accept'));
  assert.ok(dash.includes("if (ui.edit && event.key === 'Escape' && !ownsEscape(event.target)) {"));
  // Запис: у конструкторі в документ іде те, що дало б «Не приймати»; «Прийняти» / «Не приймати» — одразу.
  assert.ok(dash.includes('const saveable = () => persistable(state, ui.edit?.snap ?? null);'));
  assert.ok(dash.includes('if (now) store.saveNow(saveable());') && dash.includes('else store.save(saveable());'));
  assert.ok(dash.includes("apply(result.state, { now: true, focus: 'edit-toggle', say: result.text });"));
  // «Повернути типовий дашборд»: спершу питання (Скасувати — у фокусі), потім resetToDefault.
  const reset = slice('  function askReset() {', '  function nudge(id, dir, focusKey, title) {');
  for (const text of ['title: RESET.title', 'text: RESET.text', "{ label: RESET.cancel, fk: 'reset-cancel', focus: true }", "cls: 'eb-btn--danger', fk: 'reset-ok'",
    'resetToDefault(state, ui.today)', 'say: RESET.done']) assert.ok(reset.includes(text), `повернення: немає ${text}`);
  // Крок: на краю лише повідомлення; переміщення озвучується в живій області.
  const nudgeFn = slice('  function nudge(id, dir, focusKey, title) {', '/* ------------------------------------------------------------------ перетягування');
  assert.ok(nudgeFn.includes('toast(edgeText(plan.edge))') && nudgeFn.includes('say(positionText(title || titleOf(id), plan.to, plan.n));'));
  // Після кроку картку з фокусом підтягує в поле зору (перемальовування фокусує з preventScroll), з поправкою на липку шапку.
  assert.ok(nudgeFn.includes("apply(core.nudge(state, id, dir), { focus: focusKey });\n    reveal(document.activeElement);"));
  for (const text of ['const view = scrollView(box);', 'const top = coveredTop(view, at.left + at.width / 2) + REVEAL_GAP;',
    'if (at.top >= top && at.bottom <= bottom) return;', 'Math.min(card.bottom - bottom, at.top - top) : card.top - top',
    "box.scrollBy({ top: delta, behavior: motionOn() ? 'smooth' : 'auto' });", "(position === 'sticky' || position === 'fixed') && !node.contains(host)"]) {
    assert.ok(nudgeFn.includes(text), `крок у поле зору: немає ${text}`);
  }
});

test('дотик (pointer:coarse): кожна ціль easyBASE — щонайменше 44 px; кнопки вузької картки переносяться', () => {
  const css = read('src/workspace/easybase/easybase-modules.css');
  // Усі блоки @media (pointer:coarse){…} з урахуванням вкладених дужок.
  const blocks = [];
  for (let at = css.indexOf('@media (pointer:coarse){'); at >= 0; at = css.indexOf('@media (pointer:coarse){', at + 1)) {
    let depth = 0;
    let end = at;
    for (let i = css.indexOf('{', at); i < css.length; i += 1) {
      if (css[i] === '{') depth += 1;
      else if (css[i] === '}' && (depth -= 1) === 0) { end = i; break; }
    }
    blocks.push(css.slice(at, end + 1));
  }
  assert.ok(blocks.length >= 6, 'блоки дотику');
  for (const block of blocks) {
    for (const [, prop, px] of block.matchAll(/(min-height|height|width):(\d+)px/gu)) assert.ok(Number(px) >= 44, `дотик: ${prop}:${px}px менше за 44 у ${block.slice(0, 80)}`);
  }
  const all = blocks.join('\n');
  for (const rule of ['.ws-easybase .eb-iconbtn{width:44px;height:44px}', '.ws-easybase .eb-btn,.ws-easybase .eb-btn--sm,.ws-easybase .eb-btn--sm.eb-btn--primary{min-height:44px}',
    '.ws-easybase .eb-seg-btn,.ws-easybase .eb-seg--sm .eb-seg-btn{min-height:44px}', '.ws-easybase .eb-menu-item{min-height:44px}', '.ws-easybase .eb-swatch{width:44px;height:44px}',
    '.ws-easybase .eb-input,.ws-easybase .eb-menu .eb-input{min-height:44px}', '.ws-easybase .eb-head-actions .eb-btn,.ws-easybase .eb-head-actions .eb-btn--primary{min-height:44px}',
    '.ws-easybase .eb-tab{min-height:44px}', '.ws-easybase .eb-carousel-dot{width:44px;height:44px}',
    '.ws-easybase .eb-mod-tools{flex:0 1 auto;flex-wrap:wrap;justify-content:flex-end;min-width:0;max-width:calc(100% + 7px)}']) {
    assert.ok(all.includes(rule), `дотик: немає ${rule}`);
  }
  // Останній блок дотику — після вужчих правил (поля, шапка й вкладки на телефоні), тож переважає їх.
  const last = css.lastIndexOf('@media (pointer:coarse){');
  for (const rule of ['.ws-easybase .eb-input{min-height:34px;', '.eb-head-actions .eb-btn--primary{min-height:34px;', '.ws-easybase .eb-tab{min-height:38px}']) {
    assert.ok(css.indexOf(rule) >= 0 && css.indexOf(rule) < last, `дотик: блок не після ${rule}`);
  }
  assert.ok(read('src/workspace/easybase/easybase.css').includes('@media (pointer:coarse){.eb-bar .ws-btn,.eb-bar .ws-input{min-height:44px}}'));
});

test('дашборд easyBASE: вікно перетнуло 1180 px посеред перетягування — шторка й затемнення за шириною вікна', () => {
  const slice = (from, to) => dash.slice(dash.indexOf(from), dash.indexOf(to));
  const layers = slice('  function dragLayers() {', '  function moveGhost() {');
  for (const text of ["const hide = narrow() ? 'hidden' : '';", 'if (dock) dock.style.visibility = hide;', 'if (scrim) scrim.style.visibility = hide;']) {
    assert.ok(layers.includes(text), `dragLayers: немає ${text}`);
  }
  // Початок перетягування (і з сітки, і з каталогу) та кожна зміна розміру під час нього; зняття — усе видно знову.
  assert.ok(slice('  function beginDrag() {', '  function dragLayers() {').includes('dragLayers();'));
  assert.ok(dash.includes('const onResize = () => { requestAnimationFrame(placeMenu); syncScrim(); if (drag?.live) dragLayers(); };'));
  const clear = slice('  function clearDrag() {', '  function endDrag(commit) {');
  assert.ok(clear.includes("if (scrim) scrim.style.visibility = '';") && clear.includes("if (dock) dock.style.visibility = '';"));
});

test('дашборд easyBASE: оновлення у фоні не забирає фокус; «Оновити» користувачем — фокус на кнопці', () => {
  const slice = (from, to) => dash.slice(dash.indexOf(from), dash.indexOf(to));
  const fn = slice('  async function refresh({ byUser = false } = {}) {', '  function checkStale(');
  assert.ok(fn.includes("render(byUser === true && !first ? 'refresh' : undefined);"), 'фокус на «Оновити» лише коли натиснув користувач');
  assert.ok(!fn.includes("render(first ? undefined : 'refresh')"));
  assert.ok(dash.includes('function refreshByUser() { return refresh({ byUser: true }); }'));
  // Кнопки, які натискає користувач, — refreshByUser; назовні (tables.js: «Файли», опитування EasyFLY) — фоновий refresh.
  for (const text of ["button('eb-btn', ui.loading ? 'Читаю таблиці…' : 'Оновити', 'refresh', refreshByUser)", "onClick: refreshByUser",
    "`stale:${id}`, refreshByUser,"]) assert.ok(dash.includes(text), `«Оновити» користувачем: немає ${text}`);
  assert.ok(dash.includes('return { refresh, setView, checkStale, dispose, leave, isDirty: dirty, editing, files };'));
  assert.equal((dash.match(/, refresh\)/gu) ?? []).length, 0, 'жодна кнопка не викликає фоновий refresh напряму');
});

test('дашборд easyBASE: персоналізація й карусель на картці в конструкторі — поля, число лише для читання, «↑» «↓» «✕», «Додати»', () => {
  const slice = (from, to) => dash.slice(dash.indexOf(from), dash.indexOf(to));
  const card = slice('function buildCard(inst, jobs)', 'function drawChart(');
  // Поля на картці — незалежно від стану виду: банер без показника на цих таблицях усе одно редагується.
  assert.ok(card.includes('if (edit && PERSONAL_EDIT.includes(inst.moduleId)) card.append(personalForm(inst, res, chart));'));
  assert.ok(!card.includes('edit && ok && PERSONAL_EDIT'));
  // Редактор каруселі лишається й під час читання таблиць: фонове оновлення не прибирає його разом із фокусом.
  assert.ok(card.includes("if (edit && inst.moduleId === 'p-carousel') card.append(slideEditor(inst));"));
  assert.ok(!card.includes("'p-carousel' && !ui.loading"));
  const form = slice('  function personalForm(inst, res, chart) {', '  function slideEditor(inst) {');
  for (const text of ["class: 'eb-stack eb-personal', role: 'group', 'aria-label': personalGroupLabel(titleOf(id))",
    'apply(core.setSettings(state, id, patch), { quiet: true })', 'drawChart(chart, instanceOf(id) ?? inst, fresh, false);',
    "if (number) number.value = fresh.view?.valueText ?? '';", "maxlength: String(item.max), 'data-fk': `${item.key}:${id}`", "el('textarea', { ...props, rows: '2' })",
    "input.addEventListener('input', () => quiet({ [item.key]: input.value }));", 'bannerSourceOptions(core.bannerSources(state), settings.source)',
    'disabled: option.disabled, selected: option.selected', "apply(core.setSettings(state, id, { source: select.value }), { focus: `source:${id}` })",
    "readonly: true, 'aria-readonly': 'true', 'aria-describedby': hintId", "'data-fk': `number:${id}`", "id: hintId, text: bannerNumberHint(res)",
    "'aria-label': item.label }, artOptions(settings.art)", '`art:${id}:${option.key}`', "{ 'aria-pressed': String(option.current) }"]) {
    assert.ok(form.includes(text), `поля: немає ${text}`);
  }
  // Число банера ніде не записується з поля: на нього немає обробника введення.
  assert.ok(!/number\.addEventListener/u.test(form));
  const editor = slice('  function slideEditor(inst) {', '/* ------------------------------------------------------------------ карусель */');
  for (const text of ["slideList(id, slides, 'cs:', keysId)", 'MSG.carouselEmpty', 'SLIDE_TEXT.keys', 'slideAddGroups({ instances: instances(), catalog: catalogFor(dataset, state), slides })',
    "el('optgroup', { label: group.label }", "'data-fk': `cs-pick:${id}`", '`cs-add:${id}`', "apply(core.addSlide(state, id, select.value), { focus: `cs-pick:${id}`, say: slideAddedText(option.textContent) })",
    'SLIDE_TEXT.nothing']) assert.ok(editor.includes(text), `редактор каруселі: немає ${text}`);
  const list = slice('  function slideList(id, slides, prefix, keysId = null) {', '/* ------------------------------------------------------------------ вкладки й каталог */');
  for (const text of ['slidePlan(n, i, dir)', 'toast(slideEdgeText(plan.edge))', 'core.moveSlide(state, id, rawIndex(slide.ref), rawIndex(slides[plan.to].ref))',
    'say(slideMovedText(slide.title, plan.to, n));', 'const dir = slideKey(event.key);', 'onkeydown: keysId ?', "'↑', fkUp(i), () => move(-1, fkUp)",
    "'↓', fkDown(i), () => move(1, fkDown)", "'✕', fkRemove(i)", 'core.removeSlide(state, id, rawIndex(slide.ref))', 'say: slideRemovedText(slide.title)',
    "'aria-describedby': keysId && n > 1 ? keysId : null"]) assert.ok(list.includes(text), `список слайдів: немає ${text}`);
  // У меню «⋯» стрілки ходять пунктами: там список без клавіш перестановки.
  assert.ok(dash.includes('slideList(id, slides, `${p}slide:`)'));
  const css = read('src/workspace/easybase/easybase-modules.css');
  for (const rule of ['.ws-easybase .eb-slide-tools{', '.ws-easybase .eb-slides-add{', '.ws-easybase .eb-mod:has(> .eb-personal) > .eb-mod-body{flex:0 0 auto}',
    '.ws-easybase .eb-input[readonly]{']) assert.ok(css.includes(rule), `CSS: немає ${rule}`);
});

test('дашборд easyBASE: застарілі дані — при поверненні у вікно й на такті опитувача, через table_repo_scan', () => {
  assert.match(dash, /scan = await api\.scan\(folderId\);/);
  assert.match(dash, /staleInstances\(dataset, state, changedFiles\(lastScan, scan\)\)/);
  assert.match(dash, /window\.addEventListener\('focus', onFocus\);/);
  assert.match(dash, /window\.removeEventListener\('focus', onFocus\);/);
  const tables = read('src/workspace/tables.js');
  assert.match(tables, /if \(!refreshed\) dashboard\?\.view\?\.then\(view => view\?\.checkStale\(\)\);/);
  // Запис у «Файлах» і опитувачем: файл забуто в спільному кеші, дашборд перечитує теку.
  assert.ok((tables.match(/forgetFolderFile\(/g) ?? []).length >= 4);
});

test('доступність: каталог на вузькому екрані — модальний діалог; меню знака — меню з клавіатурою', async () => {
  // Шторка каталогу: на вузькому екрані role=dialog, aria-modal і назва з заголовка; на широкому — бічна панель.
  assert.match(dash, /el\('div', \{ class: 'eb-dock', role: 'complementary', 'aria-label': 'Каталог модулів' \}\)/);
  assert.doesNotMatch(dash, /el\('aside'/);
  const sync = dash.slice(dash.indexOf('function syncDock(modal)'), dash.indexOf('function syncScrim()'));
  for (const text of ["dock.setAttribute('role', 'dialog')", "dock.setAttribute('aria-modal', 'true')", "dock.setAttribute('aria-labelledby', CAT_TITLE_ID)",
    "dock.setAttribute('role', 'complementary')", "dock.removeAttribute('aria-modal')"]) assert.ok(sync.includes(text), `немає ${text}`);
  assert.match(dash, /syncDock\(need\);/);
  assert.match(dash, /el\('h2', \{ class: 'eb-drawer-title', id: CAT_TITLE_ID, text: 'Каталог модулів' \}\)/);
  // Меню знака: пункти з ролями, стрілки/Home/End, Escape і Tab закривають і повертають фокус на знак.
  const emblem = read('src/workspace/easybase/easybase-emblem.js');
  for (const text of ["role: current == null ? 'menuitem' : 'menuitemradio'", "'aria-haspopup': 'menu'", "'data-fk': EMBLEM_FOCUS",
    "event.key === 'Escape' || event.key === 'Tab'", 'event.stopPropagation();', 'render(EMBLEM_FOCUS);']) assert.ok(emblem.includes(text), `немає ${text}`);
  const { EMBLEM_FOCUS, menuKeyTarget } = await import('../src/workspace/easybase/easybase-emblem.js');
  assert.equal(EMBLEM_FOCUS, 'emblem');
  assert.deepEqual(['ArrowDown', 'ArrowUp', 'Home', 'End', 'x'].map(key => menuKeyTarget(key, 0, 4)), [1, 3, 0, 3, -1]);
  assert.equal(menuKeyTarget('ArrowDown', 3, 4), 0, 'з останнього — на перший');
  assert.deepEqual([menuKeyTarget('ArrowDown', -1, 4), menuKeyTarget('ArrowUp', -1, 4)], [0, 3], 'фокус поза пунктами: перший або останній');
  assert.equal(menuKeyTarget('ArrowDown', 0, 0), -1);
});
