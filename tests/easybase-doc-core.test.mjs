// easyBASE: документ теки в даних профілю (src/workspace/easybase/easybase-doc-core.js): ключ запису,
// ключі граф із номером повтореного підпису, запис і терпиме читання (зіпсований запис, невідомі поля,
// межі), рішення для таблиць, яких немає в теці («Забути»), перейменування файла. Лише вигадані назви.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SYNTHETIC_TODAY } from './fixtures/easybase-synthetic.mjs';
import { LINK_UNIT } from '../src/workspace/easybase/easybase-data-core.js';
import { ROLE_BY_ID } from '../src/workspace/easybase/easybase-roles-core.js';
import * as C from '../src/workspace/easybase/easybase-catalog-core.js';
import * as S from '../src/workspace/easybase/easybase-state-core.js';
import * as D from '../src/workspace/easybase/easybase-doc-core.js';

const TODAY = SYNTHETIC_TODAY;
const PROFILE_KEY = /^[a-z0-9][a-z0-9._-]{0,79}$/u;
const FOLDER = 'folder-0123456789abcdef01234567';
const CORRUPTED = 'Збережений розклад дашборда цієї теки не прочитався: показано типовий розклад. Таблиці й файли не змінено.';

/* ------------------------------------------------------------------ малі набори даних (ключі — справжні) */

const fileRow = (name, extra = {}) => ({ id: name.toLocaleLowerCase('uk'), name, kind: 'xlsx', writable: true, error: null, ...extra });
const tableRow = (fileName, sheet, kind = 'roster') => ({
  id: D.tableKey(fileName, sheet), fileId: fileName.toLocaleLowerCase('uk'), fileName, sheet, label: fileName.replace(/\.[a-z]+$/iu, ''),
  short: sheet, kind, form: null, title: null, structure: [], roles: [], columns: [], records: 3, vacant: 0, writable: true, readOnlyReason: null,
});
const colRow = (table, label, role, ordinal = 1) => ({
  id: D.columnKey(table.fileName, table.sheet, label, ordinal), table: table.id, fileName: table.fileName, sheet: table.sheet, fieldId: label,
  label, role, type: ROLE_BY_ID[role]?.type ?? 'text', roleState: 'confirmed', candidates: [role], secondRow: false,
  provides: [...(ROLE_BY_ID[role]?.provides ?? [])], decided: null,
});
function folder(name = 'Д-02 Розрахунок Тестенка.xlsx', sheet = 'Аркуш1', extraFiles = []) {
  const file = fileRow(name);
  const table = tableRow(name, sheet);
  const columns = [colRow(table, 'П.І.Б.', 'person'), colRow(table, 'Посада', 'position'), colRow(table, 'Військове звання', 'rank')];
  const dataset = {
    today: TODAY, folder: 'Навчальна тека', years: { hoursYear: 2026, hoursYearPrev: 2025, current: 2026 }, files: [file, ...extraFiles],
    tables: [table], columns, gaps: [], subunits: [{ id: 'перша ланка тестенка', name: 'Перша ланка Тестенка' }], fuelMode: 'none',
    range: { from: '2026-01-10', to: '2026-12-01', outside: 0, outliers: [] },
  };
  return { file, table, columns, dataset };
}
const docOf = (layout, decisions = {}, extra = {}) => ({ format: D.FORMAT, version: 1, folderId: FOLDER, revision: 1, layout, decisions, ...extra });
const read = saved => D.deserialize(saved, { today: TODAY });
const inst = (id, moduleId, extra = {}) => ({ id, moduleId, ...extra });

/* ------------------------------------------------------------------ ключі */

