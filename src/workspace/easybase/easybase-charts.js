// easyBASE — графіки модулів (DOM). Перенесено 1:1 з прототипу (proto/src/charts.js, builder B);
// чиста логіка — easybase-charts-core.js. DOM лише через createElement/createElementNS і textContent.
//
// API
//   render(el, view, opts) -> el
//       Очищає `el`, ставить клас `.eb-chart` і малює `view` (виходу easybase-views-core.js `viewFor().view`).
//       opts.variant    share: 'ring' | 'segmented' | 'bars'; line: 'line' | 'area' | 'columns'
//       opts.accent     'lime' | 'blue' | 'teal' | 'violet' | 'silver' ('auto' чи нічого — колір картки)
//       opts.compact    нижчі графіки, без підписів осей (слайди каруселі, малі картки)
//       opts.onPick     (pick) => void; позначки з `pick` стають справжніми <button>
//       opts.motion     false вимикає всі переходи всередині графіка
//       opts.labels     { noData: 'Немає даних' }
//       opts.asTable    true малює двійник «Таблицею» замість графіка
//       opts.roving     false ставить кожну позначку в порядок Tab (типово: одна зупинка на графік, далі стрілки)
//       opts.parts      лише kpi: які частини малювати ['number', 'change', 'ring', 'bars'] (типово view.parts)
//       opts.today      календар: 'YYYY-MM-DD', позначає цей день і тримає його місяць у вікні
//       opts.maxMonths  календар: 1…12 (calendarMonths(w, phone) з ядра)
//       opts.tableLabel доступна назва таблиці «Таблицею»
//     Викликати на елементі, що вже в документі: розміри міряються (один ResizeObserver), щоб проріджувати
//     підписи осі, вибирати таблицю чи список для зведеної і зменшувати велике число. Повторний виклик
//     перемальовує й повертає фокус на ту саму позначку.
//   renderTable(el, view, opts) -> el      двійник «Таблицею» (tableOf з ядра)
//   renderState(el, status, opts) -> el    'empty' | 'loading' | 'error' | 'stale'; opts.title, text, compact, action {label, onClick}
//   icon(name, className?) -> <svg>        іконки показників і станів
//   preview(kind, variant?) -> <svg>       мініатюра 64×44 для каталогу (сталі фігури, без даних)
//   hideTip()                              закриває підказку (коли відкривається меню)
//
// Картка KPI. Коли `el` усередині `.eb-mod[data-kind="kpi"]`, render() ставить картці `data-tone`;
// renderState() і двійник ставлять їй `data-kpi="off"` (і знімають `data-tone`), щоб стилі знову показали
// заголовок картки. Наступне малювання KPI знімає `data-kpi`.
//
// Позначки. Кожна має `data-ebc-mark`; клікабельна — <button data-ebc-pick>, клік викликає opts.onPick(pick),
// де pick = { role, value, label } з виду. Доступна назва — «<підпис>: <значення>». Підказка — на наведення
// й на фокус; Escape, прокрутка чи зміна розміру вікна її закривають.
import { SVG_NS } from '../workspace-dom.js';
import {
  ACCENTS, CHART_KINDS, ICONS, KINDS, LABELS as T, MONTHS, PALETTE, PREVIEW_VIEWBOX, SERIES_MAX, STATE_ICON, STATE_TEXT,
  TONES, TONE_ICON, VARIANTS, WEEKDAYS,
  arcPath, arr, axisFold, axisStep, calendarLayout, calendarLevel, clamp, dayParts, daysInMonth, fmtDay, fmtDayLong, fmtNum,
  heatOf, isEmpty, isoDay, join, kpiValueParts, maxLen, niceScale, allIntegers, num, numericColumns, parseDay, partColors, pct,
  pivotSize, plural, previewShapes, seriesVar, shareArcs, shareColors, slashWords, statMinWidth, str, tableOf, tileValueParts,
  timelineLayout, tone, toneVar, variantOf,
} from './easybase-charts-core.js';

export { tableOf, fmtNum as formatNumber };
export const kinds = KINDS.slice();
export const chartKinds = CHART_KINDS.slice();
export const variants = { share: VARIANTS.share.slice(), line: VARIANTS.line.slice() };
export const palette = PALETTE;
export const stateText = STATE_TEXT;

/* ---------------------------------------------------------------- помічники DOM */

function add(node, kids) {
  if (kids == null || kids === false) return node;
  if (Array.isArray(kids)) { for (const kid of kids) add(node, kid); return node; }
  if (typeof kids === 'string' || typeof kids === 'number') { node.append(String(kids)); return node; }
  node.append(kids);
  return node;
}
function h(tag, cls, kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  return add(n, kids);
}
/** Елемент з текстом; `full` кладе текст і в title (для обрізаних підписів). */
function t(tag, cls, text, full) {
  const n = h(tag, cls);
  n.textContent = text == null ? '' : String(text);
  if (full && text != null && String(text) !== '') n.title = String(text);
  return n;
}
/** Як t(), для тексту, що переноситься: коротке слово зі скісною рискою лишається в одному рядку. */
function tw(tag, cls, text) {
  const parts = slashWords(text);
  if (parts.length === 1 && !parts[0].nb) return t(tag, cls, parts[0].text);
  const n = h(tag, cls);
  for (const part of parts) n.append(part.nb ? t('span', 'ebc-nb', part.text) : part.text);
  return n;
}
function attr(n, map) {
  for (const [k, v] of Object.entries(map)) {
    if (v == null || v === false) continue;
    n.setAttribute(k, v === true ? '' : String(v));
  }
  return n;
}
function css(n, map) {
  for (const [k, v] of Object.entries(map)) n.style.setProperty(k, String(v));
  return n;
}
function s(tag, attrs, kids) {
  const n = document.createElementNS(SVG_NS, tag);
  if (attrs) attr(n, attrs);
  return add(n, kids);
}

/* ---------------------------------------------------------------- іконки */

export function icon(name, cls) {
  const spec = ICONS[name] || ICONS.table;
  const svg = s('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round',
    'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: `ebc-ico${cls ? ` ${cls}` : ''}`,
  });
  for (const p of spec) {
    if (p[0] === 'path') svg.append(s('path', { d: p[1] }));
    else if (p[0] === 'circle') svg.append(s('circle', { cx: p[1], cy: p[2], r: p[3] }));
    else if (p[0] === 'rect') svg.append(s('rect', { x: p[1], y: p[2], width: p[3], height: p[4], rx: p[5] || 0 }));
  }
  return svg;
}

/* ---------------------------------------------------------------- підказка */

// Одна підказка на сторінку. Живе в найближчому `.ws-easybase` (там діють стилі easybase-modules.css),
// а не в `.eb-chart`: контейнер запитів створює власний блок для position:fixed.
const tip = { el: null, target: null, anchor: null, wired: false };

function tipHost(target) {
  return (target && target.closest && target.closest('.ws-easybase')) || document.body;
}
function tipNode(target) {
  const host = tipHost(target);
  if (!tip.el) {
    tip.el = h('div', 'ebc-tip');
    attr(tip.el, { role: 'tooltip', 'aria-hidden': 'true' });
    tip.el.hidden = true;
  }
  if (tip.el.parentNode !== host) host.append(tip.el);
  if (!tip.wired) {
    tip.wired = true;
    document.addEventListener('keydown', ev => { if (ev.key === 'Escape') hideTip(); });
    // фокус може прокрутити позначку в поле зору: підказка йде за позначкою з фокусом, інакше закривається
    window.addEventListener('scroll', () => {
      if (tip.target && document.activeElement === tip.target && tip.target.isConnected) placeTip();
      else hideTip();
    }, { capture: true, passive: true });
    window.addEventListener('resize', hideTip, { passive: true });
  }
  return tip.el;
}
function placeTip() {
  const box = tip.el;
  const ref = tip.anchor && tip.anchor.isConnected ? tip.anchor : tip.target;
  if (!box || box.hidden || !ref) return;
  const r0 = ref.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  const x = clamp(r0.left + r0.width / 2 - b.width / 2, 8, Math.max(8, vw - b.width - 8));
  let y = r0.top - b.height - 8;
  if (y < 8) y = Math.min(r0.bottom + 8, Math.max(8, vh - b.height - 8));
  box.style.left = `${Math.round(x)}px`;
  box.style.top = `${Math.round(y)}px`;
}
/** spec: { title, rows: [{ color, line, value, label }], lines: [text], more, note } — спершу значення, потім підпис. */
function showTip(target, spec, anchor) {
  if (!spec) return;
  const box = tipNode(target);
  box.textContent = '';
  if (spec.title) box.append(t('div', 'ebc-tip-title', spec.title));
  for (const r of arr(spec.rows)) {
    const row = h('div', 'ebc-tip-row');
    if (r.color) row.append(swatch(r.color, r.line));
    row.append(t('b', 'ebc-tip-value', r.value));
    if (r.label) row.append(t('span', 'ebc-tip-label', r.label));
    box.append(row);
  }
  const lines = arr(spec.lines);
  if (lines.length) box.append(h('ul', 'ebc-tip-list', lines.map(line => t('li', '', line))));
  if (spec.more) box.append(t('div', 'ebc-tip-note', spec.more));
  if (spec.note) box.append(t('div', 'ebc-tip-note', spec.note));
  box.hidden = false;
  tip.target = target;
  tip.anchor = anchor || null;
  placeTip();
}
export function hideTip() {
  if (tip.el) tip.el.hidden = true;
  tip.target = null;
  tip.anchor = null;
}
function bindTip(node, specFn, hooks) {
  const on = () => { showTip(node, specFn()); if (hooks && hooks.on) hooks.on(); };
  const off = () => { if (tip.target === node) hideTip(); if (hooks && hooks.off) hooks.off(); };
  node.addEventListener('pointerenter', on);
  // прокрутка ховає підказку; наступний рух над тією самою позначкою повертає її
  node.addEventListener('pointermove', () => { if (tip.target !== node) on(); });
  node.addEventListener('pointerleave', off);
  node.addEventListener('focus', on);
  node.addEventListener('blur', off);
}

