import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { filterConflicts, linkFieldsOf, linksCard, linksModel, linkValue, suspectBirth } from '../src/workspace/tables-links-core.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// Дві синтетичні форми: особовий список і рівень підготовки з тими самими особами.
function book(name, sheet, fields, records, writable = true) {
  return { file: { name, writable }, views: [{ fileName: name, writable, layout: { sheet, kind: 'roster', fields, records } }] };
}
const rosterFields = [
  { id: 'D', label: 'Військове звання', kind: 'text' },
  { id: 'E', label: 'П.І.Б.', key: true, kind: 'text' },
  { id: 'F', label: 'Дата народження', kind: 'date' },
  { id: 'I', label: 'Загальний наліт', kind: 'number' },
  { id: 'L', label: 'Наліт за 2026', kind: 'number' },
];
const trainingFields = [
  { id: 'C', label: 'Військове звання', kind: 'text' },
  { id: 'D', label: 'Прізвище та ініціали', key: true, kind: 'text' },
  { id: 'E', label: 'Дата народження', kind: 'date' },
  { id: 'G', label: 'Загальний наліт', kind: 'number' },
  { id: 'H', label: 'SAAB / Наліт у 2026', kind: 'number' },
  { id: 'I', label: 'наліт у 2026 році', kind: 'number' },
];
const books = [
  book('Список.xlsx', 'БР', rosterFields, [
    { row: 5, key: 'Тестенко Іван Іванович', values: { D: 'ст. л-т', F: '01.02.1990', I: '1000', L: '40' } },
    { row: 7, key: 'Пробний Петро Петрович', values: { D: 'к-н', F: '03.04.2020', I: '500' } },
    { row: 9, key: '', vacant: true, values: {} },
  ]),
  book('Рівень.xls', 'ТрАЕ', trainingFields, [
    { row: 10, key: 'ТЕСТЕНКО І.І.', values: { C: 'ст.л-т', E: '01.02.1990', G: '1 000', H: '5', I: '30' } },
    { row: 11, key: 'ПРОБНИЙ П.П.', values: { C: 'м-р', E: '03.04.2000', G: '500' } },
    { row: 12, key: 'ПРОБНИЙ П.П.', values: {} },
    { row: 13, key: 'Самотній С.С.', values: {} },
  ], false),
];

test('спільні графи: підграфи типу «SAAB / …» не порівнюються', () => {
  const ids = linkFieldsOf(books[1].views[0].layout).map(item => item.id);
  assert.deepEqual(ids, ['rank', 'birth', 'total', 'y2026']);
  assert.equal(linkValue('rank', 'ст. л-т').norm, linkValue('rank', 'ст.л-т').norm);
  assert.equal(linkValue('total', '1 000').norm, '1000');
  assert.equal(linkValue('birth', '1.2.1990').norm, '01.02.1990');
  assert.equal(linkValue('birth', ''), null);
});

test('зв’язки: особи в кількох таблицях, розбіжності, дублі й пари файлів', () => {
  const model = linksModel(books, { now: new Date(Date.UTC(2026, 11, 5)) });
  assert.equal(model.people, 3);
  assert.deepEqual(model.linked.map(item => item.person), ['пробний п п', 'тестенко і і']);
  assert.deepEqual(model.pairs, [{ a: 'Рівень.xls', b: 'Список.xlsx', people: 2 }]);
  const brief = model.conflicts.map(item => `${item.person}|${item.field}|${item.variants.map(v => v.text).join('/')}`);
  assert.deepEqual(brief, ['пробний п п|birth|03.04.2020/03.04.2000', 'пробний п п|rank|к-н/м-р', 'тестенко і і|y2026|40/30']);
  assert.equal(model.conflicts[0].variants[0].suspect, true, '2020 рік народження — схоже на помилку');
  assert.equal(model.conflicts[0].variants[1].suspect, false);
  const entry = model.conflicts[0].variants[0].entries[0];
  assert.deepEqual([entry.fileName, entry.sheet, entry.row, entry.writable], ['Список.xlsx', 'БР', 7, true]);
  assert.equal(model.duplicates.length, 1);
  assert.equal(model.duplicates[0].entries.length, 2);
  assert.deepEqual(model.fields.map(item => `${item.id}:${item.count}`), ['birth:1', 'rank:1', 'y2026:1']);
  assert.equal(filterConflicts(model.conflicts, 'rank').length, 1);
  assert.equal(filterConflicts(model.conflicts).length, 3);
  const card = linksCard(model);
  assert.equal(card.value, '2');
  assert.equal(card.alert, true);
  assert.match(card.note, /розбіжностей 3 · з 3 осіб/);
  assert.equal(suspectBirth('01.01.2086', new Date(Date.UTC(2026, 0, 1))), true);
  assert.equal(suspectBirth('01.01.1986', new Date(Date.UTC(2026, 0, 1))), false);
  assert.deepEqual(linksModel([]).linked, []);
});

test('текстові контракти дашборда: картка «Зв’язки» й блок без innerHTML', () => {
  const ui = read('src/workspace/tables-dashboard.js');
  assert.match(ui, /from '\.\/tables-links-core\.js'/);
  assert.match(ui, /state\.links = linksModel\(books\)/);
  assert.match(ui, /id: 'ws-dash-links'/);
  assert.match(ui, /case 'links':/);
  assert.doesNotMatch(read('src/workspace/tables-links-core.js'), /invoke|document\./);
  assert.match(read('src/workspace/workspace.css'), /\.ws-dash-linkvals/);
});
