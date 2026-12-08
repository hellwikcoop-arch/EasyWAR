// EasyFLY → колектив, частини 2б і 2в (рішення власника 05.12.2026, AGENTS.md): що з оновлень пілотів
// і куди вносять «Таблиці» одержувача; які клітинки таблиць засновника змінилися (шлються вгору). Чиста логіка без DOM і без мережі: вхід — рядки
// `collective_share_inbox` і книги теки (loadDashboardBooks), вихід — батчі `excel_form_write`
// з expectedDigest, рядки `Журнал оновлень.xlsx` і нова позначка «вже внесено» для профілю.
// Нових граф не додаємо: немає графи — рядок журналу «не внесено». Перевірка —
// tests/workspace-tables-easyfly.test.mjs (лише синтетичні ПІБ).
import { roleColumns } from './tables-people-core.js';
import { personKey } from './tables-dashboard-core.js';
import { personIdentity, sameName } from './person-identity-core.js';

// sameName живе разом з рештою правил «хто є хто» (person-identity-core.js); тут лишається експорт.
export { sameName };

/** Ключ профілю: що вже внесено (пара «людина + що» → час рядка) і коли людина оновлювалась. */
export const APPLIED_KEY = 'tables.easyfly.applied';
/** Повтор опитування, поки вкладка відкрита й вікно видиме. */
export const POLL_MS = 5 * 60_000;

export const RESULT_WRITTEN = 'внесено';
export const RESULT_NO_PERSON = 'не внесено — людини немає в таблицях';
export const RESULT_AMBIGUOUS = 'не внесено — кілька збігів';
export const RESULT_NO_COLUMN = 'не внесено — немає графи';
export const RESULT_READ_ONLY = 'не внесено — файл лише для перегляду';
export const RESULT_EMPTY = 'не внесено — порожнє значення';
export const RESULT_LOCKED = 'не внесено — графа з формулою чи захищена';
export const RESULT_OTHER_SENDER = 'не внесено — дані цієї людини вже надходять від іншого учасника';
/** Не більше рядків в одному записі аркуша (як BATCH_LIMIT у Rust); решта — наступного разу. */
export const WRITE_BATCH_LIMIT = 200;
/** Час відправника з майбутнього (збитий годинник) обрізається до «зараз + 5 хв». */
const CLOCK_SKEW_S = 300;

const DATE = /\d{1,2}\.\d{1,2}\.\d{2,4}/;
const CLOCK = /^\d{1,6}:[0-5]\d$/;
const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const pad = value => String(value).padStart(2, '0');

/** Графа таблиці для показника EasyFLY: 'medical' | 'total' | null (графи немає — не вносимо). */
export function updateTargets(what) {
  const label = text(what).toLocaleLowerCase('uk');
  if (label === 'влк: пройдено') return 'medical';
  if (label === 'наліт загальний') return 'total';
  return null;
}

/** Префікс «що» для зміни клітинки з таблиць ескадрильї (2в): «Графа: Посада». */
export const CELL_PREFIX = 'Графа: ';
/** Ключ профілю: знімок клітинок теки { [id теки]: { format: 2, rev, cells: { [файл|аркуш|людина|графа]: значення }, spans } } (див. BASELINE_FORMAT). */
export const CELL_BASELINE_KEY = 'tables.easyfly.cell-baseline';
/** Не більше змін клітинок за одне опитування (як MAX_SHARE_CHANGES у Rust); решта — наступного разу. */
export const MAX_CELL_CHANGES = 200;
const MAX_CELL_CHARS = 200;
const labelKey = label => text(label).toLocaleLowerCase('uk');
// Клітинка знімка — це конкретна клітинка: файл, аркуш, людина, графа. Інакше додавання чи
// перейменування файла, де та сама людина має іншу клітинку, виглядало б як «зміна».
const cellKey = (fileName, sheet, person, label) => [fileName, sheet, person, labelKey(label)].join('|');
const bookFileName = (book, view) => book?.file?.name ?? view?.fileName ?? '';

