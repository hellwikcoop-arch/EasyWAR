// easyBASE: каталог модулів (src/workspace/easybase/easybase-catalog-core.js). Опис 45 модулів
// перевіряється за таблицями SPEC прототипу (без позначок етапу); доступність — на синтетичних теках
// через справжній читач Rust (tests/helpers/easybase-reader.mjs; без cargo ці перевірки пропускаються)
// і на малих наборах даних, написаних тут руками (лише вигадані назви).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  SYNTHETIC_FILES, SYNTHETIC_SURNAMES, SYNTHETIC_TODAY, syntheticJournal, syntheticWorkbooks,
} from './fixtures/easybase-synthetic.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';
import { GKP_MISSING_REASON, LINK_UNIT, buildDataset, gkpReason } from '../src/workspace/easybase/easybase-data-core.js';
import { FILTER_ROLES, ROLE_BY_ID } from '../src/workspace/easybase/easybase-roles-core.js';
import * as C from '../src/workspace/easybase/easybase-catalog-core.js';

const TODAY = SYNTHETIC_TODAY;
const runs = new Map();

/** Відповідь читача на синтетичну теку (один запуск cargo на варіант). */
async function readFolder(t, options = {}, { drop = [] } = {}) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  const key = JSON.stringify([options, drop]);
  if (!runs.has(key)) {
    runs.set(key, syntheticWorkbooks(options).then(cases => readBooks(cases.filter(item => !drop.includes(item.name)))));
  }
  return runs.get(key);
}
const build = (output, extra = {}) => buildDataset({ ...output, journal: syntheticJournal(), ...extra }, { today: TODAY });
const byId = entries => Object.fromEntries(entries.map(entry => [entry.id, entry]));
const without = (entry, keys) => Object.fromEntries(Object.entries(entry).filter(([key]) => !keys.includes(key)));

const E1_TEXT = 'Таблиця «Таблиця комісування ГКП.doc» — документ Word 97–2003. Форм із таких файлів EasyWAR зараз не читає: файл лише відкривається в EasyDoc. Збережіть таблицю як книгу Excel (.xlsx) — тоді ці модулі можна буде побудувати.';
const GKP_MISSING_TEXT = 'Потрібна таблиця ГКП у форматі .xlsx з графами «Обов’язки у складі ГКП», «Кількість керівництв», «Дата перевірки», «Дата крайнього керівництва».';
const COPY_TEXT = 'Один модуль на одній таблиці можна поставити не більш як 4 рази.';
const UNAVAILABLE = ['hours-monthly', 'fuel-norm', 'fleet', 'checks'];
const GKP = ['gkp-controls', 'gkp-break'];

/* ------------------------------------------------------------------ малі набори даних */

const YEARS = { hoursYear: 2026, hoursYearPrev: 2025, current: 2026 };
const fileRow = (name, extra = {}) => ({
  id: name.toLocaleLowerCase('uk'), name, kind: /\.xls$/iu.test(name) ? 'xls' : /\.doc$/iu.test(name) ? 'doc97' : 'xlsx',
  writable: !/\.xls$/iu.test(name), ...extra,
});
const tableRow = (fileName, sheet, kind, extra = {}) => ({
  id: `${fileName.toLocaleLowerCase('uk')}::${sheet}`, fileId: fileName.toLocaleLowerCase('uk'), fileName, sheet,
  label: fileName.replace(/\.[a-z]+$/iu, ''), short: sheet, kind, form: null, title: null, structure: [], roles: [], columns: [],
  records: 3, vacant: 0, writable: true, readOnlyReason: null, ...extra,
});
const colRow = (table, label, role, extra = {}) => ({
  id: `${table.id}::${label}`, table: table.id, fileName: table.fileName, sheet: table.sheet, fieldId: label, label, role,
  type: ROLE_BY_ID[role]?.type ?? 'text', roleState: role ? 'confirmed' : 'unknown', candidates: role ? [role] : [],
  secondRow: false, provides: [...(ROLE_BY_ID[role]?.provides ?? [])], decided: null, ...extra,
});
const handDataset = ({ files = [], tables = [], columns = [], gaps = [], years = YEARS, fuelMode = 'none', today = TODAY, ...rest } = {}) => ({
  today, folder: 'Навчальна тека', years, tables, files, columns, gaps, fuelMode, subunits: [], ...rest,
});

/** Тека з однією таблицею Д-02 (вигадані назви файлів). */
function rosterFolder({ name = 'Д-02 Розрахунок Тестенка.xlsx', roles = ['person', 'position'] } = {}) {
  const file = fileRow(name);
  const table = tableRow(name, 'Аркуш1', 'roster');
  const columns = roles.map(role => colRow(table, ROLE_BY_ID[role].label, role));
  return { file, table, columns, dataset: handDataset({ files: [file], tables: [table], columns }) };
}

/* ------------------------------------------------------------------ опис каталогу */

const SPEC_BASE = [
  ['kpi-files', 'Таблиці', 'simple', 'kpi', 2, null, 'files'], ['kpi-people', 'Льотний склад', 'simple', 'kpi', 2, null, 'people'],
  ['kpi-staffing', 'Укомплектованість', 'composite', 'kpi', 2, null, 'people'], ['kpi-marks', 'Готовність', 'composite', 'kpi', 2, null, null],
  ['kpi-hours', 'Наліт', 'simple', 'kpi', 2, null, 'people'], ['kpi-fuel', 'Пальне', 'simple', 'kpi', 2, 'reportDate', 'files'],
  ['kpi-medical', 'ЛЛК', 'composite', 'kpi', 2, null, 'people'], ['kpi-links', 'Зв’язки', 'complex', 'kpi', 2, null, null],
  ['ac-types', 'Типи повітряних суден', 'composite', 'tiles', 12, null, 'people'], ['sections', 'Записи і наліт за розділами', 'composite', 'stacked', 8, null, 'people'],
  ['staffing', 'Укомплектованість за підрозділами', 'composite', 'share', 4, null, 'people'], ['klass', 'Класність', 'simple', 'share', 4, null, 'people'],
  ['ranks', 'Військові звання', 'simple', 'bars', 4, null, 'people'], ['marks', 'Підготовка за видами', 'composite', 'bars', 8, null, null],
  ['fuel-left', 'Залишок пального', 'composite', 'bars', 4, 'reportDate', 'files'], ['fuel-flow', 'Отримано й використано', 'composite', 'columns', 8, 'reportDate', 'files'],
  ['attention', 'Потребує уваги', 'composite', 'list', 6, null, 'people'], ['files-state', 'Стан таблиць', 'simple', 'list', 6, null, 'files'],
  ['journal', 'Журнал записів', 'simple', 'list', 6, 'writeTime', null], ['records', 'База даних', 'complex', 'table', 12, null, 'people'],
];
const SPEC_MORE = [
  ['age', 'Вік льотного складу', 'simple', 'histogram', 4, null], ['service', 'Вислуга років', 'simple', 'histogram', 4, null],
  ['hours-year', 'Наліт за рік', 'simple', 'kpi', 2, null], ['parachute', 'Стрибки з парашутом', 'simple', 'share', 4, 'parachuteDate'],
  ['meteo', 'Рівень підготовки за метеоумовами', 'composite', 'pivot', 6, null], ['klass-unit', 'Класність за підрозділами', 'composite', 'pivot', 6, null],
  ['hours-unit', 'Наліт за підрозділами: 2025 і 2026', 'composite', 'columns', 6, null], ['plan-fact', 'План і факт нальоту', 'composite', 'meters', 6, null],
  ['medical-timeline', 'Строки ЛЛК і ПМО', 'composite', 'timeline', 8, 'medicalDate'], ['leave-calendar', 'Відпустки', 'composite', 'calendar', 6, 'leaveDate'],
  ['fuel-dynamics', 'Пальне за місяцями', 'composite', 'line', 8, 'reportDate'], ['instructors', 'Інструктори', 'composite', 'pivot', 4, null],
  ['crew-ready', 'Готовність екіпажів сьогодні', 'complex', 'stats', 6, null], ['unit-card', 'Картка підрозділу', 'complex', 'stats', 4, null],
];

