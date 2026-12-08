// easyBASE: як записуються числа, години, дати й відмінки на дашборді (uk-UA). Розряди відокремлює
// нерозривний пробіл, дробова частина — після коми, мінус — справжній «−», години — «Г:ХХ», діапазон
// дат — через «–», частка — «12,5 %». Тут же дати рядками «рррр-мм-дд» без «зараз»: додати дні чи
// місяці, різниця в днях, день тижня, вік на дату. Перенесено з прототипу easyBASE (core.js, «запис
// чисел і дат»; data.js, «дати»). Чиста логіка без DOM, без «зараз» і без мережі: «сьогодні»
// передається аргументом. Перевірка — tests/easybase-format-core.test.mjs.

/** Нерозривний пробіл: між числом і одиницею («12 т»). */
export const NBSP = ' ';
/**
 * Пробіл між розрядами — теж нерозривний і звичайної ширини: вузький U+202F у шрифті дашборда має
 * ширину близько 1 px, і «32 108» на дрібному кеглі читалося як одне число.
 */
export const GROUP = ' ';
export const DASH = '–';
export const MINUS = '−';
export const DOT = ' · ';

export const MONTHS = Object.freeze(['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень',
  'вересень', 'жовтень', 'листопад', 'грудень']);
export const MONTHS_SHORT = Object.freeze(['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру']);
export const MONTHS_GENITIVE = Object.freeze(['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня',
  'вересня', 'жовтня', 'листопада', 'грудня']);

/* ------------------------------------------------------------------ дати */

