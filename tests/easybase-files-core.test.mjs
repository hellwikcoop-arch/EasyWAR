// easyBASE, вкладка «Файли» (src/workspace/easybase/easybase-files-core.js): плитки файлів за ERRATA E1/E2,
// «Використовують модулі: …», позначка «додано, бо потрібен модулю «…»», панель «Стовпці» відкритого файла
// (стан ролі, «Підтвердити» / «Це не вона», особисті «приховано», рядок рішень без таблиць із «Забути») і
// телефони, яких немає ніде поза редактором запису. Набір даних — малі аркуші у формі відповіді читача,
// записані вручну з вигаданими прізвищами (без cargo).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MODULE_SHEET_FILES, moduleSheetViews } from './helpers/easybase-module-sheets.mjs';
import { FILE_STATES, FILE_TILES, XLS_HINT, buildDataset, gkpReason } from '../src/workspace/easybase/easybase-data-core.js';
import { createEasybaseCore } from '../src/workspace/easybase/easybase-views-core.js';
import { forgetOrphans, orphansOf } from '../src/workspace/easybase/easybase-doc-core.js';
import { PHONES_NOTE as DASH_PHONES_NOTE } from '../src/workspace/easybase/easybase-dashboard-core.js';
import {
  FILES_TEXT, PHONES_NOTE, USED_LIMIT, columnsPanel, fileIcon, fileState, fileTile, filesInfo, neededText, roleSaidText,
  sheetTable, usedByText,
} from '../src/workspace/easybase/easybase-files-core.js';

const TODAY = '2026-12-07';
const PHONE = '+380 50 000 00 0';
const field = (id, column, label) => ({ id, column, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true });

/** Аркуші модулів + у бойовому розрахунку графи телефону, особистих даних, мови (пропозиція) і примітки (не визначено). */
function folder() {
  const views = moduleSheetViews();
  const roster = views.find(view => view.fileName === MODULE_SHEET_FILES.roster);
  roster.layout.fields.push(field('G', 7, 'Телефон'), field('H', 8, 'Сімейний стан'), field('I', 9, 'Знання іноземної мови'), field('J', 10, 'Примітка'));
  roster.layout.records.forEach((record, index) => Object.assign(record.values, { G: `${PHONE}${index}`, H: 'одружений', I: 'англійська', J: 'синтетична' }));
  const files = Object.values(MODULE_SHEET_FILES).map(name => ({ name, format: 'xlsx', writable: true }));
  const dataset = buildDataset({ files, books: [], views, extras: [], errors: [] }, { today: TODAY });
  const core = createEasybaseCore(dataset, { today: TODAY });
  const roster0 = dataset.tables.find(table => table.fileName === MODULE_SHEET_FILES.roster).id;
  return { files, dataset, core, state: core.defaultState(), rosterTable: roster0 };
}

test('плитки за E1/E2: точні підписи стану для .xlsx, .xls, .docx і .doc', () => {
  const xlsx = fileState({ name: 'Розрахунок.xlsx', format: 'xlsx', writable: true });
  assert.deepEqual([xlsx.state, xlsx.tone, xlsx.tile, xlsx.hint], ['Внесення даних', 'good', null, null]);
  assert.equal(FILE_STATES.writable, 'Внесення даних');

  const locked = fileState({ name: 'Розрахунок.xlsx', format: 'xlsx', writable: false, readOnlyReason: 'Файл відкрито в іншій програмі.' });
  assert.deepEqual([locked.state, locked.hint], ['Лише перегляд', 'Файл відкрито в іншій програмі.']);

  const xls = fileState({ name: 'Старий розрахунок.xls', format: 'xls', writable: false });
  assert.deepEqual([xls.state, xls.tone, xls.hint], ['Лише перегляд', 'warn', XLS_HINT], 'E2: .xls — лише перегляд із підказкою');
  assert.match(XLS_HINT, /xlsx/u);

  const docx = fileState({ name: 'Довідка.docx', format: 'docx', writable: false });
  assert.deepEqual([docx.state, docx.tile], ['Документ Word', 'Знімок за датою']);
  assert.deepEqual([FILE_STATES.docx, FILE_TILES.docx], ['Документ Word', 'Знімок за датою']);

  const doc = fileState({ name: 'Таблиця ГКП.doc', format: 'doc', writable: false });
  assert.deepEqual([doc.state, doc.tile, doc.tone], ['Word 97–2003 не читається', 'Перегляд в EasyDoc', 'bad'], 'E1');
  assert.deepEqual([FILE_STATES.doc97, FILE_TILES.doc97], ['Word 97–2003 не читається', 'Перегляд в EasyDoc']);
  assert.equal(doc.hint, FILES_TEXT.docHint);
  assert.match(FILES_TEXT.docHint, /EasyDoc/u);
  assert.match(FILES_TEXT.docHint, /«Книга Excel \(\.xlsx\)»/u);
  const gkp = fileState({ name: 'Таблиця ГКП.doc', format: 'doc' }, { gkpHint: gkpReason('Таблиця ГКП.doc') });
  assert.equal(gkp.hint, gkpReason('Таблиця ГКП.doc'), 'для таблиці ГКП — причина E1 з назвою файла');

  assert.deepEqual(['XLSX', 'DOC', 'XLS', ''].map((icon, i) => fileIcon(['а.xlsx', 'б.doc', 'в.XLS', 'без розширення'][i])), ['XLSX', 'DOC', 'XLS', '']);
  const tile = fileTile({ name: 'Довідка.docx', format: 'docx' }, { summary: 'Форм не прочитано.', usedBy: [], needed: [], added: [] });
  assert.equal(tile.line, 'Word · Знімок за датою', 'у Word підсумку форм немає');
  assert.equal(fileTile({ name: 'Старий.doc', format: 'doc' }, null).line, 'Word 97–2003 · Перегляд в EasyDoc');
  assert.equal(fileTile({ name: 'а.xlsx', format: 'xlsx', writable: true }, null).used, null, 'поки ядро читає теку, рядка модулів немає');
});

