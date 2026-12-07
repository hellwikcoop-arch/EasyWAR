// Радіально-орбітальний HUD стартового екрана. Картки, радар і панель захоплення
// лише викликають уже наявні дії лаунчера: openBranch, прив’язку профілю, файл для телефона.
import { clockText } from './start-tech-core.js';
import { createRadarScope } from './launcher-radar.js';
import { echoForTone } from './launcher-radar-core.js';
import {
  HUD_CARDS,
  REVEAL_CARDS,
  START_CARDS,
  azimuthDeg,
  bindLabel,
  cardEdgePoint,
  cardIdFromButton,
  cardStatus,
  customCardShown,
  hudCard,
  lockLines,
  readoutText,
  cardTilt,
} from './launcher-hud-core.js';

// Шляхи лише через new URL(..., import.meta.url): так Vite кладе файли у dist/assets.
// Рядок './brand-art/…' у src працює тільки в dev-сервері, у зібраному застосунку дає 404.
// Знак у центрі радара — монограма EW (обраний власником логотип: «E» світлим, «W» помаранчевим).
const EW_MARK_SRC = new URL('./brand-art/easywar-ew.svg', import.meta.url).href;
const EMBLEM_SRC = {
  pvk: new URL('./brand-art/emblems/pvk.webp', import.meta.url).href,
  air: new URL('./brand-art/emblems/air.webp', import.meta.url).href,
  army: new URL('./brand-art/emblems/army.webp', import.meta.url).href,
  artillery: new URL('./brand-art/emblems/artillery.webp', import.meta.url).href,
  dshv: new URL('./brand-art/emblems/dshv.webp', import.meta.url).href,
  rocket: new URL('./brand-art/emblems/rocket.webp', import.meta.url).href,
  custom: new URL('./brand-art/emblems/custom.webp', import.meta.url).href,
  sso: new URL('./brand-art/emblems/sso.webp', import.meta.url).href,
};
const emblemSrc = id => EMBLEM_SRC[id] || '';
// Фото роду військ праворуч на картці (з макета лаунчера власника, 06.12.2026), згасає до тексту.
const ART_SRC = {
  pvk: new URL('./brand-art/branch-art/pvk.webp', import.meta.url).href,
  air: new URL('./brand-art/branch-art/air.webp', import.meta.url).href,
  army: new URL('./brand-art/branch-art/army.webp', import.meta.url).href,
  artillery: new URL('./brand-art/branch-art/artillery.webp', import.meta.url).href,
  dshv: new URL('./brand-art/branch-art/dshv.webp', import.meta.url).href,
  rocket: new URL('./brand-art/branch-art/rocket.webp', import.meta.url).href,
  custom: new URL('./brand-art/branch-art/custom.webp', import.meta.url).href,
  sso: new URL('./brand-art/branch-art/sso.webp', import.meta.url).href,
};
function artLayer(id) {
  const art = document.createElement('span');
  art.className = 'hud-art';
  art.setAttribute('aria-hidden', 'true');
  if (ART_SRC[id]) art.style.backgroundImage = `url("${ART_SRC[id]}")`;
  return art;
}

function emblemImg(id) {
  const img = document.createElement('img');
  img.src = emblemSrc(id);
  img.alt = '';
  img.draggable = false;
  return img;
}

const MAP_SVG = `<svg viewBox="0 0 640 400" aria-hidden="true">
  <path fill="rgba(56,189,248,.045)" stroke="rgba(148,163,184,.22)" stroke-width="1.4"
    d="M70 168l62-62 78-28 86 8 92-22 78 18 70 48 28 46-18 42-62 28-48 52-70-18-54 22-78-36-70 8-64-28-38-48z"/>
</svg>`;

const view = document.getElementById('view-start');
const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function motionOff() {
  return document.documentElement.dataset.motion === 'off';
}

// Значки кнопок верхньої смуги (плитки власника, 96×96 webp, src/brand-art/tool-icons).
const TOOL_ICONS = {
  workspace: new URL('./brand-art/tool-icons/workspace.webp', import.meta.url).href,
  easywiki: new URL('./brand-art/tool-icons/easywiki.webp', import.meta.url).href,
  map3d: new URL('./brand-art/tool-icons/map3d.webp', import.meta.url).href,
};

