// Чиста частина інтерфейсу EasyFLY (без DOM): маршрути всередині контейнера, редуктори змін
// даних (пілот, перевірка, допуск, політ, налаштування, імпорт), розбір CSV/TSV для імпорту,
// моделі екранів (таблиця пілотів, картки профілю, хронометраж) і логіка «є незбережені зміни».
// Редуктори не змінюють вхідні дані: повертають { ok:true, data, … } або { ok:false, errors }.
// Видалення вимагає { confirmed: true } — підтвердження показує інтерфейс.
// «Сьогодні» завжди параметр. Затвердження немає: допуск має лише стани 'valid' | 'lost'.

import {
  AIRCRAFT_KINDS, ARTICLE_205_IDS, CLASS_QUALS, IMPORT_COLUMNS, ROLES, STATUS,
  addDays, admissionKindById, admissionKindsForRole, airtimeTotals, article205State, checkStates,
  checkTypeById, checkTypesForPerson, commanderSummary, createAdmission, daysLeft, diffDays,
  evaluateAdmissions, filterLogbook, flightsOfPerson, flightsOfShift, formatDate, formatDuration,
  importRecordToFlight, jumpsState, lastFlightDate, logbookSummary, longBreakState, medicalState,
  normalizeDate, normalizeFlight, ovpState, parseImportRows, personItems, renewAdmission,
  renewalHint, resolveSettings, shiftSummary, toIso, MEDICAL_KINDS, flightBlockers,
  LEAVE_KIND_IDS, LEAVE_PART_DAYS, LEAVE_STATUSES, hasSubordinates, leaveDays, leaveKindById, leaveTotals, leaveWarnings, medicalAfterLeave,
  wholeMonthsBetween, buildReminders, deadlineStatus, KE_PERIOD_IDS,
} from './fly-core.js';
import { TIMING_NOTE, applyTimingEvent, confirmTimingRecord, editTimingEvent, timingFlights } from './timing-core.js';
import {
  MAX_CALLSIGN_LEN, MAX_NAV_TITLE_LEN, MAX_NOTE_LEN, NAV_FLIGHT_NAME_FIELDS,
  createEmpty, nextId, removeById, removePerson, upsertById, validate,
} from './fly-store.js';

// ───────────────────────────── Маршрути ─────────────────────────────

/** Пункти навігації. На телефоні нижня панель — PHONE_NAV, «Ще» відкриває решту.
 *  «Сьогодні» замінено ДАШБОРДОМ (рішення власника 2026-12-05): старий `#/summary` веде на дашборд.
 *  `short` — підпис у нижній панелі (макет «світіння»: ДАШБОРД · МІЙ · Польоти · Штурман · Ще). */
export const NAV_ITEMS = Object.freeze([
  { route: 'dashboard', label: 'Дашборд', short: 'ДАШБОРД', icon: 'zvedennia' },
  { route: 'calendar', label: 'Календар', icon: 'kalendar' },
  { route: 'pilots', label: 'Колектив', short: 'МІЙ', icon: 'moi-piloty' },
  { route: 'flights', label: 'Польоти', short: 'Польоти', icon: 'khronometrazh' },
  { route: 'navigator', label: 'Штурман', short: 'Штурман', icon: 'shturman' },
  { route: 'chrono', label: 'Хронометраж', icon: 'khronometrazh' },
  { route: 'sunmoon', label: 'Сонце і Місяць', icon: 'sontse-misiats' },
  { route: 'import', label: 'Імпорт з Excel', icon: 'import-excel' },
  { route: 'reminders', label: 'Нагадування', icon: 'nahaduvannia' },
  { route: 'leaves', label: 'Відпустки', icon: 'kalendar' },
  { route: 'calculators', label: 'Калькулятори', icon: 'shturman' },
  { route: 'settings', label: 'Налаштування', icon: 'nalashtuvannia' },
  { route: 'about', label: 'Про застосунок', icon: 'nalashtuvannia' },
  { route: 'more', label: 'Ще', icon: 'more' },
]);

/** Нижня навігація телефона (макет «світіння»: ДАШБОРД · МІЙ · Польоти · Штурман); решта, зокрема Календар, — екран «Ще».
 *  «МІЙ» — мій профіль; з підлеглими — список «Колектив» (navItemsFor). */
export const PHONE_NAV = Object.freeze(['dashboard', 'pilots', 'flights', 'navigator']);

/** Вкладки профілю пілота. «Комісація» є в кожного, не лише коли пілот один. */
export const PILOT_TABS = Object.freeze([
  { id: 'komis', label: 'Комісація' },
  { id: 'checks', label: 'Перевірки' },
  { id: 'logbook', label: 'Льотна книжка' },
  { id: 'navdocs', label: 'Штурманські документи' },
  { id: 'leaves', label: 'Відпустки' },
]);

const ROUTE_NAMES = NAV_ITEMS.map(item => item.route);
/** Екрани штурмана, які не є пунктами меню: їх відкривають вкладки поруч з ІШР. */
const EXTRA_ROUTES = Object.freeze(['timing', 'sheet']);
const TAB_IDS = PILOT_TABS.map(tab => tab.id);

/**
 * Розбирає hash усередині контейнера: `#/pilot/p01/admissions` → { name:'pilot', params:{ id, tab } }.
 * `#/navigator/p01` — штурман для пілота p01 (params.pilot); `#/calendar/2026-11-02` — календар з обраним днем. Невідоме — дашборд.
 */
