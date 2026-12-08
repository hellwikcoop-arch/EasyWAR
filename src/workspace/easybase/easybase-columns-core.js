// easyBASE: каталог «За стовпцями», «Видалити стовпець…» / «Повернути» і «Додати стовпці…» — чиста логіка
// (план easyBASE, P6 ч. 2; §1.3, §1.9; прототип app.js fillColumns / columnsBlock / askDelete / askColumns).
// Усі рішення живуть лише в документі теки (`decisions.addedColumns`, `hiddenColumns`, `roles`): EasyWAR
// файл користувача тут не змінює й нічого не записує. Графа файла від «Видалити» лише ховається в easyBASE,
// доданий в easyBASE стовпець зникає з документа теки; останнє речення попередження — чесне (§1.9).
// «Відкрити в EasyGreen» біля незаповненого модуля відкриває основну таблицю наявним маршрутом редактора
// (`table_repo_open_in_editor`), а для окремої таблиці модуля кнопки немає: файла в теці ще немає.
// Без DOM, без «зараз», без мережі. Перевірка — tests/easybase-columns-core.test.mjs.
import { openedInEditorText } from '../tables-core.js';
import { LABELS, MSG, mainTableOf, moduleOf } from './easybase-catalog-core.js';
import { FILES_TEXT, columnsPanel, deleteLabel } from './easybase-files-core.js';
import { fileKeptText } from './easybase-state-core.js';
import { withDot } from './easybase-format-core.js';

const quote = text => `«${text}»`;
const arr = value => (Array.isArray(value) ? value : []);
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const LACK_WORDS = ['', 'одного', 'двох', 'трьох', 'чотирьох', 'п’яти', 'шести'];

/* ------------------------------------------------------------------ тексти */

export const COLUMNS_TEXT = Object.freeze({
  modules: 'Модулі',
  view: 'За стовпцями',
  viewGroup: 'Вигляд каталогу',
  table: 'Таблиця',
  noTables: 'У теці немає таблиць, які easyBASE читає як форми: показати стовпці нема чого.',
  unread: 'Не читаються як форми',
  ownTable: 'окрема таблиця easyBASE',
  delete: FILES_TEXT.delete,
  deleteConfirm: 'Видалити стовпець',
  cancel: 'Скасувати',
  restore: FILES_TEXT.restore,
  removed: FILES_TEXT.removed,
  removedNote: FILES_TEXT.removedNote,
  add: 'Додати стовпці…',
  newColumn: 'новий стовпець',
  advised: 'радимо',
  onDashboard: 'на дашборді',
  editor: 'Відкрити в EasyGreen',
  /** Після «Видалити» графи файла: де її шукати й як повернути. */
  afterFile: 'Видалити можна завжди. Стовпець з’явиться внизу списку цієї таблиці, у «Приховані в easyBASE»: «Повернути» вертає його разом із даними модулів.',
  /** Після «Видалити» доданого в easyBASE стовпця: його немає ніде, крім документа теки. */
  afterAdded: 'Видалити можна завжди. Стовпець зникне з easyBASE; щоб повернути його, знову натисніть «Додати стовпці…» на картці модуля в каталозі.',
  /** Що «Додати стовпці…» робить і чого не робить (§1.9): файли теки не змінюються. */
  addNote: 'Стовпці збережено лише в easyBASE: файли теки не змінюються.',
  blocked: 'Цей варіант недоступний',
});

/** «одного стовпця», «двох стовпців» — як у прототипі (`lackText`). */
export function lackText(n) {
  return `${LACK_WORDS[n] || String(n)} ${n === 1 ? 'стовпця' : 'стовпців'}`;
}

/** Підпис кнопки й читача екрана: «Видалити стовпець «Посада»» (той самий, що в панелі «Стовпці» вкладки «Файли»). */
export { deleteLabel };
/** «Повернути стовпець «Посада»». */
export const restoreLabel = label => `${COLUMNS_TEXT.restore} стовпець ${quote(label)}`;
/** «Додати стовпці для модуля «…»». */
export const addLabel = title => `Додати стовпці для модуля ${quote(title)}`;
/** «Стовпець «…» повернуто.» */
export const restoredText = label => `Стовпець ${quote(label)} повернуто.`;
/** Окрема таблиця модуля ще не файл: так і сказати під підказкою незаповненого модуля. */
export const ownNoteText = table => `Окремої таблиці ${quote(table)} у теці ще немає: стовпці збережено лише в easyBASE. `
  + 'Створіть у теці книгу Excel із такими стовпцями — і модуль оживе.';

/* ------------------------------------------------------------------ вибір таблиці */

