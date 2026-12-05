// «ДАШБОРД» — мій день за артбордом Glow-Today («тепле світіння»): чип «позивний · дата», льотна
// зміна, заборони польотів, дуга до найближчого строку, мої відпустки (з «Відпусток»), шість капсул «Чергових перевірок»,
// наліт; для КЕ — комісування; з підлеглими внизу блок «Колектив сьогодні» (колишній екран «Сьогодні»).
// Дані — dashboardView (dashboard-core.js); тут лише розмітка. Текст користувача — тільки textContent.
import { dashboardView } from '../dashboard-core.js';
import { formatDate, keStatusLabel, leaveKindById, pluralDays } from '../fly-core.js';
import { hasSubordinates } from '../glow-core.js';
import { icon } from '../icons.js';
import { button, el } from '../ui.js';
import { unitToday } from './unit-today.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};

// Дуга: коло радіусом 200 з центром (195; 291.9), сектор 130° симетрично догори — як в артборді.
const CX = 195, CY = 291.9, R = 200, HALF = 65;
const point = fraction => {
  const a = ((-HALF + 2 * HALF * fraction) * Math.PI) / 180;
  return [CX + R * Math.sin(a), CY - R * Math.cos(a)];
};
const arcPath = fraction => {
  const [x0, y0] = point(0), [x1, y1] = point(fraction);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${R} ${R} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
};

