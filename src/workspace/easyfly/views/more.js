// Екран «Ще» (макет «світіння», плата 23): дві скляні картки Сонце/Місяць, рядки решти розділів з
// підказками, блок «Дані» (копія у файл, імпорт, нова база, вийти з демо — на телефоні верхньої
// панелі немає), «Про застосунок і ліцензії» та підпис про локальне зберігання. Числа — з даних файлу.
import { buildReminders, leaveTotals, personItems, resolveSettings } from '../fly-core.js';
import { moonDay } from '../moon-core.js';
import { sunTimes } from '../sun-core.js';
import { NAV_ITEMS, PHONE_NAV } from '../fly-state.js';
import { icon } from '../icons.js';
import { el } from '../ui.js';

/** «1 доба», «3 доби», «118 діб». */
export function pluralDays(n) {
  const abs = Math.abs(Number(n) || 0);
  const last2 = abs % 100;
  const last = abs % 10;
  if (last2 >= 11 && last2 <= 14) return 'діб';
  if (last === 1) return 'доба';
  if (last >= 2 && last <= 4) return 'доби';
  return 'діб';
}

function skyPoint(data) {
  const settings = data?.unit?.settings || {};
  if (Number.isFinite(Number(settings.airfieldLat)) && Number.isFinite(Number(settings.airfieldLon)) && settings.airfieldLat !== '' && settings.airfieldLon !== '') {
    return { lat: Number(settings.airfieldLat), lon: Number(settings.airfieldLon) };
  }
  const departure = data?.navFlights?.[0]?.flight?.departure;
  if (Number.isFinite(departure?.lat) && Number.isFinite(departure?.lon)) return { lat: departure.lat, lon: departure.lon };
  return null;
}

function sky(ctx) {
  const point = skyPoint(ctx.data);
  let sun = null;
  let moon = null;
  if (point) {
    try { sun = sunTimes(ctx.today, point.lat, point.lon); } catch { sun = null; }
    try { moon = moonDay(ctx.today, point.lat, point.lon); } catch { moon = null; }
  }
  return { sun, moon };
}

/** Підказка праворуч у рядку розділу: кількість нагадувань, діб відпусток, схід сонця. */
export function rowValue(route, data, today, sun = null) {
  if (route === 'reminders') {
    const settings = resolveSettings(data?.unit?.settings);
    const items = (data?.persons || []).flatMap(person => personItems(person, today, { checks: data.checks, settings }));
    const n = buildReminders(items, today, settings.reminderDays).length;
    return n ? { text: String(n), pill: true } : null;
  }
  if (route === 'leaves') {
    // Макет: «118 діб у 2027» — найближчий рік (від поточного), на який є відпустки.
    const thisYear = Number(String(today || '').slice(0, 4));
    const years = [...new Set((data?.leaves || []).map(leave => Number(String(leave.from || '').slice(0, 4))).filter(y => y >= thisYear))].sort();
    const year = years[0] || thisYear;
    const totals = leaveTotals(data?.leaves || [], year);
    const days = totals.basicDays + totals.ubdDays + totals.otherDays;
    return days ? { text: `${days} ${pluralDays(days)} у ${year}` } : null;
  }
  if (route === 'sunmoon') return sun?.sunrise ? { text: `схід ${sun.sunrise}` } : null;
  return null;
}

function row(label, onClick, { iconName = null, value = null, sub = null, accent = false } = {}) {
  return el('button', { type: 'button', class: `ef-more-row${sub ? ' ef-more-row-tall' : ''}`, onClick },
    iconName ? el('span', { class: 'ef-more-ico', 'aria-hidden': 'true' }, icon(iconName, 18)) : null,
    el('span', { class: 'ef-more-text' },
      el('span', { class: `ef-more-label${accent ? ' ef-more-accent' : ''}`, text: label }),
      sub ? el('span', { class: 'ef-more-sub', text: sub }) : null),
    value ? el('span', { class: value.pill ? 'ef-more-pill' : 'ef-more-value', text: value.text }) : null,
    el('span', { class: 'ef-shift-go', 'aria-hidden': 'true', text: '›' }));
}

export function render(ctx) {
  const info = ctx.doc || null;
  // Порядок як у макеті: нагадування й відпустки зверху, далі календар, хронометраж, сонце, імпорт, калькулятори, налаштування.
  const ORDER = ['reminders', 'leaves', 'calendar', 'chrono', 'sunmoon', 'import', 'calculators', 'settings'];
  const items = NAV_ITEMS.filter(item => !['more', 'about', ...PHONE_NAV].includes(item.route))
    .sort((a, b) => (ORDER.indexOf(a.route) + 1 || 99) - (ORDER.indexOf(b.route) + 1 || 99));
  const { sun, moon } = sky(ctx);
  const unitName = ctx.data?.unit?.name || info?.name || '';
  const subtitle = info?.demo ? `${unitName || 'Демо'} · демо-дані не зберігаються` : unitName;
  const glass = (label, value, route) => el('button', { type: 'button', class: 'ef-more-glass', onClick: () => ctx.go(route) },
    el('span', { class: 'ef-more-glass-label', text: label }),
    el('span', { class: 'ef-more-glass-value', text: value }));
  const actions = ctx.actions || {};
  const dataRows = [];
  if (actions.exportFile) dataRows.push(row('Копія у файл…', actions.exportFile, { iconName: 'zberehty', sub: 'Файл .easyfly для перенесення', accent: true }));
  if (info?.demo) {
    if (actions.leaveDemo) dataRows.push(row('Вийти з демо', actions.leaveDemo, { iconName: 'zakryty' }));
  } else {
    if (actions.importFromDisk) dataRows.push(row('Імпорт із файлу…', actions.importFromDisk, { iconName: 'vidkryty' }));
    if (actions.newFile) dataRows.push(row('Нова база…', actions.newFile, { iconName: 'vnesty' }));
  }
  return el('div', { class: 'ef-view ef-more' },
    el('header', { class: 'ef-today-head ef-more-head' },
      el('h1', { text: 'Ще' }),
      subtitle ? el('span', { class: 'ef-more-subtitle', text: subtitle }) : null),
    el('div', { class: 'ef-more-sky', 'data-ef': 'sky' },
      glass('Захід сонця', sun?.sunset || '—', 'sunmoon'),
      glass('Місяць, освітленість', moon ? `${moon.illumination} %` : '—', 'sunmoon')),
    el('section', { class: 'ef-more-card', 'aria-label': 'Розділи' }, items.map(item => row(item.label, () => ctx.go(item.route), {
      iconName: item.icon, value: rowValue(item.route, ctx.data, ctx.today, sun),
    }))),
    dataRows.length ? el('section', { class: 'ef-more-card', 'aria-label': 'Дані' }, dataRows) : null,
    el('section', { class: 'ef-more-card' }, row('Про застосунок і ліцензії', () => ctx.go('about'), { iconName: 'nalashtuvannia' })),
    el('p', { class: 'ef-more-foot', text: info?.demo ? 'Демо-дані не зберігаються.' : 'Дані зберігаються лише на цьому пристрої.' }));
}