/** Назва графи зі «що» зміни клітинки (у нижньому регістрі) або '' для показників EasyFLY. */
export function cellLabel(what) {
  const value = text(what);
  return value.startsWith(CELL_PREFIX) ? labelKey(value.slice(CELL_PREFIX.length)) : '';
}

/** Формат знімка клітинок у профілі: { format: 2, rev, cells, spans } (плоский словник — формат 1). */
export const BASELINE_FORMAT = 2;

/**
 * Ревізія читача, якою прочитано книги теки: найнижча `readerRevision` макетів прочитаних аркушів
 * (src-tauri/src/excel_forms, READER_REVISION). Макет без неї — 1 (читач до появи ревізій); немає
 * жодного макета — теж 1.
 */
export function readerRevisionOf(books) {
  let rev = Infinity;
  for (const book of books ?? []) {
    for (const view of book?.views ?? []) {
      const value = Number(view?.layout?.readerRevision);
      rev = Math.min(rev, Number.isInteger(value) && value > 0 ? value : 1);
    }
  }
  return Number.isFinite(rev) ? rev : 1;
}

// Ключ «осіб на аркуші»: файл, аркуш, людина — спільний початок ключів усіх її клітинок.
const spanKey = (fileName, sheet, person) => [fileName, sheet, person].join('|');

// Один прохід по теці: клітинки (перший запис людини на аркуші перемагає) і «підпис розмаху»
// кожної людини на аркуші: «<рядків першого запису>×<кількість записів>». Підпис змінюється, коли
// запис став на інші рядки (читач виправили чи користувач об'єднав чи розʼєднав клітинки), коли в
// людини з'явився чи зник запис або першим став інший.
function scanTables(books) {
  const cells = {};
  const spans = {};
  for (const book of books ?? []) {
    for (const view of book?.views ?? []) {
      const layout = view?.layout;
      if (!layout?.records?.length || layout.kind === 'fuel') continue;
      const fields = (layout.fields ?? []).filter(field => !field.key && labelKey(field.label));
      const rankId = roleColumns(layout.fields ?? []).rank;
      const fileName = bookFileName(book, view);
      const first = new Map();
      const count = new Map();
      for (const record of layout.records) {
        if (record.vacant) continue;
        const person = personKey(record.key);
        if (!person) continue;
        count.set(person, (count.get(person) ?? 0) + 1);
        if (!first.has(person)) first.set(person, record);
      }
      for (const [person, record] of first) {
        const span = spanKey(fileName, layout.sheet, person);
        if (span in spans) continue;
        spans[span] = `${Math.max(1, Number(record.rows) || 1)}×${count.get(person)}`;
        const rank = rankId ? text(record.values?.[rankId]) : '';
        for (const field of fields) {
          const key = cellKey(fileName, layout.sheet, person, field.label);
          if (key in cells) continue;
          cells[key] = {
            person, span, who: text(record.key), rank, label: text(field.label),
            value: text(record.values?.[field.id]).slice(0, MAX_CELL_CHARS),
          };
        }
      }
    }
  }
  return { cells, spans };
}

/**
 * Знімок клітинок теки: кожна графа кожної людини (крім ключової й вакантних рядків).
 * → { [файл|аркуш|людина|графа]: { person, span, who, rank, label, value } }; у межах аркуша перший
 * запис людини перемагає.
 */
export function tableCellSnapshot(books) {
  return scanTables(books).cells;
}

/** Підписи розмаху людей на аркушах: { [файл|аркуш|людина]: 'рядків×записів' }. */
export function tableSpanSnapshot(books) {
  return scanTables(books).spans;
}