export function parseRoute(hash) {
  const text = String(hash ?? '').replace(/^#/, '');
  const parts = text.split('/').filter(Boolean).map(part => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const name = parts[0];
  if (name === 'pilot') {
    if (!parts[1]) return { name: 'pilots', params: {} };
    return { name: 'pilot', params: { id: parts[1], tab: TAB_IDS.includes(parts[2]) ? parts[2] : 'komis' } };
  }
  if (name === 'navigator') return { name, params: parts[1] ? { pilot: parts[1] } : {} };
  if (name === 'calendar') return { name, params: /^\d{4}-\d{2}-\d{2}$/.test(parts[1] || '') ? { date: parts[1] } : {} };
  if (name === 'flights') return { name, params: parts[1] ? { date: parts[1] } : {} };
  if (ROUTE_NAMES.includes(name) || EXTRA_ROUTES.includes(name)) return { name, params: {} };
  return { name: 'dashboard', params: {} };
}

/** Складає hash за назвою маршруту й параметрами (обернено до parseRoute). */
export function buildRoute(name, params = {}) {
  const enc = encodeURIComponent;
  if (name === 'pilot') {
    if (!params.id) return '#/pilots';
    const tab = TAB_IDS.includes(params.tab) ? params.tab : 'komis';
    return `#/pilot/${enc(params.id)}/${tab}`;
  }
  if (name === 'navigator') return params.pilot ? `#/navigator/${enc(params.pilot)}` : '#/navigator';
  if (name === 'calendar') return params.date ? `#/calendar/${enc(params.date)}` : '#/calendar';
  if (name === 'flights') return params.date ? `#/flights/${enc(params.date)}` : '#/flights';
  return ROUTE_NAMES.includes(name) || EXTRA_ROUTES.includes(name) ? `#/${name}` : '#/dashboard';
}

/** Залишено для старих тестів і підпису: вкладка профілю, а не пункт меню. */
export const SOLO_PILOTS_LABEL = 'Комісація';

/**
 * Пункти навігації. Без підлеглих друга вкладка — «Профіль» (особистий облік).
 * З підлеглими — «Пілоти»; якщо пілот один, пункт одразу відкриває його профіль.
 */
export function navItemsFor(data) {
  const persons = data?.persons || [];
  const self = persons[0] || null;
  const personal = !hasSubordinates(data);
  return NAV_ITEMS.map(item => {
    if (item.route !== 'pilots') return { ...item, target: { name: item.route, params: {} } };
    if (personal) {
      return self
        ? { ...item, label: 'Профіль', target: { name: 'pilot', params: { id: self.id, tab: 'komis' } } }
        : { ...item, label: 'Профіль', target: { name: 'pilots', params: {} } };
    }
    if (persons.length === 1) return { ...item, target: { name: 'pilot', params: { id: self.id, tab: 'komis' } } };
    return { ...item, target: { name: 'pilots', params: {} } };
  });
}

/** Який пункт сайдбару підсвічувати для маршруту (профіль → «Колектив»). */
export function navFor(route) {
  if (route?.name === 'pilot') return 'pilots';
  if (route?.name === 'timing' || route?.name === 'sheet') return 'navigator';
  return route?.name || 'dashboard';
}

/** Куди веде «Назад» з вкладеного екрана. Головні вкладки кнопки не мають. */
export function backTarget(route, data) {
  const name = route?.name;
  if (name === 'timing' || name === 'sheet') return { name: 'navigator', params: {} };
  if (name === 'pilot' && hasSubordinates(data)) return { name: 'pilots', params: {} };
  if (['calendar', 'chrono', 'sunmoon', 'import', 'reminders', 'leaves', 'settings', 'about'].includes(name)) {
    return { name: 'more', params: {} };
  }
  return null;
}

// ───────────────────────────── Дата, «незбережені зміни» ─────────────────────────────

/** Сьогоднішня дата за годинником пристрою (локальні рік/місяць/день) у форматі ISO. */
export function todayIso(now = new Date()) {
  return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Відбиток даних для порівняння зі збереженим станом. */
export function fingerprint(data) {
  return JSON.stringify(data);
}

/** Чи відрізняються дані від збережених (відбиток збереженого стану — savedFp). */
export function isDirty(data, savedFp) {
  return fingerprint(data) !== savedFp;
}

/**
 * Застосовує зміну. `fn(data)` може повернути: редуктор-результат { ok, data, … } (при ok:false
 * дані не змінюються), новий об'єкт даних (з масивом persons) або нічого (тоді fn змінила
 * копію). fn отримує структурну копію, тож помилка всередині не псує поточний стан.
 */
export function applyMutation(data, fn) {
  const draft = structuredClone(data);
  const out = fn(draft);
  if (out && typeof out === 'object' && 'ok' in out) {
    return out.ok === false ? { ok: false, data, result: out } : { ok: true, data: out.data ?? draft, result: out };
  }
  if (out && typeof out === 'object' && Array.isArray(out.persons)) return { ok: true, data: out, result: out };
  return { ok: true, data: draft, result: out };
}

// ───────────────────────────── Допоміжне ─────────────────────────────

const fail = errors => ({ ok: false, errors: Array.isArray(errors) ? errors : [errors] });
const text = value => (value === undefined || value === null ? '' : String(value).trim());
const orNull = value => (text(value) === '' ? null : text(value));

/** Контекст для функцій fly-core: перевірки й налаштування з даних. */
export function coreCtx(data) {
  return { checks: data.checks, settings: data.unit?.settings };
}

/** Налаштування з усіма типовими значеннями плюс поля частини, потрібні екранам. */
export function effectiveSettings(data) {
  const raw = data.unit?.settings || {};
  return {
    ...resolveSettings(raw),
    onbCriterionPercent: Number.isInteger(raw.onbCriterionPercent) ? raw.onbCriterionPercent : 50,
    timezone: raw.timezone || 'Europe/Kyiv',
    airfieldLat: Number.isFinite(raw.airfieldLat) ? raw.airfieldLat : null,
    airfieldLon: Number.isFinite(raw.airfieldLon) ? raw.airfieldLon : null,
    airfield: data.unit?.airfield || '',
    unitName: data.unit?.name || '',
    // «я» для «ДАШБОРД»: лише якщо така особа ще є в списку
    mePersonId: raw.mePersonId && personById(data, raw.mePersonId) ? raw.mePersonId : null,
  };
}

function personById(data, id) {
  return (data.persons || []).find(p => p.id === id) || null;
}

const dateError = 'Вкажіть дату у форматі дд.мм.рррр.';

// ───────────────────────────── Пілоти ─────────────────────────────

function validatePersonFields(data, input, selfId = null) {
  const errors = [];
  const callsign = text(input.callsign);
  if (!callsign) errors.push('Вкажіть позивний.');
  else if (callsign.length > MAX_CALLSIGN_LEN) errors.push(`Позивний задовгий (понад ${MAX_CALLSIGN_LEN} символів): вкажіть позивний, а не повне ім'я.`);
  else if (data.persons.some(p => p.id !== selfId && p.callsign.toLowerCase() === callsign.toLowerCase())) errors.push(`Позивний «${callsign}» уже є в списку.`);
  if (!ROLES.includes(input.role)) errors.push(`Роль має бути однією з: ${ROLES.join(', ')}.`);
  if (input.classQual !== undefined && input.classQual !== null && !CLASS_QUALS.includes(input.classQual)) errors.push('Невідомий клас.');
  if (input.aircraftKind !== undefined && input.aircraftKind !== null && !AIRCRAFT_KINDS.includes(input.aircraftKind)) errors.push('Невідомий вид ПС.');
  if (text(input.note).length > MAX_NOTE_LEN) errors.push(`Примітка задовга (понад ${MAX_NOTE_LEN} символів).`);
  return errors;
}

/** Додає пілота. Поля: callsign, role, classQual, aircraftKind, aircraftType, link, instructor, note. */
export function addPerson(data, input = {}) {
  const errors = validatePersonFields(data, input);
  if (errors.length) return fail(errors);
  const id = nextId('p', data.persons);
  const person = {
    id,
    callsign: text(input.callsign),
    role: input.role,
    classQual: input.classQual ?? 'none',
    link: orNull(input.link),
    aircraftKind: input.aircraftKind ?? 'helicopter',
    aircraftType: orNull(input.aircraftType),
    instructor: input.instructor === true,
    note: orNull(input.note),
    medical: [],
    article205: {},
    ovp: null,
    jumps: [],
    jumpExemptUntil: null,
  };
  return { ok: true, id, data: { ...data, persons: [...data.persons, person] } };
}

/** Змінює поля пілота; при перейменуванні позивного оновлює екіпажі в польотах. */
export function updatePerson(data, id, patch = {}) {
  const person = personById(data, id);
  if (!person) return fail('Пілота не знайдено.');
  const next = { ...person };
  for (const key of ['callsign', 'role', 'classQual', 'aircraftKind', 'instructor']) {
    if (patch[key] !== undefined) next[key] = patch[key];
  }
  for (const key of ['link', 'aircraftType', 'note']) {
    if (patch[key] !== undefined) next[key] = orNull(patch[key]);
  }
  if (patch.jumpExemptUntil !== undefined) {
    const date = orNull(patch.jumpExemptUntil) === null ? null : normalizeDate(patch.jumpExemptUntil);
    if (patch.jumpExemptUntil && !date) return fail(dateError);
    next.jumpExemptUntil = date;
  }
  next.callsign = text(next.callsign);
  const errors = validatePersonFields(data, next, id);
  if (errors.length) return fail(errors);
  let flights = data.flights;
  if (next.callsign !== person.callsign) {
    flights = data.flights.map(f => (Array.isArray(f.crew) && f.crew.includes(person.callsign)
      ? { ...f, crew: f.crew.map(name => (name === person.callsign ? next.callsign : name)) } : f));
  }
  return { ok: true, data: { ...data, flights, persons: upsertById(data.persons, next) } };
}

/** Видаляє пілота з його перевірками й допусками (польоти лишаються без посилання). */
export function deletePerson(data, id, { confirmed = false } = {}) {
  if (!confirmed) return fail('Видалення потрібно підтвердити.');
  if (!personById(data, id)) return fail('Пілота не знайдено.');
  const next = removePerson(data, id);
  // Видалили «я» — прибираємо й «Мій позивний», щоб новий пілот із тим самим id не став «мною».
  if (next.unit?.settings?.mePersonId === id) {
    const settings = { ...next.unit.settings };
    delete settings.mePersonId;
    next.unit = { ...next.unit, settings };
  }
  return { ok: true, data: next };
}

// ───────────────────────────── Перевірки ─────────────────────────────

/** Види записів, що вносяться через «Внести перевірку». */
export function entryKinds(person) {
  const kinds = [
    { id: 'medical:ВЛК', label: 'ВЛК' },
    { id: 'medical:ПМО', label: 'ПМО' },
    { id: 'article205', label: 'Стаття 205' },
    { id: 'ovp', label: 'ОВП' },
    { id: 'jump', label: 'Стрибок з парашутом' },
  ];
  for (const type of checkTypesForPerson(person)) kinds.push({ id: `check:${type.id}`, label: type.label });
  return kinds;
}

/**
 * Вносить перевірку пілота. entry: { kind, date, direction?, acceptedBy?, note? };
 * kind: 'medical:ВЛК' | 'medical:ПМО' | 'article205' (з direction) | 'ovp' | 'jump' | 'check:<вид>'.
 */
export function recordCheck(data, personId, entry = {}) {
  const person = personById(data, personId);
  if (!person) return fail('Оберіть пілота.');
  const date = normalizeDate(entry.date);
  if (!date) return fail(dateError);
  if (text(entry.note).length > MAX_NOTE_LEN) return fail(`Примітка задовга (понад ${MAX_NOTE_LEN} символів).`);
  const kind = String(entry.kind || '');
  let nextPerson = { ...person };
  let checks = data.checks;
  if (kind.startsWith('medical:')) {
    const medKind = kind.slice('medical:'.length);
    if (!MEDICAL_KINDS.includes(medKind)) return fail('Невідомий вид медичного огляду.');
    const old = Array.isArray(person.medical) ? person.medical : [];
    nextPerson.medical = old.some(e => e.kind === medKind && e.date === date) ? old : [...old, { kind: medKind, date }];
  } else if (kind === 'article205') {
    const old = person.article205 && typeof person.article205 === 'object' ? person.article205 : {};
    nextPerson.article205 = {
      ...old,
      date,
      acceptedBy: orNull(entry.acceptedBy) ?? (typeof old.acceptedBy === 'string' ? old.acceptedBy : null),
    };
  } else if (kind === 'ovp') {
    nextPerson.ovp = { date };
  } else if (kind === 'jump') {
    const old = Array.isArray(person.jumps) ? person.jumps : [];
    nextPerson.jumps = old.some(j => j.date === date) ? old : [...old, { date }];
  } else if (kind.startsWith('check:')) {
    const type = checkTypeById(kind.slice('check:'.length));
    if (!type) return fail('Невідомий вид перевірки.');
    if (!checkTypesForPerson(person).some(t => t.id === type.id)) return fail(`Перевірка «${type.label}» не передбачена для ролі ${person.role}.`);
    checks = [...data.checks, { id: nextId('c', data.checks), personId, kind: type.id, date, note: orNull(entry.note) }];
  } else {
    return fail('Оберіть вид перевірки.');
  }
  return { ok: true, data: { ...data, checks, persons: upsertById(data.persons, nextPerson) } };
}

const MAX_TRAINING_CUSTOM = 8;
const MAX_TRAINING_LABEL = 80;

/**
 * Рівень підготовки: позначені допуски (у порядку довідника) і власні пункти.
 * Лише довідково — не змінює строки й не забороняє польоти.
 */
export function setTraining(data, personId, input = {}) {
  const person = personById(data, personId);
  if (!person) return fail('Пілота не знайдено.');
  const ids = [];
  for (const raw of Array.isArray(input.ids) ? input.ids : []) {
    const id = String(raw);
    if (!admissionKindById(id) || ids.includes(id)) continue;
    ids.push(id);
  }
  const order = new Map(admissionKindsForRole(person.role).map((kind, index) => [kind.id, index]));
  ids.sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999));
  const custom = [];
  for (const raw of Array.isArray(input.custom) ? input.custom : []) {
    const label = text(raw);
    if (!label) continue;
    if (label.length > MAX_TRAINING_LABEL) return fail(`Свій пункт задовгий (понад ${MAX_TRAINING_LABEL} символів).`);
    if (custom.length >= MAX_TRAINING_CUSTOM) return fail(`Своїх пунктів може бути не більше ${MAX_TRAINING_CUSTOM}.`);
    if (!custom.includes(label)) custom.push(label);
  }
  const instructor = input.instructor === undefined ? person.training?.instructor === true : input.instructor === true;
  return { ok: true, data: { ...data, persons: upsertById(data.persons, { ...person, training: { ids, custom, instructor } }) } };
}

/** Видаляє запис із колекції перевірок (потрібне підтвердження). */
export function deleteCheck(data, id, { confirmed = false } = {}) {
  if (!confirmed) return fail('Видалення потрібно підтвердити.');
  if (!data.checks.some(c => c.id === id)) return fail('Запис не знайдено.');
  return { ok: true, data: { ...data, checks: removeById(data.checks, id) } };
}

// ───────────────────────────── Допуски ─────────────────────────────

/**
 * Відмічає допуск пілота (самовідмітка без затвердження). Якщо такий вид у цей час доби вже є,
 * оновлює його дату (повторна відмітка).
 */
export function addAdmission(data, input = {}) {
  const person = personById(data, input.personId);
  if (!person) return fail('Оберіть пілота.');
  const kind = admissionKindById(input.kind);
  if (!kind) return fail('Оберіть вид допуску.');
  if (!kind.roles.includes(person.role)) return fail(`Допуск «${kind.label}» не передбачено для ролі ${person.role}.`);
  const dayNight = input.dayNight === 'night' ? 'night' : 'day';
  const existing = data.admissions.find(a => a.personId === person.id && a.kind === kind.id && (a.dayNight === 'night' ? 'night' : 'day') === dayNight);
  if (existing) {
    const renewed = renewAdmission(existing, { date: input.grantedAt, exercise: orNull(input.exercise), orderRef: orNull(input.orderRef) });
    if (!renewed) return fail(dateError);
    return { ok: true, id: existing.id, data: { ...data, admissions: upsertById(data.admissions, renewed) } };
  }
  const made = createAdmission({
    id: nextId('a', data.admissions),
    personId: person.id,
    kind: kind.id,
    dayNight,
    exercise: orNull(input.exercise),
    grantedAt: input.grantedAt,
    orderRef: orNull(input.orderRef),
  });
  if (!made.ok) return fail(made.errors);
  return { ok: true, id: made.value.id, data: { ...data, admissions: [...data.admissions, made.value] } };
}

/** Повторна відмітка допуску після контрольного польоту: нова дата, статус «дійсний». */
export function renewAdmissionRecord(data, id, { date, exercise = null, orderRef = null } = {}) {
  const admission = data.admissions.find(a => a.id === id);
  if (!admission) return fail('Допуск не знайдено.');
  const renewed = renewAdmission(admission, { date, exercise: orNull(exercise), orderRef: orNull(orderRef) });
  if (!renewed) return fail(dateError);
  return { ok: true, data: { ...data, admissions: upsertById(data.admissions, renewed) } };
}

/** Пілот сам позначає допуск втраченим. */
export function markAdmissionLost(data, id) {
  const admission = data.admissions.find(a => a.id === id);
  if (!admission) return fail('Допуск не знайдено.');
  return { ok: true, data: { ...data, admissions: upsertById(data.admissions, { ...admission, status: 'lost' }) } };
}

export function deleteAdmission(data, id, { confirmed = false } = {}) {
  if (!confirmed) return fail('Видалення потрібно підтвердити.');
  if (!data.admissions.some(a => a.id === id)) return fail('Допуск не знайдено.');
  return { ok: true, data: { ...data, admissions: removeById(data.admissions, id) } };
}

/** Повна кількість повних місяців між останнім використанням допуску й сьогодні (≥ 0). */
export function breakMonths(evaluation, today) {
  if (!evaluation?.lastUseDate) return null;
  const days = diffDays(evaluation.lastUseDate, today);
  return Number.isNaN(days) ? null : Math.max(0, Math.floor(days / 30.4375));
}

/** «7 місяців» за числом. */
export function pluralMonths(n) {
  const abs = Math.abs(n);
  const last2 = abs % 100;
  const last = abs % 10;
  if (last2 >= 11 && last2 <= 14) return 'місяців';
  if (last === 1) return 'місяць';
  if (last >= 2 && last <= 4) return 'місяці';
  return 'місяців';
}

/**
 * Рядки таблиці допусків пілота: кожен вид за роллю; для виду з записами — рядок на запис
 * (день/ніч), без записів — один рядок зі статусом null («Немає даних»).
 */
export function admissionRows(person, data, today) {
  const evaluated = evaluateAdmissions(person, data.admissions, data.flights, today);
  const rows = [];
  for (const kind of admissionKindsForRole(person.role)) {
    const records = evaluated.filter(item => item.admission.kind === kind.id);
    const dayList = kind.exercises.day.join(' / ');
    const nightList = kind.exercises.night.join(' / ');
    const exercisesText = [dayList, nightList].filter(Boolean).join(' · ') || '—';
    if (!records.length) {
      rows.push({ kind, admission: null, evaluation: null, status: null, exercisesText, hint: null });
      continue;
    }
    for (const { admission, evaluation } of records) {
      rows.push({ kind, admission, evaluation, status: evaluation.status, exercisesText, hint: evaluation.hint || null });
    }
  }
  return rows;
}

/**
 * Допуски, які втрачаються через перерву в польотах: їхні строки живуть у «Комісації»
 * разом із ВЛК. Показуємо позначені в рівні підготовки і ті, на які вже є запис.
 */
export function lapsingAdmissionRows(person, data, today) {
  const marked = new Set(person?.training?.ids || []);
  return admissionRows(person, data, today).filter(row => row.kind.rule && (marked.has(row.kind.id) || row.admission));
}

/** Втрачені допуски пілота з підказкою вправи й тривалістю перерви. */
export function lostAdmissions(person, data, today) {
  return admissionRows(person, data, today)
    .filter(row => row.status === 'lost')
    .map(row => ({
      row,
      label: row.kind.label,
      dayNight: row.admission.dayNight === 'night' ? 'night' : 'day',
      months: breakMonths(row.evaluation, today),
      hint: row.hint || renewalHint(row.kind.id, row.admission.dayNight),
    }));
}

// ───────────────────────────── Польоти, зміни ─────────────────────────────

function ensureShift(data, date) {
  const found = data.shifts.find(s => s.date === date);
  if (found) return { data, shift: found };
  const shift = { id: nextId('s', data.shifts), date, name: `Льотна зміна ${formatDate(date)}`, note: null };
  return { data: { ...data, shifts: [...data.shifts, shift] }, shift };
}

/**
 * Додає політ (запис льотної книжки або хронометражу). input: personId, date, exercise, count,
 * airtime 'Г:ХХ', dayNight, meteo, aircraftType, tailNumber, crew[], note, source.
 * Зміну за датою створює, якщо її немає.
 */
export function addFlight(data, input = {}) {
  const person = input.personId ? personById(data, input.personId) : null;
  if (input.personId && !person) return fail('Пілота не знайдено.');
  if (!person && !(Array.isArray(input.crew) && input.crew.length)) return fail('Оберіть пілота.');
  const crew = Array.isArray(input.crew) && input.crew.length ? input.crew.map(text).filter(Boolean) : [person.callsign];
  if (person && !crew.includes(person.callsign)) crew.unshift(person.callsign);
  const date = normalizeDate(input.date);
  const prepared = {
    ...input,
    date,
    crew,
    count: input.count === '' || input.count === undefined ? 1 : Number(input.count),
    source: input.source || 'logbook',
    personId: person ? person.id : null,
    aircraftType: orNull(input.aircraftType) ?? person?.aircraftType ?? null,
    tailNumber: orNull(input.tailNumber),
    note: orNull(input.note),
    meteo: orNull(input.meteo),
  };
  if (!prepared.airtime && prepared.airtimeMin === undefined) delete prepared.airtime;
  const normalized = normalizeFlight(prepared);
  if (!normalized.ok) return fail(normalized.errors);
  if (text(input.note).length > MAX_NOTE_LEN) return fail(`Примітка задовга (понад ${MAX_NOTE_LEN} символів).`);
  const withShift = ensureShift(data, normalized.value.date);
  const id = nextId('f', withShift.data.flights);
  const flight = { ...normalized.value, id, shiftId: withShift.shift.id };
  return { ok: true, id, data: { ...withShift.data, flights: [...withShift.data.flights, flight] } };
}

function withTimings(data) {
  return Array.isArray(data.timings) ? data : { ...data, timings: [] };
}

/** Відкритий хронометраж на дату або новий порожній запис. */
export function openTiming(data, date) {
  const base = withTimings(data);
  const found = base.timings.find(item => item.date === date && item.status === 'open');
  if (found) return { ok: true, id: found.id, data: base };
  const id = nextId('t', base.timings);
  const timing = { id, date, status: 'open', note: null, exercise: '', logged: false, events: [] };
  return { ok: true, id, data: { ...base, timings: [...base.timings, timing] } };
}

/** Мітка часу в хронометраж дати. Створює запис дня, якщо його ще немає. */
export function logTimingEvent(data, date, event) {
  const opened = openTiming(data, date);
  const timing = opened.data.timings.find(item => item.id === opened.id);
  const applied = applyTimingEvent(timing, event);
  if (!applied.ok) return fail(applied.error);
  return { ok: true, id: opened.id, data: { ...opened.data, timings: upsertById(opened.data.timings, applied.timing) } };
}

/** Поля дня хронометражу: номер вправи, пасажири, примітка, день/ніч. */
export function setTimingMeta(data, id, patch = {}) {
  const timing = (data.timings || []).find(item => item.id === id);
  if (!timing) return fail('Хронометраж не знайдено.');
  const next = { ...timing };
  if (patch.exercise !== undefined) next.exercise = String(patch.exercise || '').trim();
  if (patch.remark !== undefined) next.remark = String(patch.remark || '').trim().slice(0, 200);
  if (patch.dayNight === 'night' || patch.dayNight === 'day') next.dayNight = patch.dayNight;
  if (patch.passengers !== undefined) {
    const raw = String(patch.passengers ?? '').trim();
    if (!raw) next.passengers = null;
    else {
      const count = Number(raw);
      if (!Number.isInteger(count) || count < 0 || count > 99) return fail('Пасажири: ціле число від 0 до 99.');
      next.passengers = count;
    }
  }
  return { ok: true, data: { ...data, timings: upsertById(data.timings, next) } };
}

export function setTimingExercise(data, id, exercise) {
  const timing = (data.timings || []).find(item => item.id === id);
  if (!timing) return fail('Хронометраж не знайдено.');
  return { ok: true, data: { ...data, timings: upsertById(data.timings, { ...timing, exercise: String(exercise || '') }) } };
}

export function patchTimingEvent(data, timingId, eventId, patch) {
  const timing = (data.timings || []).find(item => item.id === timingId);
  if (!timing) return fail('Хронометраж не знайдено.');
  const next = editTimingEvent(timing, eventId, patch);
  return { ok: true, data: { ...data, timings: upsertById(data.timings, next) } };
}

/**
 * Підтверджує день: примітка «виконання польотних завдань» і запис завершених польотів у книжку.
 * Повторне підтвердження нічого не дублює.
 */
export function confirmTiming(data, id, personId = null, meta = null) {
  let source = data;
  if (meta) {
    const saved = setTimingMeta(source, id, meta);
    if (!saved.ok) return saved;
    source = saved.data;
  }
  const timing = (source.timings || []).find(item => item.id === id);
  if (!timing) return fail('Хронометраж не знайдено.');
  if (timing.status === 'confirmed') return { ok: true, data: source, id };
  const confirmed = confirmTimingRecord(timing);
  let next = { ...source, timings: upsertById(source.timings, confirmed) };
  const person = (personId ? next.persons.find(item => item.id === personId) : null) || next.persons[0];
  let logged = Boolean(person);
  if (person) {
    for (const flight of timingFlights(confirmed)) {
      if (flight.minutes === null) continue;
      const added = addFlight(next, {
        personId: person.id,
        date: confirmed.date,
        exercise: flight.exercise || confirmed.exercise || null,
        count: 1,
        airtimeMin: flight.minutes,
        source: 'timekeeper',
        note: TIMING_NOTE,
      });
      if (!added.ok) { logged = false; continue; }
      next = added.data;
    }
  } else logged = false;
  next = { ...next, timings: upsertById(next.timings, { ...confirmed, logged }) };
  return { ok: true, data: next, id };
}

export function saveSheet(data, sheet) {
  const list = Array.isArray(data.sheets) ? data.sheets : [];
  const id = sheet.id || nextId('sh', list);
  const record = { ...sheet, id };
  return { ok: true, id, data: { ...data, sheets: upsertById(list, record) } };
}

/**
 * Коригує наявний політ без зміни ID, джерела або сторонніх метаданих.
 * Імпортований файл залишається недоторканим: змінюється лише запис профілю.
 * Зміна дати прив'язує запис до відповідної льотної зміни.
 */
export function updateFlight(data, id, patch = {}) {
  const current = data.flights.find(flight => flight.id === id);
  if (!current) return fail('Запис польоту не знайдено.');

  const personId = Object.hasOwn(patch, 'personId') ? patch.personId || null : current.personId ?? null;
  const person = personId ? personById(data, personId) : null;
  if (personId && !person) return fail('Пілота не знайдено.');

  const requestedCrew = patch.crew === undefined ? current.crew : patch.crew;
  if (!Array.isArray(requestedCrew)) return fail('Екіпаж має бути списком позивних.');
  const crew = requestedCrew.map(text).filter(Boolean);
  if (person && !crew.includes(person.callsign)) crew.unshift(person.callsign);
  if (!crew.length) return fail('Вкажіть пілота або екіпаж.');
  if (crew.some(callsign => callsign.length > MAX_CALLSIGN_LEN)) {
    return fail(`Позивний екіпажу задовгий (понад ${MAX_CALLSIGN_LEN} символів).`);
  }

  const field = (name, previous) => Object.hasOwn(patch, name) ? patch[name] : previous;
  const next = {
    ...current,
    date: field('date', current.date),
    personId,
    crew,
    exercise: field('exercise', current.exercise),
    count: field('count', current.count),
    dayNight: field('dayNight', current.dayNight),
    meteo: Object.hasOwn(patch, 'meteo') ? orNull(patch.meteo) : current.meteo,
    aircraftType: orNull(field('aircraftType', current.aircraftType)),
    tailNumber: orNull(field('tailNumber', current.tailNumber)),
    note: orNull(field('note', current.note)),
    // Історичні імпортовані записи зберігають оригінальне джерело.
    source: current.source,
  };
  if (Object.hasOwn(patch, 'airtime')) {
    // normalizeFlight віддає пріоритет airtimeMin: його треба скинути,
    // інакше редагування тривалості не вплине на підсумки.
    next.airtimeMin = null;
    next.airtime = patch.airtime;
  }
  if (text(next.note).length > MAX_NOTE_LEN) {
    return fail(`Примітка задовга (понад ${MAX_NOTE_LEN} символів).`);
  }

  const normalized = normalizeFlight(next);
  if (!normalized.ok) return fail(normalized.errors);
  const withShift = ensureShift(data, normalized.value.date);
  const revised = {
    ...current, ...normalized.value,
    id: current.id,
    source: current.source ?? normalized.value.source,
    shiftId: withShift.shift.id,
  };
  return {
    ok: true,
    id: current.id,
    data: { ...withShift.data, flights: upsertById(withShift.data.flights, revised) },
  };
}

export function deleteFlight(data, id, { confirmed = false } = {}) {
  if (!confirmed) return fail('Видалення потрібно підтвердити.');
  if (!data.flights.some(f => f.id === id)) return fail('Запис польоту не знайдено.');
  return { ok: true, data: { ...data, flights: removeById(data.flights, id) } };
}

// ───────────────────────────── Розрахунки штурмана ─────────────────────────────

/** Копія опису польоту без імен осіб і без значень, що не переживають JSON (NaN, undefined). */
export function sanitizeNavFlight(flight) {
  const copy = JSON.parse(JSON.stringify(flight ?? {}, (key, value) => (typeof value === 'number' && !Number.isFinite(value) ? null : value)));
  for (const key of NAV_FLIGHT_NAME_FIELDS) delete copy[key];
  return copy;
}

function checkNavRecord(record) {
  const probe = { ...createEmpty(), navFlights: [record] };
  const result = validate(probe);
  return result.ok ? null : result.errors.map(e => e.message);
}

/** Додає збережений розрахунок штурмана. input: title, flight, savedAt (ISO, необов'язково). */
export function addNavFlight(data, input = {}) {
  const title = text(input.title);
  if (!title) return fail('Вкажіть назву розрахунку.');
  if (title.length > MAX_NAV_TITLE_LEN) return fail(`Назва задовга (понад ${MAX_NAV_TITLE_LEN} символів).`);
  if (!input.flight || typeof input.flight !== 'object' || Array.isArray(input.flight)) return fail('Немає даних розрахунку.');
  const list = data.navFlights || [];
  const id = nextId('n', list);
  const record = { id, title, flight: sanitizeNavFlight(input.flight) };
  if (text(input.savedAt)) record.savedAt = text(input.savedAt);
  const errors = checkNavRecord(record);
  if (errors) return fail(errors);
  return { ok: true, id, data: { ...data, navFlights: [...list, record] } };
}

/** Змінює назву й/або розрахунок збереженого запису (patch: title, flight, savedAt). */
export function updateNavFlight(data, id, patch = {}) {
  const current = (data.navFlights || []).find(n => n.id === id);
  if (!current) return fail('Збережений розрахунок не знайдено.');
  const record = { ...current };
  if (patch.title !== undefined) {
    record.title = text(patch.title);
    if (!record.title) return fail('Вкажіть назву розрахунку.');
    if (record.title.length > MAX_NAV_TITLE_LEN) return fail(`Назва задовга (понад ${MAX_NAV_TITLE_LEN} символів).`);
  }
  if (patch.flight !== undefined) record.flight = sanitizeNavFlight(patch.flight);
  if (patch.savedAt !== undefined) record.savedAt = text(patch.savedAt);
  if (!record.savedAt) delete record.savedAt;
  const errors = checkNavRecord(record);
  if (errors) return fail(errors);
  return { ok: true, data: { ...data, navFlights: upsertById(data.navFlights, record) } };
}

export function removeNavFlight(data, id, { confirmed = false } = {}) {
  if (!confirmed) return fail('Видалення потрібно підтвердити.');
  if (!(data.navFlights || []).some(n => n.id === id)) return fail('Збережений розрахунок не знайдено.');
  return { ok: true, data: { ...data, navFlights: removeById(data.navFlights, id) } };
}

// ───────────────────────────── Позначки календаря ─────────────────────────────

/** Ключ профілю для незмінної копії даних версії 1 перед оновленням (історична назва). */
export const MIGRATION_BACKUP_KEY = 'easyfly.backup.v1';

/** Ключ резервної копії даних версії from: easyfly.backup.v1, easyfly.backup.v2… */
export function migrationBackupKey(from) {
  return `easyfly.backup.v${from}`;
}

/**
 * Що записати як резервну копію перед першим збереженням оновлених даних профілю:
 * { key, value } або null (не міграція, немає сирого запису чи копія цієї версії вже є).
 */
export function migrationBackup({ migratedFrom, raw, existing } = {}) {
  if (!Number.isInteger(migratedFrom) || migratedFrom < 1 || typeof raw !== 'string' || raw === '' || existing) return null;
  return { key: migrationBackupKey(migratedFrom), value: raw };
}

/** Перевіряє позначки в контексті даних; → масив повідомлень або null. */
function checkMarks(data, marks) {
  const result = validate({ ...data, marks });
  const errors = result.errors.filter(e => e.path.startsWith('marks'));
  return errors.length ? errors.map(e => e.message) : null;
}

const meId = data => effectiveSettings(data).mePersonId;

/** Додає позначку «я». input: kind, from, to (порожнє — як from), note. */
export function addMark(data, input = {}) {
  const personId = meId(data);
  if (!personId) return fail('Спершу оберіть себе в Налаштуваннях.');
  const list = data.marks || [];
  const id = nextId('m', list);
  const from = text(input.from);
  const record = { id, personId, kind: text(input.kind), from, to: text(input.to) || from };
  if (orNull(input.note)) record.note = text(input.note);
  const marks = [...list, record];
  const errors = checkMarks(data, marks);
  if (errors) return fail(errors);
  return { ok: true, id, data: { ...data, marks } };
}

/** Змінює позначку «я» (patch: kind, from, to, note; порожня примітка прибирається). */
export function updateMark(data, id, patch = {}) {
  const current = (data.marks || []).find(m => m.id === id && m.personId === meId(data));
  if (!current) return fail('Позначку не знайдено.');
  const record = { ...current };
  for (const key of ['kind', 'from', 'to']) if (patch[key] !== undefined) record[key] = text(patch[key]);
  if (patch.note !== undefined) {
    if (orNull(patch.note)) record.note = text(patch.note); else delete record.note;
  }
  const marks = upsertById(data.marks, record);
  const errors = checkMarks(data, marks);
  if (errors) return fail(errors);
  return { ok: true, data: { ...data, marks } };
}

/** Видаляє позначку «я» (з підтвердженням). */
export function deleteMark(data, id, { confirmed = false } = {}) {
  if (!confirmed) return fail('Видалення потрібно підтвердити.');
  if (!(data.marks || []).some(m => m.id === id && m.personId === meId(data))) return fail('Позначку не знайдено.');
  return { ok: true, data: { ...data, marks: removeById(data.marks, id) } };
}

// ───────────────────────────── Відпустки ─────────────────────────────

function normalizeLeaveInput(data, input, current = null) {
  const errors = [];
  const personId = input.personId ?? current?.personId;
  const person = personById(data, personId);
  if (!person) errors.push('Оберіть пілота.');
  const kind = input.kind ?? current?.kind ?? 'basic';
  if (!LEAVE_KIND_IDS.includes(kind)) errors.push('Оберіть вид відпустки.');
  const from = normalizeDate(input.from ?? current?.from);
  const givenTo = input.to === undefined || input.to === null || String(input.to).trim() === ''
    ? null
    : normalizeDate(input.to);
  const to = givenTo || (input.to === undefined ? normalizeDate(current?.to) : null) || (from ? addDays(from, LEAVE_PART_DAYS - 1) : null);
  if (!from) errors.push('Вкажіть дату початку у форматі дд.мм.рррр.');
  if (input.to !== undefined && input.to !== null && String(input.to).trim() !== '' && !givenTo) errors.push('Дата закінчення має бути у форматі дд.мм.рррр.');
  if (!to && from) errors.push('Не вдалося порахувати дату закінчення.');
  if (from && to && to < from) errors.push('Дата закінчення раніше за дату початку.');
  const status = input.status === undefined ? (current?.status ?? 'planned') : (input.status || 'planned');
  if (!LEAVE_STATUSES.includes(status)) errors.push('Невідомий стан відпустки.');
  const note = input.note === undefined ? (current?.note ?? null) : orNull(input.note);
  if ((note || '').length > MAX_NOTE_LEN) errors.push(`Примітка задовга (понад ${MAX_NOTE_LEN} символів).`);
  if (errors.length) return { errors };
  return { record: { personId: person.id, kind, from, to, status, note } };
}

/** Додає відпустку: personId, kind (basic|ubd|other), from, to (ISO або дд.мм.рррр), status, note. */
export function addLeave(data, input = {}) {
  const made = normalizeLeaveInput(data, input);
  if (made.errors) return fail(made.errors);
  const list = data.leaves || [];
  const id = nextId('l', list);
  const record = { id, ...made.record };
  return { ok: true, id, data: { ...data, leaves: [...list, record] } };
}

/** Змінює відпустку (patch: kind, from, to, status, note; пілот не змінюється). */
export function updateLeave(data, id, patch = {}) {
  const current = (data.leaves || []).find(l => l.id === id);
  if (!current) return fail('Відпустку не знайдено.');
  const made = normalizeLeaveInput(data, { ...patch, personId: current.personId }, current);
  if (made.errors) return fail(made.errors);
  return { ok: true, data: { ...data, leaves: upsertById(data.leaves, { id, ...made.record }) } };
}

export function deleteLeave(data, id, { confirmed = false } = {}) {
  if (!confirmed) return fail('Видалення потрібно підтвердити.');
  if (!(data.leaves || []).some(l => l.id === id)) return fail('Відпустку не знайдено.');
  return { ok: true, data: { ...data, leaves: removeById(data.leaves, id) } };
}

const byFrom = (a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0);

/** Рядок таблиці відпусток: тривалість, застереження, ВЛК/ПМО після, проміжок після попередньої. */
function leaveRow(leave, person, personLeaves, today) {
  const previous = personLeaves.filter(l => l.id !== leave.id && l.to < leave.from).sort((x, y) => (x.to < y.to ? 1 : -1))[0] || null;
  const medical = medicalAfterLeave(person, leave);
  let timing = 'future';
  if (leave.to < today) timing = 'past';
  else if (leave.from <= today) timing = 'current';
  return {
    leave,
    id: leave.id,
    personId: person.id,
    callsign: person.callsign,
    link: person.link || '',
    kind: leaveKindById(leave.kind),
    days: leaveDays(leave.from, leave.to),
    status: leave.status || 'planned',
    warnings: leaveWarnings(leave, personLeaves),
    gapMonths: previous ? wholeMonthsBetween(previous.to, leave.from) : null,
    medical,
    timing,
  };
}

/** Відпустки одного пілота (усі роки), за датою початку. */
export function leaveRows(person, data, today) {
  const own = (data.leaves || []).filter(l => l.personId === person.id).sort(byFrom);
  return own.map(l => leaveRow(l, person, own, today));
}

/** Роки, за які є відпустки, плюс поточний і наступний; за зростанням. */
export function leaveYears(data, today) {
  const years = new Set((data.leaves || []).map(l => String(l.from || '').slice(0, 4)).filter(Boolean));
  const current = Number(String(today).slice(0, 4));
  if (Number.isInteger(current)) { years.add(String(current)); years.add(String(current + 1)); }
  return [...years].sort();
}

/**
 * Графік відпусток частини за рік: рядки за датою початку, підсумки й сітка «пілот × місяць»
 * (rows[].months[0..11] — відпустки, що зачіпають місяць).
 */
export function leaveSchedule(data, year, today) {
  const y = String(year);
  const persons = data.persons || [];
  const all = data.leaves || [];
  const rows = [];
  const grid = [];
  for (const person of persons) {
    const own = all.filter(l => l.personId === person.id).sort(byFrom);
    const inYear = own.filter(l => l.from.slice(0, 4) === y || l.to.slice(0, 4) === y);
    if (!inYear.length) continue;
    const personRows = inYear.map(l => leaveRow(l, person, own, today));
    rows.push(...personRows);
    const months = Array.from({ length: 12 }, (_, i) => {
      const start = `${y}-${String(i + 1).padStart(2, '0')}-01`;
      const end = `${y}-${String(i + 1).padStart(2, '0')}-31`;
      return personRows.filter(r => r.leave.from <= end && r.leave.to >= start);
    });
    grid.push({ personId: person.id, callsign: person.callsign, link: person.link || '', months, totals: leaveTotals(own, y) });
  }
  rows.sort((a, b) => byFrom(a.leave, b.leave) || a.callsign.localeCompare(b.callsign, 'uk'));
  grid.sort((a, b) => a.callsign.localeCompare(b.callsign, 'uk'));
  const warningsCount = rows.filter(r => r.warnings.length).length;
  const medicalCount = rows.filter(r => r.medical?.near).length;
  const totalDays = rows.reduce((sum, r) => sum + (r.days || 0), 0);
  return { year: y, rows, grid, pilots: grid.length, totalDays, warningsCount, medicalCount };
}

/** Дати змін для вибору в хронометражі: усі зміни й сьогодні, за спаданням. */
export function shiftDates(data, today) {
  return [...new Set([...data.shifts.map(s => s.date), ...(today ? [today] : [])])].sort().reverse();
}

/** Звіт зміни за датою: записи, підсумок (shiftSummary) і повідомлення про ліміти. */
export function shiftReport(data, date, today) {
  const shift = data.shifts.find(s => s.date === date) || { id: null, date };
  const flights = flightsOfShift(data.flights, shift).sort((a, b) => String(a.id).localeCompare(String(b.id), 'uk', { numeric: true }));
  const settings = effectiveSettings(data);
  const summary = shiftSummary(flights, { settings: data.unit.settings, persons: data.persons, today, ctx: coreCtx(data) });
  const byPerson = new Map(summary.perPilot.map(p => [p.personId, p]));
  const rows = flights.map(flight => {
    const pilot = byPerson.get(flight.personId ?? null);
    const aero = flight.aerobatics === true || ['20', '120'].includes(String(flight.exercise));
    let state = 'entered';
    if (aero && pilot?.aerobaticsOver) state = 'over';
    else if (aero && pilot?.aerobaticsLimitReached) state = 'limit';
    else if (!Number.isInteger(flight.airtimeMin)) state = 'nodata';
    return { flight, state, limit: settings.aerobaticsLimit };
  });
  const notices = [];
  for (const pilot of summary.perPilot) {
    if (pilot.aerobaticsLimitReached && !pilot.aerobaticsOver) {
      notices.push({
        level: 'soon',
        personId: pilot.personId,
        title: `${pilot.callsign || 'Пілот'} · пілотаж: ${pilot.aerobaticsFlights} ${pilot.aerobaticsFlights === 1 ? 'політ' : pilot.aerobaticsFlights < 5 ? 'польоти' : 'польотів'}`,
        text: `Досягнуто максимум ${pilot.aerobaticsLimit} польоти за льотну зміну. Подальше збільшення — поза встановленим лімітом.`,
      });
    }
  }
  for (const warning of summary.warnings) {
    notices.push({ level: 'overdue', personId: warning.personId, title: warning.message, text: '' });
  }
  return { shift, rows, summary, notices };
}

// ───────────────────────────── Огляд пілотів і картки профілю ─────────────────────────────

const RANK = Object.freeze({ overdue: 3, soon: 2, valid: 1 });

/** Найгірший зі статусів (прострочено › скоро › дійсно); немає даних у жодному — null. */
export function worstStatus(statuses) {
  let best = null;
  for (const status of statuses) {
    if (RANK[status] && (best === null || RANK[status] > RANK[best])) best = status;
  }
  return best;
}

export const CHECK_GROUPS = Object.freeze([
  { key: 'technique', title: 'Техніка пілотування', icon: 'tekhnika-pilotuvannia', ids: ['aerobatics', 'lsh_technique', 'flight_engineer', 'engine_failure', 'restricted_site', 'instructor_seat'] },
  { key: 'instruments', title: 'Прилади', icon: 'prylady', ids: ['instr_backup', 'instr_landing'] },
  { key: 'gmv', title: 'БЗ і навігація на ГМВ', icon: 'bz-hmv', ids: ['combat_nav'] },
]);

function groupState(person, data, today, group) {
  const states = checkStates(person, data.checks, today, data.unit.settings || {}).filter(s => group.ids.includes(s.id));
  return { states, status: worstStatus(states.map(s => s.status)) };
}

/** Рядок таблиці «Колектив»: клітинки-статуси за колонками макета й нальоти. */
export function pilotOverview(person, data, today) {
  const settings = effectiveSettings(data);
  const med = medicalState(person, today, settings.soonDays);
  const art = article205State(person, today, settings);
  const ovp = ovpState(person, today, settings);
  const jumps = jumpsState(person, today, settings);
  const group = key => groupState(person, data, today, CHECK_GROUPS.find(g => g.key === key)).status;
  const cells = {
    medical: med?.status ?? null,
    article205: art?.status ?? null,
    ovp: ovp?.status ?? null,
    technique: group('technique'),
    instruments: group('instruments'),
    gmv: group('gmv'),
    jumps: jumps?.status ?? null,
  };
  const items = personItems(person, today, coreCtx(data));
  const totals = airtimeTotals(person, data.flights, today);
  return {
    person,
    cells,
    lastFlight: lastFlightDate(person, data.flights, today),
    yearAirtime: formatDuration(totals.yearMin),
    hasOverdue: items.some(i => i.status === STATUS.OVERDUE),
    blocked: flightBlockers(person, today, coreCtx(data)).length > 0,
  };
}

/** Фільтр таблиці пілотів: { link, role, query } (пошук за позивним без урахування регістру). */
export function filterPilots(rows, { link = '', role = '', query = '' } = {}) {
  const q = text(query).toLowerCase();
  return rows.filter(row =>
    (!link || row.person.link === link)
    && (!role || row.person.role === role)
    && (!q || row.person.callsign.toLowerCase().includes(q)));
}

function latestMedical(person, kind) {
  const dates = (Array.isArray(person.medical) ? person.medical : [])
    .filter(e => e.kind === kind).map(e => normalizeDate(e.date)).filter(Boolean).sort();
  return dates.length ? dates[dates.length - 1] : null;
}

function leftPhrase(status, left) {
  if (left === null || left === undefined) return '';
  return status === STATUS.OVERDUE ? `${-left} дн.` : `${left} дн.`;
}

/**
 * Картки вкладки «Перевірки»: ВЛК, ПМО, Стаття 205, ОВП, групи перевірок за роллю, Стрибки.
 * Кожна: { key, title, icon, status|null, blocks, lines[], rows[], footer, footerStatus, entryKind }.
 * Немає даних → status null: інтерфейс показує «Немає даних», «Дата не внесена».
 */
export function profileCards(person, data, today) {
  const settings = effectiveSettings(data);
  const cards = [];
  const med = medicalState(person, today, settings.soonDays);

  // ВЛК — раз на 12 місяців, ПМО — раз на 6 (ВЛК зараховується і як черговий медогляд).
  for (const kind of MEDICAL_KINDS) {
    const last = latestMedical(person, kind);
    const card = { key: `medical:${kind}`, title: kind, icon: kind === 'ВЛК' ? 'vlk' : 'pmo', status: null, blocks: false, lines: [], rows: [], footer: null, footerStatus: null, entryKind: `medical:${kind}` };
    if (!med) { cards.push(card); continue; }
    card.lines.push(last ? `Остання дата: ${formatDate(last)}` : 'Дата не внесена');
    const own = kind === 'ВЛК' ? med.vlkDue : med.pmoDue;
    if (kind === 'ПМО' && med.pmoDue >= med.vlkDue) {
      // черговий медогляд закриє ВЛК: окремого строку ПМО до неї немає
      card.status = STATUS.VALID;
      card.footerStatus = STATUS.VALID;
      card.footer = `Наступною — ВЛК до ${formatDate(med.vlkDue)}`;
    } else {
      const status = deadlineStatus(own, today, settings.soonDays);
      const left = daysLeft(own, today);
      card.status = status;
      card.blocks = status === STATUS.OVERDUE;
      card.footerStatus = status;
      card.footer = status === STATUS.OVERDUE
        ? `Прострочено з ${formatDate(own)} · ${leftPhrase(status, left)}`
        : `Наступна ${kind} до ${formatDate(own)} · ${leftPhrase(status, left)}`;
    }
    cards.push(card);
  }

  const art = article205State(person, today, settings);
  const artCard = { key: 'article205', title: 'Стаття 205', icon: 'stattya-205', status: art?.status ?? null, blocks: Boolean(art?.blocks), lines: [], rows: [], footer: null, footerStatus: null, entryKind: 'article205' };
  if (art) {
    artCard.lines.push(`Остання дата: ${formatDate(art.date)}`);
    artCard.footerStatus = art.status;
    artCard.footer = art.status === STATUS.OVERDUE
      ? `Прострочено з ${formatDate(art.dueDate)} · ${leftPhrase(art.status, art.daysLeft)}`
      : `Наступна до ${formatDate(art.dueDate)} · ${leftPhrase(art.status, art.daysLeft)}`;
  } else {
    artCard.lines.push('Дата не внесена');
  }
  cards.push(artCard);

  const ovp = ovpState(person, today, settings);
  const ovpCard = { key: 'ovp', title: 'ОВП', icon: 'ovp', status: ovp?.status ?? null, blocks: Boolean(ovp?.blocks), lines: [], rows: [], footer: null, footerStatus: null, entryKind: 'ovp' };
  if (ovp) {
    ovpCard.lines.push(`Остання дата: ${formatDate(ovp.date)}`);
    ovpCard.footerStatus = ovp.status;
    ovpCard.footer = ovp.status === STATUS.OVERDUE
      ? `Прострочено з ${formatDate(ovp.dueDate)} · ${leftPhrase(ovp.status, ovp.daysLeft)}`
      : `Строк до ${formatDate(ovp.dueDate)} · ${leftPhrase(ovp.status, ovp.daysLeft)}`;
  }
  cards.push(ovpCard);

  for (const group of CHECK_GROUPS) {
    const { states, status } = groupState(person, data, today, group);
    if (!states.length) continue;
    const card = { key: `group:${group.key}`, title: group.title, icon: group.icon, status, blocks: states.some(s => s.status === STATUS.OVERDUE), lines: [], rows: [], footer: null, footerStatus: null, entryKind: `check:${states[0].id}` };
    card.rows = states.map(s => ({
      label: s.label,
      value: s.lastDate ? `${formatDate(s.lastDate)} · до ${formatDate(s.dueDate)}` : 'Дата не внесена',
      status: s.status,
      detail: s.status ? leftPhrase(s.status, s.daysLeft) : '',
      checkId: s.id,
    }));
    const known = states.filter(s => s.dueDate).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1));
    if (known.length) {
      const first = known[0];
      card.footerStatus = first.status;
      card.footer = first.status === STATUS.OVERDUE
        ? `Прострочено з ${formatDate(first.dueDate)} · ${leftPhrase(first.status, first.daysLeft)}`
        : `Найближчий строк: ${formatDate(first.dueDate)} · ${leftPhrase(first.status, first.daysLeft)}`;
      card.entryKind = `check:${first.id}`;
    }
    cards.push(card);
  }

  const jumps = jumpsState(person, today, settings);
  const jumpCard = { key: 'jumps', title: 'Стрибки з парашутом', icon: 'parashut', status: jumps?.status ?? null, blocks: Boolean(jumps?.blocks), lines: [], rows: [], footer: null, footerStatus: null, entryKind: 'jump' };
  if (jumps?.status === 'exempt') {
    jumpCard.lines.push(`Звільнено за медичними рекомендаціями до ${formatDate(jumps.exemptUntil)}`);
  } else if (jumps) {
    jumpCard.lines.push(`Останній стрибок: ${formatDate(jumps.lastDate)}`);
    jumpCard.lines.push(`У ${today.slice(0, 4)} році: ${jumps.yearCount} з ${jumps.yearNorm}`);
    jumpCard.footerStatus = jumps.status;
    jumpCard.footer = jumps.status === STATUS.OVERDUE
      ? `Прострочено з ${formatDate(jumps.dueDate)} · ${leftPhrase(jumps.status, jumps.daysLeft)}`
      : `Наступний не пізніше ${formatDate(jumps.dueDate)} · ${leftPhrase(jumps.status, jumps.daysLeft)}`;
  }
  cards.push(jumpCard);
  return cards;
}