test('«Використовують модулі: …»: порядок дашборда, без повторів, «і ще N», порожньо — «немає»', () => {
  assert.equal(usedByText([]), 'Використовують модулі: немає');
  assert.equal(usedByText(['Льотний склад', 'Наліт за рік', 'Льотний склад']), 'Використовують модулі: Льотний склад, Наліт за рік');
  const many = Array.from({ length: USED_LIMIT + 2 }, (_, i) => `Модуль ${i + 1}`);
  assert.equal(usedByText(many), `Використовують модулі: ${many.slice(0, USED_LIMIT).join(', ')} і ще 2`);

  const { core, state, files } = folder();
  const info = filesInfo(core, state);
  const roster = fileTile(files[0], info.files.get(files[0].name.toLowerCase()));
  assert.match(roster.used, /^Використовують модулі: /u);
  assert.ok(!roster.used.endsWith('немає'), 'бойовий розрахунок беруть модулі типового дашборда');
  assert.deepEqual(roster.needed, [], 'розрахунок узято за видом форми — позначки «потрібен модулю» немає');
  const fleet = fileTile({ name: MODULE_SHEET_FILES.fleet, format: 'xlsx', writable: true }, info.files.get(MODULE_SHEET_FILES.fleet.toLowerCase()));
  assert.equal(fleet.used, 'Використовують модулі: немає', 'модуля техніки на типовому дашборді немає');
});

test('позначка «додано, бо потрібен модулю «…»»: файл, узятий модулем на дашборді не за видом форми', () => {
  assert.equal(neededText('Керівництва польотами'), 'додано, бо потрібен модулю «Керівництва польотами»');
  const { core, state } = folder();
  const title = core.modules.find(module => module.id === 'gkp-controls').title;
  const placed = core.place(state, 'gkp-controls');
  assert.equal(placed.notice, null, 'модуль ГКП ставиться на дашборд');
  const gkp = filesInfo(core, placed).files.get(MODULE_SHEET_FILES.gkp.toLowerCase());
  assert.deepEqual(gkp.usedBy, [title]);
  assert.deepEqual(gkp.needed, [title]);
  const tile = fileTile({ name: MODULE_SHEET_FILES.gkp, format: 'xlsx', writable: true }, gkp);
  assert.deepEqual(tile.needed, [`додано, бо потрібен модулю «${title}»`]);
  assert.equal(tile.used, `Використовують модулі: ${title}`);
  assert.deepEqual(filesInfo(core, state).files.get(MODULE_SHEET_FILES.gkp.toLowerCase()).needed, [], 'без модуля ГКП позначки немає');

  const fleet = core.place(state, 'fleet');
  const fleetTitle = core.modules.find(module => module.id === 'fleet').title;
  assert.deepEqual(filesInfo(core, fleet).files.get(MODULE_SHEET_FILES.fleet.toLowerCase()).needed, [fleetTitle]);
});

