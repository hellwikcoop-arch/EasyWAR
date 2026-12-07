// easyBASE: реєстр ролей граф. Роль графи («Військове звання» → rank, «ЛЛК» → medicalDate) визначає
// її підпис без грифа (`cleanLabel`, tables-label-core.js), а не літера: літери змінюються, коли
// в файл вставляють графу. Стани: «підтверджено» (один певний збіг), «пропозиція» (слабкий збіг),
// «кілька ролей» (кілька збігів або сумнів), «не визначено». Рішення користувача
// (`decisions.roles[columnKey]` = 'confirmed' | 'rejected') — окремий шар ручних правок: вони
// переважають розпізнавання, а відхилена роль не повертається, навіть якщо розпізнавання зміниться.
// Телефони (/телефон/) виключено зовсім, особисті графи («Сімейний стан», «Забезп. житлом»)
// позначено `personal`: значень із них easyBASE не бере. Рік у «Наліт за <рік>» стає роллю
// hoursYear / hoursYearPrev за сьогоднішньою датою, яку передають ззовні; рік у «<тип> / Наліт у <рік>»
// позначає графу нальоту на типі як частину нальоту за цей рік (`yearRole`). Просто «Наліт» без року
// й без «загальний» — пропозиція «Загальний наліт», лише коли на аркуші немає іншого нальоту (так само
// дашборд бере таку графу, коли інших немає). Чиста логіка без DOM.
// Перевірка — tests/easybase-roles-core.test.mjs (лише вигадані підписи).
import { cleanLabel, columnKeys, tableKey } from '../tables-label-core.js';
import { aircraftHours } from '../tables-aircraft-core.js';
import { klassOf, matchText } from './easybase-text-core.js';

/** Стани ролі графи; 'rejected' буває лише з рішення користувача. */
export const ROLE_STATES = Object.freeze(['confirmed', 'proposed', 'ambiguous', 'unknown', 'rejected']);
/** Рішення користувача про роль графи. */
export const ROLE_DECISIONS = Object.freeze(['confirmed', 'rejected']);
/** Ролі, за значенням яких можна фільтрувати кліком. */
export const FILTER_ROLES = Object.freeze(['unit', 'crewRole', 'rank', 'klass', 'acType', 'vacant', 'medicalStatus']);
/** Ролі, які дає сама будова форми: розділи бойового розрахунку, аркуші Ф-21, звіт ПММ. */
export const STRUCTURE_ROLES = Object.freeze({
  roster: Object.freeze(['unit', 'crewRole']),
  training: Object.freeze(['unit']),
  fuel: Object.freeze(['reportDate']),
});
const FUEL_KINDS = ['fuel', 'unknown'];
const GKP_ROLES = ['gkpDuty', 'gkpControls', 'gkpLastControl'];
const AMBIGUOUS_KLASS = 'Схоже і на «Клас», і на позначку підготовки';

// Тип ПС у групі шапки: відомий тип («Ан-26, Ан-24») або код на кшталт «Тип-1», «SAAB».
const TYPE_LIKE = /^(?:[\p{L}]{1,10}[\s‐-―-]?\d{1,4}\p{L}{0,4})(?:\s*,\s*[\p{L}]{1,10}[\s‐-―-]?\d{1,4}\p{L}{0,4})*$/u;
const typeSegment = segment => aircraftHours(segment).length > 0 || TYPE_LIKE.test(segment) || /^[A-Z]{3,}$/u.test(segment);
const typeHours = t => t.segments.length > 1 && /наліт/u.test(t.last) && !/середн/u.test(t.last)
  && t.rawSegments.slice(0, -1).some(typeSegment);

// «Наліт», «Наліт, год», «Наліт (год)» — без року, без «загальний», без типу.
const PLAIN_HOURS = { re: /^наліт(?:\s*[,(]?\s*(?:год\S*|годин\S*)\)?)?$/u, kinds: ['roster', 'training', 'unknown'], lacks: ['hoursTotal', 'hoursYear', 'typeHours', 'flightHours'] };

/**
 * Реєстр ролей. `detect` — певні ознаки (регулярний вираз за підписом у вигляді `matchText`, або
 * `{ re, kinds, lacks }` лише для форм цих видів і лише коли на аркуші немає ролей `lacks`, або
 * функція), `weak` — слабкі (стан «пропозиція»),
 * `doubt` — ознака сумніву («кілька ролей»), `beats` — які ролі ця перемагає, якщо збіглися обидві,
 * `needs` — умова на інші ролі того самого аркуша, `kinds` — лише для форм цих видів.
 */