/* ---------------------------------------------------------------- позначки, блукаючий фокус */

/** o: { pick, name, tip, hooks } — клікабельна позначка це <button>, решта — div[role=img] у тому ж порядку фокусу. */
function mark(ctx, cls, o) {
  const can = !!(o.pick && ctx.onPick);
  const n = document.createElement(can ? 'button' : 'div');
  n.className = `ebc-mark ${cls}${can ? ' ebc-mark--pick' : ''}`;
  if (can) {
    n.type = 'button';
    n.setAttribute('data-ebc-pick', '');
    n.addEventListener('click', () => ctx.onPick(o.pick));
  } else {
    n.setAttribute('role', 'img');
  }
  n.setAttribute('data-ebc-mark', '');
  if (o.name) n.setAttribute('aria-label', o.name);
  n.tabIndex = ctx.roving ? -1 : 0;
  if (o.tip) bindTip(n, o.tip, o.hooks);
  return n;
}
function visible(n) { return n.getClientRects().length > 0; }
function groupOf(node, el) { return node.closest('[data-ebc-group]') || el; }
function marksOf(group, el) {
  return [...group.querySelectorAll('[data-ebc-mark]')].filter(node => groupOf(node, el) === group);
}
const wired = new WeakSet();
function resetTabStops(el) {
  for (const group of [el, ...el.querySelectorAll('[data-ebc-group]')]) {
    marksOf(group, el).forEach((node, i) => { node.tabIndex = i === 0 ? 0 : -1; });
  }
}
function wireRoving(el) {
  resetTabStops(el);
  if (wired.has(el)) return;
  wired.add(el);
  el.addEventListener('keydown', ev => {
    const target = ev.target;
    if (!target || !target.hasAttribute || !target.hasAttribute('data-ebc-mark')) return;
    if (el.getAttribute('data-roving') === 'off') return;
    let step = 0;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') step = 1;
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') step = -1;
    else if (ev.key !== 'Home' && ev.key !== 'End') return;
    const ms = marksOf(groupOf(target, el), el).filter(visible);
    if (!ms.length) return;
    const at = ms.indexOf(target);
    const next = ev.key === 'Home' ? 0 : ev.key === 'End' ? ms.length - 1 : clamp(at + step, 0, ms.length - 1);
    ev.preventDefault();
    if (ms[next] && ms[next] !== target) ms[next].focus();
  });
  el.addEventListener('focusin', ev => {
    const target = ev.target;
    if (!target || !target.hasAttribute || !target.hasAttribute('data-ebc-mark')) return;
    if (el.getAttribute('data-roving') === 'off') return;
    for (const node of marksOf(groupOf(target, el), el)) node.tabIndex = node === target ? 0 : -1;
  });
}

/* ---------------------------------------------------------------- підписи за справжньою шириною */

const fitters = new WeakMap();
let observer = null;
function runFit(el) {
  for (const fn of fitters.get(el) || []) fn();
}
function watch(el, list) {
  fitters.set(el, list);
  if (typeof ResizeObserver === 'function') {
    if (!observer) observer = new ResizeObserver(entries => { for (const entry of entries) runFit(entry.target); });
    if (list.length) observer.observe(el); else observer.unobserve(el);
  }
  if (!list.length) return;
  runFit(el);
  const fonts = el.ownerDocument && el.ownerDocument.fonts;
  if (fonts && fonts.status !== 'loaded' && fonts.ready && fonts.ready.then) fonts.ready.then(() => runFit(el));
}
/** Вісь X: кожен k-й підпис, щоб сусіди не торкались; значення над стовпцями ховаються, коли ширші за стовпець. */
function fitAxis(xrow, box) {
  return () => {
    const labels = [...xrow.children];
    const n = labels.length;
    const width = xrow.getBoundingClientRect().width;
    if (!n || !(width > 0)) return;
    const slot = width / n;
    // підписи з короткою формою (data-short) переходять на неї раніше, ніж якийсь підпис зникне
    const measure = useShort => labels.reduce((need, lab) => {
      const text = lab.getAttribute(useShort ? 'data-short' : 'data-full');
      if (text != null) lab.firstChild.textContent = text;
      return Math.max(need, lab.firstChild.getBoundingClientRect().width);
    }, 0);
    let need = measure(false);
    if (axisStep(need, slot) > 1 && xrow.querySelector('[data-short]')) need = measure(true);
    axisFold(n, width, need).items.forEach((item, i) => {
      labels[i].classList.toggle('is-off', !item.on);
      labels[i].classList.toggle('is-start', item.start);
      labels[i].classList.toggle('is-end', item.end);
    });
    const vals = box.querySelectorAll('.ebc-col-val');
    let wide = 0;
    for (const val of vals) wide = Math.max(wide, val.scrollWidth);
    box.classList.toggle('ebc-novals', vals.length > 0 && wide + 2 > slot);
  };
}
function fitTicks(scale) {
  return () => {
    const box = scale.getBoundingClientRect();
    if (!(box.width > 0)) return;
    let lastRight = -1e9;
    for (const tick of scale.querySelectorAll('.ebc-tl-tick')) {
      tick.classList.remove('is-off');
      const r = tick.getBoundingClientRect();
      const off = r.left < lastRight + 8 || r.right > box.right + 1;
      tick.classList.toggle('is-off', off);
      if (!off) lastRight = r.right;
    }
  };
}
/** Велике число не виходить за свій блок: коли ширше, шрифт зменшується до ширини блоку (не менше 15 px). */
function fitValue(node, host) {
  return () => {
    node.style.fontSize = '';
    const cs = getComputedStyle(host);
    const avail = host.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const need = node.getBoundingClientRect().width;
    if (!(avail > 0) || !(need > avail + 0.5)) return;
    const base = parseFloat(getComputedStyle(node).fontSize) || 32;
    node.style.fontSize = `${Math.max(15, Math.floor(base * avail / need * 10) / 10)}px`;
  };
}

/* ---------------------------------------------------------------- спільні дрібниці */

function swatch(color, line) {
  return css(h('i', `ebc-sw${line ? ' ebc-sw--line' : ''}`), { '--c': color });
}
function legend(items, line) {
  return h('ul', 'ebc-legend', items.map(item => h('li', 'ebc-legend-item', [swatch(item.color, line), t('span', '', item.label)])));
}
function chip(c) {
  if (!c || c.text == null || str(c.text) === '') return null;
  const tn = tone(c.tone);
  return h('span', `eb-chip eb-chip--${tn}`, [icon(TONE_ICON[tn]), t('span', '', c.text)]);
}
function deltaPill(d) {
  if (!d || d.text == null) return null;
  const dir = d.dir === 'up' || d.dir === 'down' ? d.dir : 'flat';
  const n = h('span', 'ebc-delta', [icon(dir), t('b', '', d.text), d.label ? t('span', 'ebc-delta-label', d.label) : null]);
  n.setAttribute('data-dir', dir);
  return n;
}
function axisCap(left, right) {
  if (!left && !right) return null;
  return h('div', 'ebc-cap', [t('span', '', left || ''), right ? t('span', '', right) : null]);
}
function noteLine(text) { return t('p', 'ebc-note', text); }
function moreSeries(total) { return noteLine(`Показано перші ${SERIES_MAX} із ${total}. Решта — у таблиці.`); }

function listRows(rows) {
  return h('ul', 'ebc-rows', rows.map(row => {
    const r = row || {};
    const dot = css(h('i', 'ebc-row-dot'), { '--c': toneVar(r.chip ? tone(r.chip.tone) : 'neutral') });
    const main = h('span', 'ebc-row-main', [t('b', '', r.primary, true), r.secondary ? t('small', '', r.secondary, true) : null]);
    return h('li', 'ebc-row', [dot, main, r.dateText ? t('time', 'ebc-row-time', r.dateText) : null, chip(r.chip)]);
  }));
}

