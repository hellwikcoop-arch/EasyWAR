// Спільне читання теки «Таблиць» (src/workspace/tables-folder-read.js) на несправжньому api у формі
// tablesApi: незмінений перелік не оглядає й не читає книги вдруге, змінений файл перечитується сам,
// помилка лишається з файлом, опитувач EasyFLY і easyBASE ділять один кеш. Дані — вигадані.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  createFolderCache, fileStamp, forgetFolder, forgetFolderFile, readFolderBooks,
} from '../src/workspace/tables-folder-read.js';
import { loadFolder } from '../src/workspace/easybase/easybase-load.js';
import { sortRepoFiles } from '../src/workspace/tables-core.js';

const FOLDER = 'folder-0001';
const file = (name, format, extra = {}) => ({
  name, format, size: 100, modified: '2026-12-01T08:00:00Z', writable: format === 'xlsx', readOnlyReason: format === 'xlsx' ? null : 'лише перегляд', ...extra,
});
const SCAN = [
  file('Б-книга.xlsx', 'xlsx'),
  file('А-книга.xls', 'xls'),
  file('Зіпсована.xlsx', 'xlsx'),
  file('Пам’ятка.docx', 'docx'),
];

function fakeApi({ scan = SCAN, broken = ['Зіпсована.xlsx'], gate = null } = {}) {
  const calls = [];
  return {
    calls,
    scan: async folderId => { calls.push(['scan', folderId]); return scan.map(item => ({ ...item })); },
    inspect: async (folderId, fileName) => {
      calls.push(['inspect', fileName]);
      if (gate) await gate(fileName);
      if (broken.includes(fileName)) throw new Error('Книга пошкоджена');
      return { fileName, sheets: [{ name: 'Лист1', records: 1 }, { name: 'Порожній', records: 0 }] };
    },
    read: async (folderId, fileName, sheet) => {
      calls.push(['read', fileName, sheet]);
      return { fileName, writable: !fileName.endsWith('.xls'), layout: { sheet, kind: 'roster', fields: [], records: [{ row: 5, key: `${fileName}·${calls.length}`, values: {} }] } };
    },
    history: async () => { throw new Error('історія не потрібна'); },
    checkExtras: async (folderId, fileName, sheet) => { calls.push(['checkExtras', fileName, sheet]); return { fileName, sheet, titleLines: [] }; },
    folderJournal: async () => { calls.push(['folderJournal']); return []; },
  };
}
const named = (calls, kind) => calls.filter(call => call[0] === kind).map(call => call[1]);

test('fileStamp: «змінено», розмір і внесення; без часу зміни — порожній', () => {
  assert.equal(fileStamp(file('а.xlsx', 'xlsx')), '2026-12-01T08:00:00Z|100|w');
  assert.equal(fileStamp(file('а.xls', 'xls')), '2026-12-01T08:00:00Z|100|r');
  assert.equal(fileStamp({ name: 'а.xlsx', modified: null, size: 1 }), '');
  assert.equal(fileStamp(null), '');
});

test('readFolderBooks: другий прохід з тим самим переліком не оглядає й не читає книги', async () => {
  const cache = createFolderCache();
  const first = fakeApi();
  const one = await readFolderBooks(first, FOLDER, { cache });
  assert.deepEqual(named(first.calls, 'inspect'), ['Б-книга.xlsx', 'А-книга.xls', 'Зіпсована.xlsx'], 'Word не оглядається');
  assert.deepEqual(named(first.calls, 'read'), ['Б-книга.xlsx', 'А-книга.xls'], 'аркуш без записів не читається');
  assert.deepEqual(one.read, ['Б-книга.xlsx', 'А-книга.xls', 'Зіпсована.xlsx']);
  assert.deepEqual(one.reused, []);
  assert.deepEqual(one.books.map(book => book.file.name), SCAN.map(item => item.name), 'порядок — як у переліку');
  assert.ok(one.books.every(book => !('history' in book)), 'історія файла не читається');

  const second = fakeApi();
  const two = await readFolderBooks(second, FOLDER, { cache });
  assert.deepEqual(named(second.calls, 'scan'), [FOLDER], 'перелік — щоразу');
  assert.deepEqual(named(second.calls, 'inspect'), ['Зіпсована.xlsx'], 'лише файл із помилкою');
  assert.deepEqual(named(second.calls, 'read'), []);
  assert.deepEqual(two.reused, ['Б-книга.xlsx', 'А-книга.xls', 'Пам’ятка.docx']);
  const views = books => books.filter(book => !book.error).map(book => book.views);
  assert.deepEqual(views(two.books), views(one.books));
  assert.notEqual(two.books[0].file, one.books[0].file, 'файл книги — з нового переліку');
});