export const ROLES = Object.freeze([
  { id: 'phone', label: 'Телефони', type: 'text', excluded: true, detect: [/телефон/u, /(?:^|[^\p{L}])тел(?:\.|$)/u] },
  {
    id: 'personalData', label: 'Особисті дані', type: 'text', personal: true,
    detect: [/сімейн\S* стан/u, /забезп\S*\s*\.?\s*житл/u, /житлов\S* умов/u, /склад сім/u, /(?:^|[^\p{L}])адрес/u,
      /місце проживання/u, /паспорт/u, /ідентифікац\S* (?:номер|код)/u, /(?:^|[^\p{L}])(?:іпн|рнокпп)(?![\p{L}])/u, /^діти(?![\p{L}])/u],
  },
  { id: 'rowNumber', label: 'Номер за порядком', type: 'number', detect: [/^№\s*(?:(?:з|за|п)\s*\/\s*(?:п|сп))?\.?$/u, /^номер за порядком$/u] },
  { id: 'position', label: 'Посада', type: 'text', detect: [/^посада/u, /^займан\S* посада/u] },
  { id: 'appointDate', label: 'Дата призначення', type: 'date', detect: [/дата призначення/u, /з якого часу на посаді/u] },
  { id: 'rank', label: 'Військове звання', type: 'text', filterable: true, detect: [/звання/u] },
  { id: 'person', label: 'П.І.Б.', type: 'text', provides: ['vacant'], detect: [/^(?:п\s*\.?\s*і\s*\.?\s*б\s*\.?|піб)$/u, /^прізвище/u] },
  { id: 'vacant', label: 'Вакантна посада', type: 'text', filterable: true, system: true },
  { id: 'unit', label: 'Підрозділ', type: 'text', filterable: true, detect: [/^підрозділ/u] },
  { id: 'crewRole', label: 'Категорія', type: 'text', filterable: true, weak: [/^категорі/u] },
  {
    id: 'klass', label: 'Клас', type: 'text', filterable: true,
    detect: [/^клас(?:$|[\s./])/u, /класніст/u],
    doubt: [{ re: /\/ (?:снайпер|[1-3]\s*клас|бк|б\/к|без класу)$/u, text: AMBIGUOUS_KLASS }],
  },
  { id: 'birthDate', label: 'Дата народження', type: 'date', detect: [/народж/u] },
  { id: 'education', label: 'Освіта', type: 'text', detect: [/^освіта/u, /навчальн\S* (?:військов\S* )?заклад/u, /^рік випуску/u] },
  {
    id: 'hoursTotal', label: 'Загальний наліт', type: 'number', beats: ['hoursYear'],
    detect: [{ re: /загальн\S* наліт/u, kinds: ['roster', 'training', 'unknown'] }], weak: [PLAIN_HOURS],
  },
  { id: 'hoursYear', label: 'Наліт за рік', type: 'number', detect: [/наліт\D*20\d\d/u] },
  { id: 'hoursYearPrev', label: 'Наліт за попередній рік', type: 'number', system: true },
  { id: 'typeHours', label: 'Наліт на типі', type: 'number', detect: [typeHours], beats: ['hoursTotal', 'hoursYear'] },
  { id: 'planHours', label: 'План нальоту на рік', type: 'number', detect: [/(?:запланован|план)\S*.*наліт/u, /план нальоту/u], beats: ['hoursYear'] },
  { id: 'planFlights', label: 'План польотів на рік', type: 'number', detect: [/(?:запланован|план)\S*.*польот/u], beats: ['hoursYear'] },
  { id: 'acType', label: 'Тип ПС', type: 'text', filterable: true, detect: [/наліт по типах/u, /^тип\s+(?:літака|вертол|пс|повітрян)/u, /тип (?:літака|вертольот)/u] },
  {
    id: 'combatMarks', label: 'Підготовка до БД', type: 'mark',
    detect: [/підготовк\S* до бд(?![\p{L}])/u, /підготовк\S* до бойов/u],
  },
  { id: 'instructorMarks', label: 'Інструкторська підготовка', type: 'mark', detect: [/інструктор/u], beats: ['combatMarks'] },
  { id: 'meteoLevel', label: 'Рівень підготовки за метеоумовами', type: 'mark', detect: [/метеоумов/u] },
  { id: 'parachuteDate', label: 'Стрибки з парашутом', type: 'date', dateRole: true, detect: [/парашут/u] },
  { id: 'medicalDate', label: 'ЛЛК', type: 'date', dateRole: true, provides: ['medicalStatus'], detect: [/(?:^|[^\p{L}])(?:ллк|влк)(?![\p{L}])/u] },
  { id: 'medicalStatus', label: 'Стан ЛЛК', type: 'text', filterable: true, system: true },
  { id: 'leaveDate', label: 'Відпустка', type: 'date', dateRole: true, detect: [/відпустк/u] },
  { id: 'serviceYears', label: 'Вислуга років', type: 'number', detect: [/вислуг\S*.*календ/u, /^вислуга(?: років)?$/u, /^календарн\S* вислуга/u] },
  { id: 'language', label: 'Знання іноземної мови', type: 'text', weak: [/іноземн\S* мов/u] },
  { id: 'unitCode', label: 'Військова частина', type: 'text', detect: [/^військов\S* частин/u, /^в\/ч$/u] },
  { id: 'location', label: 'Дислокація', type: 'text', detect: [/дислокац/u, /місце розташуван/u] },
  { id: 'reportDate', label: 'Дата звіту', type: 'date', dateRole: true, detect: [/дата (?:звіту|доповіді|донесення)/u, /^станом на/u] },
  { id: 'reportPeriod', label: 'Період звіту', type: 'text', weak: [/^(?:звітн\S* )?період/u] },
  { id: 'fuelReceived', label: 'Отримано, т', type: 'number', kinds: FUEL_KINDS, detect: [/отриман|надійшл|прибул/u] },
  { id: 'fuelUsed', label: 'Використано, т', type: 'number', kinds: FUEL_KINDS, detect: [/використ|витрач|видан/u] },
  { id: 'fuelLeft', label: 'Залишок, т', type: 'number', kinds: FUEL_KINDS, detect: [/залишок|наявн/u] },
  { id: 'fuelStart', label: 'Залишок на початок', type: 'number', kinds: FUEL_KINDS, detect: [/(?:залишок|наявн)\S*.*почат/u], beats: ['fuelLeft'] },
  { id: 'avgHours', label: 'Середній наліт на 1 члена екіпажу', type: 'number', detect: [/середн\S* наліт/u], beats: ['hoursYear', 'hoursTotal', 'typeHours'] },
  {
    id: 'unitHours', label: 'Загальний наліт за в/ч', type: 'number',
    detect: [/наліт за в\/ч/u, { re: /загальн\S* наліт/u, kinds: ['fuel'] }], beats: ['hoursTotal', 'hoursYear'],
  },
  { id: 'writeTime', label: 'Час запису', type: 'date', dateRole: true, system: true },
  { id: 'gkpDuty', label: 'Обов’язки у складі ГКП', type: 'text', detect: [/(?:^|[^\p{L}])гкп(?![\p{L}])/u, /обов\S*язки у складі/u], beats: ['position'] },
  { id: 'gkpControls', label: 'Кількість керівництв', type: 'number', detect: [/кількість керівництв/u] },
  { id: 'gkpLastControl', label: 'Дата крайнього керівництва', type: 'date', dateRole: true, detect: [/крайн\S* керівництв/u] },
  { id: 'gkpCheckDate', label: 'Дата перевірки', type: 'date', dateRole: true, detect: [/^дата перевірки/u], needs: { has: GKP_ROLES }, beats: ['checkDate'] },
  { id: 'gkpCourses', label: 'Курси', type: 'text', detect: [/^курси/u], needs: { has: GKP_ROLES } },
  { id: 'gkpLevel', label: 'Рівень підготовки', type: 'text', detect: [/^рівень підготовки$/u], needs: { has: GKP_ROLES } },
  { id: 'flightDate', label: 'Дата польоту', type: 'date', dateRole: true, added: true, detect: [/^дата польоту/u] },
  { id: 'flightHours', label: 'Наліт за політ, год', type: 'number', added: true, detect: [/наліт за політ/u], beats: ['hoursYear'] },
  { id: 'fuelNorm', label: 'Норма витрати, кг/год', type: 'number', added: true, detect: [/норма витрат/u], beats: ['fuelUsed'] },
  { id: 'boardNumber', label: 'Бортовий номер', type: 'text', added: true, detect: [/бортов\S* номер/u, /^борт\S*\s*№/u] },
  { id: 'fleetType', label: 'Тип ПС', type: 'text', added: true, detect: [/^тип(?: пс)?$/u], needs: { has: ['boardNumber'] }, beats: ['acType'] },
  { id: 'fleetState', label: 'Стан', type: 'text', added: true, detect: [/^стан(?: техніки)?$/u, /^справніст/u], needs: { has: ['boardNumber'] } },
  { id: 'fleetResource', label: 'Залишок ресурсу, год', type: 'number', added: true, detect: [/ресурс/u], beats: ['fuelLeft'] },
  { id: 'checkDate', label: 'Дата перевірки', type: 'date', dateRole: true, added: true, detect: [/^дата перевірки/u], needs: { lacks: GKP_ROLES } },
  { id: 'checkTerm', label: 'Строк дії, міс.', type: 'number', added: true, detect: [/^строк дії/u] },
].map(entry => Object.freeze(entry)));

