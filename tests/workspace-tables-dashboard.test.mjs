// Дашборд вкладки «Таблиці»: чиста модель (tables-dashboard-core.js) на синтетичних формах і
// текстові контракти вигляду. Лише вигадані прізвища та числа.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  dashboardModel, filterDashboardRecords, flightFieldsOf, hoursText, isMarked, loadDashboardBooks, numberText, parseQuantity,
} from '../src/workspace/tables-dashboard-core.js';
import { chartModel } from '../src/dashboard-module-charts-core.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const roster = {
  fileName: 'БР синтетичний.xlsx',
  writable: true,
  layout: {
    sheet: 'БР',
    kind: 'roster',
    kindLabel: 'Бойовий розрахунок',
    fields: [
      { id: 'C', label: 'П.І.Б.', kind: 'text', key: true, editable: false },
      { id: 'H', label: 'Наліт за 2026', kind: 'number', key: false, editable: true },
      { id: 'H+1', label: 'Наліт за 2026 (2-й рядок)', kind: 'number', key: false, editable: true },
      { id: 'M', label: 'День ПМУ', kind: 'mark', key: false, editable: true },
      { id: 'N', label: 'Ніч ПМУ', kind: 'mark', key: false, editable: true },
    ],
    records: [
      { row: 8, rows: 2, key: 'Тестенко І.І.', section: ['Управління'], vacant: false, values: { H: '120:30', 'H+1': '10', M: '+', N: ' ' } },
      { row: 10, rows: 2, key: 'Прикладенко П.П.', section: ['1 АЕ'], vacant: false, values: { H: '80,5', M: '+ ', N: '+' } },
      { row: 12, rows: 2, key: 'Зразковий С.С.', section: ['1 АЕ'], vacant: false, values: { H: '', M: '-', N: '' } },
      { row: 14, rows: 1, key: '', section: ['1 АЕ'], vacant: true, values: {} },
    ],
  },
};

const fuel = {
  fileName: 'Додаток по ПММ.xlsx',
  writable: true,
  layout: {
    sheet: 'Лист1',
    kind: 'fuel',
    kindLabel: 'Забезпечення пальним (ПММ)',
    fields: [
      { id: 'B', label: 'Військова частина', kind: 'text', key: true, editable: false },
      { id: 'D', label: 'Отримано пального', kind: 'text', key: false, editable: true },
      { id: 'E', label: 'Використано пального', kind: 'number', key: false, editable: true },
      { id: 'F', label: 'Залишок пального', kind: 'text', key: false, editable: true },
    ],
    records: [
      { row: 7, rows: 1, key: 'А0001 · Аеродром 1', section: [], vacant: false, values: { D: '20т', E: '5', F: '55т' } },
      { row: 8, rows: 1, key: 'А0002 · Аеродром 2', section: [], vacant: false, values: { D: '10', E: '2,5', F: '40 т' } },
    ],
  },
};