// Знімок у профілі формату 2 (і лише він) придатний для порівняння; все інше — старий плоский
// словник чи зіпсоване значення — приймається як «знімка немає».
function currentBaseline(baseline) {
  const known = baseline && typeof baseline === 'object' && !Array.isArray(baseline) ? baseline : null;
  if (!known || known.format !== BASELINE_FORMAT || !Number.isInteger(known.rev)) return null;
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  return object(known.cells) && object(known.spans) ? known : null;
}

/**
 * Змінені клітинки відносно знімка baseline (формат 2). Нічого не шлеться (`changes: []`,
 * `rebased: true`), а `next` просто запам'ятовується, коли:
 * - знімка немає (перший раз): щоб не засипати бригаду всією таблицею;
 * - знімок старий плоский (до формату 2) чи зіпсований;
 * - ревізія читача інша (baseline.rev ≠ ревізія поточного читання): читач став кадрувати наявні файли
 *   інакше, тож різниця — не зміна у файлі.
 * У межах однієї ревізії клітинки людини, чий підпис розмаху змінився (запис став на інші рядки,
 * з'явився чи зник запис, першим став інший), так само лише запам'ятовуються. Нові люди й графи
 * теж лише запам'ятовуються; очищена клітинка не шлеться. Ціна: справжня зміна, зроблена між
 * останнім опитуванням до оновлення читача й першим після нього, не пересилається; наступна зміна
 * тієї клітинки піде як звичайно.
 * → { changes: [{ key, person, who, rank, label, before, after }], next: знімок формату 2, rebased }.
 */
export function tableCellChanges(books, baseline) {
  const rev = readerRevisionOf(books);
  const { cells: snapshot, spans } = scanTables(books);
  const next = {
    format: BASELINE_FORMAT,
    rev,
    cells: Object.fromEntries(Object.entries(snapshot).map(([key, cell]) => [key, cell.value])),
    spans,
  };
  const known = currentBaseline(baseline);
  if (!known || known.rev !== rev) return { changes: [], next, rebased: true };
  const moved = new Set(Object.keys(spans).filter(span => known.spans[span] !== spans[span]));
  const changes = [];
  for (const [key, cell] of Object.entries(snapshot)) {
    if (moved.has(cell.span)) continue;
    if (!(key in known.cells) || !cell.value || String(known.cells[key]) === cell.value) continue;
    changes.push({ key, person: cell.person, who: cell.who, rank: cell.rank, label: cell.label, before: String(known.cells[key]), after: cell.value });
  }
  return { changes, next, rebased: false };
}

/** Аргумент `cells` для collective_share_inbox: перші MAX_CELL_CHANGES змін без службового ключа. */
export function cellsForInbox(changes) {
  return (changes ?? []).slice(0, MAX_CELL_CHANGES).map(({ person, who, rank, label, before, after }) => ({ person, who, rank, label, before, after }));
}

/**
 * Клітинки, які в новому знімку мають лишитися старими: зміни після перших `taken` прийнятих
 * сервером не пішли — вони підуть наступного разу. → { [ключ]: значення до зміни }.
 */
export function unsentCells(changes, taken) {
  const accepted = Math.max(0, Math.min(Number(taken) || 0, MAX_CELL_CHANGES));
  return Object.fromEntries((changes ?? []).slice(accepted).map(change => [change.key, change.before]));
}

/**
 * Знімок із перезаписаними клітинками `cells` ({ [ключ]: значення }); формат 2, ревізія й підписи
 * розмаху лишаються. Так знімок отримує ще не надіслані клітинки (unsentCells) і те, що «Таблиці»
 * внесли самі (`write.cells`). Знімок не формату 2 (старий плоский, порожній) повертається як є:
 * з нього не зробити знімок із ревізією — наступне опитування все одно запам'ятає таблиці заново.
 */
export function mergeBaselineCells(baseline, cells) {
  const known = currentBaseline(baseline);
  if (!known) return baseline;
  return { ...known, cells: { ...known.cells, ...cells } };
}