function tableNode(columns, rows, o = {}) {
  const wrap = h('div', 'eb-table-wrap ebc-table-wrap');
  attr(wrap, { tabindex: 0, role: 'region', 'aria-label': o.label || T.table });
  // таблиця з багатьох стовпців тримає читабельну ширину й прокручується у своєму блоці
  const table = h('table', `eb-table${columns.length >= 5 ? ' eb-table--wide' : ''}`);
  const trh = h('tr');
  for (const col of columns) {
    const th = tw('th', col.num ? 'eb-num' : '', col.label);
    th.scope = 'col';
    if (col.key) th.setAttribute('data-col', col.key);
    trh.append(th);
  }
  table.append(h('thead', '', trh));
  const tbody = h('tbody');
  for (const row of rows) {
    const tr = h('tr');
    if (row.tone) tr.setAttribute('data-tone', row.tone);
    columns.forEach((col, k) => {
      const v = row.cells[k];
      // клітинка стану — чип: іконка й слово, ніколи лише колір
      const isChip = v && typeof v === 'object' && v.text != null;
      const cell = tw(k === 0 && o.rowHeader ? 'th' : 'td', col.num ? 'eb-num' : '', isChip ? '' : (v == null ? '' : v));
      if (isChip) cell.append(chip(v));
      if (col.key) cell.setAttribute('data-col', col.key);
      if (k === 0 && o.rowHeader) cell.scope = 'row';
      tr.append(cell);
    });
    tbody.append(tr);
  }
  table.append(tbody);
  wrap.append(table);
  scrollCue(wrap);
  return wrap;
}
export const MORE_COLUMNS = 'Ще стовпці праворуч →';
/**
 * Таблиця, ширша за свій блок, тьмяніє праворуч, поки там сховані стовпці (накладна смуга прокрутки
 * підказки не дає), а під нею — рядок «Ще стовпці праворуч →». Рядок з'являється, коли таблиця вперше
 * не вмістилась, і далі лише гасне (data-on), щоб гортання вбік не сіпало сторінку. Читачеві екрана
 * він не потрібен (aria-hidden): таблицю й так можна пройти стовпець за стовпцем.
 */
export function scrollCue(wrap) {
  const sync = () => {
    const more = wrap.scrollWidth - wrap.clientWidth - wrap.scrollLeft > 2;
    if (more) wrap.setAttribute('data-more', 'right');
    else wrap.removeAttribute('data-more');
    let hint = wrap.nextElementSibling?.classList.contains('eb-table-more') ? wrap.nextElementSibling : null;
    if (!hint && more && wrap.parentNode) {
      hint = t('p', 'eb-table-more', MORE_COLUMNS);
      hint.setAttribute('aria-hidden', 'true');
      wrap.after(hint);
    }
    if (hint) hint.toggleAttribute('data-on', more);
  };
  wrap.addEventListener('scroll', sync, { passive: true });
  if (typeof ResizeObserver === 'function') new ResizeObserver(sync).observe(wrap);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(sync);
  return wrap;
}

/* ---------------------------------------------------------------- kpi */

/** Кільце частки KPI: доріжка й дуга-шлях (arcPath), без пунктирного штриха. */
function kpiRing(share, label) {
  const v = clamp(num(share), 0, 1);
  const svg = s('svg', { viewBox: '0 0 48 48', class: 'ebc-ring', role: 'img', 'aria-label': `${label || T.share}: ${Math.round(v * 100)} %` });
  svg.append(s('circle', { cx: 24, cy: 24, r: 19, fill: 'none', class: 'ebc-ring-track', 'stroke-width': 6 }));
  const d = arcPath(24, 24, 19, 0, v);
  if (d) svg.append(s('path', { d, fill: 'none', class: 'ebc-ring-arc', 'stroke-width': 6, 'stroke-linecap': 'round' }));
  return svg;
}
function miniBars(ctx, bars) {
  const max = bars.reduce((m, b) => Math.max(m, num(b.value)), 0);
  const plot = h('div', 'ebc-mini-plot');
  for (const b of bars) {
    const m = mark(ctx, 'ebc-mini-col', {
      name: `${str(b.label)}: ${str(b.valueText)}`,
      tip: () => ({ title: b.label, rows: [{ value: b.valueText }] }),
    });
    m.append(css(h('span', 'ebc-mini-bar'), { height: pct(max > 0 ? num(b.value) / max * 100 : 0) }));
    plot.append(m);
  }
  const box = h('div', 'ebc-mini', plot);
  if (bars.length > 1) box.append(h('div', 'ebc-mini-x', [t('span', '', bars[0].label), t('span', '', bars[bars.length - 1].label)]));
  return box;
}
function drawKpi(ctx, v) {
  const tn = TONES.includes(v.tone) ? v.tone : 'accent';
  const parts = arr(ctx.opts.parts).length ? ctx.opts.parts : (arr(v.parts).length ? v.parts : ['number', 'change', 'ring', 'bars']);
  const has = p => parts.includes(p);
  const box = h('div', 'ebc-kpi');
  box.setAttribute('data-tone', tn);
  box.append(h('div', 'ebc-kpi-head', [
    icon(v.icon || 'table', 'ebc-kpi-icon'),
    h('div', 'ebc-kpi-titles', [t('div', 'ebc-kpi-label', v.label), v.sub ? t('div', 'ebc-kpi-sub', v.sub) : null]),
  ]));
  const body = h('div', 'ebc-kpi-body');
  if (has('number')) {
    // число лишає свої 40 px; одиниця після нього («год», «т») дрібніша, тож вузька картка зменшує одиницю, не число
    const big = h('strong', 'ebc-kpi-value');
    const vm = kpiValueParts(v.valueText);
    if (vm) add(big, [vm[0], t('span', 'ebc-kpi-unit', ` ${vm[1]}`)]);
    else big.textContent = str(v.valueText);
    body.append(big);
    ctx.fit.push(fitValue(big, body));
  }
  if (has('ring') && typeof v.ring === 'number') body.append(kpiRing(v.ring, v.label));
  if (has('change') && v.delta) add(body, deltaPill(v.delta));
  add(body, chip(v.chip));
  if (body.childNodes.length) box.append(body);
  if (has('bars') && arr(v.bars).length) box.append(miniBars(ctx, v.bars));
  if (v.note) {
    const note = t('p', 'ebc-kpi-note', v.note);
    if (v.noteTone === 'bad' || v.noteTone === 'warn') note.setAttribute('data-tone', v.noteTone);
    box.append(note);
  }
  ctx.el.append(box);
  const mod = kpiCard(ctx.el, true);
  if (mod) {
    mod.setAttribute('data-tone', tn);
    // тон, що повідомляє стан даних (statusTone), лишається; будь-який інший поступається кольору картки
    if (v.statusTone) mod.removeAttribute('data-tone-free'); else mod.setAttribute('data-tone-free', '');
  }
}

/* ---------------------------------------------------------------- смуги (рейтинг, один тон) */

function barsList(ctx, rows, o = {}) {
  const max = rows.reduce((m, r) => Math.max(m, num(r.value)), 0);
  const ol = h('ol', 'ebc-bars');
  const longest = Math.max(maxLen(rows.map(r => r.valueText)), maxLen(rows.map(r => r.extraText)));
  css(ol, { '--ebc-valch': Math.min(16, longest + 1) });
  // довге значення не лишить місця для смуги на вузькій картці: там смуга йде окремим рядком
  if (longest > 11) ol.setAttribute('data-long', '');
  for (const r of rows) {
    const m = mark(ctx, 'ebc-bar', {
      pick: r.pick,
      name: `${str(r.label)}: ${join([r.valueText, r.extraText || r.tipText], ', ')}`,
      tip: () => ({ title: r.label, rows: [{ value: r.valueText, label: r.extraText || r.tipText || o.measure || '' }] }),
    });
    const fill = css(h('span', `ebc-bar-fill${num(r.value) > 0 ? ' is-some' : ''}`), { width: pct(max > 0 ? num(r.value) / max * 100 : 0) });
    m.append(t('span', 'ebc-bar-label', r.label, true), h('span', 'ebc-bar-track', fill),
      h('span', 'ebc-bar-value', [t('b', '', r.valueText), r.extraText ? t('small', '', r.extraText) : null]));
    ol.append(h('li', '', m));
  }
  return ol;
}
function drawBars(ctx, v) {
  if (!ctx.compact) add(ctx.el, axisCap(v.dimLabel, v.measureLabel));
  ctx.el.append(barsList(ctx, arr(v.rows), { measure: v.measureLabel }));
}

/* ---------------------------------------------------------------- осі (стовпці, гістограма, лінія) */

