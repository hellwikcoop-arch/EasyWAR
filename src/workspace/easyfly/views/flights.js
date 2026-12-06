// «Польоти» (макет «світіння», плати 21/60): кнопка «Льотна зміна» (запис польоту), силует вертольота,
// скляна картка останньої зміни (дата, стан, екіпажі · польоти · наліт зміни, мої вправи, «Переглянути
// зміну» → день у Календарі) і список льотних змін: минулі з підсумком, майбутні — «Попереду».
// Нальот за місяць/рік/усього лишається нижче. Жодне число не домислюється: невідомий наліт — «—».
import { flightsOfShift, formatDate, formatDuration, shiftSummary } from '../fly-core.js';
import { pluralFlights } from '../glow-core.js';
import { flightOverview } from '../timing-core.js';
import { button, el } from '../ui.js';
import { openEntry } from './entry.js';
import heroFlights from '../art/heli-flights.webp';

const MONTHS_SHORT = ['січ.', 'лют.', 'бер.', 'квіт.', 'трав.', 'черв.', 'лип.', 'серп.', 'вер.', 'жовт.', 'лист.', 'груд.'];

/** «1 екіпаж», «3 екіпажі», «6 екіпажів». */
export function pluralCrews(n) {
  const abs = Math.abs(Number(n) || 0);
  const last2 = abs % 100;
  const last = abs % 10;
  if (last2 >= 11 && last2 <= 14) return 'екіпажів';
  if (last === 1) return 'екіпаж';
  if (last >= 2 && last <= 4) return 'екіпажі';
  return 'екіпажів';
}

/** «1 зміна», «2 зміни», «5 змін». */
export function pluralShifts(n) {
  const abs = Math.abs(Number(n) || 0);
  const last2 = abs % 100;
  const last = abs % 10;
  if (last2 >= 11 && last2 <= 14) return 'змін';
  if (last === 1) return 'зміна';
  if (last >= 2 && last <= 4) return 'зміни';
  return 'змін';
}

/** «20 жовт.» для списку змін. */
export function shortDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  return `${Number(m[3])} ${MONTHS_SHORT[Number(m[2]) - 1] || m[2]}`;
}

/** Відносна назва дня: Сьогодні / Завтра / Вчора, інакше нічого. */
export function relativeDay(iso, today) {
  if (!iso || !today) return null;
  const diff = Math.round((Date.parse(iso) - Date.parse(today)) / 86400000);
  if (diff === 0) return 'Сьогодні';
  if (diff === 1) return 'Завтра';
  if (diff === -1) return 'Вчора';
  return null;
}

/**
 * Модель екрана: зміни (нові зверху), кожна з підсумком (екіпажі, польоти, наліт) і станом:
 * 'done' (є записи), 'planned' (дата попереду), 'empty' (минула без записів). Герой — остання
 * зміна не пізніше сьогодні, інакше найближча запланована.
 */
export function flightsModel(data, today, { meId = null } = {}) {
  const settings = data?.unit?.settings;
  const shifts = (data?.shifts || []).filter(s => s?.date).slice().sort((a, b) => b.date.localeCompare(a.date)).map(shift => {
    const list = flightsOfShift(data?.flights, shift);
    const summary = shiftSummary(list, { settings });
    const mine = meId ? list.filter(f => f.personId === meId || (Array.isArray(f.crew) && f.crew.includes(meId))) : [];
    const planned = today && shift.date > today;
    const status = list.length ? 'done' : planned ? 'planned' : 'empty';
    return {
      id: shift.id, date: shift.date, name: shift.name || null, status,
      crews: summary.crews, flights: summary.takeoffs,
      airtime: list.length && !summary.unknownAirtime ? formatDuration(summary.airtimeMin) : null,
      mine: mine.map(f => ({ exercise: f.exercise ?? null, minutes: Number.isInteger(f.airtimeMin) ? f.airtimeMin : null })),
    };
  });
  const past = shifts.filter(s => !today || s.date <= today);
  const hero = past[0] || shifts.at(-1) || null;
  return { shifts, hero };
}

function stat(value, label) {
  return el('div', { class: 'ef-fl-stat' }, el('span', { class: 'ef-fl-stat-value', text: value }), el('span', { class: 'ef-fl-stat-label', text: label }));
}

