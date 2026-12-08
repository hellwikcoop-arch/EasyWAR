// easyBASE, вкладка «Файли»: чиста логіка плиток файлів і панелі «Стовпці» відкритого файла (план easyBASE,
// P6; ERRATA E1/E2 прототипу). Плитка: стан файла (E1/E2: «Внесення даних», «Лише перегляд» з підказкою .xls,
// «Документ Word» / «Знімок за датою», «Word 97–2003 не читається» / «Перегляд в EasyDoc»), «Використовують
// модулі: …» (модулі на дашборді, що беруть дані з таблиць файла) і позначка «додано, бо потрібен модулю «…»»
// для файла, який модуль на дашборді взяв у джерела не за видом форми (таблиця ГКП, «Техніка», окрема таблиця
// модуля). Панель «Стовпці»: роль кожної графи й стан ролі (підтверджено / пропозиція / кілька ролей / не
// визначено), «Підтвердити» / «Це не вона» (рішення — у документі теки, `decisions.roles`), особисті графи
// «приховано», графів телефонів немає зовсім (набір даних їх не бере), примітка про телефони й рядок рішень
// для таблиць, яких немає в теці, з «Забути». Файл користувача EasyWAR тут не змінює.
// Без DOM, без «зараз», без мережі. Перевірка — tests/easybase-files-core.test.mjs.
import { tableKey } from '../tables-label-core.js';
import { LABELS, MSG, contextOf, instancesOf, sourceTables } from './easybase-catalog-core.js';
import { FILE_STATES, FILE_TILES, FORMAT_LABELS, XLS_HINT } from './easybase-data-core.js';
import { PHONES_NOTE } from './easybase-dashboard-core.js';
import { DOC_MSG, orphansOf } from './easybase-doc-core.js';
import { count, withDot } from './easybase-format-core.js';

export { PHONES_NOTE };

const quote = text => `«${text}»`;
const arr = value => (Array.isArray(value) ? value : []);
const lower = value => String(value ?? '').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('uk');
/** Скільки назв модулів показати в рядку «Використовують модулі: …» до «і ще N». */
export const USED_LIMIT = 6;

/* ------------------------------------------------------------------ тексти */

export const FILES_TEXT = Object.freeze({
  title: 'Файли',
  usedBy: 'Використовують модулі',
  usedNone: 'немає',
  added: 'Додані стовпці',
  /** Додані в easyBASE стовпці, які тепер є у файлі: дані беруться з файла, запис у easyBASE можна забути. */
  inFile: 'Додані в easyBASE стовпці вже є у файлі',
  inFileNote: 'модулі беруть дані з файла, запис у easyBASE більше не потрібен',
  forgetAdded: 'Забути',
  canBuild: 'Можна побудувати зараз',
  /** «Видалити стовпець…» у панелі «Стовпці» — те саме попередження, що в каталозі «За стовпцями». */
  delete: 'Видалити стовпець…',
  columns: 'Стовпці',
  hidden: 'приховано',
  confirm: LABELS.roleActions.confirm,
  reject: LABELS.roleActions.reject,
  restore: 'Повернути',
  forget: DOC_MSG.forget,
  loading: 'EasyWAR читає таблиці теки…',
  noTable: 'Цей аркуш easyBASE не читає як форму: стовпців для модулів у ньому немає.',
  empty: 'У цій таблиці не залишилося стовпців.',
  removed: 'Приховані в easyBASE',
  removedNote: 'у файлі вони лишаються',
  /** E1: .doc лише відкривається в EasyDoc (для таблиці ГКП — текст причини з назвою файла, `gkpReason`). */
  docHint: 'Word 97–2003 (.doc): форм із таких файлів EasyWAR зараз не читає, файл лише відкривається в EasyDoc. Щоб EasyWAR читав таблицю, збережіть її як «Книга Excel (.xlsx)».',
  ownHint: 'У теці цього файла ще немає: стовпці модуля збережено лише в easyBASE.',
  readError: LABELS.statuses.error,
});

/** Підпис кнопки й читача екрана: «Видалити стовпець «Посада»». */
export const deleteLabel = label => `Видалити стовпець ${quote(label)}`;

/** «додано, бо потрібен модулю «…»» — позначка прототипу. */
export const neededText = title => `додано, бо потрібен модулю ${quote(title)}`;

/** «Використовують модулі: Льотний склад, Наліт за рік і ще 2» (порожньо — «немає»). */
export function usedByText(titles, limit = USED_LIMIT) {
  const list = [...new Set(arr(titles).filter(Boolean))];
  if (!list.length) return `${FILES_TEXT.usedBy}: ${FILES_TEXT.usedNone}`;
  const shown = list.slice(0, limit);
  const rest = list.length - shown.length;
  return `${FILES_TEXT.usedBy}: ${shown.join(', ')}${rest > 0 ? ` і ще ${rest}` : ''}`;
}