test('readFolderBooks: змінений «змінено», розмір чи внесення — перечитується лише цей файл', async () => {
  for (const change of [{ modified: '2026-12-05T10:00:00Z' }, { size: 101 }, { writable: false, readOnlyReason: 'відкрито деінде' }]) {
    const cache = createFolderCache();
    await readFolderBooks(fakeApi(), FOLDER, { cache });
    const api = fakeApi({ scan: SCAN.map(item => (item.name === 'Б-книга.xlsx' ? { ...item, ...change } : item)) });
    const result = await readFolderBooks(api, FOLDER, { cache });
    assert.deepEqual(named(api.calls, 'inspect'), ['Б-книга.xlsx', 'Зіпсована.xlsx'], JSON.stringify(change));
    assert.deepEqual(named(api.calls, 'read'), ['Б-книга.xlsx']);
    assert.deepEqual(result.reused, ['А-книга.xls', 'Пам’ятка.docx']);
  }
});

test('readFolderBooks: файл без часу зміни читається щоразу; прибраний файл випадає з кешу', async () => {
  const cache = createFolderCache();
  const scan = SCAN.map(item => (item.name === 'А-книга.xls' ? { ...item, modified: null } : item));
  await readFolderBooks(fakeApi({ scan }), FOLDER, { cache });
  const again = fakeApi({ scan });
  await readFolderBooks(again, FOLDER, { cache });
  assert.deepEqual(named(again.calls, 'inspect'), ['А-книга.xls', 'Зіпсована.xlsx']);
  const without = fakeApi({ scan: SCAN.filter(item => item.name !== 'Б-книга.xlsx') });
  await readFolderBooks(without, FOLDER, { cache });
  const back = fakeApi();
  await readFolderBooks(back, FOLDER, { cache });
  assert.ok(named(back.calls, 'inspect').includes('Б-книга.xlsx'), 'повернутий файл читається знову');
});

test('readFolderBooks: помилка лишається з файлом і не кешується', async () => {
  const cache = createFolderCache();
  const api = fakeApi();
  const result = await readFolderBooks(api, FOLDER, { cache });
  const broken = result.books.find(book => book.file.name === 'Зіпсована.xlsx');
  assert.deepEqual([broken.error, broken.views], ['Книга пошкоджена', []]);
  assert.ok(result.books.filter(book => book.file.name !== 'Зіпсована.xlsx').every(book => !book.error), 'інші файли прочитано');
  const fixed = fakeApi({ broken: [] });
  const next = await readFolderBooks(fixed, FOLDER, { cache });
  assert.deepEqual(named(fixed.calls, 'inspect'), ['Зіпсована.xlsx']);
  assert.equal(next.books.find(book => book.file.name === 'Зіпсована.xlsx').error, undefined);
  const quiet = fakeApi({ broken: [] });
  await readFolderBooks(quiet, FOLDER, { cache });
  assert.deepEqual(named(quiet.calls, 'inspect'), [], 'виправлений файл тепер у кеші');
});

test('readFolderBooks: різні теки — різні записи кешу; forgetFolder і forgetFolderFile', async () => {
  const cache = createFolderCache();
  await readFolderBooks(fakeApi(), FOLDER, { cache });
  const other = fakeApi();
  await readFolderBooks(other, 'folder-0002', { cache });
  assert.equal(named(other.calls, 'inspect').length, 3);
  forgetFolderFile(FOLDER, 'Б-книга.xlsx', { cache });
  const afterWrite = fakeApi();
  await readFolderBooks(afterWrite, FOLDER, { cache });
  assert.deepEqual(named(afterWrite.calls, 'inspect'), ['Б-книга.xlsx', 'Зіпсована.xlsx'], 'після власного запису — свіжий вміст, навіть із тим самим ключем');
  forgetFolder(FOLDER, { cache });
  const removed = fakeApi();
  await readFolderBooks(removed, FOLDER, { cache });
  assert.equal(named(removed.calls, 'inspect').length, 3, 'прибрану теку читаємо з нуля');
  forgetFolderFile('немає-такої', 'а.xlsx', { cache });
});

