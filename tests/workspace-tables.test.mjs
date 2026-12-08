// Вкладка «Таблиці» «Робочого середовища»: чиста логіка (tables-core.js) і текстові контракти
// з командами Rust (excel_forms/commands.rs, build.rs, реєстрація в lib.rs). Лише синтетичні дані.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  buildBatchRequest, bulkFields, bulkRows, buildChanges, buildWriteRequest, canOpen, editorFor, openedInEditorText, draftKey, newRecordDraft, recordActions, sectionTemplates, errorText, fileChip, filterRecords, formFields, groupRecords,
  isDateText, isPermissionError, journalLine, previewLines, sortRepoFiles, tablesApi, todayText, buildRestoreRequest, copyLabel, versionLine, trashItems, buildUndeleteRequest, tabKeyTarget } from '../src/workspace/tables-core.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const COMMANDS = [
  'table_repo_list_folders', 'table_repo_add_folder', 'table_repo_remove_folder', 'table_repo_scan',
  'excel_form_inspect', 'excel_form_read', 'excel_form_preview', 'excel_form_write',
  'excel_form_copy_for_date', 'excel_form_history', 'doc_table_read', 'doc_table_snapshot',
  'table_repo_journal_append', 'excel_form_folder_journal', 'excel_form_check_extras',
];

const layout = {
  sheet: 'БР',
  fingerprint: 'f'.repeat(64),
  fields: [
    { id: 'C', label: 'П.І.Б.', key: true, editable: false, kind: 'text', columnLetter: 'C', rowOffset: 0 },
    { id: 'E', label: 'Наліт', key: false, editable: true, kind: 'number', columnLetter: 'E', rowOffset: 0 },
    { id: 'G+1', label: 'Дата ВЛК', key: false, editable: true, kind: 'date', columnLetter: 'G', rowOffset: 1 },
    { id: 'H', label: 'Разом', key: false, editable: false, kind: 'number', columnLetter: 'H', rowOffset: 0 },
  ],
  records: [
    { row: 8, rows: 2, key: 'Тестенко Іван Іванович', section: ['1 АЕ', 'Ланка 1'], vacant: false, values: { C: 'Тестенко Іван Іванович', E: '12.5', 'G+1': '01.02.2026' } },
    { row: 10, rows: 2, key: 'Прикладенко Петро', section: ['1 АЕ', 'Ланка 1'], vacant: false, values: { E: '3' } },
    { row: 14, rows: 2, key: '', section: ['2 АЕ'], vacant: true, values: {} },
  ],
};

test('tablesApi викликає команди з точними назвами й ключами camelCase', async () => {
  const calls = [];
  const api = tablesApi(async (name, args) => { calls.push([name, args]); return null; });
  await api.folders();
  await api.addFolder();
  await api.removeFolder('folder-1');
  await api.scan('folder-1');
  await api.inspect('folder-1', 'Форма.xlsx');
  await api.read('folder-1', 'Форма.xlsx', 'БР');
  await api.preview('folder-1', 'Форма.xlsx', { sheet: 'БР' });
  await api.write('folder-1', 'Форма.xlsx', { sheet: 'БР' });
  await api.copyForDate('folder-1', 'Форма.xlsx', '04.12.2026');
  await api.history('folder-1', 'Форма.xlsx');
  await api.readDocument('folder-1', 'Довідка.docx');
  await api.documentSnapshot('folder-1', 'Довідка.docx', '04.12.2026', []);
  await api.journalAppend('folder-1', [{ who: 'Тестенко І.П.' }]);
  await api.folderJournal('folder-1', 50);
  await api.checkExtras('folder-1', 'Форма.xlsx', 'БР');
  assert.deepEqual(calls.map(([name]) => name), COMMANDS);
  assert.deepEqual(calls[12][1], { folderId: 'folder-1', rows: [{ who: 'Тестенко І.П.' }] });
  assert.deepEqual(calls[13][1], { folderId: 'folder-1', limit: 50 });
  assert.deepEqual(calls[14][1], { folderId: 'folder-1', fileName: 'Форма.xlsx', sheet: 'БР' });
  await api.shareInbox(true);
  await api.shareInbox('так');
  await api.shareInbox(true, [{ person: 'тестенко і п', who: 'Тестенко Іван', rank: '', label: 'Посада', before: 'а', after: 'б' }]);
  await api.shareInbox(true, []);
  assert.deepEqual(calls.slice(15), [
    ['collective_share_inbox', { refresh: true }], ['collective_share_inbox', { refresh: false }],
    ['collective_share_inbox', { refresh: true, cells: [{ person: 'тестенко і п', who: 'Тестенко Іван', rank: '', label: 'Посада', before: 'а', after: 'б' }] }],
    ['collective_share_inbox', { refresh: true }],
  ]);
  assert.deepEqual(calls[2][1], { folderId: 'folder-1' });
  assert.deepEqual(calls[5][1], { folderId: 'folder-1', fileName: 'Форма.xlsx', sheet: 'БР' });
  assert.deepEqual(calls[8][1], { folderId: 'folder-1', fileName: 'Форма.xlsx', date: '04.12.2026' });
  assert.deepEqual(calls[11][1], { folderId: 'folder-1', fileName: 'Довідка.docx', date: '04.12.2026', edits: [] });
  // Без ліміту — типовий ліміт Rust (100); нецілі значення не передаються.
  await api.folderJournal('folder-1');
  await api.folderJournal('folder-1', '20');
  assert.deepEqual(calls.slice(-2), [
    ['excel_form_folder_journal', { folderId: 'folder-1' }],
    ['excel_form_folder_journal', { folderId: 'folder-1' }],
  ]);
});

