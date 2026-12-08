import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CACHE_MINUTES,
  DECISIONS_LOCKED,
  MINE_KPIS,
  MINE_TO_MODULE,
  OPEN_TABLES_MESSAGE,
  asOfText,
  cacheFresh,
  folderSummary,
  mineTiles,
  openTablesMessage,
  tablesDeepLink,
  workspaceTablesUrl,
} from '../src/workspace/tables-mine-core.js';
import { folderStrip, stripState } from '../src/workspace/tables-mine.js';
import { LINK_UNIT, buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { createEasybaseCore } from '../src/workspace/easybase/easybase-views-core.js';
import { FORMAT, deserialize } from '../src/workspace/easybase/easybase-doc-core.js';
import { emptyDecisions, emptyLayout } from '../src/workspace/easybase/easybase-state-core.js';
import { SYNTHETIC_TODAY, syntheticJournal, syntheticWorkbooks } from './fixtures/easybase-synthetic.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Несправжнє ядро easyBASE: viewFor(id модуля) → { status, view, meta } у формі easybase-views-core.js.
function fakeCore(results) {
  const asked = [];
  return {
    asked,
    viewFor(moduleId, state) {
      asked.push([moduleId, state]);
      return results[moduleId] ?? { status: 'empty', view: null, meta: { title: moduleId, hint: 'Немає даних' } };
    },
  };
}
const kpi = (label, valueText, tone, note) => ({ status: 'ok', view: { kind: 'kpi', label, valueText, tone, note }, meta: { title: label } });

test('плитки «Мого дашборда» — показники ядра easyBASE через MINE_TO_MODULE, у сталому порядку', () => {
  assert.deepEqual(MINE_TO_MODULE, {
    records: 'kpi-people', vacant: 'kpi-staffing', medical: 'kpi-medical', flight: 'kpi-hours', fuel: 'kpi-fuel', marks: 'kpi-marks',
  });
  const core = fakeCore({
    'kpi-people': kpi('Льотний склад', '54', 'accent', 'Записів про осіб: 80'),
    'kpi-staffing': kpi('Укомплектованість', '87%', 'good'),
    'kpi-medical': kpi('ЛЛК прострочено', '3', 'bad', 'Прострочено: 3'),
    'kpi-hours': { status: 'error', view: null, meta: { title: 'Наліт', hint: 'Таблицю «А.xlsx» не прочитано' } },
    'kpi-fuel': kpi('Пальне', '90,7 т', 'warn'),
  });
  const state = stripState(null);
  const tiles = mineTiles(core, state);
  assert.deepEqual(tiles.map(tile => tile.id), MINE_KPIS);
  assert.deepEqual(core.asked.map(([id]) => id), MINE_KPIS.map(id => MINE_TO_MODULE[id]));
  assert.ok(core.asked.every(([, asked]) => asked === state), 'той самий стан для всіх шести');
  assert.deepEqual(tiles.map(tile => [tile.value, tile.tone, tile.alert]), [
    ['54', 'blue', false], ['87%', 'green', false], ['3', 'red', true], ['—', 'red', true], ['90,7 т', 'amber', false], ['—', 'blue', false],
  ]);
  assert.equal(tiles[0].note, 'Записів про осіб: 80');
  assert.equal(tiles[3].note, 'Таблицю «А.xlsx» не прочитано');
  assert.equal(tiles[5].label, 'kpi-marks');
  assert.deepEqual(mineTiles(fakeCore({}), state), [], 'жоден показник не прочитався — без плиток');
  assert.deepEqual(mineTiles(null, state), []);
});

test('стан смуги: рішення теки, «Весь доступний період», без фільтрів', () => {
  const decisions = { ...emptyDecisions(), hiddenColumns: ['а.xlsx|бр|клас'] };
  const state = stripState(decisions);
  assert.deepEqual(state.layout.period, { mode: 'all' });
  assert.deepEqual(state.layout.filters, []);
  assert.equal(state.decisions, decisions);
  assert.deepEqual(stripState(null).decisions, emptyDecisions());
});

test('«станом на» — остання дата даних, не пізніше за сьогодні; підпис теки з набору даних', () => {
  assert.equal(asOfText({ range: { to: '2027-11-23' } }, '2026-12-07'), 'станом на 07.12.2026');
  assert.equal(asOfText({ range: { to: '2026-10-01' } }, '2026-12-07'), 'станом на 01.10.2026');
  assert.equal(asOfText(null, '2026-12-07'), 'станом на 07.12.2026');
  assert.equal(asOfText(null, ''), '');
  // Правка рецензії: строки ЛЛК і ПМО (тут до 20.11.2027) кінця періоду не задають, тож «станом на» — дата останньої
  // події теки (стрибок 01.10.2026), а не сьогодні, як виходило, коли строк ЛЛК розтягував період у майбутнє.
  const field = (id, label, extra = {}) => ({ id, column: 1, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true, ...extra });
  const roster = {
    fileName: 'Навчальний розрахунок.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null,
    layout: { sheet: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', headerFirstRow: 2, headerLastRow: 3, notes: [],
      fields: [field('D', 'П.І.Б.', { key: true }), field('E', 'Дата народження', { kind: 'date' }), field('G', 'Стрибки з парашутом'), field('J', 'ЛЛК', { kind: 'date' })],
      records: [{ row: 5, rows: 1, key: 'Тестенко Іван Петрович', section: ['Навчальна ланка'], vacant: false,
        values: { D: 'Тестенко Іван Петрович', E: '01.02.1990', G: '01.10.2026', J: '20.11.2026' } }] },
  };
  const dataset = buildDataset({ files: [], books: [], views: [roster], extras: [], errors: [] }, { today: '2026-12-07' });
  assert.equal(dataset.people[0].llkDue, '2027-11-20');
  assert.equal(asOfText(dataset, '2026-12-07'), 'станом на 01.10.2026');
  assert.equal(folderSummary({ files: [{ id: 'а' }, { id: 'б', error: 'Книга пошкоджена' }], tables: [{}, {}, {}] }), 'таблиць 2 · форм 3 · не прочитано 1');
  assert.equal(folderSummary(null), '');
});

const runs = new Map();
async function synthetic(t) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  if (!runs.has('base')) runs.set('base', syntheticWorkbooks().then(cases => ({ ...readBooks(cases), journal: syntheticJournal() })));
  return runs.get('base');
}
const coreValues = (raw, decisions) => {
  const core = createEasybaseCore(buildDataset(raw, { today: SYNTHETIC_TODAY, decisions }), { today: SYNTHETIC_TODAY });
  return MINE_KPIS.map(id => core.viewFor(MINE_TO_MODULE[id], { layout: emptyLayout(), decisions, notice: null, lastId: null }).view?.valueText ?? '—');
};

