// Читання теки для easyBASE (src/workspace/easybase/easybase-load.js) на несправжньому api у формі
// tablesApi: перелік → огляд і аркуші книг Excel (.xlsx і .xls) → рядки заголовка ПММ → журнал.
// Документи Word не читаються, помилка одного файла лишається з ним, незмінені файли не
// читаються вдруге (спільний кеш теки, tables-folder-read.js; тут — свіжий кеш на кожен випадок).
// Дані — вигадані.
import assert from 'node:assert/strict';
import test from 'node:test';
import { changedFiles, loadFolder, stale } from '../src/workspace/easybase/easybase-load.js';
import { buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { createFolderCache } from '../src/workspace/tables-folder-read.js';

const FOLDER = 'тека-1';
const file = (name, format, extra = {}) => ({
  name, format, size: 100, modified: '2026-12-01T08:00:00Z', writable: format === 'xlsx', readOnlyReason: format === 'xlsx' ? null : 'лише перегляд', ...extra,
});
const SCAN = [
  file('Д-02 Бойовий розрахунок.xlsx', 'xlsx'),
  file('Д-03 Рівень підготовки.xls', 'xls'),
  file('Додаток по ПММ.xlsx', 'xlsx'),
  file('Зіпсована книга.xlsx', 'xlsx'),
  file('Таблиця ГКП.doc', 'doc'),
  file('Пам’ятка.docx', 'docx'),
];

const fields = {
  roster: [{ id: 'B', label: 'Посада', kind: 'text' }, { id: 'D', label: 'Військове звання', kind: 'text' }, { id: 'E', label: 'П.І.Б.', kind: 'text', key: true }],
  training: [{ id: 'B', label: 'Військове звання', kind: 'text' }, { id: 'C', label: 'Прізвище та ініціали', kind: 'text', key: true }],
  fuel: [{ id: 'B', label: 'Військова частина', kind: 'text', key: true }, { id: 'D', label: 'Отримано, т', kind: 'number' }],
};
const BOOKS = {
  'Д-02 Бойовий розрахунок.xlsx': [
    { name: 'БР', kind: 'roster', records: 2, vacant: 1, layout: 'roster' },
    { name: 'Порожній', kind: 'roster', records: 0, vacant: 1, layout: 'roster' },
  ],
  'Д-03 Рівень підготовки.xls': [{ name: '1 ае', kind: 'training', records: 1, vacant: 0, layout: 'training' }],
  'Додаток по ПММ.xlsx': [{ name: 'Лист1', kind: 'fuel', records: 1, vacant: 0, layout: 'fuel' }, { name: 'Лист2', kind: 'unknown', records: 0, vacant: 0 }],
};
const RECORDS = {
  БР: [
    { row: 5, rows: 1, key: 'Тестенко Іван Петрович', section: ['Навчальна ланка', 'Екіпажі'], vacant: false, values: { B: 'Командир екіпажу', D: 'к-н', E: 'Тестенко Іван Петрович' } },
    { row: 6, rows: 1, key: 'Пробний Петро Іванович', section: ['Навчальна ланка', 'Екіпажі'], vacant: false, values: { B: 'Штурман', D: 'ст. л-т', E: 'Пробний Петро Іванович' } },
    { row: 7, rows: 1, key: 'вакант', section: ['Навчальна ланка', 'Екіпажі'], vacant: true, values: { B: 'Штурман', E: 'вакант' } },
  ],
  '1 ае': [{ row: 5, rows: 1, key: 'ТЕСТЕНКО І.П.', section: [], vacant: false, values: { B: 'к-н', C: 'ТЕСТЕНКО І.П.' } }],
  Лист1: [{ row: 7, rows: 1, key: 'А0001 — Аеродром Північний', section: [], vacant: false, values: { B: 'А0001', D: '12' } }],
};

function fakeApi({ scan = SCAN, journal = null, failExtras = false } = {}) {
  const calls = [];
  const api = {
    calls,
    scan: async folderId => { calls.push(['scan', folderId]); return scan.map(item => ({ ...item })); },
    inspect: async (folderId, fileName) => {
      calls.push(['inspect', fileName]);
      if (fileName === 'Зіпсована книга.xlsx') throw new Error('Книга пошкоджена');
      if (/\.docx?$/u.test(fileName)) throw new Error('Документ Word не має форм');
      const format = fileName.endsWith('.xls') ? 'xls' : 'xlsx';
      return {
        fileName, format, digest: 'd', writable: format === 'xlsx', readOnlyReason: null,
        sheets: BOOKS[fileName].map(({ name, kind, records, vacant }) => ({ name, kind, kindLabel: kind, records, vacant, editableFields: [] })),
      };
    },
    read: async (folderId, fileName, sheet) => {
      calls.push(['read', fileName, sheet]);
      const plan = BOOKS[fileName].find(item => item.name === sheet);
      return {
        fileName, digest: 'd', writable: !fileName.endsWith('.xls'), readOnlyReason: fileName.endsWith('.xls') ? 'лише перегляд' : null,
        layout: { sheet, kind: plan.kind, kindLabel: plan.kind, fields: fields[plan.layout], records: RECORDS[sheet] ?? [], notes: [] },
      };
    },
    checkExtras: async (folderId, fileName, sheet) => {
      calls.push(['checkExtras', fileName, sheet]);
      if (failExtras) throw new Error('Немає доступу');
      return { fileName, sheet, kind: 'fuel', titleLines: [{ row: 4, cells: [{ reference: 'B4', column: 2, text: 'Стан забезпечення пальним у 2026 році' }] }] };
    },
    folderJournal: async (folderId, limit) => {
      calls.push(['folderJournal', limit]);
      if (journal instanceof Error) throw journal;
      return journal ?? [{ id: 1, fileName: 'Додаток по ПММ.xlsx', sheet: 'Лист1', recordKey: 'А0001 — Аеродром Північний', cells: '["D7"]', writtenAt: '2026-12-02T09:00:00Z' }];
    },
    history: async () => { throw new Error('історія easyBASE не потрібна'); },
  };
  return api;
}
const named = (calls, kind) => calls.filter(call => call[0] === kind);
const fresh = (options = {}) => ({ ...options, cache: createFolderCache() });

test('loadFolder: книги .xlsx і .xls читаються, Word лише перелічено, помилка лишається з файлом', async () => {
  const api = fakeApi();
  const result = await loadFolder(api, FOLDER, null, fresh());
  assert.equal(result.folderId, FOLDER);
  assert.deepEqual(result.files.map(item => item.name), SCAN.map(item => item.name));
  assert.deepEqual(named(api.calls, 'inspect').map(call => call[1]),
    ['Д-02 Бойовий розрахунок.xlsx', 'Д-03 Рівень підготовки.xls', 'Додаток по ПММ.xlsx', 'Зіпсована книга.xlsx']);
  assert.ok(!api.calls.some(call => /\.docx?$/u.test(call[1] ?? '')), 'документи Word не відкриваються');
  assert.deepEqual(named(api.calls, 'read').map(call => [call[1], call[2]]), [
    ['Д-02 Бойовий розрахунок.xlsx', 'БР'], ['Д-03 Рівень підготовки.xls', '1 ае'], ['Додаток по ПММ.xlsx', 'Лист1'],
  ], 'аркуш без записів і невідомий аркуш не читаються');
  assert.deepEqual(named(api.calls, 'checkExtras').map(call => [call[1], call[2]]), [['Додаток по ПММ.xlsx', 'Лист1']], 'заголовок — лише аркушів ПММ');
  assert.deepEqual(named(api.calls, 'folderJournal'), [['folderJournal', 500]]);
  assert.deepEqual(result.errors, [{ fileName: 'Зіпсована книга.xlsx', error: 'Книга пошкоджена' }]);
  assert.equal(result.views.length, 3);
  assert.deepEqual(result.books.map(book => book.fileName), ['Д-02 Бойовий розрахунок.xlsx', 'Д-03 Рівень підготовки.xls', 'Додаток по ПММ.xlsx']);
  assert.equal(result.extras.length, 1);
  assert.equal(result.journal.length, 1);
  assert.equal(result.journalError, null);
  const doc = result.reads.find(read => read.file.name === 'Таблиця ГКП.doc');
  assert.deepEqual([doc.summary, doc.views, doc.error], [null, [], null]);
  assert.ok(result.reads.every(read => read.reused === false));
});

test('loadFolder → buildDataset: прочитане одразу стає набором даних', async () => {
  const result = await loadFolder(fakeApi(), FOLDER, null, fresh());
  const data = buildDataset(result, { today: '2026-12-07' });
  assert.equal(data.people.length, 2);
  assert.equal(data.positions.length, 3);
  assert.equal(data.f21[0].match, 'name');
  assert.equal(data.fuel[0].period, '2026', 'рік — із рядка заголовка аркуша ПММ');
  assert.equal(data.journal.length, 1);
  const states = Object.fromEntries(data.files.map(item => [item.name, [item.state, item.error]]));
  assert.deepEqual(states, {
    'Д-02 Бойовий розрахунок.xlsx': ['Внесення даних', null],
    'Д-03 Рівень підготовки.xls': ['Лише перегляд', null],
    'Додаток по ПММ.xlsx': ['Внесення даних', null],
    'Зіпсована книга.xlsx': ['Внесення даних', 'Книга пошкоджена'],
    'Пам’ятка.docx': ['Документ Word', null],
    'Таблиця ГКП.doc': ['Word 97–2003 не читається', null],
  });
  assert.match(data.gaps.find(gap => gap.id === 'gkp').text, /^Таблиця «Таблиця ГКП\.doc» — документ Word 97–2003\./u);
});

test('loadFolder: незмінені файли беруться з кешу й попереднього читання, змінений і зіпсований — читаються знову', async () => {
  // Кеш, наповнений першим читанням; кожна гілка нижче починає з власного такого кешу.
  const primed = async () => {
    const options = fresh();
    const first = await loadFolder(fakeApi(), FOLDER, null, options);
    return { options, first };
  };
  const { options, first } = await primed();
  const same = fakeApi();
  const again = await loadFolder(same, FOLDER, first, options);
  assert.deepEqual(named(same.calls, 'inspect').map(call => call[1]), ['Зіпсована книга.xlsx'], 'файл із помилкою читається знову');
  assert.equal(named(same.calls, 'read').length, 0);
  assert.equal(named(same.calls, 'checkExtras').length, 0);
  assert.deepEqual(named(same.calls, 'folderJournal').length, 1, 'журнал щоразу свіжий');
  assert.deepEqual(again.views, first.views);
  assert.deepEqual(again.reads.filter(read => read.reused).map(read => read.file.name),
    ['Д-02 Бойовий розрахунок.xlsx', 'Д-03 Рівень підготовки.xls', 'Додаток по ПММ.xlsx', 'Таблиця ГКП.doc', 'Пам’ятка.docx']);

  const changedScan = SCAN.map(item => (item.name === 'Додаток по ПММ.xlsx' ? { ...item, modified: '2026-12-05T10:00:00Z' } : item));
  const one = await primed();
  const changed = fakeApi({ scan: changedScan });
  await loadFolder(changed, FOLDER, one.first, one.options);
  assert.deepEqual(named(changed.calls, 'inspect').map(call => call[1]), ['Додаток по ПММ.xlsx', 'Зіпсована книга.xlsx']);
  assert.deepEqual(named(changed.calls, 'checkExtras').map(call => call[1]), ['Додаток по ПММ.xlsx'], 'змінена книга ПММ — і її рядки заголовка');
  const two = await primed();
  const resized = fakeApi({ scan: SCAN.map(item => (item.name === 'Д-02 Бойовий розрахунок.xlsx' ? { ...item, size: 101 } : item)) });
  await loadFolder(resized, FOLDER, two.first, two.options);
  assert.deepEqual(named(resized.calls, 'inspect').map(call => call[1]), ['Д-02 Бойовий розрахунок.xlsx', 'Зіпсована книга.xlsx']);
  const other = fakeApi();
  await loadFolder(other, 'тека-2', again, options);
  assert.equal(named(other.calls, 'inspect').length, 4, 'читання іншої теки повторно не використовується');
});

test('loadFolder: помилки журналу й рядків заголовка не зупиняють читання', async () => {
  const api = fakeApi({ journal: new Error('Журнал недоступний'), failExtras: true });
  const result = await loadFolder(api, FOLDER, null, fresh({ journalLimit: 1000 }));
  assert.deepEqual(named(api.calls, 'folderJournal'), [['folderJournal', 500]], 'не більше 500 записів');
  assert.deepEqual(result.journal, []);
  assert.equal(result.journalError, 'Журнал недоступний');
  assert.ok(result.errors.some(error => error.fileName === 'Додаток по ПММ.xlsx' && error.sheet === 'Лист1' && error.error === 'Немає доступу'));
  assert.equal(result.views.length, 3);
  const none = fakeApi();
  await loadFolder(none, FOLDER, null, fresh({ extras: false, journalLimit: 20 }));
  assert.equal(named(none.calls, 'checkExtras').length, 0);
  assert.deepEqual(named(none.calls, 'folderJournal'), [['folderJournal', 20]]);
  const all = fakeApi();
  await loadFolder(all, FOLDER, null, fresh({ extras: 'all' }));
  assert.equal(named(all.calls, 'checkExtras').length, 3);
});

test('loadFolder: рядки заголовка, які минулого разу не прочиталися, просять знову (книгу не перечитують)', async () => {
  const options = fresh();
  const first = await loadFolder(fakeApi({ failExtras: true }), FOLDER, null, options);
  assert.equal(first.extras.length, 0);
  assert.ok(first.errors.some(error => error.sheet === 'Лист1' && error.error === 'Немає доступу'));
  const retry = fakeApi();
  const again = await loadFolder(retry, FOLDER, first, options);
  assert.deepEqual(named(retry.calls, 'checkExtras').map(call => [call[1], call[2]]), [['Додаток по ПММ.xlsx', 'Лист1']], 'лише аркуш, що не прочитався');
  assert.deepEqual(named(retry.calls, 'inspect').map(call => call[1]), ['Зіпсована книга.xlsx'], 'незмінену книгу не перечитано');
  assert.equal(named(retry.calls, 'read').length, 0);
  assert.equal(again.extras.length, 1);
  assert.deepEqual(again.errors, [{ fileName: 'Зіпсована книга.xlsx', error: 'Книга пошкоджена' }], 'стара помилка не лишається');
  assert.equal(again.reads.find(read => read.file.name === 'Додаток по ПММ.xlsx').reused, true);
  assert.equal(buildDataset(again, { today: '2026-12-07' }).fuel[0].period, '2026', 'рік звіту — з рядка заголовка');
  const still = fakeApi({ failExtras: true });
  const third = await loadFolder(still, FOLDER, first, options);
  assert.equal(named(still.calls, 'checkExtras').length, 1);
  assert.equal(third.errors.filter(error => error.sheet === 'Лист1').length, 1, 'помилка одна, не подвоєна');
  const quiet = fakeApi();
  await loadFolder(quiet, FOLDER, again, options);
  assert.equal(named(quiet.calls, 'checkExtras').length, 0, 'прочитані рядки заголовка не просять удруге');
});

test('stale і changedFiles: додано, прибрано, змінено (час чи розмір)', () => {
  assert.equal(stale(SCAN, SCAN.map(item => ({ ...item }))), false);
  const next = [
    ...SCAN.filter(item => item.name !== 'Пам’ятка.docx').map(item => (item.name === 'Додаток по ПММ.xlsx' ? { ...item, size: 200 } : item)),
    file('Нова книга.xlsx', 'xlsx'),
  ];
  assert.equal(stale(SCAN, next), true);
  assert.deepEqual(changedFiles(SCAN, next), { added: ['Нова книга.xlsx'], removed: ['Пам’ятка.docx'], changed: ['Додаток по ПММ.xlsx'] });
  assert.deepEqual(changedFiles(null, [file('А.xlsx', 'xlsx')]), { added: ['А.xlsx'], removed: [], changed: [] });
  assert.equal(stale([], []), false);
});