export const ROLE_BY_ID = Object.freeze(Object.fromEntries(ROLES.map(entry => [entry.id, entry])));
const ORDER = new Map(ROLES.map((entry, index) => [entry.id, index]));

/** Підпис ролі для екрана («rank» → «Військове звання»); невідома — як є. */
export const roleLabel = id => ROLE_BY_ID[id]?.label ?? String(id ?? '');

/** Ролі будови форми цього виду (розділи, аркуші, звіт). */
export const structureRoles = kind => [...(STRUCTURE_ROLES[kind] ?? [])];

const SECOND_ROW = /\s*\(2-й рядок\)\s*$/u;
const YEAR = /20\d\d/gu;

function textOf(label) {
  const clean = cleanLabel(label);
  const secondRow = SECOND_ROW.test(clean);
  const base = clean.replace(SECOND_ROW, '').trim();
  const text = matchText(base);
  const rawSegments = base.split(/\s+\/\s+/u).map(part => part.trim()).filter(Boolean);
  const segments = text.split(/\s+\/\s+/u).filter(Boolean);
  return { clean, base, secondRow, text, segments, rawSegments, last: segments[segments.length - 1] ?? '' };
}

const kindAllowed = (kinds, kind) => !kinds || kinds.includes(kind || 'unknown');
function hit(test, t, kind, present = new Set()) {
  if (typeof test === 'function') return test(t);
  if (test instanceof RegExp) return test.test(t.text);
  return kindAllowed(test.kinds, kind) && !(test.lacks ?? []).some(role => present.has(role)) && test.re.test(t.text);
}
const needsMet = (needs, present) => !needs
  || ((!needs.has || needs.has.some(role => present.has(role))) && (!needs.lacks || !needs.lacks.some(role => present.has(role))));

