// easyBASE: дашборд теки з модулів (DOM). Перенесено з прототипу (proto/src/app.js) під правила
// робочого середовища: шапка «Основні показники» зі знаком бригади, «Спільний період», фільтри
// кліком, сітка карток на 12 колонок із меню «⋯», стани карток, карусель, каталог «Модулі» і «За стовпцями»
// (easybase-columns.js: «Видалити стовпець…», «Повернути», «Додати стовпці…» — рішення лише в документі теки),
// зв'язки таблиць (easybase-links.js: смуга «Зв’язати» на картках пального, діалог номерів частин і шторка
// «Зв’язки таблиць» з картки «Зв’язки» — рішення лише в `decisions.links` документа теки),
// конструктор (перетягування мишею й пальцем, «←» «→», стрілки, «Прийняти зміни?», поля персоналізації
// й слайди каруселі просто на картці) і «Льотний склад» (easybase-hero.js). Дані: loadFolder (спільне читання теки) → buildDataset → createEasybaseCore;
// розклад і рішення теки — easybase-store.js у даних профілю. Чиста логіка — easybase-dashboard-core.js
// і easybase-edit-core.js (конструктор); графіки — easybase-charts.js. DOM лише через createElement і
// textContent; нічого не надсилає в мережу й не пише у файли теки.
// Перевірка — tests/easybase-dashboard.test.mjs.
import * as charts from './easybase-charts.js';
import { calendarMonths } from './easybase-charts-core.js';
import { LABELS, MSG, catalogFor } from './easybase-catalog-core.js';
import { buildDataset } from './easybase-data-core.js';
import { changedFiles, loadFolder } from './easybase-load.js';
import { createEasybaseStore } from './easybase-store.js';
import { createEasybaseCore } from './easybase-views-core.js';
import { createEmblem, el } from './easybase-emblem.js';
import { createPeople, peopleData } from './easybase-hero.js';
import {
  CAT_FILTERS, EMPTY_DASHBOARD, MOTION_TEXT, NO_FILTERS, OUTLIERS_HIDE, OUTLIERS_LABEL, OUTLIERS_SHOW, PEOPLE_NO_FILTERS, PERIOD_CAPTION,
  PERIOD_HINT, PERSONAL_EDIT, PHONES_NOTE, SLIDE_TEXT, TITLE, TURN, addsText, artOptions, bannerNumberHint, bannerSourceOptions, canTable,
  cardBadges, catalogMeta, catalogView, countdownText, decisionsChanged, filterText, focusTarget, gridRows, menuModel, outlierNote, outlierRows,
  peopleIgnoredText, peopleRefs, periodOptions, personalFields, personalGroupLabel, slideAddGroups,
  slideAddedText, slideEdgeText, slideKey, slideMovedText, slidePlan, slideRemovedText, stateText, staleInstances,
  subLine, titleParts,
} from './easybase-dashboard-core.js';
import {
  DRAG_THRESHOLD, DROP_PAUSE, EDIT_TEXT, LEAVE, RESET, dropSlot, edgeScroll, edgeText, finishEdit as finishSnapshot, handleLabel, isDirty,
  leaveText, liftText, nudgeKey, nudgePlan, persistable, placedText, positionText, resetToDefault, stayText, takeSnapshot,
} from './easybase-edit-core.js';
import { forgetOrphans } from './easybase-doc-core.js';
import { columnsPanel, filesInfo, inFileForgotText, roleSaidText, sheetTable } from './easybase-files-core.js';
import { createColumnsUi } from './easybase-columns.js';
import { createLinksUi } from './easybase-links.js';
import { LINKS_TEXT } from './easybase-links-core.js';
import { COLUMNS_TEXT } from './easybase-columns-core.js';

const quote = text => `«${text}»`;
const CAT_TITLE_ID = 'eb-cat-title';
const OUTLIERS_ID = 'eb-outliers-list';
/** Відступ від краю видимої смуги, коли картку з фокусом підтягує в поле зору після кроку з клавіатури (px). */
const REVEAL_GAP = 12;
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

/** Підписане поле; `col` — підпис над полем (поля персоналізації на картці). */
function field(label, control, col = false) {
  return el('label', { class: col ? 'eb-field eb-field--col' : 'eb-field' }, el('span', { text: label }), control);
}

/**
 * Монтує дашборд теки в `root`. Параметри: `api` — tablesApi(invoke); `profile` — дані профілю;
 * `folderId`, `folderLabel`; `emblem` / `emblemImage` — сховища знака теки (tables.js); `focus` —
 * показник з плитки «Мого дашборда»; `view` — 'stats' | 'people'; `onView(вкладка)` — перейти на
 * вкладку ('dashboard' | 'people' | 'files'); `selfUpdates()` — позначки EasyFLY; `onOpenRecord(запис)`.
 * → { refresh, setView, checkStale, dispose, leave, isDirty, editing, files }: `leave()` виходить із конструктора
 * (зі змінами — через «Прийняти зміни?»; проміс true — вийшли, false — «Редагувати далі»), `isDirty()` —
 * у конструкторі є неприйняті зміни, `editing()` — конструктор відкритий; `files` — те, що вкладка «Файли»
 * бере з ядра теки (плитки, панель «Стовпці», рішення про ролі — у документі теки, не у файлі).
 */
