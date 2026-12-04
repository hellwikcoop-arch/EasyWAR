import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { COUNT, detectHeaderIndex, profileColumns } from '../src/dashboard-module-mapping-core.js';
import { TITLE_MAX, autoSelect, defaultSheet, quickCreateRequest, quickSuggestions, quickTitle } from '../src/dashboard-module-quick-core.js';
import { rustCatalog } from './helpers/rust-catalog.mjs';

// Лише синтетичні дані: вигадані підрозділи, види й числа.
const catalog = await rustCatalog();
const HEADERS = ['№', 'Дата', 'Підрозділ', 'Вид', 'Кількість'];
const DATA = Array.from({ length: 24 }, (_, index) => [
  index + 1,
  `2026-11-${String(1 + (index % 12)).padStart(2, '0')}`,
  `Підрозділ ${1 + (index % 3)}`,
  ['перший', 'другий'][index % 2],
  3 + (index % 5),
]);
const sheetOf = (headers, data) => ({
  name: 'Облік',
  truncated: false,
  rows: [['Зведення', null], headers, ...data].map((cells, index) => ({ number: index + 1, cells })),
});
const sheet = sheetOf(HEADERS, DATA);
const headerIndex = detectHeaderIndex(sheet.rows);
const columns = profileColumns(sheet.rows, headerIndex);
const indexOf = name => columns.find(column => column.header === name).index;

test('autoSelect: категорія, дата й число; номер запису не береться', () => {
  assert.deepEqual(autoSelect(columns), [indexOf('Підрозділ'), indexOf('Дата'), indexOf('Кількість')]);
});

test('autoSelect: без числа — кількість записів; без нічого підхожого — порожньо', () => {
  const noNumber = profileColumns(sheetOf(['Дата', 'Вид'], DATA.map(row => [row[1], row[3]])).rows, 1);
  assert.deepEqual(autoSelect(noNumber), [1, 0, COUNT]);
  const notes = profileColumns(sheetOf(['Примітка'], DATA.map((_, index) => [`запис ${index} без повторів`])).rows, 1);
  assert.deepEqual(autoSelect(notes), []);
  assert.deepEqual(autoSelect(null), []);
});

test('defaultSheet: аркуш із найбільшою кількістю рядків, при рівності — перший', () => {
  assert.equal(defaultSheet({ sheets: [{ name: 'А', rowCount: 3 }, { name: 'Б', rowCount: 30 }, { name: 'В', rowCount: 30 }] }), 'Б');
  assert.equal(defaultSheet({ sheets: [] }), '');
  assert.equal(defaultSheet(null), '');
});

test('quickSuggestions: лише шаблони з записами, з назвою й готовністю до створення одним натисканням', () => {
  const suggestions = quickSuggestions(catalog, sheet, { headerIndex, columns, selected: autoSelect(columns) });
  assert.ok(suggestions.length > 0 && suggestions.length <= 6);
  for (const entry of suggestions) {
    assert.ok(entry.rows.length > 0, entry.template.id);
    assert.ok(entry.title.startsWith(entry.template.title), entry.title);
    assert.equal(entry.ready, entry.gaps.complete);
  }
  assert.ok(suggestions.some(entry => entry.ready), 'чиста синтетична таблиця дає хоча б одну готову картку');
  const ready = suggestions.find(entry => entry.ready);
  const request = quickCreateRequest('custom', ready);
  assert.deepEqual(Object.keys(request).sort(), ['branch', 'rows', 'style', 'templateId', 'title']);
  assert.equal(request.branch, 'custom');
  assert.equal(request.style, 'standard');
  assert.equal(request.rows, ready.rows);
});

test('quickSuggestions: без позначених стовпців пропозицій немає', () => {
  assert.deepEqual(quickSuggestions(catalog, sheet, { headerIndex, columns, selected: [] }), []);
});

test('quickTitle: назва шаблону й головний стовпець; довга назва обрізається', () => {
  const template = { title: 'Кільцева діаграма', fields: [{ key: 'cat', role: 'category' }, { key: 'v', role: 'metric' }] };
  assert.equal(quickTitle(template, { cat: indexOf('Вид'), v: indexOf('Кількість') }, columns), 'Кільцева діаграма: Кількість');
  assert.equal(quickTitle(template, { cat: indexOf('Вид'), v: COUNT }, columns), 'Кільцева діаграма: Вид');
  assert.equal(quickTitle(template, {}, columns), 'Кільцева діаграма');
  const long = quickTitle({ title: 'Ш'.repeat(90), fields: [] }, {}, columns);
  assert.equal(long.length, TITLE_MAX);
});

test('каталог: кнопка «Створити з моєї таблиці» веде на швидкий екран', async () => {
  const source = await readFile(new URL('../src/dashboard-module-catalog.js', import.meta.url), 'utf8');
  assert.match(source, /import \{ quickModule \} from '\.\/dashboard-module-quick\.js';/u);
  assert.match(source, /'data-action': 'show-quick', text: 'Створити з моєї таблиці'/u);
  assert.match(source, /await confirmDates\(/u);
});