/** Ключ сітки позначок: «день / пму» → dayPmu, «Ніч / ВМП» → nightMin, «ДСМУ» → daySmu; інше → null. */
export function markKeyOf(label) {
  const text = matchText(cleanLabel(label));
  const cond = /(?:^|[^\p{L}])д?н?(пму|сму|мін|вмп)/u.exec(text);
  if (!cond) return null;
  const tail = { пму: 'Pmu', сму: 'Smu', мін: 'Min', вмп: 'Min' }[cond[1]];
  const night = /(?:^|[^\p{L}])ніч(?![\p{L}])|(?:^|[^\p{L}])н(?:пму|сму|мін|вмп)/u.test(text);
  const day = /(?:^|[^\p{L}])день(?![\p{L}])|(?:^|[^\p{L}])д(?:пму|сму|мін|вмп)/u.test(text);
  if (night === day) return null;
  return `${night ? 'night' : 'day'}${tail}`;
}

/**
 * Роль одного підпису без рішень користувача. `context.kind` — вид форми ('roster' | 'training' |
 * 'fuel' | 'unknown'), `context.present` — ролі інших граф аркуша (для умов `needs`).
 * → { role, state, candidates, personal, excluded, provides, secondRow, ambiguity?, year? }.
 */
export function detectLabel(label, { kind = 'unknown', present = new Set() } = {}) {
  const t = textOf(label);
  const strong = [];
  const weak = [];
  let doubt = null;
  for (const entry of ROLES) {
    if (!kindAllowed(entry.kinds, kind) || !needsMet(entry.needs, present)) continue;
    if ((entry.detect ?? []).some(test => hit(test, t, kind, present))) {
      strong.push(entry.id);
      const found = (entry.doubt ?? []).find(item => item.re.test(t.text));
      if (found) doubt = found.text;
    } else if ((entry.weak ?? []).some(test => hit(test, t, kind, present))) weak.push(entry.id);
  }
  const base = { secondRow: t.secondRow, personal: false, excluded: false, provides: [] };
  // Телефон і особисте переважають усе: такі графи не дають значень жодному модулю.
  for (const guard of ['phone', 'personalData']) {
    if (strong.includes(guard)) {
      const entry = ROLE_BY_ID[guard];
      return { ...base, role: guard, state: 'confirmed', candidates: [guard], personal: Boolean(entry.personal), excluded: Boolean(entry.excluded) };
    }
  }
  const pick = strong.length ? strong : weak;
  const beaten = new Set(pick.flatMap(id => ROLE_BY_ID[id].beats ?? []));
  const candidates = pick.filter(id => !beaten.has(id)).sort((a, b) => ORDER.get(a) - ORDER.get(b));
  if (!candidates.length) return { ...base, role: null, state: 'unknown', candidates: [] };
  const role = candidates[0];
  const state = candidates.length > 1 || (doubt && role === 'klass') ? 'ambiguous' : strong.length ? 'confirmed' : 'proposed';
  const result = { ...base, role, state, candidates, provides: [...(ROLE_BY_ID[role].provides ?? [])] };
  if (state === 'ambiguous') result.ambiguity = candidates.length > 1 ? `Схоже на кілька ролей: ${candidates.map(roleLabel).join(', ')}` : doubt;
  if (['hoursYear', 'planHours', 'planFlights', 'typeHours', 'gkpControls'].includes(role)) {
    const years = t.text.match(YEAR);
    if (years) result.year = Number(years[years.length - 1]);
  }
  if (['combatMarks', 'instructorMarks', 'meteoLevel'].includes(role)) result.markKey = markKeyOf(t.base);
  if (role === 'klass' && t.segments.length > 1) result.klassLevel = klassOf(t.last);
  if (role === 'typeHours') result.acType = t.rawSegments.slice(0, -1).find(typeSegment) ?? null;
  return result;
}