test('панель «Стовпці»: роль і стан кожної графи, особисті «приховано», графи телефону немає', () => {
  const { core, state, rosterTable } = folder();
  const panel = columnsPanel(core.columnsReport(state, rosterTable));
  assert.equal(panel.title, 'Стовпці');
  assert.equal(panel.caption, `${MODULE_SHEET_FILES.roster} · Внесення даних`);
  const byLabel = new Map(panel.columns.map(column => [column.label, column]));
  assert.ok(!panel.columns.some(column => /телефон/iu.test(column.label)), 'графи телефону в панелі немає');
  assert.deepEqual(byLabel.get('П.І.Б.').chip, { text: 'підтверджено', tone: 'confirmed' });
  assert.equal(byLabel.get('П.І.Б.').role, 'Роль: П.І.Б. · текст');
  assert.deepEqual(byLabel.get('Знання іноземної мови').chip, { text: 'пропозиція', tone: 'proposed' });
  assert.deepEqual(byLabel.get('Примітка').chip, { text: 'не визначено', tone: 'unknown' });
  const personal = byLabel.get('Сімейний стан');
  assert.deepEqual([personal.chip.text, personal.hidden, personal.canConfirm, personal.canReject], ['приховано', true, false, false]);
  assert.equal(personal.personalNote, 'Особисті дані: модулі з цього стовпця не пропонуються.');
  assert.equal(panel.summary, 'Стовпці · 9 · 1 пропозиція · не визначено: 1');
  assert.equal(panel.phones, PHONES_NOTE);
  assert.equal(panel.orphans, null);
  assert.equal(columnsPanel({ table: null }), null);
  assert.equal(sheetTable(MODULE_SHEET_FILES.roster, 'БР'), rosterTable);
});

test('«кілька ролей» і всі чотири підписи стану (модель на ручному звіті ядра)', () => {
  const col = (id, roleState, roleStateLabel, extra = {}) => ({
    id, label: id, type: 'text', typeLabel: 'текст', role: 'klass', roleLabel: 'Клас', roleState, roleStateLabel, personal: false,
    added: false, canBuild: [], almost: [], canConfirm: true, canReject: true, ...extra,
  });
  const panel = columnsPanel({
    table: { id: 'т|а', fileName: 'Т.xlsx', state: 'Внесення даних' },
    columns: [
      col('а', 'confirmed', 'підтверджено'), col('б', 'proposed', 'пропозиція'), col('в', 'ambiguous', 'кілька ролей'),
      col('г', 'unknown', 'не визначено', { role: null, roleLabel: '' }),
      col('ґ', 'proposed', 'пропозиція', { added: true, note: neededText('Наліт за рік') }),
    ],
    structure: [], removed: [{ id: 'т|а|д', label: 'Д' }], almost: [], lacking: [],
  }, { orphans: { count: 2, text: 'Рішення для 2 таблиць, яких немає в теці' } });
  assert.deepEqual(panel.columns.map(column => column.chip.text), ['підтверджено', 'пропозиція', 'кілька ролей', 'не визначено', 'пропозиція']);
  assert.deepEqual(panel.columns.map(column => column.chip.tone), ['confirmed', 'proposed', 'ambiguous', 'unknown', 'proposed']);
  assert.equal(panel.columns[4].mark, 'додано, бо потрібен модулю «Наліт за рік»', 'доданий стовпець має позначку модуля');
  assert.equal(panel.summary, 'Стовпці · 5 · 1 пропозиція · кілька ролей: 1 · не визначено: 1', 'доданий стовпець у підсумок станів не йде');
  assert.deepEqual(panel.removed, [{ id: 'т|а|д', label: 'Д', restoreLabel: 'Повернути стовпець «Д»' }]);
  assert.deepEqual(panel.orphans, { count: 2, text: 'Рішення для 2 таблиць, яких немає в теці.', forget: 'Забути' });
  assert.equal(panel.columns[1].confirmLabel, 'Підтвердити: б — Клас');
  assert.equal(panel.columns[1].rejectLabel, 'Це не вона: б — Клас');
});

test('«Підтвердити» / «Це не вона»: рішення лягає в decisions.roles і змінює стан графи', () => {
  const { core, state, rosterTable } = folder();
  const key = core.columnsReport(state, rosterTable).columns.find(column => column.label === 'Знання іноземної мови').id;
  const before = columnsPanel(core.columnsReport(state, rosterTable)).columns.find(column => column.id === key);
  assert.deepEqual([before.canConfirm, before.canReject], [true, true]);

  const confirmed = core.setRoleState(state, key, 'confirmed');
  assert.deepEqual(confirmed.decisions.roles, { [key]: 'confirmed' });
  const yes = columnsPanel(core.columnsReport(confirmed, rosterTable)).columns.find(column => column.id === key);
  assert.deepEqual(yes.chip, { text: 'підтверджено', tone: 'confirmed' });
  assert.equal(roleSaidText(yes, 'confirmed'), 'Роль стовпця «Знання іноземної мови» підтверджено.');

  const rejected = core.setRoleState(state, key, 'rejected');
  assert.deepEqual(rejected.decisions.roles, { [key]: 'rejected' });
  const no = columnsPanel(core.columnsReport(rejected, rosterTable)).columns.find(column => column.id === key);
  assert.deepEqual(no.chip, { text: 'не визначено', tone: 'unknown' });
  assert.equal(no.role, 'Роль: не визначено (не «Знання іноземної мови») · текст');
  assert.equal(no.canReject, false);
  assert.ok(no.canConfirm, 'знятий збіг можна підтвердити знову');
  assert.match(roleSaidText({ label: 'Знання іноземної мови', roleLabel: 'Знання іноземної мови' }, 'rejected'), /знято/u);

  const cleared = core.setRoleState(rejected, key, null);
  assert.deepEqual(cleared.decisions.roles, {}, 'рішення можна зняти');
  const personalKey = core.columnsReport(state, rosterTable).columns.find(column => column.label === 'Сімейний стан').id;
  assert.deepEqual(core.setRoleState(state, personalKey, 'confirmed').decisions.roles, {}, 'про особисту графу рішень немає');
});

