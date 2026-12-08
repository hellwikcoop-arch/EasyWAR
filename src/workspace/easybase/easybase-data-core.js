// easyBASE: набір даних із прочитаної теки. Вхід — відповіді Rust-читача форм у тому вигляді, як їх
// віддають команди (`table_repo_scan` → files, `excel_form_inspect` → books, `excel_form_read` →
// views, `excel_form_check_extras` → extras, `excel_form_folder_journal` → journal; помилки окремих
// файлів — errors). Вихід — контракт даних прототипу easyBASE без жорстко вписаних таблиць, дат і
// років: таблиці — за файлом і аркушем, вид форми — з читача, роки нальоту — з підписів
// «Наліт за <рік>», «сьогодні» — з аргументу.
//
// Правила (docs/WORKSPACE.md, «Дані easyBASE: набір даних і читання теки»):
// - значення беруться лише з граф, що дають роль (`carries`): телефонів немає зовсім, особисті графи
//   лишаються графами без значень, відхилені користувачем ролі не читаються;
// - кожен підпис, назва аркуша й рядок заголовка проходять `cleanLabel` (гриф «ДСК» не потрапляє нікуди);
// - особи Д-02 об'єднуються між книгами за ключем «прізвище й ініціали» (`personIdentity`) і датою
//   народження, прочитаною так само, як `birthDate` (`dateOf`, пробіли й переноси не заважають): той
//   самий ключ і різні дати — дві людини зі спільним ключем; запис бере значення першої книги,
//   порожні графи доповнює наступний рядок (`filledFrom`);
// - підрозділ — розділ таблиці; категорія, що збігається з назвою підрозділу в іншій книзі, — цей
//   підрозділ; запис без підрозділу отримує підрозділ більшості свого аркуша;
// - Ф-21 зв'язується з особою за прізвищем та ініціалами (`name`; тезок розрізняє дата народження,
//   інша дата в єдиної особи з цим ключем — `links.birthMismatch`, а не відмова) або, якщо прізвище
//   написане інакше, за ініціалами й датою народження (`birth`); одна особа може мати кілька записів;
// - номер частини підрозділу — з прийнятого зв'язку `decisions.links` (LINK_UNIT) або виведений: та
//   сама назва в графі «Військова частина», «в/ч <номер>» у заголовку аркуша підрозділу чи в його
//   графах «Посада» / «Підрозділ»; кілька різних номерів — номера немає (вирішує діалог зв'язку);
// - штат рахується лише за посадами Д-02 (вакантні рядки Ф-21 — не посади).
// Чиста логіка без DOM, без «зараз», без сховищ і мережі. Перевірка — tests/easybase-data-core.test.mjs.
import { cleanLabel, foldLookalikes, tableKey } from '../tables-label-core.js';
import { personKey } from '../tables-dashboard-core.js';
import { identityId, personIdentity, sameIdentity, sameName } from '../person-identity-core.js';
import {
  acTypesOf, dateOf, isEmptyCell, klassOf, leaveOf, markOf, matchText, medicalDateOf, normRank, parachuteOf, parseHours,
  parseNumber, unitHoursOf,
} from './easybase-text-core.js';
import { ROLE_BY_ID, columnsByRole, detectFolder, roleLabel } from './easybase-roles-core.js';

/* ------------------------------------------------------------------ тексти */

/** Стан файла (позначка на дашборді) і підпис плитки «Файли» (ERRATA E1/E2 прототипу). */
export const FILE_STATES = Object.freeze({
  writable: 'Внесення даних',
  viewOnly: 'Лише перегляд',
  doc97: 'Word 97–2003 не читається',
  docx: 'Документ Word',
});
export const FILE_TILES = Object.freeze({ doc97: 'Перегляд в EasyDoc', docx: 'Знімок за датою' });
export const FORMAT_LABELS = Object.freeze({ xlsx: 'Excel', xls: 'Excel 97–2003', docx: 'Word', doc97: 'Word 97–2003' });
/** Підказка до «Лише перегляд» для .xls (E2). */
export const XLS_HINT = 'Excel 97–2003 (.xls): EasyWAR може лише показати файл. Щоб вносити дані, збережіть його як «Книга Excel (.xlsx)» у цій самій теці.';

const GKP_ROLES = ['gkpDuty', 'gkpControls', 'gkpCheckDate', 'gkpLastControl'];
/** «ГКП» у назві файла — окремим словом, кирилицею чи латиницею («gkp.doc»). */
const GKP_NAME = /(?:^|[^\p{L}])(?:гкп|gkp)(?![\p{L}])/u;

/** Причина недоступності модулів ГКП, коли таблиця ГКП — документ Word 97–2003 (E1). */
export function gkpReason(fileName) {
  return `Таблиця «${fileName}» — документ Word 97–2003. Форм із таких файлів EasyWAR зараз не читає: файл лише відкривається в EasyDoc. Збережіть таблицю як книгу Excel (.xlsx) — тоді ці модулі можна буде побудувати.`;
}
/** Причина, коли в теці немає ні аркуша з графами ГКП, ні документа .doc. */
export const GKP_MISSING_REASON = `Потрібна таблиця ГКП у форматі .xlsx з графами ${GKP_ROLES.map(role => `«${roleLabel(role)}»`).join(', ')}.`;
export const GAP_TEXTS = Object.freeze({
  leave: 'у графі «Відпустка» лише дата, без тривалості',
  fuelSnapshot: 'у книзі ПММ лише річний підсумок, без місяців',
});

const STRUCTURE_LABELS = Object.freeze({
  unit: 'Розділи таблиці: підрозділ',
  crewRole: 'Розділи таблиці: категорія',
  sheetUnit: 'Аркуші книги: підрозділ',
  sheetMonth: 'Аркуші книги: місяць звіту',
  titleYear: 'Заголовок аркуша: рік звіту',
});

/** ЛЛК дійсна 12 місяців, ПМО — через 6 (правило прототипу). */
export const LLK_MONTHS = 12;
export const PMO_MONTHS = 6;
/**
 * «Весь доступний період» (R13; рішення власника «Обріж») — від найранішої до найпізнішої
 * дати подій теки (ПММ, журнал змін, стрибок, відпустка, політ, перевірка):
 * - строки (ЛЛК + 12 міс., ПМО, строк перевірки) — не події: меж не задають і в переліку їх немає
 *   (модулі строків у «Весь доступний період» показують усі строки у вікні нижче, див. easybase-views-core.js);
 * - дати поза вікном −15 років … +3 роки від сьогодні меж не задають (`reason: 'window'`);
 * - відокремлені групи дат з кожного кінця відрізано (`reason: 'isolated'`). «Дата події» — кожна дата
 *   кожного запису (одна особа може мати три: стрибок, початок і кінець відпустки); група — дати подій,
 *   сусідні з яких не далі `RANGE_GAP_DAYS` днів одна від одної (початок і кінець відпустки до 366 діб —
 *   завжди одна група). Крайню групу відрізано, лише якщо: різних календарних дат у вікні щонайменше 4;
 *   з цього кінця разом із нею відрізано не більше max(2, 1 % дат подій у вікні); лишається щонайменше
 *   2 різні календарні дати і щонайменше втричі більше дат подій, ніж відрізано з обох кінців (мала
 *   група проти малої — не «далеко від решти»); у ній немає записів журналу змін (час запису EasyWAR, а не
 *   набрана вручну дата). З кінця відрізано лише дати, пізніші за сьогодні: сьогоднішні й минулі останні
 *   дані — справжні, тож поточний тиждень завжди в періоді.
 * Відрізані дати не зникають: їх названо в `range.outliers` (дата, джерело, запис, поле, причина) —
 * для примітки «Не враховано дат» біля періоду і «Перевірки заповнення».
 */