test('каталог: 45 модулів, кожен рівно один раз, у розділах 20 + 14 + 4 + 2 + 5', () => {
  assert.equal(C.CATALOG.length, 45);
  assert.equal(new Set(C.MODULE_IDS).size, 45);
  assert.deepEqual(C.MODULE_IDS, C.CATALOG.map(module => module.id));
  assert.deepEqual(C.CATALOG_SECTIONS, {
    base: SPEC_BASE.map(([id]) => id),
    more: SPEC_MORE.map(([id]) => id),
    addColumns: UNAVAILABLE,
    gkp: GKP,
    personal: ['p-banner', 'p-text', 'p-image', 'p-smart', 'p-carousel'],
  });
  assert.deepEqual(Object.values(C.CATALOG_SECTIONS).flat(), C.MODULE_IDS);
  const entries = C.catalogFor(handDataset(), {});
  assert.deepEqual(entries.map(entry => entry.id), C.MODULE_IDS);
  for (const id of C.MODULE_IDS) assert.equal(entries.filter(entry => entry.id === id).length, 1, id);
});

test('каталог: назви, рівні, види, розміри, дати й вкладки — як у прототипі, без позначок етапу', () => {
  const modules = byId(C.modulesFor(handDataset()));
  for (const [id, title, level, kind, w, dateRole, opensTab] of SPEC_BASE) {
    const module = modules[id];
    assert.deepEqual([module.title, module.level, module.kind, module.size.w, module.dateRole, module.opensTab, module.group],
      [title, level, kind, w, dateRole, opensTab, 'data'], id);
  }
  for (const [id, title, level, kind, w, dateRole] of SPEC_MORE) {
    const module = modules[id];
    assert.deepEqual([module.title, module.level, module.kind, module.size.w, module.dateRole, module.group], [title, level, kind, w, dateRole, 'data'], id);
  }
  assert.deepEqual(modules.staffing.views, ['ring', 'segmented', 'bars']);
  assert.deepEqual(modules.klass.views, ['bars', 'ring', 'segmented']);
  assert.deepEqual(modules.parachute.views, ['segmented', 'bars']);
  assert.deepEqual(modules['fuel-dynamics'].views, ['line', 'area', 'columns']);
  assert.deepEqual(modules.fleet.views, ['segmented', 'bars', 'ring']);
  assert.deepEqual([modules['hours-monthly'].kind, modules['fuel-norm'].kind, modules.fleet.kind, modules.checks.kind], ['line', 'bars', 'share', 'timeline']);
  assert.deepEqual([modules['gkp-controls'].title, modules['gkp-controls'].kind, modules['gkp-break'].title, modules['gkp-break'].kind],
    ['Керівництва польотами', 'bars', 'Перерва в керівництві', 'timeline']);
  assert.deepEqual(C.CATALOG.filter(module => module.group === 'personal').map(module => [module.id, module.title, module.typeBadges]), [
    ['p-banner', 'Банер із показником', ['живий', 'великий']], ['p-text', 'Напис', ['статичний', 'середній']],
    ['p-image', 'Картка із зображенням', ['статичний', 'малий']], ['p-smart', 'Розумний модуль', ['живий', '«розумний»']],
    ['p-carousel', 'Карусель', ['живий', 'з ручним розміром']],
  ]);
  assert.deepEqual(modules['kpi-staffing'].parts, ['number', 'ring']);
  assert.deepEqual(modules['kpi-fuel'].parts, ['number', 'bars']);
  assert.deepEqual(modules['hours-year'].parts, ['number', 'change']);
  assert.deepEqual(modules['kpi-staffing'].pickRoles, ['vacant']);
  assert.deepEqual(modules['klass-unit'].pickRoles, ['unit', 'klass']);
  assert.deepEqual(modules['medical-timeline'].pickRoles, ['medicalStatus']);
  assert.equal(modules['unit-card'].setting, 'unit');
  assert.equal(modules['kpi-links'].several, true);
  assert.deepEqual([modules['hours-monthly'].noFilters, modules.fleet.noFilters, modules.checks.noFilters], [true, true, false]);
  // Таблиці — за видом форми з читача, а не за назвою.
  assert.deepEqual(modules['kpi-people'].kinds, ['roster', 'training']);
  assert.deepEqual(modules.records.kinds, ['roster']);
  assert.deepEqual(modules.meteo.kinds, ['training']);
  assert.deepEqual(modules['fuel-left'].kinds, ['fuel']);
  assert.deepEqual(GKP.map(id => [modules[id].gkp, modules[id].kinds]), [[true, []], [true, []]]);
  for (const module of C.CATALOG) {
    assert.equal('stage' in module, false, `${module.id}: позначок етапу немає`);
    assert.ok(module.about.trim(), `${module.id}.about`);
    assert.ok(module.views.length >= 1 && C.SIZES.includes(module.size.w) && C.SIZES.includes(module.size.minW) && module.size.minW <= module.size.w, module.id);
    module.needs.forEach(role => assert.ok(ROLE_BY_ID[role], `${module.id}: невідома роль ${role}`));
    module.pickRoles.forEach(role => assert.ok(FILTER_ROLES.includes(role), `${module.id}: ${role}`));
    module.kinds.forEach(kind => assert.ok(C.KIND_LABELS[kind], `${module.id}: вид ${kind}`));
    module.views.forEach(view => assert.ok(C.LABELS.views[view], `${module.id}: мітка виду ${view}`));
    if (module.kind === 'kpi') assert.ok(module.parts.includes('number'), `${module.id}: частини`);
  }
  assert.ok(Object.isFrozen(C.CATALOG) && Object.isFrozen(C.CATALOG[0]) && Object.isFrozen(C.CATALOG[0].needs));
});