/** Клітинка медогляду з новою датою: міняється лише дата, решта тексту («амбул.») лишається. */
export function patchMedicalCell(old, date) {
  const value = text(date);
  const cell = text(old);
  return DATE.test(cell) ? cell.replace(DATE, value) : value;
}

const DECIMAL_HOURS = /^\d[\d\s ]*([.,])\d+$/;
const WHOLE_HOURS = /^\d[\d\s ]*$/;
// Зразок вигляду графи: найчастіший серед клітинок, схожих на наліт («Г:ХХ», «1234,5», «385»).
function columnTotalFormat(column) {
  const counts = new Map();
  for (const value of (column ?? []).map(text)) {
    const kind = CLOCK.test(value) ? 'clock' : DECIMAL_HOURS.exec(value)?.[1] ?? (WHOLE_HOURS.test(value) ? 'whole' : '');
    if (!kind) continue;
    const entry = counts.get(kind) ?? { count: 0, sample: value };
    entry.count += 1;
    counts.set(kind, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count)[0]?.sample ?? '';
}

/**
 * Загальний наліт у вигляді клітинки: «Г:ХХ», як в EasyFLY, або десяткові години, якщо так у таблиці.
 * Порожня клітинка бере вигляд із сусідніх клітинок тієї ж графи (column — їхні значення).
 */
export function formatTotal(old, after, column = []) {
  const value = text(after);
  const cell = text(old) || columnTotalFormat(column);
  if (!cell || CLOCK.test(cell) || !CLOCK.test(value)) return value;
  const decimal = /^\d[\d\s ]*([.,])\d+$/.exec(cell);
  const [hours, minutes] = value.split(':').map(Number);
  const number = Math.round((hours + minutes / 60) * 10) / 10;
  const out = Number.isInteger(number) && !decimal ? String(number) : number.toFixed(1);
  return decimal?.[1] === '.' ? out : out.replace('.', ',');
}

/** «06.12.2026 10:15» — дата внесення в журналі (місцевий час). */
export function journalDate(date = new Date()) {
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Колектив у журналі; для пересланого (2в) — з ланцюжком: «Бригада — через Ескадрилья 1 (Тестенко)». */
export function collectiveText(update) {
  const name = text(update?.collectiveName);
  const chain = text(update?.chain);
  return chain ? `${name} — через ${chain}` : name;
}

const pairKey = (person, what) => `${person}|${text(what).toLocaleLowerCase('uk')}`;

/**
 * Профільне значення APPLIED_KEY у вигляді { pairs: { [людина|що]: at }, people: { [людина]: at },
 * noted: { [людина|що]: at }, owners: { [людина]: відбиток відправника } }. noted — зміни, яких не
 * внесено, бо в теці ще немає людини чи графи: рядок журналу про них уже є (не повторюємо), але
 * спроба внести повторюється, щойно зам додасть людину чи графу. owners — хто перший надіслав дані EasyFLY про людину
 * (той, хто справді вніс): дані про неї від іншого відбитка не пишемо.
 */
export function normalizeApplied(raw) {
  const pick = value => Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {})
    .filter(([, at]) => Number.isFinite(at)));
  const owners = Object.fromEntries(Object.entries(raw?.owners && typeof raw.owners === 'object' ? raw.owners : {})
    .filter(([, origin]) => typeof origin === 'string' && origin));
  return { pairs: pick(raw?.pairs), people: pick(raw?.people), noted: pick(raw?.noted), owners };
}

/** Об'єднує позначки: більший час перемагає; власника людини не переписуємо. */
export function mergeApplied(base, extra) {
  const out = normalizeApplied(base);
  const add = normalizeApplied(extra);
  for (const group of ['pairs', 'people', 'noted']) {
    for (const [key, at] of Object.entries(add[group])) out[group][key] = Math.max(out[group][key] ?? -Infinity, at);
  }
  for (const [person, origin] of Object.entries(add.owners)) out.owners[person] ??= origin;
  return out;
}