/** Причини заборони польотів для червоної плашки профілю. */
export function blockerBanner(person, data, today) {
  const blockers = flightBlockers(person, today, coreCtx(data));
  if (!blockers.length) return null;
  const days = blockers.map(b => b.daysOverdue).filter(d => d !== null);
  return {
    text: blockers.map(b => b.label.charAt(0).toLowerCase() + b.label.slice(1)).join('; '),
    days: days.length ? Math.max(...days) : null,
  };
}

// ───────────────────────────── Льотна книжка ─────────────────────────────

const MONTH_NOMINATIVE = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const MONTH_GENITIVE = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

/** `2026-10` → «Жовтень 2026». */
export function monthLabel(ym) {
  const [year, month] = String(ym).split('-').map(Number);
  return month >= 1 && month <= 12 ? `${MONTH_NOMINATIVE[month - 1]} ${year}` : String(ym);
}

/** Межі місяця `рррр-мм` → { from, to } (ISO). */
export function monthRange(ym) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(ym));
  if (!match) return { from: null, to: null };
  const year = Number(match[1]);
  const month = Number(match[2]);
  const first = toIso(year, month, 1);
  const next = month === 12 ? toIso(year + 1, 1, 1) : toIso(year, month + 1, 1);
  return { from: first, to: addDays(next, -1) };
}

