// Верхня смуга дашбордів ПС і РВ без дублювання (власник 07.12.2026 на знімку РВ: «перемісти їх всі вліво…
// включно з презентацією», «світло десь сховай там, де знак питання», «назву таблички теж туди»,
// «зроби так, щоб воно ховалося вліво»).
//
// Поки видно дашборд і його бічне меню, розділи модуля («База даних», «Внесення доповідей», easyWIKI),
// «Презентація» й назва таблиці стоять у бічному меню; в інших розділах бічного меню немає, тож вони
// повертаються вгору на свої місця. Перемикачі (фільтри періоду, анімації, тема, стиль) живуть у меню
// за кнопкою біля «?». Бічне меню РВ отримує кнопку «Згорнути», як у ПС (той самий ключ у localStorage).
// Елементи переставляються самі, з їхніми обробниками; старий вигляд — html[data-ds="legacy"] або вузьке вікно.

import { placeFor, toolLabel, shouldDock, SIDE_KEY, readCollapsed } from './appbar-dock-core.js';

const ICONS = {
  'tab-dash': '<path d="M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z"/>',
  'tab-base': '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>',
  'tab-entry': '<path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/>',
  'tab-ref': '<path d="M5 4h10a4 4 0 0 1 4 4v12H9a4 4 0 0 1-4-4zM5 16a4 4 0 0 1 4-4h10"/>',
  presentBtn: '<path d="M4 5h16v10H4zM12 15v4M8 20h8"/>',
  tools: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
};
const svg = (key) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[key]}</svg>`;

const CSS = `
.ewx-ic{display:none}
.side .ewx-dock{display:flex;flex-direction:column;gap:2px;margin:0 0 8px;padding:0 0 8px;border-bottom:1px solid var(--tp-line-quiet,var(--line,#3a3f46))}
.side .ewx-dock .tabs{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:2px!important;margin:0!important;padding:0!important;height:auto!important;background:none!important;border:0!important;position:static!important}
.side .ewx-dock .tabs::before,.side .ewx-dock .tabs::after,.side .ewx-dock .tabs .ind,.side .ewx-dock .tabs .tab-ind{display:none!important}
.side .ewx-dock .tab,.side .ewx-dock #presentBtn{display:flex!important;align-items:center;gap:10px;width:100%;min-height:36px;margin:0!important;padding:8px 10px!important;border:0!important;border-radius:8px!important;background:transparent!important;box-shadow:none!important;color:var(--tp-text-primary,var(--ink,#f2f2f2))!important;font:600 14px/1.2 inherit!important;letter-spacing:0!important;text-transform:none!important;text-align:left;justify-content:flex-start!important;cursor:pointer}
.side .ewx-dock .tab::after,.side .ewx-dock #presentBtn::after{display:none!important}
.side .ewx-dock .tab:hover,.side .ewx-dock #presentBtn:hover{background:var(--tp-surface-card,rgba(255,255,255,.06))!important}
.side .ewx-dock #tab-dash{display:none!important}
.side .ewx-dock #presentBtn[hidden]{display:none!important}
.side .ewx-ic{display:inline-grid;flex:none;place-items:center;width:20px;height:20px;color:var(--tp-text-secondary,var(--muted,#aab))}
.side .ewx-file{margin:10px 0 0;padding:10px 0 0;border-top:1px solid var(--tp-line-quiet,var(--line,#3a3f46))}
.side .ewx-file .filechip{display:flex!important;flex-wrap:wrap;align-items:center;gap:6px 8px;width:100%;max-width:none!important;height:auto!important;min-height:0!important;padding:8px 10px!important;box-sizing:border-box;border-radius:8px!important;font-size:14px!important;line-height:1.3}
.side .ewx-file .filechip .btn{margin-left:auto}
.ewx-tools{position:relative;display:inline-flex;align-self:center}
.ewx-tools-btn{display:inline-grid;place-items:center;width:36px;height:36px;padding:0;border-radius:50%;border:1px solid var(--tp-border-control,var(--line,#8a919b));background:transparent;color:var(--tp-text-primary,var(--ink,#f2f2f2));cursor:pointer}
.ewx-tools-btn[aria-expanded="true"]{background:var(--tp-surface-card,rgba(255,255,255,.08))}
.ewx-tools-pop{position:absolute;right:0;top:calc(100% + 8px);z-index:1000;display:flex;flex-direction:column;gap:2px;min-width:260px;padding:6px;border:1px solid var(--tp-border-control,var(--line,#8a919b));border-radius:10px;background:var(--tp-surface-card,var(--surface,#2c2f34));box-shadow:0 8px 24px rgba(0,0,0,.45)}
.ewx-tools-pop[hidden]{display:none}
.ewx-row{display:flex;align-items:center;gap:10px;min-height:40px;padding:2px 8px 2px 2px;border-radius:8px;cursor:pointer}
.ewx-row:hover{background:var(--tp-surface-input,rgba(255,255,255,.06))}
.ewx-row[hidden]{display:none}
.ewx-row>button{flex:none;margin:0!important}
.ewx-row>.ewx-row-l{flex:1;color:var(--tp-text-primary,var(--ink,#f2f2f2));font:500 14px/1.25 inherit;user-select:none}
.ewx-row>#motionBtn{min-width:0!important;max-width:none!important;white-space:nowrap}
html.rocket-ref24 .side .side-toggle{display:flex;align-items:center;gap:8px;width:100%;margin:0 0 6px;padding:6px 10px;min-height:32px;font:600 14px/1 inherit;color:var(--tp-text-secondary,var(--muted,#aab));background:transparent;border:1px solid transparent;border-radius:9px;cursor:pointer}
html.rocket-ref24 .side .side-toggle-ic{flex:none;width:18px;height:18px;border:1.6px solid currentColor;border-radius:4px;box-sizing:border-box;position:relative}
html.rocket-ref24 .side .side-toggle-ic::before{content:"";position:absolute;top:2px;bottom:2px;left:2px;width:4px;border-radius:1px;background:currentColor}
@media (min-width:900px){
html[data-side-collapsed="1"].rocket-ref24{--sw:56px!important}
html[data-side-collapsed="1"].rocket-ref24 .side{padding-left:6px!important;padding-right:6px!important}
html[data-side-collapsed="1"].rocket-ref24 .snav-b{justify-content:center!important;padding:8px 0!important;gap:0!important}
html[data-side-collapsed="1"].rocket-ref24 .snav-b>span,html[data-side-collapsed="1"].rocket-ref24 .snav-ind{display:none!important}
html[data-side-collapsed="1"] .side .side-toggle{justify-content:center;padding:6px 0}
html[data-side-collapsed="1"] .side .side-toggle>span{display:none!important}
html[data-side-collapsed="1"] .side .ewx-dock .tab,html[data-side-collapsed="1"] .side .ewx-dock #presentBtn{justify-content:center!important;padding:8px 0!important;gap:0;font-size:0!important}
html[data-side-collapsed="1"] .side .ewx-file{display:none}
}
`;

const homes = new Map();
function park(node) {
  if (!homes.has(node)) {
    const mark = document.createComment('ewx-home');
    node.before(mark);
    homes.set(node, mark);
  }
}
function unpark(node) {
  const mark = homes.get(node);
  if (mark && mark.isConnected) mark.replaceWith(node);
  homes.delete(node);
}

function addIcon(node, key) {
  if (node.querySelector(':scope > .ewx-ic')) return;
  const i = document.createElement('i');
  i.className = 'ewx-ic';
  i.innerHTML = svg(key);
  node.prepend(i);
}

function setup() {
  const bar = document.querySelector('.appbar');
  if (!bar) return;
  const root = document.documentElement;
  const style = document.createElement('style');
  style.id = 'ewx-dock-css';
  style.textContent = CSS;
  document.head.append(style);

  const wideMq = window.matchMedia('(min-width: 900px)');
  const legacy = () => root.dataset.ds === 'legacy';

  // Меню біля «?»: перемикачі, які у смузі стоять піктограмами без підпису.
  const tools = document.createElement('div');
  tools.className = 'ewx-tools';
  const toolsBtn = document.createElement('button');
  toolsBtn.type = 'button';
  toolsBtn.className = 'ewx-tools-btn';
  toolsBtn.title = 'Вигляд: фільтри періоду, анімації, тема, стиль';
  toolsBtn.setAttribute('aria-label', 'Налаштування вигляду');
  toolsBtn.setAttribute('aria-haspopup', 'true');
  toolsBtn.setAttribute('aria-expanded', 'false');
  toolsBtn.innerHTML = svg('tools');
  const pop = document.createElement('div');
  pop.className = 'ewx-tools-pop';
  pop.hidden = true;
  pop.setAttribute('role', 'group');
  pop.setAttribute('aria-label', 'Налаштування вигляду');
  tools.append(toolsBtn, pop);
  const openPop = (on) => { pop.hidden = !on; toolsBtn.setAttribute('aria-expanded', String(on)); };
  toolsBtn.addEventListener('click', (e) => { e.stopPropagation(); openPop(pop.hidden); });
  document.addEventListener('click', (e) => { if (!pop.hidden && !tools.contains(e.target)) openPop(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { openPop(false); toolsBtn.focus(); } });

  const dock = document.createElement('div');
  dock.className = 'ewx-dock';
  const fileBox = document.createElement('div');
  fileBox.className = 'ewx-file';

  // Кожен перемикач лягає в рядок «кнопка + підпис»; клік по підпису натискає саму кнопку.
  const toRow = (node) => {
    const row = document.createElement('div');
    row.className = 'ewx-row';
    const label = document.createElement('span');
    label.className = 'ewx-row-l';
    label.textContent = node.id === 'motionBtn' ? '' : toolLabel(node);
    label.addEventListener('click', () => row.firstChild?.click());
    row.append(node, label);
    row.hidden = node.hidden;
    return row;
  };
  const rowSync = new MutationObserver(() => pop.querySelectorAll('.ewx-row').forEach((r) => { r.hidden = !!r.firstChild?.hidden; }));

  let busy = false;
  function apply() {
    if (busy) return;
    busy = true;
    try {
      const on = wideMq.matches && !legacy();
      // 1) перемикачі ↔ меню біля «?»
      if (on) {
        const help = bar.querySelector('.ew-help-trigger');
        if (!tools.isConnected) { if (help) help.before(tools); else (bar.querySelector('.appbar-right') || bar).append(tools); }
        bar.querySelectorAll('.appbar-right > *').forEach((n) => {
          if (placeFor(n) !== 'tools') return;
          park(n);
          pop.append(toRow(n));
          rowSync.observe(n, { attributes: true, attributeFilter: ['hidden'] });
        });
        // Інші скрипти вставляють свої кнопки поруч із «темою» (motionBtn — перед, skinBtn — після): кожній свій рядок,
        // а дім — поруч із домом сусіда, щоб на вузькому екрані все повернулося в смугу.
        pop.querySelectorAll('.ewx-row > button:not(:first-child)').forEach((n) => {
          const row = n.parentNode;
          const near = homes.get(row.firstChild);
          if (near && near.isConnected && !homes.has(n)) { const mark = document.createComment('ewx-home'); near.after(mark); homes.set(n, mark); }
          row.after(toRow(n));
          rowSync.observe(n, { attributes: true, attributeFilter: ['hidden'] });
        });
        pop.querySelectorAll('.ewx-row').forEach((row) => {
          const b = row.firstChild;
          const l = row.querySelector('.ewx-row-l');
          const text = b && b.id !== 'motionBtn' ? toolLabel(b) : '';
          if (l && l.textContent !== text) l.textContent = text;
        });
      } else {
        [...pop.querySelectorAll('.ewx-row > button')].forEach(unpark);
        pop.replaceChildren();
        openPop(false);
        tools.remove();
      }
      // 2) розділи, «Презентація», назва таблиці ↔ бічне меню
      const side = document.querySelector('#view-dash .side');
      const dash = document.getElementById('view-dash');
      ensureToggle(side);
      const docked = side && shouldDock({ wide: wideMq.matches, legacy: legacy(), dashVisible: dash && !dash.hidden, sideVisible: !side.hidden });
      if (docked) {
        const nav = bar.querySelector(':scope > .tabs');
        if (nav) { park(nav); nav.querySelectorAll('.tab').forEach((t) => addIcon(t, t.id)); dock.prepend(nav); }
        const pb = document.getElementById('presentBtn');
        if (pb && pb.parentNode !== dock) { park(pb); addIcon(pb, 'presentBtn'); dock.append(pb); }
        const chip = document.getElementById('fileChip');
        if (chip && chip.parentNode !== fileBox) { park(chip); fileBox.append(chip); }
        const snav = side.querySelector('.snav');
        if (!dock.isConnected) { if (snav) snav.before(dock); else side.prepend(dock); }
        if (!fileBox.isConnected) side.append(fileBox);
      } else {
        [...dock.querySelectorAll(':scope > .tabs, :scope > #presentBtn')].forEach(unpark);
        [...fileBox.children].forEach(unpark);
        dock.remove();
        fileBox.remove();
      }
      root.dataset.ewxDock = docked ? '1' : '0';
    } finally {
      busy = false;
    }
  }

  // Кнопка «Згорнути» для бічних меню, де її ще немає (РВ); ПС має власну.
  function ensureToggle(side) {
    if (!side || side.querySelector('.side-toggle')) return;
    let collapsed = false;
    try { collapsed = readCollapsed(localStorage.getItem(SIDE_KEY)); } catch (e) { /* немає сховища */ }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'side-toggle';
    btn.innerHTML = '<i class="side-toggle-ic" aria-hidden="true"></i><span></span>';
    const show = () => {
      root.dataset.sideCollapsed = collapsed ? '1' : '0';
      btn.setAttribute('aria-expanded', String(!collapsed));
      btn.title = collapsed ? 'Розгорнути меню' : 'Згорнути меню';
      btn.lastChild.textContent = collapsed ? 'Розгорнути' : 'Згорнути';
      window.dispatchEvent(new Event('resize'));
    };
    btn.addEventListener('click', () => {
      collapsed = !collapsed;
      try { localStorage.setItem(SIDE_KEY, collapsed ? '1' : '0'); } catch (e) { /* немає сховища */ }
      show();
    });
    side.prepend(btn);
    show();
  }

  const mo = new MutationObserver(apply);
  const watch = () => {
    mo.observe(bar, { childList: true, subtree: true });
    mo.observe(root, { attributes: true, attributeFilter: ['data-ds'] });
    const dash = document.getElementById('view-dash');
    if (dash) mo.observe(dash, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: false });
    const side = document.querySelector('#view-dash .side');
    if (side) mo.observe(side, { attributes: true, attributeFilter: ['hidden'] });
  };
  watch();
  wideMq.addEventListener('change', apply);
  // Бічне меню з'являється, коли дашборд збудовано: стежимо, доки його немає.
  if (!document.querySelector('#view-dash .side')) {
    const wait = new MutationObserver(() => { if (document.querySelector('#view-dash .side')) { wait.disconnect(); watch(); apply(); } });
    wait.observe(document.getElementById('view-dash') || document.body, { childList: true, subtree: true });
  }
  apply();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
}