// Записи осіб з усіх форм теки: людина (personKey) → [{ fileName, sheet, view, record, role, writable,
// first }]; first — перший запис людини на аркуші, той, що читає знімок клітинок (tableCellSnapshot).
function personIndex(books) {
  const index = new Map();
  for (const book of books ?? []) {
    for (const view of book?.views ?? []) {
      const layout = view?.layout;
      if (!layout?.records?.length || layout.kind === 'fuel') continue;
      const role = roleColumns(layout.fields ?? []);
      const seen = new Set();
      for (const record of layout.records) {
        if (record.vacant) continue;
        const key = personKey(record.key);
        if (!key) continue;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push({
          fileName: book.file?.name ?? view.fileName ?? '',
          sheet: layout.sheet,
          view,
          record,
          role,
          writable: Boolean(view.writable && book.file?.writable !== false),
          first: !seen.has(key),
        });
        seen.add(key);
      }
    }
  }
  return index;
}

/**
 * План внесення. updates — рядки `collective_share_inbox`; books — книги теки; applied — APPLIED_KEY.
 * Для кожної пари «людина + що» береться найпізніший рядок (час відправника не пізніше «зараз +
 * 5 хв»); той, що вже внесено (той самий чи старіший час), пропускається. Свіже від пілота пишеться,
 * навіть якщо клітинка ≠ «було»: старе значення лягає в журнал і в копію файла.
 * Людину знаходимо за ПІБ: ключ людини і повне ім'я мають збігтися; дані EasyFLY про людину
 * приймаються лише від першого відправника (owners).
 * Зміна клітинки (2в, «Графа: X») пишеться як є в графу з назвою X — лише переслана (з ланцюжком).
 * Графи з формулою чи захищені не пишемо. Один файл — один аркуш за раз (після запису файла його
 * відбиток інший); решта, як і понад WRITE_BATCH_LIMIT рядків, — наступного опитування.
 * Не прочитана книга теки: «людини / графи немає» не запам'ятовуємо, повторимо.
 * → { writes: [{ id, fileName, sheet, request, journal, applied, cells }], journal, applied, spans }:
 *   writes[*].journal/applied/cells — лише після успішного запису цього файла; journal/applied — одразу;
 *   cells — нові значення для знімка клітинок теки; spans — пари, що чекають кількох записів
 *   ({ key, at, person, people, owner, writes: [id], deferred }): позначка лише коли всі записи вдалися
 *   і нічого не відкладено.
 */