function heroCard(ctx, hero) {
  if (!hero) {
    return el('section', { class: 'ef-fl-hero' },
      el('div', { class: 'ef-fl-hero-top' }, el('h2', {}, el('span', { class: 'ef-fl-hero-kicker', text: 'Льотна зміна' }), el('span', { class: 'ef-fl-hero-date', text: '—' }))),
      el('p', { class: 'ef-fl-hero-status', text: 'Змін ще немає: запишіть перший політ.' }));
  }
  const rel = relativeDay(hero.date, ctx.today);
  const statusText = hero.status === 'done'
    ? `${rel ? `${rel} · ` : ''}${hero.mine.length ? 'ваші вправи виконано' : 'записи внесено'}`
    : hero.status === 'planned' ? `${rel ? `${rel} · ` : ''}заплановано` : 'Записів польотів ще немає';
  const cap = hero.status === 'done' ? 'виконано' : hero.status === 'planned' ? 'заплановано' : null;
  return el('section', { class: 'ef-fl-hero', 'aria-label': `Льотна зміна ${formatDate(hero.date)}` },
    el('div', { class: 'ef-fl-hero-top' },
      el('h2', {}, el('span', { class: 'ef-fl-hero-kicker', text: 'Льотна зміна' }), el('span', { class: 'ef-fl-hero-date', text: formatDate(hero.date) })),
      cap ? el('span', { class: `ef-fl-cap ef-fl-cap-${hero.status}`, text: cap }) : null),
    el('p', { class: 'ef-fl-hero-status', text: statusText }),
    el('div', { class: 'ef-fl-stats', role: 'group', 'aria-label': 'Уся зміна' },
      stat(String(hero.crews), pluralCrews(hero.crews)),
      stat(String(hero.flights), pluralFlights(hero.flights)),
      stat(hero.airtime || '—', 'наліт зміни')),
    hero.mine.length ? el('div', { class: 'ef-fl-chips', role: 'group', 'aria-label': 'Ваші вправи в цій зміні' },
      hero.mine.slice(0, 4).map(f => el('span', { class: 'ef-fl-chip', text: f.exercise ? `№ ${f.exercise}` : 'політ' })),
      hero.mine.every(f => f.minutes !== null) ? el('span', { class: 'ef-fl-chip ef-fl-chip-time', text: formatDuration(hero.mine.reduce((sum, f) => sum + f.minutes, 0)) }) : null) : null,
    el('button', { type: 'button', class: 'ef-fl-open', onClick: () => ctx.go('calendar', { date: hero.date }) },
      el('span', { text: 'Переглянути зміну' }), el('span', { 'aria-hidden': 'true', text: '›' })));
}

function shiftRow(ctx, shift) {
  const rel = relativeDay(shift.date, ctx.today);
  const line1 = shift.status === 'planned'
    ? `${rel ? `${rel} · ` : ''}план`
    : shift.status === 'done'
      ? `${rel ? `${rel} · ` : ''}${shift.flights} ${pluralFlights(shift.flights)}${shift.airtime ? ` · ${shift.airtime}` : ''}`
      : `${rel ? `${rel} · ` : ''}без записів`;
  const line2 = shift.status === 'done' ? `${shift.crews} ${pluralCrews(shift.crews)}${shift.mine.length ? ' · ваші вправи виконано' : ''}` : (shift.name || '');
  return el('button', { type: 'button', class: 'ef-fl-row', onClick: () => ctx.go('calendar', { date: shift.date }) },
    el('span', { class: 'ef-fl-row-date', text: shortDate(shift.date) }),
    el('span', { class: 'ef-fl-row-text' }, el('strong', { text: line1 }), line2 ? el('span', { text: line2 }) : null),
    el('span', { class: `ef-fl-cap ef-fl-cap-${shift.status}`, text: shift.status === 'done' ? 'виконано' : shift.status === 'planned' ? 'заплановано' : 'без записів' }));
}

function cell(label, value) {
  return el('div', { class: 'ef-overview-cell' }, el('span', { text: label }), el('strong', { text: value }));
}

export function render(ctx) {
  const meId = ctx.data?.unit?.settings?.mePersonId || null;
  const model = flightsModel(ctx.data, ctx.today, { meId });
  const view = flightOverview(ctx.data, ctx.today);
  const time = bucket => formatDuration(bucket.minutes) || '0:00';
  const upcoming = model.shifts.filter(s => s.status === 'planned');
  const past = model.shifts.filter(s => s.status !== 'planned');
  return el('div', { class: 'ef-view ef-flights' },
    el('header', { class: 'ef-today-head' },
      el('h1', { text: 'Польоти' }),
      button('Льотна зміна', { variant: 'primary', iconName: 'vnesty', onClick: () => openEntry(ctx, { mode: 'flight' }) })),
    el('img', { class: 'ef-fl-art', src: heroFlights, alt: '', width: '270', height: '127' }),
    heroCard(ctx, model.hero),
    el('section', { class: 'ef-glow-card ef-fl-list' },
      el('div', { class: 'ef-glow-card-head' },
        el('h2', { text: 'Льотні зміни' }),
        el('span', { class: 'ef-fl-count', text: `${model.shifts.length} ${pluralShifts(model.shifts.length)}` })),
      model.shifts.length ? null : el('p', { class: 'ef-glow-quiet', text: 'Запишіть політ — зміна з’явиться тут.' }),
      past.map(s => shiftRow(ctx, s)),
      upcoming.length ? el('div', { class: 'ef-fl-group', text: 'Попереду' }) : null,
      upcoming.map(s => shiftRow(ctx, s))),
    el('section', { class: 'ef-glow-card' },
      el('div', { class: 'ef-glow-card-head' }, el('h2', { text: 'Наліт' })),
      el('div', { class: 'ef-overview' },
        cell('Цей місяць', time(view.month)),
        cell('Цей рік', time(view.year)),
        cell('Усього', time(view.total)))),
    el('section', { class: 'ef-glow-card' },
      el('div', { class: 'ef-glow-card-head' }, el('h2', { text: 'Кількість польотів' })),
      el('div', { class: 'ef-overview' },
        cell('Цей місяць', String(view.month.flights)),
        cell('Цей рік', String(view.year.flights)),
        cell('Усього', String(view.total.flights)))));
}