function yAxis(scale) {
  const yaxis = h('div', 'ebc-y');
  const grid = h('div', 'ebc-grid');
  for (const tk of scale.ticks) {
    const p = pct(tk / scale.max * 100);
    yaxis.append(css(t('span', 'ebc-y-tick', fmtNum(tk, scale.digits)), { bottom: p }));
    grid.append(css(h('i', tk === 0 ? 'ebc-grid-line ebc-grid-line--base' : 'ebc-grid-line'), { bottom: p }));
  }
  return { yaxis, grid };
}
function scaleOf(series) {
  const all = [];
  for (const sr of series) for (const x of arr(sr.values)) if (typeof x === 'number') all.push(x);
  return niceScale(all.reduce((m, x) => Math.max(m, x), 0), allIntegers(all), 4);
}
function seriesName(shown, multi, i) {
  return shown.map(sr => (multi ? `${str(sr.label)} — ${str(arr(sr.valueTexts)[i] || T.noValue)}` : str(arr(sr.valueTexts)[i] || T.noValue))).join('; ');
}

/* ---------------------------------------------------------------- стовпці (також лінія → стовпці, гістограма) */

/** cats: [{ label, short, title, pick }]; series: [{ label, values, valueTexts }] */
function columnsPlot(ctx, cats, series, o = {}) {
  const shown = series.slice(0, SERIES_MAX);
  const scale = scaleOf(shown);
  const multi = shown.length > 1;
  const n = cats.length;
  const box = h('div', `ebc-cols${o.histogram ? ' ebc-cols--hist' : ''}`);
  if (multi) box.setAttribute('data-multi', '');
  css(box, { '--ebc-n': n, '--ebc-slot': `${multi ? shown.length * 26 + 56 : 72}px` });
  if (multi) box.append(legend(shown.map((sr, k) => ({ label: sr.label, color: seriesVar(k) }))));
  if (!ctx.compact && o.cap) box.append(t('div', 'ebc-cap', o.cap));
  const plot = h('div', 'ebc-plot');
  const { yaxis, grid } = yAxis(scale);
  const area = h('div', 'ebc-area', grid);
  const groups = h('div', 'ebc-groups');
  const xrow = h('div', 'ebc-x');
  cats.forEach((cat, ci) => {
    const title = cat.title || cat.label;
    const m = mark(ctx, 'ebc-group', {
      pick: cat.pick,
      name: `${str(title)}: ${seriesName(shown, multi, ci)}`,
      tip: () => ({
        title,
        rows: shown.map((sr, k) => ({
          color: multi ? seriesVar(k) : null, value: arr(sr.valueTexts)[ci] || T.noValue,
          label: multi ? sr.label : (o.measure || sr.label || ''),
        })),
      }),
    });
    shown.forEach((sr, k) => {
      const val = arr(sr.values)[ci];
      const hh = typeof val === 'number' && scale.max > 0 ? clamp(val / scale.max * 100, 0, 100) : 0;
      const bar = css(h('span', `ebc-col${hh > 0 ? ' is-some' : ''}`), { height: pct(hh) });
      if (multi) css(bar, { '--c': seriesVar(k) });
      if (!multi && n <= 12 && typeof val === 'number') bar.append(t('span', 'ebc-col-val', arr(sr.valueTexts)[ci]));
      m.append(bar);
    });
    groups.append(m);
    const xl = h('span', 'ebc-x-label', t('span', '', cat.label));
    if (cat.short && cat.short !== cat.label) { xl.setAttribute('data-full', cat.label); xl.setAttribute('data-short', cat.short); }
    xrow.append(xl);
  });
  ctx.fit.push(fitAxis(xrow, box));
  area.append(groups);
  plot.append(yaxis, area, h('span', 'ebc-x-pad'), xrow);
  box.append(plot);
  if (series.length > shown.length) box.append(moreSeries(series.length));
  return box;
}
function drawColumns(ctx, v) {
  const cats = arr(v.categories).map(c => ({ label: c.label, short: c.shortLabel, title: c.title || c.longLabel || c.label, pick: c.pick }));
  ctx.el.append(columnsPlot(ctx, cats, arr(v.series), { cap: join([v.measureLabel, v.dimLabel], ' · '), measure: v.measureLabel }));
}
function drawHistogram(ctx, v) {
  const bins = arr(v.bins);
  const forms = arr(v.unitForms).length === 3 ? v.unitForms : null;
  const cats = bins.map(b => ({ label: b.label, title: join([b.label, forms ? plural(num(b.to), forms) : v.unit], ' ') }));
  const series = [{ label: T.count, values: bins.map(b => num(b.count)), valueTexts: bins.map(b => fmtNum(num(b.count))) }];
  ctx.el.append(columnsPlot(ctx, cats, series, {
    histogram: true, measure: T.count.toLowerCase(), cap: join([T.count, join([v.measureLabel, v.unit], ', ')], ' · '),
  }));
  if (v.meanText || v.medianText) {
    const stats = h('p', 'ebc-hist-stats');
    if (v.meanText) add(stats, [t('span', '', `${T.mean}: `), t('b', '', v.meanText)]);
    if (v.meanText && v.medianText) add(stats, t('span', 'ebc-sep', ' · '));
    if (v.medianText) add(stats, [t('span', '', `${T.median}: `), t('b', '', v.medianText)]);
    ctx.el.append(stats);
  }
}

/* ---------------------------------------------------------------- лінія, площа */

function drawLine(ctx, v) {
  const variant = ctx.variant === 'area' || ctx.variant === 'columns' ? ctx.variant : 'line';
  const points = arr(v.points);
  const series = arr(v.series);
  if (variant === 'columns') {
    ctx.el.append(columnsPlot(ctx, points.map(p => ({ label: p.label, title: p.longLabel || p.label })), series, {
      cap: v.measureLabel, measure: v.measureLabel,
    }));
    return;
  }
  const shown = series.slice(0, SERIES_MAX);
  const multi = shown.length > 1;
  const n = points.length;
  // заливка кількох серій, що перекриваються, читається погано: заливається одна (v.areaKey або перша)
  let fillK = 0;
  shown.forEach((sr, k) => { if (v.areaKey && sr.key === v.areaKey) fillK = k; });
  const scale = scaleOf(shown);
  const colorOf = k => (multi ? seriesVar(k) : 'var(--eb-accent)');
  const xOf = i => (i + 0.5) / n * 100;
  const yOf = val => 100 - clamp(val / scale.max * 100, 0, 100);

  const box = h('div', `ebc-line${variant === 'area' ? ' ebc-line--area' : ''}${n <= 14 ? ' ebc-line--dots' : ''}`);
  if (multi) box.append(legend(shown.map((sr, k) => ({ label: sr.label, color: seriesVar(k) })), true));
  if (!ctx.compact && v.measureLabel) {
    box.append(t('div', 'ebc-cap', v.measureLabel + (variant === 'area' && multi ? ` · заливка — ${str(shown[fillK].label).toLowerCase()}` : '')));
  }
  const plot = h('div', 'ebc-plot');
  const { yaxis, grid } = yAxis(scale);
  const area = h('div', 'ebc-area', grid);
  const svg = s('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', class: 'ebc-line-svg', 'aria-hidden': 'true', focusable: 'false' });
  const dots = h('div', 'ebc-dots');
  shown.forEach((sr, k) => {
    const vals = arr(sr.values);
    const runs = [];
    let run = [];
    for (let i = 0; i < n; i++) {
      if (typeof vals[i] === 'number') run.push(i);
      else if (run.length) { runs.push(run); run = []; }
    }
    if (run.length) runs.push(run);
    let d = '';
    for (const rn of runs) {
      const seg = rn.map((i, j) => `${j ? 'L' : 'M'}${xOf(i).toFixed(3)} ${yOf(vals[i]).toFixed(3)}`).join(' ');
      d += `${seg} `;
      if (variant === 'area' && k === fillK && rn.length > 1) {
        const a = s('path', { d: `${seg} L${xOf(rn[rn.length - 1]).toFixed(3)} 100 L${xOf(rn[0]).toFixed(3)} 100 Z`, class: 'ebc-area-fill' });
        svg.append(css(a, { '--c': colorOf(k) }));
      }
    }
    if (d) svg.append(css(s('path', { d: d.trim(), class: 'ebc-line-path', fill: 'none', 'vector-effect': 'non-scaling-stroke' }), { '--c': colorOf(k) }));
    for (let p = 0; p < n; p++) {
      if (typeof vals[p] !== 'number') continue;
      const lone = (p === 0 || typeof vals[p - 1] !== 'number') && (p === n - 1 || typeof vals[p + 1] !== 'number');
      const dot = h('i', `ebc-dot${lone ? ' is-lone' : ''}`);
      dot.setAttribute('data-i', p);
      dots.append(css(dot, { left: pct(xOf(p)), top: pct(yOf(vals[p])), '--c': colorOf(k) }));
    }
  });
  const cross = h('i', 'ebc-cross');
  area.append(svg, cross, dots);

  const bands = h('div', 'ebc-bands');
  const xrow = h('div', 'ebc-x');
  let active = [];
  const setActive = i => {
    for (const node of active) node.classList.remove('is-on');
    active = [];
    if (i < 0) { cross.classList.remove('is-on'); return; }
    css(cross, { left: pct(xOf(i)) });
    cross.classList.add('is-on');
    for (const node of dots.querySelectorAll(`[data-i="${i}"]`)) { node.classList.add('is-on'); active.push(node); }
  };
  points.forEach((p, pi) => {
    const title = p.longLabel || p.label;
    const m = mark(ctx, 'ebc-band', {
      name: `${str(title)}: ${seriesName(shown, multi, pi)}`,
      tip: () => ({
        title,
        rows: shown.map((sr, k) => ({
          color: colorOf(k), line: true, value: arr(sr.valueTexts)[pi] || T.noValue,
          label: multi ? sr.label : (v.measureLabel || sr.label || ''),
        })),
      }),
      hooks: { on: () => setActive(pi), off: () => setActive(-1) },
    });
    bands.append(css(m, { left: pct(pi / n * 100), width: pct(100 / n) }));
    xrow.append(h('span', 'ebc-x-label', t('span', '', p.label)));
  });
  ctx.fit.push(fitAxis(xrow, box));
  area.append(bands);
  plot.append(yaxis, area, h('span', 'ebc-x-pad'), xrow);
  box.append(plot);
  if (series.length > shown.length) box.append(moreSeries(series.length));
  ctx.el.append(box);
}

