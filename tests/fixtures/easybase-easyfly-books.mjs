// Малі вигадані книги .xlsx для тестів EasyFLY → «Таблиці» (знімок клітинок, план запису) на справжньому
// читачі форм (Rust). Збираються під час тесту через `buildWorkbook` з `easybase-books.mjs`; жодних
// реальних таблиць: вигадані прізвища, умовні дати. Усі книги — «Склад» з рядком шапки 2, рядком номерів
// граф 3 і записами з рядка 4 по два рядки на особу.
//
// Графи: A «№ з/п», B «Посада», C «Звання», D «П.І.Б.», E «Дата народження», F «ЛЛК»,
// G «Загальний наліт», H «Наліт по типах» (друга пара рядків записів — «(2-й рядок)»).
import { buildWorkbook, cell } from './easybase-books.mjs';

const SHEET = 'Склад';

function header() {
  const cells = [
    cell.text('A1', 'Склад (синтетичний)'),
    cell.text('A2', '№ з/п'),
    cell.text('B2', 'Посада'),
    cell.text('C2', 'Звання'),
    cell.text('D2', 'П.І.Б.'),
    cell.text('E2', 'Дата народження'),
    cell.text('F2', 'ЛЛК'),
    cell.text('G2', 'Загальний наліт'),
    cell.text('H2', 'Наліт по типах'),
  ];
  'ABCDEFGH'.split('').forEach((letter, index) => cells.push(cell.text(`${letter}3`, String(index + 1))));
  return cells;
}

/** Запис особи з рядка `row`: № (число чи «N/M»), посада, звання, ПІБ і необов'язкові графи. */
function person(row, number, position, rank, name, extra = []) {
  return [
    typeof number === 'number' ? cell.number(`A${row}`, number) : cell.text(`A${row}`, number),
    cell.text(`B${row}`, position),
    cell.text(`C${row}`, rank),
    cell.text(`D${row}`, name),
    ...extra,
  ];
}

const medical = (row, value) => cell.text(`F${row}`, value);
const total = (row, value) => cell.text(`G${row}`, value);
const types = (row, first, second) => [cell.text(`H${row}`, first), ...(second ? [cell.text(`H${row + 1}`, second)] : [])];
const note = row => cell.text(`A${row}`, 'Примітка: синтетичні дані');

const book = (body, merges = [], printRow = 20) => buildWorkbook([{
  name: SHEET,
  cells: [...header(), ...body],
  merges,
  printArea: `$A$1:$H$${printRow}`,
}]);

/**
 * (a) Запис, розрізаний прихованим значенням під об'єднанням. Друга особа (рядки 6–7): у A7 лишилося
 * число 7 і в D7 — «Залишковий З.З.» під об'єднаннями A6:A7 і D6:D7 (їх Excel не показує). Старий читач
 * бачив у рядку 7 фантомний запис і зводив другу особу до одного рядка; нова ревізія тримає її на двох
 * рядках, і графа «Наліт по типах (2-й рядок)» набуває значення «Тип-2 – 4».
 */
export function hiddenSplitBook() {
  return book([
    ...person(4, 1, 'Штурман', 'м-р', 'Зразковий Захар Захарович', [
      cell.date('E4', 32000), medical(4, 'амбул. 06.01.26'), total(4, '384:50'), ...types(4, 'Тип-1 – 10', 'Тип-2 – 5')]),
    ...person(6, 2, 'Штурман', 'к-н', 'Умовний Устим Устимович', [
      medical(6, '18.12.2025'), total(6, '120:15'), ...types(6, 'Тип-1 – 3', 'Тип-2 – 4')]),
    cell.number('A7', 7),
    cell.text('D7', 'Залишковий З.З.'),
    ...person(8, 3, 'Штурман', 'ст. л-т', 'Вигаданий Віктор Вікторович', [total(8, '45:00')]),
    note(10),
  ], ['A4:A5', 'D4:D5', 'E4:E5', 'A6:A7', 'D6:D7', 'A8:A9', 'D8:D9']);
}

/**
 * (b) Рядок з номером «17/15» — особа, яка вже має інший (нумерований) рядок нижче. Старий читач пропускав
 * «17/15», тож єдиним записом «Умовна Олена Олегівна» був рядок 10 (посада «Пом. ком.»); тепер першим стає
 * рядок 6 (посада «Штурман»), а рядок 10 — другим записом тієї самої людини.
 */
export function nmRecoveredBook() {
  return book([
    ...person(4, 1, 'Штурман', 'м-р', 'Зразковий Захар Захарович', [
      cell.date('E4', 32000), medical(4, 'амбул. 06.01.26'), total(4, '384:50'), ...types(4, 'Тип-1 – 10', 'Тип-2 – 5')]),
    ...person(6, '17/15', 'Штурман', 'ст. л-т', 'Умовна Олена Олегівна', [
      cell.date('E6', 33000), medical(6, 'амбул. 02.02.26'), total(6, '210:00')]),
    ...person(8, 3, 'Штурман', 'л-т', 'Вигаданий Віктор Вікторович', [total(8, '45:00')]),
    ...person(10, 4, 'Пом. ком.', 'к-н', 'Умовна Олена Олегівна', [medical(10, '18.12.2025'), total(10, '305:10')]),
    note(12),
  ], ['A4:A5', 'D4:D5', 'E4:E5', 'A6:A7', 'D6:D7', 'E6:E7', 'A8:A9', 'D8:D9', 'A10:A11', 'D10:D11']);
}