test('стовпці, які модуль додає: ADD_SPEC, місця і назви', () => {
  const modules = byId(C.CATALOG);
  assert.deepEqual(modules['hours-monthly'].adds.map(add => add.label), ['Дата польоту', 'Наліт за політ, год']);
  assert.deepEqual(modules['fuel-norm'].adds.map(add => add.label), ['Норма витрати, кг/год']);
  assert.deepEqual(modules.fleet.adds.map(add => add.label), ['Бортовий номер', 'Тип ПС', 'Стан', 'Залишок ресурсу, год']);
  assert.deepEqual(modules.checks.adds.map(add => add.label), ['Дата перевірки', 'Строк дії, міс.']);
  assert.deepEqual(UNAVAILABLE.map(id => modules[id].placeLabel),
    ['окрема таблиця «Журнал польотів»', 'основна таблиця (ПММ)', 'окрема таблиця «Техніка»', 'основна таблиця (бойовий розрахунок)']);
  assert.deepEqual(UNAVAILABLE.map(id => [modules[id].place, modules[id].mainKind, modules[id].ownTable]), [
    ['own', 'roster', 'Журнал польотів'], ['main', 'fuel', 'Норми витрати пального'], ['own', 'fuel', 'Техніка'],
    ['main', 'roster', 'Перевірки техніки пілотування'],
  ]);
  assert.deepEqual(Object.keys(C.ADD_SPEC), [
    'add.hours-monthly.date', 'add.hours-monthly.hours', 'add.fuel-norm.norm', 'add.fleet.board', 'add.fleet.type', 'add.fleet.state',
    'add.fleet.resource', 'add.checks.date', 'add.checks.term',
  ]);
  for (const [id, { module, add }] of Object.entries(C.ADD_SPEC)) {
    assert.equal(id, `add.${module.id}.${add.key}`);
    assert.ok(module.needs.includes(add.role), `${id}: модуль потребує цієї ролі`);
    assert.equal(ROLE_BY_ID[add.role].added, true, `${id}: роль доданого стовпця`);
  }
  const { dataset, table } = rosterFolder();
  assert.deepEqual(C.addedColumnsOf(dataset, modules.checks, 'main'), [
    { id: 'add.checks.date', tableKey: table.id, label: 'Дата перевірки', role: 'checkDate', addedBy: 'checks', place: 'main' },
    { id: 'add.checks.term', tableKey: table.id, label: 'Строк дії, міс.', role: 'checkTerm', addedBy: 'checks', place: 'main' },
  ]);
  assert.deepEqual(C.addedColumnsOf(dataset, modules['hours-monthly'], 'own').map(column => [column.id, column.tableKey, column.place]),
    [['add.hours-monthly.date', 'own.hours-monthly', 'own'], ['add.hours-monthly.hours', 'own.hours-monthly', 'own']]);
});

