// easyBASE, каталог «За стовпцями» і діалоги стовпців (src/workspace/easybase/easybase-columns-core.js): шар
// рішень теки на синтетичних аркушах — «Додати стовпці…» (основна / окрема таблиця), «Видалити стовпець…»
// (додана — з документа теки, графа файла — лише прихована) і «Повернути», залежні модулі, фільтри й чесне
// останнє речення попередження, «Підтвердити» / «Це не вона», техніка ніколи не в книзі ПММ, .xls — «збережіть
// як .xlsx», «Відкрити в EasyGreen» біля незаповненого модуля і знімок конструктора, що охоплює ці рішення.
// Записи — вручну, прізвища вигадані; файлів ніхто не пише.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FUEL, ROSTER, columnsFolder as folder } from './helpers/easybase-columns-folder.mjs';
import { MSG, catalogFor, contextOf } from '../src/workspace/easybase/easybase-catalog-core.js';
import { STATE_MSG, fileKeptText } from '../src/workspace/easybase/easybase-state-core.js';
import { discard, finishEdit, isDirty, persistable, takeSnapshot } from '../src/workspace/easybase/easybase-edit-core.js';
import { FILES_TEXT, columnsPanel, filesInfo, fileTile, inFileForgotText } from '../src/workspace/easybase/easybase-files-core.js';
import {
  COLUMNS_TEXT, addDialog, addLabel, columnsView, deleteDialog, deleteLabel, deletedText, fillAction, lackText, ownNoteText,
  pickTable, restoreLabel, restoredText, tableOptions,
} from '../src/workspace/easybase/easybase-columns-core.js';

const ADD_MODULES = ['hours-monthly', 'fuel-norm', 'fleet', 'checks'];
const entries = (f, state) => Object.fromEntries(catalogFor(f.dataset, state).map(entry => [entry.id, entry]));

test('синтетична тека: усім чотирьом модулям бракує стовпців, і їх можна додати', () => {
  const f = folder();
  const items = entries(f, f.state);
  for (const id of ADD_MODULES) {
    assert.equal(items[id].available, false, id);
    assert.equal(items[id].canAddColumns, true, id);
    assert.equal(items[id].columnsAdded, false, id);
  }
  assert.equal(lackText(1), 'одного стовпця');
  assert.equal(lackText(2), 'двох стовпців');
  assert.equal(lackText(4), 'чотирьох стовпців');
  assert.equal(addLabel('Техніка'), 'Додати стовпці для модуля «Техніка»');
});

test('«За стовпцями»: таблиці теки, графи з «Видалити стовпець…», особисті й телефони', () => {
  const f = folder();
  const { options, unread } = tableOptions(f.core, f.state);
  assert.deepEqual(options.map(item => item.label), [ROSTER, FUEL]);
  assert.equal(unread, null);
  assert.equal(pickTable(options, 'немає'), options[0].id);
  assert.equal(pickTable(options, options[1].id), options[1].id);
  assert.equal(pickTable([], 'x'), null);

  const view = columnsView(f.core, f.state, f.tableOf(ROSTER));
  assert.equal(view.heading, `${FILES_TEXT.columns} · ${view.count}`);
  assert.equal(view.caption, `${ROSTER} · Внесення даних`);
  const rank = view.columns.find(col => col.label === 'Військове звання');
  assert.equal(rank.deleteLabel, 'Видалити стовпець «Військове звання»');
  assert.equal(deleteLabel('Посада'), 'Видалити стовпець «Посада»');
  assert.match(rank.can, /^Можна побудувати зараз: .*Військові звання/u);
  assert.equal(view.columns.some(col => /телефон/iu.test(col.label)), false, 'графи телефону в «За стовпцями» немає');
  assert.equal(JSON.stringify(view).includes('+380'), false, 'номерів телефону немає ніде в моделі');
  assert.equal(view.removedHeading, null);
  assert.equal(columnsView(f.core, f.state, 'немає такої'), null);
});

