// Малі вигадані книги .xlsx для контрактних тестів читача форм easyBASE.
// Книги збираються під час тесту (файлів у репозиторії немає), дані повністю
// синтетичні: вигадані прізвища, умовні частини й пункти, жодних реальних таблиць.
//
// Розкладка клітинок повторює синтетичні книги Rust-читача
// (`src-tauri/src/excel_forms/synthetic.rs`), тож читач кадрує їх як форми
// «Бойовий розрахунок», «Рівень підготовки» і «Додаток по ПММ». Zip пише готовий
// `writeZip` із застарілого ядра `src/air.html` — власного писача zip тут немає.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const HTML = new URL('../../src/air.html', import.meta.url);

let corePromise = null;

/** Ядро `.xlsx` зі застарілого `src/air.html` (`readZip`/`writeZip`), завантажене один раз. */
export function legacyZipCore() {
  corePromise ??= (async () => {
    const html = await readFile(HTML, 'utf8');
    const marker = html.indexOf('CORE — робота з .xlsx');
    assert.notEqual(marker, -1, 'legacy CORE script must exist');
    const start = html.lastIndexOf('<script>', marker);
    const end = html.indexOf('</script>', marker);
    assert.ok(start !== -1 && end !== -1, 'legacy CORE script bounds');
    const module = { exports: {} };
    vm.runInNewContext(html.slice(start + '<script>'.length, end), {
      module, TextEncoder, TextDecoder, CompressionStream, DecompressionStream,
    }, { filename: 'legacy-easywar-core.js', timeout: 5000 });
    return module.exports;
  })();
  return corePromise;
}

/* ---------------------------------------------------------------- клітинки */

/** Клітинки: `text`, `number`, `date` (серійне число зі стилем 1), `empty`, `formula`. */
export const cell = {
  text: (reference, value) => ({ reference, kind: 'text', value }),
  number: (reference, value, style = null) => ({ reference, kind: 'number', value, style }),
  date: (reference, serial) => ({ reference, kind: 'number', value: serial, style: 1 }),
  empty: (reference, style = null) => ({ reference, kind: 'empty', style }),
  formula: (reference, formula, cached) => ({ reference, kind: 'formula', formula, cached }),
  styled: (item, style) => ({ ...item, style }),
};

function xml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function parseReference(reference) {
  const match = /^([A-Z]+)(\d+)$/.exec(reference);
  assert.ok(match, `bad cell reference: ${reference}`);
  let col = 0;
  for (const letter of match[1]) col = col * 26 + (letter.charCodeAt(0) - 64);
  return { row: Number(match[2]), col };
}

