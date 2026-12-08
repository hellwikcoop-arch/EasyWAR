// Репозиторій таблиць «Робочого середовища» (вкладка «Таблиці»): чиста логіка без DOM і Tauri.
// Тека користувача лишається на своєму місці: EasyWAR читає її файли й вносить дані у форми
// (.xlsx) точково, з резервною копією перед кожним записом (src-tauri/src/excel_forms). Тут —
// виклики команд з точними назвами й ключами, підписи стану файлів, групування записів за
// розділами, побудова змін «було → стане» й текст помилок. Перевірка — tests/workspace-tables.test.mjs.

/**
 * Клавіша на вкладці теки (role=tab, вкладки в рядок): куди перейти. Стрілки ліворуч/праворуч — до
 * сусідньої вкладки по колу, Home — до першої, End — до останньої. → індекс або -1 (не наша клавіша).
 */
export function tabKeyTarget(key, index, count) {
  if (!(count > 0)) return -1;
  if (key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowLeft') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return -1;
}

/** Виклики команд репозиторію: назви й ключі — контракт з `src-tauri/src/excel_forms/commands.rs`. */
export function tablesApi(invoke) {
  return Object.freeze({
    folders: () => invoke('table_repo_list_folders'),
    addFolder: () => invoke('table_repo_add_folder'),
    removeFolder: folderId => invoke('table_repo_remove_folder', { folderId }),
    scan: folderId => invoke('table_repo_scan', { folderId }),
    inspect: (folderId, fileName) => invoke('excel_form_inspect', { folderId, fileName }),
    read: (folderId, fileName, sheet) => invoke('excel_form_read', { folderId, fileName, sheet }),
    preview: (folderId, fileName, request) => invoke('excel_form_preview', { folderId, fileName, request }),
    write: (folderId, fileName, request) => invoke('excel_form_write', { folderId, fileName, request }),
    copyForDate: (folderId, fileName, date) => invoke('excel_form_copy_for_date', { folderId, fileName, date }),
    history: (folderId, fileName) => invoke('excel_form_history', { folderId, fileName }),
    // easyBASE (лише читання): журнал внесеного по всій теці, найновіші першими (типово 100, не більше
    // 500), і клітинки аркуша поза записами для «Перевірки заповнення».
    folderJournal: (folderId, limit) => invoke('excel_form_folder_journal',
      Number.isInteger(limit) ? { folderId, limit } : { folderId }),
    checkExtras: (folderId, fileName, sheet) => invoke('excel_form_check_extras', { folderId, fileName, sheet }),
    readDocument: (folderId, fileName) => invoke('doc_table_read', { folderId, fileName }),
    documentSnapshot: (folderId, fileName, date, edits) => invoke('doc_table_snapshot', { folderId, fileName, date, edits }),
    openInEditor: (folderId, fileName) => invoke('table_repo_open_in_editor', { folderId, fileName }),
    // EasyFLY → колектив (2б): свіжі рядки пілотів і журнал внесеного в теці.
    shareInbox: (refresh, cells) => invoke('collective_share_inbox', Array.isArray(cells) && cells.length
      ? { refresh: refresh === true, cells }
      : { refresh: refresh === true }),
    journalAppend: (folderId, rows) => invoke('table_repo_journal_append', { folderId, rows }),
  });
}

const FORMAT_LABELS = new Map([
  ['xlsx', 'Excel'],
  ['xls', 'Excel 97–2003'],
  ['docx', 'Word'],
  ['doc', 'Word 97–2003'],
]);

/** Позначка стану файла на плитці: { label, tone } ; tone 'ok' | 'view' | 'blocked'. */
export function fileChip(file) {
  if (file?.writable) return { label: 'Внесення даних', tone: 'ok' };
  if (file?.format === 'docx') return { label: 'Знімок за датою', tone: 'ok' };
  if (file?.format === 'xls') return { label: 'Лише перегляд', tone: 'view' };
  if (file?.format === 'doc') return { label: 'Перегляд в EasyDoc', tone: 'view' };
  return { label: 'Потрібне збереження у новому форматі', tone: 'blocked' };
}

const EDITOR_BY_FORMAT = new Map([['xlsx', 'EasyGreen'], ['xls', 'EasyGreen'], ['docx', 'EasyDoc'], ['doc', 'EasyDoc']]);

/** Редактор «Офісу» для файла теки: таблиці — «EasyGreen», документи — «EasyDoc»; інакше null. */
export function editorFor(file) {
  return EDITOR_BY_FORMAT.get(file?.format) ?? null;
}

/** Повідомлення після відкриття в редакторі: .xls і .doc не переписуються, лише «Зберегти як…». */
export function openedInEditorText(file) {
  const editor = editorFor(file) ?? 'редактора';
  const legacy = file?.format === 'xls' || file?.format === 'doc';
  return `«${file?.name ?? 'Файл'}» відкривається у вікні ${editor}.${legacy
    ? ' Сам файл не змінюється: зміни зберігайте «Зберегти як…» новим файлом .xlsx чи .docx.'
    : ' Копія до відкриття лежить в історії файла — «Зберегти» можна відкотити кнопкою «Повернути».'}`;
}

export function formatLabel(format) {
  return FORMAT_LABELS.get(format) ?? String(format ?? '');
}

/** Чи можна відкрити файл у вкладці (Word 97–2003 EasyWAR не читає). */
export function canOpen(file) {
  return file?.format === 'xlsx' || file?.format === 'xls' || file?.format === 'docx';
}

const collator = new Intl.Collator('uk', { sensitivity: 'base', numeric: true });

/** Файли за назвою; спершу ті, у які можна вносити дані. */
export function sortRepoFiles(files) {
  return [...(files ?? [])].sort((a, b) => Number(Boolean(b.writable)) - Number(Boolean(a.writable)) || collator.compare(a.name, b.name));
}

/** Записи форми групами за розділом (як у паперовій формі): [{ title, records }]. */
export function groupRecords(layout) {
  const groups = [];
  for (const record of layout?.records ?? []) {
    const title = (record.section ?? []).join(' · ') || 'Без розділу';
    let group = groups[groups.length - 1];
    if (!group || group.title !== title) {
      group = { title, records: [] };
      groups.push(group);
    }
    group.records.push(record);
  }
  return groups;
}

/** Фільтр записів за ПІБ / ключем. */
export function filterRecords(records, query) {
  const needle = String(query ?? '').trim().toLocaleLowerCase('uk');
  if (!needle) return records ?? [];
  return (records ?? []).filter(record => String(record.key ?? '').toLocaleLowerCase('uk').includes(needle));
}

/** Поля, які показує форма запису: ключові спершу (лише читання, крім вакантної посади), далі редаговані. */
export function formFields(layout) {
  const fields = layout?.fields ?? [];
  return [...fields.filter(field => field.key), ...fields.filter(field => !field.key && field.editable)];
}

const normalize = value => String(value ?? '').trim();

/**
 * Зміни для запису з чернетки форми: лише редаговані поля, значення яких відрізняється від
 * поточного. `draft` — { [fieldId]: текст }. → [{ fieldId, value }].
 */
export function buildChanges(layout, record, draft) {
  const fields = layout?.fields ?? [];
  const editable = new Set(fields.filter(field => field.editable && !field.key).map(field => field.id));
  // Вакантна посада: ключову графу (ПІБ) можна заповнити; порожнє поле означає «не змінювати».
  const vacantKeys = new Set(record?.vacant ? fields.filter(field => field.key).map(field => field.id) : []);
  const changes = [];
  for (const [fieldId, value] of Object.entries(draft ?? {})) {
    if (vacantKeys.has(fieldId)) {
      if (normalize(value)) changes.push({ fieldId, value: normalize(value) });
      continue;
    }
    if (!editable.has(fieldId)) continue;
    if (normalize(value) === normalize(record?.values?.[fieldId])) continue;
    changes.push({ fieldId, value: normalize(value) });
  }
  return changes;
}

/** Запит на запис: відбитки файла й шапки, щоб Rust відмовив, якщо файл змінили після читання. */
export function buildWriteRequest(view, record, changes, action = null) {
  return {
    sheet: view.layout.sheet,
    row: record.row,
    recordKey: record.key,
    expectedDigest: view.digest,
    expectedFingerprint: view.layout.fingerprint,
    changes,
    ...(record.isNew ? { newRecord: true } : {}),
    ...(action && RECORD_ACTIONS.has(action) && !record.isNew ? { action } : {}),
  };
}

/** Дії над записом без введення значень: «Звільнити посаду», «Видалити запис». */
export const RECORD_ACTIONS = new Set(['vacate', 'delete']);

/** Які дії доступні для запису: посаду звільняють лише в розрахунках з «№ з/п». */
export function recordActions(view, record) {
  if (!view?.writable || !record || record.isNew) return [];
  const actions = [];
  if (view.layout.kind !== 'fuel' && view.layout.numberColumn != null && !record.vacant) actions.push('vacate');
  actions.push('delete');
  return actions;
}

/**
 * Чернетка нового запису після запису-зразка `template` (останній у розділі): Rust вставить
 * рядки одразу після нього з тим самим оформленням і проставить «№ з/п».
 */
export function newRecordDraft(template) {
  return {
    row: template.row, rows: template.rows, key: template.key, section: template.section ?? [],
    values: {}, vacant: true, isNew: true,
  };
}

/** Останній запис кожного розділу — зразок для «Додати особу»: Map(назва розділу → запис). */
export function sectionTemplates(layout) {
  return new Map(groupRecords(layout).map(group => [group.title, group.records[group.records.length - 1]]));
}

/** Ключ нового запису так, як його складе Rust (кілька ключових граф — через « — »). */
export function draftKey(layout, draft) {
  return (layout?.fields ?? []).filter(field => field.key)
    .map(field => String(draft?.[field.id] ?? '').trim().split(/\s+/).filter(Boolean).join(' '))
    .join(' — ');
}

const WRITTEN_AS = new Map([
  ['number', 'число'],
  ['date', 'дата'],
  ['text', 'текст'],
  ['empty', 'порожньо'],
  ['row', 'рядки файла'],
  ['restore', 'як у копії'],
]);

/** Рядки «було → стане» для підтвердження. */
export function previewLines(preview) {
  return (preview?.cells ?? []).map(cell => ({
    reference: cell.reference,
    label: cell.label,
    before: cell.before === '' ? '—' : cell.before,
    after: cell.after === '' ? '—' : cell.after,
    kind: WRITTEN_AS.get(cell.writtenAs) ?? cell.writtenAs,
    warning: cell.warning ?? '',
  }));
}

/** Сьогоднішня дата як «дд.мм.рррр» (для копії за датою й знімка). */
export function todayText(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

/** Чи схожий текст на дату «дд.мм.рррр» або «дд.мм.рр». */
export function isDateText(text) {
  return /^\s*\d{1,2}\.\d{1,2}\.(\d{2}|\d{4})\s*$/.test(String(text ?? ''));
}

/** Чи відмовив Tauri через відсутній дозвіл на команду (capabilities). */
export function isPermissionError(error) {
  return /not allowed|denied|ACL/i.test(String(error?.message ?? error ?? ''));
}

export function errorText(error) {
  if (isPermissionError(error)) return 'Команди репозиторію таблиць ще не дозволені в цій збірці EasyWAR.';
  const text = String(error?.message ?? error ?? '').trim();
  return text || 'Невідома помилка.';
}

/** Підпис рядка журналу записів. */
export function journalLine(entry) {
  let cells = [];
  try {
    cells = JSON.parse(entry.cells ?? '[]');
  } catch {
    cells = [];
  }
  const when = String(entry.writtenAt ?? '').replace('T', ' ').slice(0, 16);
  const where = cells.length ? `клітинки ${cells.join(', ')}` : 'без змін клітинок';
  return `${when} · ${entry.recordKey} · ${where}`;
}

/** Підпис копії з теки історії: «2026-12-05_143012.xlsx» → «05.12.2026 14:30:12». */
export function copyLabel(name) {
  const match = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})(-\d+)?\./.exec(String(name ?? ''));
  if (!match) return String(name ?? '');
  const [, y, m, d, hh, mm, ss, n] = match;
  return `${d}.${m}.${y} ${hh}:${mm}:${ss}${n ? ` (${n.slice(1)})` : ''}`;
}

