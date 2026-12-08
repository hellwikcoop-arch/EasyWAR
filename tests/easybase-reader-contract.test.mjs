// Контракт читача форм easyBASE (Rust, `src-tauri/src/excel_forms`) на синтетичних книгах.
// Читач не портовано в JS: книги збираються тут (`tests/fixtures/easybase-books.mjs`), а розпізнає
// їх єдиний читач через приклад `excel_form_contract_runner` (`tests/helpers/easybase-reader.mjs`).
// Тест фіксує лише те, що не повинно дрейфувати: «N/M» у графі «№», приховані значення під
// об'єднаннями, ревізію читача, межі `check_extras` і кілька стабільних полів. Наприкінці — повна
// синтетична тека easyBASE (`tests/fixtures/easybase-synthetic.mjs`): стабільні поля й дефекти
// справжніх тек, а також `buildDataset` над нею з інваріантами SPEC §8.
import assert from 'node:assert/strict';
import test from 'node:test';
import { BOOK_FILES as FILES, SHEETS, easybaseCases } from './fixtures/easybase-books.mjs';
import {
  bookOf, cargoAvailable, extrasOf, layoutOf, readBooks, viewOf,
} from './helpers/easybase-reader.mjs';
import {
  SYNTHETIC_FILES, SYNTHETIC_TODAY, SYNTHETIC_YEARS, syntheticJournal, syntheticModel, syntheticWorkbooks,
} from './fixtures/easybase-synthetic.mjs';
import { buildDataset } from '../src/workspace/easybase/easybase-data-core.js';

const READER_REVISION = 2;

// Один запуск Rust на весь файл: усі книги набору читаються разом, результат запам'ятовано.
let loaded = null;
async function load(t) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  loaded ??= easybaseCases().then(cases => ({ cases, output: readBooks(cases) }));
  return loaded;
}

const rowsOf = layout => layout.records.map(record => record.row);
const spansOf = layout => layout.records.map(record => record.rows);
const keysOf = layout => layout.records.map(record => record.key);
const fieldOf = (layout, id) => layout.fields.find(field => field.id === id);

test('helper: некоректні входи відхиляються до запуску cargo', () => {
  const bytes = new Uint8Array([80, 75]);
  assert.throws(() => readBooks([]), /непорожній масив/);
  assert.throws(() => readBooks([{ name: 'a/b.xlsx', bytes }]), /одним компонентом шляху/);
  assert.throws(
    () => readBooks([{ name: 'Книга.xlsx', bytes }, { name: 'книга.XLSX', bytes }]),
    /унікальними без урахування регістру/,
  );
  assert.throws(() => readBooks([{ name: 'a.xlsx', bytes: [80, 75] }]), /Uint8Array/);
});

test('helper: ненульовий код виходу виконавця дає помилку з його stderr', (t) => {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return;
  }
  // 33 випадки — понад межу виконавця (32): він завершується з помилкою.
  const bytes = new Uint8Array([0]);
  const tooMany = Array.from({ length: 33 }, (_, index) => ({ name: `case-${index}.xlsx`, bytes }));
  assert.throws(() => readBooks(tooMany), /завершився зі статусом 1[\s\S]*too many excel form cases: 33/u);
});

test('набір книг: усі файли розпізнані скануванням, жодної помилки читача', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { cases, output } = loadedSet;
  assert.deepEqual(output.files.map(file => file.name).sort(), cases.map(item => item.name).sort());
  for (const file of output.files) {
    assert.equal(file.format, 'xlsx', file.name);
    assert.equal(file.writable, true, file.name);
  }
  assert.deepEqual(output.errors, []);
  assert.equal(output.books.length, cases.length);
  for (const book of output.books) assert.match(book.digest, /^[0-9a-f]{64}$/u, book.fileName);
});

test('readerRevision = 2 угорі, у кожному макеті форми й у кожному check_extras', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  assert.equal(output.readerRevision, READER_REVISION);
  assert.ok(output.views.length >= 8, 'у наборі є принаймні вісім аркушів форм');
  for (const view of output.views) {
    assert.equal(view.layout.readerRevision, READER_REVISION, `${view.fileName}/${view.layout.sheet}`);
    assert.equal(view.layout.fingerprint.length, 64, view.fileName);
  }
  assert.equal(output.extras.length, output.views.length, 'check_extras є для кожного аркуша форми');
  for (const extras of output.extras) {
    assert.equal(extras.readerRevision, READER_REVISION, `${extras.fileName}/${extras.sheet}`);
  }
});