function sheetXml(sheet) {
  const sorted = sheet.cells
    .map(item => ({ item, ...parseReference(item.reference) }))
    .sort((a, b) => a.row - b.row || a.col - b.col);
  let rows = '';
  let current = 0;
  for (const { item, row } of sorted) {
    if (row !== current) {
      if (current) rows += '</row>';
      rows += `<row r="${row}">`;
      current = row;
    }
    const r = item.reference;
    const style = item.style == null ? '' : ` s="${item.style}"`;
    if (item.kind === 'empty') rows += `<c r="${r}"${style}/>`;
    else if (item.kind === 'text') {
      rows += `<c r="${r}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(item.value)}</t></is></c>`;
    } else if (item.kind === 'number') rows += `<c r="${r}"${style}><v>${item.value}</v></c>`;
    else rows += `<c r="${r}"${style}><f>${xml(item.formula)}</f><v>${item.cached}</v></c>`;
  }
  if (current) rows += '</row>';
  const merges = sheet.merges?.length
    ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map(ref => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>`
    : '';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<sheetData>${rows}</sheetData>${merges}</worksheet>`;
}

// Стилі: 1 — дата `dd.mm.yy` з рамкою, 2 і 3 — рамка, 4 — число `0.00` з рамкою.
const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd\\.mm\\.yy"/></numFmts>'
  + '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="2"><border/><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
  + '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>'
  + '<xf numFmtId="2" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
  + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/**
 * Книга з аркушів `{name, cells, merges?, printArea?}` → байти `.xlsx`.
 * `printArea` — область друку (`$A$1:$M$18`) для аркуша.
 */
export async function buildWorkbook(sheets) {
  const core = await legacyZipCore();
  const types = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + '</Types>';
  const sheetTags = sheets.map((sheet, index) =>
    `<sheet name="${xml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
  const defined = sheets
    .map((sheet, index) => sheet.printArea
      ? `<definedName name="_xlnm.Print_Area" localSheetId="${index}">'${xml(sheet.name)}'!${sheet.printArea}</definedName>`
      : '')
    .join('');
  const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}">`
    + `<sheets>${sheetTags}</sheets>${defined ? `<definedNames>${defined}</definedNames>` : ''}</workbook>`;
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`;
  const entries = {
    '[Content_Types].xml': types,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': workbook,
    'xl/_rels/workbook.xml.rels': rels,
    'xl/styles.xml': STYLES,
  };
  sheets.forEach((sheet, index) => { entries[`xl/worksheets/sheet${index + 1}.xml`] = sheetXml(sheet); });
  const encoder = new TextEncoder();
  const zipped = await core.writeZip(Object.entries(entries).map(([name, content]) => ({
    name,
    nameBytes: encoder.encode(name),
    flags: 0x0800,
    time: 0,
    date: 0,
    newData: encoder.encode(content),
  })));
  // writeZip працює в окремому контексті vm: копія — Uint8Array цього світу (instanceof, Buffer).
  return Uint8Array.from(zipped);
}

/* ----------------------------------------------------- «Бойовий розрахунок» */

/** Шапка «Бойового розрахунку»: рядки 1–5, рядок 5 — номери граф. */
function rosterHeader() {
  const cells = [
    cell.text('A1', 'Бойовий розрахунок (синтетичний)'),
    cell.text('A2', '№ з/п'),
    cell.text('B2', 'Посада'),
    cell.text('C2', 'Дата призначення'),
    cell.text('D2', 'Звання'),
    cell.text('E2', 'П.І.Б.'),
    cell.text('F2', 'Дата народження'),
    cell.text('G2', 'Наліт за 2026'),
    cell.text('H2', 'Наліт по типах'),
    cell.text('I2', 'Підготовка до БД'),
    cell.text('I3', 'день'),
    cell.text('K3', 'ніч'),
    cell.text('I4', 'пму'),
    cell.text('J4', 'сму'),
    cell.text('K4', 'пму'),
    cell.text('L4', 'сму'),
    cell.text('M2', 'Стрибки з парашутом'),
  ];
  'ABCDEFGHIJKLM'.split('').forEach((letter, index) => {
    cells.push(cell.text(`${letter}5`, String(index + 1)));
  });
  return cells;
}

const ROSTER_HEADER_MERGES = ['A1:M1', 'I2:L2', 'I3:J3', 'K3:L3'];

function rosterSheet(body, merges, printArea, name = 'БР') {
  return {
    name,
    cells: [...rosterHeader(), ...body],
    merges: [...ROSTER_HEADER_MERGES, ...merges],
    printArea,
  };
}

/**
 * «Бойовий розрахунок»: розділи, 2 рядки на особу, «вакант», примітка внизу і
 * прихований блок формул за областю друку (ПІБ «Тестенко Іван Іванович» двічі —
 * у різних розділах).
 */
export function rosterBook() {
  return buildWorkbook([
    {
      name: 'БР',
      cells: [
        ...rosterHeader(),
        cell.text('A6', 'Перший підрозділ'),
        cell.text('A7', 'Штурмани'),
        cell.number('A8', 1),
        cell.text('B8', 'Штурман'),
        cell.date('C8', 44777),
        cell.text('D8', 'м-р'),
        cell.text('E8', 'Тестенко\nІван Іванович'),
        cell.date('F8', 32000),
        cell.number('G8', 46, 2),
        cell.text('H8', 'Тип-1 – 10'),
        cell.text('I8', '+'),
        cell.text('J8', ' + '),
        cell.empty('K8', 2),
        cell.empty('L8', 2),
        cell.text('M8', '16.05.26'),
        cell.text('H9', 'Тип-2 – 5'),
        cell.number('A10', 2),
        cell.text('B10', 'Штурман'),
        cell.text('D10', 'к-н'),
        cell.text('E10', 'Пробний Петро'),
        cell.date('F10', 33000),
        cell.number('G10', 30, 2),
        cell.empty('I10', 2),
        cell.text('A12', 'Другий підрозділ'),
        cell.text('A13', 'Помічники'),
        cell.number('A14', 1),
        cell.text('B14', 'Пом. ком.'),
        cell.text('E14', 'вакант'),
        cell.number('A15', 2),
        cell.text('B15', 'Пом. ком.'),
        cell.text('E15', 'Тестенко\nІван Іванович'),
        cell.number('G15', 12, 2),
        cell.text('A17', 'Примітка: синтетичні дані'),
        cell.formula('I20', 'SUM(I21:I30)', 1),
        cell.formula('I21', 'LEN(I8)', 1),
      ],
      merges: [...ROSTER_HEADER_MERGES, 'A8:A9', 'E8:E9', 'F8:F9', 'A10:A11', 'E10:E11', 'A15:A16', 'E15:E16'],
      printArea: '$A$1:$M$18',
    },
    { name: 'Лист1', cells: [cell.text('A1', 'Гриф (синтетичний)')], merges: [] },
  ]);
}

/**
 * «Бойовий розрахунок» із номером «17/15» у графі «№» другої особи між записами 1 і 3:
 * три особи, кожна на двох рядках (8–9, 10–11, 12–13).
 */
export function rosterNMBook() {
  return buildWorkbook([rosterSheet([
    cell.text('A6', 'Перший підрозділ'),
    cell.text('A7', 'Штурмани'),
    cell.number('A8', 1),
    cell.text('B8', 'Штурман'),
    cell.text('D8', 'м-р'),
    cell.text('E8', 'Зразковий Захар Захарович'),
    cell.date('F8', 32000),
    cell.number('G8', 40, 2),
    cell.text('A10', '17/15'),
    cell.text('B10', 'Штурман'),
    cell.text('D10', 'к-н'),
    cell.text('E10', 'Умовний Устим Устимович'),
    cell.date('F10', 33000),
    cell.number('G10', 20, 2),
    cell.number('A12', 3),
    cell.text('B12', 'Штурман'),
    cell.text('D12', 'ст. л-т'),
    cell.text('E12', 'Вигаданий Віктор Вікторович'),
    cell.number('G12', 15, 2),
    cell.text('A14', 'Примітка: синтетичні дані'),
  ], [
    'A8:A9', 'E8:E9', 'F8:F9', 'A10:A11', 'E10:E11', 'F10:F11', 'A12:A13', 'E12:E13',
  ], '$A$1:$M$15')]);
}

/**
 * «17/15» (рядок 11) одразу після однорядкового «вакант» (рядок 10): це окрема особа
 * на рядках 11–12, а не «другий рядок» вакансії.
 */
export function rosterNMAfterVacantBook() {
  return buildWorkbook([rosterSheet([
    cell.text('A6', 'Другий підрозділ'),
    cell.text('A7', 'Помічники'),
    cell.number('A8', 1),
    cell.text('B8', 'Пом. ком.'),
    cell.text('D8', 'к-н'),
    cell.text('E8', 'Зразковий Захар Захарович'),
    cell.number('G8', 30, 2),
    cell.text('H8', 'Тип-1 – 4'),
    cell.text('H9', 'Тип-2 – 2'),
    cell.number('A10', 2),
    cell.text('B10', 'Пом. ком.'),
    cell.text('E10', 'вакант'),
    cell.text('A11', '17/15'),
    cell.text('B11', 'Пом. ком.'),
    cell.text('D11', 'ст. л-т'),
    cell.text('E11', 'Умовна Олена Олегівна'),
    cell.number('G11', 25, 2),
    cell.number('A13', 4),
    cell.text('B13', 'Пом. ком.'),
    cell.text('D13', 'л-т'),
    cell.text('E13', 'Вигаданий Віктор Вікторович'),
    cell.number('G13', 10, 2),
    cell.text('A15', 'Примітка: синтетичні дані'),
  ], ['A8:A9', 'E8:E9', 'A11:A12', 'E11:E12', 'A13:A14', 'E13:E14'], '$A$1:$M$16')]);
}

/**
 * «Бойовий розрахунок» з неможливими датами народження текстом у графі «Дата народження»
 * (F): «31.02.1990» і «45.13.1988»; у третьої особи — справжня дата. Читач не виправляє
 * сире значення, лише повертає його як текст.
 */
export function rosterBadDateBook() {
  return buildWorkbook([rosterSheet([
    cell.text('A6', 'Перший підрозділ'),
    cell.text('A7', 'Штурмани'),
    cell.number('A8', 1),
    cell.text('B8', 'Штурман'),
    cell.text('D8', 'м-р'),
    cell.text('E8', 'Зразковий Захар Захарович'),
    cell.text('F8', '31.02.1990'),
    cell.number('G8', 40, 2),
    cell.number('A10', 2),
    cell.text('B10', 'Штурман'),
    cell.text('D10', 'к-н'),
    cell.text('E10', 'Умовний Устим Устимович'),
    cell.text('F10', '45.13.1988'),
    cell.number('G10', 20, 2),
    cell.number('A12', 3),
    cell.text('B12', 'Штурман'),
    cell.text('D12', 'ст. л-т'),
    cell.text('E12', 'Вигаданий Віктор Вікторович'),
    cell.date('F12', 33000),
    cell.number('G12', 15, 2),
    cell.text('A14', 'Примітка: синтетичні дані'),
  ], ['A8:A9', 'E8:E9', 'A10:A11', 'E10:E11', 'A12:A13', 'E12:E13'], '$A$1:$M$15')]);
}

/* ------------------------------------------------------ «Рівень підготовки» */

function trainingSheet() {
  return {
    name: 'ТрАЕ',
    cells: [
      cell.text('A1', 'Досягнутий рівень підготовки (синтетичний)'),
      cell.text('A2', '№ за/сп'),
      cell.text('B2', 'Посада'),
      cell.text('C2', 'Військове звання'),
      cell.text('D2', 'Прізвище та ініціали'),
      cell.text('E2', 'Дата народження'),
      cell.text('F2', 'наліт у 2026 році'),
      cell.text('G2', 'Класність'),
      cell.text('G4', '1 клас'),
      cell.text('H4', '2 клас'),
      cell.number('A8', 1),
      cell.text('B8', 'Ком.'),
      cell.text('D8', 'ТЕСТЕНКО І.І.'),
      cell.date('E8', 30000),
      cell.number('F8', 108),
      cell.text('G8', 'X'),
      cell.number('A10', 2),
      cell.text('D10', 'ПРОБНИЙ П.П.'),
      cell.number('F10', 20),
      cell.text('H10', 'X'),
      cell.text('A12', ' Підготовлено до початку року'),
      cell.number('G12', 1),
      cell.formula('G13', 'SUM(G12,1)', 2),
      cell.text('A14', 'ПРИМІТКА: синтетичні дані'),
    ],
    merges: ['G2:H3', 'A8:A9', 'D8:D9', 'A10:A11', 'D10:D11'],
  };
}

/** «Рівень підготовки»: ПІБ у графі D, 2 рядки на особу, підсумки з формулами внизу. */
export function trainingBook() {
  return buildWorkbook([trainingSheet()]);
}

/** Перша особа «Рівня підготовки» з номером «1/2» одразу під шапкою (без рядка номерів граф). */
export function trainingNMFirstBook() {
  const sheet = trainingSheet();
  sheet.cells = sheet.cells.filter(item => item.reference !== 'A8');
  sheet.cells.push(cell.text('A8', '1/2'));
  return buildWorkbook([sheet]);
}

/**
 * «Рівень підготовки» зі старими значеннями під об'єднаннями другої особи (A11, D11, F11),
 * як їх лишають старі `.xls`: Excel їх не показує, фантомного запису бути не має.
 */
export function trainingMergedHiddenBook() {
  const sheet = trainingSheet();
  sheet.cells.push(
    cell.number('F9', 5),
    cell.number('A11', 6),
    cell.text('D11', 'ЗАЛИШКОВИЙ З.З.'),
    cell.number('F11', 7),
  );
  sheet.merges.push('F10:F11');
  return buildWorkbook([sheet]);
}

/* ------------------------------------------------------------- «ПММ» */

/** «Додаток по ПММ»: ключ (частина, дислокація), повтор ключа, підпис; зайвий «Лист2». */
export function fuelBook() {
  return buildWorkbook([
    {
      name: 'Лист1',
      cells: [
        cell.text('R1', 'Гриф (синтетичний)'),
        cell.text('B4', 'Стан забезпечення пальним (синтетичний)'),
        cell.text('B5', 'Військова частина'),
        cell.text('C5', 'Дислокація'),
        cell.text('D5', 'Пальне'),
        cell.text('G5', 'Наліт'),
        cell.text('D6', 'Отримано, т'),
        cell.text('E6', 'Використано, кг'),
        cell.text('F6', 'Залишок, т'),
        cell.text('G6', 'Середній наліт'),
        cell.text('H6', 'Загальний наліт'),
        cell.styled(cell.text('B7', 'А0001'), 3),
        cell.styled(cell.text('C7', 'Пункт-1'), 3),
        cell.number('D7', 10.5, 4),
        cell.number('E7', 4.25, 4),
        cell.number('F7', 6.25, 4),
        cell.styled(cell.text('G7', '10:20'), 3),
        cell.styled(cell.text('B8', 'А0002'), 3),
        cell.styled(cell.text('C8', 'Пункт-1'), 3),
        cell.styled(cell.text('D8', '55т'), 3),
        cell.empty('E8', 4),
        cell.styled(cell.text('B9', 'А0003'), 3),
        cell.styled(cell.text('C9', 'Пункт-2'), 3),
        cell.number('D9', 1, 4),
        cell.styled(cell.text('B10', 'А0003'), 3),
        cell.styled(cell.text('C10', 'Пункт-2'), 3),
        cell.number('D10', 2, 4),
        cell.text('B11', 'Командир частини (синтетичний підпис)'),
      ],
      merges: ['B4:H4', 'B5:B6', 'C5:C6', 'D5:F5', 'G5:H5', 'G7:G8', 'H7:H8', 'B11:D11'],
    },
    { name: 'Лист2', cells: [cell.text('A16', 'Гриф (синтетичний)')], merges: ['A16:H24'] },
  ]);
}

/* ---------------------------------------------------------------- набір */

/** Імена файлів набору (унікальні без урахування регістру, без підтек). */
export const BOOK_FILES = Object.freeze({
  roster: 'roster.xlsx',
  rosterNM: 'roster-n-m.xlsx',
  rosterNMAfterVacant: 'roster-n-m-after-vacant.xlsx',
  rosterBadDate: 'roster-bad-date.xlsx',
  training: 'training.xlsx',
  trainingNMFirst: 'training-n-m-first.xlsx',
  trainingMergedHidden: 'training-merged-hidden.xlsx',
  fuel: 'fuel.xlsx',
});

/** Імена аркушів форм у книгах набору. */
export const SHEETS = Object.freeze({ roster: 'БР', training: 'ТрАЕ', fuel: 'Лист1' });

/** Усі книги набору як випадки для виконавця читача: `[{name, bytes}]`. */
export async function easybaseCases() {
  const builders = {
    [BOOK_FILES.roster]: rosterBook,
    [BOOK_FILES.rosterNM]: rosterNMBook,
    [BOOK_FILES.rosterNMAfterVacant]: rosterNMAfterVacantBook,
    [BOOK_FILES.rosterBadDate]: rosterBadDateBook,
    [BOOK_FILES.training]: trainingBook,
    [BOOK_FILES.trainingNMFirst]: trainingNMFirstBook,
    [BOOK_FILES.trainingMergedHidden]: trainingMergedHiddenBook,
    [BOOK_FILES.fuel]: fuelBook,
  };
  return Promise.all(Object.entries(builders).map(async ([name, build]) => ({
    name,
    bytes: await build(),
  })));
}