test('«Додати стовпці…» до основної таблиці: документ теки, модуль ставиться і каже «Немає даних» з підказкою', () => {
  const f = folder();
  const dialog = addDialog(f.dataset, entries(f, f.state).checks);
  assert.equal(dialog.title, 'Додати стовпці для модуля «Строки перевірок техніки пілотування»?');
  assert.equal(dialog.text, `Модулю бракує двох стовпців. Оберіть, куди їх додати. ${COLUMNS_TEXT.addNote}`);
  assert.deepEqual(dialog.columns, [{ label: 'Дата перевірки', note: 'новий стовпець' }, { label: 'Строк дії, міс.', note: 'новий стовпець' }]);
  assert.deepEqual(dialog.choices.map(item => [item.place, item.title, item.blocked]), [
    ['main', 'Додати до основної таблиці · радимо', false], ['own', 'Створити окрему таблицю для цього модуля', false]]);
  assert.match(dialog.choices[0].text, new RegExp(`«${ROSTER.replace('.', '\\.')}»\\. Сам файл не зміниться`, 'u'));
  assert.equal(dialog.said, MSG.unfilled);
  // Окрема таблиця ще не файл: після вибору не обіцяємо «Відкрити в EasyGreen», а кажемо, що файла немає.
  assert.deepEqual(dialog.choices.map(item => item.said), [MSG.unfilled, ownNoteText('Перевірки техніки пілотування')]);
  assert.equal(dialog.choices[1].said.includes('EasyGreen'), false);

  const next = f.core.addColumns(f.state, 'checks', 'main');
  assert.equal(next.notice, null);
  assert.deepEqual(next.decisions.addedColumns.map(item => [item.id, item.tableKey, item.place]), [
    ['add.checks.date', f.tableOf(ROSTER), 'main'], ['add.checks.term', f.tableOf(ROSTER), 'main']]);
  const item = entries(f, next).checks;
  assert.deepEqual([item.available, item.canPlace, item.columnsAdded, item.canAddColumns], [true, true, true, false]);
  const res = f.core.viewFor('checks', next);
  assert.deepEqual([res.status, res.meta.statusText, res.meta.hint], ['empty', 'Немає даних', MSG.unfilled]);
  assert.equal(MSG.unfilled, 'Стовпці додано в easyBASE. Додайте у файл стовпці з такими назвами (кнопка «Відкрити в EasyGreen») — і модуль оживе.');

  const action = fillAction(f.core, next, 'checks', res);
  assert.deepEqual([action.open.fileName, action.open.label, action.note], [ROSTER, 'Відкрити в EasyGreen', null]);
  assert.match(action.open.said, /відкривається у вікні EasyGreen/u);
  assert.equal(fillAction(f.core, f.state, 'checks'), null, 'без доданих стовпців кнопки немає');

  const view = columnsView(f.core, next, f.tableOf(ROSTER));
  const added = view.columns.find(col => col.id === 'add.checks.date');
  assert.equal(added.mark, 'додано, бо потрібен модулю «Строки перевірок техніки пілотування»');
  assert.equal(f.core.addColumns(next, 'checks', 'main').notice.text, MSG.alreadyAdded);
});

test('«Створити окрему таблицю…»: таблиця є лише в easyBASE, кнопки редактора немає', () => {
  const f = folder();
  const next = f.core.addColumns(f.state, 'hours-monthly', 'own');
  assert.equal(next.notice, null);
  assert.ok(next.decisions.addedColumns.every(item => item.tableKey === 'own.hours-monthly' && item.place === 'own'));
  const { options } = tableOptions(f.core, next);
  const own = options.find(item => item.own);
  assert.deepEqual([own.id, own.label], ['own.hours-monthly', `Журнал польотів — ${COLUMNS_TEXT.ownTable}`]);
  const view = columnsView(f.core, next, own.id);
  assert.deepEqual([view.own, view.caption, view.hint], [true, `Журнал польотів · ${COLUMNS_TEXT.ownTable}`, FILES_TEXT.ownHint]);
  const action = fillAction(f.core, next, 'hours-monthly');
  assert.deepEqual(action, { open: null, note: ownNoteText('Журнал польотів') });
  assert.equal(entries(f, next)['hours-monthly'].canPlace, true);
});

