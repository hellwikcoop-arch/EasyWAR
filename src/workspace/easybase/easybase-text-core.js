// easyBASE: як читати текст клітинок форм. Дати «дд.мм.рррр» і «дд.мм.рр» (і з пробілами чи
// переносом рядка), числа з апострофом, хвостом «т» і тонкими пробілами, години «Г:ХХ», звання,
// клас, римські місяці, типи повітряних суден, ЛЛК з «амбул.», стрибки «звільн…», відпустка з
// кількістю діб. Порожня клітинка чи «-» — завжди null, ніколи не 0; неможлива дата — null з
// поясненням, ніколи не «підправлена». Чиста логіка без DOM, без «зараз» і без мережі: уже наявні правила застосунку
// беруться звідти, де вони живуть (`rankFull`, `AIRCRAFT`, `BIRTH_PIVOT`, `isMarked`).
// Перевірка — tests/easybase-text-core.test.mjs (лише вигадані рядки).
import { foldLookalikes } from '../tables-label-core.js';
import { rankFull } from '../tables-people-core.js';
import { aircraftHours, aircraftName } from '../tables-aircraft-core.js';
import { BIRTH_PIVOT } from '../person-identity-core.js';
import { isMarked } from '../tables-dashboard-core.js';

export { foldLookalikes };

const EMPTY = /^[-–—−]?$/u;
const SPACES = /[    ﻿]/gu;

/** Порожня клітинка: нічого, пробіли або сама риска («-», «–», «—»). */
export function isEmptyCell(value) {
  return EMPTY.test(String(value ?? '').replace(SPACES, ' ').trim());
}