/**
 * Записи льотної книжки пілота з підсумками. filter: { month: 'рррр-мм'|'', dayNight, exercise }.
 * Річний і загальний наліт — лише за початком обліку в профілі (інакше null → тире).
 */
export function logbookView(person, data, today, filter = {}) {
  const own = flightsOfPerson(data.flights, person).filter(f => f.date <= today);
  const months = [...new Set(own.map(f => f.date.slice(0, 7)))].sort().reverse();
  const range = filter.month ? monthRange(filter.month) : { from: null, to: null };
  const entries = filterLogbook(own, { from: range.from, to: range.to, dayNight: filter.dayNight || undefined, exercise: filter.exercise || undefined });
  const currentMonth = today.slice(0, 7);
  const monthEntries = filterLogbook(own, { ...monthRange(currentMonth) });
  const monthSummary = logbookSummary(monthEntries);
  const totals = airtimeTotals(person, data.flights, today);
  const byDay = { day: 0, night: 0, dayKnown: false, nightKnown: false };
  for (const entry of entries) {
    if (entry.dayNight !== 'day' && entry.dayNight !== 'night') continue;
    if (Number.isInteger(entry.airtimeMin)) {
      byDay[entry.dayNight] += entry.airtimeMin;
      byDay[`${entry.dayNight}Known`] = true;
    }
  }
  return {
    entries,
    months,
    summary: logbookSummary(entries),
    monthLabel: monthLabel(currentMonth),
    monthAirtime: monthSummary.entries ? monthSummary.airtime : null,
    monthIncomplete: monthSummary.unknownAirtimeEntries > 0,
    yearAirtime: formatDuration(totals.yearMin),
    totalAirtime: formatDuration(totals.totalMin),
    dayAirtime: byDay.dayKnown ? formatDuration(byDay.day) : null,
    nightAirtime: byDay.nightKnown ? formatDuration(byDay.night) : null,
    longBreak: longBreakState(person, data.flights, today),
  };
}

