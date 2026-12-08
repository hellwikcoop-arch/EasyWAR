// easyBASE: види модулів дашборда і звіти для вкладок — перенесено з прототипу (core.js, розділи
// «вибірки з урахуванням стовпців і фільтрів», «моделі видів», «звіти для вкладок і каталогу») майже
// дослівно, у формі фабрики `createEasybaseCore(dataset, { today })` замість одиночного DATA/TODAY:
// довідники (підрозділи, особи за id, записи Ф-21 за особою, стан ЛЛК кожної особи) будуються з набору
// даних теки (`buildDataset`, easybase-data-core.js) при кожному створенні ядра, «сьогодні» передають
// ззовні. Таблиці беруться за видом форми з читача (roster — «Бойовий розрахунок», training — Ф-21,
// fuel — ПММ), а не за сталими назвами; модуль збирає дані з усіх файлів свого виду (0..N).
//
// viewFor(ref, state) → { status: 'ok' | 'empty' | 'error' | 'stale' | 'loading', view, meta }:
// вид за розділом 7 SPEC прототипу (числа — уже записані рядками `…Text`, тони accent|good|warn|bad|
// neutral, клацання `pick` = { role, value, label }) і метадані картки (період, фільтри, що діють і не
// діють, пропозиція зв'язку, частина даних, «бракує», підказка, звідки дані). Помилка читання файла
// ніколи не показується як «немає даних»: модуль без інших таблиць свого виду — `error`, з іншими —
// `ok` із `meta.partial`, де названо файл.
//
// Види мають усі 45 модулів каталогу (`VIEW_MODULES`). Модулі ГКП і чотири модулі з доданими
// стовпцями беруть рядки з `dataset.moduleRows` (аркуші з графами ГКП чи доданими графами); поки таких
// граф у теці немає, модуль недоступний (причина — з каталогу) або порожній («Стовпці додано…»).
// Стан — той самий, що в easybase-state-core.js ({ layout, decisions, … }). Роки в підписах — з набору
// даних. Без DOM, без «зараз», без мережі. Перевірка — tests/easybase-views-core.test.mjs.
import {
  ACCENTS, ART_KINDS, BACKGROUNDS, COPY_LIMIT, LABELS, MODULE_IDS, LIST_LIMIT, MSG, PERIOD_MODES, SOON_DAYS, STATIC_PERSONAL, STYLES,
  TABLE_LIMIT, addedStateOf, availability, contextOf, copiesOf, dataNoteOf, defaultSettingsFor, gkpYearsOf, gkpYearsText, instancesOf,
  mainTableOf, modulesFor, roleLabelOf, sourceTables, tableLabelOf,
} from './easybase-catalog-core.js';
import {
  cleanFilter, cleanPeriod, createStateCore, defaultLayout, defaultState, filterValueLabel, mapCodesOf, medicalWindow, sizesFor,
} from './easybase-state-core.js';
import { FILE_STATES, LINK_UNIT, LLK_MONTHS, PMO_MONTHS, RANGE_FUTURE_MONTHS, RANGE_PAST_MONTHS } from './easybase-data-core.js';
import { carries, roleLabel } from './easybase-roles-core.js';
import { KLASSES, RANK_CODES, rankWords } from './easybase-text-core.js';
import {
  DASH, DAYS, DOT, NBSP, OF_PERSONS, OF_POSITIONS, PERSONS, RECORDS, YEARS, addDays, addMonths, ageOn, count, date, dateTime, diffDays,
  hours, hoursKpi, hoursSum, isIso, monthGenitive, monthLong, monthShort, more, num, percent, percentKpi, plural, quote, signedPercent,
  tons, unitText,
} from './easybase-format-core.js';

export { defaultLayout, defaultState, medicalWindow };

/** Модулі, для яких ядро будує види: усі 45 модулів каталогу. */
export const VIEW_MODULES = Object.freeze(MODULE_IDS.slice());

/** Шість позначок підготовки (день/ніч × ПМУ/СМУ/мінімум погоди) у порядку граф форми. */
export const MARKS = Object.freeze([
  { key: 'dayPmu', time: 'День', cond: 'ПМУ' }, { key: 'daySmu', time: 'День', cond: 'СМУ' },
  { key: 'dayMin', time: 'День', cond: 'ВМП' }, { key: 'nightPmu', time: 'Ніч', cond: 'ПМУ' },
  { key: 'nightSmu', time: 'Ніч', cond: 'СМУ' }, { key: 'nightMin', time: 'Ніч', cond: 'ВМП' },
].map(Object.freeze));

/** Стан файла в звіті «Файли»: ключ, підпис і тон позначки. */
const FILE_STATE_KEYS = Object.freeze({
  write: { label: FILE_STATES.writable, tone: 'good' },
  read: { label: FILE_STATES.viewOnly, tone: 'warn' },
  doc97: { label: FILE_STATES.doc97, tone: 'bad' },
  docx: { label: FILE_STATES.docx, tone: 'neutral' },
  error: { label: LABELS.statuses.error, tone: 'bad' },
});

const arr = value => (Array.isArray(value) ? value : []);
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const unique = list => [...new Set(list)];
const sum = (list, fn) => list.reduce((total, item) => total + fn(item), 0);
const isNum = value => typeof value === 'number' && Number.isFinite(value);
const n0 = value => (isNum(value) ? value : 0);
const clamp01 = value => Math.max(0, Math.min(1, value));
const round1 = value => Math.round(value * 10) / 10;
const between = (iso, from, to) => iso >= from && iso <= to;
const clone = value => structuredClone(value);
const plus = value => (value ? '+' : '');
const NO_FORMS = 'Форм не прочитано.';
const DOC_NOTE = 'Форм не прочитано. Файл лише відкривається в EasyDoc.';

/**
 * Ядро переглядів однієї теки: `dataset` — результат `buildDataset`, `today` — «рррр-мм-дд» (типово
 * `dataset.today`). Повертає переходи стану (`createStateCore`) разом із видами й звітами.
 */
