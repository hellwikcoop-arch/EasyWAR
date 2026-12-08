// easyBASE: читання теки для набору даних (easybase-data-core.js). Один прохід: книги теки через
// спільне читання readFolderBooks (tables-folder-read.js: перелік `table_repo_scan`, для кожної книги
// Excel (.xlsx і .xls) огляд і всі аркуші із записами, один кеш теки на документ разом з опитувачем
// EasyFLY) → рядки заголовка аркушів ПММ (`excel_form_check_extras`, з них рік звіту) → журнал
// внесеного по теці (`excel_form_folder_journal`). Документи Word (.doc, .docx) лише перелічуються:
// їхні форми читач не читає. Помилка одного файла лишається з цим файлом і не зупиняє інші. Файл, у
// якого ті самі «змінено» й розмір, що й минулого разу, повторно не читається: книгу дає спільний
// кеш, рядки заголовка — попереднє прочитане (`prev`); файл із помилкою читається знову, а для
// аркушів, рядки заголовка яких минулого разу не прочиталися, їх просять ще раз.
// Лише читання: нічого не записує. Перевірка — tests/easybase-load.test.mjs (несправжній api).
import { readFolderBooks } from '../tables-folder-read.js';

const JOURNAL_LIMIT = 500;
const BOOK_FORMATS = new Set(['xlsx', 'xls']);
const message = error => String(error?.message ?? error ?? 'Помилка читання');
const list = value => (Array.isArray(value) ? value : []);
const sameFile = (a, b) => Boolean(a && b) && a.name === b.name && a.modified === b.modified && a.size === b.size;

/** Файли, що змінилися між двома переліками теки: { added, removed, changed } (назви). */
export function changedFiles(prevScan, scan) {
  const before = new Map(list(prevScan).filter(file => file?.name).map(file => [file.name, file]));
  const now = new Map(list(scan).filter(file => file?.name).map(file => [file.name, file]));
  const added = [...now.keys()].filter(name => !before.has(name));
  const removed = [...before.keys()].filter(name => !now.has(name));
  const changed = [...now.keys()].filter(name => before.has(name) && !sameFile(before.get(name), now.get(name)));
  return { added, removed, changed };
}

/** Чи застарів набір даних: у переліку теки з'явився, зник чи змінився хоч один файл. */
export function stale(prevScan, scan) {
  const { added, removed, changed } = changedFiles(prevScan, scan);
  return added.length + removed.length + changed.length > 0;
}

/**
 * Прочитати теку. `api` — tablesApi(invoke) (tables-core.js) або те саме за формою; `prev` —
 * попередній результат цієї функції для тієї самої теки (рядки заголовка незмінених книг не
 * просяться вдруге; самі книги дає спільний кеш readFolderBooks).
 * `options.extras` — 'fuel' (типово: рядки заголовка лише аркушів ПММ), 'all' чи false;
 * `options.journalLimit` — скільки записів журналу (типово й щонайбільше 500);
 * `options.cache` — інший кеш теки (тести; типово спільний кеш документа).
 * → { folderId, scan, reads: [{ file, summary, views, extras, error, reused }],
 *     files, books, views, extras, errors: [{ fileName, sheet?, error }], journal, journalError }
 * — `files`/`books`/`views`/`extras`/`errors`/`journal` одразу йдуть у buildDataset.
 * `reused` — книгу взято зі спільного кешу без огляду й читання.
 */
export async function loadFolder(api, folderId, prev = null, { extras = 'fuel', journalLimit = JOURNAL_LIMIT, cache = null } = {}) {
  const shared = await readFolderBooks(api, folderId, cache ? { cache } : {});
  const scan = list(shared.scan).filter(file => file && typeof file.name === 'string');
  const bookOf = new Map(list(shared.books).map(book => [book.file?.name, book]));
  const fromCache = new Set(shared.reused);
  const previous = prev && prev.folderId === folderId ? list(prev.reads) : [];
  const reads = [];
  const askExtras = async (read, sheet) => {
    try {
      read.extras.push(await api.checkExtras(folderId, read.file.name, sheet));
    } catch (error) {
      read.extrasErrors.push({ fileName: read.file.name, sheet, error: message(error) });
    }
  };
  for (const file of scan) {
    const book = bookOf.get(file.name) ?? { file, views: [] };
    const reused = fromCache.has(file.name);
    if (!BOOK_FORMATS.has(file.format)) {
      reads.push({ file, summary: null, views: [], extras: [], error: null, reused });
      continue;
    }
    const read = { file, summary: book.summary ?? null, views: list(book.views), extras: [], extrasErrors: [], error: book.error ?? null, reused };
    // Книга з кешу, яку минулого разу вже прочитано з тим самим ключем: рядки заголовка — звідти,
    // а ті, що тоді не прочиталися, просимо ще раз.
    const old = reused ? previous.find(item => sameFile(item.file, file) && !item.error) : null;
    if (old) {
      read.extras = [...list(old.extras)];
      for (const { sheet } of list(old.extrasErrors)) await askExtras(read, sheet);
      reads.push(read);
      continue;
    }
    if (!read.error && extras) {
      for (const view of read.views) {
        const sheet = view?.layout?.sheet;
        if (typeof sheet !== 'string' || (extras !== 'all' && view.layout.kind !== 'fuel')) continue;
        await askExtras(read, sheet);
      }
    }
    reads.push(read);
  }
  let journal = [];
  let journalError = null;
  try {
    const limit = Number.isInteger(journalLimit) ? Math.min(Math.max(journalLimit, 1), JOURNAL_LIMIT) : JOURNAL_LIMIT;
    journal = list(await api.folderJournal(folderId, limit));
  } catch (error) {
    journalError = message(error);
  }
  return {
    folderId,
    scan,
    reads,
    files: scan,
    books: reads.filter(read => read.summary).map(read => ({ fileName: read.file.name, ...read.summary })),
    views: reads.flatMap(read => read.views),
    extras: reads.flatMap(read => list(read.extras)),
    errors: [
      ...reads.filter(read => read.error).map(read => ({ fileName: read.file.name, error: read.error })),
      ...reads.flatMap(read => list(read.extrasErrors)),
    ],
    journal,
    journalError,
  };
}