/* ------------------------------------------------------------------ стан файла (E1/E2) */

const KIND = { xlsx: 'xlsx', xlsm: 'xlsx', xls: 'xls', docx: 'docx', doc: 'doc97' };
const kindOf = file => KIND[String(file?.format ?? '').toLowerCase()]
  ?? KIND[/\.([a-z]+)$/iu.exec(String(file?.name ?? ''))?.[1]?.toLowerCase() ?? ''] ?? 'other';

/**
 * Стан файла теки за сканом (`table_repo_scan`): { kind, state, tone, tile, format, hint }. `tone` — значок
 * easyBASE ('good' | 'warn' | 'bad' | 'neutral'); `tile` — підпис плитки Word ('Перегляд в EasyDoc' /
 * 'Знімок за датою') або null; `hint` — чому лише перегляд (.xls — E2, .xlsx без запису — причина читача,
 * .doc — E1); `gkpHint` — причина E1 з назвою файла, коли цей .doc — таблиця ГКП (з ядра easyBASE).
 */
export function fileState(file, { gkpHint = null } = {}) {
  const kind = kindOf(file);
  const format = FORMAT_LABELS[kind] ?? String(file?.format ?? '');
  if (kind === 'xlsx' && file?.writable) return { kind, state: FILE_STATES.writable, tone: 'good', tile: null, format, hint: null };
  if (kind === 'xlsx') return { kind, state: FILE_STATES.viewOnly, tone: 'warn', tile: null, format, hint: file?.readOnlyReason || null };
  if (kind === 'xls') return { kind, state: FILE_STATES.viewOnly, tone: 'warn', tile: null, format, hint: XLS_HINT };
  if (kind === 'docx') return { kind, state: FILE_STATES.docx, tone: 'neutral', tile: FILE_TILES.docx, format, hint: null };
  if (kind === 'doc97') return { kind, state: FILE_STATES.doc97, tone: 'bad', tile: FILE_TILES.doc97, format, hint: gkpHint || FILES_TEXT.docHint };
  return { kind, state: FILE_STATES.viewOnly, tone: 'warn', tile: null, format, hint: file?.readOnlyReason || null };
}

/** Позначка на значку файла: розширення великими літерами («XLSX», «DOC»). */
export const fileIcon = name => (/\.([a-z0-9]+)$/iu.exec(String(name ?? ''))?.[1] ?? '').toUpperCase();

/* ------------------------------------------------------------------ відомості ядра про файли */

/**
 * Що ядро easyBASE знає про файли теки за поточного стану (`core` — createEasybaseCore, `state` — стан теки):
 * → { files: Map(назва в нижньому регістрі → { summary, hint, error, usedBy, needed, added }), own: [окремі
 * таблиці модулів], orphans: { count, text } | null }.
 *   usedBy — назви модулів на дашборді (у порядку дашборда), що беруть дані з таблиць файла;
 *   needed — назви модулів, що взяли файл у джерела не за видом форми (графи ГКП, додані стовпці);
 *   added — стовпці, додані в easyBASE до таблиць файла: [{ id, label, note }];
 *   inFile — додані в easyBASE стовпці, які вже є у файлі: [{ id, label, fileLabel, by }].
 */
export function filesInfo(core, state) {
  const dataset = core?.dataset ?? null;
  const ctx = contextOf(dataset, state);
  const modules = arr(core?.modules);
  const used = new Map();     // таблиця → назви модулів
  const pulled = new Map();   // таблиця → назви модулів, що взяли її не за видом форми
  const push = (map, id, title) => {
    const list = map.get(id) ?? [];
    if (!list.includes(title)) list.push(title);
    map.set(id, list);
  };
  for (const inst of instancesOf(state)) {
    const module = modules.find(item => item.id === inst.moduleId);
    if (!module || module.group === 'personal') continue;
    for (const id of sourceTables(ctx, module)) {
      push(used, id, module.title);
      const table = ctx.tableById.get(id);
      if (table && !table.own && !arr(module.kinds).includes(table.kind)) push(pulled, id, module.title);
    }
  }
  const titlesOf = (map, ids) => [...new Set(ids.flatMap(id => map.get(id) ?? []))];
  const files = new Map();
  const own = [];
  for (const row of arr(core?.filesReport?.(state))) {
    const added = arr(row.addedColumns).map(column => ({ id: column.id, label: column.label, note: column.note }));
    if (row.own) {
      const table = ctx.tableById.get(row.id);
      const owner = modules.find(item => item.id === table?.ownerModule);
      own.push({
        id: row.id, name: row.name, summary: row.summary, usedBy: titlesOf(used, row.tables),
        needed: owner ? [owner.title] : [], added, hint: FILES_TEXT.ownHint,
      });
      continue;
    }
    files.set(lower(row.name), {
      summary: row.summary, hint: row.stateKey === 'doc97' ? row.hint : null, error: row.error ?? null,
      usedBy: titlesOf(used, row.tables), needed: titlesOf(pulled, row.tables), added, tables: [...row.tables],
      inFile: arr(row.inFileColumns).map(column => ({ ...column })),
    });
  }
  const orphans = orphansOf(state, dataset);
  return { files, own, orphans: orphans.count ? { count: orphans.count, text: orphans.text } : null };
}