test('ключ документа: tables.easybase.<id теки> у нижньому регістрі, не довший за 80 символів', () => {
  assert.equal(D.KEY_PREFIX, 'tables.easybase.');
  assert.equal(D.docKey(FOLDER), `tables.easybase.${FOLDER}`);
  assert.equal(D.docKey(FOLDER).length, 47);
  assert.equal(D.docKey(' FOLDER-0123456789ABCDEF01234567 '), `tables.easybase.${FOLDER}`);
  assert.ok(PROFILE_KEY.test(D.docKey(FOLDER)), 'ключ підходить сховищу даних профілю');
  assert.ok(PROFILE_KEY.test(D.UI_KEY));
  assert.equal(D.UI_KEY, 'tables.easybase-ui');
  assert.equal(D.docKey('a'.repeat(64)).length, 80);
  for (const bad of ['a'.repeat(65), '', '   ', 'тека', '../x', 'a/b', 'a.b', '-folder', 'folder 1', null, 42, undefined]) {
    assert.equal(D.docKey(bad), null, JSON.stringify(bad));
  }
});

test('ключі граф: файл + аркуш + підпис без грифа; повторений підпис — з номером «#2»', () => {
  const file = 'Д-02 Розрахунок Тестенка.xlsx';
  const keys = D.columnKeys(file, 'Аркуш1 / ДСК', ['Наліт', 'Звання', 'Наліт', 'НАЛІТ / Для службового користування /', 'Звання']);
  assert.deepEqual(keys, [
    'д-02 розрахунок тестенка.xlsx|аркуш1|наліт', 'д-02 розрахунок тестенка.xlsx|аркуш1|звання',
    'д-02 розрахунок тестенка.xlsx|аркуш1|наліт#2', 'д-02 розрахунок тестенка.xlsx|аркуш1|наліт#3',
    'д-02 розрахунок тестенка.xlsx|аркуш1|звання#2',
  ]);
  assert.equal(D.columnKey(file, 'Аркуш1', 'Наліт'), keys[0]);
  assert.equal(D.columnKey(file, 'Аркуш1', 'Наліт', 2), keys[2]);
  assert.equal(D.tableKey(file, 'Аркуш1'), 'д-02 розрахунок тестенка.xlsx|аркуш1');
  assert.ok(keys.every(key => key.startsWith(`${D.tableKey(file, 'Аркуш1')}|`)));
  // Рішення про повторену графу стосується саме її: друга «Наліт» — свій ключ.
  const { dataset, table } = folder();
  dataset.columns.push(colRow(table, 'Загальний наліт', 'hoursTotal'), colRow(table, 'Загальний наліт', 'hoursTotal', 2));
  const [first, second] = dataset.columns.slice(-2);
  assert.notEqual(first.id, second.id);
  assert.ok(second.id.endsWith('|загальний наліт#2'));
  const state = S.createStateCore(dataset).setRoleState(S.emptyState(), first.id, 'rejected');
  assert.equal(C.contextOf(dataset, state).has(table.id, 'hoursTotal'), true, 'друга графа ще дає роль');
  const both = S.createStateCore(dataset).setRoleState(state, second.id, 'rejected');
  assert.equal(C.contextOf(dataset, both).has(table.id, 'hoursTotal'), false);
  assert.deepEqual(read(JSON.stringify(D.serialize(both))).state.decisions.roles, { [first.id]: 'rejected', [second.id]: 'rejected' });
});

/* ------------------------------------------------------------------ запис і читання */

