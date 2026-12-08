// Вигляд «Колонки» стартового екрана: роди військ вертикальними смугами з фото, клік розгортає
// колонку на весь екран. Нових дій немає: стан і назви беруться з карток HUD (launcher-hud.js),
// відкриття — window.EW_LAUNCHER.openBranch, прив'язка — панель захоплення HUD.
// Шапка колонки — лише текст (номер, риска, скорочення, назва, стан): емблем-піктограм тут немає.
import './launcher-columns.css';
import { HUD_CARDS, REVEAL_CARDS, START_CARDS, hudCard } from './launcher-hud-core.js';
import { columnNumber, insetFromRect, readStartView, stageEyebrow, tileRowSize, writeStartView } from './launcher-columns-core.js';

// Лише через new URL(..., import.meta.url): так Vite кладе файли у dist/assets.
const PHOTO_SRC = {
  pvk: new URL('./brand-art/columns/pvk.webp', import.meta.url).href,
  air: new URL('./brand-art/columns/air.webp', import.meta.url).href,
  army: new URL('./brand-art/columns/army.webp', import.meta.url).href,
  artillery: new URL('./brand-art/columns/artillery.webp', import.meta.url).href,
  dshv: new URL('./brand-art/columns/dshv.webp', import.meta.url).href,
  rocket: new URL('./brand-art/columns/rocket.webp', import.meta.url).href,
  custom: new URL('./brand-art/columns/custom.webp', import.meta.url).href,
  sso: new URL('./brand-art/columns/sso.webp', import.meta.url).href,
};
// Лише для смуг: той самий кадр, у якому предмет віддалено до розміру парашутиста УДШВ, а небо, землю й
// боки добудовано (script/column_photos.py). Розгорнутий вигляд показує фото власника з PHOTO_SRC.
const COLUMN_PHOTO_SRC = {
  pvk: new URL('./brand-art/columns/pvk-column.webp', import.meta.url).href,
  air: new URL('./brand-art/columns/air-column.webp', import.meta.url).href,
  army: new URL('./brand-art/columns/army-column.webp', import.meta.url).href,
  artillery: new URL('./brand-art/columns/artillery-column.webp', import.meta.url).href,
  rocket: new URL('./brand-art/columns/rocket-column.webp', import.meta.url).href,
};

// Чорно-білі кадри: під мишею їм додається тон роду військ (CSS, атрибут data-mono).
const MONO_PHOTOS = new Set(['dshv']);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

const view = document.getElementById('view-start');
const topRight = view?.querySelector('.hud-top-right');
const dock = view?.querySelector('.hud-dock');