/**
 * (e) Рядок «N/M» іншої людини з тим самим ключем «прізвище + ініціали»: «Пробний Олег Олегович»
 * (рядок 4) і «Пробний Остап Олексійович» (рядок 6, номер «17/15»).
 */
export function nmOtherNameBook() {
  return book([
    ...person(4, 1, 'Штурман', 'м-р', 'Пробний Олег Олегович', [medical(4, '01.01.2026'), total(4, '100:00')]),
    ...person(6, '17/15', 'Штурман', 'к-н', 'Пробний Остап Олексійович', [medical(6, '02.02.2026'), total(6, '200:00')]),
    note(8),
  ], ['A4:A5', 'D4:D5', 'A6:A7', 'D6:D7']);
}

/**
 * (e) Рядок «N/M» людини з тим самим ПІБ, але іншою датою народження: «Тестенко Іван Іванович» 11.08.1987
 * (рядок 4) і «Тестенко Іван Іванович» 07.05.1990 (рядок 6, номер «17/15») — тезки.
 */
export function nmHomonymBook(secondBirth = 33000) {
  return book([
    ...person(4, 1, 'Штурман', 'м-р', 'Тестенко Іван Іванович', [cell.date('E4', 32000), medical(4, '01.01.2026'), total(4, '100:00')]),
    ...person(6, '17/15', 'Штурман', 'к-н', 'Тестенко Іван Іванович', [
      ...(secondBirth ? [cell.date('E6', secondBirth)] : []), medical(6, '02.02.2026'), total(6, '200:00')]),
    note(8),
  ], ['A4:A5', 'D4:D5', 'A6:A7', 'D6:D7']);
}

/** (d) Склад до змін користувача: три особи по два рядки (4–5, 6–7, 8–9). */
export function spanBeforeBook() {
  return book([
    ...person(4, 1, 'Штурман', 'м-р', 'Зразковий Захар Захарович', [medical(4, 'амбул. 06.01.26'), total(4, '384:50')]),
    ...person(6, 2, 'Штурман', 'к-н', 'Умовний Устим Устимович', [medical(6, '18.12.2025'), total(6, '120:15')]),
    ...person(8, 3, 'Штурман', 'ст. л-т', 'Вигаданий Віктор Вікторович', [total(8, '45:00')]),
    note(10),
  ], ['A4:A5', 'D4:D5', 'A6:A7', 'D6:D7', 'A8:A9', 'D8:D9']);
}

/**
 * (d) Той самий склад після змін користувача в межах однієї ревізії читача: під «Умовним» вставлено новий
 * рядок 7 («Новий Нестор Нестерович»), об'єднання A6:A7 і D6:D7 знято, тож запис «Умовного» став
 * однорядковим; у нього ж змінено наліт (120:15 → 121:00); у «Вигаданого» теж змінено наліт (45:00 → 46:30).
 */
export function spanAfterBook() {
  return book([
    ...person(4, 1, 'Штурман', 'м-р', 'Зразковий Захар Захарович', [medical(4, 'амбул. 06.01.26'), total(4, '384:50')]),
    ...person(6, 2, 'Штурман', 'к-н', 'Умовний Устим Устимович', [medical(6, '18.12.2025'), total(6, '121:00')]),
    ...person(7, 7, 'Штурман', 'л-т', 'Новий Нестор Нестерович'),
    ...person(8, 3, 'Штурман', 'ст. л-т', 'Вигаданий Віктор Вікторович', [total(8, '46:30')]),
    note(10),
  ], ['A4:A5', 'D4:D5', 'A8:A9', 'D8:D9']);
}

/** Файли набору. */
export const EASYFLY_FILES = Object.freeze({
  hiddenSplit: 'hidden-split.xlsx',
  nmRecovered: 'n-m-recovered.xlsx',
  nmOtherName: 'n-m-other-name.xlsx',
  nmHomonym: 'n-m-homonym.xlsx',
  nmHomonymSameBirth: 'n-m-homonym-same-birth.xlsx',
  nmHomonymNoBirth: 'n-m-homonym-no-birth.xlsx',
  spanBefore: 'span-before.xlsx',
  spanAfter: 'span-after.xlsx',
});

/** Ім'я аркуша форм у книгах набору. */
export const EASYFLY_SHEET = SHEET;

/** Усі книги набору як випадки для виконавця читача: `[{name, bytes}]`. */
export async function easyflyCases() {
  const builders = {
    [EASYFLY_FILES.hiddenSplit]: hiddenSplitBook,
    [EASYFLY_FILES.nmRecovered]: nmRecoveredBook,
    [EASYFLY_FILES.nmOtherName]: nmOtherNameBook,
    [EASYFLY_FILES.nmHomonym]: () => nmHomonymBook(33000),
    [EASYFLY_FILES.nmHomonymSameBirth]: () => nmHomonymBook(32000),
    [EASYFLY_FILES.nmHomonymNoBirth]: () => nmHomonymBook(0),
    [EASYFLY_FILES.spanBefore]: spanBeforeBook,
    [EASYFLY_FILES.spanAfter]: spanAfterBook,
  };
  return Promise.all(Object.entries(builders).map(async ([name, build]) => ({ name, bytes: await build() })));
}
