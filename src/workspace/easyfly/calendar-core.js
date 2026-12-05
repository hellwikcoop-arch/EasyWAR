// «Календар» EasyFLY: мій рік — мої позначки (unit.marks) і все, що вже внесено з датою
// (польоти, зміни, пройдене, кінцеві строки). Чиста логіка без DOM; «я» — unit.settings.mePersonId.
// Нічого не зберігає: автоматичні події щоразу збираються з наявних даних.
import {
  addDays, article205Label, checkTypeById, flightsOfPerson, markKindById, personItems, STATUS,
} from './fly-core.js';
import { coreCtx, monthLabel } from './fly-state.js';

/** Категорії подій у порядку показу за день. */
export const CATEGORIES = Object.freeze(['mark', 'flight', 'shift', 'done', 'due']);

const TONES = [STATUS.VALID, STATUS.SOON, STATUS.OVERDUE];

/** Особа «я» або null (не обрано чи вже видалена). */
export function mePerson(data) {
  const id = data?.unit?.settings?.mePersonId;
  return (id && data.persons.find(p => p.id === id)) || null;
}

/** «політ / польоти / польотів» для n. */
export function pluralFlights(n) {
  const d = n % 10, h = n % 100;
  return d === 1 && h !== 11 ? 'політ' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'польоти' : 'польотів';
}

const dayNo = iso => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000;
const inRange = (iso, from, to) => typeof iso === 'string' && iso >= from && iso <= to;
const maxIso = (a, b) => (a > b ? a : b);
const minIso = (a, b) => (a < b ? a : b);

const item = (date, category, label, { detail = null, tone = null, link = null, markId = null } = {}) =>
  ({ date, category, label, detail, tone, link, markId });

/** Позначки «я». */
function myMarks(data, me) {
  return (data.marks || []).filter(m => m.personId === me.id);
}

/**
 * Усі події «я» з датою в межах [from, to] (ISO, включно), відсортовані за датою й категорією.
 * Позначка дає подію на кожен свій день у межах.
 */
export function collectEvents(data, from, to, today) {
  const me = mePerson(data);
  if (!me) return [];
  const out = [];
  const profile = { route: 'pilot', params: { id: me.id } };

  for (const m of myMarks(data, me)) {
    const start = maxIso(m.from, from), end = minIso(m.to, to);
    for (let d = start; d <= end; d = addDays(d, 1)) {
      out.push(item(d, 'mark', markKindById(m.kind)?.label ?? m.kind, { detail: m.note || null, markId: m.id }));
    }
  }

  const flightsByDate = new Map();
  for (const f of flightsOfPerson(data.flights, me)) {
    if (inRange(f.date, from, to)) flightsByDate.set(f.date, (flightsByDate.get(f.date) || 0) + (Number(f.count) || 1));
  }
  for (const [date, n] of flightsByDate) out.push(item(date, 'flight', `${n} ${pluralFlights(n)}`, { link: { route: 'chrono', params: {} } }));

  const shiftDates = new Set((data.shifts || []).map(s => s.date).filter(d => inRange(d, from, to)));
  for (const date of shiftDates) out.push(item(date, 'shift', 'Льотна зміна', { link: { route: 'chrono', params: {} } }));

  const done = (date, label) => { if (inRange(date, from, to)) out.push(item(date, 'done', label, { link: profile })); };
  for (const c of (data.checks || []).filter(x => x.personId === me.id)) done(c.date, checkTypeById(c.kind)?.label ?? c.kind);
  for (const m of me.medical || []) done(m?.date, m?.kind);
  for (const [id, rec] of Object.entries(me.article205 || {})) done(rec?.date, `Стаття 205 · ${article205Label(id, me.aircraftKind)}`);
  done(me.ovp?.date, 'ОВП');
  for (const j of me.jumps || []) done(j?.date, 'Стрибок');

  for (const i of personItems(me, today, coreCtx(data))) {
    if (inRange(i.dueDate, from, to)) {
      out.push(item(i.dueDate, 'due', `Строк: ${i.label}`, { tone: TONES.includes(i.status) ? i.status : null, link: profile }));
    }
  }

  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category)));
}

/** Події одного дня. */
export function dayItems(data, date, today) {
  return collectEvents(data, date, date, today);
}

const pad = n => String(n).padStart(2, '0');
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
/** День тижня 0 = понеділок … 6 = неділя. */
const weekday = iso => (new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10))).getUTCDay() + 6) % 7;

/** Модель року: 12 місяців тижнями з понеділка; null — клітинка поза місяцем. */
export function yearView(data, year, today) {
  const me = mePerson(data);
  if (!me) return { state: 'no-me', year, months: [] };
  const from = `${year}-01-01`, to = `${year}-12-31`;
  const byDate = new Map();
  for (const e of collectEvents(data, from, to, today)) {
    const day = byDate.get(e.date) || { categories: new Set(), markKind: null, dueTone: null };
    day.categories.add(e.category);
    // Найгірший стан строків дня: прострочено > скоро > чинний.
    if (e.category === 'due' && e.tone && TONES.indexOf(e.tone) > TONES.indexOf(day.dueTone)) day.dueTone = e.tone;
    byDate.set(e.date, day);
  }
  // Тип позначки дня — найраніше розпочата позначка, що його покриває.
  const marks = myMarks(data, me).slice().sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const kindOf = iso => marks.find(m => m.from <= iso && m.to >= iso)?.kind ?? null;

  const months = [];
  for (let month = 1; month <= 12; month += 1) {
    const ym = `${year}-${pad(month)}`;
    const cells = Array(weekday(`${ym}-01`)).fill(null);
    for (let d = 1; d <= daysInMonth(year, month); d += 1) {
      const date = `${ym}-${pad(d)}`;
      const info = byDate.get(date);
      cells.push({
        date,
        today: date === today,
        categories: info ? CATEGORIES.filter(c => info.categories.has(c)) : [],
        markKind: info?.categories.has('mark') ? kindOf(date) : null,
        dueTone: info?.dueTone ?? null,
      });
    }
    while (cells.length % 7) cells.push(null);
    const weeks = [];
    for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
    months.push({ ym, label: monthLabel(ym).split(' ')[0], weeks });
  }
  return { state: 'ok', year, months };
}

/** Відпустки «я», що ще не скінчились (to ≥ today), за датою початку; days — включно. */
export function upcomingLeaves(data, today, limit = 3) {
  const me = mePerson(data);
  if (!me) return [];
  return myMarks(data, me)
    .filter(m => m.kind === 'vacation' && m.to >= today)
    .sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
    .slice(0, limit)
    .map(m => ({ id: m.id, from: m.from, to: m.to, days: dayNo(m.to) - dayNo(m.from) + 1 }));
}