test('readFolderBooks: читання однієї теки йдуть по черзі; файл, забутий під час читання, не лишається в кеші', async () => {
  const cache = createFolderCache();
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const slow = fakeApi({ gate: async fileName => { if (fileName === 'Зіпсована.xlsx') await wait; } });
  const firstRun = readFolderBooks(slow, FOLDER, { cache });
  const fast = fakeApi();
  const secondRun = readFolderBooks(fast, FOLDER, { cache });
  await new Promise(resolve => setImmediate(resolve));
  forgetFolderFile(FOLDER, 'Б-книга.xlsx', { cache }); // запис у файл, поки перше читання ще йде
  assert.deepEqual(fast.calls, [], 'друге читання чекає на перше');
  release();
  await firstRun;
  await secondRun;
  assert.deepEqual(named(fast.calls, 'inspect'), ['Б-книга.xlsx', 'Зіпсована.xlsx'], 'забутий файл перечитано, решта — з кешу');
});

test('опитувач EasyFLY і easyBASE ділять один кеш', async () => {
  const cache = createFolderCache();
  // Опитувач: впорядкований перелік (sortRepoFiles), лише книги.
  const poller = fakeApi();
  const polled = await readFolderBooks(poller, FOLDER, { cache, sort: sortRepoFiles });
  assert.deepEqual(polled.books.map(book => book.file.name), sortRepoFiles(SCAN).map(item => item.name));
  // easyBASE після опитувача: книги не оглядаються й не читаються вдруге.
  const loader = fakeApi();
  const loaded = await loadFolder(loader, FOLDER, null, { cache });
  assert.deepEqual(named(loader.calls, 'inspect'), ['Зіпсована.xlsx']);
  assert.deepEqual(named(loader.calls, 'read'), []);
  assert.deepEqual(loaded.reads.filter(read => read.reused).map(read => read.file.name), ['Б-книга.xlsx', 'А-книга.xls', 'Пам’ятка.docx']);
  // І навпаки: опитувач після easyBASE.
  const fresh = createFolderCache();
  await loadFolder(fakeApi(), FOLDER, null, { cache: fresh });
  const after = fakeApi();
  await readFolderBooks(after, FOLDER, { cache: fresh, sort: sortRepoFiles });
  assert.deepEqual(named(after.calls, 'inspect'), ['Зіпсована.xlsx']);
});

test('текстові контракти: опитувач і easyBASE читають через readFolderBooks, запис забуває файл', async () => {
  const tables = await readFile(new URL('../src/workspace/tables.js', import.meta.url), 'utf8');
  // Дашборд теки — модулі easyBASE (P4): вкладка більше не читає книги давнім loadDashboardBooks.
  assert.match(tables, /import \{ forgetFolder, forgetFolderFile, readFolderBooks \} from '\.\/tables-folder-read\.js';/);
  assert.doesNotMatch(tables, /loadDashboardBooks/);
  const poll = tables.slice(tables.indexOf('async function pollEasyfly('), tables.indexOf('function startEasyfly('));
  assert.equal((poll.match(/readFolderBooks\(api, folderId, \{ sort: sortRepoFiles \}\)/g) ?? []).length, 2);
  assert.doesNotMatch(poll, /loadDashboardBooks/);
  assert.match(poll, /await api\.write\(folderId, write\.fileName, write\.request\);\n\s*forgetFolderFile\(folderId, write\.fileName\);/);
  assert.equal((tables.match(/api\.write\(state\.folderId, state\.file\.name/g) ?? []).length, 3);
  assert.equal((tables.match(/forgetFolderFile\(state\.folderId, state\.file\.name\)/g) ?? []).length, 3, 'кожен запис вкладки «Файли» забуває файл');
  const load = await readFile(new URL('../src/workspace/easybase/easybase-load.js', import.meta.url), 'utf8');
  assert.match(load, /import \{ readFolderBooks \} from '\.\.\/tables-folder-read\.js';/);
  assert.doesNotMatch(load, /loadDashboardBooks\(/);
  const core = await readFile(new URL('../src/workspace/tables-dashboard-core.js', import.meta.url), 'utf8');
  assert.match(core, /export \{ loadDashboardBooks \} from '\.\/tables-folder-read\.js';/, 'повторний експорт до P9');
  const self = await readFile(new URL('../src/workspace/tables-folder-read.js', import.meta.url), 'utf8');
  assert.doesNotMatch(self, /^import /m, 'без залежностей');
  assert.doesNotMatch(self, /\.write\(|fetch\(|localStorage/);
});