test('техніка ніколи не в книзі ПММ: основний варіант закритий, типово — окрема таблиця', () => {
  const f = folder();
  const fleet = entries(f, f.state).fleet;
  const dialog = addDialog(f.dataset, fleet);
  const main = dialog.choices.find(item => item.place === 'main');
  assert.equal(main.blocked, true);
  assert.equal(main.advised, false);
  assert.equal(main.text, `Книга «${FUEL}» — про пальне: стовпці техніки до неї не дописуємо. Створіть окрему таблицю.`);
  assert.equal(dialog.choices.find(item => item.place === 'own').title, 'Створити окрему таблицю для цього модуля · радимо');

  const refused = f.core.addColumns(f.state, 'fleet', 'main');
  assert.equal(refused.notice.text, main.text);
  assert.deepEqual(refused.decisions.addedColumns, []);
  const added = f.core.addColumns(f.state, 'fleet');
  assert.ok(added.decisions.addedColumns.length === 4 && added.decisions.addedColumns.every(item => item.tableKey === 'own.fleet'));
  const ctx = contextOf(f.dataset, added);
  assert.equal(ctx.columns.some(col => col.table === f.tableOf(FUEL) && col.addedBy === 'fleet'), false, 'жодної графи техніки в книзі ПММ');
  // Норму витрати можна дописати до книги ПММ: це її стовпець.
  const norm = f.core.addColumns(f.state, 'fuel-norm', 'main');
  assert.deepEqual(norm.decisions.addedColumns.map(item => item.tableKey), [f.tableOf(FUEL)]);
});

test('.xls як основна таблиця: «збережіть як .xlsx», варіант закритий, радимо окрему', () => {
  const f = folder({ xls: true });
  const checks = entries(f, f.state).checks;
  const text = 'Таблиця «Навчальний розрахунок.xls» відкривається лише для перегляду: дописати в неї стовпці не можна. Збережіть її як книгу Excel (.xlsx) або створіть окрему таблицю.';
  assert.deepEqual([checks.mainBlocked, checks.suggestedPlace], [text, 'own']);
  const dialog = addDialog(f.dataset, checks);
  assert.deepEqual(dialog.choices.map(item => [item.place, item.blocked, item.advised]), [['main', true, false], ['own', false, true]]);
  assert.equal(dialog.choices[0].text, text);
  assert.match(dialog.choices[0].text, /\(\.xlsx\)/u);
  assert.equal(f.core.addColumns(f.state, 'checks', 'main').notice.text, text);
  assert.equal(f.core.addColumns(f.state, 'checks').decisions.addedColumns[0].place, 'own', 'без вибору — окрема таблиця');
});