test('запис і читання: стан після serialize → JSON → deserialize той самий', () => {
  const { dataset, columns } = folder();
  const core = S.createStateCore(dataset);
  let state = S.defaultState(TODAY);
  state = core.place(state, 'p-banner', 0);
  state = core.setSettings(state, state.lastId, { source: 'kpi-people', text: 'Склад частини' });
  state = core.place(state, 'unit-card');
  state = core.resize(state, 'i1', 4);
  state = core.setStyle(core.setAccent(core.setBackground(state, 'i1', 'glow'), 'i1', 'violet'), 'i1', 'command');
  state = core.togglePart(state, 'i2', 'ring');
  state = core.setVariant(state, 'i8', 'bars');
  state = core.setOwnPeriod(state, 'i3', { mode: 'range', from: '2026-10-01', to: '2026-10-31' });
  state = core.setPeriod(state, { mode: 'month' });
  state = core.addFilter(core.addFilter(state, { role: 'rank', value: 'майор' }), { role: 'vacant', value: 'occupied' });
  state = core.setTableView(state, 'i20', true);
  state = core.addSlide(state, 'i18', 'i1');
  state = core.setCarouselAuto(state, 'i18', false);
  state = core.acceptLink(state, LINK_UNIT);
  state = core.setLinkMap(state, LINK_UNIT, { 'перша ланка тестенка': ['А1234'] });
  state = core.setRoleState(state, columns[2].id, 'rejected');
  state = core.addColumns(state, 'checks');
  state = core.addColumns(state, 'hours-monthly');
  state = core.hideColumn(state, columns[1].id);
  const doc = D.serialize(state, { folderId: FOLDER, revision: 7 });
  assert.deepEqual(Object.keys(doc), ['format', 'version', 'folderId', 'revision', 'layout', 'decisions']);
  assert.deepEqual([doc.format, doc.version, doc.folderId, doc.revision], ['easywar.easybase-folder', 1, FOLDER, 7]);
  assert.deepEqual(Object.keys(doc.layout), ['period', 'instances', 'seq', 'carousel', 'filters', 'tables']);
  assert.deepEqual(Object.keys(doc.decisions), ['links', 'roles', 'addedColumns', 'hiddenColumns']);
  assert.equal(JSON.stringify(doc).includes('notice'), false);
  const back = read(JSON.stringify(doc));
  assert.deepEqual([back.status, back.note, back.revision], ['ok', null, 7]);
  assert.deepEqual(back.state, { layout: state.layout, decisions: state.decisions, notice: null, lastId: null });
  assert.deepEqual(read(doc).state, back.state, 'читається й уже розібраний об’єкт');
  assert.deepEqual(D.serialize(back.state, { folderId: FOLDER, revision: 7 }), doc, 'запис стійкий');
  // Нове місце після читання не повторює старий номер.
  assert.equal(core.place(back.state, 'p-text').lastId, `i${state.layout.seq + 1}`);
  // Службові поля: без теки й з поганою ревізією.
  assert.deepEqual([D.serialize(state).folderId, D.serialize(state).revision], [null, 0]);
  assert.equal(D.serialize(state, { revision: -1 }).revision, 0);
  assert.equal(D.serialize(state, { revision: 1.5 }).revision, 0);
  assert.deepEqual(D.serialize({}).layout, S.emptyLayout());
  assert.deepEqual(D.serialize({}).decisions, S.emptyDecisions());
});

test('зіпсований запис: типовий розклад і одна примітка; запису немає — типовий без примітки', () => {
  assert.equal(D.DOC_MSG.corrupted, CORRUPTED);
  const fresh = S.defaultState(TODAY);
  for (const empty of [null, undefined, '']) {
    assert.deepEqual(read(empty), { state: fresh, revision: 0, status: 'empty', note: null });
  }
  const broken = ['{не json', '[]', '"рядок"', '42', 'null', JSON.stringify({ format: 'інший', layout: { instances: [] } }),
    JSON.stringify({ layout: { instances: [] } }), [], 42, true, { format: D.FORMAT.toUpperCase() }];
  for (const saved of broken) {
    assert.deepEqual(read(saved), { state: fresh, revision: 0, status: 'corrupted', note: CORRUPTED }, String(saved));
  }
  // Задовгий текст не розбирається взагалі.
  const huge = JSON.stringify(docOf({ instances: [] }, {}, { padding: 'x'.repeat(D.TEXT_LIMIT) }));
  assert.equal(read(huge).status, 'corrupted');
  // Той самий формат, але розклад без масиву модулів: типовий розклад, рішення лишаються.
  const { columns } = folder();
  const partial = read(docOf('зламано', { roles: { [columns[0].id]: 'rejected' }, links: { accepted: [LINK_UNIT] } }, { revision: 4 }));
  assert.deepEqual([partial.status, partial.note, partial.revision], ['corrupted', CORRUPTED, 4]);
  assert.deepEqual(partial.state.layout, S.defaultLayout(TODAY));
  assert.deepEqual([partial.state.decisions.roles, partial.state.decisions.links.accepted], [{ [columns[0].id]: 'rejected' }, [LINK_UNIT]]);
  // Інша версія і чужий folderId читаються так само терпимо: теку визначає ключ запису.
  const other = read(docOf({ instances: [inst('i3', 'records')] }, {}, { version: 2, folderId: 'folder-ffffffffffffffffffffffff' }));
  assert.deepEqual([other.status, other.state.layout.instances.map(item => item.id)], ['ok', ['i3']]);
  assert.throws(() => D.deserialize(null), TypeError);
  assert.throws(() => D.deserialize(null, { today: '2026-13-01' }), TypeError);
});

