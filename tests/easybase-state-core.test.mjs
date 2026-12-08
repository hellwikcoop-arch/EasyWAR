// easyBASE: стан дашборда теки (src/workspace/easybase/easybase-state-core.js). Переходи перенесено з
// прототипу (core.js, розділ «стан»); тут — тексти кожної відмови, межі, карусель, зв'язки, стовпці й
// чистота на малих наборах даних, написаних руками (лише вигадані назви), і на синтетичній теці через
// справжній читач Rust (tests/helpers/easybase-reader.mjs; без cargo ця перевірка пропускається).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SYNTHETIC_SUBUNITS, SYNTHETIC_SURNAMES, SYNTHETIC_TODAY, syntheticJournal, syntheticWorkbooks } from './fixtures/easybase-synthetic.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';
import { GKP_MISSING_REASON, LINK_UNIT, buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { ROLE_BY_ID } from '../src/workspace/easybase/easybase-roles-core.js';
import { columnKey, tableKey } from '../src/workspace/tables-label-core.js';
import * as C from '../src/workspace/easybase/easybase-catalog-core.js';
import * as S from '../src/workspace/easybase/easybase-state-core.js';

const TODAY = SYNTHETIC_TODAY;
const YEARS = { hoursYear: 2026, hoursYearPrev: 2025, current: 2026 };

const COPY_TEXT = 'Один модуль на одній таблиці можна поставити не більш як 4 рази.';
const E1_TEXT = 'Таблиця «Таблиця комісування ГКП.doc» — документ Word 97–2003. Форм із таких файлів EasyWAR зараз не читає: файл лише відкривається в EasyDoc. Збережіть таблицю як книгу Excel (.xlsx) — тоді ці модулі можна буде побудувати.';
const GKP_MISSING_TEXT = 'Потрібна таблиця ГКП у форматі .xlsx з графами «Обов’язки у складі ГКП», «Кількість керівництв», «Дата перевірки», «Дата крайнього керівництва».';
const REFUSALS = {
  copyLimit: COPY_TEXT,
  unknownModule: 'Модуль не знайдено',
  notAvailable: 'Цей модуль поки недоступний: спершу додайте потрібні стовпці.',
  lastPart: 'У модулі має лишитися хоча б одна частина.',
  alreadyAdded: 'Стовпці для цього модуля вже додано.',
  noMainTable: 'У теці немає таблиці, до якої можна дописати ці стовпці. Створіть окрему таблицю.',
  carouselSelf: 'Карусель не можна покласти в карусель.',
  carouselHas: 'Цей модуль уже є в каруселі.',
};

/* ------------------------------------------------------------------ малі набори даних */

const fileRow = (name, extra = {}) => ({
  id: name.toLocaleLowerCase('uk'), name, kind: /\.xls$/iu.test(name) ? 'xls' : /\.doc$/iu.test(name) ? 'doc97' : 'xlsx',
  writable: !/\.xls$/iu.test(name), error: null, ...extra,
});
const tableRow = (fileName, sheet, kind, extra = {}) => ({
  id: tableKey(fileName, sheet), fileId: fileName.toLocaleLowerCase('uk'), fileName, sheet,
  label: fileName.replace(/\.[a-z]+$/iu, ''), short: sheet, kind, form: null, title: null, structure: [], roles: [], columns: [],
  records: 3, vacant: 0, writable: true, readOnlyReason: null, ...extra,
});
const colRow = (table, label, role, extra = {}) => ({
  id: columnKey(table.fileName, table.sheet, label), table: table.id, fileName: table.fileName, sheet: table.sheet, fieldId: label,
  label, role, type: ROLE_BY_ID[role]?.type ?? 'text', roleState: role ? 'confirmed' : 'unknown', candidates: role ? [role] : [],
  secondRow: false, provides: [...(ROLE_BY_ID[role]?.provides ?? [])], decided: null, ...extra,
});
const handDataset = ({ files = [], tables = [], columns = [], gaps = [], subunits = [], ...rest } = {}) => ({
  today: TODAY, folder: 'Навчальна тека', years: YEARS, tables, files, columns, gaps, subunits, fuelMode: 'none',
  range: { from: '2026-01-10', to: '2026-12-01', outside: 0, outliers: [] }, ...rest,
});
const ROSTER_ROLES = ['person', 'position', 'hoursTotal', 'medicalDate', 'rank'];
/** Тека з однією таблицею Д-02 (вигадані назви файлів і підрозділів). */
function rosterFolder({ name = 'Д-02 Розрахунок Тестенка.xlsx', roles = ROSTER_ROLES, extra = {} } = {}) {
  const file = fileRow(name);
  const table = tableRow(name, 'Аркуш1', 'roster');
  const columns = roles.map(role => colRow(table, ROLE_BY_ID[role].label, role));
  const subunits = [{ id: 'перша ланка тестенка', name: 'Перша ланка Тестенка' }, { id: 'друга ланка пробенка', name: 'Друга ланка Пробенка' }];
  return { file, table, columns, dataset: handDataset({ files: [file], tables: [table], columns, subunits, ...extra }) };
}
const keyOf = (columns, role) => columns.find(column => column.role === role).id;
const ids = state => state.layout.instances.map(inst => inst.id);
const modulesOn = state => state.layout.instances.map(inst => inst.moduleId);
const freeze = value => {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
};

/* ------------------------------------------------------------------ типовий розклад */

test('типовий розклад: SPEC 6.6, свій період «Строків ЛЛК і ПМО», карусель із трьома слайдами', () => {
  const layout = S.defaultLayout(TODAY);
  assert.deepEqual(layout.instances.map(inst => [inst.moduleId, inst.w]), [
    ['kpi-people', 2], ['kpi-staffing', 2], ['kpi-marks', 2], ['kpi-hours', 2], ['kpi-fuel', 2], ['kpi-medical', 2],
    ['sections', 8], ['staffing', 4], ['medical-timeline', 8], ['attention', 4], ['fuel-dynamics', 8], ['fuel-left', 4],
    ['klass', 4], ['ranks', 4], ['meteo', 4], ['leave-calendar', 6], ['plan-fact', 6], ['p-carousel', 6], ['crew-ready', 6],
    ['records', 12],
  ]);
  assert.deepEqual(layout.instances.map(inst => inst.id), Array.from({ length: 20 }, (_, i) => `i${i + 1}`));
  assert.equal(layout.seq, 20);
  assert.deepEqual(layout.period, { mode: 'all' });
  assert.deepEqual([layout.filters, layout.tables], [[], {}]);
  const medical = layout.instances.find(inst => inst.moduleId === 'medical-timeline');
  assert.deepEqual(medical.ownPeriod, { mode: 'range', from: '2026-11-01', to: '2027-02-28' });
  assert.ok(layout.instances.filter(inst => inst !== medical).every(inst => inst.ownPeriod === null));
  const carousel = layout.instances.find(inst => inst.moduleId === 'p-carousel');
  assert.deepEqual(layout.carousel, { [carousel.id]: { slides: ['age', 'service', 'hours-unit'], auto: true } });
  for (const inst of layout.instances) {
    const module = C.CATALOG.find(item => item.id === inst.moduleId);
    assert.deepEqual([inst.style, inst.accent, inst.background, inst.variant, inst.hiddenParts], ['standard', 'auto', 'none', module.views[0], []]);
  }
  // Свій період рахується від «сьогодні», а не від сталої дати; через межу року й 29 лютого.
  assert.deepEqual(S.medicalWindow('2026-01-15'), { mode: 'range', from: '2025-12-01', to: '2026-03-31' });
  assert.deepEqual(S.medicalWindow('2027-12-31'), { mode: 'range', from: '2027-11-01', to: '2028-02-29' });
  assert.deepEqual(S.defaultLayout('2027-12-31').instances[8].ownPeriod, { mode: 'range', from: '2027-11-01', to: '2028-02-29' });
  assert.throws(() => S.defaultLayout('07.12.2026'), TypeError);
  assert.throws(() => S.defaultLayout(), TypeError);
  assert.deepEqual(S.defaultState(TODAY).decisions, S.emptyDecisions());
  assert.deepEqual(S.emptyState(), {
    layout: { period: { mode: 'all' }, instances: [], seq: 0, carousel: {}, filters: [], tables: {} },
    decisions: { links: { accepted: [], declined: [], maps: {} }, roles: {}, addedColumns: [], hiddenColumns: [] },
    notice: null, lastId: null,
  });
  assert.notEqual(S.defaultLayout(TODAY), S.defaultLayout(TODAY), 'кожен виклик — новий об’єкт');
});

/* ------------------------------------------------------------------ модулі на дашборді */

test('place: модуль стає на місце; відмови — з точними текстами', () => {
  const { dataset } = rosterFolder();
  const core = S.createStateCore(dataset, { today: TODAY });
  let state = core.place(S.emptyState(), 'kpi-people');
  assert.equal(state.notice, null);
  assert.deepEqual(state.layout.instances, [{
    id: 'i1', moduleId: 'kpi-people', w: 2, style: 'standard', accent: 'auto', background: 'none', variant: 'kpi',
    ownPeriod: null, hiddenParts: [], settings: {},
  }]);
  assert.equal(state.lastId, 'i1');
  state = core.place(state, 'records', 0);
  assert.deepEqual([ids(state), state.lastId], [['i2', 'i1'], 'i2']);
  state = core.place(state, 'kpi-hours', 1.6);
  assert.deepEqual(modulesOn(state), ['records', 'kpi-people', 'kpi-hours']);
  // Картка підрозділу — перший підрозділ теки; зображення — назва теки.
  state = core.place(state, 'unit-card');
  assert.deepEqual(state.layout.instances.at(-1).settings, { unit: 'Перша ланка Тестенка' });
  state = core.place(state, 'p-image');
  assert.deepEqual(state.layout.instances.at(-1).settings, { art: 'contour', caption: 'Навчальна тека' });
  // Невідомий модуль, модуль без потрібних стовпців.
  const unknown = core.place(state, 'немає');
  assert.deepEqual(unknown.notice, { tone: 'warn', text: REFUSALS.unknownModule });
  assert.deepEqual(unknown.layout, state.layout, 'відмова розкладу не змінює');
  assert.equal(unknown.lastId, null);
  assert.deepEqual(core.place(state, 'meteo').notice, { tone: 'warn', text: REFUSALS.notAvailable });
  assert.deepEqual(core.place(state, 'checks').notice?.text, REFUSALS.notAvailable);
  // ГКП: причина «файл» — та сама, що в каталозі (E1 з назвою .doc або «Потрібна таблиця ГКП…»).
  assert.equal(core.place(state, 'gkp-controls').notice.text, GKP_MISSING_TEXT);
  assert.equal(GKP_MISSING_REASON, GKP_MISSING_TEXT);
  const withDoc = S.createStateCore({ ...dataset, gaps: [{ id: 'gkp', modules: ['gkp-controls', 'gkp-break'], text: E1_TEXT }] });
  assert.equal(withDoc.place(state, 'gkp-break').notice.text, E1_TEXT);
  // Не більш як 4 копії; наступна дія прибирає пояснення.
  let four = S.emptyState();
  for (let i = 0; i < 4; i += 1) four = core.place(four, 'kpi-people');
  assert.equal(C.copiesOf(four, 'kpi-people'), 4);
  const fifth = core.place(four, 'kpi-people');
  assert.deepEqual(fifth.notice, { tone: 'warn', text: COPY_TEXT });
  assert.equal(C.MSG.copyLimit, COPY_TEXT);
  assert.equal(fifth.layout.instances.length, 4);
  assert.equal(core.clearNotice(fifth).notice, null);
  assert.equal(core.place(fifth, 'records').notice, null);
  // Модуль персоналізації без таблиці ставиться завжди.
  assert.equal(core.place(S.createStateCore(handDataset()).place(S.emptyState(), 'p-text'), 'p-carousel').notice, null);
});

test('copy, remove, move, nudge: порядок, налаштування, карусель і «Таблицею»', () => {
  const { dataset } = rosterFolder();
  const core = S.createStateCore(dataset);
  let state = S.defaultState(TODAY);
  state = core.setStyle(state, 'i2', 'command');
  state = core.setSettings(state, 'i2', { heading: 'ігнорується' });
  state = core.togglePart(state, 'i2', 'ring');
  state = core.setTableView(state, 'i2', true);
  state = core.setOwnPeriod(state, 'i2', { mode: 'week' });
  const copied = core.copy(state, 'i2');
  assert.deepEqual(ids(copied).slice(0, 4), ['i1', 'i2', 'i21', 'i3']);
  assert.equal(copied.lastId, 'i21');
  const twin = copied.layout.instances[2];
  assert.deepEqual([twin.moduleId, twin.style, twin.hiddenParts, twin.ownPeriod, copied.layout.tables.i21],
    ['kpi-staffing', 'command', ['ring'], { mode: 'week' }, true]);
  assert.equal(copied.layout.seq, 21);
  assert.deepEqual(core.copy(state, 'i999').notice?.text, REFUSALS.unknownModule);
  let four = state;
  for (let i = 0; i < 3; i += 1) four = core.copy(four, 'i1');
  assert.deepEqual(core.copy(four, 'i1').notice?.text, COPY_TEXT);
  // Копія каруселі має свої слайди.
  const carouselId = state.layout.instances.find(inst => inst.moduleId === 'p-carousel').id;
  const carousels = core.copy(state, carouselId);
  assert.deepEqual(carousels.layout.carousel.i21, { slides: ['age', 'service', 'hours-unit'], auto: true });
  assert.notEqual(carousels.layout.carousel.i21.slides, carousels.layout.carousel[carouselId].slides);
  // remove: місце звільняється, «Таблицею» і карусель модуля прибираються, слайд-екземпляр стає модулем.
  let slides = core.addSlide(state, carouselId, 'i1');
  slides = core.addSlide(slides, carouselId, 'kpi-people');
  slides = core.addSlide(slides, carouselId, 'i2');
  const removed = core.remove(slides, 'i1');
  assert.deepEqual(removed.layout.carousel[carouselId].slides, ['age', 'service', 'hours-unit', 'kpi-people', 'i2']);
  const removedTwo = core.remove(removed, 'i2');
  assert.deepEqual(removedTwo.layout.carousel[carouselId].slides, ['age', 'service', 'hours-unit', 'kpi-people', 'kpi-staffing']);
  assert.equal(Object.hasOwn(removedTwo.layout.tables, 'i2'), false);
  assert.equal(Object.hasOwn(core.remove(state, carouselId).layout.carousel, carouselId), false);
  assert.deepEqual(core.remove(state, 'i999').layout, state.layout);
  // move: місце ПІСЛЯ перенесення; поза межами — до краю.
  assert.deepEqual(ids(core.move(state, 'i1', 2)).slice(0, 4), ['i2', 'i3', 'i1', 'i4']);
  assert.deepEqual(ids(core.move(state, 'i3', -5)).slice(0, 3), ['i3', 'i1', 'i2']);
  assert.deepEqual(ids(core.move(state, 'i1', 99)).at(-1), 'i1');
  assert.deepEqual(ids(core.move(state, 'i1', 'x')).at(-1), 'i1', 'не число — у кінець, як у прототипі');
  assert.deepEqual(ids(core.nudge(state, 'i2', -1)).slice(0, 2), ['i2', 'i1']);
  assert.deepEqual(ids(core.nudge(state, 'i2', 3)).slice(0, 3), ['i1', 'i3', 'i2']);
  assert.deepEqual(ids(core.nudge(state, 'i1', -1)), ids(state));
  assert.deepEqual(ids(core.nudge(state, 'i20', 1)), ids(state));
  assert.deepEqual(ids(core.nudge(state, 'i999', 1)), ids(state));
});

test('розмір, вигляд і частини: найближчий дозволений розмір, лише відомі значення, остання частина лишається', () => {
  const core = S.createStateCore(rosterFolder().dataset);
  const state = S.defaultState(TODAY);
  const w = (next, id) => next.layout.instances.find(inst => inst.id === id).w;
  assert.deepEqual(S.sizesFor('kpi-people'), [2, 4, 6, 8, 12]);
  assert.deepEqual(S.sizesFor('records'), [6, 8, 12]);
  assert.deepEqual(core.sizesFor('немає'), []);
  // Рівна відстань — більший розмір.
  assert.deepEqual([1, 3, 5, 7, 10, 100, '6', 6.9].map(value => w(core.resize(state, 'i1', value), 'i1')), [2, 4, 6, 8, 12, 12, 6, 6]);
  assert.equal(w(core.resize(state, 'i20', 2), 'i20'), 6, '«База даних» не вужча за половину');
  assert.deepEqual(['abc', null, undefined, '', NaN, {}].map(value => w(core.resize(state, 'i1', value), 'i1')), [2, 2, 2, 2, 2, 2]);
  const styled = core.setBackground(core.setAccent(core.setStyle(state, 'i1', 'branch'), 'i1', 'teal'), 'i1', 'glow');
  assert.deepEqual(['style', 'accent', 'background'].map(key => styled.layout.instances[0][key]), ['branch', 'teal', 'glow']);
  const junk = core.setBackground(core.setAccent(core.setStyle(state, 'i1', 'neon'), 'i1', 'pink'), 'i1', 'stars');
  assert.deepEqual(['style', 'accent', 'background'].map(key => junk.layout.instances[0][key]), ['standard', 'auto', 'none']);
  const staffing = state.layout.instances.find(inst => inst.moduleId === 'staffing').id;
  assert.equal(core.setVariant(state, staffing, 'bars').layout.instances.find(inst => inst.id === staffing).variant, 'bars');
  assert.equal(core.setVariant(state, staffing, 'line').layout.instances.find(inst => inst.id === staffing).variant, 'ring');
  // Частини: «Укомплектованість» має число й кільце; сховати обидві не можна.
  const one = core.togglePart(state, 'i2', 'number');
  assert.deepEqual(one.layout.instances[1].hiddenParts, ['number']);
  const last = core.togglePart(one, 'i2', 'ring');
  assert.deepEqual(last.notice, { tone: 'warn', text: REFUSALS.lastPart });
  assert.deepEqual(last.layout.instances[1].hiddenParts, ['number']);
  assert.deepEqual(core.togglePart(one, 'i2', 'number').layout.instances[1].hiddenParts, []);
  assert.deepEqual(core.togglePart(state, 'i2', 'bars').layout.instances[1].hiddenParts, [], 'чужа частина — без змін');
  assert.deepEqual(core.togglePart(state, 'i1', 'number').notice?.text, REFUSALS.lastPart, 'модуль з однією частиною');
  assert.equal(core.togglePart(state, 'i20', 'number').notice, null, 'модуль без частин — без змін');
  assert.deepEqual(core.setStyle(state, 'i999', 'branch').layout, state.layout);
});

test('періоди: спільний і свій; «Обраний період» без дат бере попередній або 30 днів до сьогодні', () => {
  const core = S.createStateCore(rosterFolder().dataset, { today: TODAY });
  const state = S.defaultState(TODAY);
  assert.deepEqual(core.setPeriod(state, { mode: 'week' }).layout.period, { mode: 'week' });
  assert.deepEqual(core.setPeriod(state, { mode: 'range', from: '2026-12-01', to: '2026-11-01' }).layout.period,
    { mode: 'range', from: '2026-11-01', to: '2026-12-01' });
  assert.deepEqual(core.setPeriod(state, { mode: 'range', from: 'x' }).layout.period, { mode: 'range', from: '2026-11-08', to: TODAY });
  const ranged = core.setPeriod(state, { mode: 'range', from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(core.setPeriod(ranged, { mode: 'range', from: '2026-02-30', to: '2026-03-01' }).layout.period,
    { mode: 'range', from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(core.setPeriod(state, { mode: 'year' }).layout.period, { mode: 'all' });
  assert.deepEqual(core.setPeriod(state, null).layout.period, { mode: 'all' });
  // Свій період модуля; null — знову спільний.
  const own = core.setOwnPeriod(state, 'i1', { mode: 'month' });
  assert.deepEqual(own.layout.instances[0].ownPeriod, { mode: 'month' });
  assert.equal(core.setOwnPeriod(own, 'i1', null).layout.instances[0].ownPeriod, null);
  assert.deepEqual(core.setOwnPeriod(state, 'i9', { mode: 'range' }).layout.instances[8].ownPeriod,
    { mode: 'range', from: '2026-11-01', to: '2027-02-28' }, 'попередній обраний період модуля');
  assert.deepEqual(core.setOwnPeriod(state, 'i1', { mode: 'range' }).layout.instances[0].ownPeriod, { mode: 'range', from: '2026-11-08', to: TODAY });
  assert.deepEqual(core.setOwnPeriod(own, 'i1', { mode: 'зірки' }).layout.instances[0].ownPeriod, { mode: 'month' });
  // Межі: тиждень — 7 днів, місяць — 30, «весь» — з набору даних, обраний — як є.
  const range = mode => core.periodRange(core.setPeriod(state, { mode }));
  assert.deepEqual(range('week'), { from: '2026-12-01', to: TODAY, text: '01.12.2026–07.12.2026', mode: 'week', label: 'Тиждень' });
  assert.deepEqual([range('month').from, range('month').to, range('month').label], ['2026-11-08', TODAY, 'Місяць']);
  assert.deepEqual([range('all').from, range('all').to, range('all').label], ['2026-01-10', '2026-12-01', 'Весь доступний період']);
  assert.deepEqual(core.periodRange(state, { mode: 'range', from: '2026-03-01', to: '2026-03-02' }).text, '01.03.2026–02.03.2026');
  const bare = S.createStateCore(handDataset({ range: null }));
  assert.deepEqual([bare.periodRange(state).from, bare.periodRange(state).to], [TODAY, TODAY]);
  // «Сьогодні» — з набору даних, якщо не передано; без нього — помилка.
  assert.equal(S.createStateCore(handDataset({ today: '2027-03-01' })).today, '2027-03-01');
  assert.throws(() => S.createStateCore(handDataset({ today: null })), TypeError);
  assert.throws(() => S.createStateCore({}, { today: '2026-02-30' }), TypeError);
});

test('налаштування: банер, напис, зображення, картка підрозділу — лише відомі поля в межах', () => {
  const core = S.createStateCore(rosterFolder().dataset);
  let state = core.place(S.emptyState(), 'p-banner');
  const banner = next => next.layout.instances[0].settings;
  assert.deepEqual(banner(state), C.DEFAULT_SETTINGS['p-banner']);
  // Число — лише з модуля-показника; заголовок іде за ним, доки не вписано свій.
  state = core.setSettings(state, 'i1', { source: 'records' });
  assert.equal(banner(state).source, 'kpi-hours');
  state = core.setSettings(state, 'i1', { source: 'kpi-people' });
  assert.deepEqual([banner(state).source, banner(state).heading, banner(state).headingAuto], ['kpi-people', 'Льотний склад частини', true]);
  state = core.setSettings(state, 'i1', { heading: 'Наш склад' });
  assert.deepEqual([banner(state).heading, banner(state).headingAuto], ['Наш склад', false]);
  state = core.setSettings(state, 'i1', { source: 'hours-year' });
  assert.deepEqual([banner(state).source, banner(state).heading], ['hours-year', 'Наш склад'], 'власний заголовок лишається');
  state = core.setSettings(state, 'i1', { headingAuto: true });
  assert.deepEqual([banner(state).heading, banner(state).headingAuto], ['Наліт частини за рік', true]);
  state = core.setSettings(state, 'i1', { heading: 'Наліт частини за рік' });
  assert.equal(banner(state).headingAuto, true, 'той самий текст, що й автоматичний, автоматики не вимикає');
  // Межі: заголовок 80, текст 280; не рядок — без змін; невідомі поля не беруться.
  state = core.setSettings(state, 'i1', { heading: 'Н'.repeat(100), text: 'т'.repeat(300), number: 999, html: '<b>' });
  assert.deepEqual([banner(state).heading.length, banner(state).text.length, banner(state).headingAuto], [80, 280, false]);
  assert.deepEqual(Object.keys(banner(state)).sort(), ['heading', 'headingAuto', 'source', 'text']);
  const kept = core.setSettings(state, 'i1', { heading: 42, text: null });
  assert.deepEqual([banner(kept).heading, banner(kept).text], [banner(state).heading, banner(state).text]);
  const emoji = core.setSettings(state, 'i1', { heading: `${'а'.repeat(79)}🙂` });
  assert.equal(banner(emoji).heading, 'а'.repeat(79), 'половинка сурогатної пари на краю відкидається');
  // Напис і зображення.
  let text = core.place(S.emptyState(), 'p-text');
  text = core.setSettings(text, 'i1', { heading: 'Нагадування', text: 'Перевірити ЛЛК', source: 'kpi-people' });
  assert.deepEqual(text.layout.instances[0].settings, { heading: 'Нагадування', text: 'Перевірити ЛЛК' });
  let image = core.place(S.emptyState(), 'p-image');
  image = core.setSettings(image, 'i1', { art: 'bars', caption: 'п'.repeat(90) });
  assert.deepEqual([image.layout.instances[0].settings.art, image.layout.instances[0].settings.caption.length], ['bars', 80]);
  assert.equal(core.setSettings(image, 'i1', { art: 'photo' }).layout.instances[0].settings.art, 'bars');
  // Картка підрозділу — лише підрозділ теки.
  let card = core.place(S.emptyState(), 'unit-card');
  card = core.setSettings(card, 'i1', { unit: 'Друга ланка Пробенка' });
  assert.equal(card.layout.instances[0].settings.unit, 'Друга ланка Пробенка');
  assert.equal(core.setSettings(card, 'i1', { unit: 'Невідома ланка' }).layout.instances[0].settings.unit, 'Друга ланка Пробенка');
  // Без списку підрозділів (так читає документ теки) — будь-який рядок до 200 символів.
  assert.deepEqual(S.applySettings('unit-card', { unit: '' }, { unit: 'Невідома ланка' }), { unit: 'Невідома ланка' });
  assert.deepEqual(S.applySettings('unit-card', { unit: '' }, { unit: 'л'.repeat(201) }), { unit: '' });
  assert.deepEqual(S.applySettings('records', {}, { heading: 'x' }), {});
  assert.deepEqual(S.applySettings('p-banner', null, null), {});
});

/* ------------------------------------------------------------------ фільтри й зв'язки */

test('фільтри: одна роль — один фільтр; сталі назви для посад і ЛЛК; межа назви', () => {
  const core = S.createStateCore(rosterFolder().dataset);
  let state = core.addFilter(S.emptyState(), { role: 'unit', value: 'Перша ланка Тестенка', label: 'Перша ланка Тестенка' });
  state = core.addFilter(state, { role: 'rank', value: 'капітан' });
  assert.deepEqual(state.layout.filters, [
    { role: 'unit', value: 'Перша ланка Тестенка', label: 'Перша ланка Тестенка' }, { role: 'rank', value: 'капітан', label: 'капітан' },
  ]);
  state = core.addFilter(state, { role: 'unit', value: 'Друга ланка Пробенка' });
  assert.deepEqual(state.layout.filters.map(S.chipText), ['Підрозділ: Друга ланка Пробенка', 'Звання: капітан']);
  state = core.addFilter(state, { role: 'vacant', value: 'vacant', label: 'будь-що' });
  state = core.addFilter(state, { role: 'medicalStatus', value: 'soon' });
  assert.deepEqual(state.layout.filters.slice(2), [
    { role: 'vacant', value: 'vacant', label: 'вакантні' }, { role: 'medicalStatus', value: 'soon', label: 'спливає за 30 днів' },
  ]);
  for (const junk of [{ role: 'person', value: 'х' }, { role: 'unit', value: '' }, { role: 'vacant', value: 'всі' },
    { role: 'medicalStatus', value: 'toString' }, { role: 'unit', value: 5 }, null, 'unit']) {
    assert.deepEqual(core.addFilter(state, junk).layout.filters, state.layout.filters, JSON.stringify(junk));
  }
  assert.equal(S.cleanFilter({ role: 'klass', value: '1 клас', label: 'к'.repeat(90) }).label.length, 80);
  assert.deepEqual(core.removeFilter(state, 'rank').layout.filters.map(filter => filter.role), ['unit', 'vacant', 'medicalStatus']);
  assert.deepEqual(core.clearFilters(state).layout.filters, []);
  assert.equal(S.filterValueLabel('vacant', 'occupied'), 'зайняті');
  assert.equal(S.filterValueLabel('medicalStatus', 'constructor'), null);
});

test('зв’язки: нічого не зв’язується мовчки; прийняти, відхилити, розірвати; карта номерів частин', () => {
  const core = S.createStateCore(rosterFolder().dataset);
  const links = state => state.decisions.links;
  const report = state => core.linksReport(state).map(item => [item.id, item.status, item.statusLabel]);
  let state = S.emptyState();
  assert.deepEqual(report(state), [[LINK_UNIT, 'open', 'не вирішено']]);
  assert.equal(core.linksReport(state)[0].note, C.LINKS[0].notes.open);
  state = core.acceptLink(state, LINK_UNIT);
  assert.deepEqual([links(state).accepted, links(state).declined], [[LINK_UNIT], []]);
  assert.deepEqual(report(state), [[LINK_UNIT, 'accepted', 'зв’язано']]);
  state = core.declineLink(state, LINK_UNIT);
  assert.deepEqual([links(state).accepted, links(state).declined], [[], [LINK_UNIT]]);
  assert.deepEqual(report(state), [[LINK_UNIT, 'declined', 'не зв’язано']]);
  assert.deepEqual(links(core.acceptLink(core.acceptLink(state, LINK_UNIT), LINK_UNIT)).accepted, [LINK_UNIT]);
  assert.deepEqual(links(core.acceptLink(S.emptyState(), 'невідомий')).accepted, []);
  assert.deepEqual(links(core.declineLink(S.emptyState(), 'невідомий')).declined, []);
  // Карта «підрозділ → номери частин»: без сміття; діє лише разом із прийнятим зв'язком (data-core).
  state = core.setLinkMap(core.acceptLink(S.emptyState(), LINK_UNIT), LINK_UNIT, {
    'перша ланка тестенка': [' А1234 ', 'А1234', 'Б5678', '', 7],
    'Друга ланка Пробенка': 'В9012',
    '   ': ['Г3456'],
    ['к'.repeat(201)]: ['Д7890'],
    'без номера': [],
    'задовгий номер': ['н'.repeat(41)],
  });
  // Порожній список — явне «— не вказано —» (номер виведено з таблиць, а користувач його прибрав); сміття — ні.
  assert.deepEqual(links(state).maps, { [LINK_UNIT]: { 'перша ланка тестенка': ['А1234', 'Б5678'], 'Друга ланка Пробенка': ['В9012'], 'без номера': [] } });
  const broken = core.breakLink(state, LINK_UNIT);
  assert.deepEqual([links(broken).accepted, links(broken).declined], [[], []]);
  assert.deepEqual(links(broken).maps, links(state).maps, 'карта лишається для нового «Зв’язати»');
  assert.deepEqual(links(core.setLinkMap(state, LINK_UNIT, null)).maps, {});
  assert.deepEqual(links(core.setLinkMap(state, LINK_UNIT, { x: [] })).maps, { [LINK_UNIT]: { x: [] } }, 'лише «не вказано» — теж рішення');
  assert.deepEqual(links(core.setLinkMap(state, LINK_UNIT, { x: [''] })).maps, {}, 'список із самого сміття — не рішення');
  assert.deepEqual(S.mapCodesOf({ 'ланка': [] }, ['ланка', 'Ланка']), [], 'явне «не вказано»');
  assert.deepEqual(S.mapCodesOf({ 'ланка': [], 'Ланка': ['А1234'] }, ['ланка', 'Ланка']), ['А1234'], 'номер за будь-яким ключем переважає');
  assert.deepEqual(S.mapCodesOf({ 'Ланка': ['А1234'] }, ['ланка', 'Ланка']), ['А1234']);
  assert.equal(S.mapCodesOf({ 'інша': ['А1234'] }, ['ланка']), null, 'немає ключа — немає рішення');
  assert.deepEqual(links(core.setLinkMap(state, 'невідомий', { x: ['А1234'] })).maps, links(state).maps);
  const many = Object.fromEntries(Array.from({ length: 250 }, (_, i) => [`ланка ${i}`, Array.from({ length: 30 }, (__, j) => `А${1000 + j}`)]));
  const capped = S.cleanLinkMap(many);
  assert.deepEqual([Object.keys(capped).length, capped['ланка 0'].length], [200, 20]);
  const proto = S.cleanLinkMap(JSON.parse('{"__proto__": ["А1234"], "ланка": ["Б5678"]}'));
  assert.deepEqual(Object.keys(proto), ['ланка']);
  assert.equal(Object.getPrototypeOf(proto), Object.prototype);
  assert.equal(S.cleanLinkMap([]), null);
});

/* ------------------------------------------------------------------ графи */

test('стовпці: додати до основної чи окремої таблиці, сховати, повернути; рішення про роль', () => {
  const { dataset, table, columns } = rosterFolder();
  const core = S.createStateCore(dataset);
  const added = state => state.decisions.addedColumns.map(column => [column.id, column.tableKey, column.place]);
  let state = core.addColumns(S.emptyState(), 'checks');
  assert.equal(state.notice, null);
  assert.deepEqual(added(state), [['add.checks.date', table.id, 'main'], ['add.checks.term', table.id, 'main']]);
  assert.deepEqual(state.decisions.addedColumns[0], {
    id: 'add.checks.date', tableKey: table.id, label: 'Дата перевірки', role: 'checkDate', addedBy: 'checks', place: 'main',
  });
  assert.equal(core.place(state, 'checks').notice, null, 'модуль із доданими стовпцями стає доступним');
  assert.deepEqual(core.addColumns(state, 'checks').notice, { tone: 'warn', text: REFUSALS.alreadyAdded });
  assert.deepEqual(core.addColumns(state, 'records').notice?.text, REFUSALS.unknownModule);
  assert.deepEqual(core.addColumns(state, 'немає').notice?.text, REFUSALS.unknownModule);
  state = core.addColumns(state, 'hours-monthly');
  assert.deepEqual(added(state).slice(2), [['add.hours-monthly.date', 'own.hours-monthly', 'own'], ['add.hours-monthly.hours', 'own.hours-monthly', 'own']]);
  // Інше місце для того самого модуля замінює попередні записи.
  const moved = core.addColumns(core.hideColumn(state, 'add.checks.term'), 'checks', 'own');
  assert.deepEqual(added(moved).filter(([id]) => id.startsWith('add.checks.')), [['add.checks.date', 'own.checks', 'own'], ['add.checks.term', 'own.checks', 'own']]);
  // Основна таблиця лише для перегляду (.xls): «main» — відмова з поясненням, без місця — окрема таблиця.
  const xls = S.createStateCore(rosterFolder({ name: 'Д-02 Розрахунок Пробенка.xls' }).dataset);
  assert.equal(xls.addColumns(S.emptyState(), 'checks', 'main').notice.text,
    'Таблиця «Д-02 Розрахунок Пробенка.xls» відкривається лише для перегляду: дописати в неї стовпці не можна. Збережіть її як книгу Excel (.xlsx) або створіть окрему таблицю.');
  assert.deepEqual(added(xls.addColumns(S.emptyState(), 'checks')).map(([, key]) => key), ['own.checks', 'own.checks']);
  // Таблиці потрібного виду немає; графи вже є у файлі.
  assert.equal(S.createStateCore(handDataset()).addColumns(S.emptyState(), 'fuel-norm', 'main').notice.text, REFUSALS.noMainTable);
  const inFile = S.createStateCore(rosterFolder({ roles: ['person', 'checkDate', 'checkTerm'] }).dataset);
  assert.equal(inFile.addColumns(S.emptyState(), 'checks').notice.text, S.STATE_MSG.columnsInFile);
  assert.equal(S.STATE_MSG.columnsInFile, 'У таблицях теки вже є стовпці для цього модуля.');
  // «Видалити стовпець…»: доданий зникає з документа, графа файла ховається; ніколи не відмовляє.
  const withoutTerm = core.hideColumn(state, 'add.checks.term');
  assert.deepEqual(added(withoutTerm).map(([id]) => id), ['add.checks.date', 'add.hours-monthly.date', 'add.hours-monthly.hours']);
  assert.deepEqual(withoutTerm.decisions.hiddenColumns, []);
  assert.equal(withoutTerm.notice, null);
  assert.equal(core.addColumns(withoutTerm, 'checks').notice, null, 'неповні стовпці можна додати знову');
  const person = keyOf(columns, 'person');
  const hidden = core.hideColumn(core.hideColumn(state, person), person);
  assert.deepEqual(hidden.decisions.hiddenColumns, [person]);
  assert.equal(core.place(hidden, 'kpi-people').notice.text, REFUSALS.notAvailable);
  assert.deepEqual(core.hideColumn(state, 'немає|такої|графи').decisions, state.decisions);
  assert.deepEqual(core.restoreColumn(hidden, person).decisions.hiddenColumns, []);
  // Рішення про роль: явне, знімається null; лише для графи файла з роллю.
  let roles = core.setRoleState(hidden, keyOf(columns, 'rank'), 'rejected');
  roles = core.setRoleState(roles, keyOf(columns, 'hoursTotal'), 'confirmed');
  assert.deepEqual(roles.decisions.roles, { [keyOf(columns, 'rank')]: 'rejected', [keyOf(columns, 'hoursTotal')]: 'confirmed' });
  assert.equal(core.place(roles, 'ranks').notice.text, REFUSALS.notAvailable);
  assert.deepEqual(core.setRoleState(roles, keyOf(columns, 'hoursTotal'), null).decisions.roles, { [keyOf(columns, 'rank')]: 'rejected' });
  assert.deepEqual(core.setRoleState(roles, keyOf(columns, 'hoursTotal'), 'proposed').decisions.roles, roles.decisions.roles);
  assert.deepEqual(core.setRoleState(roles, 'немає|такої|графи', 'confirmed').decisions.roles, roles.decisions.roles);
  assert.deepEqual(core.setRoleState(roles, 'add.checks.date', 'rejected').decisions.roles, roles.decisions.roles);
  const restored = core.restoreColumns(roles, [person, keyOf(columns, 'rank'), 5]);
  assert.deepEqual([restored.decisions.hiddenColumns, restored.decisions.roles], [[], { [keyOf(columns, 'hoursTotal')]: 'confirmed' }]);
  // Особиста графа і графа без ролі рішень не приймають.
  const odd = rosterFolder();
  odd.dataset.columns.push(colRow(odd.table, 'Сімейний стан', 'personalData', { personal: true }), colRow(odd.table, 'Примітка', null));
  const oddCore = S.createStateCore(odd.dataset);
  assert.deepEqual(oddCore.setRoleState(S.emptyState(), odd.dataset.columns.at(-2).id, 'confirmed').decisions.roles, {});
  assert.deepEqual(oddCore.setRoleState(S.emptyState(), odd.dataset.columns.at(-1).id, 'rejected').decisions.roles, {});
});

test('dependents: що втратить дані, і чесне останнє речення про файл', () => {
  const { dataset, file, columns } = rosterFolder();
  const core = S.createStateCore(dataset);
  let state = core.place(S.emptyState(), 'kpi-people');
  state = core.place(state, 'records');
  state = core.place(state, 'p-banner');
  state = core.setSettings(state, 'i3', { source: 'kpi-people' });
  state = core.addFilter(state, { role: 'rank', value: 'капітан' });
  const person = core.dependents(state, keyOf(columns, 'person'));
  assert.deepEqual(person.column, {
    id: keyOf(columns, 'person'), label: 'П.І.Б.', table: columns[0].table, tableLabel: 'Д-02 Розрахунок Тестенка', fileName: file.name, added: false,
  });
  assert.deepEqual(person.modules.map(item => item.id),
    ['kpi-people', 'kpi-staffing', 'kpi-medical', 'sections', 'staffing', 'attention', 'records', 'medical-timeline', 'unit-card']);
  assert.ok(person.modules.every(item => item.full && item.effect === 'залишиться без даних'));
  assert.deepEqual(person.modules.filter(item => item.onDashboard).map(item => item.id), ['kpi-people', 'records']);
  assert.deepEqual(person.instances.map(inst => [inst.id, inst.moduleId]), [['i1', 'kpi-people'], ['i2', 'records'], ['i3', 'p-banner']]);
  assert.deepEqual([person.links, person.filters], [[], []]);
  assert.equal(person.text, 'Стовпець «П.І.Б.» у таблиці «Д-02 Розрахунок Тестенка». Без даних залишаться 9 модулів — список нижче. '
    + 'У файлі «Д-02 Розрахунок Тестенка.xlsx» стовпець лишається: EasyWAR ваш файл не змінює.');
  assert.equal(S.fileKeptText(file.name), 'У файлі «Д-02 Розрахунок Тестенка.xlsx» стовпець лишається: EasyWAR ваш файл не змінює.');
  const rank = core.dependents(state, keyOf(columns, 'rank'));
  assert.deepEqual([rank.modules.map(item => item.id), rank.filters], [['ranks'], [{ role: 'rank', label: 'Звання: капітан' }]]);
  assert.match(rank.text, /Без даних залишиться 1 модуль — список нижче\./u);
  // Дві таблиці Д-02: прибрати графу однієї — частину даних втратять.
  const second = tableRow('Д-02 Розрахунок Пробенка.xlsx', 'Аркуш1', 'roster');
  const two = handDataset({ files: [...dataset.files, fileRow(second.fileName)], tables: [...dataset.tables, second],
    columns: [...dataset.columns, colRow(second, 'П.І.Б.', 'person')] });
  const partly = S.createStateCore(two).dependents(S.emptyState(), keyOf(columns, 'person'));
  // Кожна роль модуля ще є в одній із таблиць — модулі лишаються, але з частиною даних; «Зв’язкам»
  // потрібні дві таблиці з «П.І.Б.» — вони без даних.
  assert.deepEqual(partly.modules.filter(item => !item.full).map(item => item.id), person.modules.map(item => item.id));
  assert.deepEqual(partly.modules.filter(item => item.full).map(item => [item.id, item.effect]), [['kpi-links', 'залишиться без даних']]);
  assert.match(partly.text, /^Стовпець «П\.І\.Б\.» у таблиці «Д-02 Розрахунок Тестенка»\. Без даних залишиться 1 модуль, частину даних втратять 9 модулів — список нижче\. У файлі /u);
  // Графа, від якої нічого не залежить; доданий стовпець; невідомий ключ.
  const free = S.createStateCore(rosterFolder({ roles: ['person', 'position', 'serviceYears'] }).dataset);
  const freeColumns = free.dataset.columns;
  assert.equal(free.dependents(S.emptyState(), keyOf(freeColumns, 'position')).text,
    'Стовпець «Посада» у таблиці «Д-02 Розрахунок Тестенка». Без даних залишаться 2 модулі — список нижче. У файлі «Д-02 Розрахунок Тестенка.xlsx» стовпець лишається: EasyWAR ваш файл не змінює.');
  const extra = rosterFolder();
  extra.dataset.columns.push(colRow(extra.table, 'Примітка', null));
  assert.equal(S.createStateCore(extra.dataset).dependents(S.emptyState(), extra.dataset.columns.at(-1).id).text,
    'Стовпець «Примітка» у таблиці «Д-02 Розрахунок Тестенка». Жоден модуль і жоден зв’язок не залежить від цього стовпця. У файлі «Д-02 Розрахунок Тестенка.xlsx» стовпець лишається: EasyWAR ваш файл не змінює.');
  const withAdded = core.place(core.addColumns(S.emptyState(), 'hours-monthly'), 'hours-monthly');
  const addedDeps = core.dependents(withAdded, 'add.hours-monthly.hours');
  assert.equal(addedDeps.text, 'Стовпець «Наліт за політ, год» у таблиці «Журнал польотів». Без даних залишиться 1 модуль — список нижче. '
    + 'Цей стовпець додано в easyBASE: у файлі його немає, тож файл не зміниться.');
  assert.deepEqual([addedDeps.column.added, addedDeps.instances.map(inst => inst.moduleId)], [true, ['hours-monthly']]);
  assert.deepEqual(core.dependents(state, 'немає'), { column: null, modules: [], instances: [], links: [], filters: [], text: 'Такого стовпця в таблицях немає.' });
  // Зв'язок ПММ: прибрати «Військову частину» — перестане діяти зв'язок і фільтр за підрозділом.
  const pmm = tableRow('Додаток ПММ Модельного.xlsx', 'Червень 2026', 'fuel');
  const fuelSet = handDataset({ files: [fileRow(pmm.fileName)], tables: [pmm],
    columns: [colRow(pmm, 'Військова частина', 'unitCode'), colRow(pmm, 'Залишок, т', 'fuelLeft')] });
  const fuel = S.createStateCore(fuelSet);
  let linked = fuel.acceptLink(S.emptyState(), LINK_UNIT);
  linked = fuel.addFilter(linked, { role: 'unit', value: 'Перша ланка Тестенка' });
  const unitCode = fuel.dependents(linked, fuelSet.columns[0].id);
  assert.deepEqual(unitCode.links, [{ id: LINK_UNIT, title: 'Підрозділ ↔ Військова частина', accepted: true }]);
  // Фільтр за підрозділом ця графа не дає: він перестане діяти лише в модулях пального (через зв’язок).
  assert.deepEqual(unitCode.filters, [{ role: 'unit', label: 'Підрозділ: Перша ланка Тестенка', scope: 'fuel' }]);
  assert.deepEqual(unitCode.modules.map(item => item.id), ['fuel-left']);
  assert.match(unitCode.text, /Перестане діяти зв’язок: «Підрозділ ↔ Військова частина»\. У файлі «Додаток ПММ Модельного\.xlsx»/u);
  assert.deepEqual(fuel.dependents(fuel.declineLink(linked, LINK_UNIT), fuelSet.columns[0].id).filters, []);
});

/* ------------------------------------------------------------------ карусель */

test('карусель: слайди з дашборда й каталогу; відмови; прибраний модуль лишає слайд свого модуля', () => {
  const core = S.createStateCore(rosterFolder().dataset);
  const state = S.defaultState(TODAY);
  const id = state.layout.instances.find(inst => inst.moduleId === 'p-carousel').id;
  const slides = next => next.layout.carousel[id].slides;
  assert.deepEqual(core.addSlide(state, id, 'p-carousel').notice, { tone: 'warn', text: REFUSALS.carouselSelf });
  assert.equal(core.addSlide(state, id, id).notice.text, REFUSALS.carouselSelf);
  assert.equal(core.addSlide(state, id, 'age').notice.text, REFUSALS.carouselHas);
  assert.equal(core.addSlide(state, id, 'немає').notice.text, REFUSALS.unknownModule);
  assert.equal(core.addSlide(state, id, 7).notice.text, REFUSALS.unknownModule);
  assert.equal(core.addSlide(state, 'i1', 'age').notice.text, REFUSALS.unknownModule, 'не карусель');
  assert.equal(core.addSlide(state, 'i999', 'age').notice.text, REFUSALS.unknownModule);
  let next = core.addSlide(state, id, 'i1');
  next = core.addSlide(next, id, 'records');
  assert.deepEqual(slides(next), ['age', 'service', 'hours-unit', 'i1', 'records']);
  assert.equal(core.addSlide(next, id, 'i1').notice.text, REFUSALS.carouselHas);
  assert.deepEqual(core.slidesOf(next, id).map(item => [item.ref, item.moduleId, item.title]), [
    ['age', 'age', 'Вік льотного складу'], ['service', 'service', 'Вислуга років'],
    ['hours-unit', 'hours-unit', 'Наліт за підрозділами: 2025 і 2026'], ['i1', 'kpi-people', 'Льотний склад'], ['records', 'records', 'База даних'],
  ]);
  assert.deepEqual(slides(core.remove(next, 'i1')), ['age', 'service', 'hours-unit', 'kpi-people', 'records']);
  assert.deepEqual(slides(core.removeSlide(next, id, 1)), ['age', 'hours-unit', 'i1', 'records']);
  assert.deepEqual(slides(core.removeSlide(next, id, 9)), slides(next));
  assert.deepEqual(slides(core.removeSlide(next, id, '1')), slides(next));
  assert.deepEqual(slides(core.moveSlide(next, id, 4, 0)), ['records', 'age', 'service', 'hours-unit', 'i1']);
  assert.deepEqual(slides(core.moveSlide(next, id, 0, 99)), ['service', 'hours-unit', 'i1', 'records', 'age']);
  assert.deepEqual(slides(core.moveSlide(next, id, -1, 0)), slides(next));
  assert.equal(core.setCarouselAuto(next, id, false).layout.carousel[id].auto, false);
  assert.equal(core.setCarouselAuto(core.setCarouselAuto(next, id, false), id, 1).layout.carousel[id].auto, true);
  assert.deepEqual(core.slidesOf(next, 'i999'), []);
  // Нова карусель — порожня і гортається сама.
  const fresh = core.place(state, 'p-carousel');
  assert.deepEqual(fresh.layout.carousel[fresh.lastId], { slides: [], auto: true });
});

/* ------------------------------------------------------------------ чистота і неповний стан */

test('чистота: вхід не змінюється; неповний стан; «Таблицею»; типовий розклад лишає рішення', () => {
  const { dataset, columns } = rosterFolder();
  const frozenSet = freeze(structuredClone(dataset));
  const core = S.createStateCore(frozenSet);
  let base = core.acceptLink(S.defaultState(TODAY), LINK_UNIT);
  base = core.setRoleState(base, keyOf(columns, 'rank'), 'rejected');
  base = core.addFilter(base, { role: 'rank', value: 'майор' });
  const frozen = freeze(structuredClone(base));
  const snapshot = structuredClone(frozen);
  const carousel = frozen.layout.instances.find(inst => inst.moduleId === 'p-carousel').id;
  const calls = [
    s => core.place(s, 'records'), s => core.copy(s, 'i1'), s => core.remove(s, 'i1'), s => core.move(s, 'i1', 3),
    s => core.nudge(s, 'i2', 1), s => core.resize(s, 'i1', 6), s => core.setStyle(s, 'i1', 'branch'), s => core.setAccent(s, 'i1', 'lime'),
    s => core.setBackground(s, 'i1', 'grid'), s => core.setVariant(s, 'i8', 'bars'), s => core.setOwnPeriod(s, 'i9', null),
    s => core.togglePart(s, 'i2', 'ring'), s => core.setSettings(s, 'i1', { heading: 'х' }), s => core.setTableView(s, 'i1', true),
    s => core.resetLayout(s), s => core.setPeriod(s, { mode: 'week' }), s => core.addFilter(s, { role: 'unit', value: 'х' }),
    s => core.removeFilter(s, 'rank'), s => core.clearFilters(s), s => core.acceptLink(s, LINK_UNIT), s => core.declineLink(s, LINK_UNIT),
    s => core.breakLink(s, LINK_UNIT), s => core.setLinkMap(s, LINK_UNIT, { x: ['А1234'] }), s => core.setRoleState(s, keyOf(columns, 'person'), 'confirmed'),
    s => core.addColumns(s, 'checks'), s => core.hideColumn(s, keyOf(columns, 'person')), s => core.restoreColumn(s, keyOf(columns, 'person')),
    s => core.restoreColumns(s, [keyOf(columns, 'rank')]), s => core.addSlide(s, carousel, 'records'), s => core.removeSlide(s, carousel, 0),
    s => core.moveSlide(s, carousel, 0, 2), s => core.setCarouselAuto(s, carousel, false), s => core.refuse(s, 'х'), s => core.clearNotice(s),
    s => core.dependents(s, keyOf(columns, 'person')), s => core.slidesOf(s, carousel), s => core.linksReport(s), s => core.periodRange(s),
  ];
  for (const call of calls) {
    const result = call(frozen);
    assert.ok(result && typeof result === 'object', call.toString());
    assert.notEqual(result, frozen, call.toString());
  }
  assert.deepEqual(frozen, snapshot, 'вхідний стан не змінено');
  assert.deepEqual(frozenSet, dataset, 'набір даних не змінено');
  assert.deepEqual(core.place(frozen, 'records'), core.place(frozen, 'records'), 'той самий вхід — той самий стан');
  // «Таблицею» і типовий розклад.
  const table = core.setTableView(frozen, 'i3', true);
  assert.deepEqual(table.layout.tables, { i3: true });
  assert.deepEqual(core.setTableView(table, 'i3', false).layout.tables, {});
  assert.deepEqual(core.setTableView(frozen, 'i999', true).layout.tables, {});
  const reset = core.resetLayout(core.remove(frozen, 'i1'));
  assert.deepEqual(reset.layout, S.defaultLayout(TODAY));
  assert.deepEqual(reset.decisions, frozen.decisions);
  // Неповний або чужий стан: переходи достроюють порожні поля.
  const placed = core.place({}, 'kpi-people');
  assert.deepEqual([ids(placed), placed.decisions, placed.layout.period], [['i1'], S.emptyDecisions(), { mode: 'all' }]);
  assert.deepEqual(ids(core.place({ layout: { instances: [{ id: 'i7', moduleId: 'records' }], seq: 2 } }, 'kpi-people')), ['i7', 'i8']);
  assert.deepEqual(core.place(null, 'немає').notice.text, REFUSALS.unknownModule);
  assert.equal(core.acceptLink({ decisions: { links: 'зламано' } }, LINK_UNIT).decisions.links.accepted[0], LINK_UNIT);
  // Ключі, успадковані від Object, — не стовпці каталогу (каталог їх не бере, переходи не падають).
  const forged = { decisions: { addedColumns: [{ id: 'constructor', place: 'own' }, { id: 'toString', place: 'main', tableKey: 'x' }] } };
  assert.doesNotThrow(() => C.contextOf(frozenSet, forged));
  assert.deepEqual(core.hideColumn(forged, 'constructor').decisions.hiddenColumns, []);
  assert.deepEqual(core.addColumns(forged, 'checks').notice, null);
  // Номери екземплярів не виходять за «i999999»: далі беруться ті, що звільнилися.
  const full = core.place({ layout: { instances: [{ id: 'i1', moduleId: 'records' }, { id: 'i999999', moduleId: 'records' }], seq: 999999 } }, 'kpi-people');
  assert.deepEqual(ids(full), ['i1', 'i999999', 'i2']);
  assert.ok(ids(full).every(id => S.INSTANCE_ID.test(id)));
});

test('тексти відмов і межі; у коді ядра немає «зараз», мережі, DOM і текстів лише для прототипу', () => {
  for (const [key, text] of Object.entries(REFUSALS)) assert.equal(C.MSG[key], text, key);
  assert.deepEqual(S.STATE_MSG, {
    columnsInFile: 'У таблицях теки вже є стовпці для цього модуля.',
    noColumn: 'Такого стовпця в таблицях немає.',
    noDependents: 'Жоден модуль і жоден зв’язок не залежить від цього стовпця.',
    addedColumn: 'Цей стовпець додано в easyBASE: у файлі його немає, тож файл не зміниться.',
  });
  assert.deepEqual([S.INSTANCE_LIMIT, S.SEQ_LIMIT, S.HIDDEN_LIMIT, S.COLUMN_KEY_LIMIT], [180, 999999, 2000, 400]);
  assert.deepEqual(S.TEXT_LIMITS, { heading: 80, text: 280, caption: 80, filterLabel: 80, unit: 200 });
  assert.ok(Object.isFrozen(S.STATE_MSG) && Object.isFrozen(S.TEXT_LIMITS) && Object.isFrozen(S.MAP_LIMITS));
  assert.equal(S.INSTANCE_LIMIT, C.MODULE_IDS.length * C.COPY_LIMIT);
  assert.deepEqual(['i1', 'i999999', 'i0', 'i01', 'i1000000', 'x1', ''].map(id => S.INSTANCE_ID.test(id)), [true, true, false, false, false, false, false]);
  for (const name of ['easybase-state-core.js', 'easybase-doc-core.js']) {
    const source = readFileSync(new URL(`../src/workspace/easybase/${name}`, import.meta.url), 'utf8');
    for (const banned of ['ПРОТОТИП', 'Про прототип', 'Скинути прототип', 'Заповнити прикладом', 'Показати, як буде', 'є сьогодні', 'пропозиція:', 'stroke-dasharray']) {
      assert.equal(source.includes(banned), false, `${name}: «${banned}»`);
    }
    assert.doesNotMatch(source, /Date\.now\s*\(|new Date\(\s*\)|Math\.random/, name);
    assert.doesNotMatch(source, /\b(?:document|window|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|WebSocket)\b/, name);
    assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML|https?:\/\//, name);
    for (const surname of SYNTHETIC_SURNAMES) assert.equal(source.includes(surname), false, `${name}: ${surname}`);
  }
});

/* ------------------------------------------------------------------ синтетична тека через читач */

const runs = new Map();
async function readFolder(t, options = {}) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  const key = JSON.stringify(options);
  if (!runs.has(key)) runs.set(key, syntheticWorkbooks(options).then(readBooks));
  return runs.get(key);
}

test('синтетична тека: кожен доступний модуль стає на дашборд, недоступні — з причиною каталогу', async t => {
  const output = await readFolder(t);
  if (!output) return;
  const dataset = buildDataset({ ...output, journal: syntheticJournal() }, { today: TODAY });
  const core = S.createStateCore(dataset);
  const entries = C.catalogFor(dataset, {});
  let state = S.emptyState();
  for (const entry of entries) {
    const next = core.place(state, entry.id);
    if (entry.available) {
      assert.equal(next.notice, null, entry.id);
      state = next;
    } else {
      assert.equal(next.notice.text, entry.reasonKind === 'file' ? entry.reason : REFUSALS.notAvailable, entry.id);
    }
  }
  assert.equal(state.layout.instances.length, entries.filter(entry => entry.available).length);
  assert.deepEqual(state.layout.instances.find(inst => inst.moduleId === 'unit-card').settings, { unit: SYNTHETIC_SUBUNITS[0] });
  // Стовпці «Перевірок» — до першої книги Д-02, у яку можна вносити дані; «Техніка» — окрема таблиця.
  const withChecks = core.addColumns(state, 'checks');
  const main = C.mainTableOf(dataset, C.moduleOf(dataset, 'checks'));
  assert.equal(main.kind, 'roster');
  assert.deepEqual(withChecks.decisions.addedColumns.map(column => column.tableKey), [main.id, main.id]);
  assert.equal(core.place(withChecks, 'checks').notice, null);
  assert.equal(core.addColumns(state, 'fleet', 'main').notice.text,
    `Книга «${dataset.files.find(file => file.id === C.mainTableOf(dataset, C.moduleOf(dataset, 'fleet')).fileId).name}» — про пальне: стовпці техніки до неї не дописуємо. Створіть окрему таблицю.`);
  assert.deepEqual(core.addColumns(state, 'fleet').decisions.addedColumns.map(column => column.tableKey), Array(4).fill('own.fleet'));
  // Фільтр за підрозділом теки і сховане «П.І.Б.» першої Д-02.
  const filtered = core.addFilter(state, { role: 'unit', value: SYNTHETIC_SUBUNITS[1] });
  assert.deepEqual(filtered.layout.filters.map(S.chipText), [`Підрозділ: ${SYNTHETIC_SUBUNITS[1]}`]);
  const personKey = dataset.columns.find(column => column.table === main.id && column.role === 'person').id;
  const deps = core.dependents(filtered, personKey);
  assert.ok(deps.modules.length > 0 && deps.modules.some(item => !item.full), 'інша таблиця лишає частину даних');
  assert.match(deps.text, new RegExp(`У файлі «${main.fileName.replace(/[.()]/gu, '\\$&')}» стовпець лишається: EasyWAR ваш файл не змінює\\.$`, 'u'));
});