test('рядок рішень для таблиць, яких немає в теці: текст, «Забути» прибирає лише їх', () => {
  const { core, state, dataset, rosterTable } = folder();
  const key = core.columnsReport(state, rosterTable).columns.find(column => column.label === 'Примітка').id;
  const withOrphans = {
    ...state,
    decisions: {
      ...state.decisions,
      roles: { 'стара книга.xlsx|аркуш|клас': 'confirmed', [key]: 'rejected' },
      hiddenColumns: ['інша книга.xlsx|бр|посада'],
    },
  };
  const info = filesInfo(core, withOrphans);
  assert.deepEqual(info.orphans, { count: 2, text: 'Рішення для 2 таблиць, яких немає в теці' });
  const panel = columnsPanel(core.columnsReport(withOrphans, rosterTable), { orphans: info.orphans });
  assert.deepEqual(panel.orphans, { count: 2, text: 'Рішення для 2 таблиць, яких немає в теці.', forget: 'Забути' });

  const forgotten = forgetOrphans(withOrphans, dataset);
  assert.deepEqual(forgotten.decisions.roles, { [key]: 'rejected' }, 'рішення для таблиці теки лишається');
  assert.deepEqual(forgotten.decisions.hiddenColumns, []);
  assert.equal(orphansOf(forgotten, dataset).count, 0);
  assert.equal(filesInfo(core, forgotten).orphans, null);
});

test('телефони: їх немає в наборі даних, у прев’ю й у моделях «Файлів»', () => {
  const { core, state, dataset, rosterTable } = folder();
  assert.ok(!dataset.columns.some(column => /телефон/iu.test(column.label)), 'графи телефону в наборі немає');
  const json = JSON.stringify(dataset);
  assert.ok(!json.includes(PHONE), 'значень телефонів у наборі немає');
  assert.ok(!json.includes('одружений'), 'особистих значень у наборі немає');
  const preview = core.filePreview(state, rosterTable);
  assert.ok(!JSON.stringify(preview).includes(PHONE), 'у прев’ю телефонів немає');
  assert.ok(preview.rows.every(row => row.includes('приховано')), 'особиста графа в прев’ю — «приховано»');
  const models = JSON.stringify([filesInfo(core, state).files.get(MODULE_SHEET_FILES.roster.toLowerCase()), columnsPanel(core.columnsReport(state, rosterTable))]);
  assert.ok(!/телефон/iu.test(models.replace(PHONES_NOTE, '')), 'жодного «телефон» поза приміткою');
  assert.ok(!/службового користування/iu.test(models));
});

test('текстові контракти: примітка про телефони і позначка «потрібен модулю»', () => {
  assert.equal(PHONES_NOTE, 'Телефони й особисті графи на дашборді, у прев’ю та перевірках не показуються. У редакторі запису вони лишаються: це ваш файл.');
  assert.equal(PHONES_NOTE, DASH_PHONES_NOTE, 'та сама примітка, що й на дашборді');
  assert.deepEqual([FILES_TEXT.confirm, FILES_TEXT.reject, FILES_TEXT.forget, FILES_TEXT.hidden], ['Підтвердити', 'Це не вона', 'Забути', 'приховано']);
  const src = readFileSync(new URL('../src/workspace/easybase/easybase-files-core.js', import.meta.url), 'utf8');
  assert.ok(src.includes('`додано, бо потрібен модулю ${quote(title)}`'));
  assert.ok(!/Date\.now\(|new Date\(\)|innerHTML|fetch\(|localStorage|document\./u.test(src), 'ядро чисте: без «зараз», DOM і мережі');
  assert.ok(!/службового користування/iu.test(src));
});