test('«Видалити стовпець…» графи файла: залежні модулі, фільтри, чесне останнє речення; «Повернути» вертає все', () => {
  const f = folder();
  const rank = f.columnOf(ROSTER, 'Військове звання');
  const filtered = f.core.addFilter(f.state, { role: 'rank', value: 'м-р', label: 'м-р' });
  const dialog = deleteDialog(f.core, filtered, rank.id);
  assert.equal(dialog.title, 'Видалити стовпець «Військове звання»?');
  assert.ok(dialog.text.startsWith('Стовпець «Військове звання» у таблиці «Навчальний розрахунок».'), dialog.text);
  assert.ok(dialog.text.endsWith(fileKeptText(ROSTER)), 'останнє речення — чесне');
  const ranks = dialog.modules.find(item => item.id === 'ranks');
  assert.deepEqual([ranks.title, ranks.full, ranks.effect], ['Військові звання', true, 'залишиться без даних · на дашборді']);
  assert.equal(dialog.filters, 'Фільтри, що перестануть діяти: Звання: м-р.');
  assert.deepEqual([dialog.confirm, dialog.cancel, dialog.after, dialog.restorable], ['Видалити стовпець', 'Скасувати', COLUMNS_TEXT.afterFile, true]);
  assert.equal(dialog.said, `Стовпець «Військове звання» приховано в easyBASE. ${fileKeptText(ROSTER)}`);

  const hidden = f.core.hideColumn(filtered, rank.id);
  assert.deepEqual(hidden.decisions.hiddenColumns, [rank.id]);
  assert.equal(f.core.viewFor('ranks', hidden).status, 'empty', 'модуль без даних, поки графа прихована');
  const view = columnsView(f.core, hidden, f.tableOf(ROSTER));
  assert.equal(view.columns.some(col => col.id === rank.id), false);
  assert.deepEqual(view.removed, [{ id: rank.id, label: 'Військове звання', restoreLabel: restoreLabel('Військове звання') }]);
  assert.deepEqual([view.removedHeading, view.removedNote], ['Приховані в easyBASE · 1', 'у файлі вони лишаються']);
  assert.equal(restoreLabel('Військове звання'), 'Повернути стовпець «Військове звання»');

  const back = f.core.restoreColumn(hidden, rank.id);
  assert.deepEqual(back.decisions.hiddenColumns, []);
  assert.equal(f.core.viewFor('ranks', back).status, 'ok', 'після «Повернути» залежний модуль знову з даними');
  assert.equal(columnsView(f.core, back, f.tableOf(ROSTER)).removedHeading, null);
  assert.equal(restoredText('Військове звання'), 'Стовпець «Військове звання» повернуто.');
});

test('«Видалити стовпець…» «Військової частини» ПММ: фільтр «Підрозділ» перестане діяти лише в модулях пального', () => {
  const f = folder();
  const unitCode = f.dataset.columns.find(column => column.table === f.tableOf(FUEL) && column.role === 'unitCode');
  let state = f.core.acceptLink(f.state, 'unit-unitCode');
  state = f.core.addFilter(state, { role: 'unit', value: 'Навчальна ланка' });
  const dialog = deleteDialog(f.core, state, unitCode.id);
  assert.equal(dialog.filters, 'Фільтр «Підрозділ: Навчальна ланка» перестане діяти в модулях пального (через зв’язок); решта модулів фільтрує далі.');
  assert.equal(dialog.filters.includes('Фільтри, що перестануть діяти'), false, 'не «увесь фільтр»: розрахунок фільтрує далі');
  assert.match(dialog.text, /Перестане діяти зв’язок: «Підрозділ ↔ Військова частина»\./u);
  // Без прийнятого зв’язку графа ПММ на фільтр «Підрозділ» не впливає.
  const open = f.core.addFilter(f.state, { role: 'unit', value: 'Навчальна ланка' });
  assert.equal(deleteDialog(f.core, open, unitCode.id).filters, null);
});

test('«Видалити стовпець…» доданого стовпця: зникає з документа теки, повертається через «Додати стовпці…»', () => {
  const f = folder();
  const added = f.core.addColumns(f.state, 'checks', 'main');
  const dialog = deleteDialog(f.core, added, 'add.checks.date');
  assert.ok(dialog.text.endsWith(STATE_MSG.addedColumn), dialog.text);
  assert.equal(dialog.text.includes('EasyWAR ваш файл не змінює'), false, 'для доданого стовпця — інше чесне речення');
  assert.deepEqual([dialog.after, dialog.restorable], [COLUMNS_TEXT.afterAdded, false]);
  assert.equal(dialog.said, 'Стовпець «Дата перевірки» прибрано з easyBASE.');
  const gone = f.core.hideColumn(added, 'add.checks.date');
  assert.deepEqual(gone.decisions.addedColumns.map(item => item.id), ['add.checks.term']);
  assert.deepEqual(gone.decisions.hiddenColumns, []);
  assert.equal(entries(f, gone).checks.canAddColumns, true, '«Додати стовпці…» знову на картці');
  assert.equal(deleteDialog(f.core, f.state, 'немає такої'), null);
  assert.equal(deletedText({ column: null }), '');
});