test('мітки й тексти: рівні, типи, ліміт копій; без етапів і без текстів лише для прототипу', () => {
  const L = C.LABELS;
  assert.deepEqual(L.levels, { simple: 'Простий', composite: 'Складніший', complex: 'Складний' });
  assert.deepEqual(L.groups, { data: 'Модулі з даних', personal: 'Персоналізація' });
  assert.deepEqual(L.sizes, { 2: 'Мала', 4: 'Третина', 6: 'Половина', 8: 'Дві третини', 12: 'Вся ширина' });
  assert.deepEqual(L.styles, { standard: 'Звичайний', branch: 'Кольори роду військ', command: 'Пункт керування' });
  assert.deepEqual(L.accents, { auto: 'За змістом', lime: 'Лаймовий', blue: 'Синій', teal: 'Бірюзовий', violet: 'Фіолетовий', silver: 'Сріблястий' });
  assert.deepEqual(L.backgrounds, { none: 'Без фону', grid: 'Сітка', glow: 'Світіння' });
  assert.deepEqual(L.periodModes, { week: 'Тиждень', month: 'Місяць', all: 'Весь доступний період', range: 'Обраний період' });
  assert.deepEqual(L.typeBadges, { live: 'живий', fixed: 'статичний', big: 'великий', mid: 'середній', small: 'малий', smart: '«розумний»', manual: 'з ручним розміром' });
  assert.deepEqual(Object.keys(L.filterRoles), FILTER_ROLES);
  assert.equal('stages' in L, false);
  assert.equal(C.MSG.copyLimit, COPY_TEXT);
  assert.equal(C.COPY_LIMIT, 4);
  assert.equal(C.MSG.unfilled, 'Стовпці додано в easyBASE. Додайте у файл стовпці з такими назвами (кнопка «Відкрити в EasyGreen») — і модуль оживе.');
  assert.ok(Object.isFrozen(L) && Object.isFrozen(L.views) && Object.isFrozen(C.MSG));
  for (const name of ['easybase-catalog-core.js', 'easybase-format-core.js']) {
    const source = readFileSync(new URL(`../src/workspace/easybase/${name}`, import.meta.url), 'utf8');
    for (const banned of ['ПРОТОТИП', 'Про прототип', 'Скинути прототип', 'Заповнити прикладом', 'Показати, як буде', 'є сьогодні', 'пропозиція:', 'stroke-dasharray']) {
      assert.equal(source.includes(banned), false, `${name}: «${banned}»`);
    }
    assert.doesNotMatch(source, /Date\.now\s*\(|new Date\(\s*\)|Math\.random/, name);
    assert.doesNotMatch(source, /\b(?:document|window|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|WebSocket)\b/, name);
    assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML|https?:\/\//, name);
    for (const surname of SYNTHETIC_SURNAMES) assert.equal(source.includes(surname), false, `${name}: ${surname}`);
  }
  const entry = C.catalogFor(handDataset(), {})[0];
  for (const key of ['stage', 'stageLabel', 'canFillExample', 'canConvert', 'convertLabel', 'filled', 'sampleView']) {
    assert.equal(key in entry, false, `картка без «${key}»`);
  }
});

test('роки в підписах — з набору даних, а не сталі 2025/2026', () => {
  const later = byId(C.modulesFor(handDataset({ years: { hoursYear: 2027, hoursYearPrev: 2026, current: 2027 }, today: '2027-03-01' })));
  assert.equal(later['hours-unit'].title, 'Наліт за підрозділами: 2026 і 2027');
  assert.equal(later['hours-unit'].about, 'Наліт кожного підрозділу за 2026 і 2027 роки поруч.');
  assert.equal(later['hours-year'].about, 'Наліт за 2027 рік і зміна проти 2026 року.');
  assert.equal(later['plan-fact'].about, 'Наліт за 2027 рік проти запланованого на рік за Ф-21.');
  const now = byId(C.modulesFor(handDataset()));
  assert.equal(now['hours-year'].about, 'Наліт за 2026 рік і зміна проти 2025 року.');
  // Рік керівництв ГКП — із заголовка графи «Кількість керівництв <рік>», а не з «сьогодні»: торішня
  // таблиця не підписується поточним роком; без таблиці ГКП — опис каталогу без року.
  const BASE_GKP = 'Скільки керівництв польотами виконано цього року за обов’язками у складі групи.';
  assert.equal(later['gkp-controls'].about, BASE_GKP);
  assert.equal(now['gkp-controls'].about, BASE_GKP);
  const gkpTable = tableRow('Таблиця ГКП.xlsx', 'ГКП', 'unknown');
  const gkp = (label, year) => ({ ...colRow(gkpTable, label, 'gkpControls'), ...(year ? { year } : {}) });
  const aboutOf = (columns, today = '2027-01-10') => byId(C.modulesFor(handDataset({ tables: [gkpTable], columns, today,
    years: { hoursYear: 2026, hoursYearPrev: 2025, current: Number(today.slice(0, 4)) } })))['gkp-controls'].about;
  assert.equal(aboutOf([gkp('Кількість керівництв 2025', 2025)]), 'Скільки керівництв польотами виконано у 2025 році за обов’язками у складі групи.');
  assert.equal(aboutOf([gkp('Кількість керівництв 2026', 2026)]), 'Скільки керівництв польотами виконано у 2026 році за обов’язками у складі групи.');
  assert.equal(aboutOf([gkp('Кількість керівництв 2026', 2026), gkp('Кількість керівництв 2025', 2025)]),
    'Скільки керівництв польотами виконано у 2025 і 2026 роках за обов’язками у складі групи.');
  assert.equal(aboutOf([gkp('Кількість керівництв')]),
    'Скільки керівництв польотами виконано за обов’язками у складі групи; рік у заголовку графи «Кількість керівництв» не вказано.');
  assert.deepEqual([C.gkpYearsOf([gkp('А', 2026), gkp('Б', 2025), gkp('В', 2026)]), C.gkpYearsOf([gkp('А', 2026)], ['інша'])], [[2025, 2026], []]);
  assert.deepEqual([C.gkpYearsText([2025]), C.gkpYearsText([2024, 2025, 2026])], ['у 2025 році', 'у 2024, 2025 і 2026 роках']);
  assert.deepEqual([C.roleLabelOf({ hoursYear: 2027, hoursYearPrev: 2026 }, 'hoursYear'), C.roleLabelOf({ hoursYear: 2027, hoursYearPrev: 2026 }, 'hoursYearPrev')],
    ['Наліт за 2027', 'Наліт за 2026']);
  // Рік без попереднього: бракує саме графи за попередній рік.
  assert.equal(C.roleLabelOf({ hoursYear: 2027, hoursYearPrev: null }, 'hoursYearPrev'), 'Наліт за 2026');
  const entry = byId(C.catalogFor(rosterFolder({ roles: ['person', 'hoursYear'] }).dataset, {}))['hours-year'];
  assert.deepEqual(entry.missing, ['hoursYearPrev']);
  assert.deepEqual(entry.needsLabels, ['Наліт за 2026', 'Наліт за 2025']);
  // Років немає (жодного підпису «Наліт за <рік>»): підписи загальні.
  const none = byId(C.modulesFor(handDataset({ years: { hoursYear: null, hoursYearPrev: null, current: 2026 } })));
  assert.equal(none['hours-unit'].title, 'Наліт за підрозділами за два роки');
  assert.equal(none['hours-year'].about, 'Наліт за рік і зміна проти попереднього року.');
  assert.equal(none['plan-fact'].about, 'Наліт за рік проти запланованого на рік за Ф-21.');
  assert.deepEqual([C.roleLabelOf({}, 'hoursYear'), C.roleLabelOf({}, 'hoursYearPrev'), C.roleLabelOf({}, 'person')],
    ['Наліт за рік', 'Наліт за попередній рік', 'П.І.Б.']);
});

test('книга ПММ лише з річним підсумком: модулі пального читають «Період звіту», а не дату звіту', () => {
  const modules = byId(C.modulesFor(handDataset({ fuelMode: 'snapshot' })));
  for (const id of ['kpi-fuel', 'fuel-left', 'fuel-flow', 'fuel-dynamics', 'fuel-norm']) {
    assert.equal(modules[id].needs.includes('reportDate'), false, id);
    assert.equal(modules[id].needs.includes('reportPeriod'), true, id);
    assert.equal(modules[id].dateRole, null, id);
  }
  assert.equal(modules['kpi-fuel'].about, 'Залишок пального за підсумком ПММ за рік: дат звітів у книзі немає.');
  assert.equal(modules['fuel-left'].about, 'Залишок пального за кожною частиною і місцем дислокації — за підсумком ПММ за рік.');
  assert.equal(modules['fuel-flow'].about, 'Скільки пального отримано і використано кожною частиною — за підсумком ПММ за рік.');
  assert.equal(modules['fuel-norm'].about, 'Фактична витрата пального на годину нальоту проти норми — за підсумком ПММ за рік; норми в книзі немає.');
  assert.equal(modules['fuel-dynamics'].about, 'Як за місяцями змінюються отримане, використане пальне й залишок.');
  // Модулі з кількома видами таблиць і помісячна книга не змінюються.
  assert.deepEqual(modules['p-smart'].needs, []);
  const monthly = byId(C.modulesFor(handDataset({ fuelMode: 'mixed' })));
  assert.equal(monthly['kpi-fuel'].dateRole, 'reportDate');
});

test('E1: модулі ГКП з причиною, що називає справжній файл .doc; без нього — «Потрібна таблиця ГКП…»', () => {
  assert.equal(GKP_MISSING_REASON, GKP_MISSING_TEXT);
  const reasonFor = files => {
    const dataset = buildDataset({ files }, { today: TODAY });
    const entries = byId(C.catalogFor(dataset, {}));
    return GKP.map(id => [entries[id].available, entries[id].reasonKind, entries[id].reason, entries[id].tableLabel]);
  };
  assert.deepEqual(reasonFor([{ name: 'Таблиця комісування ГКП.doc', format: 'doc' }]),
    GKP.map(() => [false, 'file', E1_TEXT, 'Таблиця комісування ГКП.doc']));
  assert.deepEqual(reasonFor([{ name: 'Склад гкп Пробного 2027.doc', format: 'doc' }]),
    GKP.map(() => [false, 'file', gkpReason('Склад гкп Пробного 2027.doc'), 'Склад гкп Пробного 2027.doc']));
  assert.match(reasonFor([{ name: 'Склад гкп Пробного 2027.doc', format: 'doc' }])[0][2], /^Таблиця «Склад гкп Пробного 2027\.doc» — документ Word 97–2003\./);
  // Не ГКП у назві, документ .docx або порожня тека — таблиці ГКП немає зовсім.
  for (const files of [[{ name: 'Розпорядження Умовного.doc', format: 'doc' }], [{ name: 'ГКП Зразкового.docx', format: 'docx' }], []]) {
    assert.deepEqual(reasonFor(files), GKP.map(() => [false, 'file', GKP_MISSING_TEXT, 'Таблиця ГКП (у теці немає)']), JSON.stringify(files));
  }
  const missing = byId(C.catalogFor(buildDataset({ files: [] }, { today: TODAY }), {}));
  assert.deepEqual(missing['gkp-break'].missing, ['person', 'gkpLastControl', 'gkpCheckDate']);
  assert.equal(missing['gkp-break'].canAddColumns, false);
});

test('модулі ГКП доступні, щойно будь-який аркуш Excel має графи ГКП', () => {
  const file = fileRow('ГКП Схемного.xlsx');
  const table = tableRow(file.name, 'Аркуш1', 'unknown');
  const columns = [['person', 'П.І.Б.'], ['gkpDuty', 'Обов’язки у складі ГКП'], ['gkpControls', 'Кількість керівництв'],
    ['gkpCheckDate', 'Дата перевірки'], ['gkpLastControl', 'Дата крайнього керівництва']].map(([role, label]) => colRow(table, label, role));
  const entries = byId(C.catalogFor(handDataset({ files: [file], tables: [table], columns }), {}));
  for (const id of GKP) {
    assert.deepEqual([entries[id].available, entries[id].reasonKind, entries[id].reason, entries[id].tableLabel], [true, null, null, 'ГКП Схемного'], id);
  }
  // Лише частина граф ГКП: таблиця ГКП є, і причина вже про стовпці.
  const partial = byId(C.catalogFor(handDataset({ files: [file], tables: [table], columns: columns.slice(0, 3) }), {}));
  assert.deepEqual([partial['gkp-break'].reasonKind, partial['gkp-break'].reason],
    ['columns', 'Бракує стовпців: «Дата крайнього керівництва», «Дата перевірки».']);
  assert.equal(partial['gkp-controls'].available, true);
});

test('«Зв’язки» (kpi-links): потрібні щонайменше дві таблиці з графою «П.І.Б.»', () => {
  const one = rosterFolder();
  const single = byId(C.catalogFor(one.dataset, {}))['kpi-links'];
  assert.deepEqual([single.available, single.reasonKind, single.reason, single.missing], [false, 'columns', 'Бракує стовпців: «П.І.Б.».', ['person']]);
  assert.equal(byId(C.catalogFor(one.dataset, {}))['kpi-people'].available, true);
  // Два аркуші однієї книги — одна таблиця.
  const sheet2 = tableRow(one.file.name, 'Аркуш2', 'training');
  const sameFile = handDataset({ files: [one.file], tables: [one.table, sheet2], columns: [...one.columns, colRow(sheet2, 'П.І.Б.', 'person')] });
  assert.equal(byId(C.catalogFor(sameFile, {}))['kpi-links'].available, false);
  // Друга книга (Ф-21) з особами — зв'язки шукати є між чим.
  const f21 = fileRow('Д-03 Рівень Шаблонного.xlsx');
  const f21Table = tableRow(f21.name, 'Аркуш1', 'training');
  const two = handDataset({ files: [one.file, f21], tables: [one.table, f21Table], columns: [...one.columns, colRow(f21Table, 'П.І.Б.', 'person')] });
  const linked = byId(C.catalogFor(two, {}))['kpi-links'];
  assert.deepEqual([linked.available, linked.reason, linked.tableLabel], [true, null, 'Д-02 Розрахунок Тестенка і Д-03 Рівень Шаблонного']);
});

test('додані стовпці роблять модуль доступним; приховані й відхилені графи — недоступним', () => {
  const { dataset, table, columns } = rosterFolder();
  const modules = byId(C.CATALOG);
  const base = byId(C.catalogFor(dataset, {}));
  assert.deepEqual([base.checks.available, base.checks.canAddColumns, base.checks.columnsAdded, base.checks.suggestedPlace, base.checks.mainBlocked],
    [false, true, false, 'main', null]);
  assert.equal(base.checks.reason, 'Бракує стовпців: «Дата перевірки», «Строк дії, міс.».');
  assert.deepEqual(base.checks.missingLabels, ['Дата перевірки', 'Строк дії, міс.']);
  // До основної таблиці.
  const main = { decisions: { addedColumns: C.addedColumnsOf(dataset, modules.checks, 'main') } };
  const added = byId(C.catalogFor(dataset, main));
  assert.deepEqual([added.checks.available, added.checks.canAddColumns, added.checks.columnsAdded, added.checks.tableLabel],
    [true, false, true, 'Д-02 Розрахунок Тестенка']);
  // В окрему таблицю модуля.
  const own = { decisions: { addedColumns: C.addedColumnsOf(dataset, modules['hours-monthly'], 'own') } };
  const ownEntries = byId(C.catalogFor(dataset, own));
  assert.deepEqual([ownEntries['hours-monthly'].available, ownEntries['hours-monthly'].tableLabel, ownEntries['hours-monthly'].columnsAdded],
    [true, 'Журнал польотів', true]);
  assert.equal(byId(C.catalogFor(dataset, {}))['hours-monthly'].tableLabel, 'Журнал польотів (таблиці ще немає)');
  const ctx = C.contextOf(dataset, own);
  assert.deepEqual(ctx.tables.filter(item => item.own).map(item => [item.id, item.label]), [['own.hours-monthly', 'Журнал польотів']]);
  assert.equal(ctx.has('own.hours-monthly', 'flightDate'), true);
  // Осиротілий запис (основної таблиці вже немає) і невідомий стовпець не діють.
  const orphan = { decisions: { addedColumns: [
    { id: 'add.checks.date', tableKey: 'немає::Аркуш1', label: 'Дата перевірки', role: 'checkDate', addedBy: 'checks', place: 'main' },
    { id: 'add.checks.term', tableKey: 'немає::Аркуш1', label: 'Строк дії, міс.', role: 'checkTerm', addedBy: 'checks', place: 'main' },
    { id: 'add.невідомо.x', tableKey: table.id, label: 'Х', role: 'checkDate', addedBy: 'невідомо', place: 'main' },
  ] } };
  assert.equal(byId(C.catalogFor(dataset, orphan)).checks.available, false);
  // Графа файла, прихована в easyBASE, і відхилена роль.
  const personKey = columns.find(column => column.role === 'person').id;
  assert.equal(byId(C.catalogFor(dataset, { decisions: { hiddenColumns: [personKey] } }))['kpi-people'].available, false);
  const rejected = byId(C.catalogFor(dataset, { decisions: { roles: { [personKey]: 'rejected' } } }))['kpi-people'];
  assert.deepEqual([rejected.available, rejected.reason], [false, 'Бракує стовпців: «П.І.Б.».']);
  // Рішення зняте: роль, яку знайшов реєстр, знову діє.
  const decided = handDataset({ files: dataset.files, tables: dataset.tables,
    columns: columns.map(column => (column.id === personKey ? { ...column, roleState: 'rejected', decided: 'rejected' } : column)) });
  assert.equal(byId(C.catalogFor(decided, {}))['kpi-people'].available, false, 'набір даних уже з рішенням');
  assert.equal(byId(C.catalogFor(decided, { decisions: { roles: {} } }))['kpi-people'].available, true);
  // Особисті графи ніколи не дають ролі.
  const personal = handDataset({ files: dataset.files, tables: dataset.tables,
    columns: columns.map(column => (column.id === personKey ? { ...column, personal: true } : column)) });
  assert.equal(byId(C.catalogFor(personal, { decisions: { roles: { [personKey]: 'confirmed' } } }))['kpi-people'].available, false);
  // Графи вже є у файлі: стовпці додавати не пропонуємо.
  const inFile = rosterFolder({ roles: ['person', 'checkDate', 'checkTerm'] });
  const ready = byId(C.catalogFor(inFile.dataset, {})).checks;
  assert.deepEqual([ready.available, ready.canAddColumns, ready.columnsAdded], [true, false, false]);
});

test('основна таблиця лише для перегляду або книга ПММ: стовпці — в окрему таблицю', () => {
  const xls = rosterFolder({ name: 'Д-02 Розрахунок Пробенка.xls' });
  const checks = byId(C.catalogFor(xls.dataset, {})).checks;
  assert.deepEqual([checks.suggestedPlace, checks.mainBlocked], ['own',
    'Таблиця «Д-02 Розрахунок Пробенка.xls» відкривається лише для перегляду: дописати в неї стовпці не можна. Збережіть її як книгу Excel (.xlsx) або створіть окрему таблицю.']);
  assert.equal(C.mainWritable(xls.dataset, byId(C.CATALOG).checks), false);
  const writable = rosterFolder();
  assert.equal(C.mainWritable(writable.dataset, byId(C.CATALOG).checks), true);
  assert.equal(C.mainBlockedText(writable.dataset, byId(C.CATALOG).checks), null);
  // Техніка ніколи не дописується до книги ПММ.
  const pmm = fileRow('Додаток ПММ Модельного.xlsx');
  const pmmTable = tableRow(pmm.name, 'Червень 2026', 'fuel');
  const fuelFolder = handDataset({ files: [pmm], tables: [pmmTable], columns: [] });
  const fleet = byId(C.catalogFor(fuelFolder, {})).fleet;
  assert.deepEqual([fleet.suggestedPlace, fleet.mainBlocked],
    ['own', 'Книга «Додаток ПММ Модельного.xlsx» — про пальне: стовпці техніки до неї не дописуємо. Створіть окрему таблицю.']);
  assert.equal(byId(C.catalogFor(fuelFolder, {}))['fuel-norm'].suggestedPlace, 'main');
  // Таблиці потрібного виду в теці немає зовсім.
  const empty = byId(C.catalogFor(handDataset(), {}));
  assert.deepEqual([empty['fuel-norm'].suggestedPlace, empty['fuel-norm'].mainBlocked], ['own', C.MSG.noMainTable]);
  assert.equal(C.MSG.noMainTable, 'У теці немає таблиці, до якої можна дописати ці стовпці. Створіть окрему таблицю.');
  assert.equal(empty['hours-monthly'].suggestedPlace, 'own');
  assert.equal(empty.records.mainBlocked, null);
});

test('копії, прийнятий зв’язок і примітка про порожній модуль', () => {
  const { dataset } = rosterFolder();
  const four = { instances: Array.from({ length: 4 }, (_, i) => ({ id: `i${i}`, moduleId: 'kpi-people' })) };
  const full = byId(C.catalogFor(dataset, four))['kpi-people'];
  assert.deepEqual([full.copiesUsed, full.copiesText, full.canPlace], [4, '4 з 4', false]);
  const layout = byId(C.catalogFor(dataset, { layout: { instances: [{ moduleId: 'kpi-people' }] } }))['kpi-people'];
  assert.deepEqual([layout.copiesUsed, layout.copiesText, layout.canPlace], [1, '1 з 4', true]);
  assert.equal(C.copiesOf(four, 'kpi-people'), 4);
  assert.equal(C.copiesOf({}, 'kpi-people'), 0);
  // «Підрозділ ↔ Військова частина»: прийнятий зв'язок дає таблиці ПММ роль «Підрозділ».
  const pmm = fileRow('Додаток ПММ Модельного.xlsx');
  const pmmTable = tableRow(pmm.name, 'Червень 2026', 'fuel');
  const fuel = handDataset({ files: [pmm], tables: [pmmTable], columns: [colRow(pmmTable, 'Військова частина', 'unitCode')] });
  assert.equal(C.contextOf(fuel, {}).has(pmmTable.id, 'unit'), false);
  assert.equal(C.contextOf(fuel, { decisions: { links: { accepted: [LINK_UNIT] } } }).has(pmmTable.id, 'unit'), true);
  assert.equal(C.contextOf(fuel, { decisions: { links: { declined: [LINK_UNIT] } } }).has(pmmTable.id, 'unit'), false);
  // Наліт за рік без своєї графи: «<тип> / Наліт у <рік>» (yearRole) дає таблиці «Наліт за рік» — як у наборі даних;
  // своя графа ролі є — міст не потрібен; графу типу відхилено — ролі немає.
  const f21 = tableRow('Ф-21 Модельна.xlsx', 'Ланка', 'training');
  const typed = (label, yearRole, extra = {}) => colRow(f21, label, 'typeHours', { year: 2026, yearRole, ...extra });
  const typeOnly = handDataset({ tables: [f21], columns: [typed('Ан-26 / Наліт у 2026 році', 'hoursYear'), typed('Ан-26 / Наліт у 2025 році', 'hoursYearPrev')] });
  assert.deepEqual(['hoursYear', 'hoursYearPrev'].map(role => C.contextOf(typeOnly, {}).has(f21.id, role)), [true, true]);
  const rejected = { decisions: { roles: { [typeOnly.columns[0].id]: 'rejected' } } };
  assert.deepEqual(['hoursYear', 'hoursYearPrev'].map(role => C.contextOf(typeOnly, rejected).has(f21.id, role)), [false, true]);
  const ownColumn = handDataset({ tables: [f21], columns: [typed('Ан-26 / Наліт у 2026 році', 'hoursYear'), colRow(f21, 'Наліт за 2026', 'hoursYear')] });
  const hidden = { decisions: { hiddenColumns: [ownColumn.columns[1].id] } };
  assert.equal(C.contextOf(ownColumn, {}).has(f21.id, 'hoursYear'), true);
  assert.equal(C.contextOf(ownColumn, hidden).has(f21.id, 'hoursYear'), false, 'свою графу приховано — набір даних бере її, а не типи');
  assert.equal(C.contextOf(handDataset({ tables: [f21], columns: [typed('Ан-26 / Наліт', undefined)] }), {}).has(f21.id, 'hoursYear'), false);
  assert.deepEqual(C.LINKS.map(link => [link.id, link.title, link.text]),
    [[LINK_UNIT, 'Підрозділ ↔ Військова частина', 'У таблиці ПММ немає «Підрозділу», але є «Військова частина». Зв’язати, щоб фільтр за підрозділом діяв і тут?']]);
  // Відпустки без тривалості: модуль стоїть, але картка заздалегідь каже, чому він буде порожній.
  const leave = rosterFolder({ roles: ['person', 'leaveDate'] }).dataset;
  const gaps = [{ id: 'leave-calendar', modules: ['leave-calendar'], text: 'у графі «Відпустка» лише дата, без тривалості' }];
  const note = byId(C.catalogFor({ ...leave, gaps }, {}))['leave-calendar'];
  assert.deepEqual([note.available, note.dataNote], [true, 'у графі «Відпустка» лише дата, без тривалості']);
  assert.equal(byId(C.catalogFor({ ...dataset, gaps }, {}))['leave-calendar'].dataNote, null, 'недоступному модулю примітка не потрібна');
  assert.equal(byId(C.catalogFor(leave, {}))['leave-calendar'].dataNote, null);
});

test('налаштування, банер і чистота: вхідні дані не змінюються', () => {
  const dataset = handDataset({ subunits: [{ id: 'а', name: '1 авіаційна ескадрилья Тестенка' }] });
  assert.deepEqual(C.defaultSettingsFor(dataset, 'unit-card'), { unit: '1 авіаційна ескадрилья Тестенка' });
  assert.deepEqual(C.defaultSettingsFor(dataset, 'p-image'), { art: 'contour', caption: 'Навчальна тека' });
  assert.equal(C.defaultSettingsFor(dataset, 'p-banner').source, 'kpi-hours');
  assert.deepEqual(C.defaultSettingsFor(dataset, 'records'), {});
  assert.deepEqual([C.bannerHeading('kpi-hours'), C.bannerHeading('records'), C.bannerHeading('немає')],
    ['Наліт частини', 'База даних', 'Показник частини']);
  const freeze = value => {
    if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  const { dataset: roster } = rosterFolder();
  const frozen = freeze(structuredClone(roster));
  const state = freeze({ decisions: { roles: {}, hiddenColumns: [], addedColumns: [], links: { accepted: [], declined: [] } }, instances: [] });
  const first = C.catalogFor(frozen, state);
  assert.deepEqual(C.catalogFor(frozen, state), first, 'той самий вхід — той самий каталог');
  first[0].views.push('x');
  assert.deepEqual(C.catalogFor(frozen, state)[0].views, ['kpi'], 'картки — нові об’єкти');
  assert.equal(C.moduleOf(frozen, 'records').title, 'База даних');
  assert.equal(C.moduleOf(frozen, 'немає'), null);
});

/* ------------------------------------------------------------------ синтетичні теки через читач */

test('картки каталогу однакові для двох різних синтетичних тек, крім доступності', async t => {
  const full = await readFolder(t);
  if (!full) return;
  const bare = await readFolder(t, { training: 0, fuel: 0 });
  const double = await readFolder(t, { training: 2, fuel: 2 });
  const a = C.catalogFor(build(full), {});
  const b = C.catalogFor(build(bare), {});
  const c = C.catalogFor(build(double), {});
  assert.equal(a.length, 45);
  for (let i = 0; i < a.length; i += 1) {
    assert.deepEqual(without(b[i], C.AVAILABILITY_FIELDS), without(a[i], C.AVAILABILITY_FIELDS), a[i].id);
    assert.deepEqual(without(c[i], C.AVAILABILITY_FIELDS), without(a[i], C.AVAILABILITY_FIELDS), a[i].id);
    assert.deepEqual(a[i].preview, { kind: a[i].kind, variant: a[i].views[0] }, a[i].id);
  }
  // Прев'ю — лише вид і варіант, без значень із таблиць.
  assert.deepEqual(byId(a).staffing.preview, { kind: 'share', variant: 'ring' });
  assert.deepEqual(byId(a)['fuel-dynamics'].preview, { kind: 'line', variant: 'line' });
  // Тека справді інша: доступність різниться.
  const changed = a.filter((entry, i) => entry.available !== b[i].available).map(entry => entry.id);
  assert.deepEqual(changed, ['kpi-fuel', 'fuel-left', 'fuel-flow', 'meteo', 'plan-fact', 'fuel-dynamics', 'crew-ready']);
});

test('синтетична тека: недоступні лише модулі з доданими стовпцями і ГКП, з різними причинами', async t => {
  const output = await readFolder(t);
  if (!output) return;
  const entries = C.catalogFor(build(output), {});
  const items = byId(entries);
  assert.deepEqual(entries.filter(entry => !entry.available).map(entry => entry.id), [...UNAVAILABLE, ...GKP]);
  for (const id of UNAVAILABLE) {
    const entry = items[id];
    assert.deepEqual([entry.reasonKind, entry.canAddColumns, entry.columnsAdded], ['columns', true, false], id);
    assert.equal(entry.reason, `Бракує стовпців: ${entry.adds.map(label => `«${label}»`).join(', ')}.`, id);
    assert.deepEqual(entry.missingLabels, entry.adds, id);
  }
  for (const id of GKP) {
    assert.deepEqual([items[id].reasonKind, items[id].reason, items[id].canAddColumns], ['file', GKP_MISSING_TEXT, false], id);
  }
  for (const entry of entries) {
    assert.equal(entry.canPlace, entry.available && entry.copiesUsed < 4, entry.id);
    if (entry.available) assert.deepEqual([entry.reason, entry.reasonKind, entry.missing], [null, null, []], entry.id);
    for (const key of ['levelLabel', 'groupLabel', 'sizeLabel', 'kindLabel', 'tableLabel', 'copiesText']) {
      assert.ok(typeof entry[key] === 'string' && entry[key].trim(), `${entry.id}.${key}`);
    }
  }
  assert.equal(items.records.tableLabel, 'Бойовий розрахунок (обидві таблиці)');
  assert.equal(items.meteo.tableLabel, 'Д-03 Рівень підготовки (Ф-21)');
  assert.equal(items['fuel-left'].tableLabel, 'Додаток по ПММ');
  assert.equal(items['kpi-people'].tableLabel, 'Бойовий розрахунок (обидві таблиці) і Д-03 Рівень підготовки (Ф-21)');
  assert.deepEqual([items['p-text'].tableLabel, items['p-banner'].tableLabel, items.journal.tableLabel, items['kpi-files'].tableLabel],
    ['не потрібна', 'та, з якої обрано показник', 'Журнал записів EasyWAR', 'Усі таблиці теки']);
  assert.equal(items['hours-year'].needsLabels.join(', '), 'Наліт за 2026, Наліт за 2025');
  assert.equal(items.fleet.mainBlocked, `Книга «${SYNTHETIC_FILES.pmm}» — про пальне: стовпці техніки до неї не дописуємо. Створіть окрему таблицю.`);
  assert.deepEqual([items.checks.suggestedPlace, items.checks.mainBlocked], ['main', null]);
  assert.equal(items['leave-calendar'].dataNote, 'у графі «Відпустка» лише дата, без тривалості');
  // Справжній .doc ГКП у тій самій теці: причина E1 з його назвою.
  const withDoc = build(output, { files: [...(output.files ?? []), { name: 'Таблиця комісування ГКП.doc', format: 'doc' }] });
  assert.deepEqual(GKP.map(id => byId(C.catalogFor(withDoc, {}))[id].reason), [E1_TEXT, E1_TEXT]);
});

test('синтетична тека без Ф-21 і ПММ: «Бракує стовпців» називає саме відсутні графи', async t => {
  const output = await readFolder(t, { training: 0, fuel: 0 });
  if (!output) return;
  const items = byId(C.catalogFor(build(output), {}));
  assert.deepEqual([items.meteo.reasonKind, items.meteo.reason], ['columns', 'Бракує стовпців: «П.І.Б.», «Рівень підготовки за метеоумовами».']);
  assert.equal(items['plan-fact'].reason, 'Бракує стовпців: «Підрозділ», «Наліт за 2026», «План нальоту на рік».');
  assert.equal(items['kpi-fuel'].reason, 'Бракує стовпців: «Залишок, т», «Дата звіту».');
  assert.equal(items['crew-ready'].reason, 'Бракує стовпців: «Рівень підготовки за метеоумовами».');
  assert.equal(items.meteo.tableLabel, 'Рівень підготовки (у теці немає)');
  assert.equal(items['kpi-fuel'].tableLabel, 'Забезпечення пальним (ПММ) (у теці немає)');
  assert.equal(items['kpi-links'].available, true, 'дві книги Д-02 — дві таблиці з особами');
  assert.deepEqual([items.fleet.mainBlocked, items['fuel-norm'].suggestedPlace], [C.MSG.noMainTable, 'own']);
});

test('книга ПММ у теці є, але не прочиталася: джерело модулів — «(не прочитано)», а не «у теці немає»', async t => {
  const output = await readFolder(t);
  if (!output) return;
  const pmm = SYNTHETIC_FILES.pmm;
  const broken = {
    ...output,
    books: output.books.filter(book => book.fileName !== pmm),
    views: output.views.filter(view => view.fileName !== pmm),
    extras: (output.extras ?? []).filter(item => item.fileName !== pmm),
    errors: [{ fileName: pmm, error: 'Не вдалося прочитати книгу: файл пошкоджено.' }],
  };
  const dataset = build(broken);
  const items = byId(C.catalogFor(dataset, {}));
  for (const id of ['kpi-fuel', 'fuel-left', 'fuel-dynamics']) {
    assert.equal(items[id].tableLabel, 'Додаток по ПММ (не прочитано)', id);
    assert.equal(items[id].available, false, id);
  }
  assert.deepEqual(C.unreadFilesOf({ dataset }, C.CATALOG.find(module => module.id === 'kpi-fuel')).map(file => file.name), [pmm]);
  // Модулі, яким книга ПММ не потрібна, свого джерела не міняють.
  assert.equal(items.records.tableLabel, 'Бойовий розрахунок (обидві таблиці)');
  assert.equal(items.meteo.tableLabel, 'Д-03 Рівень підготовки (Ф-21)');
  // Без книги взагалі — як і було: «у теці немає».
  assert.deepEqual(C.unreadFilesOf({ dataset: build(output) }, C.CATALOG.find(module => module.id === 'kpi-fuel')), []);
});

test('синтетична тека з ПММ лише за рік: модулі пального — за «Періодом звіту», динаміка — з приміткою', async t => {
  const output = await readFolder(t, { fuel: 2 }, { drop: [SYNTHETIC_FILES.pmm] });
  if (!output) return;
  const dataset = build(output);
  assert.equal(dataset.fuelMode, 'snapshot');
  const items = byId(C.catalogFor(dataset, {}));
  for (const id of ['kpi-fuel', 'fuel-left', 'fuel-flow', 'fuel-dynamics']) {
    assert.deepEqual([items[id].available, items[id].dateRole, items[id].needs.includes('reportPeriod')], [true, null, true], id);
  }
  assert.equal(items['kpi-fuel'].about, 'Залишок пального за підсумком ПММ за рік: дат звітів у книзі немає.');
  assert.equal(items['fuel-dynamics'].dataNote, 'у книзі ПММ лише річний підсумок, без місяців');
  assert.equal(items['fuel-left'].tableLabel, 'Додаток по ПММ за рік');
});