/** Запит «Повернути з історії»: файл стане таким, як копія; поточний стан ляже в історію. */
export function buildRestoreRequest(view, copyName) {
  return {
    sheet: view.layout.sheet,
    row: 0,
    recordKey: '',
    expectedDigest: view.digest,
    expectedFingerprint: view.layout.fingerprint,
    changes: [],
    restore: String(copyName ?? ''),
  };
}

/** Підписи дій із запису історії файла (поле `action` копії). */
export const HISTORY_ACTIONS = {
  edit: 'Правка',
  add: 'Новий запис',
  batch: 'Масове внесення',
  vacate: 'Звільнено посаду',
  delete: 'Видалено запис',
  restore: 'Повернуто файл з історії',
  undelete: 'Повернуто з кошика',
};

/**
 * Версія файла для списку «хто, коли, що»: копія з історії — це стан ДО запису, тож рядок
 * описує запис, що стався після неї. Копії без опису (старі, «Офіс») — лише час.
 */
export function versionLine(copy) {
  const when = copyLabel(copy?.fileName);
  const what = HISTORY_ACTIONS[copy?.action] ?? (copy?.action ? copy.action : 'Копія без опису');
  const parts = [when, what];
  if (copy?.record) parts.push(copy.record);
  if (copy?.author) parts.push(copy.author);
  const changes = (copy?.changes ?? [])
    .filter(change => change.label && change.label !== 'Видалений запис' && change.label !== 'Новий запис' && change.label !== 'Повернутий запис')
    .slice(0, 5)
    .map(change => `${change.label}: «${change.before}» → «${change.after}»`);
  const more = Math.max(0, (copy?.changeCount ?? 0) - (copy?.changes?.length ?? 0));
  return { title: parts.join(' · '), changes, more };
}