test('синтетична тека: з нетиповими рішеннями, фільтрами й періодом у документі смуга дає ті самі шість чисел, що й ядро за весь період без фільтрів', async t => {
  const raw = await synthetic(t);
  if (!raw) return;
  const columns = buildDataset(raw, { today: SYNTHETIC_TODAY }).columns;
  const roleColumn = (role, nth = 0) => columns.filter(column => column.role === role)[nth].id;
  const decisions = {
    ...emptyDecisions(),
    roles: { [roleColumn('medicalDate')]: 'rejected' },
    hiddenColumns: [roleColumn('hoursTotal')],
    links: { accepted: [LINK_UNIT], declined: [], maps: {} },
  };
  const layout = { ...emptyLayout(), period: { mode: 'month' }, filters: [{ role: 'unit', value: '1 авіаційна ескадрилья', label: '1 авіаційна ескадрилья' }] };
  const saved = JSON.stringify({ format: FORMAT, version: 1, folderId: 'folder-0001', revision: 3, layout, decisions });
  const parsed = deserialize(saved, { today: SYNTHETIC_TODAY });
  assert.equal(parsed.status, 'ok');
  assert.equal(parsed.state.layout.filters.length, 1, 'фільтр справді є в документі');
  assert.equal(parsed.state.layout.period.mode, 'month');

  const strip = folderStrip(raw, saved, { today: SYNTHETIC_TODAY });
  const expected = coreValues(raw, parsed.state.decisions);
  assert.deepEqual(strip.tiles.map(tile => tile.value), expected);
  assert.notDeepEqual(expected, coreValues(raw, emptyDecisions()), 'рішення змінюють числа (прихований наліт)');
  // Розклад теки з фільтром і періодом дав би інші числа — смуга їх не бере.
  const core = createEasybaseCore(buildDataset(raw, { today: SYNTHETIC_TODAY, decisions: parsed.state.decisions }), { today: SYNTHETIC_TODAY });
  const filtered = MINE_KPIS.map(id => core.viewFor(MINE_TO_MODULE[id], parsed.state).view?.valueText ?? '—');
  assert.notDeepEqual(filtered, expected, 'фільтр і період документа впливали б на числа');
  assert.match(strip.asOf, /^станом на \d{2}\.\d{2}\.\d{4}$/u);
  assert.match(strip.summary, /^таблиць \d+ · форм \d+/u);
});

