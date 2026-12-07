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
// У цій частині (P3, частина 3) види мають 20 модулів, що були в easyBASE від початку
// (`VIEW_MODULES`); решта модулів каталогу поки відповідає як невідомий модуль.
// Стан — той самий, що в easybase-state-core.js ({ layout, decisions, … }). Роки в підписах — з набору
// даних. Без DOM, без «зараз», без мережі. Перевірка — tests/easybase-views-core.test.mjs.
import {
  ACCENTS, BACKGROUNDS, CATALOG_SECTIONS, COPY_LIMIT, LABELS, LIST_LIMIT, MSG, PERIOD_MODES, SOON_DAYS, STATIC_PERSONAL, STYLES,
  TABLE_LIMIT, addedStateOf, availability, contextOf, copiesOf, dataNoteOf, defaultSettingsFor, instancesOf, mainTableOf, modulesFor,
  roleLabelOf, sourceTables, tableLabelOf,
} from './easybase-catalog-core.js';
import {
  cleanFilter, cleanPeriod, createStateCore, defaultLayout, defaultState, filterValueLabel, medicalWindow, sizesFor,
} from './easybase-state-core.js';
import { FILE_STATES, LINK_UNIT, LLK_MONTHS, PMO_MONTHS } from './easybase-data-core.js';
import { carries, roleLabel } from './easybase-roles-core.js';
import { KLASSES, RANK_CODES, rankWords } from './easybase-text-core.js';
import {
  DOT, OF_PERSONS, OF_POSITIONS, PERSONS, RECORDS, addMonths, count, date, dateTime, diffDays, hours, hoursKpi, hoursSum, isIso,
  monthLong, monthShort, more, num, percent, percentKpi, plural, quote, tons, unitText,
} from './easybase-format-core.js';

export { defaultLayout, defaultState, medicalWindow };