/* ---------------------------------------------------------------- складені смуги */

function drawStacked(ctx, v) {
  const parts = arr(v.parts);
  const rows = arr(v.rows);
  const colors = partColors(parts);
  const sums = rows.map(r => arr(r.values).reduce((a, x) => a + Math.max(0, num(x)), 0));
  const maxSum = sums.reduce((m, x) => Math.max(m, x), 0);
  const box = h('div', 'ebc-stack');
  box.append(legend(parts.map((p, i) => ({ label: p.label, color: colors[i].color }))));
  if (!ctx.compact && v.dimLabel) box.append(axisCap(v.dimLabel, T.total));
  const ol = h('ol', 'ebc-stack-rows');
  css(ol, { '--ebc-valch': Math.min(16, Math.max(maxLen(rows.map(r => r.totalText)), maxLen(rows.map(r => r.extraText))) + 1) });
  rows.forEach((r, ri) => {
    const m = mark(ctx, 'ebc-stack-row', {
      pick: r.pick,
      name: `${str(r.label)}: ${parts.map((p, i) => `${str(p.label)} — ${fmtNum(num(arr(r.values)[i]))}`).join('; ')}; ${T.total.toLowerCase()} — ${str(r.totalText)}`,
      tip: () => {
        const list = parts.map((p, i) => ({ color: colors[i].color, value: fmtNum(num(arr(r.values)[i])), label: p.label }));
        list.push({ value: r.totalText, label: join([T.total.toLowerCase(), r.extraText], ' · ') });
        return { title: r.label, rows: list };
      },
    });
    const bar = css(h('span', 'ebc-stack-bar'), { width: pct(maxSum > 0 ? sums[ri] / maxSum * 100 : 0) });
    parts.forEach((p, i) => {
      const val = Math.max(0, num(arr(r.values)[i]));
      if (!(val > 0)) return;
      bar.append(css(h('span', 'ebc-seg', t('span', 'ebc-seg-t', fmtNum(val))), { 'flex-grow': val, '--c': colors[i].color, '--ink': colors[i].ink }));
    });
    m.append(t('span', 'ebc-bar-label', r.label, true), h('span', 'ebc-stack-track', bar),
      h('span', 'ebc-bar-value', [t('b', '', r.totalText), r.extraText ? t('small', '', r.extraText) : null]));
    ol.append(h('li', '', m));
  });
  box.append(ol);
  ctx.el.append(box);
}

/* ---------------------------------------------------------------- частка: кільце, сегменти, смуги */

function shareTotal(v) {
  if (v.totalText == null && !v.totalLabel) return null;
  return h('div', 'ebc-share-total', [t('strong', '', v.totalText), t('span', '', v.totalLabel)]);
}
function shareLegend(ctx, items, colors, hover) {
  return h('ul', 'ebc-share-legend', items.map((it, i) => {
    const m = mark(ctx, 'ebc-share-item', {
      pick: it.pick,
      name: `${str(it.label)}: ${join([it.valueText, it.shareText], ', ')}`,
      tip: () => ({ title: it.label, rows: [{ color: colors[i].color, value: it.valueText, label: it.shareText }] }),
      hooks: hover ? { on: () => hover(i), off: () => hover(-1) } : null,
    });
    m.append(swatch(colors[i].color), t('span', 'ebc-share-name', it.label, true), t('b', 'ebc-share-value', it.valueText),
      t('span', 'ebc-share-pct', it.shareText));
    return h('li', '', m);
  }));
}
function drawShare(ctx, v) {
  const items = arr(v.items);
  let variant = ctx.variant === 'segmented' || ctx.variant === 'bars' ? ctx.variant : 'ring';
  let note = null;
  if (variant !== 'bars' && items.length > SERIES_MAX) {
    variant = 'bars';
    note = `Частин більше ніж ${SERIES_MAX}, тому показано смугами.`;
  }
  if (variant === 'bars') {
    const bx = h('div', 'ebc-share ebc-share--bars');
    add(bx, shareTotal(v));
    // одне число в кінці смуги (кількість); частка — у підказці й у «Таблицею»
    bx.append(barsList(ctx, items.map(it => ({ label: it.label, value: it.value, valueText: it.valueText, tipText: it.shareText, pick: it.pick }))));
    if (note) bx.append(noteLine(note));
    ctx.el.append(bx);
    return;
  }
  const colors = shareColors(items, v.ordinal);
  const box = h('div', `ebc-share ebc-share--${variant === 'ring' ? 'ring' : 'seg'}`);
  const shapes = [];
  const hover = i => { shapes.forEach((shape, k) => { if (shape) shape.classList.toggle('is-dim', i >= 0 && k !== i); }); };
  const shapeTip = (node, it, i) => {
    const over = () => {
      showTip(node, { title: it.label, rows: [{ color: colors[i].color, value: it.valueText, label: it.shareText }] }, node.closest('.ebc-donut') || node);
      hover(i);
    };
    node.addEventListener('pointerenter', over);
    node.addEventListener('pointermove', () => { if (tip.target !== node) over(); });
    node.addEventListener('pointerleave', () => { if (tip.target === node) hideTip(); hover(-1); });
  };
  if (variant === 'ring') {
    // частини кільця — дуги-шляхи (shareArcs + arcPath), між ними проміжок; клавіатура працює з легендою
    const donut = h('div', 'ebc-donut');
    const svg = s('svg', { viewBox: '0 0 120 120', class: 'ebc-donut-svg', 'aria-hidden': 'true', focusable: 'false' });
    svg.append(s('circle', { cx: 60, cy: 60, r: 48, fill: 'none', class: 'ebc-ring-track', 'stroke-width': 12 }));
    shareArcs(items.map(it => it.value), { r: 48, gap: 2.2 }).forEach((seg, i) => {
      if (!seg) { shapes.push(null); return; }
      const arc = css(s('path', { d: arcPath(60, 60, 48, seg.start, seg.end), fill: 'none', class: 'ebc-arc', 'stroke-width': 12 }), { '--c': colors[i].color });
      shapeTip(arc, items[i], i);
      svg.append(arc);
      shapes.push(arc);
    });
    donut.append(svg, h('div', 'ebc-donut-c', [t('strong', '', v.totalText), t('small', '', v.totalLabel)]));
    box.append(donut);
  } else {
    add(box, shareTotal(v));
    const bar = h('div', 'ebc-segbar');
    items.forEach((it, i) => {
      const val = Math.max(0, num(it.value));
      if (!(val > 0)) { shapes.push(null); return; }
      const seg = css(h('span', 'ebc-seg', t('span', 'ebc-seg-t', it.shareText)), { 'flex-grow': val, '--c': colors[i].color, '--ink': colors[i].ink });
      shapeTip(seg, it, i);
      bar.append(seg);
      shapes.push(seg);
    });
    box.append(bar);
  }
  box.append(shareLegend(ctx, items, colors, hover));
  ctx.el.append(box);
}

/* ---------------------------------------------------------------- показники проти межі */