/**
 * Роки нальоту з підписів: `hoursYear` — найпізніший рік, не пізніший за поточний (рік `today`,
 * 'рррр-мм-дд'), `hoursYearPrev` — рік перед ним, якщо такий підпис є. Без `today` — найпізніший рік.
 */
export function hoursYears(years = [], today = '') {
  const current = Number(/^(\d{4})-\d{2}-\d{2}$/u.exec(String(today ?? ''))?.[1] ?? 0);
  const known = [...new Set(years.filter(Number.isInteger))];
  const usable = current ? known.filter(year => year <= current) : known;
  if (!usable.length) return { hoursYear: null, hoursYearPrev: null, current: current || null };
  const hoursYear = Math.max(...usable);
  return { hoursYear, hoursYearPrev: known.includes(hoursYear - 1) ? hoursYear - 1 : null, current: current || null };
}

function resolveYear(column, years) {
  if (column.role === 'typeHours' && column.year != null) {
    if (column.year === years.hoursYear) return { ...column, yearRole: 'hoursYear' };
    if (years.hoursYearPrev != null && column.year === years.hoursYearPrev) return { ...column, yearRole: 'hoursYearPrev' };
    return { ...column, note: 'other-year' };
  }
  if (column.role === 'hoursYear') {
    if (column.year === years.hoursYear) return column;
    if (years.hoursYearPrev != null && column.year === years.hoursYearPrev) return { ...column, role: 'hoursYearPrev', candidates: ['hoursYearPrev'] };
    return { ...column, role: null, state: 'unknown', candidates: [], note: 'other-year' };
  }
  if (column.role === 'planHours' || column.role === 'planFlights') {
    const planYear = years.hoursYear ?? years.current;
    if (column.year == null) return column.state === 'confirmed' ? { ...column, state: 'proposed' } : column;
    if (column.year !== planYear) return { ...column, role: null, state: 'unknown', candidates: [], note: 'other-year' };
  }
  return column;
}

/** Рішення користувача про ролі без сміття: лише { [columnKey]: 'confirmed' | 'rejected' }. */
export function normalizeRoleDecisions(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key === 'string' && key && key.length <= 400 && ROLE_DECISIONS.includes(value)) out[key] = value;
  }
  return out;
}

function decide(column, decision) {
  const detected = { role: column.role, state: column.state };
  if (column.personal || column.excluded || !decision) return { ...column, detected, decided: null };
  if (decision === 'rejected') return { ...column, detected, decided: 'rejected', state: 'rejected' };
  if (!column.role) return { ...column, detected, decided: null };
  return { ...column, detected, decided: 'confirmed', state: 'confirmed' };
}