if (view && topRight && dock) {
  const motionOff = () => document.documentElement.dataset.motion === 'off';
  const hudButton = id => view.querySelector(`[data-hud="${id}"]`);
  const storage = (() => { try { return window.localStorage; } catch { return null; } })();
  let openId = '';
  let lastFocus = null;

  // Перемикач «Радар / Колонки» у верхній смузі.
  const seg = el('div', 'hud-view-seg');
  seg.setAttribute('role', 'group');
  seg.setAttribute('aria-label', 'Вигляд стартового екрана');
  const segButtons = {};
  for (const [id, label] of [['radar', 'Радар'], ['columns', 'Колонки']]) {
    const button = el('button', 'hud-view-btn', label);
    button.type = 'button';
    button.dataset.startView = id;
    button.addEventListener('click', () => setView(id, true));
    segButtons[id] = button;
    seg.append(button);
  }
  topRight.prepend(seg);

  const strip = el('div', 'ew-cols');
  strip.setAttribute('role', 'group');
  strip.setAttribute('aria-label', 'Роди військ');
  strip.hidden = true;
  const columns = new Map();
  // Ті самі картки, що й у радарі: шість постійних і ВЛАСН (видно лише за станом профілю, як і в радарі).
  // Сховану ССО радар не позначає data-hud, тож колонки для неї немає.
  for (const card of [...START_CARDS, ...REVEAL_CARDS]) {
    const source = hudButton(card.id);
    if (!source) continue;
    const column = el('button', 'ew-col');
    column.type = 'button';
    column.dataset.col = card.id;
    column.style.setProperty('--accent', card.accent);
    column.toggleAttribute('data-mono', MONO_PHOTOS.has(card.id));
    const art = el('span', 'ew-col-art');
    art.setAttribute('aria-hidden', 'true');
    art.style.backgroundImage = `url("${COLUMN_PHOTO_SRC[card.id] || PHOTO_SRC[card.id]}")`;
    const head = el('span', 'ew-col-head');
    // Номер сталий: з місця картки в HUD_CARDS (01–06, ВЛАСН — 07), тож вимкнений чи схований
    // модуль не перенумеровує решту.
    const number = columnNumber(HUD_CARDS, card.id);
    const state = el('span', 'ew-col-state');
    head.append(el('span', 'ew-col-index', number), el('span', 'ew-col-code', card.code), el('span', 'ew-col-name', source.querySelector('h3')?.textContent || card.code), state);
    column.append(art, head);
    // Другий клік подвійного натискання пропускаємо: інакше він влучає в кнопку, яка щойно з’явилася під курсором.
    column.addEventListener('click', (event) => { if (event.detail > 1) return; expand(card.id); });
    columns.set(card.id, { column, state, source, number });
    strip.append(column);
  }
  view.insertBefore(strip, dock);

  // Розгорнута колонка: те саме фото на весь екран, надрядок «номер — код», назва, опис, стан і дві дії.
  // Стрілки — окремі вузли поза назвою кнопки: їх малює шрифт HUD, а читач екрана чує лише текст.
  const arrow = (glyph) => {
    const node = el('span', 'ew-col-arrow', glyph);
    node.setAttribute('aria-hidden', 'true');
    return node;
  };
  const stage = el('section', 'ew-col-stage');
  stage.hidden = true;
  stage.setAttribute('role', 'dialog');
  stage.setAttribute('aria-modal', 'true');
  const stageArt = el('div', 'ew-col-stage-art');
  stageArt.setAttribute('aria-hidden', 'true');
  const ghost = el('div', 'ew-col-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  const body = el('div', 'ew-col-body');
  const backBtn = el('button', 'hud-chip ew-col-back');
  backBtn.type = 'button';
  backBtn.append(arrow('←'), el('span', '', 'Усі роди військ'));
  const codeNode = el('span', 'ew-col-stage-code');
  const title = el('h2', 'ew-col-title');
  title.id = 'ew-col-title';
  stage.setAttribute('aria-labelledby', title.id);
  const desc = el('p', 'ew-col-desc');
  const status = el('p', 'ew-col-status');
  const statusLabel = el('b');
  const statusFile = el('span');
  status.append(statusLabel, statusFile);
  const actions = el('div', 'ew-col-actions');
  const openBtn = el('button', 'ew-col-open');
  openBtn.type = 'button';
  const openLabel = el('span', 'ew-col-open-label');
  openBtn.append(openLabel, arrow('→'));
  const tableBtn = el('button', 'hud-chip', 'Таблиця й файли…');
  tableBtn.type = 'button';
  actions.append(openBtn, tableBtn);
  body.append(backBtn, codeNode, title, desc, status, actions);
  stage.append(stageArt, ghost, body);
  view.append(stage);
  // Поки колонка розгорнута, решта стартового екрана під нею недоступна ні з клавіатури, ні для читача екрана.
  const setBackdropInert = (on) => { for (const node of view.children) if (node !== stage) node.inert = on; };

  function sync() {
    let shown = 0;
    for (const { column, state, source } of columns.values()) {
      // Модуль вимкнено в профілі (ew-module-off) або картку сховано за станом профілю (ew-start-hidden,
      // ВЛАСН без власних таблиць): колонку не показуємо, як і картку в радарі.
      column.hidden = source.classList.contains('ew-module-off') || source.classList.contains('ew-start-hidden');
      if (!column.hidden) shown += 1;
      const from = source.querySelector('.hud-state');
      state.textContent = from?.textContent || '';
      state.dataset.tone = from?.dataset.tone || '';
      column.setAttribute('aria-label', `${source.querySelector('h3')?.textContent || ''}: ${state.textContent}`.trim());
    }
    // Кількість видимих колонок потрібна CSS: ширина назви рахується від найвужчої колонки ряду,
    // а у вузькому вікні від неї залежить, скільки плиток у ряду (шість — 3 + 3).
    strip.style.setProperty('--ew-col-n', String(Math.max(1, shown)));
    strip.dataset.tileRow = String(tileRowSize(shown));
    // Розгорнуту колонку сховано (змінився профіль): згортаємо сцену.
    if (openId && columns.get(openId)?.column.hidden) collapse(false);
    if (openId) fillStage(openId);
  }

  function fillStage(id) {
    const card = hudCard(id);
    const entry = columns.get(id);
    if (!card || !entry) return;
    stage.style.setProperty('--accent', card.accent);
    stage.dataset.card = id; // CSS бере з нього межі предмета фото: зсув кадру й ширина тексту сцени
    stage.toggleAttribute('data-mono', MONO_PHOTOS.has(id));
    stageArt.style.backgroundImage = `url("${PHOTO_SRC[id]}")`;
    ghost.textContent = card.code;
    codeNode.textContent = stageEyebrow(entry.number, card.code);
    title.textContent = entry.source.querySelector('h3')?.textContent || card.code;
    desc.textContent = card.description;
    const from = entry.source.querySelector('.hud-state');
    statusLabel.textContent = from?.textContent || '';
    statusLabel.dataset.tone = from?.dataset.tone || '';
    statusFile.textContent = entry.source.querySelector('.hud-file')?.textContent || '';
    openLabel.textContent = `Відкрити дашборд ${card.code}`;
    tableBtn.hidden = !card.slot;
  }

  function expand(id) {
    const card = hudCard(id);
    const entry = columns.get(id);
    if (!card || !entry) return;
    if (card.soon) { entry.source.click(); return; } // повідомлення «у розробці» показує HUD
    openId = id;
    lastFocus = entry.column;
    fillStage(id);
    const from = insetFromRect(entry.column.getBoundingClientRect(), { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
    stage.hidden = false;
    stage.classList.remove('is-open', 'is-closing');
    if (motionOff()) {
      stage.style.clipPath = '';
      stage.classList.add('is-open');
    } else {
      stage.style.clipPath = from;
      void stage.offsetWidth;
      stage.classList.add('is-open');
      stage.style.clipPath = 'inset(0px 0px 0px 0px)';
    }
    view.classList.add('ew-col-opened');
    setBackdropInert(true);
    openBtn.focus({ preventScroll: true });
  }

  function collapse(restoreFocus = true) {
    if (!openId) return;
    const entry = columns.get(openId);
    openId = '';
    view.classList.remove('ew-col-opened');
    setBackdropInert(false); // до повернення фокуса на колонку й до відкриття панелі HUD
    const done = () => {
      stage.hidden = true;
      stage.classList.remove('is-open', 'is-closing');
      stage.style.clipPath = '';
    };
    if (motionOff() || !entry || strip.hidden || entry.column.hidden) done(); // схована колонка: згортатись нікуди
    else {
      stage.classList.add('is-closing');
      stage.classList.remove('is-open');
      stage.style.clipPath = insetFromRect(entry.column.getBoundingClientRect(), { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
      setTimeout(() => { if (!openId) done(); }, 460);
    }
    if (restoreFocus) lastFocus?.focus({ preventScroll: true });
  }

  function setView(id, save) {
    const columnsOn = id === 'columns';
    if (!columnsOn) collapse(false);
    view.classList.toggle('hud-view-columns', columnsOn);
    strip.hidden = !columnsOn;
    for (const [key, button] of Object.entries(segButtons)) button.setAttribute('aria-pressed', String(key === id));
    if (save) writeStartView(storage, id);
    if (columnsOn) sync();
    window.dispatchEvent(new Event('resize')); // HUD переміряє чекліст і промінь
  }

  backBtn.addEventListener('click', (event) => { if (event.detail > 1) return; collapse(); });
  openBtn.addEventListener('click', (event) => {
    if (event.detail > 1) return;
    const id = openId;
    collapse(false);
    window.EW_LAUNCHER?.openBranch(id);
  });
  tableBtn.addEventListener('click', (event) => {
    if (event.detail > 1) return;
    const entry = columns.get(openId);
    collapse(false);
    entry?.source.click(); // панель захоплення HUD: прив'язка таблиці, файл для телефона
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openId) { event.stopPropagation(); collapse(); }
  }, true);
  // Модуль відкрито не кнопкою сцени (наприклад, з КОМБАТа): сцену прибираємо одразу,
  // щоб перший Escape у модулі не дістався їй і щоб після повернення вона не закривала колонки.
  window.addEventListener('ew:branch-open', () => {
    if (!openId) return;
    openId = '';
    view.classList.remove('ew-col-opened');
    setBackdropInert(false);
    stage.hidden = true;
    stage.classList.remove('is-open', 'is-closing');
    stage.style.clipPath = '';
  });

  // Стан карток HUD змінюється після входу в профіль і прив'язки таблиці: переносимо його в колонки.
  let queued = false;
  const orbital = view.querySelector('.orbital');
  if (orbital && typeof MutationObserver === 'function') {
    new MutationObserver(() => {
      if (queued || strip.hidden) return; // у «Радарі» смуга схована; setView('columns') сам викликає sync()
      queued = true;
      requestAnimationFrame(() => { queued = false; sync(); });
    }).observe(orbital, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'data-tone'] });
  }

  setView(readStartView(storage), false);
}
