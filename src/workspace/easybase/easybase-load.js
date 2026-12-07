// easyBASE: читання теки для набору даних (easybase-data-core.js). Один прохід: перелік файлів
// (`table_repo_scan`) → для кожної книги Excel (.xlsx і .xls) огляд і всі аркуші із записами через
// наявний `loadDashboardBooks` (tables-dashboard-core.js) → рядки заголовка аркушів ПММ
// (`excel_form_check_extras`, з них рік звіту) → журнал внесеного по теці (`excel_form_folder_journal`).
// Документи Word (.doc, .docx) лише перелічуються: їхні форми читач не читає. Помилка одного файла
// лишається з цим файлом і не зупиняє інші. Файл, у якого ті самі «змінено» й розмір, що й
// минулого разу, повторно не читається: береться попереднє прочитане; файл із помилкою читається
// знову, а для аркушів, рядки заголовка яких минулого разу не прочиталися, їх просять ще раз.
// Лише читання: нічого не записує. Перевірка — tests/easybase-load.test.mjs (несправжній api).
import { loadDashboardBooks } from '../tables-dashboard-core.js';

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
 * попередній результат цієї функції для тієї самої теки (незмінені файли не читаються вдруге).
 * `options.extras` — 'fuel' (типово: рядки заголовка лише аркушів ПММ), 'all' чи false;
 * `options.journalLimit` — скільки записів журналу (типово й щонайбільше 500).
 * → { folderId, scan, reads: [{ file, summary, views, extras, error, reused }],
 *     files, books, views, extras, errors: [{ fileName, sheet?, error }], journal, journalError }
 * — `files`/`books`/`views`/`extras`/`errors`/`journal` одразу йдуть у buildDataset.
 */
export async function loadFolder(api, folderId, prev = null, { extras = 'fuel', journalLimit = JOURNAL_LIMIT } = {}) {
  const scan = list(await api.scan(folderId)).filter(file => file && typeof file.name === 'string');
  const previous = prev && prev.folderId === folderId ? list(prev.reads) : [];
  // Історія файла easyBASE не потрібна: loadDashboardBooks отримує api без неї.
  const reader = {
    inspect: (...args) => api.inspect(...args),
    read: (...args) => api.read(...args),
    history: async () => null,
  };
  const reads = [];
  const askExtras = async (read, sheet) => {
    try {
      read.extras.push(await api.checkExtras(folderId, read.file.name, sheet));
    } catch (error) {
      read.extrasErrors.push({ fileName: read.file.name, sheet, error: message(error) });
    }
  };
  for (const file of scan) {
    const old = previous.find(item => sameFile(item.file, file) && !item.error);
    if (old) {
      const failed = list(old.extrasErrors);
      const read = { ...old, file, extras: [...list(old.extras)], extrasErrors: [], reused: true };
      for (const { sheet } of failed) await askExtras(read, sheet);
      reads.push(read);
      continue;
    }
    if (!BOOK_FORMATS.has(file.format)) {
      reads.push({ file, summary: null, views: [], extras: [], error: null, reused: false });
      continue;
    }
    const [book] = await loadDashboardBooks(reader, folderId, [file]);
    const read = { file, summary: book?.summary ?? null, views: list(book?.views), extras: [], extrasErrors: [], error: book?.error ?? null, reused: false };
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