test('невідомі поля відкидаються; зламані модулі, слайди, фільтри й рішення — пропускаються', () => {
  const saved = docOf({
    period: { mode: 'range', from: '2026-03-31', to: '2026-03-01', extra: 1 },
    instances: [
      inst('i1', 'kpi-people', { w: 3, style: 'neon', accent: 'pink', background: 'stars', variant: 'line', html: '<b>x</b>', demoStatus: 'error',
        ownPeriod: { mode: 'year' }, hiddenParts: ['number', 'bars'], settings: { heading: 'х', demoStatus: 'error' } }),
      inst('i2', 'p-banner', { settings: { heading: 'Свій заголовок', text: 'Текст', source: 'records', colour: 'red' } }),
      inst('i3', 'p-carousel'),
      inst('i4', 'staffing', { w: 2, variant: 'bars', ownPeriod: { mode: 'week' }, hiddenParts: 'ring' }),
      inst('i5', 'p-image', { settings: { art: 'photo', caption: 7 } }),
      inst('i2', 'records'), inst('x9', 'records'), inst('i0', 'records'), inst('i1234567', 'records'), inst(5, 'records'),
      inst('i6', 'немає'), inst('i7', 'constructor'), null, 'i8', [],
      inst('i9', 'unit-card', { settings: { unit: 'Будь-яка ланка' } }),
    ],
    seq: 'багато',
    carousel: {
      i3: { slides: ['age', 'i4', 'i4', 'p-carousel', 'i3', 'немає', 'i99', 7, 'i1'], auto: 'так', extra: true },
      i4: { slides: ['age'] }, i99: { slides: ['age'] },
    },
    filters: [{ role: 'rank', value: 'майор', label: 'Майор', extra: 1 }, { role: 'rank', value: 'капітан' }, { role: 'person', value: 'х' },
      { role: 'vacant', value: 'vacant', label: 'вигадка' }, 'unit', null],
    tables: { i4: true, i1: 'так', i99: true, constructor: true },
    theme: 'темна',
  }, {
    links: { accepted: [LINK_UNIT, 'невідомий', LINK_UNIT], declined: [LINK_UNIT, 'інший'], maps: { [LINK_UNIT]: { 'ланка': 'А1234' }, 'невідомий': { x: ['Б'] } }, extra: 1 },
    roles: { 'a|b|c': 'confirmed', 'a|b|d': 'proposed', 'a|b|e': 'rejected', 'add.checks.date': 'confirmed', ['к'.repeat(401)]: 'rejected' },
    addedColumns: [{ id: 'add.невідомо.x', place: 'main', tableKey: 'a|b' }, 'add.checks.date'],
    hiddenColumns: ['a|b|f', 'a|b|f', 7, '', 'add.checks.term', 'к'.repeat(401)],
    filledExamples: ['checks'], convertedFiles: ['x.doc'], roleStates: { 'a|b|c': 'unknown' },
  }, { extra: 'поле', notice: { tone: 'warn', text: 'старе' }, lastId: 'i1' });
  const { state, status } = read(JSON.stringify(saved));
  assert.equal(status, 'ok');
  assert.deepEqual(state.layout.period, { mode: 'range', from: '2026-03-01', to: '2026-03-31' });
  assert.deepEqual(state.layout.instances, [
    { id: 'i1', moduleId: 'kpi-people', w: 2, style: 'standard', accent: 'auto', background: 'none', variant: 'kpi', ownPeriod: null, hiddenParts: [], settings: {} },
    { id: 'i2', moduleId: 'p-banner', w: 8, style: 'standard', accent: 'auto', background: 'none', variant: 'banner', ownPeriod: null, hiddenParts: [],
      settings: { heading: 'Свій заголовок', headingAuto: false, text: 'Текст', source: 'kpi-hours' } },
    { id: 'i3', moduleId: 'p-carousel', w: 6, style: 'standard', accent: 'auto', background: 'none', variant: 'carousel', ownPeriod: null, hiddenParts: [], settings: {} },
    { id: 'i4', moduleId: 'staffing', w: 4, style: 'standard', accent: 'auto', background: 'none', variant: 'bars', ownPeriod: { mode: 'week' }, hiddenParts: [], settings: {} },
    { id: 'i5', moduleId: 'p-image', w: 2, style: 'standard', accent: 'auto', background: 'none', variant: 'image', ownPeriod: null, hiddenParts: [], settings: { art: 'contour', caption: '' } },
    { id: 'i9', moduleId: 'unit-card', w: 4, style: 'standard', accent: 'auto', background: 'none', variant: 'stats', ownPeriod: null, hiddenParts: [], settings: { unit: 'Будь-яка ланка' } },
  ]);
  assert.equal(state.layout.seq, 9);
  assert.deepEqual(state.layout.carousel, { i3: { slides: ['age', 'i4', 'i1'], auto: true } });
  assert.deepEqual(state.layout.filters, [{ role: 'rank', value: 'майор', label: 'Майор' }, { role: 'vacant', value: 'vacant', label: 'вакантні' }]);
  assert.deepEqual(state.layout.tables, { i4: true });
  assert.deepEqual(Object.keys(state), ['layout', 'decisions', 'notice', 'lastId']);
  assert.deepEqual([state.notice, state.lastId], [null, null]);
  assert.deepEqual(state.decisions, {
    links: { accepted: [LINK_UNIT], declined: [], maps: { [LINK_UNIT]: { 'ланка': ['А1234'] } } },
    roles: { 'a|b|c': 'confirmed', 'a|b|e': 'rejected' },
    addedColumns: [],
    hiddenColumns: ['a|b|f'],
  });
  // Карусель без запису в документі — порожня й гортається сама.
  assert.deepEqual(read(docOf({ instances: [inst('i1', 'p-carousel')] })).state.layout.carousel, { i1: { slides: [], auto: true } });
  assert.equal(read(docOf({ instances: [inst('i1', 'p-carousel')], carousel: { i1: { slides: [], auto: false } } })).state.layout.carousel.i1.auto, false);
});