export const RANGE_PAST_MONTHS = 180;
export const RANGE_FUTURE_MONTHS = 36;
export const RANGE_GAP_DAYS = 365;
/** Відокремлених дат з одного кінця — не більше max(RANGE_ISOLATED_MAX, частка від дат подій у вікні). */
const RANGE_ISOLATED_MAX = 2;
const RANGE_ISOLATED_SHARE = 0.01;
/** Менше різних дат подій — відокремлених не шукаємо. */
const RANGE_ISOLATED_MIN_EVENTS = 4;
/** Лишається щонайменше 2 різні дати подій. */
const RANGE_KEEP_DATES = 2;
/** Дат подій лишається щонайменше втричі більше, ніж відрізано. */
const RANGE_KEEP_RATIO = 3;
/** Зв'язок «Військова частина» (ПММ) ↔ «Підрозділ»: його id у `decisions.links` (LINK_UNIT прототипу). */
export const LINK_UNIT = 'unit-unitCode';

/* ------------------------------------------------------------------ дати */

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/u;
const pad = (value, size = 2) => String(value).padStart(size, '0');
const lastDay = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function isIso(text) {
  const match = ISO.exec(String(text ?? ''));
  if (!match) return false;
  const month = Number(match[2]);
  const day = Number(match[3]);
  return month >= 1 && month <= 12 && day >= 1 && day <= lastDay(Number(match[1]), month);
}
function addMonths(iso, months) {
  const [year, month, day] = iso.split('-').map(Number);
  const index = year * 12 + (month - 1) + months;
  const y = Math.floor(index / 12);
  const m = ((index % 12) + 12) % 12 + 1;
  return `${pad(y, 4)}-${pad(m)}-${pad(Math.min(day, lastDay(y, m)))}`;
}
/** Днів від `a` до `b` (рррр-мм-дд). */
function daysBetween(a, b) {
  const utc = iso => { const [year, month, day] = iso.split('-').map(Number); return Date.UTC(year, month - 1, day); };
  return Math.round((utc(b) - utc(a)) / 86400000);
}
function addDays(iso, days) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}
/** Останній день відпустки — лише коли відома тривалість (як `LEAVE_END` видів). */
const leaveEnd = leave => (leave && isIso(leave.start) && Number.isInteger(leave.days) && leave.days > 0 ? addDays(leave.start, leave.days - 1) : null);
function ageOn(birth, on) {
  const [by, bm, bd] = birth.split('-').map(Number);
  const [y, m, d] = on.split('-').map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
const monthEnd = month => `${month}-${pad(lastDay(Number(month.slice(0, 4)), Number(month.slice(5, 7))))}`;

/**
 * Відокремлені дати «Весь доступний період»: скільки дат подій з початку (`head`) і з кінця (`tail`) списку
 * `inside` (дати подій у вікні за зростанням: { date, source, id, field }) — «далеко від решти дат».
 * Правила — у коментарі до RANGE_PAST_MONTHS.
 */
function isolatedEnds(inside, today) {
  const distinct = list => new Set(list.map(stamp => stamp.date)).size;
  if (distinct(inside) < RANGE_ISOLATED_MIN_EVENTS) return { head: 0, tail: 0 };
  // Групи: розрив понад RANGE_GAP_DAYS між сусідніми датами ділить їх. Відпустка триває не більше 366 діб (leaveOf),
  // тож її початок і кінець — не далі 365 днів один від одного і завжди в одній групі.
  const groups = [[]];
  inside.forEach((stamp, index) => {
    if (index && daysBetween(inside[index - 1].date, stamp.date) > RANGE_GAP_DAYS) groups.push([]);
    groups[groups.length - 1].push(stamp);
  });
  const limit = Math.max(RANGE_ISOLATED_MAX, Math.floor(inside.length * RANGE_ISOLATED_SHARE));
  let first = 0;
  let last = groups.length;
  let head = 0;
  let tail = 0;
  const droppable = (group, dropped, rest) => {
    const kept = rest.flat();
    return !group.some(stamp => stamp.source === 'journal') && dropped + group.length <= limit
      && distinct(kept) >= RANGE_KEEP_DATES && kept.length >= RANGE_KEEP_RATIO * (head + tail + group.length);
  };
  while (last - first > 1 && droppable(groups[first], head, groups.slice(first + 1, last))) {
    head += groups[first].length;
    first += 1;
  }
  while (last - first > 1 && groups[last - 1].every(stamp => stamp.date > today)
    && droppable(groups[last - 1], tail, groups.slice(first, last - 1))) {
    tail += groups[last - 1].length;
    last -= 1;
  }
  return { head, tail };
}

const MONTH_STEMS = ['січ', 'лют', 'берез', 'квіт', 'трав', 'черв', 'лип', 'серп', 'верес', 'жовт', 'листоп', 'груд'];
const MONTH_WORD = new RegExp(`(?:^|[^\\p{L}])(${MONTH_STEMS.join('|')})\\p{L}*\\s+(20\\d\\d)(?!\\d)`, 'u');
const MONTH_NUMBER = /(?:^|[^\d.])(\d{1,2})\.(20\d\d)(?!\d)/u;

/** Місяць звіту з назви аркуша чи рядка заголовка: «Червень рррр», «за червня рррр р.», «06.рррр» → 'рррр-06'. */
export function monthOfText(text) {
  const value = matchText(text);
  const word = MONTH_WORD.exec(value);
  if (word) return `${word[2]}-${pad(MONTH_STEMS.indexOf(word[1]) + 1)}`;
  const number = MONTH_NUMBER.exec(value);
  if (number && Number(number[1]) >= 1 && Number(number[1]) <= 12) return `${number[2]}-${pad(Number(number[1]))}`;
  return null;
}

const ANY_DATE = /\d{1,2}\s*\.\s*\d{1,2}\s*\.\s*\d{2,4}/u;
const YEAR_WORD = /(?:^|\D)(20\d\d)(?!\d)/gu;

/** Дата й рік з рядків заголовка: «станом на дд.мм.рррр» → дата; «у рррр році» → рік. */
function titleFacts(lines) {
  let date = null;
  let year = null;
  for (const line of lines) {
    const found = ANY_DATE.exec(line);
    if (!date && found) date = dateOf(found[0]).value;
    const years = [...line.matchAll(YEAR_WORD)].map(match => Number(match[1]));
    if (year == null && years.length) year = years[years.length - 1];
  }
  return { date, year, month: lines.map(monthOfText).find(Boolean) ?? null };
}

/* ------------------------------------------------------------------ дрібне */

const text = value => String(value ?? '').replace(/\s+/gu, ' ').trim();
const fileKeyOf = name => text(name).toLocaleLowerCase('uk');
const FILE_EXT = /\.(xlsx|xlsm|xls|docx|doc)$/iu;
const fileBase = name => cleanLabel(String(name ?? '').replace(FILE_EXT, ''));
const formatKind = format => ({ doc: 'doc97', xlsm: 'xlsx' }[format] ?? String(format ?? ''));

function majority(values) {
  const counts = new Map();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = null;
  for (const [value, count] of counts) if (!best || count > best.count) best = { value, count };
  return best?.value ?? null;
}

const VOWELS = /[аеєиіїоуюяaeiou]/iu;

/** Скорочення назви підрозділу: «1 авіаційна ескадрилья» → «1 ае», «Вертолітна ланка» → «Верт. ланка». */
export function subunitShort(name) {
  const words = text(name).split(' ').filter(Boolean);
  if (!words.length) return { short: '', tiny: '' };
  const cut = (word, size) => {
    if (word.length <= size + 1) return word;
    let head = word.slice(0, size);
    while (head.length > 2 && VOWELS.test(head[head.length - 1])) head = head.slice(0, -1);
    return `${head}.`;
  };
  if (/^\d/u.test(words[0]) && words.length > 1) {
    const initials = words.slice(1).map(word => word[0].toLocaleLowerCase('uk')).join('');
    const short = `${words[0]} ${initials}`;
    return { short, tiny: short };
  }
  const full = words.join(' ');
  if (full.length <= 12) return { short: full, tiny: words.length > 1 ? cut(words[0], 4) : cut(full, 4) };
  const short = [cut(words[0], 4), ...words.slice(1)].join(' ');
  return { short: short.length <= 16 ? short : cut(words[0], 4), tiny: cut(words[0], 4) };
}

/** Ім'я для екрана: прізвище з великої літери (у формах буває ВЕЛИКИМИ), коротко «ПРІЗВИЩЕ І.П.». */
function displayName(full) {
  const words = text(full).split(' ').filter(Boolean);
  if (!words.length) return { name: '', short: '', surname: '' };
  const first = words[0];
  const surname = first.length > 1 && first === first.toLocaleUpperCase('uk')
    ? first[0] + first.slice(1).toLocaleLowerCase('uk') : first;
  const initials = words.slice(1).join(' ').split(/[\s.]+/u).filter(Boolean).slice(0, 2)
    .map(word => `${word[0].toLocaleUpperCase('uk')}.`).join('');
  return { name: [surname, ...words.slice(1)].join(' '), short: `${surname.toLocaleUpperCase('uk')} ${initials}`.trim(), surname };
}

const foldKey = full => personKey(foldLookalikes(full));
const initialsOf = key => String(key ?? '').split(' ').slice(1).join(' ');

const arr = value => (Array.isArray(value) ? value : []);
const nonEmpty = value => (isEmptyCell(value) ? null : text(value));
const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** Порожнє значення особи (для доповнення з наступного рядка): null, '', [] чи об'єкт із самих null. */
function blank(value) {
  if (value == null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (isPlainObject(value)) return Object.values(value).every(blank);
  return false;
}

/* ------------------------------------------------------------------ рядки форми */

/** Доступ до значень запису за роллю: `one(role)` — перша графа ролі, `all(role)` — усі (2-й рядок — останнім). */
function accessor(record, byRole) {
  const values = record?.values ?? {};
  const cell = column => String(values[column.id] ?? '');
  return {
    has: role => Boolean(byRole[role]?.length),
    one: role => (byRole[role]?.length ? cell(byRole[role][0]) : ''),
    all: role => (byRole[role] ?? []).map(column => ({ column, value: cell(column) })),
  };
}

/** Перша дата з проблемою — у список проблем (лише графа й рядок, без значення клітинки). */
function noteProblem(problems, where, column, problem) {
  if (!problem || problem === 'empty' || !column) return;
  problems.push({ table: where.table, row: where.row, column: column.key, label: column.label, problem });
}

function dateField(get, role, problems, where, options) {
  if (!get.has(role)) return null;
  const column = (get.all(role)[0] ?? {}).column;
  const result = dateOf(get.one(role), options);
  noteProblem(problems, where, column, result.problem);
  return result.value;
}

function numberField(get, role, problems, where, { hours = false } = {}) {
  if (!get.has(role)) return null;
  const raw = get.one(role);
  if (isEmptyCell(raw)) return null;
  const value = hours ? parseHours(raw) : parseNumber(raw);
  if (value == null) noteProblem(problems, where, get.all(role)[0].column, 'not-a-number');
  return value;
}

/**
 * Наліт у графі ПММ: число чи «Г:ХХ»; якщо там кілька частин («<код> - Г:ХХ, <код> - Г:ХХ», коди з
 * графи «Військова частина» аркуша) — `parts` для розподілу по рядках, без «не число».
 */
function fuelHours(get, role, codes, problems, where) {
  if (!get.has(role)) return { value: null, parts: [] };
  const raw = get.one(role);
  if (isEmptyCell(raw)) return { value: null, parts: [] };
  const value = parseHours(raw);
  if (value != null) return { value, parts: [] };
  const parts = unitHoursOf(raw, codes);
  if (!parts.length) noteProblem(problems, where, get.all(role)[0].column, 'not-a-number');
  return { value: null, parts };
}

const UNIT_MARKER = /(?:^|[^\p{L}])(?:в\s*[/\\.]\s*ч|військов\S*\s+частин)/u;

/** Номери частин із `codes`, написані в тексті після «в/ч» («в\ч», «в.ч») чи «військової частини». */
function unitCodesIn(value, codes) {
  const line = matchText(value);
  const marker = UNIT_MARKER.exec(line);
  if (!marker) return [];
  const tail = line.slice(marker.index);
  return codes.filter(code => tokenIn(tail, matchText(code)));
}

/** Чи є `token` у `line` окремим словом. */
function tokenIn(line, token) {
  if (!token) return false;
  let from = 0;
  for (let at = line.indexOf(token, from); at >= 0; at = line.indexOf(token, from)) {
    const before = at > 0 ? line[at - 1] : '';
    const after = line[at + token.length] ?? '';
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return true;
    from = at + 1;
  }
  return false;
}

/** Сітка позначок ролі: { [markKey]: true | false } і місяці з римських чисел; без граф — null. */
function marksOf(get, role) {
  const cells = get.all(role).filter(item => item.column.markKey);
  if (!cells.length) return { marks: null, months: null, filled: false };
  const marks = {};
  const months = {};
  let filled = false;
  for (const { column, value } of cells) {
    const mark = markOf(value);
    marks[column.markKey] = mark.marked;
    if (mark.month) months[column.markKey] = mark.month;
    if (!isEmptyCell(value)) filled = true;
  }
  return { marks, months, filled };
}

/**
 * Наліт по типах: графи «Наліт по типах» / «Тип літака» (усі рядки) і графи «<тип> / Наліт».
 * - У графі нальоту по типах тип — лише пара «тип – наліт» (як у прототипі: шматок без годин типом
 *   не рахується); у графі «Тип літака» тип — будь-яка назва.
 * - Тип рахується за ключем (`id` відомого типу, `typeKey` невідомого); назва — та, що першою
 *   трапилась у теці (`names`, спільний на весь набір), тож один тип не має двох написань.
 * - Група в шапці «Ан-26, Ан-24 / Наліт» — кожен тип окремо (години — лише коли тип один); графа
 *   «<тип> / Наліт у <рік>» — річний, а не загальний наліт: тип із неї береться без годин.
 */
function typesOf(get, names) {
  const found = new Map();
  const add = (key, name, hours) => {
    if (!key) return;
    if (!names.has(key)) names.set(key, name);
    const prev = found.get(key);
    if (!prev) found.set(key, { type: names.get(key), hours });
    else if (hours != null && (prev.hours == null || hours > prev.hours)) prev.hours = hours;
  };
  for (const { column, value } of get.all('acType')) {
    const hoursColumn = /наліт/u.test(matchText(column.label));
    for (const item of acTypesOf(value)) {
      if (!hoursColumn || item.hours != null) add(item.key, item.name, item.hours);
    }
  }
  for (const { column, value } of get.all('typeHours')) {
    const hours = parseNumber(value);
    if (!column.acType || hours == null) continue;
    const listed = acTypesOf(cleanLabel(column.acType));
    for (const item of listed) add(item.key, item.name, column.year == null && listed.length === 1 ? hours : null);
  }
  return [...found.values()];
}

/** Наліт за рік: графа «Наліт за <рік>»; якщо такої на аркуші немає — сума граф «<тип> / Наліт у <рік>». */
function yearHours(get, role, problems, where) {
  if (get.has(role)) return numberField(get, role, problems, where);
  const values = get.all('typeHours').filter(item => item.column.yearRole === role)
    .map(item => parseNumber(item.value)).filter(value => value != null);
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) * 1e6) / 1e6 : null;
}

