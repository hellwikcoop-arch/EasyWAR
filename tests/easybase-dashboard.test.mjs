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
  CAT_FILTERS, CONSTRUCTOR_SOON, MINE_TO_MODULE, PERIOD_CAPTION, PHONES_NOTE, TITLE, TURN,
  addsText, canTable, cardBadges, catMatch, catPass, catalogMeta, catalogView, countdownText, decisionsChanged, filterText, focusTarget,
  gridRows, menuModel, normWord, periodOptions, stateText, staleInstances, stemOf, subLine, titleParts,
} from '../src/workspace/easybase/easybase-dashboard-core.js';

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
  const carousel = menuModel(core.menuFor(plain, idOf(plain, 'p-carousel')));
  assert.ok(carousel.some(part => part.type === 'carousel'));
  assert.ok(!carousel.some(part => part.type === 'carousel-add' || part.type === 'carousel-none'));
  // Без каруселі на дашборді — «Додати до каруселі» з поясненням.
  const bare = menuModel(core.menuFor(without(plain, 'p-carousel'), id));
  assert.deepEqual(bare.filter(part => part.type.startsWith('carousel')).map(part => [part.type, part.small]), [['carousel-none', 'каруселі ще немає']]);
  assert.equal(menuModel(null).length, 0);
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
  assert.match(dash, /return \{ refresh, setView, checkStale, dispose \};/);
  assert.match(dash, /raw = await loadFolder\(api, folderId, raw\);/);
  assert.match(dash, /createEasybaseStore\(\{ profile, folderId, today: ui\.today/);
});

test('дашборд easyBASE: шапка, період, фільтри, примітка, каталог', () => {
  for (const text of ["'Оновити'", "'Каталог модулів'", "'Конструктор'", 'CONSTRUCTOR_SOON', "'aria-disabled': 'true'", 'store.saveUi({ motion: ui.motion })',
    'periodOptions(mode)', "class: 'eb-input eb-period-select'", "field('з', from), field('по', to)", 'range.text',
    "'Скинути всі'", 'filters.length >= 2', 'PHONES_NOTE', "'Назва модуля або стовпця…'", "'Поставити'", 'core.place(state, moduleId)',
    'charts.preview(', 'addsText(entry)', 'catalogMeta(entry)', "'За стовпцями'"]) {
    assert.ok(dash.includes(text), `немає ${text}`);
  }
  // Тости — одна ввічлива жива область.
  assert.match(dash, /el\('div', \{ class: 'eb-sr', 'aria-live': 'polite', 'aria-atomic': 'true' \}\)/);
  assert.equal((dash.match(/'aria-live'/g) ?? []).length, 1);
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