test('check_extras: межі відповіді, повні лічильники й форма полів', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  assert.deepEqual(output.caps, {
    maxCases: 32,
    maxTotalBytes: 32 * 1024 * 1024,
    extras: {
      hiddenValues: 200,
      titleLines: 20,
      tailLines: 30,
      lineCells: 40,
      textInNumberCells: 500,
      formulaCells: 500,
      textChars: 512,
    },
  });
  const { extras: caps } = output.caps;
  for (const extras of output.extras) {
    const where = `${extras.fileName}/${extras.sheet}`;
    for (const key of [
      'hiddenValues', 'titleLines', 'tailLines', 'textInNumberCells', 'formulaCells',
    ]) assert.ok(Array.isArray(extras[key]), `${where}: ${key}`);
    assert.ok(extras.hiddenValues.length <= caps.hiddenValues, where);
    assert.ok(extras.titleLines.length <= caps.titleLines, where);
    assert.ok(extras.tailLines.length <= caps.tailLines, where);
    assert.ok(extras.textInNumberCells.length <= caps.textInNumberCells, where);
    assert.ok(extras.formulaCells.length <= caps.formulaCells, where);
    // Загальні кількості не менші за те, що потрапило у відповідь.
    assert.ok(extras.hiddenTotal >= extras.hiddenValues.length, where);
    assert.ok(extras.titleTotal >= extras.titleLines.length, where);
    assert.ok(extras.tailTotal >= extras.tailLines.length, where);
    assert.ok(extras.textInNumberTotal >= extras.textInNumberCells.length, where);
    assert.ok(extras.formulaTotal >= extras.formulaCells.length, where);
    for (const line of [...extras.titleLines, ...extras.tailLines]) {
      assert.ok(line.cells.length <= caps.lineCells, where);
      for (const lineCell of line.cells) assert.ok(lineCell.text.length <= caps.textChars, where);
    }
  }
});

test('записи кожної форми впорядковані й не перекриваються', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  for (const view of loadedSet.output.views) {
    const { records } = view.layout;
    for (const [index, record] of records.entries()) {
      assert.ok(record.row > view.layout.headerLastRow, `${view.fileName}: запис вище за шапку`);
      assert.ok(record.rows >= 1, view.fileName);
      const next = records[index + 1];
      if (next) {
        assert.ok(record.row + record.rows <= next.row, `${view.fileName}: ${record.row}+${record.rows} перекриває ${next.row}`);
      }
    }
  }
});

test('«N/M» у графі «№» між записами: окремий запис на двох рядках зі своїм ключем', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  const layout = layoutOf(output, FILES.rosterNM, SHEETS.roster);
  assert.equal(layout.kind, 'roster');
  assert.equal(layout.numberColumn, 1);
  // Записи 1, «17/15», 3 — до правила «N/M» запис «17/15» губився б (ціле число в «№» лише в двох).
  assert.deepEqual(rowsOf(layout), [8, 10, 12]);
  assert.deepEqual(spansOf(layout), [2, 2, 2]);
  assert.deepEqual(keysOf(layout), [
    'Зразковий Захар Захарович', 'Умовний Устим Устимович', 'Вигаданий Віктор Вікторович',
  ]);
  assert.deepEqual(layout.records.map(record => record.values.A), ['1', '17/15', '3']);
  assert.deepEqual(layout.records.map(record => record.vacant), [false, false, false]);
  const integerNumbered = layout.records.filter(record => /^\d+$/u.test(record.values.A));
  assert.equal(integerNumbered.length, 2, 'лише два записи мали б цілий номер у «№»');
  assert.equal(layout.records.length, 3, 'з «N/M» записів три');
  const nm = layout.records[1];
  assert.deepEqual(nm.section, ['Перший підрозділ', 'Штурмани']);
  assert.equal(nm.values.D, 'к-н');
  assert.equal(nm.values.G, '20');
  // Графа «№» змішана: текст «17/15» робить її текстовою, а не числовою.
  assert.equal(fieldOf(layout, 'A').kind, 'text');
  const summary = bookOf(output, FILES.rosterNM).sheets.find(sheet => sheet.name === SHEETS.roster);
  assert.equal(summary.records, 3);
  assert.equal(summary.vacant, 0);
  // «Перевірка заповнення» бачить «17/15» як текст у числовій графі саме тут.
  const extras = extrasOf(output, FILES.rosterNM, SHEETS.roster);
  assert.equal(extras.textInNumberTotal, 1);
  assert.deepEqual(extras.textInNumberCells.map(item => [item.reference, item.recordRow, item.fieldId, item.text]), [
    ['A10', 10, 'A', '17/15'],
  ]);
});

