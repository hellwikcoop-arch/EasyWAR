// «ДАШБОРД» EasyFLY: мій день — заборони, мої строки, мій наліт, льотна зміна, мої відпустки (з «Відпусток»). Чиста логіка без DOM;
// «я» — особа з unit.settings.mePersonId. Нічого не вигадуємо: невідоме — «—».
import {
  DASH, STATUS, article205State, checkStates, formatDate, lastFlightDate, medicalState, ovpState, personItems, pluralDays,
} from './fly-core.js';
import { mePerson, pluralFlights, upcomingLeaves } from './calendar-core.js';
import { CHECK_GROUPS, coreCtx, effectiveSettings, logbookView, monthLabel, shiftReport, worstStatus } from './fly-state.js';
import { personalHome } from './glow-core.js';

/** Капсули «Чергових перевірок» у порядку артборда Glow-Today. */
export const DASH_CAPSULES = Object.freeze([
  Object.freeze({ key: 'medical', label: 'ВЛК' }),
  Object.freeze({ key: 'article205', label: '205' }),
  Object.freeze({ key: 'ovp', label: 'ОВП' }),
  Object.freeze({ key: 'instruments', label: 'Дублі' }),
  Object.freeze({ key: 'gmv', label: 'ГМВ' }),
  Object.freeze({ key: 'technique', label: 'Пар' }),
]);

const KNOWN = [STATUS.VALID, STATUS.SOON, STATUS.OVERDUE];

// «Я» і відмінювання польотів — спільні з Календарем.
export { mePerson } from './calendar-core.js';

const shortDate = iso => formatDate(iso).slice(0, 5);

function shiftLine(data, today) {
  if (data.shifts.some(s => s.date === today)) {
    const { summary } = shiftReport(data, today, today);
    return { title: 'Льотна зміна сьогодні', sub: `${summary.takeoffs} ${pluralFlights(summary.takeoffs)} · ${summary.airtime ?? DASH}` };
  }
  const next = data.shifts.map(s => s.date).filter(d => d > today).sort()[0];
  if (next) return { title: `Найближча зміна ${shortDate(next)}`, sub: 'запланована' };
  return { title: 'Льотних змін не заплановано', sub: '' };
}

function capsules(person, data, today) {
  const settings = effectiveSettings(data);
  const single = state => ({
    status: state && KNOWN.includes(state.status) ? state.status : null,
    daysLeft: state && KNOWN.includes(state.status) ? state.daysLeft : null,
  });
  const checks = checkStates(person, data.checks, today, settings).filter(s => s.status);
  const group = key => {
    const ids = CHECK_GROUPS.find(g => g.key === key).ids;
    const states = checks.filter(s => ids.includes(s.id));
    return states.length
      ? { status: worstStatus(states.map(s => s.status)), daysLeft: Math.min(...states.map(s => s.daysLeft)) }
      : { status: null, daysLeft: null };
  };
  const byKey = {
    medical: single(medicalState(person, today, settings.soonDays)),
    article205: single(article205State(person, today, settings)),
    ovp: single(ovpState(person, today, settings)),
    instruments: group('instruments'),
    gmv: group('gmv'),
    technique: group('technique'),
  };
  return DASH_CAPSULES.map(c => ({ key: c.key, label: c.label, ...byKey[c.key] }));
}

/** Бейдж: шість капсул плюс строки поза ними (стрибки), щоб не суперечити дузі.
 *  Рішення власника: без прострочених — «ВСЕ ДОБРЕ», навіть якщо щось «скоро». */
function badgeFor(list) {
  const overdue = list.filter(c => c.status === STATUS.OVERDUE).length;
  if (overdue) return { text: `${overdue} ПРОСТРОЧЕНО`, tone: 'overdue' };
  if (list.some(c => c.status)) return { text: 'ВСЕ ДОБРЕ', tone: 'valid' };
  return null;
}

function arcFor(nearest, soonDays) {
  if (!nearest) return { value: DASH, caption: 'Строків ще не внесено', detail: '', fraction: 0, tone: 'none' };
  const detail = `${nearest.label} · ${formatDate(nearest.dueDate)}`;
  if (nearest.daysLeft < 0) return { value: String(-nearest.daysLeft), caption: `${pluralDays(nearest.daysLeft)} прострочено`, detail, fraction: 1, tone: 'overdue' };
  return {
    value: String(nearest.daysLeft),
    caption: `${pluralDays(nearest.daysLeft)} до найближчої події`,
    detail,
    fraction: Math.min(nearest.daysLeft, soonDays) / soonDays,
    tone: nearest.status === STATUS.SOON ? 'soon' : 'valid',
  };
}

/** Модель екрана «ДАШБОРД» на дату today (ISO). */
export function dashboardView(data, today) {
  const me = mePerson(data);
  if (!me) {
    return { state: 'no-me', me: null, chip: formatDate(today), shift: null, nearest: null, arc: null, capsules: null, badge: null, stats: null, leaves: null, blockers: [], board: [] };
  }
  const settings = effectiveSettings(data);
  const items = personItems(me, today, coreCtx(data)).filter(i => Number.isInteger(i.daysLeft));
  const top = items.reduce((best, i) => (!best || i.daysLeft < best.daysLeft ? i : best), null);
  const nearest = top ? { label: top.label, dueDate: top.dueDate, daysLeft: top.daysLeft, status: top.status } : null;
  const caps = capsules(me, data, today);
  const lb = logbookView(me, data, today);
  const last = lastFlightDate(me, data.flights, today);
  const home = personalHome(data, today, me.id);
  return {
    state: 'ok',
    me: { id: me.id, callsign: me.callsign },
    chip: `${me.callsign} · ${formatDate(today)}`,
    shift: shiftLine(data, today),
    nearest,
    arc: arcFor(nearest, settings.soonDays),
    capsules: caps,
    badge: badgeFor([...caps, ...items.filter(i => i.key === 'jumps')]),
    leaves: upcomingLeaves(data, today),
    blockers: home.blockers,
    board: home.board || [],
    stats: {
      monthAirtime: lb.monthAirtime ?? DASH,
      monthLabel: `наліт за ${monthLabel(today.slice(0, 7)).split(' ')[0].toLowerCase()}`,
      yearAirtime: lb.yearAirtime ?? DASH,
      yearLabel: `наліт за ${today.slice(0, 4)} рік`,
      lastFlight: last ? shortDate(last) : DASH,
    },
  };
}