// ───────────────────────────── Зведення: календар ─────────────────────────────

/** Кількість подій словами: 1 подія, 2 події, 5 подій. */
export function pluralEvents(n) {
  const abs = Math.abs(n);
  const last2 = abs % 100;
  const last = abs % 10;
  const word = last2 >= 11 && last2 <= 14 ? 'подій' : last === 1 ? 'подія' : last >= 2 && last <= 4 ? 'події' : 'подій';
  return `${n} ${word}`;
}

/** `20–26 жовтня` або `27 жовтня – 2 листопада`. */
export function rangeLabel(fromIso, toIso_) {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso_.split('-').map(Number);
  if (fy === ty && fm === tm) return fd === td ? `${fd} ${MONTH_GENITIVE[fm - 1]}` : `${fd}–${td} ${MONTH_GENITIVE[fm - 1]}`;
  return `${fd} ${MONTH_GENITIVE[fm - 1]} – ${td} ${MONTH_GENITIVE[tm - 1]}`;
}

/** Тижневі відрізки найближчих `horizon` днів (від сьогодні) зі строками, що в них потрапили. */
export function deadlineBuckets(items, today, horizon = 30) {
  const buckets = [];
  for (let start = 0; start <= horizon; start += 7) {
    const end = Math.min(start + 6, horizon);
    buckets.push({ from: addDays(today, start), to: addDays(today, end), items: [] });
  }
  for (const item of items) {
    const left = item.dueDate ? daysLeft(item.dueDate, today) : null;
    if (left === null || left < 0 || left > horizon) continue;
    buckets[Math.min(Math.floor(left / 7), buckets.length - 1)].items.push(item);
  }
  return buckets.map(bucket => ({ ...bucket, label: rangeLabel(bucket.from, bucket.to) }));
}