export function planEasyflyWrites(updates, books, applied, { now = new Date() } = {}) {
  const done = normalizeApplied(applied);
  const index = personIndex(books);
  const unreadable = (books ?? []).some(book => book?.error);
  const ceiling = Math.floor(now.getTime() / 1000) + CLOCK_SKEW_S;
  const latest = new Map();
  for (const raw of Array.isArray(updates) ? updates : []) {
    const person = personKey(raw?.who);
    if (!person || !text(raw?.what) || !Number.isFinite(raw?.at)) continue;
    const update = raw.at > ceiling ? { ...raw, at: ceiling } : raw;
    const key = pairKey(person, update.what);
    const best = latest.get(key);
    if (!best || update.at > best.update.at || (update.at === best.update.at && String(update.id) > String(best.update.id))) {
      latest.set(key, { key, person, update });
    }
  }
  const date = journalDate(now);
  const writes = new Map();
  const fileSheet = new Map();
  const journal = [];
  const appliedNow = { pairs: {}, people: {}, noted: {}, owners: {} };
  const spans = [];
  const line = (update, extra) => ({
    date, who: text(update.who), rank: text(update.rank), what: text(update.what),
    before: '', after: text(update.after), file: '', collective: collectiveText(update), ...extra,
  });
  const skip = (item, result) => {
    journal.push(line(item.update, { result }));
    appliedNow.pairs[item.key] = item.update.at;
  };
  // Може виправитись: книгу прочитають, зам додасть людину чи графу. Тож пару не закриваємо;
  // рядок журналу — один раз на зміну (noted), і лише коли всі книги теки прочитано.
  const softSkip = (item, result) => {
    if (unreadable || (done.noted[item.key] ?? -Infinity) >= item.update.at) return;
    journal.push(line(item.update, { result }));
    appliedNow.noted[item.key] = item.update.at;
  };
  const ordered = [...latest.values()].sort((a, b) => a.update.at - b.update.at || a.key.localeCompare(b.key));
  for (const item of ordered) {
    const { update, person } = item;
    if ((done.pairs[item.key] ?? -Infinity) >= update.at) continue;
    const matches = (index.get(person) ?? []).filter(match => sameName(match.record.key, update.who));
    if (!matches.length) { softSkip(item, RESULT_NO_PERSON); continue; }
    if (matches.some(match => !sameName(match.record.key, matches[0].record.key))) { softSkip(item, RESULT_AMBIGUOUS); continue; }
    // Однакові ПІБ, але різні дати народження — тезки: нікому з них автоматично не пишемо (§1.6).
    const births = new Set(matches.map(match => personIdentity(match.record, match.role).birth).filter(Boolean));
    if (births.size > 1) { softSkip(item, RESULT_AMBIGUOUS); continue; }
    // Графа: для показника EasyFLY — за роллю; для зміни клітинки (2в) — графа з тією ж назвою.
    const column = text(update.chain) ? cellLabel(update.what) : '';
    const origin = text(update.origin);
    const owner = !column && origin ? origin : '';
    if (owner && (done.owners[person] ?? owner) !== owner) { skip(item, RESULT_OTHER_SENDER); continue; }
    const role = column ? '' : updateTargets(update.what);
    const fieldOf = match => {
      const fields = match.view.layout.fields ?? [];
      const id = column
        ? fields.find(field => !field.key && labelKey(field.label) === column)?.id
        : role && match.role[role];
      return id ? fields.find(field => field.id === id) ?? { id } : null;
    };
    const withField = matches.filter(match => fieldOf(match));
    if (!withField.length) { softSkip(item, RESULT_NO_COLUMN); continue; }
    const targets = withField.filter(match => fieldOf(match).editable !== false);
    if (!targets.length) { skip(item, RESULT_LOCKED); continue; }
    if (!text(update.after)) { skip(item, RESULT_EMPTY); continue; }
    const touched = [];
    const readOnly = [];
    let deferred = false;
    for (const target of targets) {
      const fieldId = fieldOf(target).id;
      const old = text(target.record.values?.[fieldId]);
      if (!target.writable) {
        readOnly.push(line(update, { before: old, file: target.fileName, result: RESULT_READ_ONLY }));
        continue;
      }
      const value = column ? text(update.after)
        : role === 'medical' ? patchMedicalCell(old, update.after)
          : formatTotal(old, update.after, old ? [] : (target.view.layout.records ?? []).map(record => record.values?.[fieldId]));
      if (value === old) continue;
      const id = `${target.fileName}|${target.sheet}`;
      const sheetOfFile = fileSheet.get(target.fileName);
      if (sheetOfFile !== undefined && sheetOfFile !== target.sheet) { deferred = true; continue; }
      if (!writes.has(id)) {
        writes.set(id, {
          id,
          fileName: target.fileName,
          sheet: target.sheet,
          request: {
            sheet: target.sheet, row: 0, recordKey: '', changes: [],
            expectedDigest: target.view.digest, expectedFingerprint: target.view.layout.fingerprint,
            batch: [],
          },
          journal: [],
          applied: { pairs: {}, people: {}, noted: {}, owners: {} },
          cells: {},
        });
        fileSheet.set(target.fileName, target.sheet);
      }
      const write = writes.get(id);
      let entry = write.request.batch.find(row => row.row === target.record.row);
      if (!entry) {
        if (write.request.batch.length >= WRITE_BATCH_LIMIT) { deferred = true; continue; }
        entry = { row: target.record.row, recordKey: target.record.key, changes: [] };
        write.request.batch.push(entry);
      }
      entry.changes = entry.changes.filter(change => change.fieldId !== fieldId).concat({ fieldId, value });
      write.journal.push(line(update, { before: old, after: value, file: target.fileName, result: RESULT_WRITTEN }));
      // Те, що внесли самі, не має повернутися як «зміна клітинки» в знімку цієї теки. Знімок читає
      // лише перший запис людини на аркуші: значення інших записів (напр. «N/M» того самого ПІБ) у нього
      // не потрапляють, інакше вони підмінили б знімок і дали б хибну «зміну» після того, як усе внесено.
      const label = (target.view.layout.fields ?? []).find(field => field.id === fieldId)?.label;
      if (target.first && labelKey(label)) write.cells[cellKey(target.fileName, target.sheet, personKey(target.record.key), label)] = value.slice(0, MAX_CELL_CHARS);
      if (!touched.includes(id)) touched.push(id);
    }
    // Рядки «лише для перегляду» — один раз: разом із записом (якщо він є) або одразу.
    if (touched.length) writes.get(touched[0]).journal.push(...readOnly);
    else if (!deferred) journal.push(...readOnly);
    if (!touched.length && !deferred) {
      // Уже в таблиці (або лише файли для перегляду) — повторно не перевіряємо.
      appliedNow.pairs[item.key] = update.at;
      if (owner) appliedNow.owners[person] = owner;
    } else if (touched.length === 1 && !deferred) {
      const write = writes.get(touched[0]);
      write.applied.pairs[item.key] = update.at;
      if (!column) write.applied.people[person] = update.at;
      if (owner) write.applied.owners[person] = owner;
    } else {
      spans.push({ key: item.key, at: update.at, person, people: !column, owner, writes: touched, deferred });
    }
  }
  return { writes: [...writes.values()], journal, applied: appliedNow, spans };
}