test('додані стовпці, які потім з’явилися у файлі: без дублів, залежність від графи файла, «Забути»', () => {
  const before = folder();
  const added = before.core.place(before.core.addColumns(before.state, 'checks', 'main'), 'checks');
  assert.equal(before.core.viewFor('checks', added).status, 'empty', 'стовпці додано, у файлі їх ще немає');
  // Користувач дописав «Дата перевірки» й «Строк дії, міс.» у файл; документ теки той самий.
  const f = folder({ checks: true, decisions: added.decisions });
  const roster = f.tableOf(ROSTER);
  const report = f.core.columnsReport(added, roster);
  assert.deepEqual(report.columns.filter(col => /перевірки|Строк дії/u.test(col.label)).map(col => [col.label, Boolean(col.added)]),
    [['Дата перевірки', false], ['Строк дії, міс.', false]], 'кожна графа один раз — з файла, без «новий стовпець»');
  assert.deepEqual(report.inFile.map(item => [item.id, item.fileLabel]), [['add.checks.date', 'Дата перевірки'], ['add.checks.term', 'Строк дії, міс.']]);
  assert.equal(f.core.viewFor('checks', added).status, 'ok', 'модуль бере дані з файла');
  // «Видалити стовпець…» графи файла чесно каже, що модуль утратить дані.
  const date = f.columnOf(ROSTER, 'Дата перевірки');
  const dep = f.core.dependents(added, date.id);
  assert.deepEqual(dep.modules.map(item => item.id), ['checks']);
  assert.match(dep.text, /Без даних залишиться 1 модуль/u);
  assert.equal(deleteDialog(f.core, added, date.id).modules[0].id, 'checks');
  // Приховати графу файла — модуль «Бракує стовпців», а не «стовпці додано, заповніть у файлі».
  const hidden = f.core.hideColumn(added, date.id);
  const view = f.core.viewFor('checks', hidden);
  assert.equal(view.status, 'empty');
  assert.match(view.meta.hint, /^Бракує стовпців: «Дата перевірки»/u);
  assert.notEqual(view.meta.hint, MSG.unfilled);
  // Панель «Стовпці», «За стовпцями» і плитка кажуть, що запис у easyBASE уже не потрібен.
  const strip = columnsPanel(report).inFile;
  assert.deepEqual(strip.ids, ['add.checks.date', 'add.checks.term']);
  assert.equal(strip.text, 'Додані в easyBASE стовпці вже є у файлі: «Дата перевірки», «Строк дії, міс.» — модулі беруть дані з файла, запис у easyBASE більше не потрібен.');
  assert.equal(strip.forget, 'Забути');
  assert.equal(columnsView(f.core, added, roster).inFile.text, strip.text);
  const tile = fileTile({ name: ROSTER, format: 'xlsx', writable: true }, filesInfo(f.core, added).files.get(ROSTER.toLocaleLowerCase('uk')));
  assert.equal(tile.inFile, 'Додані в easyBASE стовпці вже є у файлі: Дата перевірки, Строк дії, міс.', 'одна крапка після «міс.»');
  assert.equal(tile.added, null, 'у рядку «Додані стовпці» їх уже немає');
  // «Забути»: записи про додані стовпці зникають, модуль і далі з даними; приховування доданого теж забуто.
  const forgot = f.core.forgetAdded(f.core.hideColumn(added, 'add.checks.term'), strip.ids);
  assert.deepEqual([forgot.decisions.addedColumns, forgot.decisions.hiddenColumns], [[], []]);
  assert.equal(f.core.viewFor('checks', forgot).status, 'ok');
  assert.equal(f.core.columnsReport(forgot, roster).inFile.length, 0);
  assert.deepEqual(f.core.forgetAdded(added, ['не-доданий', 7]).decisions.addedColumns.length, 2, 'невідомі ключі нічого не забувають');
  assert.equal(inFileForgotText(2), 'Записи про додані стовпці забуто: дані беруться з файла.');
  assert.equal(inFileForgotText(1), 'Запис про доданий стовпець забуто: дані беруться з файла.');
  // Графу файла, роль якої користувач відкинув, доданий стовпець не замінює мовчки — він діє далі.
  const rejected = f.core.setRoleState(added, date.id, 'rejected');
  assert.deepEqual(f.core.columnsReport(rejected, roster).inFile.map(item => item.id), ['add.checks.term']);
});

