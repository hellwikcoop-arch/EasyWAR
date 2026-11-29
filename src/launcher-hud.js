// Радіально-орбітальний HUD стартового екрана. Картки, радар і панель захоплення
// лише викликають уже наявні дії лаунчера: openBranch, прив’язку профілю, файл для телефона.
import { clockText } from './start-tech-core.js';
import {
  HUD_CARDS,
  azimuthDeg,
  bindLabel,
  cardEdgePoint,
  cardIdFromButton,
  cardStatus,
  hudCard,
  lockLines,
  readoutText,
} from './launcher-hud-core.js';

const ICONS = {
  pvk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3.2l2.1 5.2 5.6.5-4.3 3.4 1.4 5.5L12 15.2 7.2 17.8l1.4-5.5L4.3 8.9l5.6-.5z"/></svg>',
  air: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 12h9l7-6v12l-7-6H3z"/><path d="M9 12l-2 5h4"/><path d="M9 12l-2-5h4"/></svg>',
  army: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><g class="hud-rotor"><path d="M12 3v5M12 16v5M3 12h5M16 12h5M6.2 6.2l3.4 3.4M14.4 14.4l3.4 3.4M17.8 6.2l-3.4 3.4M9.6 14.4l-3.4 3.4"/></g><circle cx="12" cy="12" r="2.1"/></svg>',
  artillery: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 19L19 5"/><path d="M14 5h5v5"/><circle cx="7" cy="17" r="2.2"/></svg>',
  dshv: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M4 11c1.6-5 14.4-5 16 0"/><path d="M4 11c2 2 4 2 6 0M14 11c2 2 4 2 6 0"/><path d="M8 11l4 8 4-8"/><path d="M12 19v2"/></svg>',
  rocket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M12 3c3 3.2 4 7 4 11l-4 3-4-3c0-4 1-7.8 4-11z"/><path d="M9 14l-3 4 4-1M15 14l3 4-4-1"/><circle cx="12" cy="10" r="1.2"/></svg>',
  custom: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><circle cx="17.5" cy="17.5" r="3"/></svg>',
  sso: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3.2l2.1 5.2 5.6.5-4.3 3.4 1.4 5.5L12 15.2 7.2 17.8l1.4-5.5L4.3 8.9l5.6-.5z"/></svg>',
};

const TRYZUB = `<svg viewBox="0 0 64 84" aria-hidden="true">
  <defs><linearGradient id="hud-tryzub" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff6d0"/><stop offset=".45" stop-color="#fbbf24"/><stop offset="1" stop-color="#b45309"/>
  </linearGradient></defs>
  <path fill="url(#hud-tryzub)" d="M28 6h8v34c6-8 14-12 22-12v8c-8 1-14 6-16 14h10v8H42v16h-8V58h-4v16h-8V58H12v-8h10c-2-8-8-13-16-14V16c8 0 16 4 22 12V6z"/>
</svg>`;

const MAP_SVG = `<svg viewBox="0 0 640 400" aria-hidden="true">
  <path fill="rgba(56,189,248,.045)" stroke="rgba(148,163,184,.22)" stroke-width="1.4"
    d="M70 168l62-62 78-28 86 8 92-22 78 18 70 48 28 46-18 42-62 28-48 52-70-18-54 22-78-36-70 8-64-28-38-48z"/>
</svg>`;

