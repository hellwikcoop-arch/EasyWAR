import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  CACHE_MINUTES,
  MINE_KPIS,
  OPEN_TABLES_MESSAGE,
  cacheFresh,
  folderSummary,
  mineTiles,
  openTablesMessage,
  tablesDeepLink,
  workspaceTablesUrl,
} from '../src/workspace/tables-mine-core.js';
import { dashboardModel } from '../src/workspace/tables-dashboard-core.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Синтетична форма: два записи (один вакантний) і графа «ЛЛК».
function syntheticBook() {
  const fields = [
    { id: 'C', label: 'П.І.Б.', key: true, kind: 'text', editable: false },
    { id: 'D', label: 'ЛЛК', key: false, kind: 'date', editable: true },
  ];
  return {
    file: { name: 'Тест.xlsx', format: 'xlsx', writable: true, modified: '' },
    summary: { sheets: [{ name: 'Лист1', kind: 'roster', kindLabel: 'Особовий список', records: 2, vacant: 1 }] },
    views: [{
      fileName: 'Тест.xlsx',
      writable: true,
      layout: {
        sheet: 'Лист1', kind: 'roster', kindLabel: 'Особовий список', fields,
        records: [
          { row: 5, rows: 1, section: ['Ескадрилья'], key: 'Тестенко І.І.', vacant: false, values: { D: '01.01.2020' } },
          { row: 6, rows: 1, section: ['Ескадрилья'], key: '', vacant: true, values: {} },
        ],
      },
    }],
  };
}

test('плитки «Мого дашборда» беруться з карток дашборда таблиць у сталому порядку', () => {
  const model = dashboardModel([syntheticBook()], { now: new Date(2026, 11, 5) });
  const tiles = mineTiles(model);
  const ids = tiles.map(tile => tile.id);
  assert.ok(ids.includes('records'));
  assert.ok(ids.includes('vacant'));
  assert.deepEqual(ids, MINE_KPIS.filter(id => ids.includes(id)));
  assert.ok(!ids.includes('files'), 'картка «Таблиці» лишається у вкладці');
  const vacant = tiles.find(tile => tile.id === 'vacant');
  assert.equal(vacant.value, '50%');
  assert.equal(vacant.label, 'Укомплектованість');
  assert.match(folderSummary(model), /таблиць 1 · форм 1/);
  assert.deepEqual(mineTiles({ empty: true, kpis: [{ id: 'records' }] }), []);
  assert.deepEqual(mineTiles(null), []);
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