test('«N/M» одразу після однорядкового «вакант»: окрема особа, а не 2-й рядок вакансії', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  const layout = layoutOf(output, FILES.rosterNMAfterVacant, SHEETS.roster);
  assert.deepEqual(rowsOf(layout), [8, 10, 11, 13]);
  assert.deepEqual(spansOf(layout), [2, 1, 2, 2]);
  assert.deepEqual(layout.records.map(record => record.vacant), [false, true, false, false]);
  const vacant = layout.records[1];
  assert.equal(vacant.key, 'вакант');
  assert.equal(vacant.rows, 1);
  // Дані наступної особи не потрапляють у вакансію.
  assert.deepEqual(vacant.values, { A: '2', B: 'Пом. ком.', E: 'вакант' });
  const person = layout.records[2];
  assert.equal(person.row, 11);
  assert.equal(person.key, 'Умовна Олена Олегівна');
  assert.equal(person.values.A, '17/15');
  assert.equal(person.values.D, 'ст. л-т');
  assert.equal(person.values.G, '25');
  assert.equal(person.vacant, false);
  assert.deepEqual(person.section, ['Другий підрозділ', 'Помічники']);
  const summary = bookOf(output, FILES.rosterNMAfterVacant).sheets.find(sheet => sheet.name === SHEETS.roster);
  assert.equal(summary.records, 3, 'вакансія рахується окремо від записів');
  assert.equal(summary.vacant, 1);
});

test('«1/2» у першої особи під шапкою без рядка номерів граф: це запис, а не шапка', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  const layout = layoutOf(output, FILES.trainingNMFirst, SHEETS.training);
  assert.equal(layout.kind, 'training');
  assert.equal(layout.headerLastRow, 4);
  assert.deepEqual(rowsOf(layout), [8, 10]);
  assert.deepEqual(layout.records.map(record => record.values.A), ['1/2', '2']);
  assert.deepEqual(keysOf(layout), ['ТЕСТЕНКО І.І.', 'ПРОБНИЙ П.П.']);
  assert.equal(extrasOf(output, FILES.trainingNMFirst, SHEETS.training).textInNumberCells[0].reference, 'A8');
});

test('приховані значення під об\'єднаннями: фантомного запису немає, лічильник і примітка є', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  const layout = layoutOf(output, FILES.trainingMergedHidden, SHEETS.training);
  assert.equal(layout.kind, 'training');
  // Старі значення A11, D11 і F11 лежать під об'єднаннями другої особи (рядки 10–11).
  assert.deepEqual(rowsOf(layout), [8, 10]);
  assert.deepEqual(spansOf(layout), [2, 2]);
  assert.deepEqual(keysOf(layout), ['ТЕСТЕНКО І.І.', 'ПРОБНИЙ П.П.']);
  assert.ok(!layout.records.some(record => record.row === 11), 'запису на рядку 11 немає');
  assert.ok(!JSON.stringify(layout.records).includes('ЗАЛИШКОВИЙ'), 'приховане ПІБ не потрапило в записи');
  const [first, second] = layout.records;
  assert.equal(first.values.A, '1');
  assert.equal(first.values['F+1'], '5', '2-й рядок першої особи — справжнє значення, не приховане');
  assert.equal(second.values.A, '2', 'не «6» з-під об\'єднання');
  assert.equal(second.values.F, '20');
  assert.equal(second.values['F+1'], undefined, 'не «7» з-під об\'єднання');
  // Примітка для користувача: одна окрема строка з кількістю прихованих значень.
  const hiddenNotes = layout.notes.filter(note => note.includes('приховані значення'));
  assert.equal(hiddenNotes.length, 1);
  assert.match(hiddenNotes[0], /^Під об'єднаними клітинками є приховані значення \(3\): Excel їх не показує/u);
  // Перелік прихованих значень для «Перевірки заповнення».
  const extras = extrasOf(output, FILES.trainingMergedHidden, SHEETS.training);
  assert.equal(extras.hiddenTotal, 3);
  assert.deepEqual(
    extras.hiddenValues.map(item => [item.reference, item.text, item.merge]),
    [['A11', '6', 'A10:A11'], ['D11', 'ЗАЛИШКОВИЙ З.З.', 'D10:D11'], ['F11', '7', 'F10:F11']],
  );
  const summary = bookOf(output, FILES.trainingMergedHidden).sheets[0];
  assert.equal(summary.records, 2);
});