const fieldsOf = sheet => sheet?.fields ?? sheet?.layout?.fields ?? [];
const kindOf = sheet => sheet?.kind ?? sheet?.layout?.kind ?? 'unknown';
const sheetNameOf = sheet => sheet?.sheet ?? sheet?.name ?? '';

function firstPass(sheet) {
  const kind = kindOf(sheet);
  const fields = (Array.isArray(fieldsOf(sheet)) ? fieldsOf(sheet) : []).filter(field => field && typeof field.id === 'string');
  const keys = columnKeys(sheet?.fileName, sheetNameOf(sheet), fields.map(field => field.label));
  const plain = fields.map(field => detectLabel(field.label, { kind }));
  // Умови `needs` і `lacks` дивляться лише на певні ролі аркуша: пропозиція не вмикає й не вимикає іншу.
  const present = new Set(plain.filter(item => item.state !== 'proposed').map(item => item.role).filter(Boolean));
  return fields.map((field, index) => {
    const found = detectLabel(field.label, { kind, present });
    const label = cleanLabel(field.label);
    return {
      key: keys[index], id: field.id, label, kind: field.kind ?? 'text', isKey: Boolean(field.key), ...found,
    };
  });
}

/** Чи дає графа свою роль модулям: є роль, не особиста, не виключена, не «не визначено» й не відхилена. */
export function carries(column) {
  return Boolean(column?.role) && !column.personal && !column.excluded && ['confirmed', 'proposed', 'ambiguous'].includes(column.state);
}

/** Ролі аркуша для модулів: ролі граф, що їх дають (`carries`), те, що вони забезпечують, і будова форми. */
export function sheetRoles(columns = [], kind = 'unknown') {
  const roles = new Set(structureRoles(kind));
  for (const column of columns) {
    if (!carries(column)) continue;
    roles.add(column.role);
    for (const role of column.provides ?? []) roles.add(role);
  }
  return [...roles].sort((a, b) => (ORDER.get(a) ?? 1e9) - (ORDER.get(b) ?? 1e9));
}

/** Графи за роллю (лише ті, що дають роль), у порядку граф; графа другого рядка — після першого. */
export function columnsByRole(columns = []) {
  const out = {};
  for (const column of columns) {
    if (!carries(column)) continue;
    (out[column.role] ??= []).push(column);
  }
  for (const list of Object.values(out)) list.sort((a, b) => Number(a.secondRow) - Number(b.secondRow));
  return out;
}

/**
 * Ролі граф усієї теки. `sheets` — [{ fileName, sheet, kind, fields: [{ id, label, kind, key }] }]
 * (або `layout: { kind, fields }` як у відповіді читача). Роки нальоту рахуються по всій теці.
 * `decisions` — `{ roles: { [columnKey]: 'confirmed' | 'rejected' } }` (документ теки).
 * → { years: { hoursYear, hoursYearPrev, current }, sheets: [{ fileName, sheet, kind, tableKey,
 *     columns: [{ key, id, label, kind, isKey, role, state, candidates, detected, decided,
 *     personal, excluded, provides, secondRow, year?, yearRole?, markKey?, klassLevel?, acType?, ambiguity?, note? }],
 *     roles }] }.
 */
export function detectFolder(sheets = [], { today = '', decisions = null, years = null } = {}) {
  const roleDecisions = normalizeRoleDecisions(decisions?.roles);
  const passes = (Array.isArray(sheets) ? sheets : []).map(sheet => ({ sheet, columns: firstPass(sheet) }));
  const found = passes.flatMap(item => item.columns)
    .filter(column => column.role === 'hoursYear' || (column.role === 'typeHours' && column.year != null)).map(column => column.year);
  const resolved = years ?? hoursYears(found, today);
  return {
    years: resolved,
    sheets: passes.map(({ sheet, columns }) => {
      const kind = kindOf(sheet);
      const final = columns.map(column => decide(resolveYear(column, resolved), roleDecisions[column.key]));
      return {
        fileName: String(sheet?.fileName ?? ''), sheet: cleanLabel(sheetNameOf(sheet)), kind,
        tableKey: tableKey(sheet?.fileName, sheetNameOf(sheet)), columns: final, roles: sheetRoles(final, kind),
      };
    }),
  };
}

/** Ролі граф одного аркуша (роки нальоту — з цього аркуша, якщо `years` не передано). */
export function detectSheet(sheet, options = {}) {
  return detectFolder([sheet], options).sheets[0];
}