test('кожна команда вкладки є в Rust: функція, build.rs і реєстрація в lib.rs', async () => {
  const commands = await read('src-tauri/src/excel_forms/commands.rs');
  const build = await read('src-tauri/build.rs');
  const lib = await read('src-tauri/src/lib.rs');
  for (const name of COMMANDS) {
    assert.match(commands, new RegExp(`#\\[tauri::command\\]\\npub\\(crate\\) async fn ${name}\\(`), name);
    assert.ok(build.includes(`"${name}",`), `build.rs: ${name}`);
    assert.match(lib, new RegExp(`\\n {12}${name},\\n`), `lib.rs: ${name}`);
  }
  // Лише головне вікно: кожна команда перевіряє мітку вікна.
  const bodies = commands.split('#[tauri::command]').slice(1);
  assert.equal(bodies.length, COMMANDS.length);
  for (const body of bodies) assert.match(body, /main_window\(&window\)\?;/);
});

test('позначка стану файла й можливість відкрити', () => {
  assert.deepEqual(fileChip({ format: 'xlsx', writable: true }), { label: 'Внесення даних', tone: 'ok' });
  assert.equal(fileChip({ format: 'docx', writable: false }).label, 'Знімок за датою');
  assert.equal(fileChip({ format: 'xls', writable: false }).tone, 'view');
  assert.deepEqual(fileChip({ format: 'doc', writable: false }), { label: 'Перегляд в EasyDoc', tone: 'view' });
  assert.equal(editorFor({ format: 'xlsx' }), 'EasyGreen');
  assert.equal(editorFor({ format: 'xls' }), 'EasyGreen');
  assert.equal(editorFor({ format: 'docx' }), 'EasyDoc');
  assert.equal(editorFor({ format: 'doc' }), 'EasyDoc');
  assert.equal(editorFor({ format: 'pdf' }), null);
  assert.match(openedInEditorText({ name: 'Д_1.doc', format: 'doc' }), /EasyDoc.*Сам файл не змінюється/);
  assert.match(openedInEditorText({ name: 'ПММ.xlsx', format: 'xlsx' }), /EasyGreen.*Повернути/);
  assert.equal(canOpen({ format: 'doc' }), false);
  assert.equal(canOpen({ format: 'xls' }), true);
});

test('файли: спершу ті, у які можна вносити дані, далі за назвою', () => {
  const sorted = sortRepoFiles([
    { name: 'Б.xls', writable: false },
    { name: 'В.xlsx', writable: true },
    { name: 'А.xlsx', writable: true },
  ]);
  assert.deepEqual(sorted.map(file => file.name), ['А.xlsx', 'В.xlsx', 'Б.xls']);
});

test('записи групуються за розділами й шукаються за ПІБ', () => {
  const groups = groupRecords(layout);
  assert.deepEqual(groups.map(group => [group.title, group.records.length]), [['1 АЕ · Ланка 1', 2], ['2 АЕ', 1]]);
  assert.deepEqual(filterRecords(layout.records, 'прикладенко').map(record => record.row), [10]);
  assert.equal(filterRecords(layout.records, '  ').length, 3);
});

test('форма: ключові поля спершу, підсумкові без редагування не показуються', () => {
  assert.deepEqual(formFields(layout).map(field => field.id), ['C', 'E', 'G+1']);
});

test('зміни: лише редаговані поля, що відрізняються від файла', () => {
  const record = layout.records[0];
  const changes = buildChanges(layout, record, { C: 'Інше прізвище', E: ' 12.5 ', 'G+1': '04.12.2026', H: '99' });
  assert.deepEqual(changes, [{ fieldId: 'G+1', value: '04.12.2026' }]);
  const request = buildWriteRequest({ digest: 'd'.repeat(64), layout }, record, changes);
  assert.deepEqual(request, {
    sheet: 'БР', row: 8, recordKey: 'Тестенко Іван Іванович',
    expectedDigest: 'd'.repeat(64), expectedFingerprint: 'f'.repeat(64), changes,
  });
});