test('синтетична тека: дані профілю закриті — смуга рахує без рішень і каже про це', async t => {
  assert.equal(DECISIONS_LOCKED, 'Рішення easyBASE недоступні: дані профілю закриті.');
  const strip = read('src/workspace/tables-mine.js');
  assert.match(strip, /if \(result\.locked\) parts\.push\(el\('p', \{ class: 'ewmc-tables-note', role: 'status', text: DECISIONS_LOCKED \}\)\);/);
  const raw = await synthetic(t);
  if (!raw) return;
  const columns = buildDataset(raw, { today: SYNTHETIC_TODAY }).columns;
  const decisions = { ...emptyDecisions(), hiddenColumns: [columns.find(column => column.role === 'hoursTotal').id] };
  const saved = JSON.stringify({ format: FORMAT, version: 1, folderId: 'folder-0001', revision: 1, layout: emptyLayout(), decisions });
  const locked = folderStrip(raw, saved, { today: SYNTHETIC_TODAY, locked: true });
  assert.deepEqual(locked.tiles.map(tile => tile.value), coreValues(raw, emptyDecisions()));
  assert.deepEqual(folderStrip(raw, null, { today: SYNTHETIC_TODAY }).tiles.map(tile => tile.value), coreValues(raw, emptyDecisions()), 'документа немає — типові рішення');
});

test('повідомлення й адреса переходу пропускають лише відомі значення', () => {
  assert.deepEqual(openTablesMessage({ folderId: 'abc-1', focus: 'vacant' }), { type: OPEN_TABLES_MESSAGE, folderId: 'abc-1', focus: 'vacant' });
  assert.deepEqual(openTablesMessage({ folderId: '../x', focus: 'evil' }), { type: OPEN_TABLES_MESSAGE, folderId: '', focus: '' });
  const url = workspaceTablesUrl('workspace/index.html', 'rocket', { folderId: 'abc-1', focus: 'medical' });
  assert.equal(url, 'workspace/index.html?branch=rocket&tab=tables&mode=dash&folder=abc-1&focus=medical');
  assert.deepEqual(tablesDeepLink(url.split('?')[1]), { mode: 'dash', folderId: 'abc-1', focus: 'medical' });
  assert.equal(tablesDeepLink('?branch=air'), null);
  assert.deepEqual(tablesDeepLink('?tab=tables&folder=%3Cb%3E'), { mode: 'people', folderId: '', focus: '' });
});

test('прочитане тримається кілька хвилин', () => {
  const now = 1_000_000_000;
  assert.equal(cacheFresh({ at: now - 1000 }, now), true);
  assert.equal(cacheFresh({ at: now - CACHE_MINUTES * 60 * 1000 }, now), false);
  assert.equal(cacheFresh(null, now), false);
});

test('текстові контракти: каталог, головний екран і «Робоче середовище»', () => {
  const catalog = read('src/dashboard-module-catalog.js');
  assert.match(catalog, /import\('\.\/workspace\/tables-mine\.js'\)/);
  assert.match(catalog, /if \(!state\.profileMissing\) host\.append\(tablesStrip\(\)\);/);
  const strip = read('src/workspace/tables-mine.js');
  assert.match(strip, /export function mountTablesStrip/);
  assert.doesNotMatch(strip, /api\.(write|preview|copyForDate|addFolder|removeFolder)/, 'смуга нічого не записує');
  assert.doesNotMatch(strip, /innerHTML/);
  assert.doesNotMatch(strip, /dashboardModel|loadDashboardBooks/, 'старої моделі дашборда смуга не бере');
  assert.doesNotMatch(strip, /layout\.filters|state\.layout/, 'фільтри розкладу не застосовуються');
  assert.match(strip, /const decisions = locked \? emptyDecisions\(\) : deserialize\(saved \?\? null, \{ today \}\)\.state\.decisions;/);
  assert.match(strip, /saved = \(await profile\.read\(key\)\)\?\.value \?\? null;/);
  assert.doesNotMatch(strip, /profile\.(write|remove)\(/, 'смуга нічого не пише в профіль');
  const mine = read('src/workspace/tables-mine-core.js');
  assert.doesNotMatch(mine, /^import /m, 'легкий модуль: ядра easyBASE приходять аргументом');
  const launcher = read('src/workspace-launcher.js');
  assert.match(launcher, /OPEN_TABLES_MESSAGE/);
  assert.match(launcher, /iframe\.module-frame/);
  assert.match(launcher, /event\.origin !== window\.location\.origin/);
  const workspace = read('src/workspace/workspace.js');
  assert.match(workspace, /tablesDeepLink\(location\.search\)/);
  assert.match(workspace, /if \(tablesLink && shell\.mode === 'desktop'\) openApp\('easybase', null\);/);
  assert.match(workspace, /appPageUrl\(id, branch\) \+ query/);
  assert.match(read('src/workspace/easybase/app.js'), /mountTables\(root, \{ invoke, initial: tablesDeepLink\(location\.search\), toolbar \}\)/);
  assert.match(read('src/workspace/tables.js'), /initial = null/);
  assert.match(read('src/workspace/tables-dashboard.js'), /focus = ''/);
  assert.match(read('src/dashboard-module-catalog.css'), /\.ewmc-tables-tile/);
});