export function mountEasybaseDashboard(root, {
  api, profile, folderId, folderLabel = '', emblem: emblemStore = null, emblemImage: imageStore = null, focus = '', view = 'stats',
  onView = null, selfUpdates = null, onOpenRecord = null,
} = {}) {
  const ui = {
    view: view === 'people' ? 'people' : 'stats', loading: false, error: '', note: '', today: localToday(), motion: 'auto',
    catalog: false, catFilter: 'all', catQuery: '', slide: {}, left: {}, slideTables: {}, stale: new Set(), connected: false,
    catView: 'modules',     // каталог: 'modules' | 'columns' («За стовпцями»)
    catTable: null,         // «За стовпцями»: обрана таблиця
    edit: null,             // конструктор: { snap } — знімок стану на вході (easybase-edit-core.js)
    outliers: false,        // перелік дат, не врахованих у «Весь доступний період», розгорнуто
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
  let drag = null;          // перетягування: { src, pid, x0, y0, x, y, live, ghost, drop, slot, last, loop, capture }
  let renderLater = false;  // перемальовування, відкладене до кінця перетягування
  let leaving = null;       // проміс відкритого «Прийняти зміни?»

  const store = createEasybaseStore({ profile, folderId, today: ui.today, onNote: text => { ui.note = text; render(); } });
  const emblem = createEmblem({ emblemStore, imageStore, render: focusKey => render(focusKey), onError: text => toast(text, true) });
  const people = createPeople({ emblem, folderLabel, refresh, loading: () => ui.loading, rerender: () => render(), onOpenRecord,
    counts: () => (core && state ? core.head(state).counts : null), filters: () => peopleFilters() });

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

  const editing = () => Boolean(ui.edit);
  /** У конструкторі є неприйняті зміни: модулі або стовпці відрізняються від знімка на вході. */
  const dirty = () => isDirty(state, ui.edit?.snap);
  /** Що записати в документ теки: у конструкторі — те, що дало б «Не приймати» (план, §1.3). */
  const saveable = () => persistable(state, ui.edit?.snap ?? null);

  function syncMode() {
    const node = section();
    if (ui.edit) node.setAttribute('data-mode', 'edit');
    else node.removeAttribute('data-mode');
  }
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

  /**
   * Новий стан: записати (з паузою, `now` — одразу), перемалювати, сказати. У конструкторі записується
   * лише те, що не належить йому (період, фільтри, зв'язки): решта — після «Прийняти». → false, якщо дію відхилено.
   */
  function apply(next, { quiet = false, focus: focusKey = null, say: sayText = null, now = false } = {}) {
    if (!next || !core) return false;
    const note = next.notice;
    const prev = state;
    state = note ? core.clearNotice(next) : next;
    if (decisionsChanged(prev, state)) rebuild();
    if (now) store.saveNow(saveable());
    else store.save(saveable());
    if (!quiet) render(focusKey);
    if (note?.text) toast(note.text, note.tone === 'warn');
    else if (sayText) toast(sayText);
    notify();
    return !(note && note.tone === 'warn');
  }

  /* ------------------------------------------------------------------ вкладка «Файли» (tables.js) */

  // Слухачі змін ядра теки: вкладка «Файли» перемальовує плитки й панель «Стовпці» після читання й рішень.
  const listeners = new Set();
  function notify() {
    for (const fn of listeners) {
      try { fn(); } catch { /* слухач вкладки не зупиняє дашборд */ }
    }
  }
  /**
   * Рішення з вкладки «Файли» — через той самий apply (документ теки, перебудова набору даних, перемальовування
   * дашборда, що зараз прихований). Тости дашборда тоді не видно: що сказати, повертається вкладці. Документ
   * теки записується одразу (`now`): рішення вкладки — окремі натискання, а не потік змін, і відкладений запис
   * міг не встигнути до закриття вкладки чи перечитування теки. → { ok, text }.
   */
  function decide(next, said) {
    if (!core || !next) return { ok: false, text: '' };
    const note = next.notice?.text ?? '';
    const ok = apply(next, { now: true });
    return { ok, text: note || said };
  }
  const files = Object.freeze({
    /** → { loading, error }: ядро ще читає теку або не прочитало її. */
    status: () => ({ loading: ui.loading, error: ui.error }),
    /** Відомості для плиток (filesInfo) або null, поки теку не прочитано. */
    info: () => (core && state ? filesInfo(core, state) : null),
    /** Модель панелі «Стовпці» аркуша або null (теку не прочитано чи аркуш не форма). */
    columns: (fileName, sheet) => {
      if (!core || !state) return null;
      const info = filesInfo(core, state);
      return columnsPanel(core.columnsReport(state, sheetTable(fileName, sheet)), { orphans: info.orphans });
    },
    /** «Підтвердити» / «Це не вона»: рішення про роль графи — у decisions.roles документа теки. */
    setRole: (column, decision) => (core && state ? decide(core.setRoleState(state, column.id, decision), roleSaidText(column, decision)) : { ok: false, text: '' }),
    /** «Повернути» приховану графу файла. */
    restore: item => (core && state ? decide(core.restoreColumn(state, item.id), `Стовпець ${quote(item.label)} повернуто.`) : { ok: false, text: '' }),
    /** «Забути» рішення для таблиць, яких немає в теці. */
    forget: () => (core && state ? decide(forgetOrphans(state, dataset), 'Рішення для таблиць, яких немає в теці, забуто.') : { ok: false, text: '' }),
    /** «Забути» додані в easyBASE стовпці, які вже є у файлі (`ids` — з рядка панелі «Стовпці»). */
    forgetAdded: ids => (core && state ? decide(core.forgetAdded(state, ids), inFileForgotText(ids.length)) : { ok: false, text: '' }),
    /**
     * «Видалити стовпець…» у панелі «Стовпці»: те саме попередження, що в «За стовпцями», у вузлі `mount` вкладки
     * (пастка Tab, Escape, фокус назад на кнопку при «Скасувати»). «Видалити стовпець» виконує `run(act, restorable)`
     * вкладки: вона ставить фокус після оновлення панелі, а `act()` записує рішення (→ { ok, text }).
     */
    askDelete: (column, { mount = null, run = act => act() } = {}) => {
      if (!core || !state) return false;
      columns.askDelete(column, {
        mount,
        hide: model => run(() => decide(core.hideColumn(state, column.id), model.said), model.restorable),
      });
      return true;
    },
    /** Підписатися на зміни ядра теки; → функція відписки. */
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
  });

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
  /**
   * Діалог: { title, text, alert, back, mount, build(box, done), actions: [{ label, cls, fk, run, focus, keepFocus }], cancel }.
   * `mount` — вузол поза дашбордом (вкладка «Файли»): дашборд тоді прихований, а клавіші діалогу працюють і так.
   * `back` — ключ data-fk, куди повернути фокус після закриття (інакше — те, що мало фокус до відкриття).
   * `alert` — попередження (role=alertdialog); `build` додає вміст між текстом і кнопками, а `done(fn, keepFocus)`
   * закриває діалог з вмісту (вибір у «Додати стовпці…»). Фокус при відкритті — на дії з `focus`, інакше на вмісті
   * з `data-autofocus`, інакше на першому елементі.
   */
  function dialog(options) {
    hideToast();
    const id = `eb-dlg-${++dialogSeq}`;
    const box = el('div', { class: 'eb-dialog', role: options.alert ? 'alertdialog' : 'dialog', 'aria-modal': 'true', 'aria-labelledby': id });
    box.append(el('h2', { class: 'eb-dialog-title', id, text: options.title }));
    if (options.text) {
      box.setAttribute('aria-describedby', `${id}-t`);
      box.append(el('p', { class: 'eb-dialog-text', id: `${id}-t`, text: options.text }));
    }
    const back = el('div', { class: 'eb-dialog-scrim' }, box);
    const layer = { el: box, root: back, kind: 'dialog' };
    if (options.back) layer.back = options.back;
    const done = (fn, keepFocus) => { dropLayer(layer, keepFocus); fn?.(); };
    layer.close = () => done(options.cancel);
    options.build?.(box, done);
    // Попередження без окремого тексту описує його смужка з `data-describes` (читач екрана чує її з заголовком).
    const described = options.text ? null : box.querySelector('[data-describes]');
    if (described) {
      described.id = `${id}-t`;
      box.setAttribute('aria-describedby', described.id);
    }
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
    (options.mount ?? layerNode).append(back);
    first ??= box.querySelector('[data-autofocus]');
    if (first) first.focus(); else focusFirst(box);
    return layer;
  }
  const note = (title, text) => dialog({ title, text, actions: [{ label: 'Зрозуміло', cls: 'eb-btn--primary', focus: true }] });

  // «За стовпцями», «Видалити стовпець…», «Додати стовпці…» і «Відкрити в EasyGreen» (easybase-columns.js).
  const columns = createColumnsUi({
    get: () => ({ core, state, dataset, ui }),
    apply: (next, options) => apply(next, options),
    dialog: options => dialog(options),
    field,
    say: text => say(text),
    toast: (text, bad) => toast(text, bad),
    render: focusKey => render(focusKey),
    openInEditor: fileName => (api?.openInEditor ? api.openInEditor(folderId, fileName) : Promise.reject(new Error('Редактор «Офісу» недоступний.'))),
  });
  // Смуга «Зв’язати» на картках пального, діалог номерів частин і шторка «Зв’язки таблиць» (easybase-links.js).
  const links = createLinksUi({
    get: () => ({ core, state, dataset, ui }),
    apply: (next, options) => apply(next, options),
    dialog: options => dialog(options),
    layers: { push: layer => pushLayer(layer), drop: (layer, keepFocus) => dropLayer(layer, keepFocus), node: layerNode },
    focus: box => focusFirst(box),
    toast: (text, bad) => toast(text, bad),
    people: () => people.state,
    onOpenRecord,
  });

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
  /** Escape, який забирає собі поле, список чи меню знака, конструктор не закриває. */
  const ownsEscape = target => Boolean(target?.closest?.('input, select, textarea, [role="menu"], [contenteditable="true"]'));
  function onKeyDown(event) {
    // Дашборд прихований (вкладка «Файли»), а діалог відкрито у вузлі вкладки — Tab і Escape однаково його.
    if (!host.isConnected && !layers.some(layer => layer.root?.isConnected)) return;
    if (drag && event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      endDrag(false);
      return;
    }
    const top = topLayer();
    if (!top) {
      // Escape поза діалогами й меню виходить із конструктора (зі змінами — через «Прийняти зміни?»).
      if (ui.edit && event.key === 'Escape' && !ownsEscape(event.target)) {
        event.preventDefault();
        event.stopPropagation();
        leave();
      }
      return;
    }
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

  /**
   * Що прокручується під дашбордом: найближчий предок із власною прокруткою (у робочому середовищі —
   * #ws-container, сторінка там не гортається), інакше сама сторінка.
   */
  function scrollBox() {
    for (let node = host.parentElement; node && node !== document.body; node = node.parentElement) {
      const overflow = getComputedStyle(node).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight) return node;
    }
    return document.scrollingElement ?? document.documentElement;
  }
  /** Видима смуга прокрутки у вікні: { top, height } — для автопрокрутки біля країв. */
  function scrollView(box) {
    if (box === document.scrollingElement || box === document.documentElement) return { top: 0, height: window.innerHeight };
    const rect = box.getBoundingClientRect();
    return { top: Math.max(0, rect.top), height: Math.min(window.innerHeight, rect.bottom) - Math.max(0, rect.top) };
  }

  function render(focusKey) {
    if (disposed) return;
    // Поки модуль несуть, сітку не перебудовуємо: інакше зникнуть картка й заглушка «Модуль стане тут».
    if (drag) { renderLater = true; return; }
    charts.hideTip();
    const keep = focusKey ?? activeKey();
    const scroller = scrollBox();
    const y = scroller.scrollTop;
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
    if (Math.abs(scroller.scrollTop - y) > 1) scroller.scrollTop = y;
    ui.connected = host.isConnected;
    syncMenu(menuTop);
    links.sync();
    syncScrim();
    syncMode();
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
    const up = button('eb-btn', ui.loading ? 'Читаю таблиці…' : 'Оновити', 'refresh', refreshByUser);
    if (ui.loading) up.setAttribute('aria-disabled', 'true');
    const catalog = button('eb-btn', 'Каталог модулів', 'catalog-toggle', () => setCatalog(!ui.catalog),
      { 'aria-pressed': String(ui.catalog), 'aria-expanded': String(ui.catalog), 'aria-disabled': core ? null : 'true' });
    const edit = button('eb-btn eb-btn--primary', 'Конструктор', 'edit-toggle', () => (ui.edit ? leave() : enterEdit()),
      { 'aria-pressed': String(editing()), 'aria-disabled': core ? null : 'true' });
    return el('div', { class: 'eb-head' },
      el('div', { class: 'eb-head-main' },
        emblem.enabled ? emblem.unitBadge(emblem.chosen()) : null,
        el('div', {}, el('h2', { class: 'eb-head-title', text: TITLE }), el('p', { class: 'eb-head-sub', text: sub }))),
      el('div', { class: 'eb-head-actions' }, up, catalog, edit, motionButton()));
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
    const outliers = mode === 'all' ? buildOutliers() : null;
    if (outliers) box.append(outliers);
    box.append(el('p', { class: 'eb-period-hint', text: PERIOD_HINT }));
    return box;
  }
  /**
   * Під «Весь доступний період»: скільки дат не враховано і кнопка «Показати» — розкривний перелік
   * (дата, що це, де, чому). Дати не зникають мовчки (рішення власника «Обріж»). Немає таких дат — нічого.
   */
  function buildOutliers() {
    const rows = outlierRows(dataset);
    if (!rows.length) return null;
    const open = ui.outliers;
    const toggle = button('eb-btn eb-btn--sm eb-outliers-toggle', open ? OUTLIERS_HIDE : OUTLIERS_SHOW, 'outliers-toggle',
      () => { ui.outliers = !ui.outliers; render('outliers-toggle'); }, { 'aria-expanded': String(open), 'aria-controls': OUTLIERS_ID });
    const list = el('ul', { class: 'eb-outliers-list', id: OUTLIERS_ID, 'aria-label': OUTLIERS_LABEL, hidden: !open },
      rows.map(row => el('li', { class: 'eb-outliers-row', 'data-reason': row.reason },
        el('span', { class: 'eb-outliers-date', text: row.dateText }),
        el('span', { class: 'eb-outliers-what', text: row.what }),
        row.where ? el('span', { class: 'eb-outliers-where', text: row.where }) : null,
        el('span', { class: 'eb-outliers-why', text: row.reasonText }))));
    return el('div', { class: 'eb-outliers' }, el('p', { class: 'eb-outliers-note' }, el('span', { text: outlierNote(rows.length) }), toggle), list);
  }
  /**
   * Смужка фільтрів за значенням. `prefix` 'p' — «Льотний склад»: фільтри тут лише видно й прибирають (додають
   * їх на дашборді), а фокус після прибирання переходить у пошук осіб.
   */
  function buildChips(prefix = '') {
    const filters = state.layout.filters ?? [];
    const fallback = () => (prefix === 'p' ? 'people-search' : periodKey());
    const row = el('div', { class: 'eb-fchips', role: 'group', 'aria-label': 'Фільтри за значенням' });
    row.append(el('span', { class: 'eb-fchips-caption', text: filters.length ? 'Фільтри:' : prefix === 'p' ? PEOPLE_NO_FILTERS : NO_FILTERS }));
    filters.forEach((filter, i) => {
      const text = core.chipText(filter);
      row.append(el('span', { class: 'eb-fchip' },
        el('span', { class: 'eb-fchip-role', text: `${LABELS.filterRoles[filter.role] ?? filter.role}:` }), el('span', { text: filter.label }),
        button('eb-fchip-x', '✕', `${prefix}chip:${filter.role}`, () => {
          const near = filters[i + 1]?.role ?? filters[i - 1]?.role ?? null;
          apply(core.removeFilter(state, filter.role), { focus: near ? `${prefix}chip:${near}` : fallback(), say: `Фільтр ${quote(text)} прибрано.` });
        }, { 'aria-label': `Прибрати фільтр ${quote(text)}` })));
    });
    if (filters.length >= 2) {
      row.append(button('eb-btn eb-btn--sm', 'Скинути всі', `${prefix}chips-clear`, () => apply(core.clearFilters(state), { focus: fallback(), say: 'Усі фільтри скинуто.' })));
    }
    return row;
  }
  /**
   * Фільтри дашборда для карток «Льотного складу»: смужка (prefix 'p'), записи таблиць, що лишилися після фільтрів
   * (`peopleList` ядра — ті самі таблиці, що й у kpi-people), і примітка про фільтри, яких таблиці осіб не мають.
   */
  function peopleFilters() {
    if (!core || !state) return null;
    const list = core.peopleList(state, '');
    return { chips: buildChips('p'), only: peopleRefs(list), note: peopleIgnoredText(list, state.layout.filters) };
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
        charts.renderState(box, 'error', { text: ui.error, action: { label: 'Спробувати ще раз', onClick: refreshByUser } });
      } else charts.renderState(box, 'loading', { text: ui.loading ? 'EasyWAR читає таблиці теки…' : 'Натисніть «Оновити», щоб прочитати таблиці.' });
      return;
    }
    if (ui.error) viewNode.append(el('div', { class: 'eb-strip eb-strip--bad', role: 'alert' }, charts.icon('bad'), el('span', { text: ui.error })));
    viewNode.append(buildPeriod(), buildChips());
    if (ui.edit) viewNode.append(buildEditBar());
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

  /** Смуга конструктора: що робити, «Каталог модулів» (коли закритий), «Повернути типовий дашборд», «Завершити». */
  function buildEditBar() {
    const bar = el('div', { class: 'eb-edit-bar' }, el('p', {}, el('b', { text: EDIT_TEXT.lead }), EDIT_TEXT.bar));
    if (!ui.catalog) bar.append(button('eb-btn eb-btn--sm', EDIT_TEXT.catalog, 'edit-catalog', () => setCatalog(true)));
    bar.append(button('eb-btn eb-btn--sm', EDIT_TEXT.reset, 'edit-reset', askReset, { 'aria-haspopup': 'dialog' }),
      button('eb-btn eb-btn--sm eb-btn--primary', EDIT_TEXT.done, 'edit-done', () => leave()));
    return bar;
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

    const edit = editing();
    const h3 = el('h3', { class: 'eb-mod-title' });
    // У конструкторі назва й картка KPI нікуди не ведуть: клік — це перетягування чи меню.
    const canOpen = Boolean(meta.opensTab) && !edit;
    // Картка без вкладки, що відкриває шторку («Зв’язки» → «Зв’язки таблиць»).
    const canPanel = !canOpen && meta.opensPanel === 'links' && !edit;
    if (canOpen || canPanel) {
      const parts = titleParts(title);
      // Останнє слово й стрілка разом: стрілка ніколи не переноситься на окремий рядок.
      h3.append(canOpen
        ? button('eb-mod-open', null, `open:${id}`, () => gotoTab(meta.opensTab), { 'aria-label': `${title}. Відкрити вкладку ${quote(LABELS.tabs[meta.opensTab])}` })
        : button('eb-mod-open', null, `open:${id}`, () => openLinks(`open:${id}`), { 'aria-label': `${title}. ${LINKS_TEXT.open}`, 'aria-haspopup': 'dialog' }));
      const open = h3.lastChild;
      if (parts.head) open.append(parts.head);
      open.append(el('span', { class: 'eb-mod-tail' }, parts.tail, el('span', { class: 'eb-mod-arrow', text: '›' })));
    } else h3.textContent = title;
    const tools = el('div', { class: 'eb-mod-tools' });
    if (edit) {
      // «⠿» — перетягування (миша, перо, дотик) і стрілки з клавіатури; «←» «→» — те саме кнопками.
      const handle = button('eb-iconbtn eb-mod-handle', '⠿', `drag:${id}`, null, { 'aria-label': handleLabel(title), title: EDIT_TEXT.handle });
      handle.addEventListener('pointerdown', event => startDrag(event, { type: 'inst', id, title, w: inst.w, el: card }, handle));
      handle.addEventListener('keydown', event => {
        const dir = nudgeKey(event.key);
        if (!dir) return;
        event.preventDefault();
        nudge(id, dir, `drag:${id}`, title);
      });
      tools.append(handle,
        button('eb-iconbtn', '←', `left:${id}`, () => nudge(id, -1, `left:${id}`, title), { 'aria-label': `${EDIT_TEXT.left}: ${title}`, title: EDIT_TEXT.left }),
        button('eb-iconbtn', '→', `right:${id}`, () => nudge(id, 1, `right:${id}`, title), { 'aria-label': `${EDIT_TEXT.right}: ${title}`, title: EDIT_TEXT.right }));
    }
    tools.append(button('eb-iconbtn eb-mod-menu-btn', '⋯', `menu:${id}`, () => toggleMenu(id),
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
      // Поля на картці — і тоді, коли показника банера немає на цих таблицях: інакше його не змінити й не перейменувати банер.
      if (edit && PERSONAL_EDIT.includes(inst.moduleId)) card.append(personalForm(inst, res, chart));
    }
    // Карусель редагується на картці навіть порожня: інакше в неї нічого не додати, крім меню модулів. І під час
    // читання таблиць теж: інакше оновлення у фоні прибрало б редактор разом із фокусом у ньому.
    if (edit && inst.moduleId === 'p-carousel') card.append(slideEditor(inst));
    if (ui.loading) body.append(el('div', { class: 'eb-mod-wait', text: stateText('loading') }));

    if (stale && !ui.loading) {
      card.append(el('div', { class: 'eb-strip eb-mod-partial', role: 'note' }, charts.icon('clock'), el('span', { text: stateText('stale') }),
        button('eb-btn eb-btn--sm', 'Оновити', `stale:${id}`, refreshByUser, { 'aria-label': `Оновити дані модуля ${quote(title)}` })));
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
    if (meta.linkSuggestion) card.append(links.strip(inst, meta.linkSuggestion));
    if ((meta.appliedFilters ?? []).length) {
      card.append(el('footer', { class: 'eb-mod-foot', text: `Діє фільтр: ${meta.appliedFilters.map(filterText).join('; ')}` }));
    }
    if ((canOpen || canPanel) && kind === 'kpi') {
      card.classList.add('eb-mod--link');
      card.addEventListener('click', event => {
        if (event.target.closest('button, a, input, select, textarea, label, [data-ebc-pick]')) return;
        if (canOpen) gotoTab(meta.opensTab);
        else openLinks(`open:${id}`);
      });
    }
    return card;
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
    if (res.status === 'empty' && inst?.moduleId) columns.decorateState(chart, inst.moduleId, res, `editor:${inst.id}`);
  }

  /* ------------------------------------------------------------------ персоналізація на картці (конструктор) */

  /**
   * Поля модуля персоналізації просто на картці, як у прототипі: заголовок і текст (банер, напис), «Показник»
   * і число лише для читання (банер), вибір зображення й підпис (зображення). Текст міняється тихо — без
   * перемальовування, тож курсор лишається в полі; записується з рештою конструктора після «Прийняти».
   */
  function personalForm(inst, res, chart) {
    const id = inst.id;
    const settings = inst.settings ?? {};
    const box = el('div', { class: 'eb-stack eb-personal', role: 'group', 'aria-label': personalGroupLabel(titleOf(id)) });
    let number = null;
    const quiet = patch => {
      if (!apply(core.setSettings(state, id, patch), { quiet: true })) return;
      const fresh = core.viewFor(id, state);
      drawChart(chart, instanceOf(id) ?? inst, fresh, false);
      if (number) number.value = fresh.view?.valueText ?? '';
    };
    for (const item of personalFields(inst.moduleId)) {
      if (item.type === 'text' || item.type === 'area') {
        const props = { class: 'eb-input', maxlength: String(item.max), 'data-fk': `${item.key}:${id}` };
        const input = item.type === 'area' ? el('textarea', { ...props, rows: '2' }) : el('input', { ...props, type: 'text' });
        input.value = typeof settings[item.key] === 'string' ? settings[item.key] : '';
        input.addEventListener('input', () => quiet({ [item.key]: input.value }));
        box.append(field(item.label, input, true));
      } else if (item.type === 'source') {
        const select = el('select', { class: 'eb-input eb-select', 'data-fk': `source:${id}` },
          bannerSourceOptions(core.bannerSources(state), settings.source)
            .map(option => el('option', { value: option.id, text: option.label, disabled: option.disabled, selected: option.selected })));
        select.addEventListener('change', () => apply(core.setSettings(state, id, { source: select.value }), { focus: `source:${id}` }));
        box.append(field(item.label, select, true));
      } else if (item.type === 'number') {
        // Число банера — лише з даних: поле тільки для читання, підказка пояснює чому.
        const hintId = `eb-number-hint-${id}`;
        number = el('input', { class: 'eb-input', type: 'text', readonly: true, 'aria-readonly': 'true', 'aria-describedby': hintId,
          'data-fk': `number:${id}`, value: res.view?.valueText ?? '' });
        // Показника немає (чи файл не читається) — поле порожнє, а підказка каже чому.
        box.append(field(item.label, number, true), el('p', { class: 'eb-note eb-note--sm', id: hintId, text: bannerNumberHint(res) }));
      } else if (item.type === 'art') {
        box.append(el('div', { class: 'eb-seg eb-seg--sm', role: 'group', 'aria-label': item.label }, artOptions(settings.art).map(option =>
          button('eb-seg-btn', option.label, `art:${id}:${option.key}`, () => apply(core.setSettings(state, id, { art: option.key }),
            { focus: `art:${id}:${option.key}` }), { 'aria-pressed': String(option.current) }))));
      }
    }
    return box;
  }

  /**
   * Слайди каруселі просто на картці: «↑» «↓» (і стрілки вгору-вниз на кнопках рядка) переставляють, «✕»
   * прибирає, «Модуль для каруселі» з «Додати» — модуль з дашборда чи з каталогу. Усе — частина змін конструктора.
   */
  function slideEditor(inst) {
    const id = inst.id;
    const slides = core.slidesOf(state, id) ?? [];
    const keysId = `eb-slide-keys-${id}`;
    const box = el('div', { class: 'eb-stack eb-personal eb-slides', role: 'group', 'aria-label': personalGroupLabel(titleOf(id)) });
    box.append(slides.length ? slideList(id, slides, 'cs:', keysId) : el('p', { class: 'eb-note eb-note--sm', text: MSG.carouselEmpty }));
    if (slides.length > 1) box.append(el('p', { class: 'eb-note eb-note--sm', id: keysId, text: SLIDE_TEXT.keys }));
    const groups = slideAddGroups({ instances: instances(), catalog: catalogFor(dataset, state), slides });
    if (!groups.length) { box.append(el('p', { class: 'eb-note eb-note--sm', text: SLIDE_TEXT.nothing })); return box; }
    const select = el('select', { class: 'eb-input eb-select', 'data-fk': `cs-pick:${id}` }, el('option', { value: '', text: SLIDE_TEXT.pick }),
      groups.map(group => el('optgroup', { label: group.label }, group.options.map(option => el('option', { value: option.ref, text: option.label })))));
    const add = button('eb-btn eb-btn--sm', SLIDE_TEXT.add, `cs-add:${id}`, () => {
      const option = select.selectedOptions[0];
      if (!select.value || !option) { select.focus(); return; }
      apply(core.addSlide(state, id, select.value), { focus: `cs-pick:${id}`, say: slideAddedText(option.textContent) });
    });
    box.append(el('div', { class: 'eb-slides-add' }, field(SLIDE_TEXT.addLabel, select, true), add));
    return box;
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
      const box = scrollBox();
      const view = scrollView(box);
      const top = rect.top - view.top;
      if (top < 0 || top > view.height - 120) box.scrollBy(0, Math.round(top - Math.min(140, view.height / 4)));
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
    for (const part of menuModel(m, { edit: editing(), style: inst.style })) {
      if (part.type === 'open') {
        box.append(button('eb-menu-item', part.label, part.panel ? `${p}panel` : `${p}open`, () => {
          closeMenu(true);
          if (part.panel) openLinks(`menu:${id}`); else gotoTab(part.tab);
        }, part.panel ? { 'aria-haspopup': 'dialog' } : {}));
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
        menuOptions(menuGroup(box, part.label), artOptions(inst.settings?.art), `${p}art`, art => apply(core.setSettings(state, id, { art })));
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
  /**
   * Список слайдів каруселі: «↑» «↓» переставляють, «✕» прибирає (у меню «⋯» і на картці в конструкторі).
   * `keysId` — лише на картці: тоді стрілки вгору-вниз на кнопках рядка теж переставляють (у меню стрілки ходять пунктами).
   */
  function slideList(id, slides, prefix, keysId = null) {
    const n = slides.length;
    // Індекс у документі теки: список слайдів ядра пропускає невідомі модулі.
    const rawIndex = ref => (state.layout.carousel?.[id]?.slides ?? []).indexOf(ref);
    const empty = prefix === 'cs:' ? `cs-pick:${id}` : `menu:${id}`;
    // Ключі фокуса кнопок рядка: після перестановки фокус — на тій самій кнопці рядка, що переїхав.
    const fkUp = i => `${prefix}up:${id}:${i}`;
    const fkDown = i => `${prefix}down:${id}:${i}`;
    const fkRemove = i => `${prefix}${id}:${i}`;
    return el('ul', { class: 'eb-carousel-list', 'aria-label': SLIDE_TEXT.list }, slides.map((slide, i) => {
      const move = (dir, fkOf) => {
        const plan = slidePlan(n, i, dir);
        if (!plan) return;
        if (plan.edge) { toast(slideEdgeText(plan.edge)); return; }
        ui.slide[id] = plan.to;
        apply(core.moveSlide(state, id, rawIndex(slide.ref), rawIndex(slides[plan.to].ref)), { focus: fkOf(plan.to) });
        say(slideMovedText(slide.title, plan.to, n));
      };
      const more = (label, fkOf) => ({
        'aria-label': `${label}: ${slide.title}`, title: label, 'aria-describedby': keysId && n > 1 ? keysId : null,
        onkeydown: keysId ? event => {
          const dir = slideKey(event.key);
          if (!dir) return;
          event.preventDefault();
          move(dir, fkOf);
        } : null,
      });
      return el('li', {},
        el('span', { class: 'eb-slide-name', text: `${i + 1}. ${slide.title}` }),
        el('span', { class: 'eb-slide-tools' },
          button('eb-iconbtn', '↑', fkUp(i), () => move(-1, fkUp), more(SLIDE_TEXT.up, fkUp)),
          button('eb-iconbtn', '↓', fkDown(i), () => move(1, fkDown), more(SLIDE_TEXT.down, fkDown)),
          button('eb-iconbtn', '✕', fkRemove(i), () => {
            ui.slide[id] = 0;
            apply(core.removeSlide(state, id, rawIndex(slide.ref)), { focus: n > 1 ? fkRemove(Math.min(i, n - 2)) : empty, say: slideRemovedText(slide.title) });
          }, more(SLIDE_TEXT.remove, fkRemove))));
    }));
  }

  /* ------------------------------------------------------------------ вкладки й каталог */

  /** Шторка «Зв’язки таблиць» (картка «Зв’язки»); `back` — куди повернути фокус після закриття. */
  function openLinks(back) {
    closeMenu(true);
    if (!core || ui.edit) return;
    links.open(back);
  }

  function gotoTab(tab) {
    closeMenu(true);
    if (tab === 'dashboard') return;
    const go = () => { ui.catalog = false; onView?.(tab); };
    if (ui.edit) leave().then(left => { if (left) go(); });
    else go();
  }

  function setCatalog(on) {
    if (!core) return;
    ui.catalog = Boolean(on);
    if (on) closeMenu(true);
    render(on && narrow() ? 'cat-close' : 'catalog-toggle');
  }
  /** «Поставити» (у кінець) або модуль, відпущений над сіткою (`index` — місце з dropSlot). */
  function placeModule(moduleId, index = null) {
    const title = core.modules.find(module => module.id === moduleId)?.title ?? '';
    const before = instances().length;
    const next = index == null ? core.place(state, moduleId) : core.place(state, moduleId, index);
    const newId = next.lastId;
    apply(next, { focus: index != null && newId ? `drag:${newId}` : null });
    if (instances().length <= before || !newId) return;
    toast(placedText(title));
    const card = [...viewNode.querySelectorAll('.eb-mod')].find(node => node.getAttribute('data-id') === newId);
    if (card && !catalogLayer()) card.scrollIntoView({ block: 'nearest', behavior: motionOn() ? 'smooth' : 'auto' });
  }
  function fillCatalog(dock) {
    const head = el('div', { class: 'eb-drawer-head' }, el('h2', { class: 'eb-drawer-title', id: CAT_TITLE_ID, text: 'Каталог модулів' }),
      button('eb-iconbtn', '✕', 'cat-close', () => setCatalog(false), { 'aria-label': 'Закрити каталог', title: 'Закрити каталог' }));
    const cat = el('div', { class: 'eb-cat' });
    const byColumns = ui.catView === 'columns';
    const pick = view => () => {
      if (ui.catView === view) return;
      ui.catView = view;
      render(`cat-view:${view}`);
      say(view === 'columns' ? `Каталог: ${COLUMNS_TEXT.view}.` : `Каталог: ${COLUMNS_TEXT.modules}.`);
    };
    cat.append(el('div', { class: 'eb-seg', role: 'group', 'aria-label': COLUMNS_TEXT.viewGroup },
      button('eb-seg-btn', COLUMNS_TEXT.modules, 'cat-view:modules', pick('modules'), { 'aria-pressed': String(!byColumns) }),
      button('eb-seg-btn', COLUMNS_TEXT.view, 'cat-view:columns', pick('columns'), { 'aria-pressed': String(byColumns) })));
    const list = el('div', { class: 'eb-cat' });
    if (byColumns) {
      columns.fill(list);
      cat.append(list);
      dock.append(head, el('div', { class: 'eb-drawer-body' }, cat));
      return;
    }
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
    // Стовпці додано в easyBASE, а у файлі їх ще немає: підказка §1.9 і «Відкрити в EasyGreen».
    const fill = columns.catalogNotes(entry);
    const editorButton = fill.find(node => node.tagName === 'BUTTON') ?? null;
    main.append(...fill.filter(node => node !== editorButton));
    const actions = el('div', { class: 'eb-cat-actions' });
    // У конструкторі модуль з каталогу можна перетягнути на сітку: за «⠿» (і пальцем) або мишею за саму картку.
    // З клавіатури те саме робить «Поставити» (у кінець дашборда), тож «⠿» каталогу — лише для вказівника.
    const drags = editing() && entry.available;
    const src = drags ? { type: 'module', id: entry.id, title: entry.title, w: entry.size?.w ?? 4, el: null } : null;
    if (entry.available) {
      actions.append(button('eb-btn eb-btn--sm eb-btn--primary', 'Поставити', `cat-place:${entry.id}`, () => placeModule(entry.id),
        { 'aria-label': `Поставити модуль ${quote(entry.title)}` }));
    } else if (entry.canAddColumns) actions.append(columns.addButton(entry));
    if (editorButton) actions.append(editorButton);
    if (drags) {
      const grip = button('eb-iconbtn eb-mod-handle', '⠿', `cat-drag:${entry.id}`, null,
        { title: EDIT_TEXT.catalogDrag, tabindex: '-1', 'aria-hidden': 'true' });
      grip.addEventListener('pointerdown', event => startDrag(event, src, grip));
      actions.append(grip);
    }
    main.append(actions);
    const preview = el('div', { class: 'eb-cat-prev' }, charts.preview(entry.preview?.kind ?? entry.kind, entry.preview?.variant ?? (entry.views ?? [])[0]));
    const card = el('article', { class: 'eb-cat-card', 'data-available': String(Boolean(entry.available)), 'data-module': entry.id }, preview, main);
    if (drags) {
      card.setAttribute('draggable', 'true');
      card.addEventListener('dragstart', event => event.preventDefault());
      card.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'mouse' || event.target.closest('button, input, select, a')) return;
        startDrag(event, src, card);
      });
    }
    return card;
  }

  /* ------------------------------------------------------------------ конструктор */

  function enterEdit() {
    if (!core || ui.edit || ui.view !== 'stats') return;
    closeMenu(true);
    ui.edit = { snap: takeSnapshot(state) };
    if (!narrow()) ui.catalog = true;
    syncMode();
    render('edit-toggle');
    say(EDIT_TEXT.enter);
  }
  /** «Прийняти» (стан як є) чи «Не приймати» (знімок; період, фільтри й зв'язки — як зараз); запис одразу. */
  function finishEdit(accept) {
    const snap = ui.edit?.snap;
    if (!snap) return;
    if (drag) endDrag(false);
    const result = finishSnapshot(state, snap, accept);
    ui.edit = null;
    ui.catalog = false;
    closeMenu(true);
    syncMode();
    apply(result.state, { now: true, focus: 'edit-toggle', say: result.text });
  }
  /**
   * Вихід із конструктора: «Завершити», інша вкладка чи тека, «← Розділи», Escape. Без змін — одразу; зі
   * змінами — «Прийняти зміни?» (Escape у ньому = «Редагувати далі»). → проміс: true — вийшли й записали,
   * false — лишилися в конструкторі.
   */
  function leave() {
    if (!ui.edit) return Promise.resolve(true);
    if (leaving) return leaving;
    if (drag) endDrag(false);
    if (!dirty()) {
      finishEdit(true);
      return Promise.resolve(store.flush()).then(() => true, () => true);
    }
    closeMenu(true);
    leaving = new Promise(resolve => {
      dialog({
        title: LEAVE.title,
        text: leaveText(store.locked),
        actions: [
          { label: LEAVE.stay, fk: 'leave-stay', run: () => resolve(false) },
          { label: LEAVE.discard, cls: 'eb-btn--danger', fk: 'leave-discard', keepFocus: true, run: () => { finishEdit(false); resolve(true); } },
          { label: LEAVE.accept, cls: 'eb-btn--primary', fk: 'leave-accept', focus: true, keepFocus: true, run: () => { finishEdit(true); resolve(true); } },
        ],
        cancel: () => resolve(false),
      });
    }).then(async left => {
      leaving = null;
      if (left) await Promise.resolve(store.flush()).catch(() => {});
      return left;
    });
    return leaving;
  }
  /** «Повернути типовий дашборд»: спершу питання; до «Прийняти» все повертає «Не приймати». */
  function askReset() {
    if (!ui.edit) return;
    dialog({
      title: RESET.title,
      text: RESET.text,
      actions: [
        { label: RESET.cancel, fk: 'reset-cancel', focus: true },
        { label: RESET.confirm, cls: 'eb-btn--danger', fk: 'reset-ok', keepFocus: true, run: () => {
          ui.slide = {};
          ui.left = {};
          apply(resetToDefault(state, ui.today), { focus: 'edit-reset', say: RESET.done });
        } },
      ],
    });
  }
  /** Крок модуля кнопкою «←» / «→» чи стрілкою на «⠿»; на краю — лише повідомлення. */
  function nudge(id, dir, focusKey, title) {
    const plan = nudgePlan(instances(), id, dir);
    if (!plan) return;
    if (plan.edge) { toast(edgeText(plan.edge)); return; }
    apply(core.nudge(state, id, dir), { focus: focusKey });
    reveal(document.activeElement);
    say(positionText(title || titleOf(id), plan.to, plan.n));
  }
  /**
   * Після кроку з клавіатури картка з фокусом («⠿», «←», «→») може піти за край видимої смуги: прокрутити так,
   * щоб фокус було видно, а якщо картка вміщається — то й усю картку. Липку шапку easyBASE зверху враховано.
   */
  function reveal(node) {
    if (!node?.isConnected || !host.contains(node)) return;
    const box = scrollBox();
    const view = scrollView(box);
    const at = node.getBoundingClientRect();
    const top = coveredTop(view, at.left + at.width / 2) + REVEAL_GAP;
    const bottom = view.top + view.height - REVEAL_GAP;
    if (at.top >= top && at.bottom <= bottom) return;
    const card = (node.closest('.eb-mod') ?? node).getBoundingClientRect();
    const delta = at.bottom > bottom ? Math.min(card.bottom - bottom, at.top - top) : card.top - top;
    box.scrollBy({ top: delta, behavior: motionOn() ? 'smooth' : 'auto' });
  }
  /** Верх видимої смуги з поправкою на липку чи закріплену шапку поза дашбордом, що її накриває. */
  function coveredTop(view, x) {
    for (let node = document.elementFromPoint(x, view.top + 1); node && node !== document.body; node = node.parentElement) {
      if (host.contains(node)) break;
      const position = getComputedStyle(node).position;
      if ((position === 'sticky' || position === 'fixed') && !node.contains(host)) return Math.max(view.top, node.getBoundingClientRect().bottom);
    }
    return view.top;
  }

  /* ------------------------------------------------------------------ перетягування (вказівник: миша, перо, дотик) */

  function startDrag(event, src, capture) {
    if (drag || !ui.edit) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    // Захоплення вказівника: рух і відпускання приходять сюди, навіть коли палець чи миша вже над іншим місцем.
    try { capture?.setPointerCapture?.(event.pointerId); } catch { /* вказівник уже відпущено */ }
    drag = { src, pid: event.pointerId, x0: event.clientX, y0: event.clientY, x: event.clientX, y: event.clientY,
      live: false, ghost: null, drop: null, slot: undefined, last: 0, loop: 0, capture, scroller: null };
    window.addEventListener('pointermove', onDragMove, { passive: false });
    window.addEventListener('pointerup', onDragUp);
    window.addEventListener('pointercancel', onDragCancel);
  }
  function onDragMove(event) {
    if (!drag || event.pointerId !== drag.pid) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.live) {
      // До порогу це ще дотик чи клік: картка не рухається.
      if (Math.abs(drag.x - drag.x0) + Math.abs(drag.y - drag.y0) < DRAG_THRESHOLD) return;
      beginDrag();
    }
    event.preventDefault();
    moveGhost();
  }
  function beginDrag() {
    const src = drag.src;
    drag.live = true;
    drag.scroller = scrollBox();
    closeMenu(true);
    charts.hideTip();
    hideToast();
    document.body.style.userSelect = 'none';
    const ghost = el('div', { class: 'eb-mod eb-ghost', 'data-w': String(src.w), 'aria-hidden': 'true' },
      el('h3', { class: 'eb-mod-title', text: src.title }), el('p', { class: 'eb-mod-sub', text: LABELS.sizes[src.w] ? `Розмір: ${LABELS.sizes[src.w]}` : '' }));
    ghost.style.width = `${Math.min(280, Math.max(180, src.el ? src.el.offsetWidth : 220))}px`;
    layerNode.append(ghost);
    drag.ghost = ghost;
    drag.drop = el('div', { class: 'eb-drop', 'data-w': String(src.w), text: EDIT_TEXT.dropHere });
    if (src.type === 'inst' && src.el?.parentNode) {
      // Картка виходить із потоку, її місце займає заглушка: на старті нічого не стрибає.
      drag.drop.style.minHeight = `${src.el.offsetHeight}px`;
      // Заглушка стоїть там, де була картка: її місце — скільки карток перед нею.
      drag.slot = [...src.el.parentNode.children].filter(node => node.classList.contains('eb-mod')).indexOf(src.el);
      src.el.before(drag.drop);
      src.el.setAttribute('data-dragging', '');
      src.el.style.position = 'absolute';
      src.el.style.visibility = 'hidden';
      src.el.style.pointerEvents = 'none';
    }
    dragLayers();
    moveGhost();
    say(liftText(src.title));
    drag.loop = requestAnimationFrame(dragLoop);
  }
  /**
   * Поки модуль несуть: на вузькому екрані шторка каталогу й затемнення закривали б сітку — вони відходять
   * убік; на широкому каталог стоїть поруч і видимий. Викликається й тоді, коли вікно перетнуло межу 1180 px.
   */
  function dragLayers() {
    const hide = narrow() ? 'hidden' : '';
    const dock = viewNode.querySelector('.eb-dock');
    if (dock) dock.style.visibility = hide;
    if (scrim) scrim.style.visibility = hide;
  }
  function moveGhost() {
    if (!drag?.ghost) return;
    drag.ghost.style.left = `${Math.round(drag.x - 28)}px`;
    drag.ghost.style.top = `${Math.round(drag.y - 20)}px`;
  }
  /** Кожен кадр: біля верхнього чи нижнього краю видимої смуги дашборд прокручується сам; заглушка йде за вказівником. */
  function dragLoop() {
    if (!drag?.live) return;
    const view = scrollView(drag.scroller);
    const step = edgeScroll(drag.y - view.top, view.height);
    if (step) drag.scroller.scrollBy(0, step);
    updateDrop();
    drag.loop = requestAnimationFrame(dragLoop);
  }
  const gridCards = grid => [...grid.children].filter(node => node.classList.contains('eb-mod') && node !== drag?.src.el);
  function updateDrop() {
    const grid = viewNode.querySelector('#eb-grid');
    if (!grid || !drag?.live) return;
    const cards = gridCards(grid);
    const slot = dropSlot(cards.map(node => node.getBoundingClientRect()), { x: drag.x, y: drag.y }, grid.getBoundingClientRect());
    if (slot === undefined) { putDrop(grid, undefined, cards); return; }
    const hit = document.elementFromPoint(drag.x, drag.y);
    if (hit && drag.drop.contains(hit)) return;
    const card = hit?.closest?.('.eb-mod');
    const onCard = Boolean(card) && card.parentNode === grid && card !== drag.src.el;
    // Над проміжком сітки вирішує найближча картка; над шапкою чи смугою поруч заглушка лишається, де була.
    if (!onCard && drag.drop.isConnected && hit !== grid) return;
    putDrop(grid, slot, cards);
  }
  /** `slot` — місце серед карток (без тієї, яку несуть); undefined — прибрати заглушку (поза сіткою). */
  function putDrop(grid, slot, cards) {
    const drop = drag.drop;
    if (slot === undefined) {
      drop.remove();
      drag.slot = undefined;
      return;
    }
    if (drop.isConnected && drag.slot === slot) return;
    const now = performance.now();
    if (drop.isConnected && now - drag.last < DROP_PAUSE) return;
    grid.insertBefore(drop, cards[slot] ?? null);
    drag.slot = slot;
    drag.last = now;
  }
  function stopDragListeners() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragCancel);
  }
  function onDragUp(event) {
    if (!drag || event.pointerId !== drag.pid) return;
    if (drag.live) {
      drag.x = event.clientX;
      drag.y = event.clientY;
      updateDrop();
    }
    endDrag(true);
  }
  function onDragCancel(event) {
    if (!drag || event.pointerId !== drag.pid) return;
    endDrag(false);
  }
  /** Зняти перетягування без наслідків: слухачі, кадри, привид, захоплення вказівника. → що було. */
  function clearDrag() {
    const d = drag;
    if (!d) return null;
    drag = null;
    stopDragListeners();
    cancelAnimationFrame(d.loop);
    try { if (d.capture?.hasPointerCapture?.(d.pid)) d.capture.releasePointerCapture(d.pid); } catch { /* вже відпущено */ }
    d.ghost?.remove();
    document.body.style.userSelect = '';
    if (scrim) scrim.style.visibility = '';
    const dock = viewNode.querySelector('.eb-dock');
    if (dock) dock.style.visibility = '';
    return d;
  }
  function endDrag(commit) {
    const d = clearDrag();
    if (!d) return;
    if (!d.live) {
      if (renderLater) { renderLater = false; render(); }
      return;
    }
    renderLater = false;
    // Клік, що йде за відпусканням, не натискає те, що опинилося під вказівником.
    const eat = event => { event.stopPropagation(); event.preventDefault(); };
    window.addEventListener('click', eat, true);
    setTimeout(() => window.removeEventListener('click', eat, true), 0);
    const index = commit && d.drop?.isConnected && Number.isInteger(d.slot) ? d.slot : -1;
    const src = d.src;
    if (index < 0) {
      render(src.type === 'inst' ? `drag:${src.id}` : `cat-drag:${src.id}`);
      toast(commit ? EDIT_TEXT.outside : EDIT_TEXT.cancelled);
      return;
    }
    if (src.type === 'inst') {
      const from = instances().findIndex(inst => inst.id === src.id);
      apply(core.move(state, src.id, index), { focus: `drag:${src.id}` });
      say(from === index ? stayText(src.title) : positionText(src.title, index, instances().length));
      return;
    }
    if (narrow()) ui.catalog = false;
    placeModule(src.id, index);
  }

  /* ------------------------------------------------------------------ читання теки */

  /** «Оновити» в шапці, на смузі застарілих даних і «Спробувати ще раз»: натиснув користувач — фокус на «Оновити». */
  function refreshByUser() { return refresh({ byUser: true }); }
  /**
   * Перечитати теку. Перше читання й оновлення у фоні (після запису на вкладці «Файли», опитування EasyFLY)
   * фокус не чіпають: він лишається там, де був, — у полі, діалозі чи меню; друк не губиться.
   */
  async function refresh({ byUser = false } = {}) {
    if (ui.loading || disposed) return;
    const first = !core;
    ui.loading = true;
    ui.error = '';
    ui.today = localToday();
    render(byUser === true && !first ? 'refresh' : undefined);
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
      notify();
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
    // tables.js питає «Прийняти зміни?» до зміни вкладки (leave); якщо ні — неприйняте не лишається.
    if (value !== 'stats' && ui.edit) finishEdit(false);
    ui.view = value;
    if (value !== 'stats') ui.catalog = false;
    render();
  }

  /* ------------------------------------------------------------------ слухачі */

  const onFocus = () => { checkStale(); };
  const onScroll = () => requestAnimationFrame(placeMenu);
  // Вікно перетнуло межу 1180 px посеред перетягування: шторка й затемнення лишаються сховані на вузькому, каталог видно на широкому.
  const onResize = () => { requestAnimationFrame(placeMenu); syncScrim(); if (drag?.live) dragLayers(); };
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
    listeners.clear();
    clearDrag();
    // Неприйняте з конструктора не записується: у документі вже те, що дало б «Не приймати».
    if (ui.edit) {
      store.save(saveable());
      ui.edit = null;
      syncMode();
    }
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
  return { refresh, setView, checkStale, dispose, leave, isDirty: dirty, editing, files };
}
