// Відображення прочитаних форм: блоки картки запису (fieldBlocks), позначки (markFieldIds),
// підсумок особи (recordSummary) і таблиця форми в «Базі даних» (formTableModel). Лише
// синтетичні графи й вигадані прізвища.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fieldBlocks, markFieldIds, recordSummary } from '../src/workspace/tables-core.js';
import { formCellText, formTableModel } from '../src/workspace/tables-dashboard-core.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const field = (id, label, kind = 'text', extra = {}) => ({ id, label, kind, key: false, editable: true, columnLetter: id.replace(/\+.*/, ''), rowOffset: id.includes('+') ? 1 : 0, ...extra });

const FIELDS = [
  field('A', 'П.І.Б.', 'text', { key: true, editable: false }),
  field('B', 'Посада (згідно штату)'),
  field('C', 'Військове звання'),
  field('D', 'Загальний наліт', 'number'),
  field('E', 'Наліт по типах'),
  field('E+1', 'Наліт по типах (2-й рядок)'),
  ...['день', 'ніч'].flatMap((row, r) => ['ПМУ', 'СМУ', 'мін'].map((col, c) => field(`M${r}${c}`, `Підготовка до БД / ${row} / ${col}`, 'mark'))),
  field('P1', 'Задачі / Техніка пілотування / ДЕНЬ / Одиночно / з конвеєра'),
  field('P2', 'Задачі / Техніка пілотування / ДЕНЬ / Одиночно / ГМВ'),
  field('P3', 'Задачі / Техніка пілотування / НІЧ / Одиночно / з конвеєра'),
  field('Q', 'вислуга / календ.', 'number'),
  field('R', 'ЛЛК', 'date'),
];
const LAYOUT = {
  fields: FIELDS,
  records: [
    { row: 8, key: 'Тестенко Іван', vacant: false, section: ['Ланка'], values: { A: 'Тестенко\nІван', B: 'Штурман', C: 'м-р', D: '1200', P1: 'VII', R: '01.02.2026' } },
    { row: 9, key: 'Зразковий Петро', vacant: false, section: ['Ланка'], values: { A: 'Зразковий Петро', C: 'к-н', P2: '+', M00: '+' } },
  ],
};

test('fieldBlocks: прості поля, «2-й рядок» продовженням, матриця день/ніч × ПМУ/СМУ і глибші групи', () => {
  const blocks = fieldBlocks(FIELDS);
  assert.equal(blocks[0].type, 'grid');
  assert.deepEqual(blocks[0].entries.map(entry => entry.label), ['П.І.Б.', 'Посада (згідно штату)', 'Військове звання', 'Загальний наліт', 'Наліт по типах']);
  assert.deepEqual(blocks[0].entries[4].extras.map(extra => extra.id), ['E+1']);
  const matrix = blocks[1];
  assert.equal(matrix.type, 'matrix');
  assert.equal(matrix.title, 'Підготовка до БД');
  assert.deepEqual(matrix.rows, ['день', 'ніч']);
  assert.deepEqual(matrix.cols, ['ПМУ', 'СМУ', 'мін']);
  assert.equal(matrix.cells['ніч']['СМУ'].field.id, 'M11');
  const tasks = blocks[2];
  assert.equal(tasks.type, 'group');
  assert.equal(tasks.title, 'Задачі');
  const piloting = tasks.blocks[0];
  assert.deepEqual(piloting.blocks.map(block => block.title), ['ДЕНЬ', 'НІЧ']);
  assert.deepEqual(piloting.blocks[0].blocks[0], { type: 'grid', title: 'Одиночно', entries: piloting.blocks[0].blocks[0].entries });
  assert.deepEqual(piloting.blocks[0].blocks[0].entries.map(entry => entry.label), ['з конвеєра', 'ГМВ']);
  assert.deepEqual(blocks[3], { type: 'grid', title: 'вислуга', entries: blocks[3].entries });
  assert.deepEqual(blocks[4].entries.map(entry => entry.label), ['ЛЛК']);
  // Кожне поле лишається рівно один раз.
  const ids = [];
  const walk = list => list.forEach(block => block.type === 'matrix'
    ? Object.values(block.cells).forEach(row => Object.values(row).forEach(entry => ids.push(entry.field.id)))
    : block.type === 'group' ? walk(block.blocks) : block.entries.forEach(entry => ids.push(entry.field.id, ...entry.extras.map(extra => extra.id))));
  walk(blocks);
  assert.deepEqual(ids.sort(), FIELDS.map(item => item.id).sort());
});