/** Позначки пар, що чекали кількох записів: лише ті, де всі записи вдалися й нічого не відкладено. */
export function spansApplied(spans, succeeded) {
  const out = { pairs: {}, people: {}, owners: {} };
  const ok = new Set(succeeded ?? []);
  for (const span of spans ?? []) {
    if (span.deferred || !span.writes.every(id => ok.has(id))) continue;
    out.pairs[span.key] = span.at;
    if (span.people) out.people[span.person] = span.at;
    if (span.owner) out.owners[span.person] = span.owner;
  }
  return out;
}

/** Рядок стану на вкладці «Таблиці». */
export function statusText(state) {
  if (!state) return '';
  if (state.code === 'needs-password') return 'Оновлення EasyFLY: підтвердіть пароль у «Колективах» → «Дані EasyFLY»';
  if (state.code === 'none' || state.code === 'off') return '';
  const time = state.at ? ` · ${pad(state.at.getHours())}:${pad(state.at.getMinutes())}` : '';
  const parts = [`внесено ${state.written ?? 0}`, `не внесено ${state.skipped ?? 0}`];
  if (state.failed) parts.push(`не записано файлів ${state.failed} (повторимо)`);
  if (state.forwarded) parts.push(`переслано вгору ${state.forwarded}`);
  if (state.forwardFailed) parts.push('пересилання вгору не вдалося (повторимо)');
  if (state.offline) parts.push('сервер недоступний');
  return `Оновлення EasyFLY: ${parts.join(', ')}${time}`;
}

/** Помітка на картці людини: «Оновлює дані сама · 06.12.2026» або ''. */
export function selfUpdateMark(applied, person) {
  const at = normalizeApplied(applied).people[person];
  if (!Number.isFinite(at)) return '';
  const date = new Date(at * 1000);
  return `Оновлює дані сама · ${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}
