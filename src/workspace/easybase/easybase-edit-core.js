// easyBASE, конструктор дашборда: чиста логіка, перенесена з прототипу (proto/src/app.js, розділи
// «constructor» і «drag and drop»). Знімок стану на вході, «змінено» (порівняння з ключем знімка),
// «Прийняти» / «Не приймати» / «Редагувати далі», «Повернути типовий дашборд», куди стане модуль, якого
// несуть над сіткою на 12 колонок, пересування на один крок і всі тексти конструктора. Без DOM, без
// «зараз», без мережі: геометрію (прямокутники карток) і «сьогодні» передає easybase-dashboard.js.
//
// Що належить конструктору (план easyBASE, §1.3 і Q8): модулі (порядок, ширина, вид, колір, налаштування),
// каруселі, перемикачі «Таблицею» і рішення про стовпці (додані, сховані, ролі). Спільний період,
// фільтри й зв'язки таблиць записуються одразу, як у звичайному перегляді: «Не приймати» лишає їх такими,
// як зараз. Поки конструктор відкритий, у документ теки йде те, що дало б «Не приймати» (`persistable`).
// Перевірка — tests/easybase-dashboard.test.mjs.
import { DOC_MSG } from './easybase-doc-core.js';
import { quote } from './easybase-format-core.js';
import { defaultLayout } from './easybase-state-core.js';

/* ------------------------------------------------------------------ тексти (дослівно з прототипу) */

/** Смуга конструктора, кнопки й повідомлення. */
export const EDIT_TEXT = Object.freeze({
  lead: 'Конструктор. ',
  bar: 'Перетягуйте модулі за «⠿» або рухайте кнопками «←» і «→». Розмір, вид і колір — у меню «⋯». Зміни ще не прийнято.',
  catalog: 'Каталог модулів',
  done: 'Завершити',
  reset: 'Повернути типовий дашборд',
  enter: 'Конструктор увімкнено. Зміни зберігаються лише після того, як ви їх приймете.',
  accepted: 'Зміни прийнято.',
  discarded: 'Зміни не прийнято: модулі повернуто до вигляду, який був до конструктора. Період і фільтри залишилися як зараз.',
  first: 'Модуль уже перший.',
  last: 'Модуль уже останній.',
  cancelled: 'Перетягування скасовано.',
  outside: 'Модуль залишився на місці: його відпущено поза сіткою.',
  dropHere: 'Модуль стане тут',
  handle: 'Перетягнути',
  left: 'Пересунути ліворуч',
  right: 'Пересунути праворуч',
  catalogDrag: 'Перетягнути на дашборд',
});

/** Діалог «Прийняти зміни?» на виході з конструктора (тексти й порядок кнопок прототипу). */
export const LEAVE = Object.freeze({
  title: 'Прийняти зміни?',
  stay: 'Редагувати далі',
  discard: 'Не приймати',
  accept: 'Прийняти',
});

const LEAVE_HEAD = 'У конструкторі ви змінили дашборд.';
const LEAVE_TAIL = 'Якщо не приймати, модулі, їхні налаштування й стовпці повернуться до того, що було до конструктора. Період, фільтри й зв’язки таблиць залишаться такими, як зараз.';

/**
 * Текст діалогу «Прийняти зміни?». Прототип каже «збережуться в цьому браузері»; EasyWAR зберігає розклад
 * у даних профілю для теки (§1.9 плану: чесність понад дослівність), а з закритими даними профілю — лише
 * до кінця сеансу.
 */
export function leaveText(locked = false) {
  const where = locked
    ? 'Дані профілю закриті: прийняті зміни діятимуть лише до кінця сеансу.'
    : 'Прийняті зміни збережуться для цієї теки.';
  return `${LEAVE_HEAD} ${where} ${LEAVE_TAIL}`;
}

const [RESET_TITLE, ...RESET_REST] = DOC_MSG.reset.split('? ');

/** «Повернути типовий дашборд»: питання (текст плану, §1.8) і що далі; «Не приймати» все повертає. */
export const RESET = Object.freeze({
  title: `${RESET_TITLE}?`,
  text: `${RESET_REST.join('? ')} До того як ви приймете зміни, «${LEAVE.discard}» поверне дашборд, який був до конструктора.`,
  cancel: 'Скасувати',
  confirm: 'Повернути',
  done: 'Повернуто типовий розклад. Зміни ще не прийнято.',
});

/** Кнопка «⠿» картки: назва для читача екрана. */
export const handleLabel = title => `Перетягнути модуль ${quote(title)}. Стрілки на клавіатурі пересувають його`;
/** Модуль піднято (озвучення). */
export const liftText = title => `Модуль ${quote(title)} піднято. Відпустіть його над потрібним місцем. Клавіша Esc скасовує.`;
/** Модуль на новому місці: «Модуль «X» тепер 3-й із 20.» */
export const positionText = (title, index, n) => `Модуль ${quote(title)} тепер ${index + 1}-й із ${n}.`;
/** Модуль відпущено там, де він і стояв. */
export const stayText = title => `Модуль ${quote(title)} залишився на місці.`;
/** Модуль з каталогу став на дашборд. */
export const placedText = title => `Модуль ${quote(title)} поставлено на дашборд.`;