const YEAR_IN_TEXT = /(?:^|\D)((?:19|20)\d\d)(?!\d)/gu;

/** Освіта: текст першого рядка й рік випуску (з другого рядка чи з тексту). */
function educationOf(get) {
  const cells = get.all('education');
  if (!cells.length) return null;
  const first = cells.find(item => !item.column.secondRow && !isEmptyCell(item.value));
  const years = cells.flatMap(item => [...String(item.value).matchAll(YEAR_IN_TEXT)].map(match => Number(match[1])));
  const value = first ? text(first.value) : null;
  return { text: value && !/^\d{4}$/u.test(value) ? value : null, year: years.length ? years[years.length - 1] : null };
}

/** Значення особи з одного рядка Д-02 (лише графи, що дають роль). */
function personValues(get, problems, where, names) {
  const parachute = get.has('parachuteDate') ? parachuteOf(get.one('parachuteDate')) : null;
  if (parachute?.status === 'invalid') noteProblem(problems, where, get.all('parachuteDate')[0].column, parachute.problem);
  const medical = get.has('medicalDate') ? medicalDateOf(get.one('medicalDate')) : null;
  if (medical) noteProblem(problems, where, get.all('medicalDate')[0].column, medical.problem);
  const combat = marksOf(get, 'combatMarks');
  const instructor = marksOf(get, 'instructorMarks');
  // Відпустка: дата (і кількість діб, якщо є); порожня чи нечитана клітинка — null, як у прототипі, а не { start: null }.
  const leave = get.has('leaveDate') ? leaveOf(get.one('leaveDate')) : null;
  if (leave) noteProblem(problems, where, get.all('leaveDate')[0].column, leave.problem);
  return {
    rank: get.has('rank') ? normRank(get.one('rank')) : null,
    birthDate: dateField(get, 'birthDate', problems, where, { birth: true }),
    education: educationOf(get),
    klass: get.has('klass') ? klassOf(get.one('klass')) : null,
    hoursTotal: numberField(get, 'hoursTotal', problems, where),
    hoursYear: yearHours(get, 'hoursYear', problems, where),
    hoursYearPrev: yearHours(get, 'hoursYearPrev', problems, where),
    hoursByType: typesOf(get, names),
    combat: combat.marks,
    instructor: instructor.filled ? instructor.marks : null,
    parachute: parachute?.status === 'exempt' ? 'звільн' : parachute?.value ?? null,
    parachuteYear: parachute?.year ?? null,
    llk: medical?.value ?? null,
    llkAmbulatory: Boolean(medical?.value && medical.ambulatory),
    leave: leave?.value ?? null,
    serviceYears: numberField(get, 'serviceYears', problems, where),
    language: get.has('language') ? nonEmpty(get.one('language')) : null,
  };
}

