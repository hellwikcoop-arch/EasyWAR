// easyBASE: дашборд теки з модулів (DOM). Перенесено з прототипу (proto/src/app.js) під правила
// робочого середовища: шапка «Основні показники» зі знаком бригади, «Спільний період», фільтри
// кліком, сітка карток на 12 колонок із меню «⋯», стани карток, карусель, каталог «Модулі» і
// «Льотний склад» (easybase-hero.js). Дані: loadFolder (спільне читання теки) → buildDataset →
// createEasybaseCore; розклад і рішення теки — easybase-store.js у даних профілю. Чиста логіка —
// easybase-dashboard-core.js; графіки — easybase-charts.js. DOM лише через createElement і
// textContent; нічого не надсилає в мережу й не пише у файли теки.
// Перевірка — tests/easybase-dashboard.test.mjs.
import * as charts from './easybase-charts.js';
import { calendarMonths } from './easybase-charts-core.js';
import { ART_KINDS, LABELS, catalogFor } from './easybase-catalog-core.js';
import { buildDataset } from './easybase-data-core.js';
import { changedFiles, loadFolder } from './easybase-load.js';
import { createEasybaseStore } from './easybase-store.js';
import { createEasybaseCore } from './easybase-views-core.js';
import { createEmblem, el } from './easybase-emblem.js';
import { createPeople, peopleData } from './easybase-hero.js';
import {
  CAT_FILTERS, CONSTRUCTOR_SOON, EMPTY_DASHBOARD, MOTION_TEXT, NO_FILTERS, PERIOD_CAPTION, PERIOD_HINT, PHONES_NOTE, TITLE, TURN,
  addsText, canTable, cardBadges, catalogMeta, catalogView, countdownText, decisionsChanged, filterText, focusTarget, gridRows,
  menuModel, periodOptions, stateText, staleInstances, subLine, titleParts,
} from './easybase-dashboard-core.js';

const quote = text => `«${text}»`;
const CAT_TITLE_ID = 'eb-cat-title';
const message = error => String(error?.message ?? error ?? 'Не вдалося прочитати теку.');
// Значок без кольору як єдиного носія: кожен має іконку й слово.
const CHIP_ICON = { warn: 'warn', bad: 'bad', info: 'info' };