test('межі: 4 копії модуля, 180 модулів, тексти 80 і 280, номер екземпляра, кількість рішень', () => {
  assert.deepEqual([D.CAPS.instances, D.CAPS.copies, D.CAPS.heading, D.CAPS.text, D.CAPS.caption, D.CAPS.roles, D.CAPS.hiddenColumns],
    [180, 4, 80, 280, 80, 2000, 2000]);
  const six = read(docOf({ instances: Array.from({ length: 6 }, (_, i) => inst(`i${i + 1}`, 'kpi-people')) })).state;
  assert.deepEqual(six.layout.instances.map(item => item.id), ['i1', 'i2', 'i3', 'i4']);
  let n = 0;
  const many = C.MODULE_IDS.flatMap(moduleId => Array.from({ length: 5 }, () => inst(`i${(n += 1)}`, moduleId)));
  assert.equal(many.length, 225);
  const capped = read(docOf({ instances: many, seq: 5 })).state.layout;
  assert.equal(capped.instances.length, 180);
  assert.ok(C.MODULE_IDS.every(moduleId => C.copiesOf({ layout: capped }, moduleId) === 4));
  assert.equal(capped.seq, 224, 'номер — найбільший із прочитаних');
  assert.equal(read(docOf({ instances: [inst('i3', 'records')], seq: 40.7 })).state.layout.seq, 40);
  assert.equal(read(docOf({ instances: [], seq: 5e9 })).state.layout.seq, S.SEQ_LIMIT);
  assert.equal(read(docOf({ instances: [inst('i999999', 'records')], seq: -3 })).state.layout.seq, 999999);
  // Тексти банера, напису, зображення, фільтра.
  const texts = read(docOf({
    instances: [
      inst('i1', 'p-banner', { settings: { heading: 'Н'.repeat(81), text: 'т'.repeat(281), headingAuto: false } }),
      inst('i2', 'p-text', { settings: { heading: 'Н'.repeat(500), text: 'т'.repeat(5000) } }),
      inst('i3', 'p-image', { settings: { art: 'grid', caption: 'п'.repeat(81) } }),
      inst('i4', 'unit-card', { settings: { unit: 'л'.repeat(201) } }),
    ],
    filters: [{ role: 'unit', value: 'Перша ланка Тестенка', label: 'п'.repeat(81) }],
  })).state.layout;
  assert.deepEqual(texts.instances.map(item => [item.settings.heading?.length, item.settings.text?.length]),
    [[80, 280], [80, 280], [undefined, undefined], [undefined, undefined]]);
  assert.deepEqual(texts.instances[2].settings, { art: 'grid', caption: 'п'.repeat(80) });
  assert.deepEqual(texts.instances[3].settings, { unit: '' });
  assert.equal(texts.filters[0].label.length, 80);
  // Частини: сховані всі — показуються всі.
  const parts = read(docOf({ instances: [inst('i1', 'kpi-staffing', { hiddenParts: ['number', 'ring', 'number'] }), inst('i2', 'kpi-fuel', { hiddenParts: ['bars', 'bars'] })] }));
  assert.deepEqual(parts.state.layout.instances.map(item => item.hiddenParts), [[], ['bars']]);
  // Рішення: до 2000 ролей і прихованих граф, ключ до 400 символів; карти — у своїх межах.
  const roles = Object.fromEntries(Array.from({ length: 2500 }, (_, i) => [`ф.xlsx|а|графа ${i}`, i % 2 ? 'confirmed' : 'rejected']));
  const hiddenColumns = Array.from({ length: 2500 }, (_, i) => `ф.xlsx|а|графа ${i}`);
  const map = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`ланка ${i}`, Array.from({ length: 30 }, (__, j) => `А${j}`)]));
  const decisions = read(docOf({ instances: [] }, { roles, hiddenColumns, links: { maps: { [LINK_UNIT]: map } } })).state.decisions;
  assert.deepEqual([Object.keys(decisions.roles).length, decisions.hiddenColumns.length], [2000, 2000]);
  assert.equal(Object.keys(decisions.roles)[0], 'ф.xlsx|а|графа 0');
  assert.deepEqual([Object.keys(decisions.links.maps[LINK_UNIT]).length, decisions.links.maps[LINK_UNIT]['ланка 0'].length], [200, 20]);
  const proto = read(`{"format":"${D.FORMAT}","layout":{"instances":[]},"decisions":{"links":{"maps":{"${LINK_UNIT}":{"__proto__":["А1"]}}},"roles":{"__proto__":"rejected"}}}`);
  assert.deepEqual([proto.state.decisions.links.maps, Object.getPrototypeOf(proto.state.decisions.roles)], [{}, Object.prototype]);
});

