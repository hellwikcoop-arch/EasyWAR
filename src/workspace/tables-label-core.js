// Назви граф і аркушів таблиць теки без грифа: одне правило для всього easyBASE (детектори ролей,
// ключі граф `columnKey`/`tableKey`, підписи на екрані, назви модулів картки особи). Гриф
// «Для службового користування» і окреме слово «ДСК» з дужками й скісними рисками навколо
// прибираються; слово, у якому «дск» — лише частина («Подскарбій»), не ріжеться. Також тут
// таблиця латинських літер, схожих на кириличні (`foldLookalikes`): у файлах трапляється
// «ЛЛK» з латинською K, а гриф буває набраний змішано. Чиста логіка без DOM і без імпортів.
// Перевірка — tests/tables-label-core.test.mjs (лише синтетичні підписи).

/** Латинська літера → кирилична, схожа на вигляд (лише ті, що в кирилиці справді є). */
export const LOOKALIKES = Object.freeze({
  A: 'А', B: 'В', C: 'С', E: 'Е', H: 'Н', I: 'І', K: 'К', M: 'М', O: 'О', P: 'Р', T: 'Т', X: 'Х', Y: 'У',
  a: 'а', c: 'с', e: 'е', i: 'і', k: 'к', o: 'о', p: 'р', x: 'х', y: 'у',
});
const LOOKALIKE_RE = new RegExp(`[${Object.keys(LOOKALIKES).join('')}]`, 'g');

/** Усі латинські двійники кириличних літер → кирилиця («ЛЛK» → «ЛЛК», «BE-76» → «ВЕ-76»). */
export function foldLookalikes(text) {
  return String(text ?? '').replace(LOOKALIKE_RE, letter => LOOKALIKES[letter]);
}

// Кирилична літера → клас регулярного виразу з її латинським двійником: гриф набраний змішано
// («Для cлужбового», «ДCК») — теж гриф.
const TWIN = Object.fromEntries(Object.entries(LOOKALIKES).map(([latin, cyrillic]) => [cyrillic, latin]));
const lookalikeSource = word => [...word].map(letter => {
  if (/\s/u.test(letter)) return '\\s+';
  const lowerTwin = TWIN[letter.toLocaleLowerCase('uk')];
  const upperTwin = TWIN[letter.toLocaleUpperCase('uk')];
  const twins = [lowerTwin, upperTwin].filter(Boolean).join('');
  return twins ? `[${letter}${twins}]` : letter;
}).join('');

const LETTER = '[\\p{L}\\p{N}]';
const PHRASE = lookalikeSource('для службового користування');
const SHORT = `(?<!${LETTER})${lookalikeSource('дск')}(?!${LETTER})`;
const MARK = `(?:${PHRASE}|${SHORT})`;
const SENTINEL = '\u0000';
// Гриф у дужках («Наліт (ДСК)») зникає разом із дужками; решта — на місце ставиться мітка.
const BRACKETED = new RegExp(`\\s*[(\\[]\\s*${MARK}\\s*[)\\]]`, 'giu');
const FREE = new RegExp(MARK, 'giu');
// Мітка разом з розділовими знаками й пробілами довкола (кілька міток поспіль — одна смуга).
const SEPARATORS = '[\\s/,;:|–—-]*';
const RUN = new RegExp(`${SEPARATORS}(?:${SENTINEL}${SEPARATORS})+`, 'gu');

/**
 * Підпис без грифа: «Наліт / Для службового користування /», «ДСК / Наліт», «Наліт (ДСК)» → «Наліт».
 * Пробіли й переноси рядків згорнуто в один пробіл, повторені « / » — в один, скісні риски на
 * краях прибрано. Одиночна риска без пробілів («№ з/п», «п/п-к») лишається як є.
 */
export function cleanLabel(text) {
  let value = String(text ?? '').replace(/\s+/gu, ' ');
  value = value.replace(BRACKETED, ' ').replace(FREE, SENTINEL);
  value = value.replace(RUN, (run, offset, whole) => {
    if (offset === 0 || offset + run.length === whole.length) return ' ';
    return run.includes('/') ? ' / ' : ' ';
  });
  return value
    .replace(/\s*\/(?:\s*\/)+\s*/gu, ' / ')
    .replace(/\s+/gu, ' ')
    .replace(/^[\s/]+|[\s/]+$/gu, '')
    .trim();
}

// Частина ключа: без грифа, нижній регістр, один пробіл, апостроф одного виду.
const keyPart = text => cleanLabel(text).toLocaleLowerCase('uk').replace(/['ʼ`′‘]/gu, '’');
const filePart = name => String(name ?? '').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('uk');

/** Ключ таблиці: файл + аркуш без грифа («Книга.xlsx|бр»). */
export function tableKey(fileName, sheet) {
  return `${filePart(fileName)}|${keyPart(sheet)}`;
}

/**
 * Ключ графи: файл + аркуш + підпис без грифа. Для підпису, повтореного на аркуші, — порядковий
 * номер у порядку граф (`ordinal` 2 → «…|наліт#2»). Ключ не залежить від літери графи, тож
 * рішення користувача не губляться, коли в файл вставили графу.
 */
export function columnKey(fileName, sheet, label, ordinal = 1) {
  const suffix = Number.isInteger(ordinal) && ordinal > 1 ? `#${ordinal}` : '';
  return `${tableKey(fileName, sheet)}|${keyPart(label)}${suffix}`;
}

/** Ключі всіх граф аркуша за порядком: однакові підписи (без грифа) отримують «#2», «#3»… */
export function columnKeys(fileName, sheet, labels = []) {
  const seen = new Map();
  return (Array.isArray(labels) ? labels : []).map(label => {
    const part = keyPart(label);
    const ordinal = (seen.get(part) ?? 0) + 1;
    seen.set(part, ordinal);
    return columnKey(fileName, sheet, label, ordinal);
  });
}