test('fieldBlocks: розріджена таблиця не стає матрицею', () => {
  const blocks = fieldBlocks([
    field('A', 'Група / ДЕНЬ / одиночно'), field('B', 'Група / ДЕНЬ / парою'), field('C', 'Група / ДЕНЬ / ланкою'),
    field('D', 'Група / НІЧ / одиночно'),
  ]);
  assert.equal(blocks[0].type, 'group');
});

test('markFieldIds: «+» і місяці римськими — позначки; порожня графа серед позначок групи — теж', () => {
  const ids = markFieldIds(LAYOUT);
  for (const id of ['M00', 'M11', 'P1', 'P2', 'P3']) assert.ok(ids.has(id), id);
  for (const id of ['A', 'B', 'C', 'D', 'R', 'Q']) assert.ok(!ids.has(id), id);
});

test('recordSummary: звання, посада й ключові факти без порожніх', () => {
  assert.deepEqual(recordSummary(LAYOUT, LAYOUT.records[0]), {
    rank: 'м-р', position: 'Штурман',
    facts: [{ label: 'Загальний наліт', value: '1200' }, { label: 'ЛЛК', value: '01.02.2026' }],
  });
  assert.deepEqual(recordSummary(LAYOUT, LAYOUT.records[1]).facts, []);
});

test('formTableModel: ПІБ першою, групи за розділом, двоповерхова шапка, вирівнювання', () => {
  const columns = FIELDS.filter(item => ['A', 'C', 'D', 'E', 'E+1', 'M00', 'M01'].includes(item.id))
    .map(item => ({ id: item.id, label: item.label, kind: item.kind, key: item.key }));
  const rows = [
    { key: 'Тестенко Іван', section: 'Ланка', values: { A: 'Тестенко Іван', D: '1200', E: 'Ан-26-900', 'E+1': 'Ан-24-40', M00: '+' } },
    { key: 'Зразковий Петро', section: 'Ланка', values: { A: 'Зразковий Петро', D: '300' } },
    { key: 'вакант', section: 'Екіпаж', vacant: true, values: {} },
  ];
  const model = formTableModel([columns[1], columns[0], ...columns.slice(2)], rows);
  assert.deepEqual(model.columns.map(column => column.id), ['A', 'C', 'D', 'E', 'M00', 'M01']);
  assert.deepEqual(model.columns.find(column => column.id === 'E').ids, ['E', 'E+1']);
  assert.equal(model.columns.find(column => column.id === 'D').align, 'num');
  assert.equal(model.columns.find(column => column.id === 'M00').align, 'mark');
  assert.deepEqual([model.columns[4].group, model.columns[4].sub], ['Підготовка до БД', 'день · ПМУ']);
  assert.equal(model.twoRows, true);
  assert.deepEqual(model.groups.map(group => [group.title, group.records.length]), [['Ланка', 2], ['Екіпаж', 1]]);
  assert.equal(formCellText(model.columns[3], rows[0]), 'Ан-26-900\nАн-24-40');
  assert.equal(formCellText(model.columns[0], { key: 'Ключ', values: {} }), 'Ключ');
});

test('вигляд: картка запису блоками, «База даних» з розділами й закріпленим ПІБ', async () => {
  const tables = await read('src/workspace/tables.js');
  assert.match(tables, /fieldBlocks\(fields\)/);
  assert.match(tables, /markFieldIds\(view\.layout\)/);
  assert.match(tables, /ws-tables-matrix/);
  assert.match(tables, /ws-tables-person-meta/);
  const dash = await read('src/workspace/tables-dashboard.js');
  assert.match(dash, /formTableModel\(form\.columns, rows\)/);
  assert.match(dash, /ws-dash-section-row/);
  const css = await read('src/workspace/workspace.css');
  assert.match(css, /\.ws-dash-table\.is-form \.is-sticky \{[^}]*position: sticky/);
  assert.match(css, /\.ws-tables-records\{[^}]*position:sticky/);
  for (const source of [tables, dash]) assert.doesNotMatch(source, /innerHTML|localStorage/);
});