/* ------------------------------------------------------------------ підрозділи */

const sectionOf = record => arr(record?.section).map(part => cleanLabel(part)).filter(Boolean);

/** Розміщення запису Д-02 у підрозділі: графи «Підрозділ» / «Категорія» переважають розділи таблиці. */
function placeRecord(record, get, depth) {
  const section = sectionOf(record);
  let unit = null;
  let category = null;
  if (section.length >= 2) [unit, category] = section;
  else if (section.length === 1) {
    if (depth >= 2) category = section[0];
    else unit = section[0];
  }
  const unitCell = get.has('unit') ? nonEmpty(get.one('unit')) : null;
  const roleCell = get.has('crewRole') ? nonEmpty(get.one('crewRole')) : null;
  if (unitCell) unit = cleanLabel(unitCell);
  if (roleCell) category = cleanLabel(roleCell);
  return { unit, category };
}

/* ------------------------------------------------------------------ основне */

/**
 * Набір даних easyBASE з відповідей читача.
 * `raw` — { files, books, views, extras?, errors?, journal?, folder? } (див. шапку файла);
 * `options.today` — 'рррр-мм-дд' (обов'язково), `options.decisions` — документ теки (його частини, які
 *   читає набір): { roles: { [columnKey]: 'confirmed' | 'rejected' }, links: { accepted: [linkId],
 *   declined: [linkId], maps: { [linkId]: { [subunit id | назва]: [unitCode] } } } }.
 * → { today, folder, years, unitCodes, locations, subunits, tables, files, columns, positions, people,
 *     f21, links, fuel, fuelMode, journal, range, gaps, problems }.
 */
