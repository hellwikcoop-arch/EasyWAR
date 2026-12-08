// Спільне читання теки «Таблиць»: перелік файлів (`table_repo_scan`) → для кожної книги Excel
// (.xlsx і .xls) огляд і всі аркуші із записами. Один кеш на теку в межах документа (вікна): ключ
// файла — його «змінено», розмір і можливість внесення з переліку. Файл, ключ якого не змінився,
// повторно не оглядається й не читається; змінений — читається знову; файл із помилкою не
// кешується, і помилка лишається з цим файлом. Кешем разом користуються опитувач EasyFLY
// (tables.js) і easyBASE (easybase/easybase-load.js), тож вони не читають ту саму теку двічі.
// Прочитані книги спільні: викликачі їх не змінюють. Після власного запису у файл його ключ
// забувають (forgetFolderFile), щоб наступне читання взяло свіжий вміст, навіть коли запис
// уклався в ту саму секунду. Лише читання: нічого не записує й не надсилає.
// Перевірка — tests/tables-folder-read.test.mjs (несправжній api).

const BOOK_FORMATS = new Set(['xlsx', 'xls']);
const message = error => String(error?.message ?? error ?? 'Помилка читання');

/** Ключ незмінності файла з переліку; без часу зміни — порожній (такий файл щоразу читається знову). */
export function fileStamp(file) {
  if (!file?.modified) return '';
  return `${file.modified}|${file.size ?? ''}|${file.writable ? 'w' : 'r'}`;
}

/** Окремий кеш (для тестів і для іншого документа); типово всі читання документа ділять один. */
export function createFolderCache() {
  return { folders: new Map() };
}

const documentCache = createFolderCache();

function folderEntry(cache, folderId) {
  let folder = cache.folders.get(folderId);
  if (!folder) {
    folder = { files: new Map(), stale: new Set(), chain: Promise.resolve() };
    cache.folders.set(folderId, folder);
  }
  return folder;
}

/**
 * Прочитати одну книгу: огляд, аркуші із записами й (на прохання) історію.
 * → { file, summary, views, history? } або { file, views: [], error }; не книга Excel — { file, views: [] }.
 */
export async function readBook(api, folderId, file, { history = false } = {}) {
  if (!BOOK_FORMATS.has(file?.format)) return { file, views: [] };
  try {
    const summary = await api.inspect(folderId, file.name);
    const views = [];
    for (const sheet of summary?.sheets ?? []) {
      if (!sheet.records) continue;
      views.push(await api.read(folderId, file.name, sheet.name));
    }
    if (!history) return { file, summary, views };
    const past = file.writable ? await api.history(folderId, file.name).catch(() => null) : null;
    return { file, summary, views, history: past };
  } catch (error) {
    return { file, views: [], error: message(error) };
  }
}

/**
 * Книги теки для сьогоднішнього дашборда «Таблиць» (з історією, без кешу): `files` — уже
 * впорядкований перелік. Повертає книги в тому самому порядку.
 */
export async function loadDashboardBooks(api, folderId, files) {
  const books = [];
  for (const file of files ?? []) books.push(await readBook(api, folderId, file, { history: true }));
  return books;
}

async function readNow(api, folderId, folder, sort) {
  folder.stale.clear();
  const scan = await api.scan(folderId);
  const files = (typeof sort === 'function' ? sort(scan) : scan) ?? [];
  const keep = new Map();
  const books = [];
  const read = [];
  const reused = [];
  for (const file of files) {
    if (!file || typeof file.name !== 'string') continue;
    const stamp = fileStamp(file);
    const hit = stamp ? folder.files.get(file.name) : null;
    if (hit && hit.stamp === stamp) {
      keep.set(file.name, hit);
      books.push({ ...hit.book, file });
      reused.push(file.name);
      continue;
    }
    const book = await readBook(api, folderId, file);
    if (BOOK_FORMATS.has(file.format)) read.push(file.name);
    if (!book.error && stamp) keep.set(file.name, { stamp, book });
    books.push(book);
  }
  // Файл, забутий під час цього читання (власний запис), не лишається в кеші зі старим ключем.
  for (const name of folder.stale) keep.delete(name);
  folder.stale.clear();
  folder.files = keep;
  return { folderId, scan, books, read, reused };
}

/**
 * Прочитати теку через спільний кеш. `api` — tablesApi(invoke) (tables-core.js) або те саме за
 * формою (scan, inspect, read). `options.sort` — впорядкування переліку (опитувач EasyFLY бере
 * sortRepoFiles), `options.cache` — інший кеш (тести). Читання однієї теки йдуть по черзі.
 * → { folderId, scan, books: [{ file, summary, views } | { file, views: [], error }],
 *     read: [назви, що оглядалися], reused: [назви, взяті з кешу] }.
 */
export function readFolderBooks(api, folderId, { cache = documentCache, sort = null } = {}) {
  const folder = folderEntry(cache, folderId);
  const run = folder.chain.then(() => readNow(api, folderId, folder, sort));
  folder.chain = run.catch(() => {});
  return run;
}

/** Забути кеш теки (тека прибрана з репозиторію). */
export function forgetFolder(folderId, { cache = documentCache } = {}) {
  cache.folders.delete(folderId);
}

/** Забути один файл теки (після власного запису): наступне читання огляне його знову. */
export function forgetFolderFile(folderId, fileName, { cache = documentCache } = {}) {
  const folder = cache.folders.get(folderId);
  if (!folder) return;
  folder.files.delete(fileName);
  folder.stale.add(fileName);
}