function drawMeters(ctx, v) {
  const box = h('div', 'ebc-meters');
  if (!ctx.compact && v.measureLabel) box.append(t('div', 'ebc-cap', v.measureLabel));
  const ol = h('ol', 'ebc-meter-rows');
  for (const r of arr(v.rows)) {
    const tn = TONES.includes(r.tone) ? r.tone : 'accent';
    const share = num(r.max) > 0 ? clamp(num(r.value) / num(r.max), 0, 1) : 0;
    const m = mark(ctx, 'ebc-meter', {
      pick: r.pick,
      name: `${str(r.label)}: ${str(r.valueText)} ${T.of} ${str(r.maxText)}${r.shareText ? `, ${r.shareText}` : ''}`,
      tip: () => ({ title: r.label, rows: [{ color: toneVar(tn), value: `${str(r.valueText)} ${T.of} ${str(r.maxText)}`, label: r.shareText }] }),
    });
    css(m, { '--c': toneVar(tn) });
    const fill = css(h('span', `ebc-meter-fill${share > 0 ? ' is-some' : ''}`), { width: pct(share * 100) });
    const shareText = h('span', 'ebc-meter-pct');
    if (tn === 'good' || tn === 'warn' || tn === 'bad') {
      shareText.append(icon(TONE_ICON[tn]));
      shareText.setAttribute('data-tone', tn);
    }
    shareText.append(t('span', '', r.shareText));
    m.append(t('span', 'ebc-meter-label', r.label, true), h('span', 'ebc-meter-text', [t('b', '', r.valueText), t('span', '', ` ${T.of} ${str(r.maxText)}`)]),
      h('span', 'ebc-meter-track', fill), shareText);
    ol.append(h('li', '', m));
  }
  box.append(ol);
  ctx.el.append(box);
}

/* ---------------------------------------------------------------- календар */

function drawCalendar(ctx, v) {
  const cal = calendarLayout(v, { maxMonths: ctx.opts.maxMonths, today: ctx.opts.today });
  if (!cal) { renderState(ctx.el, 'empty', { title: ctx.labels.noData }); return; }
  const box = h('div', 'ebc-cal');
  const grid = h('div', 'ebc-cal-months');
  for (const mo of cal.months) {
    const block = h('div', 'ebc-cal-month', t('div', 'ebc-cal-title', `${MONTHS[mo.m]} ${mo.y}`));
    const g = h('div', 'ebc-cal-grid');
    for (const w of WEEKDAYS) { const n = t('span', 'ebc-cal-wd', w); n.setAttribute('aria-hidden', 'true'); g.append(n); }
    const lead = dayParts(Date.UTC(mo.y, mo.m, 1)).wd;
    for (let b = 0; b < lead; b++) g.append(h('span', 'ebc-cal-blank'));
    const last = daysInMonth(mo.y, mo.m);
    for (let d = 1; d <= last; d++) {
      const ms = Date.UTC(mo.y, mo.m, d);
      const key = isoDay(ms);
      const rec = cal.map[key];
      let cell;
      if (rec) {
        const items = arr(rec.items);
        cell = mark(ctx, 'ebc-cal-day', {
          name: `${fmtDayLong(key)}: ${join([v.countLabel, fmtNum(num(rec.count))], ' — ')}`,
          tip: () => ({
            title: fmtDayLong(key),
            rows: [{ value: fmtNum(num(rec.count)), label: arr(v.countForms).length === 3 ? plural(num(rec.count), v.countForms) : v.countLabel }],
            lines: items.slice(0, 5), more: items.length > 5 ? `і ще ${items.length - 5}` : '',
          }),
        });
        cell.setAttribute('data-l', calendarLevel(num(rec.count), cal.maxC));
      } else {
        cell = h('span', 'ebc-cal-day');
        cell.setAttribute('data-l', '0');
      }
      if (ms < cal.from || ms > cal.to) cell.setAttribute('data-out', '');
      if (key === cal.todayIso) cell.setAttribute('data-today', '');
      cell.append(String(d));
      g.append(cell);
    }
    block.append(g);
    grid.append(block);
  }
  box.append(grid);
  const scale = h('span', 'ebc-cal-scale', t('span', '', T.less));
  for (let l = 1; l <= 4; l++) { const key = h('i', 'ebc-cal-key'); key.setAttribute('data-l', l); scale.append(key); }
  scale.append(t('span', '', T.more));
  box.append(h('div', 'ebc-cal-legend', [v.countLabel ? t('span', 'ebc-cal-legend-name', `${str(v.countLabel)}:`) : null, scale]));
  if (cal.hidden > 0) {
    box.append(noteLine(`Показано ${cal.months.length} ${plural(cal.months.length, ['місяць', 'місяці', 'місяців'])} із записами. Решта періоду — у таблиці.`));
  }
  ctx.el.append(box);
}

/* ---------------------------------------------------------------- зведена */

function drawPivot(ctx, v) {
  const cols = arr(v.cols);
  const rows = arr(v.rows);
  let max = num(v.max);
  if (!(max > 0)) for (const r of rows) for (const x of arr(r.values)) max = Math.max(max, num(x));
  const rowTip = r => () => {
    const list = cols.map((c, i) => ({ value: arr(r.valueTexts)[i] || T.noValue, label: c.label }));
    list.push({ value: r.totalText, label: T.total.toLowerCase() });
    return { title: r.label, rows: list };
  };
  const rowName = r => `${str(r.label)}: ${cols.map((c, i) => `${str(c.label)} — ${str(arr(r.valueTexts)[i] || T.noValue)}`).join('; ')}; ${T.total.toLowerCase()} — ${str(r.totalText)}`;
  const box = h('div', 'ebc-pivot');
  box.setAttribute('data-cols', pivotSize(cols.length));
  if (!ctx.compact) add(box, axisCap(join([v.rowLabel, v.colLabel], ' × '), v.valueLabel));

  // широко: справжня таблиця
  const wrap = h('div', 'ebc-pivot-table');
  wrap.setAttribute('data-ebc-group', '');
  const table = h('table', 'ebc-pivot-t');
  const thead = h('thead');
  if (cols.some(c => c.group)) {
    const trg = h('tr', 'ebc-pivot-groups', h('td'));
    for (let i = 0; i < cols.length;) {
      const g = cols[i].group || '';
      let span = 1;
      while (i + span < cols.length && (cols[i + span].group || '') === g) span++;
      const thg = t('th', '', g);
      thg.colSpan = span;
      thg.scope = 'colgroup';
      trg.append(thg);
      i += span;
    }
    trg.append(h('td'));
    thead.append(trg);
  }
  const trh = h('tr');
  const corner = t('th', 'ebc-pivot-corner', v.rowLabel || '');
  corner.scope = 'col';
  trh.append(corner);
  for (const c of cols) { const th = t('th', 'eb-num', c.label, true); th.scope = 'col'; trh.append(th); }
  const thT = t('th', 'eb-num ebc-pivot-total', T.total);
  thT.scope = 'col';
  trh.append(thT);
  thead.append(trh);
  table.append(thead);
  const tbody = h('tbody');
  for (const r of rows) {
    const th = h('th', 'ebc-pivot-rowh');
    th.scope = 'row';
    const m = mark(ctx, 'ebc-pivot-row', { pick: r.pick, name: rowName(r), tip: rowTip(r) });
    m.append(t('span', '', r.label, true));
    th.append(m);
    const tr = h('tr', '', th);
    cols.forEach((c, i) => {
      const val = num(arr(r.values)[i]);
      const text = arr(r.valueTexts)[i];
      const td = t('td', `eb-num ebc-pivot-cell${val > 0 ? '' : ' is-zero'}`, text == null ? '' : text);
      td.title = `${str(r.label)} · ${str(c.label)}: ${str(text || T.noValue)}`;
      tr.append(css(td, { '--h': `${heatOf(val, max)}%` }));
    });
    tr.append(t('td', 'eb-num ebc-pivot-total', r.totalText));
    tbody.append(tr);
  }
  table.append(tbody);
  if (arr(v.colTotals).length) {
    const thf = t('th', '', T.total);
    thf.scope = 'row';
    const trf = h('tr', '', thf);
    cols.forEach((c, i) => trf.append(t('td', 'eb-num', v.colTotals[i] == null ? '' : v.colTotals[i])));
    trf.append(t('td', 'eb-num ebc-pivot-total', v.colTotals[cols.length] == null ? '' : v.colTotals[cols.length]));
    table.append(h('tfoot', '', trf));
  }
  wrap.append(table);
  box.append(wrap);

  // вузько: ті самі числа списком рядків, нічого не прокручується вбік
  const list = h('ol', 'ebc-pivot-list');
  list.setAttribute('data-ebc-group', '');
  for (const r of rows) {
    const m = mark(ctx, 'ebc-pivot-item', { pick: r.pick, name: rowName(r), tip: rowTip(r) });
    m.append(h('span', 'ebc-pivot-item-head', [t('b', '', r.label, true), t('span', 'ebc-pivot-item-total', r.totalText)]));
    const cells = h('span', 'ebc-pivot-item-cells');
    cols.forEach((c, i) => {
      const val = num(arr(r.values)[i]);
      if (!(val > 0)) return;
      cells.append(css(h('span', 'ebc-pivot-chip', [t('span', '', c.label), t('b', '', arr(r.valueTexts)[i])]), { '--h': `${heatOf(val, max)}%` }));
    });
    if (!cells.childNodes.length) cells.append(t('span', 'ebc-pivot-none', T.noValue));
    m.append(cells);
    list.append(h('li', '', m));
  }
  box.append(list);
  ctx.el.append(box);
  ctx.fit.push(fitPivot(box, table));
}
/** Таблиця — лише коли кожен стовпець вміщається з цілими словами; інакше список. Міряється, а не вгадується. */
function fitPivot(box, table) {
  return () => {
    box.removeAttribute('data-fit');
    box.classList.add('ebc-pivot--probe');
    const avail = box.getBoundingClientRect().width;
    const need = table.getBoundingClientRect().width;
    box.classList.remove('ebc-pivot--probe');
    if (!(avail > 0) || !(need > 0)) return;
    box.setAttribute('data-fit', need <= avail + 0.5 ? 'table' : 'list');
  };
}