test('«Підтвердити» / «Це не вона» в «За стовпцями»: рішення в документі теки, графу видно одразу', () => {
  const f = folder();
  const lang = f.columnOf(ROSTER, 'Знання іноземної мови');
  const before = columnsView(f.core, f.state, f.tableOf(ROSTER)).columns.find(col => col.id === lang.id);
  assert.deepEqual([before.chip.text, before.canConfirm, before.canReject], ['пропозиція', true, true]);
  const confirmed = f.core.setRoleState(f.state, lang.id, 'confirmed');
  assert.equal(confirmed.decisions.roles[lang.id], 'confirmed');
  const ok = columnsView(f.core, confirmed, f.tableOf(ROSTER)).columns.find(col => col.id === lang.id);
  assert.deepEqual([ok.chip.text, ok.canConfirm], ['підтверджено', false]);
  const rejected = f.core.setRoleState(f.state, lang.id, 'rejected');
  const no = columnsView(f.core, rejected, f.tableOf(ROSTER)).columns.find(col => col.id === lang.id);
  assert.deepEqual([no.chip.text, no.canReject, no.can], ['не визначено', false, null]);
  const undone = f.core.setRoleState(rejected, lang.id, null);
  assert.deepEqual(undone.decisions.roles, {});
});

test('знімок конструктора охоплює додані, приховані стовпці й ролі: «Не приймати» вертає все', () => {
  const f = folder();
  const snap = takeSnapshot(f.state);
  const rank = f.columnOf(ROSTER, 'Військове звання');
  const lang = f.columnOf(ROSTER, 'Знання іноземної мови');
  const steps = [
    ['додані стовпці', state => f.core.addColumns(state, 'checks', 'main')],
    ['прихована графа', state => f.core.hideColumn(state, rank.id)],
    ['рішення про роль', state => f.core.setRoleState(state, lang.id, 'confirmed')],
  ];
  for (const [label, step] of steps) {
    const next = step(f.state);
    assert.equal(isDirty(next, snap), true, `${label}: конструктор бачить зміну`);
    const back = discard(next, snap);
    assert.deepEqual(back.decisions, f.state.decisions, `${label}: «Не приймати» вертає рішення теки`);
    assert.deepEqual(persistable(next, snap).decisions, f.state.decisions, `${label}: до «Прийняти» записується знімок`);
    assert.equal(finishEdit(next, snap, true).state, next, `${label}: «Прийняти» лишає зміну`);
  }
  const hidden = f.core.hideColumn(f.state, rank.id);
  assert.equal(isDirty(f.core.restoreColumn(hidden, rank.id), snap), false, 'приховали й повернули — змін немає');
});

test('тексти: чесне речення §1.9 дослівно, підказка незаповненого модуля, без мережі й без DOM', () => {
  assert.equal(fileKeptText('Розрахунок.xlsx'), 'У файлі «Розрахунок.xlsx» стовпець лишається: EasyWAR ваш файл не змінює.');
  assert.equal(COLUMNS_TEXT.view, 'За стовпцями');
  assert.equal(COLUMNS_TEXT.delete, 'Видалити стовпець…');
  assert.equal(COLUMNS_TEXT.add, 'Додати стовпці…');
  assert.equal(COLUMNS_TEXT.editor, 'Відкрити в EasyGreen');
  assert.match(COLUMNS_TEXT.addNote, /файли теки не змінюються/u);
  const source = readFileSync(new URL('../src/workspace/easybase/easybase-columns-core.js', import.meta.url), 'utf8');
  for (const banned of ['document.', 'window.', 'fetch(', 'localStorage', 'innerHTML', 'Date.now', 'new Date()', 'invoke(']) {
    assert.equal(source.includes(banned), false, `ядро без ${banned}`);
  }
});