/** Сьогодні за місцевим часом: «рррр-мм-дд» (ядрам дата приходить ззовні). */
function localToday() {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Кнопка з ключем фокуса `data-fk` (фокус повертається на неї після перемальовування). */
function button(cls, text, fk, onClick, more = {}) {
  const node = el('button', { type: 'button', class: cls, text: text ?? null, 'data-fk': fk || null, ...more });
  if (onClick) node.addEventListener('click', onClick);
  return node;
}

// Текст значка — в окремому span: так задовгий значок обрізається трикрапкою в один рядок.
// Скорочений значок (full) показує коротке слово, а повний текст лишає в підказці й для читача екрана.
function badge(kind, text, ico, full = '') {
  const node = el('span', { class: `eb-badge eb-badge--${kind}`, title: full || null });
  if (ico) node.append(charts.icon(ico));
  if (full && full !== text) node.append(el('span', { class: 'eb-badge-text', 'aria-hidden': 'true', text }), el('span', { class: 'eb-sr', text: full }));
  else node.append(el('span', { class: 'eb-badge-text', text }));
  return node;
}

function field(label, control) {
  return el('label', { class: 'eb-field' }, el('span', { text: label }), control);
}

/**
 * Монтує дашборд теки в `root`. Параметри: `api` — tablesApi(invoke); `profile` — дані профілю;
 * `folderId`, `folderLabel`; `emblem` / `emblemImage` — сховища знака теки (tables.js); `focus` —
 * показник з плитки «Мого дашборда»; `view` — 'stats' | 'people'; `onView(вкладка)` — перейти на
 * вкладку ('dashboard' | 'people' | 'files'); `selfUpdates()` — позначки EasyFLY; `onOpenRecord(запис)`.
 * → { refresh, setView, checkStale, dispose }.
 */
export function mountEasybaseDashboard(root, {
  api, profile, folderId, folderLabel = '', emblem: emblemStore = null, emblemImage: imageStore = null, focus = '', view = 'stats',
  onView = null, selfUpdates = null, onOpenRecord = null,
} = {}) {
  const ui = {
    view: view === 'people' ? 'people' : 'stats', loading: false, error: '', note: '', today: localToday(), motion: 'auto',
    catalog: false, catFilter: 'all', catQuery: '', slide: {}, left: {}, slideTables: {}, stale: new Set(), connected: false,
  };
  let raw = null;
  let dataset = null;
  let core = null;
  let state = null;
  let lastScan = null;
  let pendingFocus = focus;
  let menu = null;          // { id, el, layer }
  let carousels = {};
  let layers = [];          // відкриті діалоги й меню; верхній — останній
  let scrim = null;
  let toastNode = null;
  let toastTimer = 0;
  let liveTimer = 0;
  let kpiWatch = null;
  let disposed = false;
  let dialogSeq = 0;

  const store = createEasybaseStore({ profile, folderId, today: ui.today, onNote: text => { ui.note = text; render(); } });
  const emblem = createEmblem({ emblemStore, imageStore, render: focusKey => render(focusKey), onError: text => toast(text, true) });
  const people = createPeople({ emblem, folderLabel, refresh, loading: () => ui.loading, rerender: () => render(), onOpenRecord,
    counts: () => (core && state ? core.head(state).counts : null) });

  const host = el('div', { class: 'eb-dash' });
  const viewNode = el('div', { class: 'eb-stack eb-view' });
  const layerNode = el('div', { class: 'eb-layers' });
  const live = el('div', { class: 'eb-sr', 'aria-live': 'polite', 'aria-atomic': 'true' });
  host.append(viewNode, layerNode, live);
  root.replaceChildren(host);

  /* ------------------------------------------------------------------ дрібниці */

  const section = () => host.closest('.ws-easybase') ?? host;
  const narrow = () => window.matchMedia?.('(max-width:1180px)').matches ?? false;
  const phone = () => window.matchMedia?.('(max-width:700px)').matches ?? false;
  const systemStill = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const motionOn = () => ui.motion !== 'off' && !systemStill();
  const instances = () => state?.layout?.instances ?? [];
  const instanceOf = id => instances().find(inst => inst.id === id) ?? null;
  const titleOf = id => core?.modules.find(module => module.id === instanceOf(id)?.moduleId)?.title ?? '';

  function syncMotion() {
    const node = section();
    if (ui.motion === 'off') node.setAttribute('data-motion', 'off');
    else node.removeAttribute('data-motion');
  }

  /* ------------------------------------------------------------------ повідомлення */

  function say(text) {
    clearTimeout(liveTimer);
    live.textContent = '';
    liveTimer = setTimeout(() => { live.textContent = text; }, 40);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    toastNode?.remove();
    toastNode = null;
  }
  function toast(text, bad = false) {
    hideToast();
    toastNode = el('div', { class: `eb-toast${bad ? ' eb-toast--error' : ''}`, text, onclick: hideToast });
    layerNode.append(toastNode);
    say(text);
    toastTimer = setTimeout(hideToast, 5600);
  }

  /* ------------------------------------------------------------------ зміни стану */

  function rebuild() {
    dataset = buildDataset(raw, { today: ui.today, decisions: state.decisions, folder: folderLabel });
    core = createEasybaseCore(dataset, { today: ui.today });
  }

  /** Новий стан: записати (з паузою), перемалювати, сказати. → false, якщо дію відхилено. */
  function apply(next, { quiet = false, focus: focusKey = null, say: sayText = null } = {}) {
    if (!next || !core) return false;
    const note = next.notice;
    const prev = state;
    state = note ? core.clearNotice(next) : next;
    if (decisionsChanged(prev, state)) rebuild();
    store.save(state);
    if (!quiet) render(focusKey);
    if (note?.text) toast(note.text, note.tone === 'warn');
    else if (sayText) toast(sayText);
    return !(note && note.tone === 'warn');
  }

  /* ------------------------------------------------------------------ фокус після перемальовування */

  const shown = node => Boolean(node?.isConnected && (node.offsetWidth || node.offsetHeight || node.getClientRects().length));
  function findFk(fk) {
    let hidden = null;
    for (const node of host.querySelectorAll('[data-fk]')) {
      if (node.getAttribute('data-fk') !== fk) continue;
      if (shown(node)) return node;
      hidden ??= node;
    }
    return hidden;
  }
  function activeKey() {
    const active = document.activeElement;
    if (!active || !host.contains(active) || !active.getAttribute) return null;
    const fk = active.getAttribute('data-fk');
    if (fk) {
      const key = { fk };
      try { if (typeof active.selectionStart === 'number') key.sel = [active.selectionStart, active.selectionEnd]; } catch { /* не текстове поле */ }
      return key;
    }
    if (active.hasAttribute('data-ebc-mark')) {
      const chart = active.closest('[data-chart]');
      if (chart) return { chart: chart.getAttribute('data-chart'), index: [...chart.querySelectorAll('[data-ebc-mark]')].indexOf(active) };
    }
    return null;
  }
  function refocus(key) {
    if (!key) return false;
    const want = typeof key === 'string' ? { fk: key } : key;
    let node = null;
    if (want.fk) node = findFk(want.fk);
    else if (want.chart) {
      for (const chart of host.querySelectorAll('[data-chart]')) {
        if (chart.getAttribute('data-chart') !== want.chart) continue;
        const marks = chart.querySelectorAll('[data-ebc-mark]');
        node = marks[Math.min(Math.max(want.index, 0), marks.length - 1)] ?? null;
        break;
      }
    }
    if (!node || !shown(node) || node.disabled) return false;
    node.focus({ preventScroll: true });
    if (want.sel && node.setSelectionRange) { try { node.setSelectionRange(want.sel[0], want.sel[1]); } catch { /* не текстове поле */ } }
    return document.activeElement === node;
  }
  function focusables(box) {
    return [...box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter(node => !node.disabled && shown(node) && !node.closest('[inert]'));
  }
  function focusFirst(box, prefer) {
    if (prefer && refocus(prefer)) return;
    focusables(box)[0]?.focus({ preventScroll: true });
  }

  /* ------------------------------------------------------------------ шари: діалоги, меню, каталог на вузькому екрані */

  function catalogLayer() {
    if (!ui.catalog || !narrow() || ui.view !== 'stats') return null;
    const dock = viewNode.querySelector('.eb-dock');
    return dock ? { el: dock, kind: 'catalog', close: () => setCatalog(false) } : null;
  }
  const topLayer = () => (layers.length ? layers[layers.length - 1] : catalogLayer());
  function pushLayer(layer) {
    charts.hideTip();
    layer.back ??= activeKey() ?? document.activeElement;
    layers.push(layer);
    return layer;
  }
  function dropLayer(layer, keepFocus) {
    layers = layers.filter(item => item !== layer);
    (layer.root ?? layer.el)?.remove();
    if (keepFocus) return;
    let back = layer.back;
    if (back?.nodeType === 1) {
      if (shown(back)) { back.focus(); return; }
      back = null;
    }
    if (!refocus(back)) {
      const top = topLayer();
      if (top) focusFirst(top.el);
    }
  }
  /** Діалог: { title, text, actions: [{ label, cls, fk, run, focus, keepFocus }], cancel }. */
  function dialog(options) {
    hideToast();
    const id = `eb-dlg-${++dialogSeq}`;
    const box = el('div', { class: 'eb-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': id });
    box.append(el('h2', { class: 'eb-dialog-title', id, text: options.title }));
    if (options.text) {
      box.setAttribute('aria-describedby', `${id}-t`);
      box.append(el('p', { class: 'eb-dialog-text', id: `${id}-t`, text: options.text }));
    }
    const back = el('div', { class: 'eb-dialog-scrim' }, box);
    const layer = { el: box, root: back, kind: 'dialog' };
    const done = (fn, keepFocus) => { dropLayer(layer, keepFocus); fn?.(); };
    layer.close = () => done(options.cancel);
    const row = el('div', { class: 'eb-dialog-actions' });
    let first = null;
    for (const action of options.actions ?? []) {
      const node = button(`eb-btn${action.cls ? ` ${action.cls}` : ''}`, action.label, action.fk, () => done(action.run, action.keepFocus));
      if (action.focus) first = node;
      row.append(node);
    }
    if (row.childNodes.length) box.append(row);
    back.addEventListener('pointerdown', event => { if (event.target === back) layer.close(); });
    pushLayer(layer);
    layerNode.append(back);
    if (first) first.focus(); else focusFirst(box);
    return layer;
  }
  const note = (title, text) => dialog({ title, text, actions: [{ label: 'Зрозуміло', cls: 'eb-btn--primary', focus: true }] });

  function trapTab(event, box) {
    const list = focusables(box);
    if (!list.length) { event.preventDefault(); return; }
    const first = list[0];
    const last = list[list.length - 1];
    const active = document.activeElement;
    if (!box.contains(active)) { event.preventDefault(); first.focus(); return; }
    if (event.shiftKey && active === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
  }
  function onKeyDown(event) {
    if (!host.isConnected) return;
    const top = topLayer();
    if (!top) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      charts.hideTip();
      top.close();
      return;
    }
    if (event.key === 'Tab') { trapTab(event, top.el); return; }
    if (top.kind === 'menu' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      const target = event.target;
      if (target && ((target.tagName === 'INPUT' && target.type !== 'checkbox') || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) return;
      const list = focusables(top.el);
      if (!list.length) return;
      event.preventDefault();
      const at = list.indexOf(document.activeElement);
      list[(at + (event.key === 'ArrowDown' ? 1 : list.length - 1) + list.length) % list.length].focus();
    }
  }
  function onPointerDown(event) {
    if (!menu || menu.el.contains(event.target)) return;
    if (event.target.closest?.('.eb-mod-menu-btn')) return;
    closeMenu(true);
  }
  /**
   * Каталог на вузькому екрані — модальна шторка (затемнення, Tab по колу, Escape): тоді й для читача
   * екрана вона діалог (role=dialog, aria-modal); на широкому — бічна панель поруч із сіткою.
   */
  function syncDock(modal) {
    const dock = viewNode.querySelector('.eb-dock');
    if (!dock) return;
    if (modal) {
      dock.setAttribute('role', 'dialog');
      dock.setAttribute('aria-modal', 'true');
      dock.setAttribute('aria-labelledby', CAT_TITLE_ID);
      dock.removeAttribute('aria-label');
    } else {
      dock.setAttribute('role', 'complementary');
      dock.setAttribute('aria-label', 'Каталог модулів');
      dock.removeAttribute('aria-modal');
      dock.removeAttribute('aria-labelledby');
    }
  }
  function syncScrim() {
    const need = Boolean(catalogLayer());
    syncDock(need);
    if (need && !scrim) {
      scrim = el('div', { class: 'eb-scrim', onclick: () => setCatalog(false) });
      layerNode.prepend(scrim);
    } else if (!need && scrim) {
      scrim.remove();
      scrim = null;
    }
  }

  /* ------------------------------------------------------------------ перемальовування */

  function render(focusKey) {
    if (disposed) return;
    charts.hideTip();
    const keep = focusKey ?? activeKey();
    const y = window.scrollY;
    const menuTop = menu ? menu.el.scrollTop : 0;
    const dockBody = viewNode.querySelector('.eb-dock .eb-drawer-body');
    const dockTop = dockBody ? dockBody.scrollTop : 0;
    viewNode.style.minHeight = `${viewNode.offsetHeight}px`;
    carousels = {};
    viewNode.textContent = '';
    if (ui.view === 'people') renderPeople();
    else renderDashboard();
    viewNode.style.minHeight = '';
    const nextDock = viewNode.querySelector('.eb-dock .eb-drawer-body');
    if (nextDock && dockTop) nextDock.scrollTop = dockTop;
    if (Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y);
    ui.connected = host.isConnected;
    syncMenu(menuTop);
    syncScrim();
    if (!refocus(keep) && keep) {
      const top = topLayer();
      if (top && !top.el.contains(document.activeElement)) focusFirst(top.el);
    }
  }

  function renderPeople() {
    viewNode.append(people.hero());
    if (ui.error) viewNode.append(el('p', { class: 'ws-lib-message', 'data-tone': 'error', role: 'status', text: ui.error }));
    viewNode.append(people.state.model
      ? people.node()
      : el('p', { class: 'ws-lib-note', text: ui.loading ? 'EasyWAR читає таблиці теки…' : 'Натисніть «Оновити», щоб прочитати таблиці.' }));
  }

  /* ------------------------------------------------------------------ шапка, період, фільтри */

  function motionButton() {
    const still = systemStill();
    const on = ui.motion !== 'off';
    return button('eb-btn eb-btn--sm eb-btn--ghost', still ? MOTION_TEXT.system : on ? MOTION_TEXT.on : MOTION_TEXT.off, 'motion', toggleMotion,
      { 'aria-pressed': String(on && !still), 'aria-disabled': still ? 'true' : null });
  }
  function toggleMotion() {
    if (systemStill()) {
      toast('Анімацію вимкнено в налаштуваннях системи («зменшити рух»). Увімкнути її можна лише там.');
      return;
    }
    ui.motion = ui.motion === 'off' ? 'auto' : 'off';
    syncMotion();
    Promise.resolve(store.saveUi({ motion: ui.motion })).catch(() => {});
    render('motion');
    say(ui.motion === 'off' ? 'Анімацію вимкнено.' : 'Анімацію увімкнено.');
  }

  function buildHead() {
    const head = core ? core.head(state) : null;
    const sub = head ? head.sub : ui.loading ? 'Читаю таблиці…' : `Тека ${quote(folderLabel)}`;
    const up = button('eb-btn', ui.loading ? 'Читаю таблиці…' : 'Оновити', 'refresh', refresh);
    if (ui.loading) up.setAttribute('aria-disabled', 'true');
    const catalog = button('eb-btn', 'Каталог модулів', 'catalog-toggle', () => setCatalog(!ui.catalog),
      { 'aria-pressed': String(ui.catalog), 'aria-expanded': String(ui.catalog), 'aria-disabled': core ? null : 'true' });
    const soon = el('span', { class: 'eb-sr', id: 'eb-edit-soon', text: CONSTRUCTOR_SOON });
    const edit = button('eb-btn eb-btn--primary', 'Конструктор', 'edit-toggle', () => toast(`Конструктор: ${CONSTRUCTOR_SOON.toLocaleLowerCase('uk')}.`),
      { 'aria-disabled': 'true', 'aria-describedby': 'eb-edit-soon', title: CONSTRUCTOR_SOON });
    return el('div', { class: 'eb-head' },
      el('div', { class: 'eb-head-main' },
        emblem.enabled ? emblem.unitBadge(emblem.chosen()) : null,
        el('div', {}, el('h2', { class: 'eb-head-title', text: TITLE }), el('p', { class: 'eb-head-sub', text: sub }))),
      el('div', { class: 'eb-head-actions' }, up, catalog, edit, soon, motionButton()));
  }

  /** Куди повертається фокус у «Спільному періоді»: на телефоні список замість схованих кнопок. */
  function periodKey() {
    const pick = findFk('period-select');
    return pick && pick.getClientRects().length ? 'period-select' : `period:${state.layout.period.mode}`;
  }
  function buildPeriod() {
    const mode = state.layout.period.mode;
    const box = el('div', { class: 'eb-period', role: 'group', 'aria-label': PERIOD_CAPTION });
    box.append(el('span', { class: 'eb-period-caption', text: PERIOD_CAPTION }));
    const options = periodOptions(mode);
    box.append(el('div', { class: 'eb-seg' }, options.map(option => button('eb-seg-btn', option.label, `period:${option.id}`,
      () => apply(core.setPeriod(state, { mode: option.id })), { 'aria-pressed': String(option.current) }))));
    // На телефоні чотири кнопки займають три рядки: там їх заміняє список (CSS показує одне з двох).
    const pick = el('select', { class: 'eb-input eb-period-select', 'data-fk': 'period-select', 'aria-label': PERIOD_CAPTION },
      options.map(option => el('option', { value: option.id, text: option.label, selected: option.current })));
    pick.addEventListener('change', () => apply(core.setPeriod(state, { mode: pick.value }), { focus: 'period-select' }));
    box.append(pick);
    const range = core.periodRange(state);
    if (mode === 'range') {
      const from = el('input', { class: 'eb-input', type: 'date', value: range.from, 'data-fk': 'period-from' });
      const to = el('input', { class: 'eb-input', type: 'date', value: range.to, 'data-fk': 'period-to' });
      const push = () => {
        if (!from.value || !to.value) return;
        apply(core.setPeriod(state, { mode: 'range', from: from.value, to: to.value }));
      };
      from.addEventListener('change', push);
      to.addEventListener('change', push);
      box.append(el('div', { class: 'eb-period-range' }, field('з', from), field('по', to)));
    }
    box.append(el('span', { class: 'eb-period-text', text: range.text }));
    box.append(el('p', { class: 'eb-period-hint', text: PERIOD_HINT }));
    return box;
  }
  function buildChips() {
    const filters = state.layout.filters ?? [];
    const row = el('div', { class: 'eb-fchips', role: 'group', 'aria-label': 'Фільтри за значенням' });
    row.append(el('span', { class: 'eb-fchips-caption', text: filters.length ? 'Фільтри:' : NO_FILTERS }));
    filters.forEach((filter, i) => {
      const text = core.chipText(filter);
      row.append(el('span', { class: 'eb-fchip' },
        el('span', { class: 'eb-fchip-role', text: `${LABELS.filterRoles[filter.role] ?? filter.role}:` }), el('span', { text: filter.label }),
        button('eb-fchip-x', '✕', `chip:${filter.role}`, () => {
          const near = filters[i + 1]?.role ?? filters[i - 1]?.role ?? null;
          apply(core.removeFilter(state, filter.role), { focus: near ? `chip:${near}` : periodKey(), say: `Фільтр ${quote(text)} прибрано.` });
        }, { 'aria-label': `Прибрати фільтр ${quote(text)}` })));
    });
    if (filters.length >= 2) {
      row.append(button('eb-btn eb-btn--sm', 'Скинути всі', 'chips-clear', () => apply(core.clearFilters(state), { focus: periodKey(), say: 'Усі фільтри скинуто.' })));
    }
    return row;
  }
  function addPick(pick) {
    if (!pick?.role) return;
    apply(core.addFilter(state, pick), { say: `Додано фільтр ${quote(core.chipText(pick))}.` });
  }

  /* ------------------------------------------------------------------ дашборд */

  function renderDashboard() {
    viewNode.append(buildHead());
    if (ui.note) viewNode.append(el('div', { class: 'eb-strip', role: 'note' }, charts.icon('warn'), el('span', { text: ui.note })));
    if (!core) {
      const box = el('div', { class: 'eb-chart' });
      viewNode.append(box);
      if (ui.error) {
        charts.renderState(box, 'error', { text: ui.error, action: { label: 'Спробувати ще раз', onClick: refresh } });
      } else charts.renderState(box, 'loading', { text: ui.loading ? 'EasyWAR читає таблиці теки…' : 'Натисніть «Оновити», щоб прочитати таблиці.' });
      return;
    }
    if (ui.error) viewNode.append(el('div', { class: 'eb-strip eb-strip--bad', role: 'alert' }, charts.icon('bad'), el('span', { text: ui.error })));
    viewNode.append(buildPeriod(), buildChips());
    const grid = el('div', { class: 'eb-grid', id: 'eb-grid' });
    const dock = el('div', { class: 'eb-dock', role: 'complementary', 'aria-label': 'Каталог модулів' });
    viewNode.append(el('div', { class: 'eb-layout', 'data-dock': ui.catalog ? 'open' : 'closed' }, el('div', { class: 'eb-stack' }, grid), dock));
    const jobs = [];
    for (const inst of instances()) grid.append(buildCard(inst, jobs));
    if (!instances().length) grid.append(el('div', { class: 'eb-drop', text: EMPTY_DASHBOARD }));
    if (ui.catalog) fillCatalog(dock);
    viewNode.append(el('p', { class: 'eb-note eb-note--sm eb-foot', text: PHONES_NOTE }));
    for (const job of jobs) job();
    evenKpi(grid);
  }

  /** Картки KPI в одному рядку тримають числа на одній лінії: голови рядка — однакової висоти. */
  function evenKpi(grid) {
    kpiWatch?.disconnect();
    kpiWatch = null;
    const heads = [...grid.querySelectorAll('.eb-mod[data-kind="kpi"]:not([data-kpi="off"]) .ebc-kpi-head')];
    if (!heads.length) return;
    let queued = false;
    const measure = () => {
      queued = false;
      if (!grid.isConnected) return;
      for (const node of heads) node.style.minHeight = '';
      const cols = (getComputedStyle(grid).gridTemplateColumns || '').split(' ').filter(Boolean).length;
      const groups = new Map();
      if (cols === 12) {
        // Сітка на 12 колонок: рядки рахує ядро з ширин модулів.
        const rowOf = new Map(gridRows(instances(), 12).flatMap((row, i) => row.ids.map(id => [id, i])));
        for (const node of heads) {
          const key = rowOf.get(node.closest('.eb-mod')?.getAttribute('data-id'));
          if (key != null) groups.set(key, [...(groups.get(key) ?? []), node]);
        }
      } else {
        for (const node of heads) {
          const key = Math.round(node.closest('.eb-mod').getBoundingClientRect().top);
          groups.set(key, [...(groups.get(key) ?? []), node]);
        }
      }
      for (const list of groups.values()) {
        if (list.length < 2) continue;
        const tall = Math.max(...list.map(node => node.getBoundingClientRect().height));
        for (const node of list) node.style.minHeight = `${Math.ceil(tall)}px`;
      }
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(measure); } };
    measure();
    if (window.ResizeObserver) {
      kpiWatch = new ResizeObserver(queue);
      for (const node of heads) { const titles = node.querySelector('.ebc-kpi-titles'); if (titles) kpiWatch.observe(titles); }
      kpiWatch.observe(grid);
    }
  }

  /* ------------------------------------------------------------------ картка модуля */

  function buildCard(inst, jobs) {
    const id = inst.id;
    const res = core.viewFor(id, state);
    const meta = res.meta ?? {};
    const kind = meta.kind || res.view?.kind || '';
    const title = meta.title || titleOf(id);
    const ok = res.status === 'ok';
    const stale = ui.stale.has(id);
    const status = ui.loading ? 'loading' : !ok ? res.status : stale ? 'stale' : null;
    const card = el('article', { class: 'eb-mod', 'data-id': id, 'data-module': inst.moduleId, 'data-w': String(inst.w), 'data-kind': kind,
      'data-style': inst.style, 'data-accent': inst.accent, 'data-bg': inst.background, 'data-status': status });

    const h3 = el('h3', { class: 'eb-mod-title' });
    const canOpen = Boolean(meta.opensTab);
    if (canOpen) {
      const parts = titleParts(title);
      // Останнє слово й стрілка разом: стрілка ніколи не переноситься на окремий рядок.
      h3.append(button('eb-mod-open', null, `open:${id}`, () => gotoTab(meta.opensTab), { 'aria-label': `${title}. Відкрити вкладку ${quote(LABELS.tabs[meta.opensTab])}` },),);
      const open = h3.lastChild;
      if (parts.head) open.append(parts.head);
      open.append(el('span', { class: 'eb-mod-tail' }, parts.tail, el('span', { class: 'eb-mod-arrow', text: '›' })));
    } else h3.textContent = title;
    const tools = el('div', { class: 'eb-mod-tools' },
      button('eb-iconbtn eb-mod-menu-btn', '⋯', `menu:${id}`, () => toggleMenu(id),
        { 'aria-label': `Меню модуля ${quote(title)}`, title: 'Меню модуля', 'aria-haspopup': 'dialog', 'aria-expanded': String(menu?.id === id) }));
    card.append(el('header', { class: 'eb-mod-head' }, el('div', { class: 'eb-mod-titles' }, h3, el('p', { class: 'eb-mod-sub', text: subLine(meta) })), tools));
    card.append(el('div', { class: 'eb-badges' }, cardBadges(meta, { narrow: inst.w <= 2 }).map(item => badge(item.kind, item.text, item.icon, item.full))));

    const views = meta.views ?? [];
    const table = canTable(res);
    const asTable = table && state.layout.tables?.[id] === true;
    const unitCard = inst.moduleId === 'unit-card';
    if (ok && (views.length > 1 || table || unitCard)) {
      const ctl = el('div', { class: 'eb-mod-controls' });
      const seg = el('div', { class: 'eb-seg eb-seg--sm', role: 'group', 'aria-label': `Вид модуля ${quote(title)}` });
      if (views.length > 1) {
        for (const option of views) {
          seg.append(button('eb-seg-btn', LABELS.views[option] ?? option, `view:${id}:${option}`, () => {
            const next = core.setVariant(state, id, option);
            apply(asTable ? core.setTableView(next, id, false) : next);
          }, { 'aria-pressed': String(option === meta.variant && !asTable) }));
        }
      }
      ctl.append(seg);
      if (unitCard) {
        const select = el('select', { class: 'eb-input eb-select', 'data-fk': `unit:${id}`, 'aria-label': 'Підрозділ' },
          core.unitOptions().map(unit => el('option', { value: unit.id, text: unit.label, selected: inst.settings?.unit === unit.id })));
        select.addEventListener('change', () => apply(core.setSettings(state, id, { unit: select.value }), { focus: `unit:${id}` }));
        ctl.append(select);
      }
      if (table) {
        ctl.append(button('eb-btn eb-btn--sm eb-btn--ghost', 'Таблицею', `table:${id}`, () => apply(core.setTableView(state, id, !asTable)),
          { 'aria-pressed': String(asTable), title: 'Показати ті самі дані таблицею' }));
      }
      card.append(ctl);
    }

    const body = el('div', { class: 'eb-mod-body' });
    card.append(body);
    if (ok && kind === 'carousel') buildCarousel(body, inst, res, jobs);
    else {
      const chart = el('div', { class: 'eb-chart', 'data-chart': id });
      body.append(chart);
      jobs.push(() => drawChart(chart, inst, res, asTable));
    }
    if (ui.loading) body.append(el('div', { class: 'eb-mod-wait', text: stateText('loading') }));

    if (stale && !ui.loading) {
      card.append(el('div', { class: 'eb-strip eb-mod-partial', role: 'note' }, charts.icon('clock'), el('span', { text: stateText('stale') }),
        button('eb-btn eb-btn--sm', 'Оновити', `stale:${id}`, refresh, { 'aria-label': `Оновити дані модуля ${quote(title)}` })));
    }
    // Одна з таблиць модуля втратила потрібний стовпець: картка каже, що показує лише частину даних.
    if (meta.partial) {
      const part = meta.partial;
      const names = part.columns.map(quote).join(', ');
      const many = part.columns.length > 1;
      card.setAttribute('data-partial', '');
      card.append(el('div', { class: 'eb-strip eb-mod-partial', role: 'note' }, charts.icon('warn'),
        el('span', { text: `${part.text}${part.countText ? ` ${part.countText}` : ''}` }),
        button('eb-btn eb-btn--sm', 'Повернути', `partial-back:${id}`, () => apply(core.restoreColumns(state, part.colIds),
          { focus: `menu:${id}`, say: `${many ? 'Стовпці' : 'Стовпець'} ${names} повернуто.` }),
        { 'aria-label': `${many ? 'Повернути стовпці' : 'Повернути стовпець'} ${names}` })));
    }
    // Таблицям бракує частини того, що потрібно модулю: сказано прямо, нічого не вигадано.
    if (meta.gap) {
      card.setAttribute('data-gap', '');
      const strip = el('div', { class: 'eb-strip eb-strip--info eb-mod-partial eb-mod-gap', role: 'note' }, charts.icon('info'));
      if (inst.w <= 2) {
        strip.append(el('span', { text: 'Даних неповно' }), button('eb-btn eb-btn--sm', 'Чого бракує', `gap:${id}`,
          () => note(`${title}: чого бракує`, meta.gap.text), { 'aria-label': `Чого бракує модулю ${quote(title)}` }));
      } else strip.append(el('span', { text: meta.gap.text }));
      card.append(strip);
    }
    if (meta.linkSuggestion) card.append(linkStrip(inst, meta.linkSuggestion));
    if ((meta.appliedFilters ?? []).length) {
      card.append(el('footer', { class: 'eb-mod-foot', text: `Діє фільтр: ${meta.appliedFilters.map(filterText).join('; ')}` }));
    }
    if (canOpen && kind === 'kpi') {
      card.classList.add('eb-mod--link');
      card.addEventListener('click', event => {
        if (event.target.closest('button, a, input, select, textarea, label, [data-ebc-pick]')) return;
        gotoTab(meta.opensTab);
      });
    }
    return card;
  }

  /** Пропозиція зв'язати таблиці: нічого не зв'язується мовчки. */
  function linkStrip(inst, link) {
    const id = inst.id;
    const yes = () => apply(core.acceptLink(state, link.id), { focus: `menu:${id}`, say: 'Зв’язано. Фільтр за підрозділом тепер діє й на таблицю ПММ.' });
    const no = () => apply(core.declineLink(state, link.id), { focus: `menu:${id}`, say: 'Не зв’язано. Таблиця ПММ на цей фільтр не реагує.' });
    const strip = el('div', { class: 'eb-mod-strip' });
    if (inst.w <= 2) {
      // На малій картці питання не вміщується: одна тиха кнопка відкриває його, і до відповіді нічого не змінюється.
      strip.append(button('eb-btn eb-btn--sm', 'Зв’язати таблиці?', `link-ask:${id}`, () => dialog({
        title: 'Зв’язати таблиці?',
        text: link.text,
        actions: [
          { label: 'Пізніше', fk: `link-later:${id}` },
          { label: 'Не зв’язувати', fk: `link-no:${id}`, keepFocus: true, run: no },
          { label: 'Зв’язати', cls: 'eb-btn--primary', fk: `link-yes:${id}`, focus: true, keepFocus: true, run: yes },
        ],
      }), { 'aria-haspopup': 'dialog', title: link.text }));
    } else {
      strip.append(el('p', { text: link.text }),
        button('eb-btn eb-btn--sm eb-btn--primary', 'Зв’язати', `link-yes:${id}`, yes),
        button('eb-btn eb-btn--sm', 'Не зв’язувати', `link-no:${id}`, no));
    }
    return strip;
  }

  function drawChart(chart, inst, res, asTable) {
    const meta = res.meta ?? {};
    if (res.status === 'ok' && res.view) {
      charts.render(chart, res.view, {
        variant: meta.variant, accent: inst.accent, asTable: Boolean(asTable), motion: motionOn(), today: ui.today,
        maxMonths: calendarMonths(inst.w, phone()), labels: { noData: stateText('empty') }, tableLabel: meta.title, onPick: addPick,
      });
      return;
    }
    charts.renderState(chart, res.status, { title: meta.statusText || stateText(res.status), text: meta.hint || '' });
  }

  /* ------------------------------------------------------------------ карусель */

  function buildCarousel(body, inst, res, jobs) {
    const id = inst.id;
    const slides = res.view.slides ?? [];
    const n = slides.length;
    const auto = res.view.auto !== false;
    const cur = Math.max(0, Math.min(ui.slide[id] ?? 0, n - 1));
    ui.slide[id] = cur;
    ui.left[id] ??= TURN;
    const box = el('div', { class: 'eb-carousel', role: 'group', 'aria-roledescription': 'карусель', 'aria-label': res.meta.title });
    const track = el('div', { class: 'eb-carousel-track', tabindex: '0', 'data-fk': `track:${id}`, 'aria-label': 'Слайди каруселі. Стрілки ліворуч і праворуч гортають' });
    const slideEls = [];
    slides.forEach((slide, i) => {
      const r = core.viewFor(slide.ref, state);
      const rk = r.view?.kind ?? '';
      const key = `${id}/${slide.ref}`;
      const twin = r.view && rk !== 'carousel' && canTable(r);
      const asTable = twin && ui.slideTables[key] === true;
      const head = el('div', { class: 'eb-carousel-slide-title' }, slide.title, el('small', { text: `${i + 1} з ${n}` }));
      if (twin) {
        head.append(button('eb-btn eb-btn--sm eb-btn--ghost', 'Таблицею', `ctable:${id}:${i}`, () => {
          ui.slideTables[key] = !asTable;
          render(`ctable:${id}:${i}`);
        }, { 'aria-pressed': String(asTable), title: 'Показати ті самі дані таблицею' }));
      }
      const chart = el('div', { class: 'eb-chart', 'data-chart': `${id}/${i}` });
      const node = el('div', { class: 'eb-carousel-slide', role: 'group', 'aria-roledescription': 'слайд', 'aria-label': `${i + 1} з ${n}: ${slide.title}` }, head, chart);
      if (r.meta?.gap?.text) node.append(el('p', { class: 'eb-mod-foot eb-slide-gap', text: `Даних неповно: ${r.meta.gap.text}` }));
      if ((r.meta?.appliedFilters ?? []).length) node.append(el('p', { class: 'eb-mod-foot', text: `Діє фільтр: ${r.meta.appliedFilters.map(filterText).join('; ')}` }));
      track.append(node);
      slideEls.push(node);
      jobs.push(() => {
        if (r.status === 'ok' && r.view && rk !== 'carousel') {
          charts.render(chart, r.view, { variant: r.meta.variant, accent: inst.accent, asTable, motion: motionOn(), today: ui.today,
            maxMonths: calendarMonths(inst.w, phone()), labels: { noData: stateText('empty') }, tableLabel: slide.title, onPick: addPick });
        } else charts.renderState(chart, r.status === 'ok' ? 'empty' : r.status, { title: r.meta?.statusText ?? '', text: r.meta?.hint ?? '' });
      });
    });
    const dots = slides.map((slide, i) => button('eb-carousel-dot', null, `cdot:${id}:${i}`, () => showSlide(id, i, true), { 'aria-label': `Слайд ${i + 1}: ${slide.title}` }));
    const count = el('span', { class: 'eb-carousel-count' });
    const toggle = button('eb-switch', null, `cauto:${id}`, () => {
      ui.left[id] = TURN;
      apply(core.setCarouselAuto(state, id, !auto), { say: auto ? 'Карусель більше не гортає сама.' : 'Карусель гортає сама, раз на хвилину.' });
    }, { role: 'switch', 'aria-checked': String(auto) });
    toggle.append(el('span', { class: 'eb-switch-track' }), el('span', { text: 'Гортати самостійно' }));
    box.append(track, el('div', { class: 'eb-carousel-nav' },
      button('eb-iconbtn', '◀', `cprev:${id}`, () => showSlide(id, (ui.slide[id] + n - 1) % n, true), { 'aria-label': 'Попередній слайд' }),
      el('div', { class: 'eb-carousel-dots' }, dots),
      button('eb-iconbtn', '▶', `cnext:${id}`, () => showSlide(id, (ui.slide[id] + 1) % n, true), { 'aria-label': 'Наступний слайд' }),
      count, toggle));
    body.append(box);

    const c = { id, track, slides: slideEls, dots, count, n, auto, timer: 0 };
    carousels[id] = c;
    track.addEventListener('keydown', event => {
      if (event.target !== track) return;
      const to = event.key === 'ArrowRight' ? Math.min(n - 1, ui.slide[id] + 1) : event.key === 'ArrowLeft' ? Math.max(0, ui.slide[id] - 1)
        : event.key === 'Home' ? 0 : event.key === 'End' ? n - 1 : -1;
      if (to < 0) return;
      event.preventDefault();
      showSlide(id, to, true);
    });
    // Гортання пальцем чи колесом: слайд, на якому зупинилася стрічка, стає поточним.
    track.addEventListener('scroll', () => {
      clearTimeout(c.timer);
      c.timer = setTimeout(() => {
        if (!track.isConnected || !track.clientWidth) return;
        const i = Math.round(track.scrollLeft / track.clientWidth);
        if (i !== ui.slide[id] && i >= 0 && i < n) { ui.slide[id] = i; ui.left[id] = TURN; markSlide(c); }
      }, 140);
    });
    jobs.push(() => {
      track.style.scrollBehavior = 'auto';
      track.scrollLeft = cur * track.clientWidth;
      track.style.scrollBehavior = '';
      markSlide(c);
    });
  }
  function markSlide(c) {
    const cur = ui.slide[c.id] ?? 0;
    c.slides.forEach((node, i) => { node.inert = i !== cur; });
    c.dots.forEach((node, i) => { if (i === cur) node.setAttribute('aria-current', 'true'); else node.removeAttribute('aria-current'); });
    const text = countdownText(ui.left[c.id] ?? TURN, c.auto, c.n);
    if (c.count.textContent !== text) c.count.textContent = text;
  }
  function showSlide(id, index, byUser) {
    const c = carousels[id];
    if (!c?.n) return;
    const i = Math.max(0, Math.min(index, c.n - 1));
    ui.slide[id] = i;
    if (byUser) ui.left[id] = TURN;
    // Без анімації стрічка перескакує: CSS вимикає плавне гортання для [data-motion="off"] і «зменшити рух».
    c.track.scrollLeft = i * c.track.clientWidth;
    markSlide(c);
  }
  function tick() {
    if (document.hidden || !host.isConnected) return;
    for (const [id, c] of Object.entries(carousels)) {
      if (!c.track.isConnected) { delete carousels[id]; continue; }
      if (c.auto && c.n > 1) {
        const left = (ui.left[id] ?? TURN) - 1;
        if (left <= 0) {
          ui.left[id] = TURN;
          showSlide(id, (ui.slide[id] + 1) % c.n, false);
        } else ui.left[id] = left;
      }
      markSlide(c);
    }
  }

  /* ------------------------------------------------------------------ меню «⋯» */

  function toggleMenu(id) {
    if (menu?.id === id) { closeMenu(); return; }
    openMenu(id);
  }
  function openMenu(id) {
    closeMenu(true);
    if (!findFk(`menu:${id}`) || !instanceOf(id)) return;
    const box = el('div', { class: 'eb-menu eb-menu--fixed', role: 'dialog', 'aria-label': `Меню модуля ${quote(titleOf(id))}` });
    menu = { id, el: box };
    menu.layer = pushLayer({ el: box, kind: 'menu', back: `menu:${id}`, close: () => closeMenu() });
    layerNode.append(box);
    fillMenu();
    markMenu(id, true);
    placeMenu();
    focusFirst(box);
  }
  function closeMenu(keepFocus) {
    if (!menu) return;
    const m = menu;
    menu = null;
    markMenu(m.id, false);
    dropLayer(m.layer, keepFocus);
  }
  function markMenu(id, on) {
    const anchor = findFk(`menu:${id}`);
    if (!anchor) return;
    anchor.setAttribute('aria-expanded', String(on));
    const card = anchor.closest('.eb-mod');
    if (on) card?.setAttribute('data-menu-open', ''); else card?.removeAttribute('data-menu-open');
  }
  function syncMenu(scrollTop) {
    if (!menu) return;
    if (ui.view !== 'stats' || !instanceOf(menu.id) || !findFk(`menu:${menu.id}`)) { closeMenu(true); return; }
    fillMenu();
    markMenu(menu.id, true);
    // Новий розмір може перенести картку в інший рядок: повертаємо її в поле зору, щоб меню лишалося поруч.
    const card = findFk(`menu:${menu.id}`)?.closest('.eb-mod');
    if (card) {
      const rect = card.getBoundingClientRect();
      const vh = window.innerHeight;
      if (rect.top < 0 || rect.top > vh - 120) window.scrollBy(0, Math.round(rect.top - Math.min(140, vh / 4)));
    }
    placeMenu();
    if (scrollTop) menu.el.scrollTop = scrollTop;
  }
  function placeMenu() {
    if (!menu) return;
    const anchor = findFk(`menu:${menu.id}`);
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const box = menu.el;
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    const left = Math.max(8, Math.min(rect.right - w, vw - w - 8));
    let top = rect.bottom + 6;
    if (top + h > vh - 8) top = rect.top - h - 6 >= 8 ? rect.top - h - 6 : vh - h - 8;
    // Хай що з карткою, саме меню з екрана не виходить.
    top = Math.max(8, Math.min(top, vh - h - 8));
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  }
  function menuGroup(box, label) {
    const group = el('div', { class: 'eb-menu-group', role: 'group', 'aria-label': label }, el('div', { class: 'eb-menu-label', text: label }));
    box.append(group);
    return group;
  }
  function menuOptions(group, list, prefix, pick) {
    group.append(el('div', { class: 'eb-menu-row' }, list.map(option => button('eb-menu-opt', option.label, `${prefix}:${option.key}`,
      () => pick(option.key), { 'aria-pressed': String(option.current) }))));
  }
  function fillMenu() {
    const id = menu.id;
    const box = menu.el;
    const inst = instanceOf(id);
    const m = core.menuFor(state, id);
    box.textContent = '';
    if (!m || !inst) return;
    const p = `m:${id}:`;
    for (const part of menuModel(m, { style: inst.style })) {
      if (part.type === 'open') {
        box.append(button('eb-menu-item', part.label, `${p}open`, () => { closeMenu(true); gotoTab(part.tab); }, {}));
        box.lastChild.append(el('small', { text: '›' }));
      } else if (part.type === 'note') box.append(el('p', { class: 'eb-menu-note', text: part.text }));
      else if (part.type === 'options') {
        const pick = {
          size: w => apply(core.resize(state, id, w)),
          view: v => { const next = core.setVariant(state, id, v); apply(state.layout.tables?.[id] ? core.setTableView(next, id, false) : next); },
          style: s => apply(core.setStyle(state, id, s)),
          bg: b => apply(core.setBackground(state, id, b)),
        }[part.id];
        menuOptions(menuGroup(box, part.label), part.options, `${p}${part.id}`, pick);
      } else if (part.type === 'art') {
        menuOptions(menuGroup(box, part.label), ART_KINDS.map(art => ({ key: art, label: LABELS.arts[art] ?? art, current: inst.settings?.art === art })),
          `${p}art`, art => apply(core.setSettings(state, id, { art })));
      } else if (part.type === 'swatches') {
        const group = menuGroup(box, part.label);
        group.append(el('div', { class: 'eb-swatches', role: 'radiogroup', 'aria-label': 'Колір модуля' }, part.options.map(option => button('eb-swatch', null,
          `${p}accent:${option.key}`, () => apply(core.setAccent(state, id, option.key)),
          { 'data-accent': option.key, role: 'radio', 'aria-checked': String(option.current), 'aria-label': option.label, title: option.label }))));
        group.append(el('span', { class: 'eb-swatch-name', text: part.name }));
      } else if (part.type === 'period') fillPeriod(menuGroup(box, part.label), part, id, p);
      else if (part.type === 'parts') {
        const group = menuGroup(box, part.label);
        for (const item of part.parts) {
          const check = el('input', { type: 'checkbox', checked: item.on, 'data-fk': `${p}part:${item.id}` });
          check.addEventListener('change', () => apply(core.togglePart(state, id, item.id)));
          group.append(el('label', { class: 'eb-check' }, check, el('span', { text: item.label })));
        }
      } else if (part.type === 'carousel') {
        const group = menuGroup(box, part.label);
        const slides = core.slidesOf(state, id) ?? [];
        group.append(slides.length ? slideList(id, slides, `${p}slide:`) : el('p', { class: 'eb-menu-note', text: part.empty }));
        group.append(el('p', { class: 'eb-menu-note', text: part.note }));
      } else if (part.type === 'sep') box.append(el('hr', { class: 'eb-menu-sep' }));
      else if (part.type === 'copy') {
        box.append(button('eb-menu-item', part.label, `${p}copy`, () => {
          const before = instances().length;
          apply(core.copy(state, id));
          if (instances().length > before) toast(`Копію модуля ${quote(m.title)} поставлено поруч.`);
        }));
        box.lastChild.append(el('small', { text: part.small }));
      } else if (part.type === 'carousel-none') {
        box.append(button('eb-menu-item', part.label, `${p}car`, () => toast(`На дашборді ще немає каруселі. Поставте її з каталогу, розділ ${quote(LABELS.groups.personal)}.`)));
        box.lastChild.append(el('small', { text: part.small }));
      } else if (part.type === 'carousel-add') {
        box.append(button('eb-menu-item', part.label, `${p}car:${part.id}`, () => apply(core.addSlide(state, part.id, id), { say: `Модуль ${quote(m.title)} додано до каруселі.` })));
        if (part.small) box.lastChild.append(el('small', { text: part.small }));
      } else if (part.type === 'remove') {
        box.append(button('eb-menu-item eb-menu-item--danger', part.label, `${p}remove`, () => {
          const list = instances();
          const at = list.findIndex(item => item.id === id);
          const near = list[at + 1] ?? list[at - 1];
          closeMenu(true);
          apply(core.remove(state, id), { focus: near ? `menu:${near.id}` : 'catalog-toggle', say: `Модуль ${quote(m.title)} прибрано з дашборда. ${m.removeNote}.` });
        }));
      }
    }
  }
  function fillPeriod(group, part, id, p) {
    if (part.note) { group.append(el('p', { class: 'eb-menu-note', text: part.note })); return; }
    menuOptions(group, part.shared, `${p}per`, key => {
      if (key === 'shared') apply(core.setOwnPeriod(state, id, null));
      else if (!part.own) {
        const shared = core.periodRange(state);
        apply(core.setOwnPeriod(state, id, shared.mode === 'range' ? { mode: 'range', from: shared.from, to: shared.to } : { mode: shared.mode }));
      }
    });
    if (part.own) menuOptions(group, part.modes, `${p}pmode`, mode => apply(core.setOwnPeriod(state, id, { mode })));
    if (part.range) {
      const from = el('input', { class: 'eb-input', type: 'date', value: part.range.from, 'data-fk': `${p}from` });
      const to = el('input', { class: 'eb-input', type: 'date', value: part.range.to, 'data-fk': `${p}to` });
      const push = () => {
        if (!from.value || !to.value) return;
        apply(core.setOwnPeriod(state, id, { mode: 'range', from: from.value, to: to.value }));
      };
      from.addEventListener('change', push);
      to.addEventListener('change', push);
      group.append(el('div', { class: 'eb-menu-row' }, field('з', from), field('по', to)));
    }
    group.append(el('p', { class: 'eb-menu-note', text: part.text }));
  }
  function slideList(id, slides, prefix) {
    return el('ul', { class: 'eb-carousel-list', 'aria-label': 'Модулі в каруселі' }, slides.map((slide, i) => el('li', {},
      el('span', { text: `${i + 1}. ${slide.title}` }),
      button('eb-iconbtn', '✕', `${prefix}${id}:${i}`, () => {
        ui.slide[id] = 0;
        apply(core.removeSlide(state, id, i), { focus: slides.length > 1 ? `${prefix}${id}:${Math.min(i, slides.length - 2)}` : `menu:${id}`,
          say: `Модуль ${quote(slide.title)} прибрано з каруселі.` });
      }, { 'aria-label': `Прибрати з каруселі: ${slide.title}`, title: 'Прибрати з каруселі' }))));
  }

  /* ------------------------------------------------------------------ вкладки й каталог */

  function gotoTab(tab) {
    closeMenu(true);
    if (tab === 'dashboard') return;
    ui.catalog = false;
    onView?.(tab);
  }

  function setCatalog(on) {
    if (!core) return;
    ui.catalog = Boolean(on);
    if (on) closeMenu(true);
    render(on && narrow() ? 'cat-close' : 'catalog-toggle');
  }
  function placeModule(moduleId) {
    const title = core.modules.find(module => module.id === moduleId)?.title ?? '';
    const before = instances().length;
    const next = core.place(state, moduleId);
    const newId = next.lastId;
    apply(next);
    if (instances().length <= before || !newId) return;
    toast(`Модуль ${quote(title)} поставлено на дашборд.`);
    const card = [...viewNode.querySelectorAll('.eb-mod')].find(node => node.getAttribute('data-id') === newId);
    if (card && !catalogLayer()) card.scrollIntoView({ block: 'nearest', behavior: motionOn() ? 'smooth' : 'auto' });
  }
  function fillCatalog(dock) {
    const head = el('div', { class: 'eb-drawer-head' }, el('h2', { class: 'eb-drawer-title', id: CAT_TITLE_ID, text: 'Каталог модулів' }),
      button('eb-iconbtn', '✕', 'cat-close', () => setCatalog(false), { 'aria-label': 'Закрити каталог', title: 'Закрити каталог' }));
    const cat = el('div', { class: 'eb-cat' });
    cat.append(el('div', { class: 'eb-seg', role: 'group', 'aria-label': 'Вигляд каталогу' },
      button('eb-seg-btn', 'Модулі', 'cat-view:modules', null, { 'aria-pressed': 'true' }),
      button('eb-seg-btn', 'За стовпцями', 'cat-view:columns', () => toast(`«За стовпцями»: ${CONSTRUCTOR_SOON.toLocaleLowerCase('uk')}.`),
        { 'aria-pressed': 'false', 'aria-disabled': 'true', title: CONSTRUCTOR_SOON })));
    const list = el('div', { class: 'eb-cat' });
    const search = el('input', { class: 'eb-input eb-input--search', type: 'search', placeholder: 'Назва модуля або стовпця…', 'aria-label': 'Пошук у каталозі', 'data-fk': 'cat-search', value: ui.catQuery });
    const pills = el('div', { class: 'eb-pills', role: 'group', 'aria-label': 'Які модулі показати' });
    search.addEventListener('input', () => { ui.catQuery = search.value; fillCatList(list, pills); });
    cat.append(el('div', { class: 'eb-cat-tools' }, search, pills), list);
    fillCatList(list, pills);
    dock.append(head, el('div', { class: 'eb-drawer-body' }, cat));
  }
  function fillPills(pills, counts) {
    pills.textContent = '';
    for (const [id, label] of CAT_FILTERS) {
      pills.append(button('eb-pill', label, `cat-f:${id}`, () => { ui.catFilter = id; render(`cat-f:${id}`); },
        { 'aria-pressed': String(ui.catFilter === id), 'aria-label': `${label}: ${counts[id]}` }));
      pills.lastChild.append(el('span', { class: 'eb-pill-count', 'aria-hidden': 'true', text: String(counts[id]) }));
    }
  }
  function fillCatList(list, pills) {
    list.textContent = '';
    const view = catalogView(catalogFor(dataset, state), { filter: ui.catFilter, query: ui.catQuery });
    fillPills(pills, view.counts);
    list.append(el('p', { class: 'eb-note eb-note--sm', role: 'status', text: view.countText }));
    if (!view.items.length) {
      list.append(el('p', { class: 'eb-note', text: 'За цим запитом модулів немає.' }),
        button('eb-btn eb-btn--sm', 'Показати всі', 'cat-all', () => { ui.catQuery = ''; ui.catFilter = 'all'; render('cat-search'); }));
      return;
    }
    for (const group of view.groups) {
      list.append(el('h3', { class: 'eb-cat-group', text: `${group.title} · ${group.items.length}` }, el('small', { text: group.note })));
      list.append(el('div', { class: 'eb-cat-list' }, group.items.map(catCard)));
    }
  }
  function catCard(entry) {
    const main = el('div', { class: 'eb-cat-main' },
      el('h4', { class: 'eb-cat-title', text: entry.title }),
      el('p', { class: 'eb-cat-about', text: entry.about }),
      el('div', { class: 'eb-badges' }, badge('level', entry.levelLabel),
        (entry.typeBadges ?? []).map(text => badge(text === LABELS.typeBadges.live ? 'live' : text === LABELS.typeBadges.fixed ? 'static' : 'type', text))),
      el('dl', { class: 'eb-cat-meta' }, catalogMeta(entry).map(([label, value]) => el('div', {}, el('dt', { text: label }), el('dd', { text: value })))));
    if (!entry.available) {
      main.append(el('p', { class: 'eb-cat-reason', text: entry.reason }));
      const adds = addsText(entry);
      if (adds) main.append(el('p', { class: 'eb-cat-adds', text: adds }));
    } else if (entry.dataNote) main.append(el('p', { class: 'eb-cat-adds', text: `Поставити можна, але модуль буде порожній: ${entry.dataNote}.` }));
    const actions = el('div', { class: 'eb-cat-actions' });
    if (entry.available) {
      actions.append(button('eb-btn eb-btn--sm eb-btn--primary', 'Поставити', `cat-place:${entry.id}`, () => placeModule(entry.id),
        { 'aria-label': `Поставити модуль ${quote(entry.title)}` }));
    }
    main.append(actions);
    const preview = el('div', { class: 'eb-cat-prev' }, charts.preview(entry.preview?.kind ?? entry.kind, entry.preview?.variant ?? (entry.views ?? [])[0]));
    return el('article', { class: 'eb-cat-card', 'data-available': String(Boolean(entry.available)), 'data-module': entry.id }, preview, main);
  }

  /* ------------------------------------------------------------------ читання теки */

  async function refresh() {
    if (ui.loading || disposed) return;
    const first = !core;
    ui.loading = true;
    ui.error = '';
    ui.today = localToday();
    // Перше читання починає сама сторінка: фокус не забираємо. «Оновити» — фокус лишається на кнопці.
    render(first ? undefined : 'refresh');
    say('Читаю таблиці…');
    let done = false;
    try {
      raw = await loadFolder(api, folderId, raw);
      if (!state) {
        const doc = await store.load();
        state = doc.state;
        ui.note = doc.note ?? store.note ?? '';
        ui.motion = (await store.loadUi()).motion === 'off' ? 'off' : 'auto';
        syncMotion();
      }
      rebuild();
      const books = raw.reads.map(read => ({ file: read.file, summary: read.summary, views: read.views, error: read.error }));
      const marks = selfUpdates ? await Promise.resolve(selfUpdates()).catch(() => ({})) : {};
      people.setData(peopleData(books, marks));
      lastScan = raw.scan;
      ui.stale = new Set();
      done = true;
    } catch (error) {
      ui.error = message(error);
    } finally {
      ui.loading = false;
      render();
    }
    if (!done) { toast(ui.error, true); return; }
    if (!first) toast(`Дані оновлено: ${core.head(state).todayText}.`);
    else say(`${TITLE}: ${core.head(state).sub}.`);
    if (pendingFocus) {
      const target = focusTarget(state, core.modules, pendingFocus);
      pendingFocus = '';
      if (target?.kind === 'instance') {
        if (ui.view !== 'stats') onView?.('dashboard');
        requestAnimationFrame(() => highlight(target.id));
      } else if (target?.kind === 'tab') onView?.(target.tab);
      else if (target?.kind === 'none') toast(`Модуля ${quote(target.title)} немає на дашборді. Поставте його з каталогу модулів.`);
    }
  }

  /** Посилання з «Мого дашборда»: прокрутити до модуля й підсвітити його. */
  function highlight(id) {
    const card = [...viewNode.querySelectorAll('.eb-mod')].find(node => node.getAttribute('data-id') === id);
    if (!card) return;
    card.scrollIntoView({ block: 'center', behavior: motionOn() ? 'smooth' : 'auto' });
    card.setAttribute('data-focus', '');
    (card.querySelector('.eb-mod-open') ?? card.querySelector('.eb-mod-menu-btn'))?.focus({ preventScroll: true });
    setTimeout(() => card.removeAttribute('data-focus'), 2400);
  }

  /**
   * Чи змінилися файли теки після читання (`table_repo_scan`: «змінено» й розмір): модулі змінених
   * файлів стають «Дані застаріли…». Викликається при поверненні у вікно й на кожному такті опитувача EasyFLY.
   */
  async function checkStale() {
    if (!core || ui.loading || !lastScan || disposed) return;
    let scan;
    try {
      scan = await api.scan(folderId);
    } catch {
      return;
    }
    if (!core || ui.loading) return;
    const next = staleInstances(dataset, state, changedFiles(lastScan, scan));
    if (next.size === ui.stale.size && [...next].every(id => ui.stale.has(id))) return;
    ui.stale = next;
    render();
    if (next.size) say(`${stateText('stale')}. Натисніть «Оновити».`);
  }

  function setView(next) {
    const value = next === 'people' ? 'people' : 'stats';
    if (value === ui.view && ui.connected) return;
    ui.view = value;
    if (value !== 'stats') ui.catalog = false;
    render();
  }

  /* ------------------------------------------------------------------ слухачі */

  const onFocus = () => { checkStale(); };
  const onScroll = () => requestAnimationFrame(placeMenu);
  const onResize = () => { requestAnimationFrame(placeMenu); syncScrim(); };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const onReduced = () => render('motion');
  const onHide = () => { if (document.hidden) store.flush(); };
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('focus', onFocus);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  reduced?.addEventListener?.('change', onReduced);
  const timer = setInterval(tick, 1000);

  /** Тека закривається: відкладене записати, слухачі зняти. */
  function dispose() {
    if (disposed) return Promise.resolve();
    disposed = true;
    clearInterval(timer);
    kpiWatch?.disconnect();
    document.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    reduced?.removeEventListener?.('change', onReduced);
    hideToast();
    return store.dispose();
  }

  emblem.load();
  render();
  return { refresh, setView, checkStale, dispose };
}