/* ---------------------------------------------------------------- часова шкала */

function drawTimeline(ctx, v) {
  const tl = timelineLayout(v);
  if (!tl) { renderState(ctx.el, 'empty', { title: ctx.labels.noData }); return; }
  const box = h('div', 'ebc-tl');
  const axis = h('div', 'ebc-tl-axis');
  axis.setAttribute('aria-hidden', 'true');
  const scale = h('div', 'ebc-tl-scale');
  for (const tk of tl.ticks) scale.append(css(t('span', 'ebc-tl-tick', tk.label), { left: pct(tl.pos(tk.ms)) }));
  if (tl.hasToday) {
    const at = tl.pos(tl.today);
    const flag = css(t('span', `ebc-tl-flag${at > 80 ? ' is-right' : at < 20 ? ' is-left' : ''}`, T.today), { left: pct(at) });
    scale.append(flag);
  }
  ctx.fit.push(fitTicks(scale));
  axis.append(h('span', 'ebc-tl-pad'), scale, h('span', 'ebc-tl-pad'));
  box.append(axis);

  const ol = h('ol', 'ebc-tl-rows');
  for (const it of tl.shown) {
    const tn = tone(it.tone);
    const ms = parseDay(it.date);
    const dateText = fmtDay(it.date);
    const m = mark(ctx, 'ebc-tl-row', {
      pick: it.pick,
      name: `${join([it.label, it.sub], ', ')}: ${join([it.statusLabel, dateText], ', ')}`,
      tip: () => ({ title: join([it.label, it.sub], ' · '), rows: [{ color: toneVar(tn), value: fmtDayLong(it.date), label: it.statusLabel }] }),
    });
    m.append(h('span', 'ebc-tl-name', [t('b', '', it.label, true), it.sub ? t('small', '', it.sub, true) : null]));
    const track = h('span', 'ebc-tl-track');
    if (tl.hasToday) track.append(css(h('i', 'ebc-tl-now'), { left: pct(tl.pos(tl.today)) }));
    if (!Number.isNaN(ms)) track.append(css(h('i', 'ebc-tl-dot'), { left: pct(tl.pos(ms)), '--c': toneVar(tn) }));
    m.append(track, h('span', 'ebc-tl-status', [
      h('span', `eb-chip eb-chip--${tn}`, [icon(TONE_ICON[tn]), t('span', '', it.statusLabel)]),
      t('span', 'ebc-tl-date', dateText),
    ]));
    ol.append(h('li', '', m));
  }
  box.append(ol);
  if (tl.hidden > 0) box.append(noteLine(`І ще ${tl.hidden} — у таблиці.`));
  ctx.el.append(box);
}

/* ---------------------------------------------------------------- список, плитки, таблиця, підсумки */

function drawList(ctx, v) {
  ctx.el.append(listRows(arr(v.rows)));
  if (v.moreText) ctx.el.append(noteLine(v.moreText));
}
/** «51 особа»: число велике, одиниця менша, обидва в одному рядку; textContent той самий. */
function tileValue(text) {
  const parts = tileValueParts(text);
  if (!parts) return t('strong', 'ebc-tile-value', str(text));
  return h('strong', 'ebc-tile-value', [`${parts[0]} `, t('span', 'ebc-tile-unit', parts[1])]);
}
function drawTiles(ctx, v) {
  const box = h('div', 'ebc-tiles');
  if (v.total) {
    box.append(h('div', 'ebc-tile ebc-tile--total', [
      t('span', 'ebc-tile-label', v.total.label, true), tileValue(v.total.valueText),
      v.total.sub ? t('small', 'ebc-tile-sub', v.total.sub) : null,
    ]));
  }
  for (const tile of arr(v.tiles)) {
    const m = mark(ctx, 'ebc-tile', {
      pick: tile.pick,
      name: `${str(tile.label)}: ${join([tile.valueText, tile.sub], ', ')}`,
      tip: () => ({ title: tile.label, rows: [{ value: tile.valueText, label: tile.sub }] }),
    });
    m.append(t('span', 'ebc-tile-label', tile.label, true), tileValue(tile.valueText));
    if (tile.sub) m.append(t('small', 'ebc-tile-sub', tile.sub));
    box.append(m);
  }
  // плитки ділять ряд порівну; межа не дає двом-трьом плиткам розтягнутися на всю широку картку
  css(box, { '--ebc-n': box.children.length || 1 });
  ctx.el.append(box);
}
function drawTable(ctx, v) {
  const columns = arr(v.columns);
  const rows = arr(v.rows).map(r => ({
    tone: r && r.tone,
    cells: columns.map(c => {
      if (!r) return '';
      // стовпець з chipTone показує текст чипом стану в тоні, що рядок тримає під цим ключем
      if (c.chipTone && r[c.chipTone] && r[c.key] != null && r[c.key] !== T.noValue) return { text: r[c.key], tone: r[c.chipTone] };
      return r[c.key];
    }),
  }));
  ctx.el.append(tableNode(columns.map(c => ({ label: c.label, key: c.key, num: c.align === 'right' || c.align === 'num' })), rows, { label: ctx.opts.tableLabel }));
  if (v.shownText) ctx.el.append(noteLine(v.shownText));
}
function drawStats(ctx, v) {
  const items = arr(v.items);
  const box = h('div', 'ebc-stats');
  for (const it of items) {
    const tn = TONES.includes(it.tone) ? it.tone : 'neutral';
    const st = css(h('div', 'ebc-stat'), { '--c': toneVar(tn) });
    st.setAttribute('data-tone', tn);
    const val = h('strong', 'ebc-stat-value', t('span', '', it.valueText));
    if (tn === 'good' || tn === 'warn' || tn === 'bad') val.append(icon(TONE_ICON[tn]));
    st.append(val, t('span', 'ebc-stat-label', it.label));
    if (it.sub) st.append(t('small', 'ebc-stat-sub', it.sub));
    box.append(st);
  }
  // найвужча колонка вміщує найдовше число й найдовше слово підпису
  css(box, { '--ebc-stat-min': `${statMinWidth(items)}px` });
  ctx.el.append(box);
  if (arr(v.rows).length) ctx.el.append(listRows(v.rows));
  if (v.moreText) ctx.el.append(noteLine(v.moreText));
}

/* ---------------------------------------------------------------- персоналізація: банер, зображення, розумний модуль */