/** Зведення командира з фільтрами та підсумком по ланках. */
export function summaryView(data, today, filter = {}) {
  const summary = commanderSummary(data.persons, coreCtx(data), today, filter);
  const links = [...new Set(data.persons.map(p => p.link).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'uk'));
  return { ...summary, links, buckets: deadlineBuckets(summary.calendar, today, 30) };
}

/** Частки у відсотках (цілі, разом 100; усе 0, якщо total = 0). Залишок від округлення — найбільшій частці. */
export function shares(counts) {
  const keys = Object.keys(counts);
  const total = keys.reduce((sum, key) => sum + (counts[key] || 0), 0);
  const out = Object.fromEntries(keys.map(key => [key, 0]));
  if (!total) return out;
  for (const key of keys) out[key] = Math.floor((counts[key] || 0) * 100 / total);
  const rest = 100 - keys.reduce((sum, key) => sum + out[key], 0);
  const top = keys.reduce((best, key) => ((counts[key] || 0) > (counts[best] || 0) ? key : best), keys[0]);
  out[top] += rest;
  return out;
}

/**
 * Модель міні-дашборда «Зведення»: готовність (пілоти без блокувань), лічильники строків і їхні
 * частки, відпустки (зараз і найближчі), остання льотна зміна, останній розрахунок штурмана,
 * плитки розділів із числами. Фільтр (ланка, роль) діє на пілотів, строки й відпустки.
 */