/**
 * Таблиці для поля «Таблиця» з вкладки «Файли» ядра (`filesReport`): аркуш однієї книги — назвою файла,
 * кілька аркушів — «файл · аркуш», окрема таблиця модуля — з позначкою, що вона лише в easyBASE.
 * → { options: [{ id, label, own }], unread: текст про файли, які не читаються як форми, або null }.
 */
export function tableOptions(core, state) {
  const sheetOf = new Map(arr(core?.dataset?.tables).map(table => [table.id, table.sheet]));
  const options = [];
  const unread = [];
  for (const row of arr(core?.filesReport?.(state))) {
    const tables = arr(row.tables);
    if (row.own) {
      if (tables[0]) options.push({ id: tables[0], label: `${row.form} — ${COLUMNS_TEXT.ownTable}`, own: true });
      continue;
    }
    if (!tables.length) { unread.push(row.name); continue; }
    for (const id of tables) {
      const sheet = sheetOf.get(id);
      options.push({ id, label: tables.length > 1 && sheet ? `${row.name} · ${sheet}` : row.name, own: false });
    }
  }
  return { options, unread: unread.length ? `${COLUMNS_TEXT.unread}: ${unread.join(', ')}.` : null };
}

/** Обрана таблиця, якщо вона ще є, інакше перша; без таблиць — null. */
export function pickTable(options, current) {
  const list = arr(options);
  return list.some(item => item.id === current) ? current : list[0]?.id ?? null;
}

/* ------------------------------------------------------------------ стовпці таблиці */

/**
 * Модель «За стовпцями» для таблиці: панель «Стовпці» з вкладки «Файли» (`columnsPanel`) плюс «Видалити
 * стовпець…» у кожної графи, підпис окремої таблиці й «Приховані в easyBASE · N». Null — таблиці немає.
 */
export function columnsView(core, state, tableId) {
  const report = core.columnsReport(state, tableId);
  const panel = columnsPanel(report);
  if (!panel) return null;
  const own = Boolean(report.table.own);
  return {
    ...panel,
    tableId,
    own,
    heading: `${FILES_TEXT.columns} · ${panel.count}`,
    caption: own ? `${report.table.label} · ${COLUMNS_TEXT.ownTable}` : panel.caption,
    hint: own ? FILES_TEXT.ownHint : report.table.hint ?? null,
    removedHeading: panel.removed.length ? `${COLUMNS_TEXT.removed} · ${panel.removed.length}` : null,
    removedNote: panel.removed.length ? COLUMNS_TEXT.removedNote : null,
  };
}

/* ------------------------------------------------------------------ «Видалити стовпець…» */

/** Що сказати після «Видалити»: графа файла лише прихована (з чесним реченням), додана — прибрана. */
export function deletedText(dep) {
  const column = dep?.column;
  if (!column) return '';
  if (column.added || !column.fileName) return `Стовпець ${quote(column.label)} прибрано з easyBASE.`;
  return `Стовпець ${quote(column.label)} приховано в easyBASE. ${fileKeptText(column.fileName)}`;
}

/**
 * Попередження «Видалити стовпець «…»?» з `dependents` ядра: текст (скільки модулів утратить дані, зв'язки,
 * чесне останнє речення), список модулів із наслідком і позначкою «на дашборді», фільтри й банери, що
 * перестануть діяти, і що буде після. Не забороняє ніколи. → модель або null (графи немає).
 */
export function deleteDialog(core, state, columnId) {
  const dep = core.dependents(state, columnId);
  if (!dep?.column) return null;
  const column = dep.column;
  const banners = arr(dep.instances).filter(inst => inst.moduleId === 'p-banner').length;
  const everywhere = arr(dep.filters).filter(filter => !filter.scope);
  const fuel = arr(dep.filters).filter(filter => filter.scope === 'fuel');
  const filters = [
    everywhere.length ? withDot(`Фільтри, що перестануть діяти: ${everywhere.map(filter => filter.label).join('; ')}`) : null,
    fuel.length ? `${fuel.length === 1 ? 'Фільтр' : 'Фільтри'} ${fuel.map(filter => quote(filter.label)).join(', ')} `
      + `${fuel.length === 1 ? 'перестане' : 'перестануть'} діяти в модулях пального (через зв’язок); решта модулів фільтрує далі.` : null,
  ].filter(Boolean).join(' ');
  return {
    column,
    title: `Видалити стовпець ${quote(column.label)}?`,
    text: dep.text,
    modules: arr(dep.modules).map(item => ({
      id: item.id, title: item.title, full: Boolean(item.full),
      effect: item.onDashboard ? `${item.effect} · ${COLUMNS_TEXT.onDashboard}` : item.effect,
    })),
    filters: filters || null,
    banners: banners ? `Банерів, що беруть число з цих модулів: ${banners}.` : null,
    after: column.added ? COLUMNS_TEXT.afterAdded : COLUMNS_TEXT.afterFile,
    confirm: COLUMNS_TEXT.deleteConfirm,
    cancel: COLUMNS_TEXT.cancel,
    said: deletedText(dep),
    restorable: !column.added,
  };
}

