// Репозиторій таблиць «Робочого середовища» (вкладка «Таблиці»): чиста логіка без DOM і Tauri.
// Тека користувача лишається на своєму місці: EasyWAR читає її файли й вносить дані у форми
// (.xlsx) точково, з резервною копією перед кожним записом (src-tauri/src/excel_forms). Тут —
// виклики команд з точними назвами й ключами, підписи стану файлів, групування записів за
// розділами, побудова змін «було → стане» й текст помилок. Перевірка — tests/workspace-tables.test.mjs.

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
    readDocument: (folderId, fileName) => invoke('doc_table_read', { folderId, fileName }),
    documentSnapshot: (folderId, fileName, date, edits) => invoke('doc_table_snapshot', { folderId, fileName, date, edits }),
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
  return { label: 'Потрібне збереження у новому форматі', tone: 'blocked' };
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