function toolIcon(button, id) {
  if (!button || button.querySelector('.hud-tool-ico')) return;
  const img = document.createElement('img');
  img.className = 'hud-tool-ico';
  img.src = TOOL_ICONS[id];
  img.alt = '';
  img.width = 20;
  img.height = 20;
  img.draggable = false;
  img.setAttribute('aria-hidden', 'true');
  button.prepend(img);
  button.classList.add('has-tool-ico');
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// Схована за станом профілю картка (ВЛАСН без власних таблиць). Окремий клас, а не ew-module-off:
// той означає «модуль вимкнено в профілі», а «Колонки» й радар ховають обидва (launcher-hud.css).
const START_HIDDEN = 'ew-start-hidden';
/** Картку видно на стартовому екрані: її не вимкнено в профілі й не сховано за станом профілю. */
const shownOnStart = button => Boolean(button) && !button.classList.contains('ew-module-off') && !button.classList.contains(START_HIDDEN);

if (view) {
  const profiles = () => window.EWProfiles || null;
  let customKnown = false;
  let customCount = 0;
  let customProfile; // активний профіль з останньої ew-profiles-changed: для іншого лічильник ще невідомий
  let customSeq = 0; // відповідь застарілого читання не перезаписує новішу
  let startShownKey = null; // які картки видно на стартовому екрані (syncStartCards): зміна — новий масштаб
  let lockedId = '';
  let hoverId = '';
  let frame = 0;
  let toastTimer = 0;
  const stars = [];
  let canvasW = 0;
  let canvasH = 0;
  let canvasRatio = 0;

  if (!document.documentElement.dataset.motion) {
    document.documentElement.dataset.motion = reducedQuery?.matches ? 'off' : 'full';
  }

  const space = el('div', 'hud-space');
  space.innerHTML = MAP_SVG;
  space.setAttribute('aria-hidden', 'true');
  const canvas = el('canvas', '');
  canvas.id = 'beam-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const scan = el('div', 'hud-scan');
  scan.setAttribute('aria-hidden', 'true');
  const corners = el('div', 'hud-corners');
  corners.setAttribute('aria-hidden', 'true');
  for (const name of ['tl', 'tr', 'bl', 'br']) corners.append(el('span', name));

  const top = el('header', 'hud-top');
  const topLeft = el('div', 'hud-top-left');
  const status = el('span', 'hud-status');
  status.append(el('i'), document.createTextNode('ОФЛАЙН · ДАНІ ЛИШЕ НА ЦЬОМУ ПК'));
  topLeft.append(status);
  const tools = view.querySelector('.ew-start-tools');
  if (tools) topLeft.append(tools);
  const topRight = el('div', 'hud-top-right');
  const replay = el('button', 'hud-chip', '▶ Повторити інтро');
  replay.type = 'button';
  const motionBtn = el('button', 'hud-chip', '');
  motionBtn.type = 'button';
  topRight.append(replay, motionBtn);
  top.append(topLeft, topRight);

  const box = view.querySelector('.start-box');
  const orbital = el('div', 'orbital');
  const leftCol = el('div', 'orb-col left');
  const rightCol = el('div', 'orb-col right');
  const center = el('div', 'orb-center');
  const radar = el('div', 'hud-radar');
  radar.innerHTML = '<div class="ring ring-outer"></div><div class="ring ring-ticks"></div><div class="ring ring-mid"></div><div class="ring ring-sweep"></div><div class="ring ring-cone" hidden></div><div class="ring ring-inner"></div>';
  const core = el('div', 'hud-core');
  const mark = document.createElement('img');
  mark.className = 'hud-mark hud-mark-ew';
  mark.src = EW_MARK_SRC;
  mark.alt = '';
  mark.setAttribute('aria-hidden', 'true');
  mark.draggable = false;
  // Напис easyWAR у стилі логотипа: жирний курсив, «WAR» помаранчевим. textContent лишається «easyWAR».
  const wordmark = el('b', 'hud-wordmark');
  wordmark.append(el('span', 'hud-wordmark-easy', 'easy'), el('strong', 'hud-wordmark-war', 'WAR'));
  core.append(mark, wordmark, el('span', '', 'Обери свій рід військ'));
  radar.append(core);
  const radarScope = createRadarScope(radar, radar.querySelector('.ring-sweep'));
  const readout = el('p', 'hud-readout', readoutText(null, 0));
  center.append(radar, readout);
  orbital.append(leftCol, center, rightCol);
  box?.prepend(orbital);

  // Поліровка карток: паралакс за мишею (нахил до ±5°, емблема зсувається назустріч) і
  // світіння краю там, де курсор. Лише для миші й лише з увімкненою анімацією; записи в стиль
  // не частіше одного разу за кадр.
  const finePointer = typeof window.matchMedia === 'function' ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;
  const tiltResets = [];
  function bindTilt(button) {
    let pending = null;
    let raf = 0;
    const apply = () => {
      raf = 0;
      if (!pending) return;
      const t = pending;
      pending = null;
      button.style.setProperty('--rx', `${t.rx}deg`);
      button.style.setProperty('--ry', `${t.ry}deg`);
      button.style.setProperty('--px', String(t.px));
      button.style.setProperty('--py', String(t.py));
      button.style.setProperty('--mx', `${t.mx}%`);
      button.style.setProperty('--my', `${t.my}%`);
    };
    const reset = () => {
      pending = null;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      button.classList.remove('is-tilting');
      for (const name of ['--rx', '--ry', '--px', '--py']) button.style.removeProperty(name);
    };
    button.addEventListener('pointermove', (event) => {
      // Анімацію вимкнули, поки курсор на картці: прибираємо застиглий нахил.
      if (event.pointerType !== 'mouse' || motionOff() || (finePointer && !finePointer.matches)) {
        if (button.classList.contains('is-tilting')) reset();
        return;
      }
      pending = cardTilt(button.getBoundingClientRect(), event.clientX, event.clientY);
      button.classList.add('is-tilting');
      if (!raf) raf = requestAnimationFrame(apply);
    });
    button.addEventListener('pointerleave', reset);
    tiltResets.push(reset);
  }

  const backs = new Map();
  // Сховану картку (ССО) не переносимо в колонки радара: кнопка лишається в схованій сітці
  // .branch-cards, тож її немає ні на екрані, ні в порядку Tab, ні серед цілей радара.
  // ВЛАСН (REVEAL_CARDS) переноситься останньою праворуч, а видно її лише за станом профілю (syncStartCards).
  for (const card of [...START_CARDS, ...REVEAL_CARDS]) {
    const button = card.id === 'pvk' || card.id === 'dshv'
      ? view.querySelector(`[aria-controls="${card.id}-tile"]`)
      : view.querySelector(`.branch-card[data-branch="${card.id}"]`);
    if (!button) continue;
    backs.set(card.id, button);
    button.classList.add('orb-card');
    button.dataset.hud = card.id;
    button.style.setProperty('--accent', card.accent);
    const icon = el('span', 'hud-ico');
    icon.append(emblemImg(card.id));
    button.prepend(artLayer(card.id), icon);
    const meta = el('span', 'hud-meta');
    meta.append(el('span', 'hud-code', card.code), el('span', 'hud-state'));
    const bar = el('span', 'hud-bar');
    bar.append(el('i'));
    bar.setAttribute('aria-hidden', 'true');
    button.append(meta, bar, el('span', 'hud-file'));
    (card.side === 'left' ? leftCol : rightCol).append(button);
    button.addEventListener('pointerenter', () => { hoverId = card.id; aim(); });
    button.addEventListener('pointerleave', () => { if (hoverId === card.id) { hoverId = ''; aim(); } });
    // Світіння краю за курсором; сама рамка лишається від картки.
    const edge = el('span', 'hud-edge');
    edge.setAttribute('aria-hidden', 'true');
    button.append(edge);
    bindTilt(button);
  }
  const tray = el('div', 'hud-launch-tray');
  tray.hidden = true;
  for (const id of [...START_CARDS.filter(card => !card.soon).map(card => card.id), 'map']) {
    const button = el('button', '', 'Відкрити');
    button.type = 'button';
    button.dataset.hudLaunch = id;
    button.addEventListener('click', () => window.EW_LAUNCHER?.openBranch(id));
    tray.append(button);
  }

  const dock = el('footer', 'hud-dock');
  const dockLeft = el('div', 'hud-dock-side');
  const scope = el('canvas', 'hud-scope');
  scope.width = 110;
  scope.height = 26;
  scope.setAttribute('aria-hidden', 'true');
  dockLeft.append(scope);
  const clock = el('div', 'hud-clock');
  const clockTime = el('b');
  const clockDate = el('span');
  clock.append(clockTime, clockDate);
  const dockRight = el('div', 'hud-dock-side');
  const dev = view.querySelector('.dev-banner');
  if (dev) {
    const link = el('button', 'hud-chip', 'Зв’язок');
    link.type = 'button';
    link.title = dev.title || 'Написати розробнику';
    link.addEventListener('click', () => dev.click());
    dockRight.append(link);
  }
  const kombat = document.querySelector('.ew-assistant-launcher');
  if (kombat) {
    const button = el('button', 'hud-kombat', '◈ КОМБАТ AI');
    button.type = 'button';
    button.addEventListener('click', () => {
      if (kombat.hidden) toast('КОМБАТ вимкнено: увімкніть помічника в Профілях.');
      else kombat.click();
    });
    dockRight.append(button);
  }
  dock.append(dockLeft, clock, dockRight);

  const mapBtn = el('button', 'hud-chip', '3D-карта');
  mapBtn.type = 'button';
  mapBtn.title = 'Офлайн 3D-карта рельєфу України';
  mapBtn.addEventListener('click', () => window.EW_LAUNCHER?.openBranch('map'));

  const workspaceBtn = [...(tools?.querySelectorAll('button') || [])].find(button => button.textContent.trim() === 'Робоче середовище');
  const wikiBtn = tools?.querySelector('[data-ew-tour="wiki"]');
  toolIcon(workspaceBtn, 'workspace');
  toolIcon(wikiBtn, 'easywiki');
  toolIcon(mapBtn, 'map3d');
  const order = [
    workspaceBtn,
    wikiBtn,
    document.querySelector('.ew-profile-open'),
    document.querySelector('.ew-signal-open'),
    mapBtn,
    document.querySelector('.ew-backup-open'),
    document.querySelector('.ew-header-update'),
  ].filter(Boolean);
  if (tools) for (const node of order) tools.append(node);
  else topLeft.append(mapBtn);

  const back = el('div', 'hud-lock-back');
  back.hidden = true;
  const panel = el('section', 'hud-lock');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  const head = el('div', 'hud-lock-head');
  const headIcon = el('span', 'hud-ico');
  const headText = el('div');
  const headCode = el('span', 'hud-code');
  const headName = el('h3');
  headText.append(headCode, headName);
  const closeBtn = el('button', 'hud-lock-x', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Закрити');
  head.append(headIcon, headText, closeBtn);
  const desc = el('p', 'hud-lock-desc');
  const lines = el('div', 'hud-lock-status');
  const actions = el('div', 'hud-lock-actions');
  const openBtn = el('button', 'hud-open');
  openBtn.type = 'button';
  const bindBtn = el('button', 'hud-bind');
  bindBtn.type = 'button';
  bindBtn.hidden = true;
  const ownBtn = el('button', 'hud-bind', 'Наші втрати…');
  ownBtn.type = 'button';
  ownBtn.hidden = true;
  const phoneBtn = el('button', 'hud-bind', 'Файл для телефона (.html)');
  phoneBtn.type = 'button';
  phoneBtn.hidden = true;
  const embedLabel = el('label', 'ct-embed');
  const embedBox = document.createElement('input');
  embedBox.type = 'checkbox';
  embedLabel.hidden = true;
  embedLabel.append(embedBox, el('span', '', 'Вбудувати таблицю у файл'));
  const note = el('p', 'ct-note');
  note.hidden = true;
  actions.append(openBtn, bindBtn, ownBtn, phoneBtn, embedLabel, note);
  panel.append(head, desc, lines, actions);
  const toastEl = el('div', 'hud-toast');
  toastEl.hidden = true;
  toastEl.setAttribute('role', 'status');

  view.prepend(space, canvas, scan, corners);
  view.append(dock, tray, back, panel, toastEl);
  if (box) view.insertBefore(top, box);
  else view.prepend(top);

  function profileState(slot) {
    const api = profiles();
    if (!api || !slot) return { profileApi: Boolean(api), profileOpen: false, fileName: '' };
    if (typeof api.tableState === 'function') {
      const table = api.tableState(slot);
      return { profileApi: true, profileOpen: Boolean(table?.profileOpen), fileName: table?.fileName || '' };
    }
    const fileName = typeof api.boundName === 'function' ? api.boundName(slot) : '';
    return { profileApi: true, profileOpen: Boolean(fileName), fileName: fileName || '' };
  }

  /** Останній показаний стан кожної картки: з нього радар бере силу відлуння цілі. */
  const tones = new Map();

  function stateFor(card) {
    return { ...profileState(card.slot), customKnown, customCount };
  }

  function paintCard(button, card) {
    const status = cardStatus(card, stateFor(card));
    // Невідомий список власних модулів не видаємо за модуль із таблицями: тьмяна порожниста ціль.
    tones.set(card.id, card.id === 'custom' && !customKnown ? 'unknown' : status.tone);
    const stateNode = button.querySelector('.hud-state');
    const file = button.querySelector('.hud-file');
    const bar = button.querySelector('.hud-bar');
    if (stateNode) { stateNode.textContent = status.label; stateNode.dataset.tone = status.tone; }
    if (file) { file.textContent = status.file; file.dataset.tone = status.tone; file.title = status.file; }
    if (bar) bar.dataset.fill = status.fill;
  }

  /**
   * ВЛАСН (REVEAL_CARDS) видно лише за customCardShown; схована картка випадає з екрана (CSS),
   * з порядку Tab (inert) і з цілей радара (radarTargets). «Колонки» читають той самий клас.
   * Захоплену чи наведену картку, яку щойно сховано (ВЛАСН або модуль, вимкнений у профілі), відпускаємо.
   * Змінився набір видимих карток — колонка стала вищою чи нижчою: index.html (fitStart) має
   * переміряти масштаб стартового екрана, тож шлемо resize, як і перемикач «Радар / Колонки».
   */
  function syncStartCards() {
    const othersShown = START_CARDS.filter(card => shownOnStart(backs.get(card.id))).length;
    for (const card of REVEAL_CARDS) {
      const button = backs.get(card.id);
      if (!button) continue;
      const show = customCardShown({ customKnown, customCount }, othersShown);
      if (button.classList.contains(START_HIDDEN) === !show) continue;
      button.classList.toggle(START_HIDDEN, !show);
      button.inert = !show;
      if (!show) button.style.removeProperty('--ping');
    }
    if (lockedId && backs.has(lockedId) && !shownOnStart(backs.get(lockedId))) release();
    if (hoverId && !shownOnStart(backs.get(hoverId))) hoverId = '';
    const shownKey = [...backs].filter(([, button]) => shownOnStart(button)).map(([id]) => id).join(' ');
    if (startShownKey !== null && shownKey !== startShownKey) requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    startShownKey = shownKey;
  }

  function refresh() {
    for (const [id, button] of backs) paintCard(button, hudCard(id));
    syncStartCards();
    if (lockedId) fillPanel(lockedId);
    schedule(); // без руху радар малюється лише на запит: нові стани карток мають потрапити на нього
  }

  function toast(text) {
    toastEl.hidden = false;
    toastEl.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2400);
  }

  function tileOf(id) {
    return document.getElementById(id === 'pvk' ? 'pvk-tile' : 'dshv-tile');
  }

  function syncPhone(id) {
    const card = hudCard(id);
    const tile = card?.phone ? tileOf(id) : null;
    phoneBtn.hidden = !tile;
    embedLabel.hidden = !tile;
    note.hidden = true;
    if (!tile) return;
    const realEmbed = tile.querySelector('[data-role="embed"]');
    const realNote = tile.querySelector('[data-role="note"]');
    if (realEmbed) {
      embedBox.disabled = realEmbed.disabled;
      embedBox.checked = realEmbed.checked && !realEmbed.disabled;
    }
    if (realNote) {
      note.hidden = realNote.hidden;
      note.textContent = realNote.textContent;
      note.dataset.kind = realNote.dataset.kind || '';
    }
  }

  function fillPanel(id) {
    const card = hudCard(id);
    const button = backs.get(id);
    if (!card || !button) return;
    panel.style.setProperty('--accent', card.accent);
    panel.dataset.for = id;
    panel.setAttribute('aria-label', button.querySelector('h3')?.textContent || card.code);
    headIcon.replaceChildren(emblemImg(id));
    headCode.textContent = card.code;
    headName.textContent = button.querySelector('h3')?.textContent || card.code;
    desc.textContent = card.description;
    lines.replaceChildren();
    const main = stateFor(card);
    const losses = card.losses ? profileState(`${card.slot}_losses`) : null;
    for (const line of lockLines(card, main, losses)) {
      const row = el('p', '', line.text);
      row.dataset.tone = line.tone;
      lines.append(row);
    }
    openBtn.textContent = `Відкрити дашборд ${card.code} →`;
    const canBind = Boolean(card.slot && profiles()?.bind);
    bindBtn.hidden = !canBind;
    bindBtn.textContent = bindLabel(main.fileName);
    ownBtn.hidden = !(card.losses && profiles()?.bind);
    syncPhone(id);
  }

  function release() {
    lockedId = '';
    view.classList.remove('hud-locked');
    panel.hidden = true;
    back.hidden = true;
    for (const button of backs.values()) {
      button.classList.remove('is-locked');
      if (button.hasAttribute('aria-expanded')) button.setAttribute('aria-expanded', 'false');
    }
    aim();
  }

  function lock(id) {
    const card = hudCard(id);
    if (!card) return;
    if (backs.has(id) && !shownOnStart(backs.get(id))) return; // сховану картку панель не відкриває
    if (card.soon) {
      toast('Модуль ССО перебуває у розробці');
      return;
    }
    if (lockedId === id) { release(); return; }
    lockedId = id;
    view.classList.add('hud-locked');
    for (const [key, button] of backs) {
      const on = key === id;
      button.classList.toggle('is-locked', on);
      if (button.hasAttribute('aria-expanded')) button.setAttribute('aria-expanded', String(on));
    }
    fillPanel(id);
    panel.hidden = false;
    back.hidden = false;
    openBtn.focus();
    aim();
  }

  function targetId() { return lockedId || hoverId; }

  function aim() {
    const id = targetId();
    const card = hudCard(id);
    const button = id ? backs.get(id) : null;
    const cone = radar.querySelector('.ring-cone');
    if (!shownOnStart(button)) {
      radar.classList.remove('is-aimed');
      readout.classList.remove('is-aimed');
      readout.textContent = readoutText(null);
      if (cone) cone.hidden = true;
      schedule();
      return;
    }
    const radarRect = radar.getBoundingClientRect();
    const from = { x: radarRect.left + radarRect.width / 2, y: radarRect.top + radarRect.height / 2 };
    const edge = cardEdgePoint(button.getBoundingClientRect(), card.side);
    const azimuth = azimuthDeg(from, edge);
    radar.classList.add('is-aimed');
    radar.style.setProperty('--accent', card.accent);
    radar.style.setProperty('--az', `${azimuth}deg`);
    readout.classList.add('is-aimed');
    readout.style.setProperty('--accent', card.accent);
    readout.textContent = readoutText(card);
    if (cone) cone.hidden = false;
    schedule();
  }

  function resizeCanvas() {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ctx = canvas.getContext('2d');
    if (ctx && (width !== canvasW || height !== canvasH || ratio !== canvasRatio)) {
      canvasW = width;
      canvasH = height;
      canvasRatio = ratio;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    if (stars.length !== 42) {
      stars.length = 0;
      for (let i = 0; i < 42; i += 1) {
        stars.push({
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 0.16,
          vy: (Math.random() - 0.5) * 0.16,
        });
      }
    }
    return { ctx, width, height };
  }

  function radarTargets() {
    const list = [];
    for (const card of HUD_CARDS) {
      const button = backs.get(card.id);
      if (shownOnStart(button)) list.push({ button, accent: card.accent, ...echoForTone(tones.get(card.id)) });
    }
    return list;
  }

  function draw(time) {
    const { ctx, width, height } = resizeCanvas();
    if (!ctx) return;
    const moving = !motionOff();
    ctx.clearRect(0, 0, width, height);
    if (moving) {
      for (const star of stars) {
        star.x = (star.x + star.vx + width) % width;
        star.y = (star.y + star.vy + height) % height;
      }
    }
    ctx.fillStyle = 'rgba(56,189,248,.35)';
    for (const star of stars) {
      ctx.beginPath();
      ctx.arc(star.x, star.y, 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = 1;
    for (let i = 0; i < stars.length; i += 1) {
      for (let j = i + 1; j < stars.length; j += 1) {
        const dx = stars[i].x - stars[j].x;
        const dy = stars[i].y - stars[j].y;
        const dist = Math.hypot(dx, dy);
        if (dist >= 150) continue;
        ctx.strokeStyle = `rgba(56,189,248,${((1 - dist / 150) * 0.1).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(stars[i].x, stars[i].y);
        ctx.lineTo(stars[j].x, stars[j].y);
        ctx.stroke();
      }
    }
    const id = targetId();
    const card = hudCard(id);
    const button = id ? backs.get(id) : null;
    if (card && shownOnStart(button)) {
      const radarRect = radar.getBoundingClientRect();
      const from = { x: radarRect.left + radarRect.width / 2, y: radarRect.top + radarRect.height / 2 };
      const to = cardEdgePoint(button.getBoundingClientRect(), card.side);
      const intensity = lockedId === id ? 1 : 0.65;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      ctx.save();
      ctx.strokeStyle = card.accent;
      ctx.shadowColor = card.accent;
      ctx.shadowBlur = 22;
      ctx.globalAlpha = 0.22 * intensity;
      ctx.lineWidth = intensity >= 1 ? 12 : 7;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      if (moving) {
        const nx = -dy / len;
        const ny = dx / len;
        ctx.fillStyle = '#fff';
        for (let i = 0; i < 18; i += 1) {
          const t = ((time / 900) + i / 18) % 1;
          const spread = Math.sin(t * Math.PI * 2 + i) * 7;
          ctx.globalAlpha = 0.35 + 0.5 * (1 - Math.abs(t - 0.5));
          ctx.beginPath();
          ctx.arc(from.x + dx * t + nx * spread, from.y + dy * t + ny * spread, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
    const scopeCtx = scope.getContext('2d');
    if (scopeCtx) {
      scopeCtx.clearRect(0, 0, scope.width, scope.height);
      scopeCtx.strokeStyle = card?.accent || '#38bdf8';
      scopeCtx.lineWidth = 1.4;
      scopeCtx.beginPath();
      const amp = lockedId ? 9 : 4;
      for (let x = 0; x <= scope.width; x += 1) {
        const y = scope.height / 2 + Math.sin(x * 0.18 + (moving ? time / 180 : 1)) * amp;
        if (x === 0) scopeCtx.moveTo(x, y);
        else scopeCtx.lineTo(x, y);
      }
      scopeCtx.stroke();
    }
    // Після читань геометрії вище: запис --ping і класів не змушує браузер перераховувати стилі посеред кадру.
    radarScope.frame(time, moving, radarTargets());
  }

  function tick(time) {
    frame = 0;
    if (document.hidden || document.body.dataset.activeBranch) { radarScope.quiet(); return; }
    draw(time);
    schedule();
  }

  function schedule() {
    if (document.hidden || document.body.dataset.activeBranch) return;
    if (motionOff()) { draw(0); return; }
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function boot() {
    if (motionOff()) return;
    document.body.classList.remove('is-booting');
    void document.body.offsetWidth;
    document.body.classList.add('is-booting');
    clearTimeout(boot.timer);
    boot.timer = setTimeout(() => document.body.classList.remove('is-booting'), 1100);
  }

  function syncMotionLabel() {
    if (motionOff()) tiltResets.forEach((reset) => reset());
    motionBtn.textContent = motionOff() ? 'Анімація: вимк.' : 'Анімація: увімк.';
    motionBtn.setAttribute('aria-pressed', String(!motionOff()));
  }

  replay.addEventListener('click', boot);
  motionBtn.addEventListener('click', () => {
    motionBtn.dataset.user = '1';
    document.documentElement.dataset.motion = motionOff() ? 'full' : 'off';
    syncMotionLabel();
    schedule();
  });

  openBtn.addEventListener('click', () => {
    const id = lockedId;
    release();
    window.EW_LAUNCHER?.openBranch(id);
  });
  bindBtn.addEventListener('click', () => {
    const card = hudCard(lockedId);
    if (card?.slot) profiles()?.bind(card.slot);
  });
  ownBtn.addEventListener('click', () => {
    const card = hudCard(lockedId);
    if (card?.losses) profiles()?.bind(`${card.slot}_losses`);
  });
  phoneBtn.addEventListener('click', () => tileOf(lockedId)?.querySelector('[data-act="phone"]')?.click());
  embedBox.addEventListener('change', () => {
    const real = tileOf(lockedId)?.querySelector('[data-role="embed"]');
    if (!real || real.disabled) { embedBox.checked = false; return; }
    real.checked = embedBox.checked;
    real.dispatchEvent(new Event('change', { bubbles: true }));
    syncPhone(lockedId);
  });
  closeBtn.addEventListener('click', release);
  back.addEventListener('click', release);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && lockedId) release();
  });

  view.addEventListener('click', event => {
    const cmd = event.target.closest?.('[data-cmd-card]');
    if (!cmd || !view.contains(cmd)) return;
    event.preventDefault();
    event.stopPropagation();
    lock(cardIdFromButton(cmd));
  }, true);

  // Подвійне клацання відкриває модуль одразу, без панелі (як було до HUD).
  view.addEventListener('dblclick', event => {
    const button = event.target.closest?.('[data-hud]');
    if (!button || !view.contains(button)) return;
    const card = hudCard(button.dataset.hud);
    if (!card || card.soon || !shownOnStart(button)) return;
    event.preventDefault();
    release();
    window.EW_LAUNCHER?.openBranch(card.id);
  });

  window.EW_HUD = {
    onBranchCard(button) {
      const id = button?.dataset?.branch || '';
      if (id === 'map') { window.EW_LAUNCHER?.openBranch('map'); return; }
      if (id === 'sso') { toast('Модуль ССО перебуває у розробці'); return; }
      lock(id);
    },
  };

  function tickClock() {
    const text = clockText(new Date());
    clockTime.textContent = text.time;
    clockDate.textContent = text.date;
  }
  tickClock();
  setInterval(tickClock, 1000);

  window.addEventListener('ew-profiles-changed', (event) => {
    // Інший профіль: лічильник попереднього не показуємо, доки не прочитано свій (ВЛАСН ховається).
    const profileId = event?.detail?.activeProfileId ?? null;
    if (customProfile !== undefined && profileId !== customProfile) { customKnown = false; customCount = 0; }
    customProfile = profileId;
    refresh();
    void loadCustom();
  });
  // Таблиці «Власного модуля» створюють і видаляють у самому модулі, а ew-profiles-changed тоді не
  // надходить: лічильник перечитуємо, щойно користувач повертається на стартовий екран
  // (showBranches в index.html знімає data-active-branch з body).
  let shownBranch = document.body.dataset.activeBranch || '';
  new MutationObserver(() => {
    const branch = document.body.dataset.activeBranch || '';
    if (shownBranch && !branch) void loadCustom();
    shownBranch = branch;
  }).observe(document.body, { attributes: true, attributeFilter: ['data-active-branch'] });
  const CHECKLIST_MIN_OPEN = 120;
  function placeChecklist() {
    const gap = 12;
    const dockTop = dock.getBoundingClientRect().top;
    const bottom = Math.round(window.innerHeight - dockTop + gap);
    const help = document.querySelector('.ew-onb-help');
    if (help) help.style.bottom = `${bottom}px`;
    toastEl.style.bottom = `${bottom}px`; // над нижньою панеллю, не поверх годинника
    const check = document.getElementById('ew-checklist');
    if (!check) return;
    if (!check.dataset.hudShowBound) {
      // Поки чекліст сховано (відкрито довідники чи робоче середовище), його висоти нульові:
      // переміряємо, щойно він знову з'явиться.
      check.dataset.hudShowBound = '1';
      new MutationObserver(() => { if (!check.hidden) placeChecklist(); })
        .observe(check, { attributes: true, attributeFilter: ['hidden'] });
    }
    if (check.hidden || check.offsetHeight === 0) return;
    check.style.bottom = `${bottom}px`;
    // Остання видима ліва картка (АА): схована (вимкнена в профілі) має нульову рамку.
    const last = [...leftCol.children].filter(shownOnStart).at(-1);
    const limitTop = last ? last.getBoundingClientRect().bottom + gap : gap;
    const available = Math.floor(dockTop - gap - limitTop);
    // На низьких екранах (1024×768, 1280×720) список не влазить під картки: згортаємо до
    // заголовка «З чого почати N/5», доки користувач сам не розгорне його.
    const ol = check.querySelector('ol');
    const head = check.querySelector('.ew-check-head');
    if (ol && head && !head.dataset.hudFoldBound) {
      head.dataset.hudFoldBound = '1';
      head.addEventListener('click', () => { check.dataset.hudFold = 'user'; });
    }
    // Розгорнутий список показуємо, лише коли він влазить повністю: обрізаний посеред рядка
    // пункт виглядає зламаним. Природну висоту міряємо з тимчасово показаним списком.
    let need = CHECKLIST_MIN_OPEN;
    if (ol) {
      const wasHidden = ol.hidden;
      ol.hidden = false;
      // Список прокручується всередині чекліста, тож бракує рівно ol.scrollHeight − ol.clientHeight.
      need = Math.max(need, Math.ceil(check.offsetHeight + ol.scrollHeight - ol.clientHeight));
      ol.hidden = wasHidden;
    }
    const tight = available < need;
    if (ol && head && check.dataset.hudFold !== 'user') {
      if (tight && !ol.hidden) {
        ol.hidden = true;
        head.setAttribute('aria-expanded', 'false');
        check.dataset.hudFold = 'auto';
      } else if (!tight && check.dataset.hudFold === 'auto') {
        ol.hidden = false;
        head.setAttribute('aria-expanded', 'true');
        delete check.dataset.hudFold;
      }
    }
    // Немає місця навіть для згорнутого заголовка (складена розкладка): чекліст і
    // «Ознайомлення» сідають у нижню панель обабіч годинника, замість хвилі.
    const inDock = available < 50;
    view.classList.toggle('hud-check-docked', inDock);
    const dockRect = dock.getBoundingClientRect();
    if (inDock) {
      const lift = Math.round(window.innerHeight - dockRect.bottom + (dockRect.height - check.offsetHeight) / 2);
      check.style.bottom = `${Math.max(0, lift)}px`;
      check.style.left = `${Math.round(dockRect.left + 14)}px`;
      if (help) {
        const anchor = dockRight.firstElementChild;
        const right = anchor ? window.innerWidth - anchor.getBoundingClientRect().left + 12 : window.innerWidth - dockRect.right + 14;
        help.style.bottom = `${Math.max(0, Math.round(window.innerHeight - dockRect.bottom + (dockRect.height - help.offsetHeight) / 2))}px`;
        help.style.right = `${Math.round(right)}px`;
      }
    } else {
      check.style.left = '';
      if (help) help.style.right = '';
    }
    const max = inDock ? Math.max(44, Math.floor(dockRect.bottom - 80)) : Math.max(44, available);
    check.style.maxHeight = `${max}px`;
    check.style.setProperty('--hud-check-max', `${max}px`);
  }

  window.addEventListener('resize', () => { aim(); placeChecklist(); });
  // Межу чекліста міряємо по рамці останньої видимої лівої картки (АА: ліворуч три картки авіації),
  // а 3D-нахил колонок (transition .5s) і вступна анімація змінюють цю рамку вже після першого виміру:
  // перераховуємо, коли вони закінчились і коли колонка змінила розмір, інакше список налазить на картку.
  leftCol.addEventListener('transitionend', (event) => {
    if (event.target === leftCol && event.propertyName === 'transform') placeChecklist();
  });
  view.addEventListener('animationend', () => placeChecklist());
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => placeChecklist()).observe(leftCol);
  document.addEventListener('visibilitychange', schedule);
  reducedQuery?.addEventListener?.('change', () => {
    if (!motionBtn.dataset.user) document.documentElement.dataset.motion = reducedQuery.matches ? 'off' : 'full';
    syncMotionLabel();
    schedule();
  });
  for (const id of ['pvk', 'dshv']) {
    const tile = document.getElementById(`${id}-tile`);
    if (!tile) continue;
    new MutationObserver(() => { if (lockedId === id) syncPhone(id); }).observe(tile, {
      subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'data-kind'],
    });
  }

  async function loadCustom() {
    const seq = ++customSeq;
    if (typeof window.__TAURI_INTERNALS__?.invoke !== 'function') { customKnown = false; refresh(); return; }
    let known = false;
    let count = 0;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const list = await invoke('list_dashboard_modules', { branch: 'custom' });
      count = Array.isArray(list) ? list.length : 0;
      known = true;
    } catch { known = false; }
    if (seq !== customSeq) return; // поки чекали, профіль змінився: діє новіше читання
    customKnown = known;
    customCount = known ? count : 0;
    refresh();
  }

  syncMotionLabel();
  refresh();
  boot();
  resizeCanvas();
  schedule();
  void loadCustom();
  view.classList.add('hud-ready');
  placeChecklist();
  requestAnimationFrame(placeChecklist);
  window.dispatchEvent(new Event('resize'));
}