/* ------------------------------------------------------------------ знімок і «змінено» */

const clone = value => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** JSON з ключами за абеткою: порядок, у якому з'явилися поля, не робить стан «зміненим». */
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(item => stable(item)).join(',')}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).filter(key => value[key] !== undefined).sort()
      .map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * Ключ того, що змінює конструктор: модулі, каруселі, «Таблицею», додані й сховані стовпці, ролі стовпців.
 * Без спільного періоду, фільтрів, зв'язків таблиць, лічильника id і службових полів.
 */
export function editKey(state) {
  const layout = isObject(state?.layout) ? state.layout : {};
  const decisions = isObject(state?.decisions) ? state.decisions : {};
  const hidden = Array.isArray(decisions.hiddenColumns) ? [...decisions.hiddenColumns].map(String).sort() : [];
  return stable([
    layout.instances ?? [], layout.carousel ?? {}, layout.tables ?? {},
    decisions.addedColumns ?? [], hidden, decisions.roles ?? {},
  ]);
}

/** Знімок на вході в конструктор: копія стану (без пояснення й позначки нового модуля) і його ключ. */
export function takeSnapshot(state) {
  const copy = clone(state ?? {});
  copy.notice = null;
  copy.lastId = null;
  return Object.freeze({ state: copy, key: editKey(state) });
}

/** Чи змінено дашборд після знімка. Без знімка (конструктор закрито) — ні. */
export const isDirty = (state, snap) => Boolean(snap) && editKey(state) !== snap.key;

/**
 * «Не приймати»: знімок дослівно, але спільний період, фільтри й зв'язки таблиць — як зараз (вони
 * записуються одразу, як у перегляді). Без знімка — стан без змін.
 */
export function discard(state, snap) {
  if (!snap) return state;
  const next = clone(snap.state);
  next.layout = isObject(next.layout) ? next.layout : {};
  next.decisions = isObject(next.decisions) ? next.decisions : {};
  if (state?.layout && 'period' in state.layout) next.layout.period = clone(state.layout.period);
  if (state?.layout && 'filters' in state.layout) next.layout.filters = clone(state.layout.filters);
  if (state?.decisions && 'links' in state.decisions) next.decisions.links = clone(state.decisions.links);
  next.notice = null;
  next.lastId = null;
  return next;
}

/** Що записати в документ теки зараз: у конструкторі — те, що дало б «Не приймати»; поза ним — сам стан. */
export const persistable = (state, snap) => (snap ? discard(state, snap) : state);

/**
 * Вихід із конструктора. `accept` — «Прийняти» (стан як є) чи «Не приймати» (`discard`).
 * → { state, changed, text } — `text` для повідомлення лише тоді, коли щось змінювали.
 */
export function finishEdit(state, snap, accept) {
  const changed = isDirty(state, snap);
  return {
    state: accept ? state : discard(state, snap),
    changed,
    text: !changed ? null : accept ? EDIT_TEXT.accepted : EDIT_TEXT.discarded,
  };
}

/**
 * «Повернути типовий дашборд»: модулі, каруселі й «Таблицею» — з типового розкладу (SPEC 6.6) на
 * `today`; спільний період, фільтри й усі рішення про стовпці та зв'язки лишаються. У конструкторі
 * «Не приймати» повертає розклад зі знімка.
 */
export function resetToDefault(state, today) {
  const fresh = defaultLayout(today);
  const next = clone(state ?? {});
  const layout = isObject(next.layout) ? next.layout : {};
  next.layout = {
    ...fresh,
    period: isObject(layout.period) ? layout.period : fresh.period,
    filters: Array.isArray(layout.filters) ? layout.filters : fresh.filters,
  };
  next.notice = null;
  next.lastId = null;
  return next;
}

/* ------------------------------------------------------------------ пересування на один крок */

/** Клавіша на «⠿»: ← і ↑ — на крок назад, → і ↓ — на крок уперед, решта — 0. */
export function nudgeKey(key) {
  if (key === 'ArrowLeft' || key === 'ArrowUp') return -1;
  if (key === 'ArrowRight' || key === 'ArrowDown') return 1;
  return 0;
}

/**
 * Крок модуля `id` у напрямку `dir` (−1 / 1). → { from, to, n, edge } — `edge`: 'first' | 'last', якщо
 * модуль уже на краю (тоді `to` = `from`); null, якщо модуля немає.
 */