/** Текст для порівняння: нижній регістр, латинські двійники → кирилиця, один апостроф, один пробіл. */
export function matchText(value) {
  return foldLookalikes(String(value ?? '').replace(SPACES, ' '))
    .toLocaleLowerCase('uk')
    .replace(/['ʼ`′‘]/gu, '’')
    .replace(/\s+/gu, ' ')
    .trim();
}

/* ------------------------------------------------------------------ дати */

const pad = (value, size = 2) => String(value).padStart(size, '0');
const MIN_YEAR = 1900;
const MAX_YEAR = 2100;
const DATE_SHAPE = /^(\d{1,2})\.(\d{1,2})\.(\d{1,4})$/u;
const ISO_SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/u;

function validIso(year, month, day) {
  if (year < MIN_YEAR || year > MAX_YEAR || month < 1 || month > 12 || day < 1) return null;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= last ? `${pad(year, 4)}-${pad(month)}-${pad(day)}` : null;
}

/**
 * Дата клітинки → `{ value: 'рррр-мм-дд' | null, problem }`. `problem`: null (дата є), 'empty'
 * (порожньо чи «-»), 'impossible' (схоже на дату, але такого дня немає: «29.02.26», «31.04.2026»,
 * рік із трьох цифр) або 'not-a-date' (інший текст). Пробіли й переноси довкола крапок не
 * заважають («11.06. ⏎ 1970»), хвіст «р.» чи «року» — теж. Двозначний рік: для дати народження
 * (`birth: true`) до BIRTH_PIVOT включно — 20рр, інакше 19рр (як `parseBirth`); для решти дат — 20рр.
 */
export function dateOf(text, { birth = false } = {}) {
  const raw = String(text ?? '').replace(SPACES, ' ').replace(/\s+/gu, ' ').trim();
  if (EMPTY.test(raw)) return { value: null, problem: 'empty' };
  const compact = raw.replace(/\s*\.\s*/gu, '.').replace(/\s*(?:р\.?|року)$/iu, '').replace(/\.$/u, '');
  const iso = ISO_SHAPE.exec(compact);
  if (iso) {
    const value = validIso(Number(iso[1]), Number(iso[2]), Number(iso[3]));
    return value ? { value, problem: null } : { value: null, problem: 'impossible' };
  }
  const match = DATE_SHAPE.exec(compact);
  if (!match) return { value: null, problem: 'not-a-date' };
  const digits = match[3];
  if (digits.length !== 2 && digits.length !== 4) return { value: null, problem: 'impossible' };
  const short = Number(digits);
  const year = digits.length === 4 ? short : (birth && short > BIRTH_PIVOT ? 1900 + short : 2000 + short);
  const value = validIso(year, Number(match[2]), Number(match[1]));
  return value ? { value, problem: null } : { value: null, problem: 'impossible' };
}

/** Лише значення `dateOf`: 'рррр-мм-дд' або null. */
export function parseDate(text, options) {
  return dateOf(text, options).value;
}

const MAX_LEAVE_DAYS = 366;
// Дата, тоді кількість діб: «01.07.2026, 20 діб», «01.07.2026 (14 днів)», «01.07.2026 на 24 доби», «01.07.26 - 30 дн.».
const LEAVE_WITH_DAYS = /^(.*?\d(?:\s*(?:р\.?|року))?)\s*[,;(–—-]?\s*(?:на\s+)?(\d{1,4})\s*(?:діб|доби|доба|днів|дні|день|дн\.?|д\.?)\s*\)?$/u;

/**
 * Графа «Відпустка» → `{ value: { start: 'рррр-мм-дд', days: number | null } | null, problem }`.
 * Порожньо чи «-» — `value: null` (даних немає, не «лише дата»), problem 'empty'. Сама дата — `days: null`
 * (тривалості в таблиці немає). Дата і ціле число діб після неї — обидва. Кількість діб поза 1–366,
 * неможлива дата чи інший текст — `value: null` з problem як у `dateOf` ('impossible' | 'not-a-date'):
 * тривалість і дату не вгадуємо.
 */
export function leaveOf(text) {
  const raw = String(text ?? '').replace(SPACES, ' ').replace(/\s+/gu, ' ').trim();
  const withDays = LEAVE_WITH_DAYS.exec(raw);
  const date = dateOf(withDays ? withDays[1] : raw);
  if (!date.value) return { value: null, problem: date.problem };
  if (!withDays) return { value: { start: date.value, days: null }, problem: null };
  const days = Number(withDays[2]);
  if (days < 1 || days > MAX_LEAVE_DAYS) return { value: null, problem: 'impossible' };
  return { value: { start: date.value, days }, problem: null };
}

/* ------------------------------------------------------------------ числа */

const PLAIN_NUMBER = /^[-−]?\d+(?:[.,]\d+)?$/u;
const GROUPED_NUMBER = /^[-−]?\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/u;

/**
 * Число клітинки: «1 250,5» → 1250.5, «131'» → 131, «55т» і «12,5 т.» → 55 і 12.5, тонкі й
 * нерозривні пробіли між розрядами не заважають. Порожньо чи «-» → null (не 0); слово,
 * дата, «12/3» → null. Справжній нуль «0» → 0.
 */
export function parseNumber(text) {
  const raw = String(text ?? '').replace(SPACES, ' ').replace(/\s+/gu, ' ').trim();
  if (EMPTY.test(raw)) return null;
  const clean = raw.replace(/['’ʼ`′]/gu, '').replace(/\s*т\.?$/iu, '').trim();
  if (!PLAIN_NUMBER.test(clean) && !GROUPED_NUMBER.test(clean)) return null;
  const value = Number(clean.replace(/ /gu, '').replace('−', '-').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

const CLOCK = /^(\d{1,5}):([0-5]\d)(?::([0-5]\d))?$/u;

/** Години: «384:50» → 384.83…, «10:20:00» → 10.33…, звичайне число — як `parseNumber`. */
export function parseHours(text) {
  const raw = String(text ?? '').replace(SPACES, ' ').trim();
  const clock = CLOCK.exec(raw);
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60 + Number(clock[3] ?? 0) / 3600;
  return parseNumber(raw);
}

/* ------------------------------------------------------------------ звання */

/** Скорочення звань, які розпізнає `rankFull` (tables-people-core.js), у написанні easyBASE. */
export const RANK_CODES = Object.freeze([
  'мл. с-т', 'ст. с-т', 'гол. с-т', 'шт. с-т', 'м-с-т', 'с-т', 'ст-на', 'пр-к', 'ст. пр-к',
  'мл. л-т', 'ст. л-т', 'л-т', 'к-н', 'м-р', 'п/п-к', 'п-к',
]);
const CODE_BY_FULL = new Map(RANK_CODES.map(code => [rankFull(code), code]));

/**
 * Звання в одному написанні: «ст.л-т», «ст. л-т», «ст. ⏎л-т», «старший лейтенант» → «ст. л-т»;
 * «л-нт» → «л-т»; «підп-к» → «п/п-к». Невідоме звання — як у клітинці (пробіли згорнуто);
 * порожньо чи «-» → null.
 */
export function normRank(text) {
  const raw = String(text ?? '').replace(SPACES, ' ').replace(/\s+/gu, ' ').trim();
  if (EMPTY.test(raw)) return null;
  const folded = matchText(raw);
  if (CODE_BY_FULL.has(folded)) return CODE_BY_FULL.get(folded);
  const spelled = folded
    .replace(/\s*-\s*/gu, '-')
    .replace(/\s*\/\s*/gu, '/')
    .replace(/^(ст|мл|гол|шт|майст)(?:\.\s*|\s+)(?=[а-яіїєґ])/u, '$1. ')
    .replace(/л-нт$/u, 'л-т')
    .replace(/\.$/u, '');
  return CODE_BY_FULL.get(rankFull(spelled)) ?? raw;
}

/** Звання повністю: «к-н» → «капітан» (через `rankFull`); невідоме — як у клітинці; порожньо → ''. */
export function rankWords(text) {
  const code = normRank(text);
  return code ? rankFull(code) : '';
}

/* ------------------------------------------------------------------ клас */

/** Класи в порядку старшинства. */
export const KLASSES = Object.freeze(['снайпер', '1 клас', '2 клас', '3 клас', 'без класу']);

/**
 * Клас льотчика: «1», «1 кл.», «1-й клас», «льотчик 1 класу» → «1 клас»; «б/к», «бк», «без кл.» →
 * «без класу»; «снайпер» → «снайпер»; «ІІ клас» (римська з «кл») → «2 клас». Інше → null.
 */
export function klassOf(text) {
  const value = matchText(text).replace(/[.\s]+$/u, '');
  if (EMPTY.test(value)) return null;
  if (/(^|[^\p{L}])снайпер/u.test(value)) return 'снайпер';
  if (/^(?:б\s*[/.]?\s*к|без\s*кл(?:асу|\.)?)$/u.test(value)) return 'без класу';
  const arabic = /^([1-3])(?:\s*-?\s*(?:й|ий|го))?(?:\s*кл(?:ас|асу)?\.?)?$/u.exec(value)
    ?? /(?:^|[^\p{L}\d])([1-3])\s*-?\s*(?:й|ий|го)?\s*клас/u.exec(value);
  if (arabic) return `${arabic[1]} клас`;
  const roman = /^(і{1,3})\s*кл(?:ас|асу)?\.?$/u.exec(value);
  return roman ? `${roman[1].length} клас` : null;
}

/* ------------------------------------------------------------------ римські місяці */

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

/** Римське число місяця «I»…«XII» (і з кириличними «І», «Х», з крапкою) → 1…12; інше → null. */
export function romanMonth(text) {
  const value = String(text ?? '').replace(SPACES, ' ').trim().toLocaleUpperCase('uk')
    .replace(/[ІI]/gu, 'I').replace(/[ХX]/gu, 'X').replace(/\.$/u, '');
  const index = ROMAN.indexOf(value);
  return index < 0 ? null : index + 1;
}

/**
 * Позначка в сітці підготовки: `marked` — як `isMarked` дашборда (будь-який текст, крім «-» і
 * «0»); `month` — місяць, якщо в клітинці римське число (у Ф-21 так пишуть місяць отримання).
 */
export function markOf(text) {
  return { marked: isMarked(text), month: romanMonth(text) };
}

/* ------------------------------------------------------------------ типи ПС */

/** Ключ типу без різниці між латиницею й кирилицею, пробілами й рисками: «BE-76» ≡ «ВЕ 76». */
export function typeKey(text) {
  return foldLookalikes(String(text ?? '')).toLocaleUpperCase('uk').replace(/[\s‐-―-]+/gu, '');
}

const SPACED_SPLIT = /^(.+?)(?:\s+[-‐-―:]|\s*[–—:])\s*(\d+(?:[.,]\d+)?|\d{1,5}:[0-5]\d)\s*(?:год\.?)?$/u;
const HYPHEN_SPLIT = /^(.+)-(\d+(?:[.,]\d+)?)$/u;

function splitType(part) {
  const spaced = SPACED_SPLIT.exec(part);
  if (spaced) return { type: spaced[1], hours: parseHours(spaced[2]) };
  const hyphen = HYPHEN_SPLIT.exec(part);
  // «АК1-15» — тип із цифрою й наліт; «Тип-1» чи «Robinson-44» — лише тип.
  if (hyphen && /\d/u.test(hyphen[1])) return { type: hyphen[1], hours: parseHours(hyphen[2]) };
  return { type: part, hours: null };
}

/**
 * Типи ПС і наліт з графи «Наліт по типах» / «Тип літака»: «Мі-2-15, Мі-8-599» → Мі-2 15, Мі-8 599.
 * Десяткова кома в нальоті («Ан-26 – 4959,5») типи не ділить.
 * Відомі типи (AIRCRAFT, tables-aircraft-core.js) — за їхнім id і назвою; невідомі — за `typeKey`,
 * назва як уперше написано. Той самий тип двічі — більший наліт.
 * → [{ key, name, hours: number | null, known }].
 */
export function acTypesOf(text) {
  const found = new Map();
  const add = (key, name, hours, known) => {
    if (!key) return;
    const prev = found.get(key);
    if (!prev) found.set(key, { key, name, hours, known });
    else if (hours != null && (prev.hours == null || hours > prev.hours)) prev.hours = hours;
  };
  // Кома між цифрами — десятковий знак («Ан-26 – 4959,5»), а не межа між типами.
  for (const piece of String(text ?? '').split(/[;\n+|/]|(?<!\d),|,(?!\d)/u)) {
    const part = piece.replace(SPACES, ' ').replace(/\s+/gu, ' ').trim();
    if (isEmptyCell(part)) continue;
    const known = aircraftHours(part);
    if (known.length) {
      for (const { id, hours } of known) add(id, aircraftName(id), hours, true);
      continue;
    }
    const { type, hours } = splitType(part);
    const name = type.trim();
    add(typeKey(name), name, hours, false);
  }
  return [...found.values()];
}

/* ------------------------------------------------------------------ наліт кількох частин */

const HOURS_PIECE = '(\\d{1,5}:[0-5]\\d(?::[0-5]\\d)?|\\d+(?:[.,]\\d+)?)';
const CODE_VALUE = new RegExp(`^\\s*[-‐-―:]?\\s*${HOURS_PIECE}(?:\\s*\\/\\s*${HOURS_PIECE})?`, 'u');
const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');

/**
 * Наліт кількох частин в одній клітинці (об'єднані клітинки книги ПММ): «А0001 -12:30 , А0002-4:10»
 * чи «А0001 - 40:00/10:00». `codes` — номери частин, написані в графі «Військова частина» того самого
 * аркуша; інші слова не беруться. Латинські двійники й регістр не заважають.
 * → [{ code (як у `codes`), first: години до «/», second: години після «/» | null }].
 */
export function unitHoursOf(text, codes = []) {
  const value = matchText(text);
  const hits = [];
  for (const code of [...new Set(codes.filter(Boolean))]) {
    const folded = matchText(code);
    if (!folded) continue;
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRe(folded)})(?![\\p{L}\\p{N}])`, 'gu');
    for (const match of value.matchAll(re)) {
      const start = match.index + match[1].length;
      hits.push({ code, start, end: start + match[2].length });
    }
  }
  hits.sort((a, b) => a.start - b.start);
  const parts = [];
  hits.forEach((hit, index) => {
    const found = CODE_VALUE.exec(value.slice(hit.end, hits[index + 1]?.start ?? value.length));
    if (!found) return;
    parts.push({ code: hit.code, first: parseHours(found[1]), second: found[2] == null ? null : parseHours(found[2]) });
  });
  return parts;
}

/* ------------------------------------------------------------------ ЛЛК, стрибки */

/** «амбул. 06.01.26» → { text: '06.01.26', ambulatory: true }; переноси рядків згорнуто. */
export function stripAmbulatory(text) {
  const value = foldLookalikes(String(text ?? '').replace(SPACES, ' ')).replace(/\s+/gu, ' ').trim();
  const ambulatory = /амбул/iu.test(value);
  return { text: value.replace(/амбул\.?/giu, ' ').replace(/\s+/gu, ' ').trim(), ambulatory };
}

const EMBEDDED_DATE = /\d{1,2}\s*\.\s*\d{1,2}\s*\.\s*\d{1,4}/u;

/**
 * Дата ЛЛК: спершу без «амбул.» і переносів, далі як `dateOf`; якщо в клітинці ще слова — перша
 * дата в тексті. → { value: 'рррр-мм-дд' | null, ambulatory, problem } (problem — як у `dateOf`).
 */
export function medicalDateOf(text) {
  const { text: rest, ambulatory } = stripAmbulatory(text);
  let result = dateOf(rest);
  if (result.problem === 'not-a-date') {
    const inner = EMBEDDED_DATE.exec(rest);
    if (inner) result = dateOf(inner[0]);
  }
  return { ...result, ambulatory };
}

/**
 * Стрибки з парашутом: слово на «звільн…» → 'exempt'; дата → 'date'; самий рік «2025» → 'year';
 * порожньо → 'empty'; інше → 'invalid' з problem ('impossible' | 'not-a-date').
 * → { status, value: 'рррр-мм-дд' | null, year: number | null, problem }.
 */
export function parachuteOf(text) {
  const value = matchText(text);
  if (EMPTY.test(value)) return { status: 'empty', value: null, year: null, problem: null };
  if (/(?:^|[^\p{L}])звільн/u.test(value)) return { status: 'exempt', value: null, year: null, problem: null };
  const date = dateOf(text);
  if (date.value) return { status: 'date', value: date.value, year: Number(date.value.slice(0, 4)), problem: null };
  const year = /^(\d{4})(?:\s*(?:р\.?|рік|року))?$/u.exec(value);
  if (year && Number(year[1]) >= MIN_YEAR && Number(year[1]) <= MAX_YEAR) {
    return { status: 'year', value: null, year: Number(year[1]), problem: null };
  }
  return { status: 'invalid', value: null, year: null, problem: date.problem === 'impossible' ? 'impossible' : 'not-a-date' };
}