/* ------------------------------------------------------------------ «Додати стовпці…» */

const fileOfTable = (dataset, table) => arr(dataset?.files).find(file => file.id === table?.fileId) ?? null;

/**
 * Діалог «Додати стовпці для модуля «…»?» для картки каталогу (`catalogFor`): стовпці модуля з позначкою
 * «новий стовпець», два варіанти — «Додати до основної таблиці» (недоступний з причиною: .xls / лише перегляд —
 * «збережіть як .xlsx»; книга ПММ для техніки; немає основної таблиці) і «Створити окрему таблицю для цього
 * модуля», «радимо» біля типового місця, і чесна примітка, що файли теки не змінюються. Null — модулю не треба.
 */
export function addDialog(dataset, entry) {
  const module = entry ? moduleOf(dataset, entry.id) : null;
  if (!module || !module.adds.length) return null;
  const mainFile = fileOfTable(dataset, mainTableOf(dataset, module));
  const blocked = entry.mainBlocked ?? null;
  // `said` — що сказати після вибору: окрема таблиця ще не файл, тож «Відкрити в EasyGreen» їй не обіцяємо.
  const choice = (place, text, isBlocked, said) => {
    const advised = !isBlocked && entry.suggestedPlace === place;
    return {
      place, fk: `cols-${place}`, label: LABELS.places[place], advised, blocked: Boolean(isBlocked),
      title: advised ? `${LABELS.places[place]} · ${COLUMNS_TEXT.advised}` : LABELS.places[place], text, said,
    };
  };
  const mainText = mainFile
    ? `Стовпці з’являться в easyBASE для таблиці ${quote(mainFile.name)}. Сам файл не зміниться: стовпці з такими назвами ви додасте в нього самі.`
    : MSG.noMainTable;
  return {
    moduleId: module.id,
    title: `${addLabel(module.title)}?`,
    text: `Модулю бракує ${lackText(module.adds.length)}. Оберіть, куди їх додати. ${COLUMNS_TEXT.addNote}`,
    columns: module.adds.map(add => ({ label: add.label, note: COLUMNS_TEXT.newColumn })),
    choices: [
      choice('main', blocked ?? mainText, Boolean(blocked), MSG.unfilled),
      choice('own', `Окрема таблиця ${quote(module.ownTable ?? module.title)} лише з цими стовпцями — поки тільки в easyBASE: файла в теці не з’явиться.`, false,
        ownNoteText(module.ownTable ?? module.title)),
    ],
    cancel: COLUMNS_TEXT.cancel,
    said: MSG.unfilled,
  };
}

/* ------------------------------------------------------------------ незаповнений модуль */

/**
 * Модуль зі стовпцями, доданими в easyBASE, яких ще немає у файлі: що показати під «Немає даних». Для
 * основної таблиці — «Відкрити в EasyGreen» (наявний маршрут редактора, файл не пишеться) і текст після
 * відкриття; для окремої таблиці — лише примітка, бо файла в теці ще немає. `res` — готовий `viewFor`.
 * → { open: { fileName, label, aria, said } | null, note } або null (модуль заповнений чи без доданих стовпців).
 */
export function fillAction(core, state, moduleId, res = null) {
  const result = res ?? core.viewFor(moduleId, state);
  if (result?.status !== 'empty' || result?.meta?.hint !== MSG.unfilled) return null;
  const module = moduleOf(core.dataset, moduleId);
  if (!module) return null;
  const added = arr(state?.decisions?.addedColumns).filter(item => isObject(item) && item.addedBy === module.id);
  if (!added.length) return null;
  if (added.some(item => item.place === 'own')) return { open: null, note: ownNoteText(module.ownTable ?? module.title) };
  const table = arr(core.dataset?.tables).find(item => item.id === added[0].tableKey) ?? null;
  const file = fileOfTable(core.dataset, table);
  if (!file) return null;
  const editorFile = { name: file.name, format: file.kind === 'doc97' ? 'doc' : file.kind };
  return {
    open: { fileName: file.name, label: COLUMNS_TEXT.editor, aria: `Відкрити ${quote(file.name)} в EasyGreen`, said: openedInEditorText(editorFile) },
    note: null,
  };
}