export function nudgePlan(instances, id, dir) {
  const list = Array.isArray(instances) ? instances : [];
  const from = list.findIndex(inst => inst?.id === id);
  if (from < 0) return null;
  const step = Math.sign(Number(dir) || 0);
  const n = list.length;
  if (step < 0 && from === 0) return { from, to: from, n, edge: 'first' };
  if (step > 0 && from === n - 1) return { from, to: from, n, edge: 'last' };
  return { from, to: from + step, n, edge: null };
}

/** Текст краю для `nudgePlan(...).edge`. */
export const edgeText = edge => (edge === 'first' ? EDIT_TEXT.first : edge === 'last' ? EDIT_TEXT.last : '');

/* ------------------------------------------------------------------ куди стане модуль */

/** Поріг, після якого натискання на «⠿» стає перетягуванням (|dx| + |dy|, px): дотик і клік лишаються кліком. */
export const DRAG_THRESHOLD = 6;
/** Відступ від верхнього й нижнього краю вікна, у якому сторінка прокручується сама, px. */
export const EDGE_SCROLL = 84;
/** Пауза між пересуваннями заглушки «Модуль стане тут», мс: заглушка не тремтить між двома місцями. */
export const DROP_PAUSE = 160;
/** Картка, ширша за цю частку сітки, — «висока»: місце до чи після неї вирішує вертикаль, а не горизонталь. */
export const TALL_SHARE = 0.7;
/** Наскільки далеко від сітки (px) модуль ще можна відпустити на неї: ліворуч і праворуч, згори, знизу. */
export const GRID_MARGIN = Object.freeze({ side: 16, top: 40, bottom: 80 });

/** Швидкість самопрокрутки біля краю вікна: px за кадр (від'ємна — угору), 0 — поза краєм. */
export function edgeScroll(y, height, edge = EDGE_SCROLL) {
  if (y < edge) return -Math.ceil((edge - y) / 6);
  if (y > height - edge) return Math.ceil((y - (height - edge)) / 6);
  return 0;
}

const inside = (rect, point) => point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
const gapTo = (rect, point) => {
  const dx = Math.max(rect.left - point.x, 0, point.x - rect.right);
  const dy = Math.max(rect.top - point.y, 0, point.y - rect.bottom);
  return dx * dx + dy * dy;
};

/**
 * Місце, куди стане модуль, відпущений у точці `point` ({ x, y }): номер серед `cards` — прямокутників
 * карток сітки по порядку, без картки, яку несуть ({ left, top, right, bottom }), — від 0 (перед першою)
 * до `cards.length` (у кінець). Над карткою вирішує вона сама; над проміжком — найближча. Висока картка
 * (ширша за 70 % сітки) ділиться навпіл по вертикалі, решта — по горизонталі. Точка поза сіткою (з
 * відступами `GRID_MARGIN`) → undefined: модуль лишається на місці.
 */
export function dropSlot(cards, point, grid) {
  const list = Array.isArray(cards) ? cards : [];
  if (!point || !grid) return undefined;
  const near = point.x >= grid.left - GRID_MARGIN.side && point.x <= grid.right + GRID_MARGIN.side
    && point.y >= grid.top - GRID_MARGIN.top && point.y <= grid.bottom + GRID_MARGIN.bottom;
  if (!near) return undefined;
  if (!list.length) return 0;
  let at = list.findIndex(rect => inside(rect, point));
  if (at < 0) {
    let best = Infinity;
    list.forEach((rect, i) => {
      const d = gapTo(rect, point);
      if (d < best) { best = d; at = i; }
    });
  }
  const rect = list[at];
  const width = rect.right - rect.left;
  const tall = width > (grid.right - grid.left) * TALL_SHARE;
  const before = tall ? point.y < rect.top + (rect.bottom - rect.top) / 2 : point.x < rect.left + width / 2;
  return before ? at : at + 1;
}

/**
 * Прямокутники карток на сітці з `cols` колонок (типово 12): ряди як у CSS-сітці (`grid-auto-flow: row`,
 * картка, що не вміщується, починає новий ряд), ширини модулів 2/4/6/8/12. Модель для перевірок
 * `dropSlot` і для пояснень; у браузері прямокутники дає сама сторінка.
 */
export function gridBoxes(instances, { width = 1200, cols = 12, gap = 16, rowHeight = 200, left = 0, top = 0 } = {}) {
  const colWidth = (width - gap * (cols - 1)) / cols;
  const boxes = [];
  let row = 0;
  let used = 0;
  for (const inst of Array.isArray(instances) ? instances : []) {
    const span = Math.min(cols, Math.max(1, Math.floor(Number(inst?.w)) || cols));
    if (used + span > cols) { row += 1; used = 0; }
    const x = left + used * (colWidth + gap);
    const y = top + row * (rowHeight + gap);
    boxes.push({ id: inst?.id, left: x, top: y, right: x + span * colWidth + (span - 1) * gap, bottom: y + rowHeight });
    used += span;
  }
  const bottom = boxes.length ? Math.max(...boxes.map(box => box.bottom)) : top;
  return { boxes, grid: { left, top, right: left + width, bottom } };
}