test('додані стовпці: назва, роль і модуль — з каталогу; місце й таблиця — з першого запису модуля', () => {
  const { table } = folder();
  const added = read(docOf({ instances: [] }, {
    addedColumns: [
      { id: 'add.checks.term', tableKey: table.id, label: 'Підробка', role: 'person', addedBy: 'records', place: 'main' },
      { id: 'add.checks.date', tableKey: 'інша|таблиця', place: 'own' },
      { id: 'add.hours-monthly.date', place: 'own', tableKey: 'будь-що' },
      { id: 'add.fleet.board', place: 'main' },
      { id: 'add.fleet.type', place: 'десь' },
      { id: 'add.fuel-norm.norm', place: 'main', tableKey: 'к'.repeat(401) },
      { id: 'add.checks.term', tableKey: 'повтор', place: 'own' },
      { id: 'constructor', place: 'own' }, { id: 'toString', place: 'main', tableKey: table.id },
    ],
  })).state.decisions.addedColumns;
  assert.deepEqual(added, [
    { id: 'add.checks.date', tableKey: table.id, label: 'Дата перевірки', role: 'checkDate', addedBy: 'checks', place: 'main' },
    { id: 'add.checks.term', tableKey: table.id, label: 'Строк дії, міс.', role: 'checkTerm', addedBy: 'checks', place: 'main' },
    { id: 'add.hours-monthly.date', tableKey: 'own.hours-monthly', label: 'Дата польоту', role: 'flightDate', addedBy: 'hours-monthly', place: 'own' },
  ]);
});