const DAY_MS = 86400000;
const partsOf = iso => [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
const isoOf = (y, m, d) => `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;

/** Двозначний запис: 7 → «07». */
export const pad2 = n => String(n).padStart(2, '0');
/** Кількість днів у місяці (місяць 1–12). */
export const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Чи це справжня дата «рррр-мм-дд» (29 лютого — лише в переступний рік). */
export function isIso(text) {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [y, m, d] = partsOf(text);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}
/** Номер дня від 1970-01-01 (UTC, без часових поясів). */
export function dayNumber(iso) {
  const [y, m, d] = partsOf(iso);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}
/** Дата за номером дня. */
export function isoOfDay(n) {
  const t = new Date(n * DAY_MS);
  return isoOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
export const addDays = (iso, n) => isoOfDay(dayNumber(iso) + n);
/** Різниця в днях: `a − b`. */
export const diffDays = (a, b) => dayNumber(a) - dayNumber(b);
/** Додати місяці; день, якого в цільовому місяці немає, стає останнім днем місяця (31.01 + 1 → 28/29.02). */
export function addMonths(iso, n) {
  const [y, m, d] = partsOf(iso);
  const index = y * 12 + (m - 1) + n;
  const year = Math.floor(index / 12);
  const month = (index % 12 + 12) % 12 + 1;
  return isoOf(year, month, Math.min(d, daysInMonth(year, month)));
}
/** Останній день місяця «рррр-мм». */
export const monthEnd = month => {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return isoOf(y, m, daysInMonth(y, m));
};
/** День тижня: 0 — понеділок … 6 — неділя. */
export const weekday = iso => (dayNumber(iso) + 3) % 7;
/** Повних років на дату `on`. */
export function ageOn(birth, on) {
  const [by, bm, bd] = partsOf(birth);
  const [y, m, d] = partsOf(on);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/* ------------------------------------------------------------------ числа */

/** Число: розряди через нерозривний пробіл, кома, «−»; `digits` знаків після коми без хвостових нулів; не число — «—». */
export function num(value, digits) {
  if (typeof value !== 'number' || !isFinite(value)) return '—';
  const d = digits == null ? 0 : digits;
  const factor = Math.pow(10, d);
  const rounded = Math.round(Math.abs(value) * factor) / factor;
  const pieces = rounded.toFixed(d).split('.');
  const whole = pieces[0].replace(/\B(?=(\d{3})+(?!\d))/g, GROUP);
  const frac = (pieces[1] || '').replace(/0+$/, '');
  return (value < 0 && rounded !== 0 ? MINUS : '') + whole + (frac ? ',' + frac : '');
}
/** Години «Г:ХХ» (1,5 → «1:30»); не число — «—». */
export function hours(value) {
  if (typeof value !== 'number' || !isFinite(value)) return '—';
  const total = Math.round(Math.abs(value) * 60);
  return (value < 0 && total !== 0 ? MINUS : '') + Math.floor(total / 60) + ':' + pad2(total % 60);
}
/** Сума годин цілим числом: «93 837 год». */
export const hoursSum = value => num(Math.round(value)) + NBSP + 'год';
/** Години для великого числа модуля: від 10 000 — «93 837 год», інакше «Г:ХХ». */
export const hoursKpi = value => (value >= 10000 ? hoursSum(value) : hours(value));
/** Тонни з одним знаком: «90,7 т». */
export const tons = value => num(value, 1) + NBSP + 'т';
/** Частка (0–1) у відсотках: «12,5 %». */
export const percent = (share, digits) => num(share * 100, digits == null ? 0 : digits) + NBSP + '%';
/** Частка для великого числа модуля: «87%». */
export const percentKpi = share => Math.round(share * 100) + '%';
/** Зміна зі знаком: «+5,8 %», «−43,2 %», «0 %». */
export function signedPercent(change) {
  const rounded = Math.round(change * 1000) / 1000;
  const shown = num(Math.abs(rounded) * 100, 1) + NBSP + '%';
  return rounded > 0 ? '+' + shown : rounded < 0 ? MINUS + shown : shown;
}

/* ------------------------------------------------------------------ дати текстом */

/** «рррр-мм-дд» → «дд.мм.рррр»; не дата — «—». */
export const date = iso => (isIso(iso) ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '—');
/** «рррр-мм-ддTгг:хх» → «дд.мм.рррр гг:хх». */
export const dateTime = stamp => date(String(stamp).slice(0, 10)) + ' ' + String(stamp).slice(11, 16);
/** «дд.мм.рррр–дд.мм.рррр». */
export const rangeText = (from, to) => date(from) + DASH + date(to);
/** Місяць «рррр-мм» → індекс 0–11. */
export const monthIndex = key => Number(key.slice(5, 7)) - 1;
/** «2026-06» → «чер». */
export const monthShort = key => MONTHS_SHORT[monthIndex(key)];
/** «2026-06» → «червень 2026». */
export const monthLong = key => MONTHS[monthIndex(key)] + ' ' + key.slice(0, 4);
/** «2026-06» → «червня 2026 року». */
export const monthGenitive = key => MONTHS_GENITIVE[monthIndex(key)] + ' ' + key.slice(0, 4) + ' року';

/* ------------------------------------------------------------------ відмінки */

/** Форма слова за числом: `forms` — [1, 2–4, 5–20] («особа», «особи», «осіб»). */
export function plural(n, forms) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}
/** Число зі словом: «1 234 особи». */
export const count = (n, forms) => num(n) + ' ' + plural(n, forms);
export const PERSONS = Object.freeze(['особа', 'особи', 'осіб']);
export const YEARS = Object.freeze(['рік', 'роки', 'років']);
export const OF_PERSONS = Object.freeze(['особи', 'осіб', 'осіб']);
export const OF_POSITIONS = Object.freeze(['посади', 'посад', 'посад']);
export const RECORDS = Object.freeze(['запис', 'записи', 'записів']);
export const DAYS = Object.freeze(['день', 'дні', 'днів']);
export const TABLES = Object.freeze(['таблиця', 'таблиці', 'таблиць']);

/** «І ще 5.» — хвіст скороченого списку. */
export const more = n => 'І ще ' + num(n) + '.';
/** Текст у лапках-ялинках. */
export const quote = text => '«' + text + '»';
/** Речення з крапкою в кінці; текст, що вже закінчується розділовим знаком («міс.»), — без другої крапки. */
export const withDot = text => (/[.!?…]$/u.test(String(text)) ? String(text) : String(text) + '.');
/** Перелік через кому з «і» перед останнім: «А», «А і Б», «А, Б і В». */
export function joinAnd(items) {
  const list = Array.from(items ?? []);
  if (list.length < 2) return list.join('');
  return list.slice(0, -1).join(', ') + ' і ' + list[list.length - 1];
}
/** «в/ч» лише перед номером частини; інший запис у графі (наприклад, назва органу) показується як є. */
export const unitText = code => (/^[А-ЯA-Z]\d{3,4}$/.test(String(code)) ? 'в/ч ' + code : String(code));