/**
 * Плитка файла: стан за сканом + відомості ядра (`info` з filesInfo або null, поки ядро читає теку).
 * → { name, icon, state, tone, line, hint, used, needed, added, inFile, error }.
 */
export function fileTile(file, info = null) {
  const status = fileState(file, { gkpHint: info?.hint ?? null });
  // Форми читаються лише з книг Excel (E1/E2): у Word підсумку форм немає.
  const summary = status.kind === 'xlsx' || status.kind === 'xls' ? info?.summary ?? null : null;
  return {
    name: String(file?.name ?? ''), icon: fileIcon(file?.name), kind: status.kind, state: status.state, tone: status.tone,
    line: [status.format, status.tile, summary].filter(Boolean).join(' · '),
    hint: status.hint,
    used: info ? usedByText(info.usedBy) : null,
    needed: arr(info?.needed).map(neededText),
    added: arr(info?.added).length ? withDot(`${FILES_TEXT.added}: ${info.added.map(column => column.label).join(', ')}`) : null,
    inFile: arr(info?.inFile).length ? withDot(`${FILES_TEXT.inFile}: ${info.inFile.map(column => column.label).join(', ')}`) : null,
    error: info?.error ? `${FILES_TEXT.readError}: ${info.error}` : null,
  };
}

/* ------------------------------------------------------------------ панель «Стовпці» */

const CHIP_TONES = { confirmed: 'confirmed', proposed: 'proposed', ambiguous: 'ambiguous', unknown: 'unknown', rejected: 'unknown' };

/**
 * Модель панелі «Стовпці» з `columnsReport(state, tableId)` ядра і рядка рішень без таблиць (`orphans`).
 * → { title, count, caption, columns, structure, almost, lacking, removed, empty, phones, orphans, summary } або
 *   null, коли таблиці в наборі даних немає. Графа:
 *   { id, label, roleLabel, chip: { text, tone }, role, mark, hidden, personal, canConfirm, canReject, confirmLabel,
 *     rejectLabel, can, blocked, almost }.
 */