export function dashboardView(data, today, filter = {}) {
  const summary = summaryView(data, today, filter);
  const persons = (data.persons || []).filter(p => (!filter.link || p.link === filter.link) && (!filter.role || p.role === filter.role));
  const pilots = persons.length;
  const blocked = summary.blocked.length;
  const ready = pilots - blocked;
  const { overdue, soon, valid } = summary.counters;
  const leaveAll = persons.flatMap(p => leaveRows(p, data, today));
  const leavesNow = leaveAll.filter(r => r.timing === 'current');
  const leavesNext = leaveAll.filter(r => r.timing === 'future').sort((a, b) => byFrom(a.leave, b.leave)).slice(0, 3);
  const leaveWarningsCount = leaveAll.filter(r => r.timing !== 'past' && r.warnings.length).length;

  const lastDate = (data.shifts || []).map(s => s.date).filter(d => d <= today).sort().at(-1) || null;
  let shift = null;
  if (lastDate) {
    const flights = flightsOfShift(data.flights, data.shifts.find(s => s.date === lastDate));
    const known = flights.filter(f => Number.isInteger(f.airtimeMin));
    shift = {
      date: lastDate,
      flights: flights.reduce((sum, f) => sum + (Number.isInteger(f.count) ? f.count : 0), 0),
      crews: new Set(flights.map(f => f.personId).filter(Boolean)).size,
      airtime: known.length ? formatDuration(known.reduce((sum, f) => sum + f.airtimeMin, 0)) : null,
    };
  }
  const navList = data.navFlights || [];
  const nav = navList.length ? { count: navList.length, title: navList.at(-1).title } : { count: 0, title: null };
  const settings = effectiveSettings(data);
  const items = persons.flatMap(p => personItems(p, today, coreCtx(data)));
  const reminders = buildReminders(items, today, settings.reminderDays).length;

  const tiles = [
    { route: 'pilots', value: (data.persons || []).length === 1 ? null : String(pilots), hint: (data.persons || []).length === 1 ? (blocked ? 'є блокування польотів' : 'ВЛК, ПМО, перевірки, допуски') : pilots ? `${ready} без блокувань` : 'додайте пілотів', tone: blocked ? 'red' : '' },
    { route: 'reminders', value: String(reminders), hint: reminders ? 'строки в межах порогів' : 'нагадувань немає', tone: reminders ? 'amber' : '' },
    { route: 'leaves', value: String(leavesNow.length), hint: leavesNext[0] ? `наступна з ${formatDate(leavesNext[0].leave.from)}` : 'у відпустці зараз', tone: leaveWarningsCount ? 'amber' : '' },
    { route: 'flights', value: shift ? String(shift.flights) : '—', hint: shift ? `польотів за ${formatDate(shift.date)}` : 'змін ще немає', tone: '' },
    { route: 'chrono', value: shift ? String(shift.flights) : '—', hint: shift ? `польотів за ${formatDate(shift.date)}` : 'змін ще немає', tone: '' },
    { route: 'navigator', value: String(nav.count), hint: nav.count ? 'збережених розрахунків' : 'розрахунків немає', tone: '' },
    { route: 'calculators', value: null, hint: 'вітер, шляхова, МПР, коробочка', tone: '' },
    { route: 'about', value: null, hint: 'модуль і ліцензія шрифту', tone: '' },
    { route: 'sunmoon', value: null, hint: 'схід, захід, фаза Місяця', tone: '' },
    { route: 'import', value: null, hint: 'польоти з таблиці CSV', tone: '' },
    { route: 'settings', value: null, hint: 'частина, пороги, підписанти', tone: '' },
  ].map(tile => ({ ...tile, ...navItemsFor(data).find(item => item.route === tile.route) }));

  return {
    ...summary,
    pilots, ready, blockedCount: blocked,
    readyPercent: pilots ? Math.round(ready * 100 / pilots) : 0,
    share: shares({ overdue, soon, valid }),
    leavesNow, leavesNext, leaveWarningsCount,
    shift, nav, reminders, tiles,
  };
}