const books = [
  {
    file: { name: 'БР синтетичний.xlsx', format: 'xlsx', writable: true },
    summary: { sheets: [{ name: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', records: 4, vacant: 1 }] },
    views: [roster],
    history: { journal: [
      { fileName: 'БР синтетичний.xlsx', sheet: 'БР', recordKey: 'Тестенко І.І.', cells: '["H8","M8"]', writtenAt: '2026-12-04T10:00:00Z' },
    ] },
  },
  {
    file: { name: 'Додаток по ПММ.xlsx', format: 'xlsx', writable: true },
    summary: { sheets: [{ name: 'Лист1', kind: 'fuel', kindLabel: 'Забезпечення пальним (ПММ)', records: 2, vacant: 0 }] },
    views: [fuel],
    history: { journal: [
      { fileName: 'Додаток по ПММ.xlsx', sheet: 'Лист1', recordKey: 'А0001 · Аеродром 1', cells: '["F7"]', writtenAt: '2026-12-05T08:30:00Z' },
    ] },
  },
  { file: { name: 'Рівень.xls', format: 'xls', writable: false }, views: [], error: 'Файл пошкоджено' },
  { file: { name: 'Довідка.docx', format: 'docx', writable: false }, views: [] },
];

test('parseQuantity розуміє числа з комою, одиницями й години:хвилини', () => {
  assert.equal(parseQuantity('12,5'), 12.5);
  assert.equal(parseQuantity('55т'), 55);
  assert.equal(parseQuantity('40 т'), 40);
  assert.equal(parseQuantity('1 250'), 1250);
  assert.ok(Math.abs(parseQuantity('384:50') - (384 + 50 / 60)) < 1e-9);
  assert.equal(parseQuantity(''), null);
  assert.equal(parseQuantity('01.02.2026'), null);
  assert.equal(parseQuantity('звільн'), null);
  assert.equal(parseQuantity('384:50/11:40'), null);
  assert.equal(hoursText(384 + 50 / 60), '384:50');
  assert.equal(numberText(1250.56), '1 250,6');
  assert.ok(isMarked('+ ') && isMarked('X') && !isMarked(' ') && !isMarked('-'));
});

test('dashboardModel рахує записи, вакантні, наліт, позначки й пальне лише з клітинок записів', () => {
  const model = dashboardModel(books);
  const kpi = Object.fromEntries(model.kpis.map(card => [card.id, card]));
  assert.equal(model.empty, false);
  assert.deepEqual(model.totals, { files: 4, forms: 2, people: 5, vacant: 1, sections: 2 });
  assert.equal(kpi.files.value, '4');
  assert.equal(kpi.files.note, 'Не прочитано: 1');
  assert.equal(kpi.records.value, '5');
  assert.equal(kpi.vacant.value, '1');
  // 3 особи × 2 графи позначок = 6 клітинок, заповнено 3.
  assert.equal(kpi.marks.value, '50%');
  assert.equal(kpi.marks.note, '3 з 6 клітинок');
  // 120:30 + 10 + 80,5 = 211 год.
  assert.equal(kpi.flight.value, '211:00');
  assert.equal(kpi.fuel.value, '95');
  const sections = model.charts.find(chart => chart.id === 'sections');
  assert.deepEqual(sections.rows, [{ category: '1 АЕ', value: 2 }, { category: 'Без розділу', value: 2 }, { category: 'Управління', value: 1 }]);
  const flow = model.charts.find(chart => chart.id === 'fuel-flow');
  assert.deepEqual(flow.rows[1], { category: 'А0002 · Аеродром 2', value: 10, reference_value: 2.5 });
  assert.deepEqual(model.charts.find(chart => chart.id === 'staffing').rows, [{ category: 'Зайнято', value: 5 }, { category: 'Вакантно', value: 1 }]);
});

test('кожна діаграма дашборда будується спільним chartModel без запасної таблиці', () => {
  const model = dashboardModel(books);
  assert.ok(model.charts.length >= 6);
  for (const chart of model.charts) {
    const built = chartModel(chart.module, chart.rows);
    assert.equal(built.kind, chart.module.visualKind, chart.id);
    assert.equal(built.fallback, undefined, chart.id);
    assert.equal(built.empty, false, chart.id);
  }
});

test('стан таблиць, журнал записів (свіжі зверху) і пошук у базі записів', () => {
  const model = dashboardModel(books);
  assert.deepEqual(model.files.map(file => file.state.label), ['Внесення даних', 'Внесення даних', 'Не прочитано', 'Документ Word']);
  assert.equal(model.files[0].records, 3);
  assert.equal(model.files[0].vacant, 1);
  assert.equal(model.journal[0].fileName, 'Додаток по ПММ.xlsx');
  assert.equal(model.journal[0].when, '2026-12-05 08:30');
  assert.equal(model.journal[1].cells, 2);
  assert.equal(model.records.length, 6);
  assert.equal(filterDashboardRecords(model.records, { query: 'прикладенко' }).length, 1);
  assert.equal(filterDashboardRecords(model.records, { query: 'пмм' }).length, 2);
  assert.equal(filterDashboardRecords(model.records, { vacantOnly: true }).length, 1);
});

test('порожня тека дає порожню модель без діаграм', () => {
  const model = dashboardModel([]);
  assert.equal(model.empty, true);
  assert.equal(model.charts.length, 0);
  assert.equal(model.kpis.find(card => card.id === 'files').value, '0');
});

test('loadDashboardBooks читає наявними командами, помилка одного файла не зупиняє решту', async () => {
  const calls = [];
  const api = {
    inspect: async (folderId, name) => {
      calls.push(['inspect', name]);
      if (name === 'Зламаний.xlsx') throw new Error('Не вдалося прочитати');
      return { sheets: [{ name: 'БР', records: 4 }, { name: 'Лист2', records: 0 }] };
    },
    read: async (folderId, name, sheet) => { calls.push(['read', name, sheet]); return roster; },
    history: async (folderId, name) => { calls.push(['history', name]); return { journal: [] }; },
  };
  const result = await loadDashboardBooks(api, 'folder-1', [
    { name: 'БР.xlsx', format: 'xlsx', writable: true },
    { name: 'Зламаний.xlsx', format: 'xlsx', writable: true },
    { name: 'Рівень.xls', format: 'xls', writable: false },
    { name: 'Довідка.docx', format: 'docx', writable: false },
  ]);
  assert.equal(result.length, 4);
  assert.equal(result[1].error, 'Не вдалося прочитати');
  assert.deepEqual(calls, [
    ['inspect', 'БР.xlsx'], ['read', 'БР.xlsx', 'БР'], ['history', 'БР.xlsx'],
    ['inspect', 'Зламаний.xlsx'],
    ['inspect', 'Рівень.xls'], ['read', 'Рівень.xls', 'БР'],
  ]);
});

test('вигляд дашборда: лише textContent, спільні діаграми, перемикач у вкладці «Таблиці»', async () => {
  const view = await read('src/workspace/tables-dashboard.js');
  const tables = await read('src/workspace/tables.js');
  assert.doesNotMatch(view, /innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(view, /from '\.\.\/dashboard-module-charts\.js'/);
  assert.match(view, /from '\.\.\/dashboard-module-charts-core\.js'/);
  assert.match(view, /import '\.\.\/dashboard-module-catalog\.css'/);
  assert.match(tables, /import\('\.\/tables-dashboard\.js'\)/);
  assert.match(tables, /'Дашборд'/);
  // Нових команд Tauri дашборд не потребує: лише ті, що вже дозволені для вкладки.
  assert.doesNotMatch(view, /invoke\(/);
});

test('наліт без подвійного рахунку: «Загальний наліт», інакше найпізніший рік; ПММ не рахуємо', () => {
  const f = (id, label) => ({ id, label, kind: 'number', key: false, editable: true });
  const ids = layout => flightFieldsOf(layout).map(field => field.id);
  assert.deepEqual(ids({ kind: 'roster', fields: [f('I', 'Загальний наліт'), f('J', 'Наліт за ВНЗ'), f('L', 'Наліт за 2026'), f('M', 'Наліт по типах')] }), ['I']);
  assert.deepEqual(ids({ kind: 'training', fields: [f('H', 'наліт у 2025 році'), f('I', 'наліт у 2026 році')] }), ['I']);
  assert.deepEqual(ids({ kind: 'fuel', fields: [f('G', 'Загальний наліт за в/ч')] }), []);
});