test('книги без значень під об\'єднаннями не мають ні приміток, ні прихованих значень', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  for (const [file, sheet] of [
    [FILES.training, SHEETS.training], [FILES.roster, SHEETS.roster],
    [FILES.rosterNM, SHEETS.roster], [FILES.fuel, SHEETS.fuel],
  ]) {
    const layout = layoutOf(output, file, sheet);
    assert.ok(!layout.notes.some(note => note.includes('приховані значення')), file);
    const extras = extrasOf(output, file, sheet);
    assert.equal(extras.hiddenTotal, 0, file);
    assert.deepEqual(extras.hiddenValues, [], file);
  }
});

test('неможлива дата текстом у графі дат: сире значення лишається, графа лишається датою', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  const layout = layoutOf(output, FILES.rosterBadDate, SHEETS.roster);
  assert.deepEqual(rowsOf(layout), [8, 10, 12]);
  // Читач нічого не виправляє мовчки: «31.02.1990» і «45.13.1988» повертаються як є.
  assert.deepEqual(layout.records.map(record => record.values.F), ['31.02.1990', '45.13.1988', '07.05.1990']);
  assert.equal(fieldOf(layout, 'F').kind, 'date', 'справжня дата в одній клітинці робить графу датою');
  assert.equal(fieldOf(layout, 'F').label, 'Дата народження');
  assert.deepEqual(output.errors, []);
  // Це не «текст у числовій графі»: дати перевіряє інший шар.
  assert.equal(extrasOf(output, FILES.rosterBadDate, SHEETS.roster).textInNumberTotal, 0);
});

test('«Бойовий розрахунок»: стабільні кадрування, ключі й види граф', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  const view = viewOf(output, FILES.roster, SHEETS.roster);
  assert.equal(view.writable, true);
  const { layout } = view;
  assert.equal(layout.kind, 'roster');
  assert.equal(layout.kindLabel, 'Бойовий розрахунок');
  assert.equal(layout.numberColumn, 1);
  assert.equal(layout.headerFirstRow, 2);
  assert.equal(layout.headerLastRow, 5);
  assert.deepEqual(rowsOf(layout), [8, 10, 14, 15]);
  assert.deepEqual(spansOf(layout), [2, 2, 1, 2]);
  assert.deepEqual(layout.records.map(record => record.vacant), [false, false, true, false]);
  // Ключ нормалізований (перенос рядка → пробіл), значення лишається сирим.
  assert.equal(layout.records[0].key, 'Тестенко Іван Іванович');
  assert.equal(layout.records[0].values.E, 'Тестенко\nІван Іванович');
  assert.equal(layout.records[3].key, layout.records[0].key, 'та сама особа в іншому розділі');
  assert.deepEqual(layout.records[0].section, ['Перший підрозділ', 'Штурмани']);
  assert.deepEqual(layout.records[3].section, ['Другий підрозділ', 'Помічники']);
  assert.equal(layout.records[0].values.F, '11.08.1987');
  assert.equal(layout.records[0].values['H+1'], 'Тип-2 – 5');
  for (const [id, kind] of [
    ['A', 'number'], ['B', 'text'], ['C', 'date'], ['E', 'text'], ['F', 'date'], ['G', 'number'],
    ['H', 'text'], ['I', 'mark'], ['L', 'mark'], ['M', 'text'],
  ]) assert.equal(fieldOf(layout, id).kind, kind, id);
  assert.equal(fieldOf(layout, 'E').key, true);
  assert.equal(layout.fields.filter(field => field.key).length, 1);
  assert.equal(fieldOf(layout, 'H+1').rowOffset, 1);
  // Прихований блок формул і область друку: примітки для користувача, формули не читаються як записи.
  assert.equal(layout.formulaCells, 2);
  assert.ok(layout.notes.some(note => note.includes('На аркуші 2 клітинок із формулами')));
  assert.ok(layout.notes.some(note => note.includes('Рядки після 18 (за областю друку)')));
  const summary = bookOf(output, FILES.roster);
  assert.deepEqual(summary.sheets.map(sheet => [sheet.name, sheet.kind, sheet.records, sheet.vacant]), [
    ['БР', 'roster', 3, 1], ['Лист1', 'unknown', 0, 0],
  ]);
  assert.equal(viewOf(output, FILES.roster, 'Лист1'), undefined, 'для аркуша без форми вигляду немає');
  const extras = extrasOf(output, FILES.roster, SHEETS.roster);
  assert.equal(extras.formulaTotal, 2);
  assert.deepEqual(extras.formulaCells.map(item => [item.reference, item.formula]), [
    ['I20', 'SUM(I21:I30)'], ['I21', 'LEN(I8)'],
  ]);
  assert.equal(extras.titleTotal, 1);
  assert.equal(extras.tailTotal, 1);
  assert.equal(extras.textInNumberTotal, 0);
});