// ───────────────────────────── Налаштування частини ─────────────────────────────

function intInRange(value, min, max, label, errors) {
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(n) || n < min || n > max) {
    errors.push(`${label}: ціле число від ${min} до ${max}.`);
    return undefined;
  }
  return n;
}

/**
 * Змінює відомості про частину. patch: { name, airfield, signers:{first,second},
 * signersFull:{first:{rank,name,surname},second}, settings:{ aerobaticsLimit, onbCriterionPercent,
 * soonDays, ovpMonths, ovpBlocks, article205Months, reminderDays, airfieldLat, airfieldLon, timezone } }.
 * signers.first/second (прізвище, як на друкованій формі) синхронізуються з signersFull.
 */
export function updateUnit(data, patch = {}) {
  const errors = [];
  const unit = { ...data.unit, signers: { ...data.unit.signers }, settings: { ...data.unit.settings } };
  if (patch.name !== undefined) unit.name = text(patch.name);
  if (patch.airfield !== undefined) unit.airfield = text(patch.airfield);
  if (patch.signersFull) {
    unit.signersFull = { ...(data.unit.signersFull || {}) };
    for (const slot of ['first', 'second']) {
      if (!patch.signersFull[slot]) continue;
      const src = patch.signersFull[slot];
      unit.signersFull[slot] = { rank: text(src.rank), name: text(src.name), surname: text(src.surname) };
      unit.signers[slot] = text(src.surname);
    }
  }
  if (patch.signers) {
    for (const slot of ['first', 'second']) if (patch.signers[slot] !== undefined) unit.signers[slot] = text(patch.signers[slot]);
  }
  const s = patch.settings;
  if (s) {
    if (s.aerobaticsLimit !== undefined) { const v = intInRange(s.aerobaticsLimit, 1, 20, 'Норма пілотажу', errors); if (v !== undefined) unit.settings.aerobaticsLimit = v; }
    if (s.onbCriterionPercent !== undefined) { const v = intInRange(s.onbCriterionPercent, 0, 100, 'Поріг освітленості Місяця (%)', errors); if (v !== undefined) unit.settings.onbCriterionPercent = v; }
    if (s.soonDays !== undefined) { const v = intInRange(s.soonDays, 1, 90, 'Поріг «скоро» (днів)', errors); if (v !== undefined) unit.settings.soonDays = v; }
    if (s.ovpMonths !== undefined) { const v = intInRange(s.ovpMonths, 1, 60, 'Строк ОВП (міс.)', errors); if (v !== undefined) unit.settings.ovpMonths = v; }
    if (s.article205Months !== undefined) { const v = intInRange(s.article205Months, 1, 60, 'Строк Статті 205 (міс.)', errors); if (v !== undefined) unit.settings.article205Months = v; }
    if (s.ovpBlocks !== undefined) unit.settings.ovpBlocks = Boolean(s.ovpBlocks);
    if (s.mePersonId !== undefined) {
      const id = text(s.mePersonId);
      if (!id) delete unit.settings.mePersonId;
      else if (personById(data, id)) unit.settings.mePersonId = id;
      else errors.push('Пілота не знайдено.');
    }
    if (s.subordinates !== undefined) unit.settings.subordinates = s.subordinates === true;
    if (s.keMonths && typeof s.keMonths === 'object') {
      const next = { ...(unit.settings.keMonths || {}) };
      for (const id of KE_PERIOD_IDS) {
        if (s.keMonths[id] === undefined) continue;
        const value = intInRange(s.keMonths[id], 1, 60, 'Період колонки КЕ (міс.)', errors);
        if (value !== undefined) next[id] = value;
      }
      unit.settings.keMonths = next;
    }
    if (s.timezone !== undefined) unit.settings.timezone = text(s.timezone) || 'Europe/Kyiv';
    for (const [key, label, lo, hi] of [['airfieldLat', 'Широта', -90, 90], ['airfieldLon', 'Довгота', -180, 180]]) {
      if (s[key] === undefined) continue;
      if (s[key] === null || text(s[key]) === '') { delete unit.settings[key]; continue; }
      const n = Number(String(s[key]).trim().replace(',', '.'));
      if (!Number.isFinite(n) || n < lo || n > hi) errors.push(`${label}: число від ${lo} до ${hi} (десяткові градуси).`);
      else unit.settings[key] = n;
    }
    if (s.reminderDays !== undefined) {
      const days = [...new Set((Array.isArray(s.reminderDays) ? s.reminderDays : []).map(Number).filter(d => Number.isInteger(d) && d > 0))].sort((a, b) => b - a);
      if (!days.length) errors.push('Залиште хоча б один поріг нагадувань.');
      else unit.settings.reminderDays = days;
    }
  }
  for (const key of ['first', 'second']) {
    if (unit.signers[key] && unit.signers[key].length > 80) errors.push('Підписант задовгий (понад 80 символів).');
  }
  if (errors.length) return fail(errors);
  return { ok: true, data: { ...data, unit } };
}

/** Вмикає або вимикає поріг нагадувань (30/14/7). Останній поріг вимкнути не можна. */
export function toggleReminderDay(data, day, on) {
  const current = effectiveSettings(data).reminderDays;
  const next = on ? [...new Set([...current, day])] : current.filter(d => d !== day);
  return updateUnit(data, { settings: { reminderDays: next } });
}

// ───────────────────────────── Імпорт: CSV/TSV ─────────────────────────────

/** Розділювач за першим непорожнім рядком: табуляція, «;» або «,» (більше входжень поза лапками). */
export function detectDelimiter(source) {
  const first = String(source).split(/\r?\n/).find(line => line.trim() !== '') || '';
  const counts = { '\t': 0, ';': 0, ',': 0 };
  let quoted = false;
  for (const ch of first) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : '\t';
}

/**
 * Розбирає CSV/TSV/вставлений з Excel текст у масив рядків (масивів рядків-клітинок): лапки з
 * подвоєнням, переноси рядків у клітинках, CRLF, BOM. Порожні кінцеві рядки відкидаються.
 */
export function parseDelimited(source, delimiter = null) {
  const input = String(source ?? '').replace(/^﻿/, '');
  const sep = delimiter || detectDelimiter(input);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') {
      quoted = true;
    } else if (ch === sep) {
      row.push(cell); cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  while (rows.length && rows[rows.length - 1].every(c => c.trim() === '')) rows.pop();
  return rows;
}

/** Байти файлу → текст: UTF-8, а якщо байти не UTF-8 — Windows-1251 (типовий CSV з Excel). */
export function decodeText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1251').decode(bytes);
  }
}

const DUPLICATE_RE = /дублює рядок|вже є в льотній книжці/;

/**
 * Розбір імпорту й підсумок для екрана: кількість рядків, польотів, помилок (за рядками),
 * попереджень, дублікатів і позивних поза особовим складом.
 */
export function analyzeImport(rows, data, { defaultDate = null, header = 'auto' } = {}) {
  const result = parseImportRows(rows, {
    defaultDate: defaultDate || undefined,
    header,
    persons: data.persons,
    existingFlights: data.flights,
  });
  const errorRows = new Map();
  for (const error of result.errors) {
    if (!errorRows.has(error.row)) errorRows.set(error.row, []);
    errorRows.get(error.row).push(error);
  }
  const duplicateRows = new Set(result.warnings.filter(w => DUPLICATE_RE.test(w.message) && w.row).map(w => w.row));
  const known = new Set(data.persons.map(p => p.callsign.toLowerCase()));
  const unknownCallsigns = [...new Set(result.records.map(r => r.commander).filter(name => name && !known.has(name.toLowerCase())))];
  return {
    ...result,
    errorRows: [...errorRows.entries()].map(([row, list]) => ({ row, errors: list })),
    duplicateRows,
    unknownCallsigns,
    summary: {
      rows: result.stats.rows,
      records: result.records.length,
      invalidRows: errorRows.size,
      errorCount: result.errors.length,
      warnings: result.warnings.length,
      duplicates: duplicateRows.size,
      fileError: result.stats.rows === 0 && result.errors.length > 0,
    },
  };
}

/**
 * Застосовує розібраний імпорт: додає польоти (джерело «import»). Рядки з помилками в records
 * не потрапляють; дублікати пропускаються, якщо skipDuplicates.
 */
export function applyImport(data, records, { skipDuplicates = true, duplicateRows = new Set() } = {}) {
  let next = data;
  let added = 0;
  let skipped = 0;
  for (const record of records) {
    if (skipDuplicates && duplicateRows.has(record.row)) { skipped += 1; continue; }
    const withShift = ensureShift(next, record.date);
    const id = nextId('f', withShift.data.flights);
    const flight = { ...importRecordToFlight(record, data.persons, id), shiftId: withShift.shift.id };
    const checked = normalizeFlight(flight);
    if (!checked.ok) return fail(`Рядок ${record.row}: ${checked.errors.join(' ')}`);
    next = { ...withShift.data, flights: [...withShift.data.flights, { ...checked.value, id, shiftId: withShift.shift.id, source: 'import' }] };
    added += 1;
  }
  return { ok: true, data: next, added, skipped };
}

/** Колонки шаблону з прикладом значення з першого рядка даних (для таблиці зіставлення). */
export function mappingRows(rows, hasHeader) {
  const sample = rows[hasHeader ? 1 : 0] || [];
  return IMPORT_COLUMNS.map(column => ({
    number: column.index + 1,
    title: column.title,
    group: column.group,
    key: column.key,
    sample: sample[column.index] === undefined || String(sample[column.index]).trim() === '' ? null : String(sample[column.index]).trim(),
  }));
}

/** Ім'я файлу за замовчуванням для «Зберегти як…». */
export function suggestedFileName(data) {
  const base = text(data?.unit?.name).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
  return `${base ? base.slice(0, 40) : 'EasyFLY'}.easyfly`;
}
