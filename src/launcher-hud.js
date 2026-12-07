// Оболонка стартового екрана навколо «Колонок» (launcher-columns.js): верхня смуга з інструментами,
// «Повторити інтро» й перемикачем анімації, зоряний фон і кутові мітки, нижня смуга (хвиля, годинник,
// «Зв’язок», КОМБАТ), панель захоплення картки й підказки. Радар прибрано (рішення власника 07.12.2026).
// Панель лише викликає вже наявні дії лаунчера: openBranch, прив’язку профілю, файл для телефона.
import { clockText } from './start-tech-core.js';
import { createModal, trapTab } from './launcher-focus-core.js';
import { START_CARDS, bindLabel, hudCard, lockLines } from './launcher-hud-core.js';
import { startState } from './launcher-start-state.js';

const view = document.getElementById('view-start');
const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function motionOff() {
  return document.documentElement.dataset.motion === 'off';
}

// Значки кнопок верхньої смуги (плитки власника, 96×96 webp, src/brand-art/tool-icons).
// Шляхи лише через new URL(..., import.meta.url): так Vite кладе файли у dist/assets.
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

if (view) {
  const profiles = () => window.EWProfiles || null;
  // Стан карток (профіль, таблиці, лічильник ВЛАСН) — спільний з «Колонками» (launcher-start-state.js).
  const startCards = startState();
  let lockedId = '';
  let frame = 0;
  let toastTimer = 0;
  const stars = [];
  let canvasW = 0;
  let canvasH = 0;
  let canvasRatio = 0;

  if (!document.documentElement.dataset.motion) {
    document.documentElement.dataset.motion = reducedQuery?.matches ? 'off' : 'full';
  }

  const canvas = el('canvas', '');
  canvas.id = 'beam-canvas';
  canvas.setAttribute('aria-hidden', 'true');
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

  // Прихований ряд запуску: КОМБАТ (assistant-ui.js) відкриває модуль кнопкою [data-hud-launch=id].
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

  // Панель захоплення картки: опис, стан таблиць, «Відкрити дашборд», прив’язка, файл для телефона.
  // Шапка — лише текст (скорочення й назва), без емблем.
  const back = el('div', 'hud-lock-back');
  back.hidden = true;
  const panel = el('section', 'hud-lock');
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  const head = el('div', 'hud-lock-head');
  const headText = el('div');
  const headCode = el('span', 'hud-code');
  const headName = el('h3');
  headText.append(headCode, headName);
  const closeBtn = el('button', 'hud-lock-x', '×');
  closeBtn.type = 'button';
  closeBtn.setAttribute('aria-label', 'Закрити');
  head.append(headText, closeBtn);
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
  // Показ і схов панелі разом із тлом, куди повернути фокус і Tab по колу — launcher-focus-core.js (є тести).
  const modal = createModal({ panel, back, doc: document });

  view.prepend(canvas, corners);
  view.append(dock, tray, back, panel, toastEl);
  if (box) view.insertBefore(top, box);
  else view.prepend(top);
  // Смуги вже на місці: їхні стилі (кнопки інструментів, схов старих дублів) діють і тоді, коли «Колонки» не
  // намалювались (hud-failed), тому вони прив'язані до hud-shell, а не до hud-ready.
  view.classList.add('hud-shell');

  const profileState = slot => startCards.table(slot);

  function stateFor(card) {
    const custom = startCards.custom();
    return { ...profileState(card.slot), customKnown: custom.known, customCount: custom.count };
  }

  // Перша колонка, яку модель лишає видимою: DOM колонок оновлюється на кадр пізніше за модель.
  function firstShownColumn() {
    const card = startCards.cards().find(item => item.shown);
    return card ? view.querySelector(`.ew-col[data-col="${card.id}"]`) : null;
  }

  // Запасні картки (hud-failed) показують ВЛАСН лише тоді, коли її показала б і модель (launcher-hud.css).
  function markCustom() {
    view.toggleAttribute('data-custom-shown', Boolean(startCards.card('custom')?.shown));
  }

  function refresh() {
    // Картку, панель якої відкрито, щойно сховано (профіль вимкнув модуль, ВЛАСН без таблиць): панель закриваємо,
    // а фокус, якщо він був у панелі, ставимо на першу видиму колонку, не на body.
    if (lockedId && !startCards.card(lockedId)?.shown) release({ restoreFocus: false, fallback: firstShownColumn });
    else if (lockedId) fillPanel(lockedId);
    markCustom();
    // Спільний стан сповіщає й після повернення з модуля (зник data-active-branch): тоді фон знову рухається.
    schedule();
  }

  function toast(text) {
    toastEl.hidden = false;
    toastEl.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2400);
  }

  // Підказка — над нижньою смугою, не поверх годинника.
  function placeToast() {
    const dockTop = dock.getBoundingClientRect().top;
    if (dockTop > 0) toastEl.style.bottom = `${Math.round(window.innerHeight - dockTop + 12)}px`;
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
    if (!card) return;
    panel.style.setProperty('--accent', card.accent);
    panel.dataset.for = id;
    panel.setAttribute('aria-label', card.name);
    headCode.textContent = card.code;
    headName.textContent = card.name;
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

  /** Закриває панель і тло; без параметрів фокус повертається туди, звідки панель відкрили (колонка). */
  function release(options) {
    if (!lockedId) return;
    lockedId = '';
    modal.hide(options);
  }

  function lock(id, opener = null) {
    const card = hudCard(id);
    if (!card) return;
    if (card.soon) {
      toast(`Модуль ${card.code} перебуває у розробці`);
      return;
    }
    if (!startCards.card(id)?.shown) return; // сховану картку (профіль, ВЛАСН без таблиць) панель не відкриває
    lockedId = id;
    fillPanel(id);
    modal.show(opener);
    openBtn.focus();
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

  // Зоряний фон із тонкими лініями між близькими точками й хвиля в нижній смузі.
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
    const scopeCtx = scope.getContext('2d');
    if (scopeCtx) {
      scopeCtx.clearRect(0, 0, scope.width, scope.height);
      scopeCtx.strokeStyle = hudCard(lockedId)?.accent || '#38bdf8';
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
  }

  function tick(time) {
    frame = 0;
    if (document.hidden || document.body.dataset.activeBranch) return;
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
    motionBtn.textContent = motionOff() ? 'Анімація: вимк.' : 'Анімація: увімк.';
    motionBtn.setAttribute('aria-pressed', String(!motionOff()));
  }

  // Підйом смуг — це анімація: коли її вимкнено, кнопка пояснює, чому нічого не відбувається.
  replay.addEventListener('click', () => {
    if (motionOff()) toast('Інтро не грає, поки анімацію вимкнено: увімкніть її кнопкою «Анімація».');
    else boot();
  });
  motionBtn.addEventListener('click', () => {
    motionBtn.dataset.user = '1';
    document.documentElement.dataset.motion = motionOff() ? 'full' : 'off';
    syncMotionLabel();
    schedule();
  });

  openBtn.addEventListener('click', () => {
    const id = lockedId;
    release({ restoreFocus: false });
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
  closeBtn.addEventListener('click', () => release());
  back.addEventListener('click', () => release());
  document.addEventListener('keydown', event => {
    if (!lockedId) return;
    if (event.key === 'Escape') { release(); return; }
    // Діалог модальний: Tab ходить лише по видимих кнопках панелі.
    trapTab(event, panel, document);
  });

  window.EW_HUD = {
    // Картки запасного екрана (hud-failed: «Колонки» не намалювались) відкривають модуль одразу.
    onBranchCard(button) {
      const id = button?.dataset?.branch || '';
      if (id === 'sso') { toast('Модуль ССО перебуває у розробці'); return; }
      window.EW_LAUNCHER?.openBranch(id);
    },
    /**
     * Панель захоплення картки за id (кнопка «Таблиця й файли…» у колонках): відкриває, не перемикає.
     * returnFocus — куди повернути фокус після закриття (колонка, з якої відкрили).
     */
    openPanel(id, { returnFocus: opener = null } = {}) {
      if (lockedId !== id) { lock(id, opener); return; }
      fillPanel(id);
      if (opener) modal.show(opener);
    },
    toast,
  };

  function tickClock() {
    const text = clockText(new Date());
    clockTime.textContent = text.time;
    clockDate.textContent = text.date;
  }
  tickClock();
  setInterval(tickClock, 1000);

  // Профіль змінився, прив'язано таблицю чи прочитано лічильник ВЛАСН: стан приходить зі спільної моделі.
  startCards.subscribe(refresh);
  markCustom(); // у браузері лічильник «невідомо» вже прочитано до підписки
  window.addEventListener('resize', placeToast);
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

  syncMotionLabel();
  boot();
  resizeCanvas();
  schedule();
  placeToast();
  // hud-ready ставить launcher-columns.js, коли колонки вже намальовано.
}