test('«було → стане» з підписами типу запису', () => {
  const lines = previewLines({ cells: [
    { reference: 'G9', fieldId: 'G+1', label: 'Дата ВЛК', before: '01.02.2026', after: '04.12.2026', writtenAs: 'date', warning: null },
    { reference: 'E8', fieldId: 'E', label: 'Наліт', before: '', after: '14', writtenAs: 'number', warning: 'Стовпець змішаний' },
  ] });
  assert.deepEqual(lines[0], { reference: 'G9', label: 'Дата ВЛК', before: '01.02.2026', after: '04.12.2026', kind: 'дата', warning: '' });
  assert.equal(lines[1].before, '—');
  assert.equal(lines[1].kind, 'число');
  assert.equal(lines[1].warning, 'Стовпець змішаний');
});

test('дата, журнал і помилки', () => {
  assert.equal(todayText(new Date(2026, 11, 4)), '04.12.2026');
  assert.ok(isDateText('04.12.2026'));
  assert.ok(isDateText('4.12.26'));
  assert.ok(!isDateText('2026-12-04'));
  assert.equal(
    journalLine({ writtenAt: '2026-12-04T21:30:00Z', recordKey: 'Тестенко І.', cells: '["E8","G9"]' }),
    '2026-12-04 21:30 · Тестенко І. · клітинки E8, G9',
  );
  assert.ok(isPermissionError('Command excel_form_read not allowed by ACL'));
  assert.match(errorText(new Error('Command table_repo_scan not allowed by ACL')), /не дозволені/);
  assert.equal(errorText('файл відкрито в Excel'), 'файл відкрито в Excel');
});

test('таблиці — окремий застосунок easyBASE, вкладки «Таблиці» в оболонці немає', async () => {
  const html = await read('src/workspace/index.html');
  const shell = await read('src/workspace/workspace.js');
  assert.doesNotMatch(html, /ws-tab-tables|id="ws-tables"/);
  assert.doesNotMatch(shell, /import\('\.\/tables\.js'\)/);
  const app = await read('src/workspace/easybase/app.js');
  assert.match(app, /export const contract = 1;/);
  assert.match(app, /export async function mount\(container\)/);
  assert.match(app, /import \{ mountTables \} from '\.\.\/tables\.js';/);
  assert.match(app, /лише в застосунку EasyWAR/);
  const ui = await read('src/workspace/tables.js');
  assert.ok(!/innerHTML/.test(ui), 'DOM лише через createElement і textContent');
});