export function columnsPanel(report, { orphans = null } = {}) {
  if (!report?.table) return null;
  const columns = arr(report.columns).map(col => {
    const personal = Boolean(col.personal);
    // Модуль, який уже можна побудувати з цієї графи, не повторюється в «бракує» (графи взято з файла).
    const built = new Set([...arr(col.canBuild), ...arr(col.blocked)].map(item => item.id));
    const almost = arr(col.almost).filter(item => !built.has(item.id));
    const rejected = col.roleState === 'rejected';
    const roleText = personal ? col.roleLabel : rejected ? `не визначено (не ${quote(col.roleLabel)})` : col.roleLabel || LABELS.roleStates.unknown;
    return {
      id: col.id, label: col.label, roleLabel: col.roleLabel ?? '',
      chip: personal ? { text: FILES_TEXT.hidden, tone: 'unknown' } : { text: col.roleStateLabel, tone: CHIP_TONES[col.roleState] ?? 'unknown' },
      role: `Роль: ${roleText} · ${col.typeLabel}`,
      mark: col.added ? col.note : null,
      hidden: personal, personal,
      personalNote: personal ? `${MSG.personal}.` : null,
      canConfirm: Boolean(col.canConfirm), canReject: Boolean(col.canReject),
      confirmLabel: `${FILES_TEXT.confirm}: ${col.label} — ${col.roleLabel}`,
      rejectLabel: `${FILES_TEXT.reject}: ${col.label} — ${col.roleLabel}`,
      deleteLabel: deleteLabel(col.label),
      can: arr(col.canBuild).length ? withDot(`${FILES_TEXT.canBuild}: ${col.canBuild.map(item => item.title).join(', ')}`) : null,
      // Те саме частинами: назви модулів показуються жирним, як у прототипі.
      canParts: arr(col.canBuild).length ? { lead: `${FILES_TEXT.canBuild}: `, titles: col.canBuild.map(item => item.title).join(', ') } : null,
      blocked: arr(col.blocked).length ? withDot(`Стовпці є, але даних у них не досить: ${col.blocked.map(item => `${item.title} — ${item.reason}`).join('; ')}`) : null,
      almost: almost.length ? `Бракує одного-двох стовпців: ${almost.map(item => `${item.title} (додасть: ${item.adds.join(', ')}${item.where ? `; ${item.where}` : ''})`).join('; ')}.` : null,
    };
  });
  const states = { proposed: 0, ambiguous: 0, unknown: 0 };
  for (const col of report.columns ?? []) {
    if (col.personal || col.added) continue;
    if (col.roleState === 'proposed') states.proposed += 1;
    else if (col.roleState === 'ambiguous') states.ambiguous += 1;
    else if (col.roleState === 'unknown' || col.roleState === 'rejected') states.unknown += 1;
  }
  const summary = [
    `${FILES_TEXT.columns} · ${columns.length}`,
    states.proposed ? count(states.proposed, ['пропозиція', 'пропозиції', 'пропозицій']) : null,
    states.ambiguous ? `кілька ролей: ${states.ambiguous}` : null,
    states.unknown ? `не визначено: ${states.unknown}` : null,
  ].filter(Boolean).join(' · ');
  return {
    title: FILES_TEXT.columns, count: columns.length, caption: [report.table.fileName, report.table.state].filter(Boolean).join(' · '),
    columns,
    structure: arr(report.structure).length ? `Крім стовпців, читається будова таблиці: ${report.structure.map(item => item.label).join('; ')}.` : null,
    almost: arr(report.almost).length ? `Цій таблиці бракує одного-двох стовпців для модулів: ${report.almost.map(item => `${item.title} (додасть: ${item.adds.join(', ')})`).join('; ')}.` : null,
    lacking: arr(report.lacking).length ? `Модулі, яким бракує стовпців: ${report.lacking.map(item => `${item.title} (додасть: ${item.adds.join(', ')}${item.where ? `; ${item.where}` : ''})`).join('; ')}.` : null,
    removed: arr(report.removed).map(item => ({ id: item.id, label: item.label, restoreLabel: `${FILES_TEXT.restore} стовпець ${quote(item.label)}` })),
    inFile: inFileStrip(report.inFile),
    empty: columns.length ? null : FILES_TEXT.empty,
    phones: PHONES_NOTE,
    orphans: orphans?.count ? { count: orphans.count, text: `${orphans.text}.`, forget: FILES_TEXT.forget } : null,
    summary,
  };
}

/**
 * Рядок «Додані в easyBASE стовпці вже є у файлі: «…»» з «Забути» для панелі «Стовпці» й «За стовпцями».
 * → { ids, text, forget, label } або null.
 */
export function inFileStrip(list) {
  const items = arr(list);
  if (!items.length) return null;
  const names = items.map(item => (lower(item.fileLabel) === lower(item.label) ? quote(item.label) : `${quote(item.label)} (у файлі — ${quote(item.fileLabel)})`));
  return {
    ids: items.map(item => item.id),
    text: `${FILES_TEXT.inFile}: ${names.join(', ')} — ${FILES_TEXT.inFileNote}.`,
    forget: FILES_TEXT.forgetAdded,
    label: `${FILES_TEXT.forgetAdded} додані в easyBASE стовпці: ${items.map(item => item.label).join(', ')}`,
  };
}

/** Що сказати після «Забути» доданих стовпців, що вже є у файлі. */
export const inFileForgotText = n => (n === 1 ? 'Запис про доданий стовпець забуто: дані беруться з файла.'
  : 'Записи про додані стовпці забуто: дані беруться з файла.');

/** Таблиця відкритого аркуша файла: ключ, як у наборі даних (`tableKey` з tables-label-core.js). */
export const sheetTable = (fileName, sheet) => tableKey(fileName, sheet);

/** Що сказати після рішення про роль: «Роль стовпця «…» підтверджено.» / «…: це не «…».». */
export function roleSaidText(column, decision) {
  if (decision === 'confirmed') return `Роль стовпця ${quote(column.label)} підтверджено.`;
  if (decision === 'rejected') return `Стовпець ${quote(column.label)}: роль ${quote(column.roleLabel ?? '')} знято, тепер вона не визначена.`;
  return `Рішення про стовпець ${quote(column.label)} скасовано.`;
}