/* ------------------------------------------------------------------ рішення для таблиць, яких немає в теці */

test('рішення для таблиць, яких немає в теці: лишаються, не діють; «Забути» прибирає лише їх', () => {
  const away = tableRow('Д-02 Розрахунок Пробенка.xlsx', 'Аркуш1');
  const awaySecond = tableRow('Д-02 Розрахунок Пробенка.xlsx', 'Аркуш2');
  const awayPerson = colRow(away, 'П.І.Б.', 'person');
  const busy = fileRow('Додаток ПММ Модельного.xlsx', { error: 'Файл відкрито в іншій програмі' });
  const busyKey = D.columnKey(busy.name, 'Червень 2026', 'Залишок, т');
  const { dataset, table, columns } = folder('Д-02 Розрахунок Тестенка.xlsx', 'Аркуш1', [busy]);
  const decisions = {
    roles: { [columns[2].id]: 'rejected', [awayPerson.id]: 'rejected', [busyKey]: 'confirmed' },
    hiddenColumns: [columns[1].id, D.columnKey(awaySecond.fileName, awaySecond.sheet, 'Посада')],
    addedColumns: [
      { id: 'add.checks.date', tableKey: away.id, place: 'main' }, { id: 'add.checks.term', tableKey: away.id, place: 'main' },
      { id: 'add.hours-monthly.date', place: 'own' }, { id: 'add.hours-monthly.hours', place: 'own' },
    ],
    links: { accepted: [LINK_UNIT] },
  };
  const saved = JSON.stringify(docOf({ instances: [inst('i1', 'checks'), inst('i2', 'records')] }, decisions));
  const { state } = read(saved);
  // Читач рішень не губить: ні для відсутніх таблиць, ні для файла, що не прочитався.
  assert.deepEqual(Object.keys(state.decisions.roles), [columns[2].id, awayPerson.id, busyKey]);
  assert.equal(state.decisions.hiddenColumns.length, 2);
  assert.equal(state.decisions.addedColumns.length, 4);
  // Але й не застосовує: стовпці «Перевірок» до відсутньої таблиці модуля не вмикають.
  const entries = Object.fromEntries(C.catalogFor(dataset, state).map(entry => [entry.id, entry]));
  assert.deepEqual([entries.checks.available, entries['hours-monthly'].available], [false, true]);
  const orphans = D.orphansOf(state, dataset);
  assert.deepEqual(orphans, {
    count: 2, tableKeys: [away.id, awaySecond.id].sort((a, b) => a.localeCompare(b, 'uk')),
    roles: [awayPerson.id], hiddenColumns: [D.columnKey(awaySecond.fileName, awaySecond.sheet, 'Посада')],
    addedColumns: ['add.checks.date', 'add.checks.term'], text: 'Рішення для 2 таблиць, яких немає в теці',
  });
  assert.equal(D.DOC_MSG.forget, 'Забути');
  assert.deepEqual([1, 2, 5, 11, 21, 22, 25].map(D.orphansText), [
    'Рішення для 1 таблиці, якої немає в теці', 'Рішення для 2 таблиць, яких немає в теці', 'Рішення для 5 таблиць, яких немає в теці',
    'Рішення для 11 таблиць, яких немає в теці', 'Рішення для 21 таблиці, якої немає в теці', 'Рішення для 22 таблиць, яких немає в теці',
    'Рішення для 25 таблиць, яких немає в теці',
  ]);
  // «Забути»: зникають лише рішення відсутніх таблиць; розклад, свої рішення й зайнятий файл лишаються.
  const forgotten = D.forgetOrphans(state, dataset);
  assert.deepEqual(forgotten.decisions.roles, { [columns[2].id]: 'rejected', [busyKey]: 'confirmed' });
  assert.deepEqual(forgotten.decisions.hiddenColumns, [columns[1].id]);
  assert.deepEqual(forgotten.decisions.addedColumns.map(column => column.id), ['add.hours-monthly.date', 'add.hours-monthly.hours']);
  assert.deepEqual([forgotten.layout, forgotten.decisions.links, forgotten.notice], [state.layout, state.decisions.links, null]);
  assert.deepEqual(D.orphansOf(forgotten, dataset), { count: 0, tableKeys: [], roles: [], hiddenColumns: [], addedColumns: [], text: null });
  assert.deepEqual(D.forgetOrphans(forgotten, dataset), { ...forgotten, notice: null, lastId: null });
  // Файл повернувся в теку — рішення знову діють; зайнятий файл прочитався — його рішення теж на місці.
  const back = { ...dataset, files: [...dataset.files, fileRow(away.fileName)], tables: [table, away, awaySecond], columns: [...columns, awayPerson] };
  assert.equal(D.orphansOf(state, back).count, 0);
  assert.equal(Object.fromEntries(C.catalogFor(back, state).map(entry => [entry.id, entry])).checks.available, true);
  assert.equal(C.contextOf(back, state).has(away.id, 'person'), false, 'відхилене «П.І.Б.» знову діє');
  assert.equal(D.orphansOf({}, dataset).count, 0);
  assert.equal(D.orphansOf(state, {}).count, 4, 'тека без таблиць і файлів: усі чотири таблиці — відсутні');
});