/** Модулі, для яких у цій частині вже є види: 20 модулів easyBASE від початку. */
export const VIEW_MODULES = Object.freeze(CATALOG_SECTIONS.base.slice());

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
  const BUILT = new Set(VIEW_MODULES);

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
  const asOfText = `станом на ${date(today)}`;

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
    ctx.codesOf = name => {
      const subunit = SUBUNIT_BY_NAME.get(name);
      const decided = [map[name], subunit ? map[subunit.id] : null].map(value => arr(Array.isArray(value) ? value : [value]))
        .map(list => unique(list.filter(code => typeof code === 'string' && code.trim()).map(code => code.trim()))).find(list => list.length);
      return decided ?? arr(subunit?.unitCodes);
    };
    ctxMemo = { key, value: ctx };
    return ctx;
  }

  const filtersOf = state => arr(state?.layout?.filters).map(cleanFilter).filter(Boolean);
  const periodOf = state => state?.layout?.period;

  /* --- вибірки з урахуванням стовпців і фільтрів --- */
  const PERSON_VALUE = {
    unit: p => p.subunit, crewRole: p => p.crewRole, position: p => p.title, rank: p => p.rank, klass: p => p.klass,
    birthDate: p => p.birthDate, hoursTotal: p => p.hoursTotal, hoursYearPrev: p => p.hoursYearPrev, hoursYear: p => p.hoursYear,
    acType: p => (arr(p.hoursByType).length ? p.hoursByType : null), combatMarks: p => p.combat, instructorMarks: p => p.instructor,
    parachuteDate: p => p.parachute, medicalDate: p => p.llk, leaveDate: p => p.leave, serviceYears: p => p.serviceYears,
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
  function matchF21(c, record, filter) {
    if (filter.role === 'unit') return (record.subunit || record.sheet) === filter.value;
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
    if (filter.role === 'vacant') return filter.value === 'occupied';
    if (filter.role === 'medicalStatus' || filter.role === 'crewRole') return false;
    return matchF21(c, record, filter);
  }
  const f21OnlyOf = env => env.c.f21Only.filter(record => env.applied.every(filter => matchF21Only(env.c, record, filter)));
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
  const noFuel = env => none(env.applied.length ? 'За цим фільтром у ПММ записів немає.' : MSG.noFuelPeriod);
  const fuelYear = rows => (rows.length && rows[0].period ? `${rows[0].period} рік` : 'рік');
  // Осіб немає або через фільтр, або тому, що з таблиць Д-02 прибрано стовпець з іменами.
  const missingHint = roles => `Бракує стовпців: ${roles.map(role => quote(roleLabelOf(years, role))).join(', ')}.`;
  const noPeople = (env, sub) => none(!env.c.people.length ? missingHint(['person'])
    : env.applied.length ? 'За цим фільтром осіб немає.' : MSG.noSuchRows, sub);
  const noPositions = (env, text, sub) => none(!POSITIONS.some(pos => env.c.has(pos.table, 'vacant')) ? missingHint(['vacant'])
    : env.applied.length ? text : MSG.noSuchRows, sub);
  const textOr = (...values) => values.find(value => typeof value === 'string' && value.trim()) ?? '—';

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
  BUILD['kpi-links'] = env => {
    if (!env.c.people.length) return noPeople(env);
    const people = peopleOf(env);
    const ids = new Set(people.map(p => p.id));
    const linked = people.filter(p => recordsOf(env.c, p) >= 2);
    const conflicts = conflictsOf(env.c, ids);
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
    if (!rows.length) return none(env.applied.length ? 'За цим фільтром у ПММ записів немає.' : MSG.noFuelPeriod, 'За записом ПММ');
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
    if (!rows.length) return none(env.applied.length ? 'За цим фільтром у ПММ записів немає.' : MSG.noFuelPeriod, 'Пальне за записом ПММ');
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
    if (!events.length) return none(env.period.mode === 'all' ? MSG.noJournal : MSG.noJournalPeriod, sub);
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
        appliedFilters: [], ignoredFilters: [], opensTab: null, copiesUsed: 0, table: '', instanceId: typeof ref === 'string' ? ref : null,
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
  const readError = files => `Не вдалося прочитати ${files.length === 1 ? 'таблицю' : 'таблиці'} ${files.map(file => quote(file.name)).join(', ')}.`;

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
    if (!BUILT.has(module.id)) {
      // Вид цього модуля ще не перенесено з прототипу: картка є, даних для неї ядро поки не будує.
      status = 'error';
      hint = MSG.unknownModule;
    } else if (!avail.available) {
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
      periodBound: env.bound, periodText: env.bound ? env.period.text : STATIC_PERSONAL.includes(module.id) ? '' : asOfText,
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
      opensTab: module.opensTab, copiesUsed: copiesOf(state, module.id), table: tableLabelOf(c, env.source),
      instanceId: inst.virtual ? null : inst.id, moduleId: module.id, kind: module.kind, group: module.group,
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
      };
    });
    for (const table of c.tables.filter(item => item.own)) {
      const module = MODULE.get(table.ownerModule);
      rows.push({
        id: table.id, tables: [table.id], name: `${table.label}.xlsx`, format: 'Excel', state: FILE_STATE_KEYS.write.label, stateKey: 'write',
        tone: 'good', hint: null, tile: null, form: table.label, sheets: [{ name: table.label, records: 0, vacant: 0 }], records: 0, vacant: 0,
        summary: `Нова таблиця для модуля ${quote(module?.title ?? table.ownerModule)}${DOT}записів 0`, readable: true, own: true, error: null,
        addedColumns: addedNotes([table.id]),
      });
    }
    return rows;
  }

  /** Вкладка «Файли» → «За стовпцями»: графи таблиці, їхні ролі, що з них можна побудувати й чого бракує. */
  function columnsReport(state, tableId) {
    const c = ctxFor(state);
    const table = c.tableById.get(tableId);
    if (!table) return { table: null, columns: [], structure: [], removed: [], almost: [], lacking: [] };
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

  /** Вкладка «Льотний склад»: ті самі фільтри за значенням, що й на дашборді; пошук — і за повним званням. */
  function peopleList(state, query) {
    const c = ctxFor(state);
    const filters = filtersOf(state);
    const applied = filters.filter(filter => c.rosterTables.some(table => c.has(table, filter.role)));
    const ignored = filters.filter(filter => !applied.includes(filter));
    const vacancies = applied.some(filter => filter.role === 'vacant' && filter.value === 'vacant');
    let rows;
    if (vacancies) {
      rows = POSITIONS.filter(pos => !pos.personId && c.has(pos.table, 'vacant') && applied.every(filter => matchPosition(c, pos, filter))).map(pos => ({
        id: pos.id, vacant: true, name: 'Вакантна посада', short: 'ВАКАНТ', rank: '—', position: textOr(pos.title), unit: textOr(pos.subunit),
        klass: '—', hoursText: '—', status: { text: 'вакант', tone: 'warn' },
      }));
    } else {
      rows = c.people.filter(p => applied.every(filter => matchPerson(c, p, filter))).map(p => {
        const med = medOf(c, p);
        const shown = (role, format) => { const value = val(c, p, role); return value == null ? '—' : format(value); };
        return {
          id: p.id, vacant: false, name: textOr(p.name), short: textOr(p.short, p.name), rank: shown('rank', String), position: textOr(p.title),
          unit: textOr(p.subunit), klass: shown('klass', String), hoursText: shown('hoursTotal', hours),
          status: med ? { ...med.chip } : { text: 'ЛЛК не вказано', tone: 'neutral' },
        };
      });
      // Записи Ф-21 без пари в Д-02 теж особи льотного складу: посади й ЛЛК для них у таблицях немає.
      for (const record of c.f21Only.filter(item => applied.every(filter => matchF21Only(c, item, filter)))) {
        rows.push({
          id: `f21:${record.id}`, vacant: false, name: textOr(record.name), short: textOr(record.name), rank: textOr(record.rank),
          position: '—', unit: textOr(record.subunit, record.sheet), klass: textOr(record.klass),
          hoursText: isNum(record.hoursTotal) ? hours(record.hoursTotal) : '—', status: { text: 'лише у Ф-21', tone: 'neutral' },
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

  /** Заголовок дашборда: «таблиць N · осіб N · типів ПС K · станом на дд.мм.рррр». */
  function head(state) {
    const c = ctxFor(state);
    const types = unique(c.people.flatMap(p => arr(val(c, p, 'acType')).map(item => item.type)));
    return {
      title: 'Основні показники',
      sub: `таблиць ${num(filesReport(state).length)}${DOT}осіб ${num(c.people.length + c.f21Only.length)}${DOT}типів ПС ${num(types.length)}${DOT}${asOfText}`,
      folder: typeof dataset?.folder === 'string' ? dataset.folder : '', today, todayText: asOfText,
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
      noTabText: module.opensTab ? null : module.group === 'personal' ? MSG.noTabPersonal : MSG.noTab,
      removeNote: module.group === 'personal' ? MSG.removeNotePersonal : MSG.removeNote,
    };
  }

  /** Стан ЛЛК особи на «сьогодні» ядра (як у видах): { passed, llkDue, pmoDue, llkDays, pmoDays, status, chip } або null. */
  const medicalOf = personId => (MEDICAL.get(personId) ? clone(MEDICAL.get(personId)) : null);

  return Object.freeze({
    ...stateCore,
    dataset, today, modules, defaultLayout: () => defaultLayout(today), defaultState: () => defaultState(today),
    viewFor, filesReport, filePreview, columnsReport, peopleList, head, menuFor, bannerSources, unitOptions, medicalOf,
    VIEW_MODULES,
  });
}