export function buildDataset(raw = {}, { today = '', decisions = null, folder = null } = {}) {
  if (!isIso(today)) throw new Error('easyBASE: потрібна дата «сьогодні» у вигляді рррр-мм-дд');
  const input = isPlainObject(raw) ? raw : {};
  const repoFiles = arr(input.files).filter(file => file && typeof file.name === 'string');
  const books = arr(input.books).filter(book => book && typeof book.fileName === 'string');
  const errors = arr(input.errors).filter(error => error && typeof error.fileName === 'string');
  const extras = arr(input.extras).filter(extra => extra && typeof extra.fileName === 'string');

  // Порядок файлів — за назвою (детерміновано, «перша книга» — перша за назвою); аркуші — як у книзі.
  const names = new Map();
  for (const name of [...repoFiles, ...books].map(item => item.name ?? item.fileName)
    .concat(arr(input.views).map(view => view?.fileName), errors.map(error => error.fileName))) {
    if (typeof name === 'string' && name && !names.has(fileKeyOf(name))) names.set(fileKeyOf(name), name);
  }
  const fileNames = [...names.values()].sort((a, b) => a.localeCompare(b, 'uk'));
  const fileIndex = new Map(fileNames.map((name, index) => [fileKeyOf(name), index]));
  const bookOf = new Map(books.map(book => [fileKeyOf(book.fileName), book]));
  const sheetIndex = (fileName, sheet) => {
    const list = arr(bookOf.get(fileKeyOf(fileName))?.sheets);
    const index = list.findIndex(item => item?.name === sheet);
    return index < 0 ? list.length : index;
  };
  const views = arr(input.views)
    .map((view, order) => ({ view, order }))
    .filter(({ view }) => view && typeof view.fileName === 'string' && isPlainObject(view.layout))
    .sort((a, b) => (fileIndex.get(fileKeyOf(a.view.fileName)) - fileIndex.get(fileKeyOf(b.view.fileName)))
      || (sheetIndex(a.view.fileName, a.view.layout.sheet) - sheetIndex(b.view.fileName, b.view.layout.sheet))
      || (a.order - b.order))
    .map(({ view }) => view);

  const detected = detectFolder(views.map(view => ({
    fileName: view.fileName, sheet: view.layout.sheet, kind: view.layout.kind, fields: arr(view.layout.fields),
  })), { today, decisions });
  const years = detected.years;
  const problems = [];
  const typeNames = new Map();

  const titleOf = (fileName, sheet) => {
    const extra = extras.find(item => fileKeyOf(item.fileName) === fileKeyOf(fileName) && item.sheet === sheet);
    return arr(extra?.titleLines)
      .map(line => cleanLabel(arr(line?.cells).map(cell => cell?.text ?? '').join(' ')))
      .filter(Boolean);
  };

  /* --- таблиці та графи --- */
  const sheets = views.map((view, index) => {
    const det = detected.sheets[index];
    const records = arr(view.layout.records).filter(record => record && isPlainObject(record.values));
    return {
      view, det, records, byRole: columnsByRole(det.columns), kind: det.kind,
      id: det.tableKey, fileName: view.fileName, sheet: det.sheet, titles: titleOf(view.fileName, view.layout.sheet),
    };
  });
  const sheetCount = new Map();
  for (const item of sheets) sheetCount.set(fileKeyOf(item.fileName), (sheetCount.get(fileKeyOf(item.fileName)) ?? 0) + 1);

  const columns = [];
  for (const item of sheets) {
    for (const column of item.det.columns) {
      if (column.excluded) continue;
      const entry = {
        id: column.key, table: item.id, fileName: item.fileName, sheet: item.sheet, fieldId: column.id,
        label: column.label, role: column.role, type: ROLE_BY_ID[column.role]?.type ?? column.kind,
        roleState: column.state, candidates: [...column.candidates], secondRow: Boolean(column.secondRow),
        provides: [...(column.provides ?? [])], decided: column.decided ?? null,
      };
      if (column.personal) entry.personal = true;
      for (const key of ['markKey', 'klassLevel', 'acType', 'year', 'yearRole', 'ambiguity', 'note']) {
        if (column[key] != null) entry[key] = typeof column[key] === 'string' ? cleanLabel(column[key]) : column[key];
      }
      columns.push(entry);
    }
  }

  /* --- Д-02: посади, підрозділи, особи --- */
  const rosters = sheets.filter(item => item.kind === 'roster');
  const depthOf = item => Math.max(0, ...item.records.map(record => sectionOf(record).length));
  // Назви підрозділів верхнього рівня кожної книги (для правила «та сама назва в іншій книзі»).
  const topNames = new Map();
  const display = new Map();
  for (const item of rosters) {
    const depth = depthOf(item);
    for (const record of item.records) {
      const { unit } = placeRecord(record, accessor(record, item.byRole), depth);
      if (!unit) continue;
      const id = matchText(unit);
      if (!display.has(id)) display.set(id, unit);
      const set = topNames.get(fileKeyOf(item.fileName)) ?? new Set();
      set.add(id);
      topNames.set(fileKeyOf(item.fileName), set);
    }
  }
  const otherBookUnit = (fileName, name) => {
    const id = matchText(name);
    for (const [file, set] of topNames) if (file !== fileKeyOf(fileName) && set.has(id)) return display.get(id);
    return null;
  };

  const positions = [];
  const placed = [];
  for (const item of rosters) {
    const depth = depthOf(item);
    const local = item.records.map(record => {
      const get = accessor(record, item.byRole);
      let { unit, category } = placeRecord(record, get, depth);
      if (category) {
        const same = otherBookUnit(item.fileName, category);
        if (same) { unit = same; category = null; }
      }
      return { record, get, unit: unit ? display.get(matchText(unit)) ?? unit : null, category };
    });
    const common = majority(local.map(entry => entry.unit));
    for (const entry of local) {
      if (!entry.unit) entry.unit = common;
      const where = { table: item.id, row: entry.record.row };
      const position = {
        id: `${item.id}|r${entry.record.row}`, table: item.id, fileName: item.fileName, sheet: item.sheet,
        row: entry.record.row, number: entry.get.has('rowNumber') ? nonEmpty(entry.get.one('rowNumber')) : null,
        subunit: entry.unit, crewRole: entry.category,
        title: entry.get.has('position') ? nonEmpty(entry.get.one('position')) : null,
        appointedAt: entry.record.vacant ? null : dateField(entry.get, 'appointDate', problems, where),
        personId: null, person: 'вакант', vacant: Boolean(entry.record.vacant),
      };
      positions.push(position);
      placed.push({ item, entry, position });
    }
  }

  const people = [];
  const usedIds = new Set();
  const ambiguousPeople = [];
  for (const { item, entry, position } of placed) {
    if (position.vacant) continue;
    const { record, get } = entry;
    const name = text(get.has('person') ? get.one('person') : record.key) || text(record.key);
    const where = { table: item.id, row: record.row };
    const values = personValues(get, problems, where, typeNames);
    // Дата народження особи — та сама, що `birthDate` (одне правило читання дати для обох).
    const identity = { ...personIdentity({ key: name }), birth: values.birthDate };
    const source = { table: item.id, fileName: item.fileName, sheet: item.sheet, row: record.row };
    const candidates = identity.key ? people.filter(person => sameIdentity(person.identity, identity)) : [];
    if (candidates.length === 1) {
      const person = candidates[0];
      if (!person.identity.birth && identity.birth) person.identity = { ...person.identity, birth: identity.birth };
      for (const [field, value] of Object.entries(values)) {
        if (blank(person.values[field]) && !blank(value)) {
          person.values[field] = value;
          person.filledFrom[field] = source;
        }
      }
      person.positionIds.push(position.id);
      position.personId = person.id;
      position.person = person.name;
      continue;
    }
    if (candidates.length > 1) ambiguousPeople.push({ positionId: position.id, candidates: candidates.map(person => person.id) });
    let id = identityId(identity) || `${item.id}|r${record.row}`;
    for (let n = 2; usedIds.has(id); n += 1) id = `${identityId(identity)}#${n}`;
    usedIds.add(id);
    const shown = displayName(name);
    people.push({
      id, identity, values, filledFrom: {}, positionIds: [position.id], name: shown.name, short: shown.short,
      surname: shown.surname, source, position,
    });
    position.personId = id;
    position.person = shown.name;
  }

  /* --- Ф-21 --- */
  const trainings = sheets.filter(item => item.kind === 'training');
  const f21 = [];
  const ambiguous = [];
  const birthMismatch = [];
  const f21Cells = new Map();
  for (const item of trainings) {
    for (const record of item.records) {
      if (record.vacant) continue;
      const get = accessor(record, item.byRole);
      const where = { table: item.id, row: record.row };
      const name = text(get.has('person') ? get.one('person') : record.key) || text(record.key);
      const key = personKey(name);
      const folded = foldKey(name);
      const birthDate = dateField(get, 'birthDate', problems, where, { birth: true });
      let match = null;
      // Прізвище й ініціали (латинські двійники згорнуто); тезок розрізняє дата народження.
      let candidates = people.filter(person => foldKey(person.name) === folded && sameName(foldLookalikes(person.name), foldLookalikes(name)));
      if (candidates.length > 1 && birthDate) {
        const sameBirth = candidates.filter(person => person.values.birthDate === birthDate);
        if (sameBirth.length) candidates = sameBirth;
      }
      if (candidates.length === 1) match = 'name';
      else if (!candidates.length && birthDate) {
        candidates = people.filter(person => initialsOf(foldKey(person.name)) === initialsOf(folded) && person.values.birthDate === birthDate);
        if (candidates.length === 1) match = 'birth';
      }
      const id = `${item.id}|r${record.row}`;
      if (candidates.length > 1) ambiguous.push({ recordId: id, candidates: candidates.map(person => person.id) });
      const linkedBirth = match ? candidates[0].values.birthDate : null;
      if (linkedBirth && birthDate && linkedBirth !== birthDate) birthMismatch.push({ personId: candidates[0].id, recordId: id, left: linkedBirth, right: birthDate });
      f21Cells.set(id, ['position', 'unit'].flatMap(role => get.all(role).map(cell => cell.value)));
      const klassCells = get.all('klass');
      let klass = null;
      let klassMonth = null;
      for (const { column, value } of klassCells) {
        if (column.klassLevel) {
          const mark = markOf(value);
          if (mark.marked && !klass) { klass = column.klassLevel; klassMonth = mark.month; }
        } else if (!klass) klass = klassOf(value);
      }
      const meteo = marksOf(get, 'meteoLevel');
      const types = typesOf(get, typeNames);
      f21.push({
        id, table: item.id, fileName: item.fileName, sheet: item.sheet, row: record.row,
        personId: match ? candidates[0].id : null, name: displayName(name).short || name, key, birthDate,
        subunit: null, rank: get.has('rank') ? normRank(get.one('rank')) : null,
        acType: types[0]?.type ?? null, acTypes: types.map(type => type.type),
        klass, klassMonth,
        hoursTotal: numberField(get, 'hoursTotal', problems, where),
        hoursYear: yearHours(get, 'hoursYear', problems, where),
        hoursYearPrev: yearHours(get, 'hoursYearPrev', problems, where),
        // Як «Інструктор» у Д-02: графи є, але жодна клітинка не заповнена — даних немає (null), а не «без допуску».
        meteo: meteo.filled ? meteo.marks : null, meteoMonths: meteo.filled ? meteo.months : null,
        planFlights: numberField(get, 'planFlights', problems, where),
        planHours: numberField(get, 'planHours', problems, where, { hours: true }),
        match,
      });
    }
  }
  const personById = new Map(people.map(person => [person.id, person]));
  // Підрозділ запису Ф-21: зв'язаної особи; інакше — більшості зв'язаних записів аркуша; інакше —
  // підрозділ, назва чи скорочення якого збігається з назвою аркуша; інакше — сама назва аркуша.
  for (const item of trainings) {
    const own = f21.filter(record => record.table === item.id);
    for (const record of own) if (record.personId) record.subunit = personById.get(record.personId).position.subunit;
    const common = majority(own.map(record => record.subunit));
    const sheetId = matchText(item.sheet);
    const bySheet = [...display.values()].find(name => {
      const { short, tiny } = subunitShort(name);
      return [name, short, tiny].some(value => matchText(value) === sheetId);
    });
    for (const record of own) if (!record.subunit) record.subunit = common ?? bySheet ?? (item.sheet || null);
  }

  /* --- особи: остаточний вигляд --- */
  // Зв'язані особи — у порядку записів Ф-21 (як у прототипі), кожна один раз.
  const linked = [...new Set(f21.map(record => record.personId).filter(Boolean))];
  const conflicts = [];
  const hoursLabel = years.hoursYear ? `Наліт за ${years.hoursYear}` : roleLabel('hoursYear');
  const personOut = people.map(person => {
    const v = person.values;
    const own = f21.filter(record => record.personId === person.id);
    const first = own[0] ?? null;
    for (const record of own) {
      for (const [kind, field, label] of [['rank', 'rank', roleLabel('rank')], ['hoursYear', 'hoursYear', hoursLabel],
        ['hoursTotal', 'hoursTotal', roleLabel('hoursTotal')]]) {
        const left = v[field];
        const right = record[field];
        if (left != null && right != null && left !== right) conflicts.push({ personId: person.id, recordId: record.id, field: label, kind, left, right });
      }
    }
    const llkDue = v.llk ? addMonths(v.llk, LLK_MONTHS) : null;
    const pmoDue = v.llk ? addMonths(v.llk, PMO_MONTHS) : null;
    let medicalStatus = null;
    if (llkDue) medicalStatus = llkDue < today ? 'expired' : llkDue <= addDays(today, 30) ? 'soon' : 'valid';
    const { position } = person;
    return {
      id: person.id, key: person.identity.key, name: person.name, short: person.short, surname: person.surname,
      rank: v.rank, birthDate: v.birthDate, age: v.birthDate ? ageOn(v.birthDate, today) : null,
      education: v.education, klass: v.klass,
      hoursTotal: v.hoursTotal, hoursYear: v.hoursYear, hoursYearPrev: v.hoursYearPrev, hoursByType: v.hoursByType,
      plan: first && (first.planHours != null || first.planFlights != null) ? { hours: first.planHours, flights: first.planFlights } : null,
      combat: v.combat, instructor: v.instructor, meteo: first?.meteo ?? null, meteoMonths: first?.meteoMonths ?? null,
      parachute: v.parachute, parachuteYear: v.parachuteYear,
      llk: v.llk, llkAmbulatory: v.llkAmbulatory, llkDue, pmoDue, medicalStatus,
      leave: v.leave, serviceYears: v.serviceYears, language: v.language,
      positionId: person.positionIds[0], positionIds: [...person.positionIds],
      table: person.source.table, fileName: person.source.fileName, sheet: person.source.sheet, row: person.source.row,
      subunit: position.subunit, crewRole: position.crewRole, title: position.title,
      inF21: own.length > 0, f21Ids: own.map(record => record.id), filledFrom: person.filledFrom,
    };
  });

  /* --- ПММ (потрібні для номерів частин підрозділів) --- */
  const fuelSheets = sheets.filter(item => item.kind === 'fuel');
  const fuel = [];
  for (const item of fuelSheets) {
    const sheetMonth = monthOfText(item.view.layout.sheet);
    const title = titleFacts(item.titles);
    const own = item.records.filter(record => !record.vacant).map(record => ({ record, get: accessor(record, item.byRole) }));
    const sheetCodes = [...new Set(own.map(({ get }) => (get.has('unitCode') ? nonEmpty(get.one('unitCode')) : null)).filter(Boolean))];
    const split = { total: [], average: [] };
    for (const { record, get } of own) {
      const where = { table: item.id, row: record.row };
      let date = dateField(get, 'reportDate', problems, where);
      let month = date ? date.slice(0, 7) : null;
      if (!month && sheetMonth) month = sheetMonth;
      if (!month && title.date) { date = title.date; month = date.slice(0, 7); }
      if (!month && title.month) month = title.month;
      if (month && !date) date = monthEnd(month);
      const location = get.has('location') ? nonEmpty(get.one('location')) : null;
      const average = fuelHours(get, 'avgHours', sheetCodes, problems, where);
      const total = fuelHours(get, 'unitHours', sheetCodes, problems, where);
      for (const part of average.parts) split.average.push({ code: part.code, location, hours: part.second ?? part.first });
      for (const part of total.parts) split.total.push({ code: part.code, location, hours: part.first });
      fuel.push({
        id: `${item.id}|r${record.row}`, table: item.id, fileName: item.fileName, sheet: item.sheet, row: record.row,
        key: text(record.key), unitCode: get.has('unitCode') ? nonEmpty(get.one('unitCode')) : null,
        location,
        date, month, period: month ?? (title.year != null ? String(title.year) : null),
        received: numberField(get, 'fuelReceived', problems, where),
        used: numberField(get, 'fuelUsed', problems, where),
        left: numberField(get, 'fuelLeft', problems, where),
        start: numberField(get, 'fuelStart', problems, where),
        avgHours: average.value,
        totalHours: total.value,
        crew: null,
      });
    }
    // Наліт кількох частин в одній клітинці: загальний — частини на аеродромі рядка, де він записаний
    // (без аеродрому — частини взагалі); середній — частини (на аеродромі, якщо записано по-різному).
    const sameText = (a, b) => a != null && b != null && matchText(a) === matchText(b);
    const only = list => (new Set(list.map(entry => entry.hours)).size === 1 ? list[0].hours : null);
    for (const row of fuel.filter(entry => entry.table === item.id && entry.unitCode)) {
      const totals = split.total.filter(entry => sameText(entry.code, row.unitCode) && entry.hours != null);
      const averages = split.average.filter(entry => sameText(entry.code, row.unitCode) && entry.hours != null);
      if (row.totalHours == null && totals.length) {
        const here = totals.filter(entry => sameText(entry.location, row.location));
        const anywhere = totals.filter(entry => entry.location == null);
        row.totalHours = here.length ? only(here) : anywhere.length ? only(anywhere) : null;
      }
      if (row.avgHours == null && averages.length) {
        const here = averages.filter(entry => sameText(entry.location, row.location));
        row.avgHours = only(averages) ?? (here.length ? only(here) : null);
      }
    }
  }
  const unitCodes = [...new Set(fuel.map(row => row.unitCode).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uk'));
  const locations = [...new Set(fuel.map(row => row.location).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uk'));
  /* --- номери частин підрозділів (зв'язок LINK_UNIT) --- */
  const linkDecisions = isPlainObject(decisions?.links) ? decisions.links : {};
  const unitLinkState = arr(linkDecisions.accepted).includes(LINK_UNIT) ? 'accepted'
    : arr(linkDecisions.declined).includes(LINK_UNIT) ? 'declined' : 'none';
  const unitMap = unitLinkState === 'accepted' && isPlainObject(linkDecisions.maps?.[LINK_UNIT]) ? linkDecisions.maps[LINK_UNIT] : {};
  // Доказ номера: та сама назва (`name`), «в/ч <номер>» у заголовку аркуша (`title`) чи в графах
  // «Посада» / «Підрозділ» запису (`text`). Беруться лише номери, що є в графі «Військова частина».
  const evidence = new Map();
  const addEvidence = (subunit, codes, source) => {
    if (!subunit || !codes.length) return;
    const id = matchText(subunit);
    const byCode = evidence.get(id) ?? new Map();
    for (const code of codes) byCode.set(code, (byCode.get(code) ?? new Set()).add(source));
    evidence.set(id, byCode);
  };
  for (const code of unitCodes) addEvidence(code, [code], 'name');
  for (const item of sheets.filter(entry => entry.kind === 'roster' || entry.kind === 'training')) {
    const codes = [...new Set(item.titles.flatMap(line => unitCodesIn(line, unitCodes)))];
    const owners = [...positions.filter(position => position.table === item.id).map(position => position.subunit),
      ...f21.filter(record => record.table === item.id).map(record => record.subunit)];
    for (const subunit of new Set(owners)) addEvidence(subunit, codes, 'title');
  }
  for (const { entry, position } of placed) {
    const cells = ['position', 'unit'].flatMap(role => entry.get.all(role).map(cell => cell.value));
    addEvidence(position.subunit, [...new Set(cells.flatMap(value => unitCodesIn(value, unitCodes)))], 'text');
  }
  for (const record of f21) addEvidence(record.subunit, [...new Set(arr(f21Cells.get(record.id)).flatMap(value => unitCodesIn(value, unitCodes)))], 'text');
  const SOURCES = ['name', 'title', 'text'];
  const codeOf = (id, name) => {
    // Рішення за id чи назвою підрозділу; порожній список — «номера немає»: виведений номер тоді не діє.
    const lists = [id, name].filter(key => Object.hasOwn(unitMap, key)).map(key => (Array.isArray(unitMap[key]) ? unitMap[key] : [unitMap[key]]))
      .map(list => [...new Set(list.filter(code => typeof code === 'string' && code.trim()).map(text))]);
    const decided = lists.length ? lists.find(list => list.length) ?? [] : null;
    const found = evidence.get(id) ?? new Map();
    const candidates = [...found.keys()].sort((a, b) => a.localeCompare(b, 'uk'));
    if (decided && !decided.length) return { unitCode: null, unitCodes: [], unitCodeSource: 'decision', unitCodeCandidates: candidates };
    if (decided) return { unitCode: decided[0], unitCodes: decided, unitCodeSource: 'decision', unitCodeCandidates: candidates };
    if (candidates.length !== 1) return { unitCode: null, unitCodes: [], unitCodeSource: null, unitCodeCandidates: candidates };
    const source = SOURCES.find(item => found.get(candidates[0]).has(item));
    return { unitCode: candidates[0], unitCodes: [candidates[0]], unitCodeSource: source, unitCodeCandidates: candidates };
  };
  /* --- підрозділи --- */
  const subunitNames = [];
  for (const name of [...positions.map(position => position.subunit), ...f21.map(record => record.subunit)]) {
    if (name && !subunitNames.some(known => matchText(known) === matchText(name))) subunitNames.push(name);
  }
  const subunits = subunitNames.map(name => {
    const id = matchText(name);
    const own = positions.filter(position => position.subunit && matchText(position.subunit) === id);
    return {
      id, name, ...subunitShort(name), ...codeOf(id, name), positions: own.length,
      occupied: own.filter(position => !position.vacant).length, vacant: own.filter(position => position.vacant).length,
      tables: [...new Set([...own.map(position => position.table),
        ...f21.filter(record => record.subunit && matchText(record.subunit) === id).map(record => record.table)])],
    };
  });

  /* --- таблиці --- */
  const tables = sheets.map(item => {
    const depth = item.kind === 'roster' ? depthOf(item) : 0;
    const structure = [];
    if (item.kind === 'roster' && depth >= 1) structure.push({ role: 'unit', label: STRUCTURE_LABELS.unit });
    if (item.kind === 'roster' && depth >= 2) structure.push({ role: 'crewRole', label: STRUCTURE_LABELS.crewRole });
    if (item.kind === 'training') structure.push({ role: 'unit', label: STRUCTURE_LABELS.sheetUnit });
    if (item.kind === 'fuel' && monthOfText(item.view.layout.sheet)) structure.push({ role: 'reportDate', label: STRUCTURE_LABELS.sheetMonth });
    else if (item.kind === 'fuel' && titleFacts(item.titles).year != null) structure.push({ role: 'reportPeriod', label: STRUCTURE_LABELS.titleYear });
    const single = (sheetCount.get(fileKeyOf(item.fileName)) ?? 1) === 1;
    const base = fileBase(item.fileName);
    return {
      id: item.id, fileId: fileKeyOf(item.fileName), fileName: item.fileName, sheet: item.sheet,
      label: single ? base : `${base} · ${item.sheet}`, short: single ? base : item.sheet,
      kind: item.kind, form: cleanLabel(item.view.layout.kindLabel ?? '') || null, title: item.titles[0] ?? null,
      structure, roles: [...item.det.roles], columns: item.det.columns.filter(column => !column.excluded).map(column => column.key),
      records: item.records.length, vacant: item.records.filter(record => record.vacant).length,
      writable: item.view.writable === true, readOnlyReason: nonEmpty(item.view.readOnlyReason),
    };
  });

  /* --- файли --- */
  const repoOf = new Map(repoFiles.map(file => [fileKeyOf(file.name), file]));
  const files = fileNames.map(name => {
    const repo = repoOf.get(fileKeyOf(name));
    const book = bookOf.get(fileKeyOf(name));
    const ext = FILE_EXT.exec(name)?.[1]?.toLowerCase() ?? '';
    const kind = formatKind(repo?.format ?? book?.format ?? ext);
    const writable = kind === 'xlsx' && (repo?.writable ?? book?.writable ?? true) === true;
    const reason = nonEmpty(repo?.readOnlyReason ?? book?.readOnlyReason);
    let state = null;
    let hint = null;
    let tile = null;
    if (kind === 'xlsx') { state = writable ? FILE_STATES.writable : FILE_STATES.viewOnly; hint = writable ? null : reason; }
    if (kind === 'xls') { state = FILE_STATES.viewOnly; hint = XLS_HINT; }
    if (kind === 'doc97') { state = FILE_STATES.doc97; tile = FILE_TILES.doc97; }
    if (kind === 'docx') { state = FILE_STATES.docx; tile = FILE_TILES.docx; }
    const own = tables.filter(table => table.fileId === fileKeyOf(name));
    const bookSheets = arr(book?.sheets).map(sheet => {
      const sheetName = cleanLabel(sheet?.name ?? '');
      const table = own.find(item => item.id === tableKey(name, sheet?.name ?? ''));
      const records = Number(sheet?.records ?? 0) + Number(sheet?.vacant ?? 0);
      return { name: sheetName, kind: sheet?.kind ?? 'unknown', records, vacant: Number(sheet?.vacant ?? 0), table: table?.id ?? null };
    }).filter(sheet => sheet.records > 0 || sheet.table);
    const fileErrors = errors.filter(error => fileKeyOf(error.fileName) === fileKeyOf(name));
    const form = arr(book?.sheets).map(sheet => cleanLabel(sheet?.kindLabel ?? '')).find(label => label) ?? null;
    return {
      id: fileKeyOf(name), name, kind, format: FORMAT_LABELS[kind] ?? null, state, tile, hint, form,
      sheets: bookSheets, records: bookSheets.reduce((sum, sheet) => sum + sheet.records, 0),
      vacant: bookSheets.reduce((sum, sheet) => sum + sheet.vacant, 0), writable, readOnlyReason: reason,
      size: Number.isFinite(repo?.size) ? repo.size : null, modified: repo?.modified ?? null,
      error: fileErrors.length ? text(fileErrors[0].error) : null,
      errors: fileErrors.map(error => ({ sheet: error.sheet ? cleanLabel(error.sheet) : null, error: text(error.error) })),
      tables: own.map(table => table.id),
    };
  });

  /* --- графи ГКП і стовпці, які easyBASE додає для модулів --- */
  // Рядки будь-якого аркуша, що має ці графи (вид форми не важить): модулі ГКП і чотири модулі з
  // доданими стовпцями. Особа рядка — посада Д-02 того самого рядка або єдина особа з цим прізвищем
  // та ініціалами.
  const positionById = new Map(positions.map(position => [position.id, position]));
  const personOf = (id, name) => {
    const own = positionById.get(id)?.personId;
    if (own) return own;
    const folded = foldKey(name);
    const found = folded ? personOut.filter(person => foldKey(person.name) === folded && sameName(foldLookalikes(person.name), foldLookalikes(name))) : [];
    return found.length === 1 ? found[0].id : null;
  };
  const rowsOf = (roles, build) => sheets.filter(item => roles.some(role => item.byRole[role]?.length)).flatMap(item => item.records
    .filter(record => !record.vacant)
    .map(record => {
      const get = accessor(record, item.byRole);
      const id = `${item.id}|r${record.row}`;
      const name = text(get.has('person') ? get.one('person') : record.key) || text(record.key);
      const base = { id, table: item.id, fileName: item.fileName, sheet: item.sheet, row: record.row };
      return build(get, { table: item.id, row: record.row }, base, name);
    }));
  const moduleRows = {
    gkp: rowsOf(GKP_ROLES, (get, where, base, name) => {
      const shown = displayName(name);
      const medical = get.has('medicalDate') ? medicalDateOf(get.one('medicalDate')) : null;
      return {
        ...base, name: shown.name, short: shown.short, personId: personOf(base.id, name),
        duty: get.has('gkpDuty') ? nonEmpty(get.one('gkpDuty')) : null,
        rank: get.has('rank') ? normRank(get.one('rank')) : null,
        klass: get.has('klass') ? klassOf(get.one('klass')) : null,
        controls: numberField(get, 'gkpControls', problems, where),
        lastControl: dateField(get, 'gkpLastControl', problems, where),
        checkDate: dateField(get, 'gkpCheckDate', problems, where),
        llk: medical?.value ?? null,
      };
    }),
    flights: rowsOf(['flightDate'], (get, where, base, name) => {
      const date = dateField(get, 'flightDate', problems, where);
      return { ...base, personId: personOf(base.id, name), date, month: date ? date.slice(0, 7) : null,
        hours: numberField(get, 'flightHours', problems, where, { hours: true }) };
    }),
    fuelNorms: rowsOf(['fuelNorm'], (get, where, base) => ({
      ...base, unitCode: get.has('unitCode') ? nonEmpty(get.one('unitCode')) : null,
      location: get.has('location') ? nonEmpty(get.one('location')) : null, norm: numberField(get, 'fuelNorm', problems, where),
    })),
    fleet: rowsOf(['boardNumber'], (get, where, base) => ({
      ...base, board: nonEmpty(get.one('boardNumber')), type: get.has('fleetType') ? nonEmpty(get.one('fleetType')) : null,
      state: get.has('fleetState') ? nonEmpty(get.one('fleetState')) : null, resource: numberField(get, 'fleetResource', problems, where, { hours: true }),
    })),
    checks: rowsOf(['checkDate'], (get, where, base, name) => ({
      ...base, personId: personOf(base.id, name), date: dateField(get, 'checkDate', problems, where),
      months: numberField(get, 'checkTerm', problems, where),
    })),
  };

  /* --- журнал --- */
  const journal = arr(input.journal)
    .filter(entry => entry && typeof entry.writtenAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/u.test(entry.writtenAt))
    .map(entry => {
      let refs = [];
      try { refs = arr(JSON.parse(entry.cells ?? '[]')).map(String); } catch { refs = []; }
      return {
        id: `w${entry.id}`, time: entry.writtenAt.slice(0, 16), date: entry.writtenAt.slice(0, 10),
        fileName: String(entry.fileName ?? ''), table: tableKey(entry.fileName, entry.sheet), sheet: cleanLabel(entry.sheet ?? ''),
        key: text(entry.recordKey), cells: refs.length, refs,
      };
    })
    .sort((a, b) => a.time.localeCompare(b.time) || String(a.id).localeCompare(String(b.id), 'uk', { numeric: true }));

  /* --- прогалини --- */
  const gaps = [];
  if (personOut.some(person => person.leave?.start && person.leave.days == null)) {
    gaps.push({ id: 'leave-calendar', modules: ['leave-calendar'], text: GAP_TEXTS.leave });
  }
  const dated = fuel.filter(row => row.month);
  const fuelMode = !fuel.length ? 'none' : !dated.length ? 'snapshot' : dated.length === fuel.length ? 'monthly' : 'mixed';
  if (fuelMode === 'snapshot') gaps.push({ id: 'fuel-dynamics', modules: ['fuel-dynamics'], text: GAP_TEXTS.fuelSnapshot });
  const partial = fuel.filter(row => row.received != null && row.used == null && row.left == null);
  if (partial.length) {
    gaps.push({
      id: 'fuel-flow', modules: ['fuel-flow'], rows: partial.map(row => row.id),
      text: `у книзі ПММ отримане пальне без використаного й залишку: ${partial.map(row => row.key || row.unitCode || `рядок ${row.row}`).join(', ')}`,
    });
  }
  const gkpReady = sheets.some(item => item.det.roles.some(role => GKP_ROLES.includes(role)));
  if (!gkpReady) {
    const doc = files.find(file => file.kind === 'doc97' && [file.name.toLocaleLowerCase('uk'), matchText(file.name)].some(name => GKP_NAME.test(name)));
    gaps.push({ id: 'gkp', modules: [], text: doc ? gkpReason(doc.name) : GKP_MISSING_REASON, fileId: doc?.id ?? null });
  }

  /* --- весь доступний період --- */
  const from = addMonths(today, -RANGE_PAST_MONTHS);
  const to = addMonths(today, RANGE_FUTURE_MONTHS);
  // Лише дати подій. Строки (ЛЛК + 12 міс., ПМО, строк перевірки) — не події: майбутні строки розтягували
  // період на роки вперед (рішення власника «Обріж»), тож меж вони не задають і в перелік не потрапляють.
  const byStamp = (a, b) => a.date.localeCompare(b.date) || a.source.localeCompare(b.source)
    || a.id.localeCompare(b.id, 'uk', { numeric: true }) || a.field.localeCompare(b.field);
  const stamps = [
    ...fuel.map(row => ({ date: row.date, source: 'fuel', id: row.id, field: 'date' })),
    ...journal.map(entry => ({ date: entry.date, source: 'journal', id: entry.id, field: 'time' })),
    ...personOut.flatMap(person => [
      { date: isIso(person.parachute) ? person.parachute : null, field: 'parachute' },
      { date: person.leave?.start ?? null, field: 'leave' }, { date: leaveEnd(person.leave), field: 'leaveEnd' },
    ].map(stamp => ({ ...stamp, source: 'person', id: person.id }))),
    // Дати доданих стовпців (журнал польотів, перевірки техніки пілотування) теж належать до даних.
    ...moduleRows.flights.map(row => ({ date: row.date, source: 'flights', id: row.id, field: 'date' })),
    ...moduleRows.checks.map(row => ({ date: row.date, source: 'checks', id: row.id, field: 'date' })),
  ].filter(stamp => isIso(stamp.date)).sort(byStamp);
  const inside = stamps.filter(stamp => stamp.date >= from && stamp.date <= to);
  // Відокремлені групи дат з обох кінців (правила — у коментарі до RANGE_PAST_MONTHS).
  const { head, tail } = isolatedEnds(inside, today);
  const kept = inside.slice(head, inside.length - tail);
  // Не враховані дати названо (R13): дата, джерело, запис, поле й причина — поза вікном чи далеко від решти.
  const outliers = [
    ...stamps.filter(stamp => stamp.date < from || stamp.date > to).map(stamp => ({ ...stamp, reason: 'window' })),
    ...[...inside.slice(0, head), ...inside.slice(inside.length - tail)].map(stamp => ({ ...stamp, reason: 'isolated' })),
  ].sort(byStamp);
  const range = kept.length
    ? { from: kept[0].date, to: kept[kept.length - 1].date, outside: outliers.length, outliers }
    : { from: today, to: today, outside: outliers.length, outliers };

  const multiPosition = personOut.filter(person => person.positionIds.length > 1)
    .map(person => ({ personId: person.id, positionIds: [...person.positionIds] }));
  const multiRecord = personOut.filter(person => person.f21Ids.length > 1)
    .map(person => ({ personId: person.id, recordIds: [...person.f21Ids] }));

  return {
    today,
    folder: typeof folder === 'string' ? cleanLabel(folder) : typeof input.folder === 'string' ? cleanLabel(input.folder) : '',
    years: { ...years },
    unitCodes,
    locations,
    subunits,
    tables,
    files,
    columns,
    positions,
    people: personOut,
    f21,
    links: {
      linked, conflicts, ambiguous, unmatched: f21.filter(record => !record.personId).map(record => record.id),
      multiPosition, multiRecord, ambiguousPeople, birthMismatch, unit: { id: LINK_UNIT, state: unitLinkState },
    },
    fuel,
    fuelMode,
    moduleRows,
    journal,
    range,
    gaps,
    problems,
  };
}