/**
 * Кошик: видалені записи, чия копія «до видалення» ще в історії, і яких уже немає у файлі.
 * → [{ copy, record, label }] — від найновішого.
 */
export function trashItems(copies, view) {
  const norm = key => String(key ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const present = new Set((view?.layout?.records ?? []).map(record => norm(record.key)));
  const seen = new Set();
  return (copies ?? [])
    .filter(copy => copy.action === 'delete' && copy.record && (!view || copy.sheet === view.layout.sheet))
    .filter(copy => {
      const key = norm(copy.record);
      if (present.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map(copy => ({
      copy: copy.fileName,
      record: copy.record,
      label: `${copy.record} · видалено ${copyLabel(copy.fileName)}${copy.author ? ` · ${copy.author}` : ''}`,
    }));
}

/** Запит «Повернути з кошика»: запис стане на своє місце з копії до видалення. */
export function buildUndeleteRequest(view, copyName, recordKey) {
  return {
    sheet: view.layout.sheet,
    row: 0,
    recordKey: String(recordKey ?? ''),
    expectedDigest: view.digest,
    expectedFingerprint: view.layout.fingerprint,
    changes: [],
    undelete: String(copyName ?? ''),
  };
}

/** Графи для масового внесення: редаговані, не ключові. */
export function bulkFields(layout) {
  return (layout?.fields ?? []).filter(field => field.editable && !field.key);
}

/**
 * Рядки масового внесення: записи з особою (без вакантних), у яких є ця графа, за розділом
 * (`section` — назва розділу або '' для всіх). → [{ record, section, current }].
 */
export function bulkRows(layout, fieldId, section = '') {
  const field = (layout?.fields ?? []).find(item => item.id === fieldId);
  return groupRecords(layout)
    .filter(group => !section || group.title === section)
    .flatMap(group => group.records
      .filter(record => !record.vacant && (!field || field.rowOffset < record.rows))
      .map(record => ({ record, section: group.title, current: normalize(record.values?.[fieldId]) })));
}

/**
 * Запит масового внесення в одну графу: `entries` — [{ record, value }]; порожнє значення
 * й незмінене значення пропускаються (очистити графу можна лише у формі запису).
 */
export function buildBatchRequest(view, fieldId, entries) {
  const batch = (entries ?? [])
    .filter(entry => normalize(entry.value) && normalize(entry.value) !== normalize(entry.record.values?.[fieldId]))
    .map(entry => ({ row: entry.record.row, recordKey: entry.record.key, changes: [{ fieldId, value: normalize(entry.value) }] }));
  return {
    sheet: view.layout.sheet,
    row: 0,
    recordKey: '',
    expectedDigest: view.digest,
    expectedFingerprint: view.layout.fingerprint,
    changes: [],
    batch,
  };
}

const SECOND_ROW = /\s*\(2-й рядок\)\s*$/;
const pathOf = label => String(label ?? '').replace(SECOND_ROW, '').split(' / ').map(part => part.trim()).filter(Boolean);

/**
 * Поля форми блоками, як у шапці паперової форми. Підпис «Група / рядок / графа» ділиться
 * на рівні; «(2-й рядок)» стає продовженням свого поля (`extras`). Повертає блоки:
 * - `{ type: 'grid', title, entries }` — прості поля поспіль;
 * - `{ type: 'matrix', title, rows, cols, cells }` — група «день/ніч × ПМУ/СМУ/мін»
 *   (`cells[row][col]` — запис поля), коли таблиця заповнена щонайменше на 70 % і граф до 6;
 * - `{ type: 'group', title, blocks }` — глибша група.
 * Запис поля: `{ field, label, extras }`, `label` — останній рівень підпису.
 */
export function fieldBlocks(fields) {
  const entries = [];
  for (const field of fields ?? []) {
    const parent = SECOND_ROW.test(field.label ?? '') && entries.findLast(entry => entry.field.label === String(field.label).replace(SECOND_ROW, ''));
    if (parent) parent.extras.push(field);
    else entries.push({ field, path: pathOf(field.label), extras: [] });
  }
  return blocksOf(entries, 0);
}

function blocksOf(entries, depth) {
  const blocks = [];
  let singles = null;
  for (let index = 0; index < entries.length;) {
    const entry = entries[index];
    if (entry.path.length - depth <= 1) {
      if (!singles) blocks.push(singles = { type: 'grid', title: '', entries: [] });
      singles.entries.push(leaf(entry, depth));
      index += 1;
      continue;
    }
    singles = null;
    const head = entry.path[depth];
    const members = [];
    while (index < entries.length && entries[index].path.length - depth > 1 && entries[index].path[depth] === head) members.push(entries[index++]);
    blocks.push(groupBlock(head, members, depth + 1));
  }
  return blocks;
}

function leaf(entry, depth) {
  return { field: entry.field, label: entry.path.slice(depth).join(' / ') || entry.field.label, extras: entry.extras };
}

function groupBlock(title, members, depth) {
  if (members.every(entry => entry.path.length - depth === 1)) {
    return { type: 'grid', title, entries: members.map(entry => leaf(entry, depth)) };
  }
  if (members.every(entry => entry.path.length - depth === 2)) {
    const rows = [...new Set(members.map(entry => entry.path[depth]))];
    const cols = [...new Set(members.map(entry => entry.path[depth + 1]))];
    if (rows.length > 1 && cols.length > 1 && cols.length <= 6 && members.length >= rows.length * cols.length * 0.7) {
      const cells = {};
      for (const entry of members) (cells[entry.path[depth]] ??= {})[entry.path[depth + 1]] = leaf(entry, depth + 1);
      return { type: 'matrix', title, rows, cols, cells };
    }
  }
  return { type: 'group', title, blocks: blocksOf(members, depth) };
}

const findField = (fields, pattern) => (fields ?? []).find(field => pattern.test(String(field.label ?? '')) && !SECOND_ROW.test(field.label ?? ''));
const flat = value => String(value ?? '').replace(/\s+/g, ' ').trim();

/**
 * Короткий опис запису для списку й шапки форми: звання, посада, наліт, ЛЛК.
 * → { rank, position, facts: [{ label, value }] } (порожні значення пропущено).
 */
export function recordSummary(layout, record) {
  const fields = layout?.fields ?? [];
  const value = pattern => {
    const field = findField(fields, pattern);
    return field ? flat(record?.values?.[field.id]) : '';
  };
  const facts = [
    { label: 'Загальний наліт', value: value(/^загальний наліт/i) },
    { label: 'ЛЛК', value: value(/^(ллк|влк)(\s|$)/i) },
    { label: 'Дата народження', value: value(/^дата народження/i) },
  ].filter(fact => fact.value);
  return { rank: value(/звання/i), position: value(/^посада/i), facts };
}

// Позначка: «+», «-», «V», місяць римськими (IV, VIII) або один-два знаки, крім двозначного числа.
const isMarkValue = value => /^[+\-–—✓vV]$/.test(value) || /^[IVX]{1,4}$/.test(value) || (value.length <= 2 && !/^\d{2}$/.test(value));

/**
 * Графи-позначки: тип `mark` або графи, де в усіх записах лише коротка позначка
 * («+», «-», «1», «V», місяць римськими «VII») чи порожньо, а хоча б в одному щось стоїть. → Set id полів.
 */
export function markFieldIds(layout) {
  const ids = new Set();
  const empty = [];
  for (const field of layout?.fields ?? []) {
    if (field.key) continue;
    if (field.kind === 'mark') { ids.add(field.id); continue; }
    if (field.kind === 'date' || field.kind === 'number') continue;
    const values = (layout.records ?? []).map(record => flat(record.values?.[field.id])).filter(Boolean);
    if (!values.length) empty.push(field);
    else if (values.every(isMarkValue)) ids.add(field.id);
  }
  // Порожня графа серед позначок тієї самої групи (на будь-якому рівні підпису) — теж позначка.
  const ancestors = field => {
    const path = pathOf(field.label);
    return path.slice(0, -1).map((_, index) => path.slice(0, index + 1).join(' / '));
  };
  const markGroups = new Set((layout?.fields ?? []).filter(field => ids.has(field.id)).flatMap(ancestors));
  for (const field of empty) if (ancestors(field).some(group => markGroups.has(group))) ids.add(field.id);
  return ids;
}