function arcBlock(arc) {
  const svg = svgEl('svg', { viewBox: '0 70 390 168', class: 'ef-dash-arc-svg', 'aria-hidden': 'true', focusable: 'false' });
  const defs = svgEl('defs', {});
  const grad = svgEl('linearGradient', { id: 'efDashArc', x1: 0, y1: 0, x2: 1, y2: 0 });
  for (const [offset, color] of [[0, '#7a3418'], [0.5, '#e66a37'], [1, '#fec38a']]) grad.append(svgEl('stop', { offset, 'stop-color': color }));
  defs.append(grad);
  svg.append(defs, svgEl('path', { d: arcPath(1), fill: 'none', stroke: 'rgba(255,255,255,.09)', 'stroke-width': 34, 'stroke-linecap': 'round' }));
  if (arc.fraction > 0) {
    const stroke = arc.tone === 'overdue' ? '#f9623b' : 'url(#efDashArc)';
    const [x, y] = point(arc.fraction);
    svg.append(
      svgEl('path', { d: arcPath(arc.fraction), fill: 'none', stroke, 'stroke-width': 34, 'stroke-linecap': 'round' }),
      svgEl('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 12.5, fill: '#ffffff' }),
      svgEl('circle', { cx: x.toFixed(1), cy: y.toFixed(1), r: 3.2, fill: '#1a0d06' }));
  }
  const label = [`${arc.caption}: ${arc.value}`, arc.detail].filter(Boolean).join('. ');
  return el('div', { class: `ef-dash-arc ef-dash-tone-${arc.tone}`, role: 'img', 'aria-label': label },
    svg,
    el('div', { class: 'ef-dash-arc-text', 'aria-hidden': 'true' },
      el('span', { class: 'ef-dash-arc-value', text: arc.value }),
      el('span', { class: 'ef-dash-arc-caption', text: arc.caption }),
      arc.detail ? el('span', { class: 'ef-dash-arc-detail', text: arc.detail }) : null));
}

const STATUS_WORD = { valid: 'чинний', soon: 'скоро', overdue: 'прострочено' };
const CAP_CLASS = { valid: 'cap-ok', soon: 'cap-soon', overdue: 'cap-bad' };

function capWords(c) {
  if (!c.status) return `${c.label} — немає даних`;
  const days = c.daysLeft >= 0 ? `ще ${c.daysLeft} дн.` : `${-c.daysLeft} дн. тому`;
  return `${c.label} — ${STATUS_WORD[c.status]}, ${days}`;
}

function checksCard(ctx, view) {
  const caps = view.capsules;
  const legend = [['cap-ok', 'чинний'], ['cap-soon', 'скоро'], ['cap-bad', 'прострочено'], ['cap-none', 'немає']];
  const stat = (value, label, onClick) => el('button', { type: 'button', class: 'ef-dash-stat', onClick },
    el('span', { class: 'ef-dash-stat-value', text: value }), el('span', { class: 'ef-dash-stat-label', text: label }));
  return el('section', { class: 'ef-dash-card', 'aria-labelledby': 'ef-dash-checks' },
    el('div', { class: 'ef-dash-card-head' },
      el('span', { class: 'ef-dash-card-icon', 'aria-hidden': 'true' }, icon('moi-piloty', 14)),
      el('h2', { id: 'ef-dash-checks', class: 'ef-dash-card-title', text: 'Чергові перевірки' }),
      view.badge ? el('span', { class: `ef-dash-badge ef-dash-badge-${view.badge.tone}`, text: view.badge.text }) : null),
    el('button', {
      type: 'button', class: 'ef-dash-caps', 'aria-label': `Мої строки: ${caps.map(capWords).join('; ')}. Відкрити мій профіль`,
      onClick: () => ctx.go('pilot', { id: view.me.id }),
    },
    el('span', { class: 'ef-dash-caps-row ef-dash-caps-labels', 'aria-hidden': 'true' }, caps.map(c => el('span', { text: c.label }))),
    el('span', { class: 'ef-dash-caps-row', 'aria-hidden': 'true' }, caps.map(c => el('span', { class: `ef-cap ${CAP_CLASS[c.status] || 'cap-none'}` }))),
    el('span', { class: 'ef-dash-caps-row ef-dash-caps-days', 'aria-hidden': 'true' },
      caps.map(c => el('span', { class: c.status === 'soon' || c.status === 'overdue' ? `ef-dash-days-${c.status}` : null, text: c.daysLeft === null ? '—' : `${Math.abs(c.daysLeft)} дн.` })))),
    el('div', { class: 'ef-dash-legend' }, legend.map(([cls, text]) => el('span', {}, el('span', { class: `ef-cap ef-cap-mini ${cls}`, 'aria-hidden': 'true' }), text))),
    el('div', { class: 'ef-dash-stats' },
      stat(view.stats.monthAirtime, view.stats.monthLabel, () => ctx.go('pilot', { id: view.me.id, tab: 'logbook' })),
      stat(view.stats.yearAirtime, view.stats.yearLabel, () => ctx.go('pilot', { id: view.me.id, tab: 'logbook' })),
      stat(view.stats.lastFlight, 'останній політ', () => ctx.go('pilot', { id: view.me.id, tab: 'logbook' }))));
}

const shortDate = iso => formatDate(iso).slice(0, 5);

function leavesCard(ctx, leaves) {
  const head = el('div', { class: 'ef-dash-card-head' },
    el('span', { class: 'ef-dash-card-icon', 'aria-hidden': 'true' }, icon('kalendar', 14)),
    el('h2', { id: 'ef-dash-leaves', class: 'ef-dash-card-title', text: 'Мої відпустки' }));
  const body = leaves.length
    ? el('ul', { class: 'ef-cal-items' }, leaves.map(l => el('li', {},
      el('button', { type: 'button', class: 'ef-cal-item', onClick: () => ctx.go('calendar', { date: l.from }) },
        el('span', { class: 'ef-cal-swatch ef-cal-mark-vacation', 'aria-hidden': 'true' }),
        el('span', { class: 'ef-cal-item-label', text: `${shortDate(l.from)} — ${shortDate(l.to)} · ${l.days} ${pluralDays(l.days)} · ${leaveKindById(l.kind)?.label ?? ''}` })))))
    : el('div', {},
      el('p', { class: 'ef-dash-empty', text: 'Відпусток не заплановано.' }),
      button('Відкрити «Відпустки»', { onClick: () => ctx.go('leaves') }));
  return el('section', { class: 'ef-dash-card', 'aria-labelledby': 'ef-dash-leaves' }, head, body);
}

function rowsCard(id, title, rows) {
  return el('section', { class: 'ef-dash-card', 'aria-labelledby': id },
    el('div', { class: 'ef-dash-card-head' }, el('h2', { id, class: 'ef-dash-card-title', text: title })),
    rows.map(([label, sub, right, bad]) => el('div', { class: 'ef-ban-row ef-flight-row' },
      el('span', { class: 'ef-ban-who' }, el('strong', { text: label }), sub ? el('span', { text: sub }) : null),
      el('span', { class: bad ? 'ef-ban-days' : 'ef-glow-quiet', text: right }))));
}

export function render(ctx) {
  const root = renderMine(ctx);
  if (hasSubordinates(ctx.data)) root.append(unitToday(ctx));
  return root;
}

function renderMine(ctx) {
  const view = dashboardView(ctx.data, ctx.today);
  const root = el('div', { class: 'ef-view ef-dash' });
  const chip = view.me
    ? el('button', { type: 'button', class: 'ef-dash-chip', 'aria-label': `${view.chip} — мій профіль`, onClick: () => ctx.go('pilot', { id: view.me.id }) },
      el('span', { class: 'ef-dash-chip-pill', text: view.chip }))
    : el('span', { class: 'ef-dash-chip' }, el('span', { class: 'ef-dash-chip-pill', text: view.chip }));
  root.append(el('header', { class: 'ef-dash-head' }, el('h1', { class: 'ef-dash-title', 'data-ef-focus': '', tabindex: '-1', text: 'ДАШБОРД' }), chip));

  if (view.state === 'no-me') {
    root.append(el('section', { class: 'ef-dash-card ef-dash-pick' },
      el('p', { text: 'Оберіть себе у списку пілотів, щоб бачити свої строки, наліт і льотну зміну.' }),
      button('Обрати в налаштуваннях', { variant: 'primary', onClick: () => ctx.go('settings') })));
    return root;
  }

  root.append(...[
    el('button', { type: 'button', class: 'ef-dash-shift', onClick: () => ctx.go('chrono') },
      el('span', { class: 'ef-dash-shift-icon', 'aria-hidden': 'true' }, icon('kalendar', 16)),
      el('span', { class: 'ef-dash-shift-text' },
        el('span', { class: 'ef-dash-shift-title', text: view.shift.title }),
        view.shift.sub ? el('span', { class: 'ef-dash-shift-sub', text: view.shift.sub }) : null),
      el('span', { class: 'ef-dash-shift-chevron', 'aria-hidden': 'true' }, icon('chevron', 16))),
    view.blockers.length
      ? rowsCard('ef-dash-bans', 'Польоти заборонені', view.blockers.map(b => [b.label, '', b.daysOverdue === null ? '' : `${b.daysOverdue} дн.`, true]))
      : null,
    arcBlock(view.arc),
    leavesCard(ctx, view.leaves),
    checksCard(ctx, view),
    view.board.length
      ? rowsCard('ef-dash-ke', 'Комісування', view.board.map(b => [b.label, b.dueDate ? `до ${formatDate(b.dueDate)}` : 'дату не внесено', keStatusLabel(b.status), b.status === 'overdue']))
      : null,
  ].filter(Boolean));
  return root;
}