function drawBanner(ctx, v) {
  const size = v.size === 'big' || v.size === 'small' ? v.size : 'mid';
  const box = h('div', 'ebc-banner');
  box.setAttribute('data-size', size);
  box.append(h('div', 'ebc-banner-main', [tw('div', 'ebc-banner-heading', v.heading), v.text ? tw('p', 'ebc-banner-text', v.text) : null]));
  if (v.valueText != null && str(v.valueText) !== '') {
    const big = t('strong', '', v.valueText);
    box.append(h('div', 'ebc-banner-num', [big, v.valueLabel ? t('span', '', v.valueLabel) : null]));
    ctx.fit.push(fitValue(big, box));
  }
  ctx.el.append(box);
}
function artSvg(kind) {
  const svg = s('svg', { viewBox: '0 0 320 120', preserveAspectRatio: 'xMidYMid slice', class: 'ebc-art', 'aria-hidden': 'true', focusable: 'false' });
  if (kind === 'grid') {
    for (let i = 0; i <= 320; i += 20) svg.append(s('path', { d: `M${i} 0V120`, class: 'ebc-art-hair' }));
    for (let i = 0; i <= 120; i += 20) svg.append(s('path', { d: `M0 ${i}H320`, class: 'ebc-art-hair' }));
    for (const [x, y] of [[60, 40], [140, 80], [220, 40], [280, 100], [100, 100], [180, 20]]) {
      svg.append(s('path', { d: `M${x - 5} ${y}h10M${x} ${y - 5}v10`, class: 'ebc-art-line' }));
    }
    svg.append(s('rect', { x: 200, y: 60, width: 40, height: 20, class: 'ebc-art-fill' }));
    svg.append(s('rect', { x: 40, y: 60, width: 20, height: 20, class: 'ebc-art-fill ebc-art-fill--soft' }));
    svg.append(s('path', { d: 'M20 100L80 60l40 20 60-50 60 30 50-40', class: 'ebc-art-line ebc-art-line--strong' }));
  } else if (kind === 'bars') {
    [-10, 34, 78, 122, 166, 210, 254, 298].forEach((x, i) => {
      svg.append(s('path', { d: `M${x} 130l44-140h22l-44 140z`, class: `ebc-art-fill${i === 5 ? '' : i % 2 ? ' ebc-art-fill--soft' : ' ebc-art-fill--mute'}` }));
    });
    svg.append(s('path', { d: 'M0 96H320', class: 'ebc-art-hair' }));
    svg.append(s('path', { d: 'M0 24H320', class: 'ebc-art-hair' }));
  } else {
    [[110, 62], [236, 50]].forEach(([cx, cy], k) => {
      for (let i = 1; i <= 6; i++) {
        const R = i * (k ? 11 : 14);
        let d = '';
        for (let a = 0; a <= 48; a++) {
          const th = a / 48 * Math.PI * 2;
          const r = R * (1 + 0.13 * Math.sin(3 * th + i * 0.7 + k) + 0.07 * Math.cos(5 * th - i * 0.4));
          d += `${a ? 'L' : 'M'}${(cx + r * Math.cos(th) * 1.25).toFixed(1)} ${(cy + r * Math.sin(th) * 0.8).toFixed(1)}`;
        }
        svg.append(s('path', { d: `${d}Z`, class: `ebc-art-line${i === 2 ? ' ebc-art-line--strong' : ''}` }));
      }
    });
    svg.append(s('path', { d: 'M110 56v12M104 62h12M236 44v12M230 50h12', class: 'ebc-art-line ebc-art-line--strong' }));
  }
  return svg;
}
function drawImage(ctx, v) {
  const art = v.art === 'grid' || v.art === 'bars' ? v.art : 'contour';
  const fig = h('figure', 'ebc-image', artSvg(art));
  fig.setAttribute('data-art', art);
  if (v.caption) fig.append(t('figcaption', '', v.caption));
  ctx.el.append(fig);
}
function drawSmart(ctx, v) {
  const box = h('div', 'ebc-smart', h('div', 'ebc-smart-head', [icon('spark'), t('span', '', v.heading)]));
  const value = t('strong', 'ebc-smart-value', v.valueText);
  const row = h('div', 'ebc-smart-body', value);
  ctx.fit.push(fitValue(value, row));
  add(row, deltaPill(typeof v.delta === 'string' ? { text: v.delta, dir: 'flat' } : v.delta));
  box.append(row);
  if (v.reason) box.append(h('p', 'ebc-smart-reason', [icon('info'), t('span', '', v.reason)]));
  ctx.el.append(box);
}

/* ---------------------------------------------------------------- стани */

/**
 * Картка KPI (.eb-mod[data-kind="kpi"]) ховає свій заголовок, бо KPI сам пише підпис. Коли та сама картка
 * показує стан чи двійник, заголовок має повернутися: data-kpi="off" каже про це стилям.
 */
function kpiCard(el, drawn) {
  const mod = el && el.closest ? el.closest('.eb-mod[data-kind="kpi"]') : null;
  if (!mod) return null;
  if (drawn) mod.removeAttribute('data-kpi');
  else { mod.setAttribute('data-kpi', 'off'); mod.removeAttribute('data-tone'); mod.removeAttribute('data-tone-free'); }
  return mod;
}

export function renderState(el, status, opts = {}) {
  const st = STATE_TEXT[status] ? status : 'empty';
  kpiCard(el, false);
  if (tip.target && el.contains(tip.target)) hideTip();
  el.textContent = '';
  const box = h('div', `eb-state${opts.compact ? ' eb-state--compact' : ''}`);
  box.setAttribute('data-state', st);
  if (st === 'loading') attr(box, { role: 'status', 'aria-live': 'polite' });
  if (st === 'error') attr(box, { role: 'alert' });
  box.append(icon(STATE_ICON[st]), t('b', 'eb-state-title', opts.title || STATE_TEXT[st]));
  if (opts.text) box.append(t('p', 'eb-state-text', opts.text));
  if (opts.action && opts.action.label) {
    const btn = t('button', 'eb-btn eb-btn--sm', opts.action.label);
    btn.type = 'button';
    if (typeof opts.action.onClick === 'function') btn.addEventListener('click', opts.action.onClick);
    box.append(btn);
  }
  el.append(box);
  return el;
}

/* ---------------------------------------------------------------- двійник «Таблицею» */

export function renderTable(el, view, opts = {}) {
  if (tip.target && el.contains(tip.target)) hideTip();
  el.textContent = '';
  el.classList.add('eb-chart');
  el.setAttribute('data-kind', view && view.kind ? view.kind : '');
  el.setAttribute('data-twin', '');
  kpiCard(el, false);
  if (opts.accent && ACCENTS.includes(opts.accent)) el.setAttribute('data-accent', opts.accent);
  const data = tableOf(view);
  if (!data.columns.length || !data.rows.length) {
    return renderState(el, 'empty', { title: (opts.labels && opts.labels.noData) || STATE_TEXT.empty, compact: opts.compact });
  }
  const numeric = numericColumns(data.columns, data.rows);
  el.append(tableNode(
    data.columns.map((label, i) => ({ label, num: numeric[i] })),
    data.rows.map(cells => ({ cells })),
    { rowHeader: true, label: opts.tableLabel },
  ));
  return el;
}

/* ---------------------------------------------------------------- render */

const DRAW = {
  kpi: drawKpi, bars: drawBars, columns: drawColumns, stacked: drawStacked, share: drawShare, meters: drawMeters,
  line: drawLine, histogram: drawHistogram, calendar: drawCalendar, pivot: drawPivot, timeline: drawTimeline,
  list: drawList, tiles: drawTiles, table: drawTable, stats: drawStats, banner: drawBanner, image: drawImage,
  smart: drawSmart,
};

export function render(el, view, opts = {}) {
  if (opts.asTable) return renderTable(el, view, opts);
  const doc = el.ownerDocument || document;
  const labels = { noData: (opts.labels && opts.labels.noData) || STATE_TEXT.empty };
  const roving = opts.roving !== false;
  let restore = -1;
  if (doc.activeElement && doc.activeElement !== el && el.contains(doc.activeElement)) {
    restore = [...el.querySelectorAll('[data-ebc-mark]')].indexOf(doc.activeElement);
  }
  if (tip.target && el.contains(tip.target)) hideTip();
  el.textContent = '';
  el.classList.add('eb-chart');
  el.classList.toggle('ebc-still', opts.motion === false);
  el.classList.toggle('ebc-compact', !!opts.compact);
  el.removeAttribute('data-twin');
  el.setAttribute('data-kind', view && view.kind ? view.kind : '');
  el.setAttribute('data-roving', roving ? 'on' : 'off');
  if (opts.accent && ACCENTS.includes(opts.accent)) el.setAttribute('data-accent', opts.accent);
  else el.removeAttribute('data-accent');
  const variant = view ? variantOf(view.kind, opts.variant) : '';
  if (variant) el.setAttribute('data-variant', variant); else el.removeAttribute('data-variant');

  if (isEmpty(view) || view.kind === 'carousel') {
    watch(el, []);
    return renderState(el, 'empty', { title: labels.noData, compact: opts.compact });
  }
  const ctx = {
    el, opts, labels, variant, compact: !!opts.compact, roving, fit: [],
    onPick: typeof opts.onPick === 'function' ? opts.onPick : null,
  };
  if (view.kind !== 'kpi') kpiCard(el, false);
  DRAW[view.kind](ctx, view);
  watch(el, ctx.fit);
  if (roving) wireRoving(el);
  if (restore >= 0) {
    const ms = el.querySelectorAll('[data-ebc-mark]');
    const next = ms[Math.min(restore, ms.length - 1)];
    if (next && visible(next)) next.focus({ preventScroll: true });
  }
  return el;
}

/* ---------------------------------------------------------------- мініатюри каталогу */

/** Мініатюра 64×44 виду (і варіанта) для каталогу «Модулі»: сталі фігури з previewShapes, даних не бере. */
export function preview(kind, variant) {
  const svg = s('svg', { viewBox: PREVIEW_VIEWBOX, class: 'ebc-pv', 'aria-hidden': 'true', focusable: 'false' });
  for (const [tag, attrs] of previewShapes(kind, variant)) svg.append(s(tag, attrs));
  return svg;
}