test('«Рівень підготовки»: два записи без рядка номерів граф, підсумки внизу', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  const layout = layoutOf(output, FILES.training, SHEETS.training);
  assert.equal(layout.kind, 'training');
  assert.equal(layout.headerFirstRow, 2);
  assert.equal(layout.headerLastRow, 4);
  assert.deepEqual(rowsOf(layout), [8, 10]);
  assert.deepEqual(spansOf(layout), [2, 2]);
  assert.deepEqual(keysOf(layout), ['ТЕСТЕНКО І.І.', 'ПРОБНИЙ П.П.']);
  assert.equal(fieldOf(layout, 'D').key, true);
  for (const [id, kind] of [
    ['A', 'number'], ['D', 'text'], ['E', 'date'], ['F', 'number'], ['G', 'mark'], ['H', 'mark'],
  ]) assert.equal(fieldOf(layout, id).kind, kind, id);
  assert.equal(layout.records[0].values.E, '18.02.1982');
  assert.equal(layout.records[1].values.H, 'X');
  assert.ok(layout.notes.some(note => note.startsWith('Підсумки під таблицею EasyWAR не перераховує')));
  const extras = extrasOf(output, FILES.training, SHEETS.training);
  assert.equal(extras.tailTotal, 3);
  assert.equal(extras.formulaTotal, 1);
  assert.equal(extras.formulaCells[0].formula, 'SUM(G12,1)');
});

test('«Додаток по ПММ»: ключ (частина, дислокація), повтор ключа, текст у числовій графі', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { output } = loadedSet;
  const layout = layoutOf(output, FILES.fuel, SHEETS.fuel);
  assert.equal(layout.kind, 'fuel');
  assert.equal(layout.numberColumn, null);
  assert.equal(layout.headerFirstRow, 5);
  assert.equal(layout.headerLastRow, 6);
  assert.deepEqual(rowsOf(layout), [7, 8, 9, 10]);
  assert.deepEqual(spansOf(layout), [1, 1, 1, 1]);
  assert.deepEqual(keysOf(layout), [
    'А0001 — Пункт-1', 'А0002 — Пункт-1', 'А0003 — Пункт-2', 'А0003 — Пункт-2',
  ]);
  assert.deepEqual(layout.fields.filter(field => field.key).map(field => field.id), ['B', 'C']);
  assert.equal(fieldOf(layout, 'E').kind, 'number');
  assert.equal(fieldOf(layout, 'D').kind, 'text', '«55т» робить графу текстовою');
  assert.equal(layout.records[0].values.D, '10.5');
  const extras = extrasOf(output, FILES.fuel, SHEETS.fuel);
  assert.deepEqual(extras.textInNumberCells.map(item => [item.reference, item.text]), [['D8', '55т']]);
  assert.equal(extras.titleTotal, 2);
  assert.equal(extras.tailTotal, 1);
  assert.deepEqual(
    bookOf(output, FILES.fuel).sheets.map(sheet => [sheet.name, sheet.kind, sheet.records]),
    [['Лист1', 'fuel', 4], ['Лист2', 'unknown', 0]],
  );
});

test('той самий вхід не запускає cargo вдруге (результат запам\'ятовано за вмістом)', async (t) => {
  const loadedSet = await load(t);
  if (!loadedSet) return;
  const { cases, output } = loadedSet;
  assert.equal(readBooks(cases), output);
  const rebuilt = await easybaseCases();
  assert.equal(readBooks(rebuilt), output, 'збирання книг детерміноване: той самий вміст — той самий результат');
});

/* ------------------------------------------------ повна синтетична тека easyBASE */

let synthetic = null;
async function loadSynthetic(t) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  synthetic ??= syntheticWorkbooks({ training: 1, fuel: 2 }).then(cases => readBooks(cases));
  return synthetic;
}