test('перейменований файл чи аркуш: нові ключі, старі рішення перестають діяти й стають «Забути»', () => {
  const before = folder('Д-02 Розрахунок Тестенка.xlsx', 'Аркуш1');
  const person = before.columns[0];
  let state = S.createStateCore(before.dataset).setRoleState(S.emptyState(), person.id, 'rejected');
  state = S.createStateCore(before.dataset).hideColumn(state, before.columns[2].id);
  const saved = JSON.stringify(D.serialize(state, { folderId: FOLDER }));
  assert.equal(C.contextOf(before.dataset, read(saved).state).has(before.table.id, 'person'), false);
  for (const renamed of [folder('Д-02 Розрахунок Тестенка (нова).xlsx', 'Аркуш1'), folder('Д-02 Розрахунок Тестенка.xlsx', 'Бойовий розрахунок')]) {
    const loaded = read(saved).state;
    assert.notEqual(renamed.columns[0].id, person.id);
    assert.equal(C.contextOf(renamed.dataset, loaded).has(renamed.table.id, 'person'), true, 'рішення старого ключа не діє');
    assert.equal(C.contextOf(renamed.dataset, loaded).has(renamed.table.id, 'rank'), true, 'приховування старого ключа не діє');
    assert.deepEqual(D.orphansOf(loaded, renamed.dataset), {
      count: 1, tableKeys: [before.table.id], roles: [person.id], hiddenColumns: [before.columns[2].id], addedColumns: [],
      text: 'Рішення для 1 таблиці, якої немає в теці',
    });
    assert.deepEqual(D.forgetOrphans(loaded, renamed.dataset).decisions, S.emptyDecisions());
  }
});

/* ------------------------------------------------------------------ тексти й уподобання */

test('тексти документа теки й уподобання інтерфейсу', () => {
  assert.deepEqual(D.DOC_MSG, {
    corrupted: CORRUPTED,
    locked: 'Розклад дашборда не збережеться: дані профілю закриті. Увійдіть у профіль із паролем.',
    reset: 'Повернути типовий розклад? Модулі й налаштування цієї теки зникнуть. Таблиці й ваші рішення про стовпці та зв’язки не зміняться.',
    forget: 'Забути',
  });
  assert.ok(Object.isFrozen(D.DOC_MSG) && Object.isFrozen(D.CAPS));
  assert.deepEqual(D.cleanUi({ motion: 'off' }), { motion: 'off' });
  assert.deepEqual(D.cleanUi('{"motion":"off","theme":"темна"}'), { motion: 'off' });
  for (const raw of [null, undefined, '', '{не json', '[]', { motion: 'on' }, { motion: 'OFF' }, 'x'.repeat(5000), 7]) {
    assert.deepEqual(D.cleanUi(raw), { motion: 'auto' }, String(raw));
  }
});