test('easyBASE: конструктор дашборда питає «Прийняти зміни?» до зміни вкладки й теки, «← Розділи» і закриття оболонкою', async () => {
  const app = await read('src/workspace/easybase/app.js');
  const tables = await read('src/workspace/tables.js');
  // mount повертає { unmount, isDirty, beforeClose }: оболонка (requestCloseApp) питає перед закриттям, поки є
  // неприйняті зміни (Q8), тим самим діалогом «Прийняти зміни?», що й «← Розділи» (beforeClose = leave()).
  assert.match(app, /return \{ unmount: \(\) => container\.replaceChildren\(\), isDirty: \(\) => mounted\.isDirty\(\), beforeClose: \(\) => mounted\.leave\(\) \};/);
  // «← Розділи» спершу виходить із конструктора (діалог у сторінці), і лише тоді просить оболонку закрити.
  assert.match(app, /if \(!\(await beforeClose\(\)\)\) return;\n\s*window\.parent\?\.EW_WORKSPACE\?\.requestClose\?\.\(\);/);
  assert.match(app, /brandBar\(\(\) => \(mounted \? mounted\.leave\(\) : Promise\.resolve\(true\)\)\)/);
  // tables.js: інша вкладка, інша тека й «Додати теку…» — через afterDashboard; назовні — leave і isDirty.
  assert.match(tables, /if \(mode === state\.mode\) go\(\);\n\s*else afterDashboard\(go\);/);
  assert.match(tables, /afterDashboard\(\(\) => \{ pick\.value = folderId; go\(\); \}\);/);
  assert.match(tables, /button\('Додати теку…', \(\) => afterDashboard\(\(\) => run\(async \(\) => \{/);
  assert.match(tables, /leave: leaveDashboard,\n\s*isDirty: dashboardDirty,/);
  assert.match(tables, /const dashboardDirty = \(\) => Boolean\(dashboard\?\.current\?\.isDirty\?\.\(\)\);/);
  assert.match(tables, /entry\.current = view;/);
});

test('вакантна посада: ПІБ нової особи стає зміною, порожнє поле — ні', () => {
  const vacant = { row: 12, rows: 2, key: 'вакант', section: [], vacant: true, values: { 'G+1': '' } };
  assert.deepEqual(buildChanges(layout, vacant, { C: '  Новенко Олег Олегович ', 'G+1': '05.12.2026' }), [
    { fieldId: 'C', value: 'Новенко Олег Олегович' },
    { fieldId: 'G+1', value: '05.12.2026' },
  ]);
  assert.deepEqual(buildChanges(layout, vacant, { C: '   ' }), []);
  // Ключ зайнятої посади, як і раніше, не змінюється.
  assert.deepEqual(buildChanges(layout, layout.records[0], { C: 'Інше прізвище' }), []);
});

test('нова особа: зразок — останній запис розділу, запит із newRecord і ПІБ', () => {
  const templates = sectionTemplates(layout);
  assert.equal(templates.get('1 АЕ · Ланка 1').row, 10);
  const draft = newRecordDraft(templates.get('1 АЕ · Ланка 1'));
  assert.equal(draft.isNew, true);
  const changes = buildChanges(layout, draft, { C: ' Новенко  Олег ', E: '7', 'G+1': '' });
  assert.deepEqual(changes, [{ fieldId: 'C', value: 'Новенко  Олег' }, { fieldId: 'E', value: '7' }]);
  const request = buildWriteRequest({ digest: 'd'.repeat(64), layout }, draft, changes);
  assert.equal(request.newRecord, true);
  assert.equal(request.row, 10);
  assert.equal(request.recordKey, 'Прикладенко Петро');
  assert.equal('newRecord' in buildWriteRequest({ digest: 'd', layout }, layout.records[0], []), false);
  assert.equal(draftKey(layout, { C: ' Новенко  Олег ' }), 'Новенко Олег');
});

test('вкладка: кнопка «Додати особу» в кожному розділі записуваного файла', async () => {
  const tables = await read('src/workspace/tables.js');
  for (const text of ['+ Додати особу', '+ Додати рядок', 'newRecordDraft', 'sectionTemplates', 'Нова особа']) {
    assert.ok(tables.includes(text), `немає «${text}» у tables.js`);
  }
});

test('звільнити посаду й видалити запис: доступні дії й запит із action', () => {
  const view = { digest: 'd'.repeat(64), writable: true, layout: { ...layout, kind: 'roster', numberColumn: 1 } };
  assert.deepEqual(recordActions(view, layout.records[0]), ['vacate', 'delete']);
  assert.deepEqual(recordActions(view, layout.records[2]), ['delete'], 'вакантну посаду не звільняють');
  assert.deepEqual(recordActions({ ...view, layout: { ...layout, kind: 'fuel', numberColumn: null } }, layout.records[0]), ['delete']);
  assert.deepEqual(recordActions({ ...view, writable: false }, layout.records[0]), []);
  assert.deepEqual(recordActions(view, newRecordDraft(layout.records[1])), []);
  const request = buildWriteRequest(view, layout.records[0], [], 'delete');
  assert.equal(request.action, 'delete');
  assert.deepEqual(request.changes, []);
  assert.equal('action' in buildWriteRequest(view, layout.records[0], [], 'drop'), false);
  assert.equal('action' in buildWriteRequest(view, newRecordDraft(layout.records[1]), [], 'delete'), false);
});

test('вкладка й Rust: кнопки «Звільнити посаду» / «Видалити запис» і дія у WriteRequest', async () => {
  const tables = await read('src/workspace/tables.js');
  for (const text of ['Звільнити посаду', 'Видалити запис', 'Видалити рядок', 'recordActions', 'ws-danger']) {
    assert.ok(tables.includes(text), `немає «${text}» у tables.js`);
  }
  const rust = await read('src-tauri/src/excel_forms/mod.rs');
  assert.match(rust, /pub action: RecordAction/);
  assert.match(rust, /#\[serde\(rename_all = "camelCase"\)\]\npub enum RecordAction/);
});

test('масове внесення: графи, рядки за розділом і пакетний запит', () => {
  assert.deepEqual(bulkFields(layout).map(field => field.id), ['E', 'G+1']);
  const all = bulkRows(layout, 'E');
  assert.deepEqual(all.map(row => row.record.row), [8, 10], 'вакантні посади не беруть участі');
  assert.deepEqual(bulkRows(layout, 'E', '2 АЕ'), []);
  assert.equal(all[0].current, '12.5');
  const view = { digest: 'd'.repeat(64), layout };
  const request = buildBatchRequest(view, 'E', [
    { record: layout.records[0], value: ' 20 ' },
    { record: layout.records[1], value: '3' },   // без змін — пропуск
    { record: layout.records[1], value: '' },    // порожнє — «не змінювати»
  ]);
  assert.deepEqual(request.batch, [{ row: 8, recordKey: 'Тестенко Іван Іванович', changes: [{ fieldId: 'E', value: '20' }] }]);
  assert.equal(request.expectedDigest, view.digest);
  assert.deepEqual(request.changes, []);
});

test('вкладка й Rust: «Масове внесення» — пакет у WriteRequest без нової команди', async () => {
  const tables = await read('src/workspace/tables.js');
  for (const text of ['Масове внесення', 'Заповнити позначені', 'buildBatchRequest', "action: 'batch'"]) {
    assert.ok(tables.includes(text), `немає «${text}» у tables.js`);
  }
  const rust = await read('src-tauri/src/excel_forms/mod.rs');
  assert.match(rust, /pub batch: Vec<BatchItem>/);
  assert.match(rust, /fn prepare_batch/);
});

test('«Повернути з історії»: підпис копії, запит і текстові контракти', async () => {
  assert.equal(copyLabel('2026-12-05_143012.xlsx'), '05.12.2026 14:30:12');
  assert.equal(copyLabel('2026-12-05_143012-2.xlsx'), '05.12.2026 14:30:12 (2)');
  assert.equal(copyLabel('інше.xlsx'), 'інше.xlsx');
  const view = { digest: 'd1', layout: { sheet: 'БР', fingerprint: 'f1' } };
  assert.deepEqual(buildRestoreRequest(view, '2026-12-05_143012.xlsx'), {
    sheet: 'БР', row: 0, recordKey: '', expectedDigest: 'd1', expectedFingerprint: 'f1', changes: [], restore: '2026-12-05_143012.xlsx',
  });
  const ui = await read('src/workspace/tables.js');
  assert.match(ui, /Повернути стан до цього запису/);
  assert.ok(ui.includes("button(record ? 'Повернути запис' : 'Повернути файл'"));
  assert.match(ui, /Кошик \(/);
  const rust = await read('src-tauri/src/excel_forms/mod.rs');
  assert.match(rust, /fn prepare_undelete/);
  assert.match(rust, /pub restore: String/);
  assert.match(rust, /fn prepare_restore/);
  assert.match(await read('src-tauri/src/excel_forms/files.rs'), /pub fn history_copy_path/);
});

test('Таблиці: версії файла кажуть, хто, коли й що змінив', () => {
  const line = versionLine({
    fileName: '2026-12-08_101500.xlsx', action: 'edit', record: 'Тестенко Т. Т.', author: 'Синтетичний',
    changes: [{ reference: 'G9', label: 'Наліт', before: '10', after: '12' }], changeCount: 3,
  });
  assert.equal(line.title, '08.12.2026 10:15:00 · Правка · Тестенко Т. Т. · Синтетичний');
  assert.deepEqual(line.changes, ['Наліт: «10» → «12»']);
  assert.equal(line.more, 2);
  assert.equal(versionLine({ fileName: '2026-12-08_101500.xlsx' }).title, '08.12.2026 10:15:00 · Копія без опису');
});

test('Таблиці: кошик показує видалені записи, яких уже немає у файлі', () => {
  const view = { digest: 'd', layout: { sheet: 'БР', fingerprint: 'f', records: [{ key: 'Іваненко І. І.' }] } };
  const copies = [
    { fileName: '2026-12-08_120000-1.xlsx', action: 'delete', record: 'Петренко П. П.', sheet: 'БР', author: 'А' },
    { fileName: '2026-12-08_120000.xlsx', action: 'delete', record: 'Петренко П. П.', sheet: 'БР' },
    { fileName: '2026-12-08_110000.xlsx', action: 'delete', record: 'іваненко  і. і.', sheet: 'БР' },
    { fileName: '2026-12-08_100000.xlsx', action: 'delete', record: 'Сидоренко С. С.', sheet: 'Інший' },
    { fileName: '2026-12-08_090000.xlsx', action: 'edit', record: 'Коваль К. К.', sheet: 'БР' },
  ];
  const items = trashItems(copies, view);
  assert.equal(items.length, 1);
  assert.equal(items[0].copy, '2026-12-08_120000-1.xlsx');
  assert.equal(items[0].label, 'Петренко П. П. · видалено 08.12.2026 12:00:00 (1) · А');
  assert.deepEqual(buildUndeleteRequest(view, items[0].copy, items[0].record), {
    sheet: 'БР', row: 0, recordKey: 'Петренко П. П.', expectedDigest: 'd', expectedFingerprint: 'f',
    changes: [], undelete: '2026-12-08_120000-1.xlsx',
  });
});

test('«Прибрати теку»: документ easyBASE і записи теки в знаках прибрано, інші теки не зачеплено', async () => {
  const { forgetFolderData } = await import('../src/workspace/tables.js');
  const data = new Map([
    ['tables.easybase.folder-0001', '{"format":"easywar.easybase-folder"}'],
    ['tables.easybase.folder-0002', '{"format":"easywar.easybase-folder"}'],
    ['tables.emblems', JSON.stringify({ 'folder-0001': 'custom', 'folder-0002': 'znak-1' })],
    ['tables.emblem-images', JSON.stringify({ 'folder-0001': 'data:image/png;base64,AAAA' })],
  ]);
  const calls = [];
  const profile = {
    available: true,
    read: async key => { calls.push(['read', key]); return data.has(key) ? { key, value: data.get(key) } : null; },
    write: async (key, value) => { calls.push(['write', key]); data.set(key, value); },
    remove: async key => { calls.push(['remove', key]); return data.delete(key); },
  };
  await forgetFolderData(profile, 'folder-0001');
  assert.deepEqual([...data.keys()].sort(), ['tables.easybase.folder-0002', 'tables.emblems']);
  assert.deepEqual(JSON.parse(data.get('tables.emblems')), { 'folder-0002': 'znak-1' });
  assert.ok(calls.some(call => call[0] === 'remove' && call[1] === 'tables.emblem-images'), 'порожній запис прибирається');
  calls.length = 0;
  await forgetFolderData(profile, 'folder-0003');
  assert.deepEqual(calls.filter(call => call[0] !== 'read'), [['remove', 'tables.easybase.folder-0003']], 'теки немає в знаках — нічого не переписуємо');
  const locked = { available: true, read: async () => { throw new Error('дані профілю заблоковані'); }, write: async () => { throw new Error('x'); }, remove: async () => { throw new Error('x'); } };
  await forgetFolderData(locked, 'folder-0002');
  await forgetFolderData({ available: false }, 'folder-0002');
});

test('«Прибрати теку»: дашборд теки записує відкладений розклад до стирання — tables.easybase.<id> не повертається', async () => {
  const { closeFolderDashboard, forgetFolderData } = await import('../src/workspace/tables.js');
  const { createEasybaseStore, createMemory } = await import('../src/workspace/easybase/easybase-store.js');
  const { defaultState } = await import('../src/workspace/easybase/easybase-state-core.js');
  const scenario = async closeFirst => {
    const data = new Map();
    const calls = [];
    const profile = {
      available: true,
      read: async key => (data.has(key) ? { key, value: data.get(key) } : null),
      write: async (key, value) => { calls.push(['write', key]); data.set(key, value); },
      remove: async key => { calls.push(['remove', key]); return data.delete(key); },
    };
    let fire = null;
    const timers = { setTimeout: fn => { fire = fn; return 1; }, clearTimeout: () => { fire = null; } };
    const store = createEasybaseStore({ profile, folderId: 'folder-0001', today: '2026-12-07', timers, memory: createMemory() });
    let disposed = 0;
    const dashboard = { folderId: 'folder-0001', view: Promise.resolve({ dispose: () => { disposed += 1; return store.dispose(); } }) };
    store.save(defaultState('2026-12-07')); // зміна розкладу менш як за 400 мс до «Прибрати»
    if (closeFirst) {
      assert.equal(await closeFolderDashboard({ folderId: 'folder-0002', view: dashboard.view }, 'folder-0001'), false, 'чужа тека — не чіпаємо');
      assert.equal(await closeFolderDashboard(dashboard, 'folder-0001'), true);
      await forgetFolderData(profile, 'folder-0001');
    } else {
      await forgetFolderData(profile, 'folder-0001');
      await (await dashboard.view).dispose();
    }
    fire?.();
    await new Promise(resolve => setTimeout(resolve, 0));
    return { data, calls, disposed };
  };
  const fixed = await scenario(true);
  assert.equal(fixed.disposed, 1, 'дашборд закрито');
  assert.equal(fixed.data.has('tables.easybase.folder-0001'), false, 'документа теки після «Прибрати» немає');
  const last = fixed.calls.map(call => call.join(' ')).lastIndexOf('remove tables.easybase.folder-0001');
  assert.ok(last >= 0 && !fixed.calls.slice(last + 1).some(call => call[0] === 'write' && call[1] === 'tables.easybase.folder-0001'), 'після стирання запису немає');
  // Старий порядок (стерти, потім закрити) повертав документ — саме це й виправлено.
  assert.equal((await scenario(false)).data.has('tables.easybase.folder-0001'), true);
  assert.equal(await closeFolderDashboard(null, 'folder-0001'), false);
  assert.equal(await closeFolderDashboard({ folderId: 'folder-0001', view: Promise.reject(new Error('не відкрився')) }, 'folder-0001'), true, 'дашборд не відкрився — не заважає');
});

test('вкладка: «Прибрати теку» чистить дані теки; ключ знака — tables.emblem-images; опитувач EasyFLY — через readFolderBooks і лише з activate()', async () => {
  const tables = await read('src/workspace/tables.js');
  // Дашборд теки закривається (відкладений запис і слухачі) до того, як дані теки стерто.
  assert.match(tables, /await api\.removeFolder\(removed\);[\s\S]{0,400}?const closing = dashboard\?\.folderId === removed \? dashboard : null;\n\s*if \(closing\) \{\n\s*dashboard = null;\n\s*dashHost\.replaceChildren\(\);\n\s*\}\n\s*await closeFolderDashboard\(closing, removed\);\n\s*forgetFolder\(removed\);\n\s*await forgetFolderData\(profile, removed\);/);
  assert.match(tables, /const EMBLEMS_KEY = 'tables\.emblems';/);
  assert.match(tables, /const EMBLEM_IMAGES_KEY = 'tables\.emblem-images';/);
  assert.doesNotMatch(tables, /'tables\.emblemImages'/);
  assert.match(tables, /import \{ forgetFolderDocument \} from '\.\/easybase\/easybase-store\.js';/);
  assert.match(tables, /import \{ forgetFolder, forgetFolderFile, readFolderBooks \} from '\.\/tables-folder-read\.js';/);
  const poll = tables.slice(tables.indexOf('async function pollEasyfly('), tables.indexOf('function startEasyfly('));
  assert.match(poll, /readFolderBooks\(api, folderId, \{ sort: sortRepoFiles \}\)/);
  assert.equal((tables.match(/startEasyfly\(\);/g) ?? []).length, 1, 'один виклик startEasyfly');
  assert.match(tables, /activate: async \(\) => \{ await run\(loadFolders\); startEasyfly\(\); \}/);
});

test('вкладки теки: Дашборд / Льотний склад / Файли — tablist зі стрілками, Home, End і «котячим» фокусом', async () => {
  // Стрілки ліворуч і праворуч ідуть по колу, Home і End — до крайніх вкладок, решта клавіш не наша.
  assert.equal(tabKeyTarget('ArrowRight', 0, 3), 1);
  assert.equal(tabKeyTarget('ArrowRight', 2, 3), 0);
  assert.equal(tabKeyTarget('ArrowLeft', 0, 3), 2);
  assert.equal(tabKeyTarget('ArrowLeft', 2, 3), 1);
  assert.equal(tabKeyTarget('Home', 2, 3), 0);
  assert.equal(tabKeyTarget('End', 0, 3), 2);
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', ' ', 'Tab', 'a']) assert.equal(tabKeyTarget(key, 1, 3), -1, key);
  assert.equal(tabKeyTarget('ArrowRight', 0, 0), -1);
  const tables = await read('src/workspace/tables.js');
  assert.match(tables, /const MODES = \[\['dash', 'Дашборд'\], \['people', 'Льотний склад'\], \['files', 'Файли'\]\];/);
  assert.match(tables, /role: 'tablist', 'aria-label': 'Вигляд теки'/);
  assert.match(tables, /role: 'tab', id: tabId\(mode\)/);
  assert.match(tables, /'aria-selected': String\(state\.mode === mode\), 'aria-controls': PANEL_ID, tabindex: state\.mode === mode \? '0' : '-1'/);
  assert.match(tables, /const next = tabKeyTarget\(event\.key, index, MODES\.length\);/);
  assert.match(tables, /panel\.setAttribute\('role', 'tabpanel'\);/);
  assert.match(tables, /panel\.setAttribute\('aria-labelledby', tabId\(state\.mode\)\);/);
  assert.doesNotMatch(tables, /aria-pressed': String\(state\.mode/, 'вкладки — не кнопки-перемикачі');
  // Опитувач EasyFLY: записав — дашборд перечитує теку; ні (і поза колективом, коли такт виходить раніше) —
  // у finally лише перевіряє, чи файли не змінили.
  const poll = tables.slice(tables.indexOf('async function pollEasyfly('), tables.indexOf('function startEasyfly('));
  assert.match(poll, /if \(written\) \{\n\s*refreshed = true;\n\s*dashboard\?\.view\?\.then\(view => view\?\.refresh\(\)\);/);
  const tail = poll.slice(poll.indexOf('} finally {'));
  assert.match(tail, /if \(!refreshed\) dashboard\?\.view\?\.then\(view => view\?\.checkStale\(\)\);/);
  // Інша тека — попередній дашборд записує розклад і знімає слухачі.
  assert.match(tables, /dashboard\?\.view\?\.then\(view => view\?\.dispose\(\)\);/);
});

test('«Файли»: плитки easyBASE і панель «Стовпці» над редактором запису; рішення лише в документ теки', async () => {
  const tables = await read('src/workspace/tables.js');
  const files = await read('src/workspace/easybase/easybase-files.js');
  assert.match(tables, /import \{ columnsBlock, filesBlock \} from '\.\/easybase\/easybase-files\.js';/);
  // Плитки беруть дані з ядра дашборда теки (воно монтується і на «Файлах»), кнопки мають data-fk.
  const tiles = tables.slice(tables.indexOf('function fileTiles('), tables.indexOf('function editorButton('));
  assert.match(tiles, /ensureDashboard\(\);/);
  assert.match(tiles, /return filesBlock\(\{/);
  assert.match(tiles, /info: view\?\.files\?\.info\(\) \?\? null/);
  assert.match(tiles, /'data-fk': `file-open:\$\{file\.name\}`, 'aria-label': `Відкрити: \$\{file\.name\}`/);
  assert.match(tiles, /editorButton\(file, \{ class: 'eb-btn eb-btn--sm', 'data-fk': `file-editor:\$\{file\.name\}` \}\)/);
  // Панель «Стовпці» стоїть між вкладками аркушів і інструментами файла; редактор запису під нею той самий.
  assert.match(tables, /columnsSlot = state\.view \? el\('div', \{ class: 'ws-tables-columns-slot' \}, columnsNode\(\)\) : null;/);
  assert.match(tables, /body\.replaceChildren\(\.\.\.\[header, sheetTabs\(\), columnsSlot, fileTools\(\), historyBlock\(\), content\]\.filter\(Boolean\)\);/);
  for (const text of ['Переглянути зміни', 'Записати у файл', 'Історія записів', 'Масове внесення']) assert.ok(tables.includes(`'${text}'`), text);
  // «Підтвердити» / «Це не вона» / «Повернути» / «Забути» — через view.files дашборда, без команд запису у файл.
  const decide = tables.slice(tables.indexOf('function decideFiles('), tables.indexOf('/**', tables.indexOf('function decideFiles(')));
  assert.match(decide, /result = action\(view\.files\);/);
  assert.match(decide, /if \(result\?\.text\) say\(result\.text, result\.ok \? '' : 'error'\);/);
  assert.doesNotMatch(decide, /api\.|invoke|write/i);
  const panel = tables.slice(tables.indexOf('function columnsNode('), tables.indexOf('function sheetTabs('));
  assert.match(panel, /files\.setRole\(column, decision\), decision === 'confirmed' \? `cols-no:\$\{column\.id\}` : `cols-ok:\$\{column\.id\}`/);
  assert.match(panel, /files\.restore\(item\)/);
  assert.match(panel, /files\.forget\(\)/);
  // «Видалити стовпець…» — попередження дашборда у вузлі вкладки; рішення й «Забути» доданих — теж через view.files.
  assert.match(panel, /view\?\.files\?\.askDelete\(column, \{\s+mount: dialogHost,/);
  assert.match(panel, /decideFiles\(\(\) => act\(\), restorable \? `cols-restore:\$\{column\.id\}` : 'cols-toggle'\)/);
  assert.match(panel, /files\.forgetAdded\(ids\)/);
  assert.match(tables, /root\.replaceChildren\(el\('div', \{ class: 'ws-lib ws-tables' \}, message, easyflyLine, body, dialogHost\)\);/);
  assert.doesNotMatch(panel, /api\.|invoke/);
  // Ядро змінилося — оновлюються лише вузли «Файлів», фокус повертається на ту саму кнопку.
  assert.match(tables, /view\.files\?\.subscribe\(\(\) => \{ if \(dashboard === entry\) dashboardChanged\(\); \}\);/);
  assert.match(tables, /if \(state\.file\) refill\(columnsSlot, columnsNode\);\n\s*else if \(state\.mode === 'files'\) refill\(filesSlot, fileTiles\);/);

  // easybase-files.js: розгортання з aria-expanded/aria-controls, кнопки з data-fk, примітка про телефони, позначка модуля.
  assert.match(files, /action\('eb-btn eb-btn--sm eb-cols-toggle', `\$\{open \? '▾' : '▸'\} \$\{summary\}`, 'cols-toggle', onToggle,\n\s*\{ 'aria-expanded': String\(open\), 'aria-controls': bodyId \}\);/);
  assert.match(files, /`cols-ok:\$\{column\.id\}`/);
  assert.match(files, /`cols-no:\$\{column\.id\}`/);
  assert.match(files, /`cols-restore:\$\{item\.id\}`/);
  assert.match(files, /'files-forget'/);
  assert.match(files, /el\('p', \{ class: 'eb-note eb-note--sm eb-phones-note', text: panel\.phones \}\)/);
  assert.match(files, /el\('span', \{ class: 'eb-newcol', text: neededText\(title\) \}\)/);
  assert.match(files, /el\('article', \{ class: 'eb-file', 'data-file': tile\.name \}/);
  assert.doesNotMatch(files, /innerHTML|insertAdjacentHTML|outerHTML|localStorage|fetch\(/);
  assert.doesNotMatch(files, /службового користування/iu);
});