export function createEasybaseCore(dataset, { today = dataset?.today } = {}) {
  const stateCore = createStateCore(dataset, { today });
  const years = dataset?.years ?? {};
  const modules = modulesFor(dataset);
  const MODULE = new Map(modules.map(module => [module.id, module]));
  // Роки в підписах: рік нальоту з граф «Наліт за <рік>» (інакше поточний), попередній — з графи чи на рік менший.
  const CURRENT = Number.isInteger(years.current) ? years.current : Number(String(today).slice(0, 4));
  const YEAR = Number.isInteger(years.hoursYear) ? years.hoursYear : CURRENT;
  const PREV = Number.isInteger(years.hoursYearPrev) ? years.hoursYearPrev : YEAR - 1;

  /* --- довідники з набору даних --- */
  const SUBUNITS = arr(dataset?.subunits).filter(item => item && typeof item.name === 'string' && item.name);
  const SUBUNIT_BY_NAME = new Map(SUBUNITS.map(item => [item.name, item]));
  const PEOPLE = arr(dataset?.people).filter(isObject);
  const PERSON_BY_ID = new Map(PEOPLE.map(person => [person.id, person]));
  const POSITIONS = arr(dataset?.positions).filter(isObject);
  const POSITION_BY_ID = new Map(POSITIONS.map(pos => [pos.id, pos]));
  const F21 = arr(dataset?.f21).filter(isObject);
  const F21S_BY_PERSON = new Map();
  for (const record of F21) if (record.personId) F21S_BY_PERSON.set(record.personId, [...(F21S_BY_PERSON.get(record.personId) ?? []), record]);
  // Перший запис Ф-21 особи — основний (особа буває в кількох рядках Ф-21).
  const F21_BY_PERSON = new Map([...F21S_BY_PERSON].map(([id, list]) => [id, list[0]]));
  // Записи Ф-21 без пари в Д-02: особи, яких немає в списках посад.
  const F21_ONLY = F21.filter(record => !record.personId);
  const FUEL = arr(dataset?.fuel).filter(isObject);
  const JOURNAL = arr(dataset?.journal).filter(isObject);
  const FILES = arr(dataset?.files).filter(isObject);
  const GAPS = arr(dataset?.gaps).filter(isObject);
  // ПММ без дат звітів: лише підсумок за рік (знімок), а не помісячні аркуші.
  const FUEL_SNAPSHOT = dataset?.fuelMode === 'snapshot';
  const problemKey = (table, row, column) => `${table}|${row}|${column}`;
  const PROBLEMS = new Set(arr(dataset?.problems).filter(isObject).map(item => problemKey(item.table, item.row, item.column)));

  // Стан ЛЛК кожної особи: дата в графі — день проходження; ЛЛК дійсна 12 місяців, ПМО — через 6.
  function medicalAt(passed) {
    if (!isIso(passed)) return null;
    const llkDue = addMonths(passed, LLK_MONTHS);
    const pmoDue = addMonths(passed, PMO_MONTHS);
    const llkDays = diffDays(llkDue, today);
    const pmoDays = diffDays(pmoDue, today);
    let status = 'ok';
    if (llkDays < 0) status = 'expired';
    else if (llkDays <= SOON_DAYS) status = 'soon';
    else if (pmoDays >= 0 && pmoDays <= SOON_DAYS) status = 'pmo';
    const chip = status === 'expired' ? { text: 'ЛЛК прострочено', tone: 'bad' }
      : status === 'soon' ? { text: 'ЛЛК скоро', tone: 'warn' }
        : status === 'pmo' ? { text: 'ПМО скоро', tone: 'warn' } : { text: `ЛЛК до ${date(llkDue)}`, tone: 'good' };
    return { passed, llkDue, pmoDue, llkDays, pmoDays, status, chip };
  }
  const MEDICAL = new Map(PEOPLE.map(person => [person.id, medicalAt(person.llk)]));
  // Останній день відпустки — лише коли в таблиці є її тривалість (у формах Д-02 лише дата виходу).
  const LEAVE_END = new Map(PEOPLE.map(person => [person.id, isObject(person.leave) && isIso(person.leave.start) && isNum(person.leave.days)
    && person.leave.days > 0 ? addDays(person.leave.start, person.leave.days - 1) : null]));
  // Рядки аркушів із графами ГКП і доданими графами (`buildDataset` → `moduleRows`).
  const MODULE_ROWS = isObject(dataset?.moduleRows) ? dataset.moduleRows : {};
  const rowsIn = key => arr(MODULE_ROWS[key]).filter(isObject);
  const asOfText = `станом на ${date(today)}`;
  const NO_REPORT_DATE = 'без дати звіту';
  /**
   * Строк (ЛЛК, ПМО, строк перевірки) у періоді. «Весь доступний період» строки не задають (рішення власника
   * «Обріж»), тож там строк обмежує лише вікно −15 років … +3 роки від сьогодні (те саме, що для дат подій):
   * ні прострочені строки до початку періоду, ні майбутні після його кінця не губляться. В інших періодах — межі періоду.
   */
  const DUE_WINDOW = { from: addMonths(today, -RANGE_PAST_MONTHS), to: addMonths(today, RANGE_FUTURE_MONTHS) };
  const dueIn = (iso, period) => (period.mode === 'all' ? between(iso, DUE_WINDOW.from, DUE_WINDOW.to) : between(iso, period.from, period.to));

  /* --- що читається за поточного стану (одне обчислення на рішення теки) --- */
  let ctxMemo = { key: null, value: null };
  function ctxFor(state) {
    const decisions = isObject(state?.decisions) ? state.decisions : {};
    const key = JSON.stringify(decisions);
    if (ctxMemo.key === key) return ctxMemo.value;
    // Екземпляри дашборда (`instances`) у пам'ять не беруться: вони змінюються без зміни рішень теки.
    const { instances, ...ctx } = contextOf(dataset, state);
    const has = ctx.has;
    // Особа є в таблицях, якщо хоч одна її посада стоїть у таблиці з графою «П.І.Б.».
    ctx.people = PEOPLE.filter(person => arr(person.positionIds).some(id => POSITION_BY_ID.has(id) && has(POSITION_BY_ID.get(id).table, 'person')));
    ctx.f21Only = F21_ONLY.filter(record => has(record.table, 'person'));
    ctx.rosterTables = ctx.tables.filter(table => table.kind === 'roster').map(table => table.id);
    ctx.trainingTables = ctx.tables.filter(table => table.kind === 'training').map(table => table.id);
    ctx.fuelTables = ctx.tables.filter(table => table.kind === 'fuel').map(table => table.id);
    // Номери частин підрозділу: ручна карта прийнятого зв'язку або те, що вивів набір даних.
    const map = ctx.accepted.has(LINK_UNIT) && isObject(decisions.links?.maps?.[LINK_UNIT]) ? decisions.links.maps[LINK_UNIT] : {};
    // Порожній список у карті — рішення «номера немає»: виведений номер тоді не діє.
    ctx.codesOf = name => {
      const subunit = SUBUNIT_BY_NAME.get(name);
      return mapCodesOf(map, [name, subunit?.id]) ?? arr(subunit?.unitCodes);
    };
    ctxMemo = { key, value: ctx };
    return ctx;
  }

  const filtersOf = state => arr(state?.layout?.filters).map(cleanFilter).filter(Boolean);
  const periodOf = state => state?.layout?.period;

  /* --- вибірки з урахуванням стовпців і фільтрів --- */
  // Відпустка без прочитаної дати — даних немає (null), а не «лише дата» (`buildDataset` дає null; так само для чужого набору).
  const leaveValue = p => (isObject(p.leave) && isIso(p.leave.start) ? p.leave : null);
  const PERSON_VALUE = {
    unit: p => p.subunit, crewRole: p => p.crewRole, position: p => p.title, rank: p => p.rank, klass: p => p.klass,
    birthDate: p => p.birthDate, hoursTotal: p => p.hoursTotal, hoursYearPrev: p => p.hoursYearPrev, hoursYear: p => p.hoursYear,
    acType: p => (arr(p.hoursByType).length ? p.hoursByType : null), combatMarks: p => p.combat, instructorMarks: p => p.instructor,
    parachuteDate: p => p.parachute, medicalDate: p => p.llk, leaveDate: leaveValue, serviceYears: p => p.serviceYears,
    language: p => p.language,
  };
  // Поле особи, з якого береться значення ролі (щоб знайти таблицю, яка його дала).
  const FIELD_OF = {
    rank: 'rank', klass: 'klass', birthDate: 'birthDate', hoursTotal: 'hoursTotal', hoursYearPrev: 'hoursYearPrev',
    hoursYear: 'hoursYear', acType: 'hoursByType', combatMarks: 'combat', instructorMarks: 'instructor',
    parachuteDate: 'parachute', medicalDate: 'llk', leaveDate: 'leave', serviceYears: 'serviceYears', language: 'language',
  };
  const tableHas = (c, table, role) => c.has(table, role) || (role === 'acType' && c.has(table, 'typeHours'));
  // Значення береться лише тоді, коли таблиця, з якої воно прийшло, має стовпець із цією роллю.
  function val(c, p, role) {
    const value = PERSON_VALUE[role] ? PERSON_VALUE[role](p) : null;
    if (value == null) return null;
    const field = FIELD_OF[role];
    const source = (field && p.filledFrom?.[field]?.table) || p.table;
    return tableHas(c, source, role) ? value : null;
  }
  const withRole = (c, people, role) => people.filter(p => val(c, p, role) != null);
  const medOf = (c, p) => (val(c, p, 'medicalDate') != null ? MEDICAL.get(p.id) : null);
  function matchPerson(c, p, filter) {
    switch (filter.role) {
      case 'unit': return c.has(p.table, 'unit') && p.subunit === filter.value;
      case 'crewRole': return c.has(p.table, 'crewRole') && p.crewRole === filter.value;
      case 'rank': return val(c, p, 'rank') === filter.value;
      case 'klass': return val(c, p, 'klass') === filter.value;
      case 'acType': return arr(val(c, p, 'acType')).some(item => item.type === filter.value);
      case 'vacant': return filter.value === 'occupied';
      case 'medicalStatus': { const med = medOf(c, p); return Boolean(med) && med.status === filter.value; }
      default: return true;
    }
  }
  function matchPosition(c, pos, filter) {
    if (filter.role === 'unit') return pos.subunit === filter.value;
    if (filter.role === 'crewRole') return pos.crewRole === filter.value;
    if (filter.role === 'vacant') return (pos.personId ? 'occupied' : 'vacant') === filter.value;
    const person = pos.personId ? PERSON_BY_ID.get(pos.personId) : null;
    return Boolean(person) && matchPerson(c, person, filter);
  }
  // Рядок Ф-21 чи таблиці ГКП — завжди особа (вакантні рядки набір даних не бере): «вакантні» його
  // відкидають, «зайняті» лишають — фільтр, що діє, ніколи не лишає вид таким, як без нього.
  const matchOccupied = filter => filter.value === 'occupied';
  function matchF21(c, record, filter) {
    if (filter.role === 'unit') return (record.subunit || record.sheet) === filter.value;
    if (filter.role === 'vacant') return matchOccupied(filter);
    if (filter.role === 'rank') return c.has(record.table, 'rank') && record.rank === filter.value;
    if (filter.role === 'klass') return c.has(record.table, 'klass') && record.klass === filter.value;
    if (filter.role === 'acType') return c.has(record.table, 'acType') && arr(record.acTypes).includes(filter.value);
    return true;
  }
  // Фільтр за підрозділом діє в ПММ лише через прийнятий зв'язок: беруться номери частин підрозділу.
  function matchFuel(c, row, filter) {
    if (filter.role !== 'unit') return true;
    return c.codesOf(filter.value).includes(row.unitCode);
  }
  // Запис Ф-21 без пари в Д-02 рахується як окрема особа: посади й ЛЛК у нього немає.
  function matchF21Only(c, record, filter) {
    if (filter.role === 'medicalStatus' || filter.role === 'crewRole') return false;
    return matchF21(c, record, filter);
  }
  const f21OnlyOf = env => env.c.f21Only.filter(record => env.applied.every(filter => matchF21Only(env.c, record, filter)));
  const f21Of = env => F21.filter(record => env.c.has(record.table, 'person') && env.applied.every(filter => matchF21(env.c, record, filter)));
  function matchGkp(c, row, filter) {
    if (filter.role === 'vacant') return matchOccupied(filter);
    if (filter.role === 'rank') return c.has(row.table, 'rank') && row.rank === filter.value;
    if (filter.role === 'klass') return c.has(row.table, 'klass') && row.klass === filter.value;
    if (filter.role === 'medicalStatus') { const med = c.has(row.table, 'medicalDate') ? medicalAt(row.llk) : null; return Boolean(med) && med.status === filter.value; }
    return true;
  }
  // Рядки модуля з `moduleRows`: лише з таблиць, звідки модуль бере дані, і лише там, де графа ролі діє.
  const moduleRowsOf = (env, key, role) => {
    const tables = sourceTables(env.c, env.module);
    return rowsIn(key).filter(row => tables.includes(row.table) && env.c.has(row.table, role));
  };
  const gkpOf = env => {
    const tables = sourceTables(env.c, env.module);
    return rowsIn('gkp').filter(row => tables.includes(row.table) && env.applied.every(filter => matchGkp(env.c, row, filter)));
  };
  // Скільки записів про особу в таблицях: її рядки в Д-02 (посади) і в Ф-21.
  function recordsOf(c, p) {
    const own = arr(p.positionIds).filter(id => POSITION_BY_ID.has(id) && c.has(POSITION_BY_ID.get(id).table, 'person')).length;
    return own + arr(F21S_BY_PERSON.get(p.id)).filter(record => c.has(record.table, 'person')).length;
  }
  const peopleOf = env => env.c.people.filter(p => env.applied.every(filter => matchPerson(env.c, p, filter)));
  const positionsOf = env => POSITIONS.filter(pos => env.c.has(pos.table, 'vacant') && env.applied.every(filter => matchPosition(env.c, pos, filter)));
  // Знімок ПММ (без дат) від періоду не залежить; помісячні рядки — лише в межах періоду.
  const fuelOf = env => FUEL.filter(row => (FUEL_SNAPSHOT ? true : isIso(row.date) && between(row.date, env.period.from, env.period.to))
    && env.applied.every(filter => matchFuel(env.c, row, filter)));
  // Клацання по елементу виду — фільтр за значенням: роль, значення і його назва для смужки фільтрів.
  const pickOf = (role, value, label) => ({ role, value, label: label ?? filterValueLabel(role, value) ?? String(value) });
  const pairLabel = row => [row.unitCode ? unitText(row.unitCode) : null, row.location].filter(Boolean).join(DOT) || row.key || `рядок ${row.row}`;
  const months = rows => unique(rows.map(row => row.month).filter(Boolean)).sort();
  const ok = (view, sub) => ({ view, sub: sub || null, hint: null });
  // Модуль побудовано, але частини даних у таблицях немає: про це каже смужка «Бракує: …» над модулем.
  const gapped = (result, text) => { if (text) result.gap = text; return result; };
  const none = (hint, sub) => ({ view: null, sub: sub || null, hint: hint || null });
  // Порожньо за фільтром за підрозділом, а номерів частин у підрозділу немає (ні в карті зв'язку, ні в
  // таблицях): це не «записів немає», а «немає з чим зіставити» — так і кажемо, з назвою підрозділу.
  function fuelEmptyText(env) {
    if (!env.applied.length) return MSG.noFuelPeriod;
    const blind = env.applied.filter(filter => filter.role === 'unit' && !env.c.codesOf(filter.value).length);
    if (blind.length) {
      return `${blind.length === 1 ? 'У підрозділу' : 'У підрозділів'} ${blind.map(filter => quote(filter.label || filter.value)).join(', ')} не вказано `
        + 'номерів частин: зв’язку «Підрозділ ↔ Військова частина» немає з чим зіставити рядки ПММ. Вкажіть номери в зв’язку.';
    }
    return 'За цим фільтром у ПММ записів немає.';
  }
  const noFuel = env => none(fuelEmptyText(env));
  const fuelYear = rows => (rows.length && rows[0].period ? `${rows[0].period} рік` : 'рік');
  // Осіб немає або через фільтр, або тому, що з таблиць Д-02 прибрано стовпець з іменами.
  const missingHint = roles => `Бракує стовпців: ${roles.map(role => quote(roleLabelOf(years, role))).join(', ')}.`;
  const noPeople = (env, sub) => none(!env.c.people.length ? missingHint(['person'])
    : env.applied.length ? 'За цим фільтром осіб немає.' : MSG.noSuchRows, sub);
  const noPositions = (env, text, sub) => none(!POSITIONS.some(pos => env.c.has(pos.table, 'vacant')) ? missingHint(['vacant'])
    : env.applied.length ? text : MSG.noSuchRows, sub);
  const textOr = (...values) => values.find(value => typeof value === 'string' && value.trim()) ?? '—';
  const subShort = name => SUBUNIT_BY_NAME.get(name)?.short ?? name ?? null;
  const placeOf = p => [subShort(p.subunit), p.title].filter(Boolean).join(DOT) || '—';
  const withPick = (item, role, value) => (typeof value === 'string' && value ? { ...item, pick: pickOf(role, value) } : item);
  const dirOf = change => (change > 0.0005 ? 'up' : change < -0.0005 ? 'down' : 'flat');

  /* --- моделі видів --- */
  function kpi(env, spec) {
    const parts = env.module.parts.filter(part => !arr(env.inst.hiddenParts).includes(part));
    const view = { kind: 'kpi', icon: spec.icon, label: spec.label, sub: spec.sub, valueText: spec.valueText, tone: spec.tone, parts };
    // statusTone: тон каже про стан даних (як ЛЛК чи вакантні посади), і колір картки його не перефарбовує.
    if (spec.statusTone) view.statusTone = true;
    if (spec.ring != null && parts.includes('ring')) view.ring = clamp01(spec.ring);
    if (spec.chip) view.chip = spec.chip;
    if (spec.note) view.note = spec.note;
    if (spec.noteTone) view.noteTone = spec.noteTone;
    if (spec.delta && parts.includes('change')) view.delta = spec.delta;
    if (spec.bars && parts.includes('bars')) view.bars = spec.bars;
    if (spec.pick) view.pick = spec.pick;
    return view;
  }
  function shareView(items, totalValue, totalLabel) {
    return {
      kind: 'share', totalText: num(totalValue), totalLabel,
      items: items.filter(item => item.value > 0).map(item => ({
        ...item, valueText: num(item.value), shareText: percent(totalValue ? item.value / totalValue : 0, 1),
      })),
    };
  }
  const listView = (rows, limit) => {
    const view = { kind: 'list', rows: rows.slice(0, limit) };
    if (rows.length > limit) view.moreText = more(rows.length - limit);
    return view;
  };
  // unitForms — форми одиниці для підпису проміжку: узгоджуємо з останнім числом («20–24 роки», «25–29 років»).
  function histogramView(values, step, measureLabel, unit, unitForms) {
    const sorted = values.slice().sort((a, b) => a - b);
    const first = Math.floor(sorted[0] / step) * step;
    const last = Math.floor(sorted[sorted.length - 1] / step) * step;
    const bins = [];
    for (let from = first; from <= last; from += step) {
      const to = from + step - 1;
      bins.push({ label: from + DASH + to, from, to, count: sorted.filter(value => value >= from && value <= to).length });
    }
    const middle = sorted.length / 2;
    const median = sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2;
    const view = { kind: 'histogram', measureLabel, unit, bins, meanText: num(sum(sorted, value => value) / sorted.length, 1), medianText: num(median, 1) };
    if (unitForms) view.unitForms = unitForms.slice();
    return view;
  }
  // Зведена таблиця допусків: рядки «День» і «Ніч», стовпці — умови.
  function marksPivot(list, colLabels, valueLabel) {
    const rows = ['День', 'Ніч'].map(time => {
      const values = MARKS.filter(mark => mark.time === time).map(mark => list.filter(marks => marks[mark.key]).length);
      return { key: time, label: time, values, valueTexts: values.map(value => num(value)), totalText: num(sum(values, value => value)) };
    });
    const cols = colLabels.map(label => ({ key: label, label }));
    const colTotals = cols.map((col, i) => num(sum(rows, row => row.values[i])));
    return { kind: 'pivot', rowLabel: 'Час доби', colLabel: 'Метеоумови', valueLabel, cols, rows, colTotals, max: Math.max(...rows.map(row => Math.max(...row.values))) };
  }
  function axisRange(env, dates) {
    if (env.period.mode !== 'all') return { from: env.period.from, to: env.period.to };
    const sorted = dates.slice().sort();
    return { from: sorted[0], to: sorted[sorted.length - 1] };
  }
  function dueStatus(due) {
    const days = diffDays(due, today);
    if (days < 0) return { tone: 'bad', statusLabel: 'Прострочено' };
    if (days <= SOON_DAYS) return { tone: 'warn', statusLabel: 'Скоро' };
    return { tone: 'good', statusLabel: 'Дійсна' };
  }
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

  const BUILD = {};

  BUILD['kpi-files'] = env => {
    const files = filesReport(env.state);
    const writable = files.filter(file => file.stateKey === 'write').length;
    const unread = files.filter(file => file.stateKey === 'doc97' || file.stateKey === 'error').length;
    return ok(kpi(env, {
      icon: 'table', label: 'Таблиці', sub: 'У теці репозиторію', valueText: num(files.length), tone: 'accent',
      note: `Для внесення даних: ${num(writable)}${unread ? `${DOT}не прочитано: ${num(unread)}` : ''}`, noteTone: unread ? 'warn' : null,
    }));
  };
  BUILD['kpi-people'] = env => {
    if (!env.c.people.length && !env.c.f21Only.length) return noPeople(env);
    const people = peopleOf(env);
    const alone = f21OnlyOf(env);
    const records = sum(people, p => recordsOf(env.c, p)) + alone.length;
    const several = people.filter(p => recordsOf(env.c, p) >= 2).length;
    // Розділи рахуються так само, як рядки блоку «Записи і наліт за розділами»: підрозділи, де є посади чи особи.
    const positions = positionsOf(env);
    const sections = SUBUNITS.filter(subunit => positions.some(pos => pos.subunit === subunit.name) || people.some(p => p.subunit === subunit.name)).length;
    const result = ok(kpi(env, {
      icon: 'people', label: 'Льотний склад', sub: 'Без дублів між формами', valueText: num(people.length + alone.length), tone: 'accent',
      note: `Записів про осіб: ${num(records)}${DOT}у кількох формах: ${num(several)}${DOT}розділів: ${num(sections)}`,
    }));
    return gapped(result, alone.length ? `Лише у Ф-21, без пари в Д-02: ${count(alone.length, RECORDS)}. Їх пораховано як окремих осіб без посади.` : null);
  };
  BUILD['kpi-staffing'] = env => {
    const positions = positionsOf(env);
    if (!positions.length) return noPositions(env, 'За цим фільтром посад немає.');
    const taken = positions.filter(pos => pos.personId).length;
    const vacant = positions.length - taken;
    return ok(kpi(env, {
      icon: 'vacant', label: 'Укомплектованість', sub: 'Зайняті посади', valueText: percentKpi(taken / positions.length),
      tone: vacant ? 'warn' : 'good', statusTone: true, ring: taken / positions.length,
      chip: vacant ? { text: `вакант ${num(vacant)}`, tone: 'warn', pick: pickOf('vacant', 'vacant') } : { text: 'вакант 0', tone: 'good' },
      note: `Зайнято ${num(taken)} з ${count(positions.length, OF_POSITIONS)}`,
    }));
  };
  BUILD['kpi-marks'] = env => {
    const people = withRole(env.c, peopleOf(env), 'combatMarks');
    if (!people.length) return noPeople(env);
    const cells = people.length * MARKS.length;
    const filled = sum(people, p => MARKS.filter(mark => p.combat[mark.key]).length);
    return ok(kpi(env, {
      icon: 'check', label: 'Готовність', sub: 'Заповнені позначки «+»', valueText: percentKpi(filled / cells), tone: 'good',
      ring: filled / cells, note: `${num(filled)} з ${num(cells)} клітинок`,
    }));
  };
  BUILD['kpi-hours'] = env => {
    if (!env.c.people.length) return noPeople(env);
    const people = withRole(env.c, peopleOf(env), 'hoursTotal');
    const total = sum(people, p => p.hoursTotal);
    return ok(kpi(env, {
      icon: 'plane', label: 'Наліт', sub: 'Загальний наліт осіб, год', valueText: hoursKpi(total), tone: 'accent',
      note: `Осіб: ${num(people.length)}${people.length ? `${DOT}у середньому ${hours(total / people.length)}` : ''}`,
    }));
  };
  BUILD['kpi-fuel'] = env => {
    const rows = fuelOf(env);
    if (FUEL_SNAPSHOT) {
      if (!rows.length) return noFuel(env);
      const left = rows.filter(row => isNum(row.left));
      return gapped(ok(kpi(env, {
        icon: 'fuel', label: 'Пальне', sub: `Залишок за ПММ, ${fuelYear(rows)}`, valueText: tons(sum(left, row => row.left)), tone: 'warn',
        note: `Рядків із залишком: ${num(left.length)} з ${num(rows.length)}`,
      })), MSG.fuelMonthly);
    }
    if (!rows.length) return noFuel(env);
    const list = months(rows);
    const latest = rows.filter(row => row.month === list[list.length - 1]);
    const leftOf = month => round1(sum(rows.filter(row => row.month === month), row => n0(row.left)));
    const withLeft = latest.filter(row => isNum(row.left));
    const stamp = latest.map(row => row.date).filter(isIso).sort().pop();
    return ok(kpi(env, {
      icon: 'fuel', label: 'Пальне', sub: 'Залишок за ПММ', valueText: tons(sum(withLeft, row => row.left)), tone: 'warn',
      note: `Записів з залишком: ${num(withLeft.length)}${DOT}станом на ${date(stamp)}`,
      bars: list.map(month => ({ label: monthShort(month), value: leftOf(month), valueText: tons(leftOf(month)) })),
    }));
  };
  BUILD['kpi-medical'] = env => {
    if (!env.c.people.length) return noPeople(env);
    const people = peopleOf(env).filter(p => medOf(env.c, p));
    const expired = people.filter(p => MEDICAL.get(p.id).status === 'expired').length;
    const soon = people.filter(p => MEDICAL.get(p.id).status === 'soon').length;
    return ok(kpi(env, {
      icon: 'medical', label: 'ЛЛК', sub: 'ВЛК — 12 міс., ПМО — 6 міс.', valueText: num(expired),
      tone: expired ? 'bad' : soon ? 'warn' : 'good', statusTone: true,
      note: `Спливає за 30 днів: ${num(soon)}${DOT}осіб з датою: ${num(people.length)}`,
      chip: soon ? { text: `скоро ${num(soon)}`, tone: 'warn', pick: pickOf('medicalStatus', 'soon') } : null,
      pick: expired ? pickOf('medicalStatus', 'expired') : null,
    }));
  };
  // Розбіжності між Д-02 і Ф-21 рахуються лише там, де обидві таблиці мають відповідну графу.
  function conflictsOf(c, ids) {
    const record = new Map(F21.map(item => [item.id, item]));
    return arr(dataset?.links?.conflicts).filter(item => {
      const person = PERSON_BY_ID.get(item.personId);
      const f21 = record.get(item.recordId);
      return person && f21 && ids.has(item.personId) && c.has(f21.table, item.kind) && c.has(person.table, item.kind);
    });
  }
  /** Числа картки «Зв’язки»: особи (з фільтрами дашборда), ті, що в кількох таблицях, і розбіжності Д-02 ↔ Ф-21. */
  function linksNumbers(env) {
    const people = peopleOf(env);
    const ids = new Set(people.map(p => p.id));
    return { people, linked: people.filter(p => recordsOf(env.c, p) >= 2), conflicts: conflictsOf(env.c, ids) };
  }
  BUILD['kpi-links'] = env => {
    if (!env.c.people.length) return noPeople(env);
    const { people, linked, conflicts } = linksNumbers(env);
    return ok(kpi(env, {
      icon: 'link', label: 'Зв’язки', sub: 'Особи в кількох таблицях', valueText: num(linked.length),
      tone: conflicts.length ? 'warn' : 'good', statusTone: true, noteTone: conflicts.length ? 'warn' : null,
      note: `розбіжностей ${num(conflicts.length)}${DOT}з ${count(people.length, OF_PERSONS)}`,
    }));
  };
  BUILD['ac-types'] = env => {
    const people = withRole(env.c, peopleOf(env), 'acType');
    const byType = new Map();
    for (const p of people) {
      for (const item of p.hoursByType) {
        const entry = byType.get(item.type) ?? { type: item.type, persons: 0, total: 0 };
        entry.persons += 1;
        entry.total += n0(item.hours);
        byType.set(item.type, entry);
      }
    }
    const types = [...byType.values()].sort((a, b) => b.persons - a.persons || b.total - a.total);
    if (!types.length) return noPeople(env);
    return ok({
      kind: 'tiles',
      total: { valueText: num(types.length), label: plural(types.length, ['тип ПС', 'типи ПС', 'типів ПС']), sub: `Осіб із нальотом за типами: ${num(people.length)}` },
      tiles: types.map(item => ({ key: item.type, label: item.type, valueText: count(item.persons, PERSONS), sub: `наліт ${hoursSum(item.total)}`, pick: pickOf('acType', item.type) })),
    });
  };
  BUILD.sections = env => {
    const positions = positionsOf(env);
    const rows = SUBUNITS.map(subunit => {
      const own = positions.filter(pos => pos.subunit === subunit.name);
      const people = own.filter(pos => pos.personId).map(pos => PERSON_BY_ID.get(pos.personId)).filter(Boolean);
      const total = sum(withRole(env.c, people, 'hoursTotal'), p => p.hoursTotal);
      return { key: subunit.name, label: subunit.name, values: [people.length, own.length - people.length], size: own.length,
        totalText: count(own.length, RECORDS), extraText: `наліт ${hoursSum(total)}`, pick: pickOf('unit', subunit.name) };
    }).filter(row => row.size > 0).map(({ size, ...row }) => row);
    if (!rows.length) return noPositions(env, 'За цим фільтром посад немає.');
    return ok({ kind: 'stacked', dimLabel: 'Підрозділ', parts: [{ key: 'taken', label: 'Зайнято', tone: 'accent' }, { key: 'vacant', label: 'Вакантно', tone: 'warn' }], rows });
  };
  BUILD.staffing = env => {
    const positions = positionsOf(env);
    const vacant = positions.filter(pos => !pos.personId);
    const sub = `Вакантні посади${DOT}зайнято ${num(positions.length - vacant.length)} з ${num(positions.length)}`;
    if (!positions.length) return noPositions(env, 'За цим фільтром посад немає.', sub);
    if (!vacant.length) return none(MSG.noVacancies, sub);
    const items = SUBUNITS.map(subunit => ({ key: subunit.name, label: subunit.name, value: vacant.filter(pos => pos.subunit === subunit.name).length, pick: pickOf('unit', subunit.name) }));
    return ok(shareView(items, vacant.length, plural(vacant.length, ['вакантна посада', 'вакантні посади', 'вакантних посад'])), sub);
  };
  BUILD.klass = env => {
    const people = withRole(env.c, peopleOf(env), 'klass').filter(p => KLASSES.includes(p.klass));
    if (!people.length) return noPeople(env);
    // Класи впорядковано (снайпер → без класу): одна шкала за порядком, не різні кольори.
    const items = KLASSES.map((name, step) => ({ key: name, label: name, step, value: people.filter(p => p.klass === name).length, pick: pickOf('klass', name) }));
    return ok({ ...shareView(items, people.length, plural(people.length, PERSONS)), ordinal: true });
  };
  BUILD.ranks = env => {
    const people = withRole(env.c, peopleOf(env), 'rank');
    const names = unique(people.map(p => p.rank));
    const order = name => { const at = RANK_CODES.indexOf(name); return at < 0 ? -1 : at; };
    const rows = names.map(name => ({ name, order: order(name), value: people.filter(p => p.rank === name).length }))
      .filter(row => row.value > 0).sort((a, b) => b.value - a.value || b.order - a.order || a.name.localeCompare(b.name, 'uk'))
      .map(row => ({ key: row.name, label: row.name, value: row.value, valueText: num(row.value), pick: pickOf('rank', row.name) }));
    if (!rows.length) return noPeople(env);
    return ok({ kind: 'bars', dimLabel: 'Звання', measureLabel: 'Осіб', rows });
  };
  BUILD.marks = env => {
    const people = withRole(env.c, peopleOf(env), 'combatMarks');
    if (!people.length) return noPeople(env);
    const condition = { ПМУ: 'ПМУ', СМУ: 'СМУ', ВМП: 'мінімум' };
    const rows = MARKS.map(mark => {
      const value = people.filter(p => p.combat[mark.key]).length;
      return { key: mark.key, label: mark.time + DOT + condition[mark.cond], value, valueText: `${num(value)} з ${num(people.length)}` };
    });
    return ok({ kind: 'bars', dimLabel: 'Вид підготовки', measureLabel: 'Позначок «+»', rows });
  };
  // Ключ смуги пального: частина й місце; повтор (дві книги ПММ) отримує номер.
  function fuelKeys(rows) {
    const seen = new Map();
    return rows.map(row => {
      const base = `${row.unitCode ?? ''}|${row.location ?? ''}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return n === 1 ? base : `${base}#${n}`;
    });
  }
  BUILD['fuel-left'] = env => {
    const rows = fuelOf(env);
    if (FUEL_SNAPSHOT) {
      if (!rows.length) return noFuel(env);
      const left = rows.filter(row => isNum(row.left)).sort((a, b) => b.left - a.left);
      if (!left.length) return none('Бракує: залишку пального — у графі залишку немає чисел.');
      const without = rows.length - left.length;
      const keys = fuelKeys(left);
      return gapped(ok({
        kind: 'bars', dimLabel: 'Частина', measureLabel: 'Залишок, т',
        rows: left.map((row, i) => ({ key: keys[i], label: pairLabel(row), value: Math.max(0, row.left), valueText: tons(row.left) })),
      }, `За ПММ${DOT}підсумок за ${fuelYear(rows)}`), without ? `Без залишку в книзі: ${count(without, ['рядок', 'рядки', 'рядків'])} ПММ; їх не показано.` : null);
    }
    if (!rows.length) return none(fuelEmptyText(env), 'За записом ПММ');
    const list = months(rows);
    const latest = rows.filter(row => row.month === list[list.length - 1] && isNum(row.left)).sort((a, b) => b.left - a.left);
    if (!latest.length) return none('Бракує: залишку пального — у графі залишку немає чисел.', 'За записом ПММ');
    const keys = fuelKeys(latest);
    const stamp = latest.map(row => row.date).filter(isIso).sort().pop();
    return ok({
      kind: 'bars', dimLabel: 'Частина', measureLabel: 'Залишок, т',
      rows: latest.map((row, i) => ({ key: keys[i], label: pairLabel(row), value: Math.max(0, row.left), valueText: tons(row.left) })),
    }, `За записом ПММ${DOT}станом на ${date(stamp)}`);
  };
  function fuelSeries(rows, keys) {
    const list = months(rows);
    const labels = { received: 'Отримано', used: 'Використано', left: 'Залишок' };
    return {
      list,
      series: keys.map(key => {
        const values = list.map(month => round1(sum(rows.filter(row => row.month === month), row => n0(row[key]))));
        return { key, label: labels[key], values, valueTexts: values.map(tons) };
      }),
    };
  }
  BUILD['fuel-flow'] = env => {
    const rows = fuelOf(env);
    if (FUEL_SNAPSHOT) {
      if (!rows.length) return noFuel(env);
      // Рядок, де є «Отримано», але немає ні витрати, ні залишку, — незавершений: у суму він не йде, смужка його називає.
      const partial = rows.filter(row => isNum(row.received) && !isNum(row.used) && !isNum(row.left));
      const full = rows.filter(row => !partial.includes(row));
      const codes = unique(full.map(row => row.unitCode ?? ''));
      const series = [['received', 'Отримано'], ['used', 'Використано']].map(([key, label]) => {
        const values = codes.map(code => round1(sum(full.filter(row => (row.unitCode ?? '') === code), row => n0(row[key]))));
        return { key, label, values, valueTexts: values.map(tons) };
      });
      const skipped = partial.length ? `Не враховано ${count(partial.length, ['рядок', 'рядки', 'рядків'])} ПММ без витрати й залишку: `
        + `${partial.map(row => `${row.unitCode ? unitText(row.unitCode) : textOr(row.key)}, рядок ${row.row} (отримано ${tons(row.received)})`).join('; ')}.` : null;
      if (!codes.length) return none(skipped ?? MSG.noSuchRows);
      return gapped(ok({
        kind: 'columns', dimLabel: 'Військова частина', measureLabel: 'Пальне, т',
        categories: codes.map(code => ({ key: code || '—', label: code ? unitText(code) : '—', longLabel: code ? unitText(code) : '—' })), series,
      }, `Пальне за ПММ${DOT}підсумок за ${fuelYear(rows)}`), [skipped, MSG.fuelMonthly].filter(Boolean).join(' '));
    }
    if (!rows.length) return none(fuelEmptyText(env), 'Пальне за записом ПММ');
    const data = fuelSeries(rows, ['received', 'used']);
    return ok({
      kind: 'columns', dimLabel: 'Місяць', measureLabel: 'Пальне, т',
      categories: data.list.map(month => ({ key: month, label: monthShort(month), longLabel: monthLong(month) })), series: data.series,
    }, 'Пальне за записом ПММ');
  };
  BUILD.attention = env => {
    const sub = 'ЛЛК: понад 12 міс. від дати в графі або спливає за 30 днів';
    const listed = peopleOf(env);
    const people = listed.filter(p => { const med = medOf(env.c, p); return med && (med.status === 'expired' || med.status === 'soon'); })
      .sort((a, b) => MEDICAL.get(a.id).llkDays - MEDICAL.get(b.id).llkDays);
    // Без дати ЛЛК (графа порожня або дата не читається) строк не перевірити: такі особи теж потребують уваги.
    const medicalColumn = p => (env.c.columns.find(col => col.table === p.table && col.role === 'medicalDate') ?? null);
    const unknown = listed.filter(p => env.c.has(p.table, 'medicalDate') && !MEDICAL.get(p.id));
    if (!people.length && !unknown.length) return none(MSG.noAttention, sub);
    const where = p => [p.subunit, p.title].filter(Boolean).join(DOT) || '—';
    const rows = unknown.map(p => {
      const column = medicalColumn(p);
      const unreadable = Boolean(column) && PROBLEMS.has(problemKey(p.table, p.row, column.id));
      return unreadable
        ? { primary: textOr(p.short, p.name), secondary: where(p), chip: { text: 'Дата ЛЛК не читається', tone: 'bad' } }
        : { primary: textOr(p.short, p.name), secondary: where(p), dateText: 'графа порожня', chip: { text: 'ЛЛК немає', tone: 'bad' } };
    }).concat(people.map(p => {
      const med = MEDICAL.get(p.id);
      return { primary: textOr(p.short, p.name), secondary: where(p), dateText: `до ${date(med.llkDue)}`,
        chip: med.status === 'expired' ? { text: 'Прострочено', tone: 'bad' } : { text: 'Скоро', tone: 'warn' } };
    }));
    return ok(listView(rows, LIST_LIMIT), sub);
  };
  BUILD['files-state'] = env => {
    const files = filesReport(env.state);
    if (!files.length) return none(MSG.noSuchRows, 'Що EasyWAR прочитав у теці');
    return ok({
      kind: 'list',
      rows: files.map(file => ({ primary: file.name, secondary: file.summary, chip: { text: file.state, tone: file.tone } })),
    }, 'Що EasyWAR прочитав у теці');
  };
  BUILD.journal = env => {
    const sub = 'Останні внесення через EasyWAR';
    const kindOf = new Map(env.c.tables.map(table => [table.id, table.kind]));
    const events = JOURNAL.filter(item => isIso(item.date) && between(item.date, env.period.from, env.period.to))
      .slice().sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
    // «Ще не було» — лише коли журнал порожній; записи поза періодом (і поза «Весь доступний період») — «за цей період».
    if (!events.length) return none(env.period.mode === 'all' && !JOURNAL.length ? MSG.noJournal : MSG.noJournalPeriod, sub);
    const rows = events.map(item => ({
      primary: kindOf.get(item.table) === 'fuel' && /^[А-ЯA-Z]\d{3,4}(?![\d])/u.test(item.key) ? `в/ч ${item.key}` : textOr(item.key),
      secondary: [item.fileName, item.sheet].filter(Boolean).concat([`клітинок ${num(item.cells)}`]).join(DOT),
      dateText: dateTime(item.time),
    }));
    return ok(listView(rows, LIST_LIMIT), sub);
  };
  BUILD.records = env => {
    const c = env.c;
    const positions = POSITIONS.filter(pos => c.has(pos.table, 'person') && env.applied.every(filter => matchPosition(c, pos, filter)));
    if (!positions.length) return noPositions(env, 'За цим фільтром записів немає.');
    const cell = (person, role, format) => { const value = person ? val(c, person, role) : null; return value == null ? '—' : format(value); };
    const rows = positions.slice(0, TABLE_LIMIT).map((pos, i) => {
      const person = pos.personId ? PERSON_BY_ID.get(pos.personId) : null;
      const med = person ? medOf(c, person) : null;
      const row = {
        num: String(i + 1), unit: textOr(pos.subunit), position: c.has(pos.table, 'position') ? textOr(pos.title) : '—',
        rank: cell(person, 'rank', String), name: person ? textOr(person.name) : 'вакант', klass: cell(person, 'klass', String),
        hours: cell(person, 'hoursTotal', hours), hoursYear: cell(person, 'hoursYear', hours),
        llk: med ? date(med.passed) : '—', status: med ? med.chip.text : '—', statusTone: med ? med.chip.tone : null,
      };
      if (!person) row.tone = 'neutral';
      else if (med && med.status === 'expired') row.tone = 'bad';
      else if (med && med.status !== 'ok') row.tone = 'warn';
      return row;
    });
    return ok({
      kind: 'table',
      columns: [
        // П.І.Б. іде одразу після №, як «ПІБ / запис» першим стовпцем у «Базі даних» easyBASE.
        { key: 'num', label: '№', align: 'right' }, { key: 'name', label: 'П.І.Б.' }, { key: 'rank', label: 'Звання' },
        { key: 'position', label: 'Посада' }, { key: 'unit', label: 'Підрозділ' }, { key: 'klass', label: 'Клас' },
        { key: 'hours', label: 'Загальний наліт', align: 'right' }, { key: 'hoursYear', label: roleLabelOf(years, 'hoursYear'), align: 'right' },
        { key: 'llk', label: 'ЛЛК' }, { key: 'status', label: 'Стан ЛЛК', chipTone: 'statusTone' },
      ],
      rows, shownText: `Показано ${num(rows.length)} з ${num(positions.length)}`,
    });
  };

  /* --- нові модулі з тих самих таблиць --- */
  BUILD.age = env => {
    const people = withRole(env.c, peopleOf(env), 'birthDate');
    if (!people.length) return noPeople(env);
    const ageOf = p => ageOn(p.birthDate, today);
    const young = people.filter(p => ageOf(p) < 18).length;
    const view = histogramView(people.map(ageOf), 5, 'Осіб', 'років', YEARS);
    if (young && young < people.length) {
      // Середнє й медіана — без неможливого віку; на гістограмі він лишається окремим стовпчиком.
      const fair = histogramView(people.filter(p => ageOf(p) >= 18).map(ageOf), 5, 'Осіб', 'років', YEARS);
      view.meanText = fair.meanText;
      view.medianText = fair.medianText;
    }
    return gapped(ok(view),
      young ? `Вік менше 18 років: ${count(young, PERSONS)} — імовірна помилка в даті народження (див. «Перевірка заповнення»); у середньому й медіані не враховано.` : null);
  };
  BUILD.service = env => {
    const people = withRole(env.c, peopleOf(env), 'serviceYears');
    return people.length ? ok(histogramView(people.map(p => p.serviceYears), 5, 'Осіб', 'років', YEARS)) : noPeople(env);
  };
  BUILD['hours-year'] = env => {
    if (!env.c.people.length) return noPeople(env);
    const current = withRole(env.c, peopleOf(env), 'hoursYear');
    const people = withRole(env.c, current, 'hoursYearPrev');
    const now = sum(people, p => p.hoursYear);
    const before = sum(people, p => p.hoursYearPrev);
    const change = before ? (now - before) / before : 0;
    const gap = people.length < current.length ? `Наліт за ${PREV} рік є лише в ${num(people.length)} з ${count(current.length, OF_PERSONS)}`
      + ` з нальотом за ${YEAR}: зміну пораховано тільки для них.` : null;
    if (gap) {
      const all = sum(current, p => p.hoursYear);
      return gapped(ok(kpi(env, {
        icon: 'calendar', label: 'Наліт за рік', sub: `${YEAR} рік, усі особи (${num(current.length)})`, valueText: hoursSum(all), tone: 'accent',
        delta: { text: signedPercent(change), dir: dirOf(change), label: `ті самі ${count(people.length, PERSONS)} проти ${PREV} року` },
        note: `Ті самі ${count(people.length, PERSONS)}: ${hoursSum(before)} → ${hoursSum(now)}`,
      })), gap);
    }
    return ok(kpi(env, {
      icon: 'calendar', label: 'Наліт за рік', sub: `${YEAR} рік, усі особи разом`, valueText: hoursSum(now), tone: 'accent',
      delta: { text: signedPercent(change), dir: dirOf(change), label: `проти ${PREV} року` },
      note: `${PREV} рік: ${hoursSum(before)}`,
    }));
  };
  BUILD.parachute = env => {
    const people = withRole(env.c, peopleOf(env), 'parachuteDate');
    if (!people.length) return noPeople(env);
    const jumped = people.filter(p => isIso(p.parachute));
    const inside = jumped.filter(p => between(p.parachute, env.period.from, env.period.to));
    const items = unique(inside.map(p => p.parachute.slice(0, 4))).sort().reverse().map(year => ({
      key: `y${year}`, label: `За період, ${year} рік`, value: inside.filter(p => p.parachute.slice(0, 4) === year).length,
    }));
    items.push({ key: 'outside', label: 'Поза періодом', value: jumped.length - inside.length, tone: 'neutral' });
    items.push({ key: 'exempt', label: 'Звільнені від стрибків', value: people.length - jumped.length, tone: 'neutral' });
    return ok(shareView(items, people.length, plural(people.length, PERSONS)));
  };
  BUILD.meteo = env => {
    const all = f21Of(env).filter(record => env.c.has(record.table, 'meteoLevel'));
    const records = all.filter(record => record.meteo);
    if (!all.length) return none('За цим фільтром осіб у Ф-21 немає.');
    if (!records.length) return none('Бракує: допусків за метеоумовами — у Ф-21 ці графи порожні.');
    const own = F21.filter(record => env.c.has(record.table, 'meteoLevel') && env.c.has(record.table, 'person'));
    const sheets = unique(own.map(record => record.sheet));
    const filled = unique(own.filter(record => record.meteo).map(record => record.sheet));
    const gap = records.length < all.length ? `Графи метеоумов заповнено лише в ${num(records.length)} з ${count(all.length, RECORDS)} Ф-21`
      + (filled.length < sheets.length ? ` (аркуші: ${filled.map(quote).join(', ')})` : '') + '; решту не враховано.'
      + (records.some(record => isObject(record.meteoMonths) && Object.keys(record.meteoMonths).length) ? ' У графах — місяць отримання допуску; він рахується як допуск.' : '') : null;
    return gapped(ok(marksPivot(records.map(record => record.meteo), ['ПМУ', 'СМУ', 'ВМП'], 'Допусків'),
      `Ф-21: ${count(records.length, PERSONS)}${DOT}допуски за метеоумовами`), gap);
  };
  BUILD['klass-unit'] = env => {
    const people = withRole(env.c, peopleOf(env), 'klass').filter(p => env.c.has(p.table, 'unit'));
    if (!people.length) return noPeople(env);
    const cols = KLASSES.map(name => ({ key: name, label: name, pick: pickOf('klass', name) }));
    const rows = SUBUNITS.map(subunit => {
      const own = people.filter(p => p.subunit === subunit.name);
      const values = cols.map(col => own.filter(p => p.klass === col.key).length);
      return { key: subunit.name, label: subunit.name, values, valueTexts: values.map(value => num(value)), totalText: num(own.length), size: own.length, pick: pickOf('unit', subunit.name) };
    }).filter(row => row.size > 0).map(({ size, ...row }) => row);
    if (!rows.length) return noPeople(env);
    return ok({
      kind: 'pivot', rowLabel: 'Підрозділ', colLabel: 'Клас', valueLabel: 'Осіб', cols, rows,
      colTotals: cols.map((col, i) => num(sum(rows, row => row.values[i]))),
      max: Math.max(...rows.map(row => Math.max(...row.values))),
    });
  };
  BUILD['hours-unit'] = env => {
    const current = withRole(env.c, peopleOf(env), 'hoursYear').filter(p => env.c.has(p.table, 'unit'));
    const people = withRole(env.c, current, 'hoursYearPrev');
    const units = SUBUNITS.filter(subunit => current.some(p => p.subunit === subunit.name));
    if (!units.length || !people.length) return noPeople(env);
    const lost = units.filter(subunit => !people.some(p => p.subunit === subunit.name));
    // Стовпчик року — усі особи з нальотом за рік; стовпчик попереднього року — ті, в кого є його графа.
    const gap = people.length < current.length ? `Стовпчики ${YEAR} року — усі ${count(current.length, PERSONS)}; наліт за ${PREV} рік є лише в ${num(people.length)} з них`
      + (lost.length ? `. Графи ${PREV} року немає в ${lost.map(subunit => quote(subunit.name)).join(', ')}: там лише стовпчик ${YEAR} року` : '') + '.' : null;
    const series = [[`y${PREV}`, `${PREV} рік`, p => n0(p.hoursYearPrev), people, true], [`y${YEAR}`, `${YEAR} рік`, p => n0(p.hoursYear), current, false]]
      .map(([key, label, value, list, previous]) => {
        const values = units.map(subunit => (previous && lost.includes(subunit) ? null : sum(list.filter(p => p.subunit === subunit.name), value)));
        return { key, label, values, valueTexts: values.map(item => (item == null ? `${PREV}: немає графи` : hoursSum(item))) };
      });
    return gapped(ok({
      kind: 'columns', dimLabel: 'Підрозділ', measureLabel: 'Наліт, год',
      categories: units.map(subunit => ({ key: subunit.name, label: textOr(subunit.short, subunit.name), shortLabel: textOr(subunit.tiny, subunit.short, subunit.name),
        longLabel: subunit.name, pick: pickOf('unit', subunit.name) })),
      series,
    }), gap);
  };
  const PLAN_SUSPECT = 3; // факт більший за план утричі й більше — план під підозрою
  BUILD['plan-fact'] = env => {
    const all = f21Of(env);
    // План рахується лише там, де він є: рядок без плану не додає нальоту до факту.
    const hasPlan = record => isNum(record.planHours) && env.c.has(record.table, 'planHours');
    const fact = record => (env.c.has(record.table, 'hoursYear') ? n0(record.hoursYear) : 0);
    const records = all.filter(hasPlan);
    const rows = SUBUNITS.map(subunit => {
      const own = records.filter(record => (record.subunit || record.sheet) === subunit.name);
      const value = sum(own, fact);
      const max = sum(own, record => record.planHours);
      return { key: subunit.name, label: subunit.name, value, max, valueText: hoursSum(value), maxText: hoursSum(max),
        shareText: percent(max ? value / max : 0), tone: max && value > max * PLAN_SUSPECT ? 'warn' : value >= max ? 'good' : 'accent', size: own.length, pick: pickOf('unit', subunit.name) };
    }).filter(row => row.size > 0 && row.max > 0).map(({ size, ...row }) => row);
    if (!all.length) return none('За цим фільтром осіб у Ф-21 немає.');
    if (!rows.length) return none(`Бракує: плану нальоту на ${YEAR} рік — у Ф-21 його немає.`);
    const own = F21.filter(record => env.c.has(record.table, 'person'));
    const planned = unique(own.filter(hasPlan).map(record => record.sheet));
    const sheets = unique(own.map(record => record.sheet));
    const planTotal = sum(rows, row => row.max);
    const factTotal = sum(rows, row => row.value);
    // План, у кілька разів менший за факт, — найімовірніше описка в плані, а не перевиконання (див. «Перевірка заповнення»).
    const over = rows.filter(row => row.max && row.value > row.max * PLAN_SUSPECT);
    const suspect = planTotal && factTotal > planTotal * PLAN_SUSPECT && over.length
      ? `План менший за факт: ${over.map(row => `${subShort(row.key)} — у ${count(Math.round(row.value / row.max), ['раз', 'рази', 'разів'])}`).join(', ')}`
        + '. Схоже на помилку в плані (див. «Перевірка заповнення»).' : null;
    const parts = [records.length < all.length ? `План на ${YEAR} рік є лише в аркуші${planned.length > 1 ? 'ах ' : ' '}${planned.map(quote).join(', ')}`
      + ` з ${num(sheets.length)}; ${count(all.length - records.length, RECORDS)} без плану не враховано.` : null, suspect].filter(Boolean);
    return gapped(ok({ kind: 'meters', measureLabel: `Наліт за ${YEAR} рік проти плану, год`, rows }, `Ф-21: ${count(records.length, PERSONS)} із планом на рік`),
      parts.length ? parts.join(' ') : null);
  };
  BUILD['medical-timeline'] = env => {
    const items = [];
    const people = peopleOf(env);
    for (const p of people) {
      const med = medOf(env.c, p);
      if (!med) continue;
      const pick = pickOf('medicalStatus', med.status);
      const place = textOr(subShort(p.subunit), p.title);
      const label = textOr(p.short, p.name);
      if (dueIn(med.llkDue, env.period)) {
        items.push({ key: `${p.id}:llk`, label, sub: `ЛЛК до ${date(med.llkDue)}${DOT}${place}`, date: med.llkDue, ...dueStatus(med.llkDue), pick });
      }
      if (med.pmoDays >= 0 && dueIn(med.pmoDue, env.period)) {
        const soon = med.pmoDays <= SOON_DAYS;
        items.push({ key: `${p.id}:pmo`, label, sub: `ПМО до ${date(med.pmoDue)}${DOT}${place}`, date: med.pmoDue,
          tone: soon ? 'warn' : 'neutral', statusLabel: soon ? 'Скоро' : 'За планом', pick });
      }
    }
    if (!items.length) return none(MSG.noEvents);
    items.sort(byDate);
    const axis = axisRange(env, items.map(item => item.date));
    // ПМО, строк якого в цьому вікні вже минув: у таблиці немає відмітки про проходження, тож на шкалі його не показано.
    const pastPmo = people.filter(p => { const med = medOf(env.c, p); return med && med.pmoDays < 0 && dueIn(med.pmoDue, env.period); }).length;
    return gapped(ok({ kind: 'timeline', from: axis.from, to: axis.to, today, items }, `Подій за період: ${num(items.length)}`),
      pastPmo ? `Лише майбутні ПМО: ${count(pastPmo, ['дата', 'дати', 'дат'])} ПМО в цьому вікні вже минули, а відмітки про проходження в таблиці немає, тож на шкалі їх не показано.` : null);
  };
  BUILD['leave-calendar'] = env => {
    const listed = withRole(env.c, peopleOf(env), 'leaveDate');
    if (!listed.length) return noPeople(env);
    const people = listed.filter(p => LEAVE_END.get(p.id));
    if (!people.length) return none(MSG.leaveDays);
    let from = env.period.from;
    let to = env.period.to;
    if (env.period.mode === 'all' || diffDays(to, from) > 400) {
      const starts = people.map(p => p.leave.start).sort();
      const ends = people.map(p => LEAVE_END.get(p.id)).sort();
      if (starts[0] > from) from = starts[0];
      if (ends[ends.length - 1] < to) to = ends[ends.length - 1];
    }
    const byDay = new Map();
    for (const p of people) {
      const first = p.leave.start > from ? p.leave.start : from;
      const last = LEAVE_END.get(p.id) < to ? LEAVE_END.get(p.id) : to;
      for (let day = first; day <= last; day = addDays(day, 1)) byDay.set(day, [...(byDay.get(day) ?? []), textOr(p.short, p.name)]);
    }
    const days = [...byDay.keys()].sort().map(day => ({ date: day, count: byDay.get(day).length, items: byDay.get(day).slice().sort((a, b) => a.localeCompare(b, 'uk')) }));
    if (!days.length) return none('За цей період відпусток немає.');
    return ok({ kind: 'calendar', from, to, countLabel: 'осіб у відпустці', countForms: ['особа у відпустці', 'особи у відпустці', 'осіб у відпустці'], days });
  };
  BUILD['fuel-dynamics'] = env => {
    if (FUEL_SNAPSHOT) return none(MSG.fuelMonthly);
    const rows = fuelOf(env).filter(row => row.month);
    if (!rows.length) return noFuel(env);
    const data = fuelSeries(rows, ['received', 'used', 'left']);
    return ok({
      kind: 'line', measureLabel: 'Пальне, т', areaKey: 'left',
      points: data.list.map(month => ({ key: month, label: monthShort(month), longLabel: monthLong(month) })), series: data.series,
    });
  };
  BUILD.instructors = env => {
    const people = withRole(env.c, peopleOf(env), 'instructorMarks');
    if (!people.length) return none('За цим фільтром інструкторів немає.');
    return ok(marksPivot(people.map(p => p.instructor), ['ПМУ', 'СМУ', 'Мін'], 'Допусків'), `Осіб із допуском інструктора: ${num(people.length)}`);
  };
  // Запис Ф-21 особи, з якого береться допуск: у таблиці мають діяти і графа «П.І.Б.», і графи метеоумов.
  const meteoRecordOf = (c, p) => { const record = F21_BY_PERSON.get(p.id); return record && c.has(record.table, 'meteoLevel') && c.has(record.table, 'person') ? record : null; };
  function notReadyReason(c, p) {
    const med = medOf(c, p);
    if (med && med.status === 'expired') return { text: 'ЛЛК прострочено', tone: 'bad', kind: 'medical', dateText: `до ${date(med.llkDue)}` };
    const record = meteoRecordOf(c, p);
    if (record && record.meteo && !MARKS.some(mark => record.meteo[mark.key])) return { text: 'Без допуску', tone: 'warn', kind: 'clearance', dateText: null };
    const leave = val(c, p, 'leaveDate');
    const end = LEAVE_END.get(p.id);
    if (leave && end && leave.start <= today && end >= today) return { text: 'У відпустці', tone: 'warn', kind: 'leave', dateText: `до ${date(end)}` };
    return null;
  }
  BUILD['crew-ready'] = env => {
    const c = env.c;
    const people = peopleOf(env);
    if (!people.length) return noPeople(env);
    const out = people.map(p => ({ p, reason: notReadyReason(c, p) })).filter(item => item.reason);
    // Без дати ЛЛК (порожньо або не читається) готовність не перевірити: окремий рядок «Не перевірено», не «Готові».
    const unchecked = people.filter(p => c.has(p.table, 'medicalDate') && !MEDICAL.get(p.id) && out.every(item => item.p !== p));
    const order = { medical: 0, clearance: 1, leave: 2 };
    out.sort((a, b) => order[a.reason.kind] - order[b.reason.kind] || textOr(a.p.short).localeCompare(textOr(b.p.short), 'uk'));
    const of = kind => out.filter(item => item.reason.kind === kind).length;
    const unreadable = p => {
      const column = c.columns.find(col => col.table === p.table && col.role === 'medicalDate');
      return Boolean(column) && PROBLEMS.has(problemKey(p.table, p.row, column.id));
    };
    const rows = out.map(item => {
      const row = withPick({ primary: textOr(item.p.short, item.p.name), secondary: placeOf(item.p), chip: { text: item.reason.text, tone: item.reason.tone } }, 'unit', item.p.subunit);
      return item.reason.dateText ? { ...row, dateText: item.reason.dateText } : row;
    }).concat(unchecked.map(p => withPick({ primary: textOr(p.short, p.name), secondary: placeOf(p),
      chip: { text: unreadable(p) ? 'Дата ЛЛК не читається' : 'ЛЛК немає', tone: 'warn' } }, 'unit', p.subunit)));
    const view = {
      kind: 'stats',
      items: [
        { label: 'Готові сьогодні', valueText: num(people.length - out.length - unchecked.length), sub: `з ${count(people.length, OF_PERSONS)}`, tone: 'good' },
        { label: 'Не готові', valueText: num(out.length), sub: `ЛЛК ${num(of('medical'))}${DOT}без допуску ${num(of('clearance'))}${DOT}відпустка ${num(of('leave'))}`, tone: out.length ? 'warn' : 'good' },
      ].concat(unchecked.length ? [{ label: 'Не перевірено', valueText: num(unchecked.length), sub: 'немає дати ЛЛК', tone: 'warn' }] : []),
    };
    if (rows.length) view.rows = rows.slice(0, LIST_LIMIT);
    if (rows.length > LIST_LIMIT) view.moreText = more(rows.length - LIST_LIMIT);
    // Чого в таблицях немає, того модуль не вгадує: такі особи лічаться готовими, і смужка каже, що не перевірено.
    const gaps = [];
    const noDays = people.filter(p => val(c, p, 'leaveDate') && !LEAVE_END.get(p.id)).length;
    if (noDays) gaps.push(`тривалості відпусток (у ${count(noDays, OF_PERSONS)} лише дата)`);
    const meteoTables = F21.filter(record => c.has(record.table, 'meteoLevel') && c.has(record.table, 'person'));
    const noMeteo = meteoTables.length ? people.filter(p => F21_BY_PERSON.get(p.id) && !meteoRecordOf(c, p)?.meteo).length : 0;
    if (noMeteo) {
      gaps.push(`допусків за метеоумовами (графи заповнено лише в ${num(meteoTables.filter(record => record.meteo).length)} з ${count(meteoTables.length, RECORDS)} Ф-21; `
        + `серед осіб цього списку без них ${num(noMeteo)})`);
    }
    const noLlk = unchecked.length ? `ЛЛК немає або дата не читається в ${count(unchecked.length, OF_PERSONS)}: `
      + unchecked.map(p => `${textOr(p.fileName, p.table)}, ${quote(textOr(p.sheet))}, р. ${p.row}`).join('; ') + ' — їх показано як «Не перевірено».' : null;
    const text = [gaps.length ? `Бракує: ${gaps.join('; ')}. Відпустку й допуск для цих осіб не перевірено.` : null, noLlk].filter(Boolean).join(' ');
    return gapped(ok(view, `Стан на ${date(today)}`), text || null);
  };
  BUILD['unit-card'] = env => {
    const picked = env.applied.find(filter => filter.role === 'unit');
    const unit = picked ? picked.value : typeof env.settings.unit === 'string' ? env.settings.unit : '';
    const positions = positionsOf(env).filter(pos => pos.subunit === unit);
    if (!positions.length) return none(env.applied.length ? 'У цьому підрозділі за фільтром посад немає.' : 'Посад цього підрозділу в таблицях немає.', unit);
    const people = positions.filter(pos => pos.personId).map(pos => PERSON_BY_ID.get(pos.personId)).filter(Boolean);
    const flown = withRole(env.c, people, 'hoursTotal');
    const total = sum(flown, p => p.hoursTotal);
    const expired = people.filter(p => medOf(env.c, p)?.status === 'expired').length;
    const soon = people.filter(p => medOf(env.c, p)?.status === 'soon').length;
    return ok({
      kind: 'stats',
      items: [
        { label: 'Укомплектованість', valueText: percent(people.length / positions.length), sub: `${num(people.length)} з ${count(positions.length, OF_POSITIONS)}`, tone: 'accent' },
        { label: 'Наліт', valueText: hoursSum(total), sub: flown.length ? `у середньому ${hours(total / flown.length)}` : 'осіб немає', tone: 'accent' },
        { label: 'ЛЛК прострочено', valueText: num(expired), sub: `спливає за 30 днів: ${num(soon)}`, tone: expired ? 'bad' : soon ? 'warn' : 'good' },
      ],
    }, unit);
  };

  /* --- модулі з доданими стовпцями (рядки аркушів, що мають ці графи) --- */
  BUILD['hours-monthly'] = env => {
    const rows = moduleRowsOf(env, 'flights', 'flightDate')
      .filter(row => env.c.has(row.table, 'flightHours') && isNum(row.hours) && isIso(row.date) && between(row.date, env.period.from, env.period.to));
    if (!rows.length) return none('За цей період польотів у журналі немає.');
    const list = months(rows);
    const values = list.map(month => round1(sum(rows.filter(row => row.month === month), row => row.hours)));
    return ok({
      kind: 'line', measureLabel: 'Наліт, год',
      points: list.map(month => ({ key: month, label: monthShort(month), longLabel: monthLong(month) })),
      series: [{ key: 'hours', label: 'Наліт', values, valueTexts: values.map(hoursSum) }],
    }, 'За журналом польотів');
  };
  BUILD['fuel-norm'] = env => {
    const rows = fuelOf(env);
    if (!rows.length) return noFuel(env);
    // Норма частини й місця — перше число в новому стовпці (у книзі ПММ вона повторюється в кожному аркуші).
    const norms = new Map();
    for (const row of moduleRowsOf(env, 'fuelNorms', 'fuelNorm').filter(item => isNum(item.norm))) {
      const key = `${row.unitCode ?? ''}|${row.location ?? ''}`;
      if (!norms.has(key)) norms.set(key, row);
    }
    if (!norms.size) return none(MSG.noSuchRows);
    const bars = [...norms].map(([key, norm]) => {
      const own = rows.filter(row => (row.unitCode ?? null) === (norm.unitCode ?? null) && (row.location ?? null) === (norm.location ?? null));
      const flown = sum(own, row => n0(row.totalHours));
      const value = flown ? Math.round(sum(own, row => n0(row.used)) * 1000 / flown) : 0;
      return { key, label: pairLabel(norm), value, valueText: `${num(value)}${NBSP}кг/год${DOT}норма ${num(norm.norm)}`, size: own.length };
    }).filter(row => row.size > 0).map(({ size, ...row }) => row).sort((a, b) => b.value - a.value);
    if (!bars.length) return noFuel(env);
    return ok({ kind: 'bars', dimLabel: 'Частина', measureLabel: 'Витрата на годину нальоту, кг', rows: bars }, `За ПММ${DOT}норма з нового стовпця`);
  };
  const FLEET_TONES = Object.freeze({ Справний: 'good', 'Регламентні роботи': 'neutral', Ремонт: 'warn', 'Очікує ремонту': 'bad' });
  BUILD.fleet = env => {
    const fleet = moduleRowsOf(env, 'fleet', 'boardNumber');
    if (!fleet.length) return none(MSG.noSuchRows);
    const stateOf = row => (env.c.has(row.table, 'fleetState') && row.state ? row.state : 'Стан не вказано');
    // Стани з таблиці, яких немає серед чотирьох звичних, ідуть окремо після них, щоб частки давали 100 %.
    const names = unique([...Object.keys(FLEET_TONES), ...fleet.map(stateOf)]);
    const items = names.map(name => ({ key: name, label: name, value: fleet.filter(row => stateOf(row) === name).length, tone: FLEET_TONES[name] ?? 'neutral' }));
    return ok(shareView(items, fleet.length, plural(fleet.length, ['борт', 'борти', 'бортів'])), 'За таблицею техніки');
  };
  BUILD.checks = env => {
    const ids = new Set(peopleOf(env).map(p => p.id));
    const items = moduleRowsOf(env, 'checks', 'checkDate')
      .filter(row => ids.has(row.personId) && isIso(row.date) && isNum(row.months) && env.c.has(row.table, 'checkTerm'))
      .map(row => ({ row, due: addMonths(row.date, row.months) }))
      .filter(item => dueIn(item.due, env.period))
      .map(({ row, due }) => ({
        key: row.id, label: textOr(PERSON_BY_ID.get(row.personId)?.short, PERSON_BY_ID.get(row.personId)?.name),
        sub: `Перевірка ${date(row.date)}${DOT}строк ${num(row.months)} міс.`, date: due, ...dueStatus(due),
      }))
      .sort(byDate);
    if (!items.length) return none(MSG.noEvents);
    const axis = axisRange(env, items.map(item => item.date));
    return ok({ kind: 'timeline', from: axis.from, to: axis.to, today, items }, 'Строки перевірок техніки пілотування');
  };

  /* --- таблиця ГКП --- */
  BUILD['gkp-controls'] = env => {
    const rows = gkpOf(env);
    if (!rows.length) return none('За цим фільтром осіб у групі немає.');
    const dutyOf = row => (env.c.has(row.table, 'gkpDuty') && row.duty ? row.duty : 'Обов’язки не вказано');
    const controls = row => (env.c.has(row.table, 'gkpControls') ? n0(row.controls) : 0);
    const bars = unique(rows.map(dutyOf)).map(duty => {
      const value = sum(rows.filter(row => dutyOf(row) === duty), controls);
      return { key: duty, label: duty, value, valueText: num(value) };
    }).sort((a, b) => b.value - a.value);
    // Рік — із заголовка графи «Кількість керівництв <рік>» таблиць модуля; без року в заголовку рік не
    // вгадується (ні з «сьогодні», ні з інших таблиць) — про це каже смужка «Бракує».
    const tables = sourceTables(env.c, env.module);
    const gkpYears = gkpYearsOf(env.c.columns.filter(col => col.role === 'gkpControls'
      && carries({ role: col.role, personal: col.personal, excluded: col.excluded, state: col.roleState })), tables);
    const measureLabel = gkpYears.length ? `Керівництв ${gkpYearsText(gkpYears)}` : roleLabel('gkpControls');
    return gapped(ok({ kind: 'bars', dimLabel: 'Обов’язки у складі ГКП', measureLabel, rows: bars }),
      gkpYears.length ? null : `Бракує: року в заголовку графи ${quote(roleLabel('gkpControls'))} — за який рік ці керівництва, з таблиці не видно.`);
  };
  BUILD['gkp-break'] = env => {
    const rows = gkpOf(env);
    if (!rows.length) return none('За цим фільтром осіб у групі немає.');
    const items = rows.filter(row => env.c.has(row.table, 'gkpLastControl') && isIso(row.lastControl)).map(row => {
      const days = Math.max(0, diffDays(today, row.lastControl));
      const status = days <= 30 ? { tone: 'good', statusLabel: 'До 30 днів' } : days <= 60 ? { tone: 'warn', statusLabel: '31–60 днів' } : { tone: 'bad', statusLabel: 'Понад 60 днів' };
      const duty = env.c.has(row.table, 'gkpDuty') && row.duty ? `${row.duty}${DOT}` : '';
      const check = env.c.has(row.table, 'gkpCheckDate') ? `${DOT}перевірка ${date(row.checkDate)}` : '';
      return { key: row.id, label: textOr(row.short, row.name), sub: `${duty}${count(days, DAYS)} без керівництва${check}`, date: row.lastControl, ...status };
    }).sort(byDate);
    if (!items.length) return none(MSG.noSuchRows);
    const last = items[items.length - 1].date;
    return ok({ kind: 'timeline', from: items[0].date, to: last > today ? last : today, today, items }, MSG.breakExample);
  };

  /* --- персоналізація --- */
  const settingText = (settings, key) => (typeof settings[key] === 'string' ? settings[key] : '');
  BUILD['p-banner'] = env => {
    const source = MODULE.get(env.settings.source);
    if (!source || !BUILD[source.id]) return none(MSG.noSource);
    // Показник обрано, але побудувати його не можна: банер каже чому — як сам модуль показника.
    const avail = availability(env.c, source);
    if (!avail.available) {
      const failed = failedFor(env.c, source);
      const files = [...failed.known, ...failed.unknown];
      return none(files.length ? readError(files) : avail.reason);
    }
    const built = BUILD[source.id]({ ...env, module: source, inst: { ...env.inst, hiddenParts: [] } });
    if (!built.view) return none(built.hint);
    return ok({ kind: 'banner', heading: settingText(env.settings, 'heading'), text: settingText(env.settings, 'text'), valueText: built.view.valueText,
      valueLabel: built.view.label + DOT + built.view.sub, live: true, size: 'big' });
  };
  BUILD['p-text'] = env => ok({ kind: 'banner', heading: settingText(env.settings, 'heading'), text: settingText(env.settings, 'text'), live: false, size: 'mid' });
  BUILD['p-image'] = env => ok({ kind: 'image', art: ART_KINDS.includes(env.settings.art) ? env.settings.art : ART_KINDS[0], caption: settingText(env.settings, 'caption') });
  BUILD['p-smart'] = env => {
    const c = env.c;
    const candidates = [];
    const current = withRole(c, peopleOf(env), 'hoursYear').filter(p => c.has(p.table, 'unit'));
    const people = withRole(c, current, 'hoursYearPrev');
    for (const subunit of SUBUNITS) {
      const own = people.filter(p => p.subunit === subunit.name);
      const all = current.filter(p => p.subunit === subunit.name);
      const before = sum(own, p => p.hoursYearPrev);
      const now = sum(own, p => p.hoursYear);
      // Значення — увесь наліт підрозділу за рік; зміна — на тих самих особах, у кого є графа попереднього року.
      const cohort = own.length < all.length;
      if (own.length && before > 0) {
        candidates.push({ change: (now - before) / before, heading: `Наліт за рік: ${subunit.name}`, valueText: hoursSum(sum(all, p => p.hoursYear)),
          label: cohort ? `на тих самих ${num(own.length)} з ${count(all.length, OF_PERSONS)} проти ${PREV} року` : `проти ${PREV} року` });
      }
    }
    const fuelTables = c.fuelTables.filter(table => ['unitCode', 'fuelLeft', 'reportDate'].every(role => c.has(table, role)));
    const fuelReady = !FUEL_SNAPSHOT && fuelTables.length > 0 && env.applied.every(filter => fuelTables.some(table => c.has(table, filter.role)));
    if (fuelReady) {
      const rows = FUEL.filter(row => fuelTables.includes(row.table) && row.month && env.applied.every(filter => matchFuel(c, row, filter)));
      const list = months(rows);
      if (list.length >= 2) {
        const last = list[list.length - 1];
        const previous = list[list.length - 2];
        for (const row of rows.filter(item => item.month === last && isNum(item.left))) {
          const old = rows.find(item => item.month === previous && item.unitCode === row.unitCode && item.location === row.location);
          if (old && isNum(old.left) && old.left > 0) {
            candidates.push({ change: (row.left - old.left) / old.left, heading: `Залишок пального: ${pairLabel(row)}`, valueText: tons(row.left), label: `проти ${monthGenitive(previous)}` });
          }
        }
      }
    }
    if (!candidates.length) return none('Замало даних, щоб порівняти показники.');
    const best = candidates.reduce((top, item) => (Math.abs(item.change) > Math.abs(top.change) ? item : top), candidates[0]);
    const gaps = [];
    if (people.length < current.length) gaps.push(`нальоту за ${PREV} рік у ${count(current.length - people.length, OF_PERSONS)} (їх не порівнювали)`);
    if (FUEL_SNAPSHOT) gaps.push('помісячних аркушів ПММ (пальне не порівнювали)');
    return gapped(ok({
      kind: 'smart', heading: best.heading, valueText: best.valueText,
      delta: { text: signedPercent(best.change), dir: dirOf(best.change), label: best.label },
      reason: `Обрано автоматично: це найбільша зміна серед ${count(candidates.length, ['показника', 'показників', 'показників'])}`
        + `. Порівнюється наліт підрозділів за ${YEAR} рік із ${PREV} роком${FUEL_SNAPSHOT ? '' : ' і залишок пального з попереднім місяцем'}.`,
    }), gaps.length ? `Бракує: ${gaps.join('; ')}.` : null);
  };
  BUILD['p-carousel'] = env => {
    const slides = stateCore.slidesOf(env.state, env.inst.id);
    if (!slides.length) return none(MSG.carouselEmpty);
    return ok({ kind: 'carousel', slides, auto: env.state?.layout?.carousel?.[env.inst.id]?.auto !== false });
  };

  /* --- екземпляр, оточення, вид --- */
  const findInstance = (state, id) => instancesOf(state).find(inst => inst.id === id) ?? null;
  function resolveInstance(state, ref) {
    const inst = typeof ref === 'string' ? findInstance(state, ref) : null;
    if (inst) return inst;
    const module = typeof ref === 'string' ? MODULE.get(ref) : null;
    if (!module) return null;
    return {
      id: `slide:${module.id}`, moduleId: module.id, w: module.size.w, style: 'standard', accent: 'auto', background: 'none',
      variant: module.views[0], ownPeriod: null, hiddenParts: [], settings: defaultSettingsFor(dataset, module.id), virtual: true,
    };
  }
  function envFor(state, inst, c) {
    const module = MODULE.get(inst.moduleId);
    const settings = isObject(inst.settings) ? inst.settings : {};
    const source = module.id === 'p-banner' && MODULE.has(settings.source) ? MODULE.get(settings.source) : module;
    const bound = Boolean(source.dateRole);
    const tables = sourceTables(c, source);
    const applied = [];
    const ignored = [];
    if (!STATIC_PERSONAL.includes(module.id)) {
      for (const filter of filtersOf(state)) ((!source.noFilters && tables.some(table => c.has(table, filter.role))) ? applied : ignored).push(filter);
    }
    const own = bound ? cleanPeriod(inst.ownPeriod) : null;
    return { c, state, module, source, inst, settings, bound, applied, ignored, period: stateCore.periodRange(state, own ?? periodOf(state)) };
  }
  // Посилання не веде ні до модуля на дашборді, ні до модуля каталогу.
  function unknownResult(ref) {
    return {
      status: 'error', view: null, meta: {
        title: MSG.unknownModule, sub: '', level: 'simple', periodBound: false, periodText: asOfText, ownPeriod: false,
        appliedFilters: [], ignoredFilters: [], opensTab: null, opensPanel: null, copiesUsed: 0, table: '', instanceId: typeof ref === 'string' ? ref : null,
        moduleId: null, kind: null, group: null, levelLabel: LABELS.levels.simple, statusText: LABELS.statuses.error,
        hint: MSG.unknownModule, variant: null, views: [], typeBadges: [], ignoredTexts: [],
      },
    };
  }
  // Файли з помилкою читання, що могли дати модулю дані: того самого виду форм (за аркушами книги);
  // книга, яку не вдалося навіть відкрити, — виду невідомого.
  function failedFor(c, module) {
    if (!module.kinds.length) return { known: [], unknown: [] };
    const known = [];
    const unknown = [];
    for (const file of FILES) {
      if (!file.error && !arr(file.errors).length) continue;
      const kinds = unique([...arr(file.sheets).map(sheet => sheet.kind), ...c.tables.filter(table => table.fileId === file.id).map(table => table.kind)])
        .filter(kind => typeof kind === 'string' && kind !== 'unknown');
      if (kinds.some(kind => module.kinds.includes(kind))) known.push(file);
      else if (!kinds.length) unknown.push(file);
    }
    return { known, unknown };
  }
  // Модуль бере дані з кількох таблиць, і в одній із них потрібний стовпець приховано (або знято його
  // роль), чи файл свого виду не прочитано: модуль показує лише частину даних і мусить про це сказати.
  function partialOf(state, c, env, failed) {
    const module = env.module;
    if (module.group !== 'data') return null;
    const parts = failed.map(file => `не вдалося прочитати таблицю ${quote(file.name)}`);
    const tables = sourceTables(c, module);
    const lost = [];
    if (tables.length >= 2) {
      const decisions = isObject(state?.decisions) ? state.decisions : {};
      const hidden = new Set(arr(decisions.hiddenColumns));
      const rejected = new Set(Object.entries(isObject(decisions.roles) ? decisions.roles : {}).filter(([, value]) => value === 'rejected').map(([key]) => key));
      const base = contextOf(dataset, { ...state, decisions: { ...decisions, hiddenColumns: [], roles: {} } });
      for (const role of module.needs.filter(item => tables.some(t => c.has(t, item)))) {
        for (const table of tables.filter(t => base.has(t, role) && !c.has(t, role))) {
          const cols = arr(dataset?.columns).filter(col => col.table === table && (col.role === role || arr(col.provides).includes(role))
            && (hidden.has(col.id) || rejected.has(col.id)));
          if (cols.length) lost.push({ role, table, cols });
        }
      }
    }
    for (const item of lost) parts.push(`немає стовпця ${quote(item.cols[0].label)} у таблиці ${quote(c.tableById.get(item.table)?.label ?? item.table)}`);
    if (!parts.length) return null;
    let countText = '';
    const role = lost[0]?.role;
    if (role && PERSON_VALUE[role] && tables.every(t => c.tableById.get(t)?.kind === 'roster')) {
      const all = peopleOf(env);
      const counted = withRole(c, all, role).length;
      if (counted < all.length) countText = `Враховано ${num(counted)} з ${count(all.length, OF_PERSONS)}.`;
    }
    return {
      text: `Частина даних: ${parts.join('; ')}.`, countText,
      colIds: unique(lost.flatMap(item => item.cols.map(col => col.id))),
      columns: unique(lost.flatMap(item => item.cols.map(col => col.label))),
    };
  }
  // Пояснення під заголовком стану «Не вдалося прочитати таблицю»: назва файла і що робити, без повтору заголовка.
  const readError = files => (files.length === 1
    ? `Файл ${quote(files[0].name)} пошкоджено або не читається. Перевірте його на вкладці «Файли».`
    : `Файли ${files.map(file => quote(file.name)).join(', ')} пошкоджено або не читаються. Перевірте їх на вкладці «Файли».`);

  /**
   * Вид одного модуля: `ref` — id екземпляра на дашборді або id модуля каталогу (слайд каруселі).
   * → { status, view, meta }.
   */
  function viewFor(ref, state) {
    const inst = resolveInstance(state, ref);
    if (!inst || !MODULE.has(inst.moduleId)) return unknownResult(ref);
    const c = ctxFor(state);
    const env = envFor(state, inst, c);
    const module = env.module;
    const avail = availability(c, module);
    const added = addedStateOf(c, module);
    const failed = failedFor(c, module);
    let status = 'ok';
    let view = null;
    let hint = null;
    let sub = module.about;
    let gap = null;
    if (!avail.available) {
      const files = [...failed.known, ...failed.unknown];
      status = files.length ? 'error' : 'empty';
      hint = files.length ? readError(files) : avail.reason;
    } else if (added.needed && !filledOf(c, module)) {
      status = 'empty';
      hint = MSG.unfilled;
    } else {
      const built = BUILD[module.id](env);
      gap = built.gap || null;
      if (built.sub) sub = built.sub;
      if (built.view) view = built.view;
      else { status = 'empty'; hint = built.hint; }
      // Про фільтр кажемо лише тоді, коли він справді діє на цей модуль.
      if (hint && !env.applied.length && /фільтр/u.test(hint)) hint = MSG.noSuchRows;
    }
    const codesText = filter => {
      const codes = filter.role === 'unit' ? c.codesOf(filter.value) : [];
      return codes.length ? `вся ${codes.map(unitText).join(', ')} (через зв’язок)` : null;
    };
    const fuelOnly = sourceTables(c, env.source).length > 0 && sourceTables(c, env.source).every(table => c.tableById.get(table)?.kind === 'fuel');
    const meta = {
      title: module.title, sub, level: module.level,
      // Напис, зображення й карусель не мають ні таблиці, ні дати: у підзаголовку лише «Персоналізація».
      // ПММ без дат звітів (річний підсумок) не каже «станом на» сьогодні: дати звіту в книзі немає.
      periodBound: env.bound,
      periodText: env.bound ? env.period.text : STATIC_PERSONAL.includes(module.id) ? '' : FUEL_SNAPSHOT && fuelOnly ? NO_REPORT_DATE : asOfText,
      ownPeriod: env.bound && Boolean(cleanPeriod(inst.ownPeriod)),
      appliedFilters: env.applied.map(filter => {
        const item = { role: filter.role, label: LABELS.filterRoles[filter.role], value: filter.label };
        // Через зв’язок «Підрозділ ↔ Військова частина» фільтр за підрозділом у ПММ бере всю частину,
        // до якої належить підрозділ: це сказано прямо, щоб підрозділ не читався як пальне лише його.
        const via = fuelOnly && c.accepted.has(LINK_UNIT) ? codesText(filter) : null;
        if (via) item.via = via;
        return item;
      }),
      ignoredFilters: env.ignored.map(filter => ({ role: filter.role, label: LABELS.filterColumns[filter.role] })),
      // Звідки дані — як у прототипі: модулі персоналізації, крім «розумного», — «Персоналізація»; тексти
      // «не потрібна» й «та, з якої обрано показник» — лише для карток каталогу (`catalogFor`).
      opensTab: module.opensTab, opensPanel: module.opensPanel, copiesUsed: copiesOf(state, module.id),
      table: env.source.group === 'personal' && env.source.id !== 'p-smart' ? LABELS.groups.personal : tableLabelOf(c, env.source),
      // Слайд каруселі й прев'ю каталогу (модуль за id) мають сталий ключ `slide:<модуль>`, як у прототипі.
      instanceId: inst.id, moduleId: module.id, kind: module.kind, group: module.group,
      levelLabel: LABELS.levels[module.level], statusText: LABELS.statuses[status],
      hint, variant: inst.variant ?? module.views[0], views: module.views.slice(), typeBadges: arr(module.typeBadges).slice(),
      ignoredTexts: env.ignored.map(filter => `${MSG.filterIgnored} ${quote(LABELS.filterColumns[filter.role])}`),
    };
    if (status === 'ok') {
      const partial = partialOf(state, c, env, [...failed.known]);
      if (partial) meta.partial = partial;
      if (gap) meta.gap = { text: gap };
    }
    const fuelModule = module.group === 'data' && sourceTables(c, module).some(table => c.tableById.get(table)?.kind === 'fuel');
    if (fuelModule && filtersOf(state).some(filter => filter.role === 'unit') && c.fuelTables.some(table => c.has(table, 'unitCode'))
      && !c.accepted.has(LINK_UNIT) && !c.declined.has(LINK_UNIT)) {
      meta.linkSuggestion = { id: LINK_UNIT, text: MSG.linkUnit };
    }
    return { status, view, meta };
  }
  // Додані в easyBASE стовпці заповнені, коли у файлі є графи з такими ролями.
  function filledOf(c, module) {
    const sources = sourceTables(c, module);
    return module.adds.every(add => c.columns.some(col => !col.added && sources.includes(col.table) && col.role === add.role
      && carries({ role: col.role, personal: col.personal, excluded: col.excluded, state: col.roleState })));
  }

  /* --- звіти для вкладок і каталогу --- */
  function fileSummary(form, records, vacant, sheets) {
    return form + DOT + `записів ${num(records)}` + (vacant ? `${DOT}вакантних ${num(vacant)}` : '') + (sheets > 1 ? `${DOT}аркушів ${num(sheets)}` : '');
  }
  /** Вкладка «Файли» і модуль «Стан таблиць»: кожен файл теки й окремі таблиці модулів. */
  function filesReport(state) {
    const c = ctxFor(state);
    const addedNotes = tableIds => c.columns.filter(col => col.added && tableIds.includes(col.table))
      .map(col => ({ id: col.id, label: col.label, note: `додано, бо потрібен модулю ${quote(MODULE.get(col.addedBy)?.title ?? col.addedBy)}` }));
    const inFileNotes = tableIds => inFileOf(c, col => tableIds.includes(col.fileColumn.table));
    const gkpGap = GAPS.find(gap => gap.id === 'gkp');
    const rows = FILES.map(file => {
      const tables = arr(file.tables).filter(id => c.tableById.has(id));
      const sheetErrors = arr(file.errors).filter(error => error.sheet);
      const broken = Boolean(file.error) && !tables.length;
      const stateKey = broken ? 'error' : file.kind === 'doc97' ? 'doc97' : file.kind === 'docx' ? 'docx'
        : file.kind === 'xlsx' && file.writable !== false ? 'write' : 'read';
      const sheets = arr(file.sheets).map(sheet => ({ name: sheet.name, records: sheet.records, vacant: sheet.vacant }));
      const records = sum(sheets, sheet => n0(sheet.records));
      let summary = file.kind === 'doc97' ? DOC_NOTE : NO_FORMS;
      if (file.form && !broken) {
        summary = fileSummary(file.form, records, file.vacant, sheets.length)
          + (sheetErrors.length ? `${DOT}не прочитано аркушів: ${num(sheetErrors.length)}` : '');
      }
      const hint = stateKey === 'doc97' ? (gkpGap?.fileId === file.id ? gkpGap.text : null) : stateKey === 'read' ? file.hint ?? null : null;
      return {
        id: file.id, tables, name: file.name, format: file.format, state: FILE_STATE_KEYS[stateKey].label, stateKey,
        tone: FILE_STATE_KEYS[stateKey].tone, hint, tile: file.tile ?? null, form: file.form ?? null, sheets, records,
        vacant: n0(file.vacant), summary, readable: tables.length > 0, own: false, error: file.error ?? null, addedColumns: addedNotes(tables),
        inFileColumns: inFileNotes(tables),
      };
    });
    for (const table of c.tables.filter(item => item.own)) {
      const module = MODULE.get(table.ownerModule);
      rows.push({
        id: table.id, tables: [table.id], name: `${table.label}.xlsx`, format: 'Excel', state: FILE_STATE_KEYS.write.label, stateKey: 'write',
        tone: 'good', hint: null, tile: null, form: table.label, sheets: [{ name: table.label, records: 0, vacant: 0 }], records: 0, vacant: 0,
        summary: `Нова таблиця для модуля ${quote(module?.title ?? table.ownerModule)}${DOT}записів 0`, readable: true, own: true, error: null,
        addedColumns: addedNotes([table.id]), inFileColumns: [],
      });
    }
    return rows;
  }
  // Додані в easyBASE стовпці, що вже є у файлі: { id, label, fileLabel, by } — графа файла, з якої тепер беруться дані.
  function inFileOf(c, pick) {
    return arr(c.inFile).filter(pick).map(col => ({
      id: col.id, label: col.label, fileLabel: col.fileColumn.label, by: MODULE.get(col.addedBy)?.title ?? col.addedBy,
    }));
  }

  /** Вкладка «Файли» → «За стовпцями»: графи таблиці, їхні ролі, що з них можна побудувати й чого бракує. */
  function columnsReport(state, tableId) {
    const c = ctxFor(state);
    const table = c.tableById.get(tableId);
    if (!table) return { table: null, columns: [], structure: [], removed: [], almost: [], lacking: [], inFile: [] };
    const file = filesReport(state).find(item => item.tables.includes(tableId));
    const info = modules.filter(module => module.group === 'data')
      .map(module => ({ module, available: availability(c, module).available, added: addedStateOf(c, module), filled: filledOf(c, module), tables: sourceTables(c, module) }));
    const pending = info.filter(item => item.module.adds.length && !item.added.added);
    const brief = item => ({ id: item.module.id, title: item.module.title, adds: item.module.adds.map(add => add.label),
      ...(item.module.place === 'own' && item.module.placeLabel ? { where: item.module.placeLabel } : {}) });
    const ready = item => item.available && (!item.added.needed || item.filled);
    const columns = c.columns.filter(col => col.table === tableId).map(col => {
      const roles = [col.role, ...arr(col.provides)].filter(Boolean);
      const usable = !col.personal && col.roleState !== 'unknown' && col.roleState !== 'rejected' && roles.length > 0;
      const uses = item => item.module.needs.some(role => roles.includes(role));
      const builds = item => ready(item) && item.tables.includes(tableId) && uses(item);
      const entry = {
        id: col.id, table: col.table, label: col.label, type: col.type, typeLabel: LABELS.columnTypes[col.type] ?? col.type,
        role: col.role ?? null,
        roleLabel: col.personal ? roleLabel('personalData') : col.role ? roleLabelOf(years, col.role) : LABELS.roleStates.unknown,
        roleState: col.roleState, roleStateLabel: LABELS.roleStates[col.roleState] ?? LABELS.roleStates.unknown,
        personal: Boolean(col.personal), added: Boolean(col.added), addedBy: col.addedBy ?? null,
        note: col.personal ? MSG.personal : col.added ? `додано, бо потрібен модулю ${quote(MODULE.get(col.addedBy)?.title ?? col.addedBy)}` : col.ambiguity ?? col.note ?? null,
        canBuild: usable ? info.filter(item => builds(item) && !dataNoteOf(dataset, item.module.id)).map(item => ({ id: item.module.id, title: item.module.title })) : [],
        almost: usable ? pending.filter(item => item.module.adds.length <= 2 && item.tables.includes(tableId) && uses(item)).map(brief) : [],
        canConfirm: !col.personal && !col.added && Boolean(col.role) && col.roleState !== 'confirmed',
        canReject: !col.personal && !col.added && Boolean(col.role) && col.roleState !== 'unknown' && col.roleState !== 'rejected',
      };
      const blocked = usable ? info.filter(item => builds(item) && dataNoteOf(dataset, item.module.id))
        .map(item => ({ id: item.module.id, title: item.module.title, reason: dataNoteOf(dataset, item.module.id) })) : [];
      return blocked.length ? { ...entry, blocked } : entry;
    });
    const hidden = new Set(arr(state?.decisions?.hiddenColumns));
    const mainOf = item => mainTableOf(dataset, item.module)?.id ?? null;
    return {
      table: { id: table.id, label: table.label, fileName: file ? file.name : table.label, state: file ? file.state : '', tone: file ? file.tone : 'neutral',
        readable: true, hint: file ? file.hint : null, own: Boolean(table.own) },
      columns,
      structure: arr(table.structure).map(item => ({ role: item.role, roleLabel: roleLabelOf(years, item.role), label: item.label })),
      removed: arr(dataset?.columns).filter(col => col.table === tableId && hidden.has(col.id)).map(col => ({ id: col.id, label: col.label })),
      inFile: inFileOf(c, col => col.fileColumn.table === tableId),
      // «бракує одного-двох стовпців» — лише модулі, чиї 1–2 стовпці лягли б саме в цю таблицю;
      // решта (більше стовпців або окрема таблиця) названа окремо, разом із місцем.
      almost: pending.filter(item => mainOf(item) === tableId && item.module.place === 'main' && item.module.adds.length <= 2).map(brief),
      lacking: pending.filter(item => mainOf(item) === tableId && !(item.module.place === 'main' && item.module.adds.length <= 2))
        .map(item => ({ ...brief(item), ...(item.module.placeLabel ? { where: item.module.placeLabel } : {}) })),
    };
  }

  // Перші рядки таблиці для вкладки «Файли»: значення беруться за роллю графи; особисті дані не показуються.
  function rosterCell(role, column, pos, index) {
    const p = pos.personId ? PERSON_BY_ID.get(pos.personId) : null;
    if (role === 'rowNumber') return pos.number ?? String(index + 1);
    if (role === 'position') return pos.title ?? '';
    if (role === 'appointDate') return pos.appointedAt ? date(pos.appointedAt) : '';
    if (role === 'unit') return pos.subunit ?? '';
    if (role === 'crewRole') return pos.crewRole ?? '';
    if (role === 'person') return p ? p.name : 'вакант';
    if (!p) return '';
    if (role === 'combatMarks') return p.combat && column.markKey ? plus(p.combat[column.markKey]) : '';
    if (role === 'instructorMarks') return p.instructor && column.markKey ? plus(p.instructor[column.markKey]) : '';
    switch (role) {
      case 'rank': return p.rank ?? '';
      case 'birthDate': return isIso(p.birthDate) ? date(p.birthDate) : '';
      case 'education': return p.education ? [p.education.text, p.education.year].filter(item => item != null && item !== '').join(', ') : '';
      case 'klass': return p.klass ?? '';
      case 'hoursTotal': return isNum(p.hoursTotal) ? hours(p.hoursTotal) : '';
      case 'hoursYearPrev': return isNum(p.hoursYearPrev) ? hours(p.hoursYearPrev) : '';
      case 'hoursYear': return isNum(p.hoursYear) ? hours(p.hoursYear) : '';
      case 'acType': case 'typeHours': return arr(p.hoursByType).map(item => `${item.type} ${hours(item.hours)}`).join('; ');
      case 'parachuteDate': return isIso(p.parachute) ? date(p.parachute) : p.parachute ?? '';
      case 'medicalDate': return isIso(p.llk) ? date(p.llk) : '';
      case 'leaveDate': return !p.leave || !isIso(p.leave.start) ? ''
        : date(p.leave.start) + (isNum(p.leave.days) ? `, ${count(p.leave.days, ['доба', 'доби', 'діб'])}` : '');
      case 'serviceYears': return isNum(p.serviceYears) ? num(p.serviceYears) : '';
      case 'language': return p.language ?? '';
      default: return '';
    }
  }
  function trainingCell(role, column, record, index) {
    if (role === 'meteoLevel') return record.meteo && column.markKey ? plus(record.meteo[column.markKey]) : '';
    switch (role) {
      case 'rowNumber': return String(index + 1);
      case 'person': return record.name ?? '';
      case 'rank': return record.rank ?? '';
      case 'unit': return record.subunit ?? '';
      case 'birthDate': return isIso(record.birthDate) ? date(record.birthDate) : '';
      case 'acType': return record.acType ?? arr(record.acTypes).join(', ');
      case 'klass': return record.klass ?? '';
      case 'hoursTotal': return isNum(record.hoursTotal) ? hours(record.hoursTotal) : '';
      case 'hoursYearPrev': return isNum(record.hoursYearPrev) ? hours(record.hoursYearPrev) : '';
      case 'hoursYear': return isNum(record.hoursYear) ? hours(record.hoursYear) : '';
      case 'planFlights': return isNum(record.planFlights) ? num(record.planFlights) : '';
      case 'planHours': return isNum(record.planHours) ? num(record.planHours) : '';
      default: return '';
    }
  }
  function fuelCell(role, column, row) {
    switch (role) {
      case 'unitCode': return row.unitCode ? unitText(row.unitCode) : '';
      case 'location': return row.location ?? '';
      case 'reportDate': return isIso(row.date) ? date(row.date) : '';
      case 'reportPeriod': return row.period ?? '';
      case 'fuelReceived': return isNum(row.received) ? num(row.received, 1) : '';
      case 'fuelUsed': return isNum(row.used) ? num(row.used, 1) : '';
      case 'fuelLeft': return isNum(row.left) ? num(row.left, 1) : '';
      case 'fuelStart': return isNum(row.start) ? num(row.start, 1) : '';
      case 'avgHours': return isNum(row.avgHours) ? hours(row.avgHours) : '';
      case 'unitHours': return isNum(row.totalHours) ? hours(row.totalHours) : '';
      default: return '';
    }
  }
  /** Перші `limit` рядків таблиці (типово 5): графи таблиці й значення за їхніми ролями. */
  function filePreview(state, tableId, limit) {
    const c = ctxFor(state);
    const table = c.tableById.get(tableId);
    const max = typeof limit === 'number' && limit > 0 ? Math.floor(limit) : 5;
    if (!table) return { columns: [], rows: [], total: 0, shownText: '' };
    const cols = c.columns.filter(col => col.table === tableId);
    let source = [];
    let cellOf = () => '';
    if (table.kind === 'roster') { source = POSITIONS.filter(pos => pos.table === tableId); cellOf = rosterCell; }
    else if (table.kind === 'training') { source = F21.filter(record => record.table === tableId); cellOf = trainingCell; }
    else if (table.kind === 'fuel') { source = FUEL.filter(row => row.table === tableId); cellOf = fuelCell; }
    const readable = col => col.role && carries({ role: col.role, personal: col.personal, excluded: col.excluded, state: col.roleState });
    const rows = source.slice(0, max).map((row, index) => cols.map(col => {
      if (col.personal) return 'приховано';
      if (col.added || !readable(col)) return '';
      return cellOf(col.role, col, row, index);
    }));
    return {
      columns: cols.map(col => ({ id: col.id, label: col.label, added: Boolean(col.added), personal: Boolean(col.personal) })),
      rows, total: source.length, shownText: `Показано ${num(rows.length)} з ${num(source.length)}`,
    };
  }

  /**
   * Вкладка «Льотний склад»: ті самі фільтри за значенням, що й на дашборді; пошук — і за повним званням.
   * `refs` рядка — записи таблиць, з яких він складений (`<таблиця>|r<рядок>`: посади Д-02 і записи Ф-21),
   * щоб картки осіб «Льотного складу» відбиралися тими самими фільтрами.
   */
  function peopleList(state, query) {
    const c = ctxFor(state);
    const filters = filtersOf(state);
    // Фільтр діє тут тоді ж, коли й на картці kpi-people (ті самі таблиці — розрахунки й Ф-21): число осіб однакове.
    const people = MODULE.get('kpi-people');
    const tables = people ? sourceTables(c, people) : c.rosterTables;
    const applied = filters.filter(filter => tables.some(table => c.has(table, filter.role)));
    const ignored = filters.filter(filter => !applied.includes(filter));
    const vacancies = applied.some(filter => filter.role === 'vacant' && filter.value === 'vacant');
    let rows;
    if (vacancies) {
      rows = POSITIONS.filter(pos => !pos.personId && c.has(pos.table, 'vacant') && applied.every(filter => matchPosition(c, pos, filter))).map(pos => ({
        id: pos.id, vacant: true, name: 'Вакантна посада', short: 'ВАКАНТ', rank: '—', position: textOr(pos.title), unit: textOr(pos.subunit),
        klass: '—', hoursText: '—', status: { text: 'вакант', tone: 'warn' }, refs: [pos.id],
      }));
    } else {
      rows = c.people.filter(p => applied.every(filter => matchPerson(c, p, filter))).map(p => {
        const med = medOf(c, p);
        const shown = (role, format) => { const value = val(c, p, role); return value == null ? '—' : format(value); };
        return {
          id: p.id, vacant: false, name: textOr(p.name), short: textOr(p.short, p.name), rank: shown('rank', String), position: textOr(p.title),
          unit: textOr(p.subunit), klass: shown('klass', String), hoursText: shown('hoursTotal', hours),
          status: med ? { ...med.chip } : { text: 'ЛЛК не вказано', tone: 'neutral' }, refs: [...arr(p.positionIds), ...arr(p.f21Ids)],
        };
      });
      // Записи Ф-21 без пари в Д-02 теж особи льотного складу: посади й ЛЛК для них у таблицях немає.
      for (const record of c.f21Only.filter(item => applied.every(filter => matchF21Only(c, item, filter)))) {
        rows.push({
          id: `f21:${record.id}`, vacant: false, name: textOr(record.name), short: textOr(record.name), rank: textOr(record.rank),
          position: '—', unit: textOr(record.subunit, record.sheet), klass: textOr(record.klass),
          hoursText: isNum(record.hoursTotal) ? hours(record.hoursTotal) : '—', status: { text: 'лише у Ф-21', tone: 'neutral' }, refs: [record.id],
        });
      }
    }
    const needle = String(query ?? '').trim().toLocaleLowerCase('uk');
    const total = rows.length;
    // У таблицях звання скорочені («м-р»), а шукають і повним словом («майор»): обидва записи потрапляють у пошук.
    if (needle) {
      rows = rows.filter(row => [row.name, row.rank, row.rank === '—' ? '' : rankWords(row.rank), row.position, row.unit, row.klass]
        .join(' ').toLocaleLowerCase('uk').includes(needle));
    }
    return {
      rows, total,
      countText: vacancies ? `Вакантних посад: ${num(rows.length)}` : needle ? `Знайдено ${num(rows.length)} з ${num(total)}` : count(rows.length, PERSONS),
      appliedFilters: applied.map(filter => ({ role: filter.role, label: LABELS.filterRoles[filter.role], value: filter.label })),
      ignoredFilters: ignored.map(filter => ({ role: filter.role, label: LABELS.filterColumns[filter.role] })),
    };
  }

  /**
   * Заголовок дашборда: «таблиць N · осіб N · типів ПС K · станом на дд.мм.рррр». `counts` — ті самі числа
   * для шапки «Льотного складу»: особи за уточненою особою, як на картці kpi-people без фільтрів.
   */
  function head(state) {
    const c = ctxFor(state);
    const types = unique(c.people.flatMap(p => arr(val(c, p, 'acType')).map(item => item.type)));
    const counts = { files: filesReport(state).length, persons: c.people.length + c.f21Only.length, types: types.length };
    return {
      title: 'Основні показники',
      sub: `таблиць ${num(counts.files)}${DOT}осіб ${num(counts.persons)}${DOT}типів ПС ${num(counts.types)}${DOT}${asOfText}`,
      folder: typeof dataset?.folder === 'string' ? dataset.folder : '', today, todayText: asOfText, counts,
    };
  }
  /** Показники, з яких банер може брати число: модулі-показники з даних. */
  function bannerSources(state) {
    const c = ctxFor(state);
    return modules.filter(module => module.kind === 'kpi' && module.group === 'data')
      .map(module => ({ id: module.id, title: module.title, available: availability(c, module).available }));
  }
  /** Підрозділи для «Картки підрозділу» і фільтра. */
  const unitOptions = () => SUBUNITS.map(subunit => ({ id: subunit.name, label: subunit.name, short: subunit.short ?? subunit.name }));

  /**
   * Числа картки «Зв’язки» (ті самі, що в `BUILD['kpi-links']`) для шторки «Зв’язки таблиць»: { linked, people,
   * conflicts, filters: ['Підрозділ — Управління'] } або null, коли картку не можна побудувати.
   */
  function linksSummary(state) {
    const inst = resolveInstance(state, 'kpi-links');
    if (!inst) return null;
    const c = ctxFor(state);
    const env = envFor(state, inst, c);
    if (!availability(c, env.module).available || !c.people.length) return null;
    const { people, linked, conflicts } = linksNumbers(env);
    return {
      linked: linked.length, people: people.length, conflicts: conflicts.length,
      filters: env.applied.map(filter => `${LABELS.filterRoles[filter.role]} — ${filter.label}`),
    };
  }
  /** Модуль бере таблицю ПММ із графою «Військова частина», а про зв'язок LINK_UNIT уже вирішено (зв’язано чи ні). */
  function linkDecidedFor(state, module) {
    if (!module || module.group !== 'data') return false;
    const c = ctxFor(state);
    if (!c.accepted.has(LINK_UNIT) && !c.declined.has(LINK_UNIT)) return false;
    return sourceTables(c, module).some(table => c.tableById.get(table)?.kind === 'fuel' && c.has(table, 'unitCode'));
  }
  /** Усе, що треба меню «⋯» одного модуля, або null. */
  function menuFor(state, id) {
    const inst = findInstance(state, id);
    const module = inst ? MODULE.get(inst.moduleId) : null;
    if (!module) return null;
    const settings = isObject(inst.settings) ? inst.settings : {};
    const source = module.id === 'p-banner' && MODULE.has(settings.source) ? MODULE.get(settings.source) : module;
    const bound = Boolean(source.dateRole);
    const copies = copiesOf(state, module.id);
    const own = cleanPeriod(inst.ownPeriod);
    const active = (bound && own) || cleanPeriod(periodOf(state)) || { mode: 'all' };
    const range = stateCore.periodRange(state, active);
    const hiddenParts = arr(inst.hiddenParts);
    const carousel = isObject(state?.layout?.carousel) ? state.layout.carousel : {};
    // Картка пального після рішення про зв'язок «Підрозділ ↔ Військова частина» (смуги вже немає) веде до шторки
    // «Зв’язки таблиць»: там зв'язок розривають, повертають пропозицію чи міняють номери частин, навіть коли
    // картки «Зв’язки» на дашборді немає або її не можна поставити.
    const opensPanel = module.opensPanel ?? (linkDecidedFor(state, source) ? 'links' : null);
    return {
      id: inst.id, moduleId: module.id, title: module.title,
      sizes: sizesFor(module.id).map(w => ({ w, label: LABELS.sizes[w], current: inst.w === w })),
      views: module.views.length > 1 ? module.views.map(view => ({ id: view, label: LABELS.views[view], current: inst.variant === view })) : [],
      styles: STYLES.map(style => ({ id: style, label: LABELS.styles[style], current: inst.style === style })),
      accents: ACCENTS.map(accent => ({ id: accent, label: LABELS.accents[accent], current: inst.accent === accent })),
      backgrounds: BACKGROUNDS.map(background => ({ id: background, label: LABELS.backgrounds[background], current: inst.background === background })),
      period: bound ? {
        own: Boolean(own), sharedLabel: MSG.sharedPeriod, ownLabel: MSG.ownPeriod, from: range.from, to: range.to, text: range.text,
        modes: PERIOD_MODES.map(mode => ({ id: mode, label: LABELS.periodModes[mode], current: active.mode === mode })),
      } : null,
      // Повне речення для меню: у персоналізації немає таблиці, тож «немає дати в таблиці» про неї не кажемо.
      periodNote: bound ? null : module.id === 'p-carousel' ? MSG.periodCarousel : module.id === 'p-smart' ? MSG.periodSmart
        : STATIC_PERSONAL.includes(module.id) ? MSG.periodPersonal : MSG.periodNoDate,
      parts: module.parts.length > 1 ? module.parts.map(part => ({ id: part, label: LABELS.parts[part], on: !hiddenParts.includes(part) })) : [],
      copiesUsed: copies, copiesText: `${copies} з ${COPY_LIMIT}`, canCopy: copies < COPY_LIMIT,
      carousels: module.id === 'p-carousel' ? [] : instancesOf(state).filter(item => item.moduleId === 'p-carousel')
        .map((item, i) => ({ id: item.id, title: `Карусель ${i + 1}`, has: arr(carousel[item.id]?.slides).includes(inst.id) })),
      opensTab: module.opensTab, opensTabLabel: module.opensTab ? LABELS.tabs[module.opensTab] : null,
      // Картка без вкладки, що відкриває шторку («Зв’язки» → «Зв’язки таблиць»), теж кудись веде.
      opensPanel, opensPanelLabel: opensPanel ? LABELS.panels[opensPanel] : null,
      noTabText: module.opensTab || opensPanel ? null : module.group === 'personal' ? MSG.noTabPersonal : MSG.noTab,
      removeNote: module.group === 'personal' ? MSG.removeNotePersonal : MSG.removeNote,
    };
  }

  /** Стан ЛЛК особи на «сьогодні» ядра (як у видах): { passed, llkDue, pmoDue, llkDays, pmoDays, status, chip } або null. */
  const medicalOf = personId => (MEDICAL.get(personId) ? clone(MEDICAL.get(personId)) : null);

  return Object.freeze({
    ...stateCore,
    dataset, today, modules, defaultLayout: () => defaultLayout(today), defaultState: () => defaultState(today),
    viewFor, filesReport, filePreview, columnsReport, peopleList, head, menuFor, bannerSources, unitOptions, medicalOf, linksSummary,
    VIEW_MODULES,
  });
}