const view = document.getElementById('view-start');
const reducedQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function motionOff() {
  return document.documentElement.dataset.motion === 'off';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

if (view) {
  const profiles = () => window.EWProfiles || null;
  let customKnown = false;
  let customCount = 0;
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
  status.append(el('i'), document.createTextNode('ОФЛАЙН · LOCAL-FIRST'));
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
  core.innerHTML = TRYZUB;
  core.append(el('b', '', 'easyWAR'), el('span', '', 'Обери свій рід військ'));
  radar.append(core);
  const readout = el('p', 'hud-readout', readoutText(null, 0));
  center.append(radar, readout);
  orbital.append(leftCol, center, rightCol);
  box?.prepend(orbital);

  const backs = new Map();
  for (const card of HUD_CARDS) {
    const button = card.id === 'pvk' || card.id === 'dshv'
      ? view.querySelector(`[aria-controls="${card.id}-tile"]`)
      : view.querySelector(`.branch-card[data-branch="${card.id}"]`);
    if (!button) continue;
    backs.set(card.id, button);
    button.classList.add('orb-card');
    button.dataset.hud = card.id;
    button.style.setProperty('--accent', card.accent);
    const icon = el('span', 'hud-ico');
    icon.innerHTML = ICONS[card.id] || '';
    button.prepend(icon);
    const meta = el('span', 'hud-meta');
    meta.append(el('span', 'hud-code', card.code), el('span', 'hud-state'));
    const bar = el('span', 'hud-bar');
    bar.append(el('i'));
    bar.setAttribute('aria-hidden', 'true');
    button.append(meta, bar, el('span', 'hud-file'));
    (card.side === 'left' ? leftCol : rightCol).append(button);
    button.addEventListener('pointerenter', () => { hoverId = card.id; aim(); });
    button.addEventListener('pointerleave', () => { if (hoverId === card.id) { hoverId = ''; aim(); } });
  }
  for (const column of [leftCol, rightCol]) {
    const visible = [...column.children].filter(node => !node.hidden);
    if (visible[0]) visible[0].classList.add('orb-arc');
    if (visible[3]) visible[3].classList.add('orb-arc');
  }

  const tray = el('div', 'hud-launch-tray');
  tray.hidden = true;
  for (const id of [...HUD_CARDS.filter(card => !card.soon).map(card => card.id), 'map']) {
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
  dockLeft.append(scope, el('span', 'hud-telem', 'SYS TELEMETRY · OK'));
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

  const mapBtn = el('button', 'hud-chip', '3D-мапа');
  mapBtn.type = 'button';
  mapBtn.title = 'Офлайн 3D-мапа рельєфу України';
  mapBtn.addEventListener('click', () => window.EW_LAUNCHER?.openBranch('map'));

  const order = [
    [...(tools?.querySelectorAll('button') || [])].find(button => button.textContent.trim() === 'Робоче середовище'),
    tools?.querySelector('[data-ew-tour="wiki"]'),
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

  function stateFor(card) {
    return { ...profileState(card.slot), customKnown, customCount };
  }

  function paintCard(button, card) {
    const status = cardStatus(card, stateFor(card));
    const stateNode = button.querySelector('.hud-state');
    const file = button.querySelector('.hud-file');
    const bar = button.querySelector('.hud-bar');
    if (stateNode) { stateNode.textContent = status.label; stateNode.dataset.tone = status.tone; }
    if (file) { file.textContent = status.file; file.dataset.tone = status.tone; file.title = status.file; }
    if (bar) bar.dataset.fill = status.fill;
  }

  function refresh() {
    for (const [id, button] of backs) paintCard(button, hudCard(id));
    if (lockedId) fillPanel(lockedId);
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
    headIcon.innerHTML = ICONS[id] || '';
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
    if (!button || button.classList.contains('ew-module-off')) {
      radar.classList.remove('is-aimed');
      readout.classList.remove('is-aimed');
      readout.textContent = readoutText(null, 0);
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
    readout.textContent = readoutText(card, azimuth);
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
    if (card && button && !button.classList.contains('ew-module-off')) {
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
    motionBtn.textContent = motionOff() ? 'Motion: OFF' : 'Motion: ON';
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

  window.addEventListener('ew-profiles-changed', () => { refresh(); void loadCustom(); });
  window.addEventListener('resize', aim);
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
    if (typeof window.__TAURI_INTERNALS__?.invoke !== 'function') { customKnown = false; refresh(); return; }
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const list = await invoke('list_dashboard_modules', { branch: 'custom' });
      customCount = Array.isArray(list) ? list.length : 0;
      customKnown = true;
    } catch { customKnown = false; }
    refresh();
  }

  syncMotionLabel();
  refresh();
  boot();
  resizeCanvas();
  schedule();
  void loadCustom();
  view.classList.add('hud-ready');
  window.dispatchEvent(new Event('resize'));
}