test('синтетична тека easyBASE: кадрування, лічильники й дефекти справжніх тек стабільні', async (t) => {
  const output = await loadSynthetic(t);
  if (!output) return;
  assert.deepEqual(output.errors, []);
  assert.equal(output.readerRevision, READER_REVISION);
  const sheets = name => bookOf(output, name).sheets.map(sheet => [sheet.name, sheet.kind, sheet.records, sheet.vacant]);
  assert.deepEqual(sheets(SYNTHETIC_FILES.cmd), [['БР', 'roster', 27, 3]]);
  assert.deepEqual(sheets(SYNTHETIC_FILES.nav), [['БР', 'roster', 27, 5]]);
  assert.deepEqual(sheets(SYNTHETIC_FILES.f21), [
    ['Управління', 'training', 2, 0], ['1 ае', 'training', 7, 0], ['2 ае', 'training', 4, 0], ['Верт. ланка', 'training', 3, 1],
  ]);
  assert.deepEqual(sheets(SYNTHETIC_FILES.pmmYear), [['Лист1', 'fuel', 4, 0]]);
  assert.deepEqual(sheets(SYNTHETIC_FILES.pmm).map(([, kind, records]) => [kind, records]), Array(6).fill(['fuel', 4]));

  const nav = layoutOf(output, SYNTHETIC_FILES.nav, 'БР');
  assert.equal(nav.fields.find(field => field.id === 'K').label, `Наліт за ${SYNTHETIC_YEARS.year} / ДСК`, 'гриф лишається в підписі читача; прибирає його cleanLabel');
  assert.equal(nav.fields.find(field => field.id === 'A').kind, 'text', '«N/M» робить графу «№» текстовою');
  const nm = nav.records.filter(record => /^\d+\/\d+$/u.test(record.values.A ?? ''));
  assert.equal(nm.length, 1, 'запис із «N/M» не губиться');
  assert.equal(nm[0].rows, 2);
  assert.equal(nm[0].vacant, false);
  const truth = syntheticModel({ training: 1, fuel: 2 }).positions.find(pos => pos.nm);
  assert.equal(nm[0].values.B, truth.title);
  assert.deepEqual([...new Set(nav.records.map(record => record.section.length))], [2], 'розділи — пари «підрозділ › категорія»');
  const twoLine = nav.records.find(record => /\n/u.test(record.values.E ?? ''));
  assert.ok(twoLine && !/\n/u.test(twoLine.key), 'ключ без переносу, сире значення — з ним');
  assert.equal(layoutOf(output, SYNTHETIC_FILES.cmd, 'БР').records.filter(record => record.vacant).length, 3);
  const year = extrasOf(output, SYNTHETIC_FILES.pmmYear, 'Лист1');
  assert.deepEqual(year.titleLines.map(line => line.cells.map(cell => [cell.reference, cell.text])),
    [[['B4', `Стан забезпечення пальним у ${SYNTHETIC_YEARS.year} році`]]]);
  const received = layoutOf(output, SYNTHETIC_FILES.pmmYear, 'Лист1').records[1].values.D;
  assert.match(received, /т$/u, 'хвіст «т» у числі лишається в сирому значенні');
});

test('синтетична тека easyBASE: buildDataset дає інваріанти SPEC §8', async (t) => {
  const output = await loadSynthetic(t);
  if (!output) return;
  const model = syntheticModel({ training: 1, fuel: 2 });
  const data = buildDataset({ ...output, journal: syntheticJournal() }, { today: SYNTHETIC_TODAY });
  assert.deepEqual(buildDataset({ ...output, journal: syntheticJournal() }, { today: SYNTHETIC_TODAY }), data, 'детерміновано');
  assert.equal(data.positions.length, model.positions.length);
  const vacant = data.positions.filter(pos => pos.vacant);
  assert.equal(vacant.length, model.positions.filter(pos => pos.vacant).length);
  assert.equal(data.positions.length - vacant.length, data.people.reduce((sum, person) => sum + person.positionIds.length, 0));
  assert.equal(data.people.length, model.people.length);
  assert.equal(data.f21.length, model.f21.length);
  assert.equal(data.links.conflicts.length, model.conflicts.length);
  assert.equal(data.fuel.length, model.fuel.length);
  assert.equal(data.journal.length, model.journal);
  assert.ok(data.range.from <= data.range.to);
  assert.ok(!/ДСК|службового користування/iu.test(JSON.stringify(data)), 'грифа немає ніде в наборі');
});
