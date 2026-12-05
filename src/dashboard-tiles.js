// Ручний розмір KPI-плиток дашборда: кут кожної картки `.kpi-grid > .kc` тягнеться мишею, подвійний клац по куту
// повертає типовий розмір. Сітка стає рядками з переносом, тож кожна плитка тримає свій розмір. Розміри лишаються
// в localStorage цієї сторінки (ключ ew.tiles.<модуль>.<панель>) — без даних таблиці. Підключається у air.html і
// rocket.html; сітки, які дашборд перемальовує, підхоплює MutationObserver.
import { TILE_DEFAULT_W, dragSize, parseSizes, serializeSizes, storageKey, tileKey } from './dashboard-tiles-core.js';

const HANDLE_CLASS = 'kt-h';
const GRID_CLASS = 'kt';

function pageId() {
  const root = document.documentElement;
  return root.dataset.command || window.__EASYWAR_MODULE__ || root.dataset.ewModule || location.pathname.split('/').pop().replace(/\.html$/, '') || 'page';
}

function panelId(grid) {
  const panel = grid.closest('[id]');
  return panel ? panel.id : 'kpis';
}

function readStore(key) {
  try { return parseSizes(localStorage.getItem(key)); } catch { return {}; }
}

function writeStore(key, sizes) {
  try {
    if (Object.keys(sizes).length) localStorage.setItem(key, serializeSizes(sizes));
    else localStorage.removeItem(key);
  } catch { /* приватний режим або сховище вимкнене: розмір діє до перезавантаження */ }
}

function applySize(tile, size) {
  if (size?.w) tile.style.setProperty('--kt-w', `${size.w}px`); else tile.style.removeProperty('--kt-w');
  if (size?.h) tile.style.setProperty('--kt-h', `${size.h}px`); else tile.style.removeProperty('--kt-h');
}

function keyOf(tile, index) {
  const label = tile.querySelector('.k-l') || tile.querySelector('.kc-top, .k-t, h3, b');
  return tileKey(label ? label.textContent : tile.getAttribute('title'), index);
}

function enhanceGrid(grid) {
  grid.classList.add(GRID_CLASS);
  const key = storageKey(pageId(), panelId(grid));
  const sizes = readStore(key);
  [...grid.children].forEach((tile, index) => {
    if (!tile.classList.contains('kc')) return;
    const id = keyOf(tile, index);
    tile.dataset.ktKey = id;
    applySize(tile, sizes[id]);
    if (tile.querySelector(`:scope > .${HANDLE_CLASS}`)) return;
    const handle = document.createElement('i');
    handle.className = HANDLE_CLASS;
    handle.title = 'Потягніть, щоб змінити розмір плитки; подвійний клац — типовий розмір';
    handle.setAttribute('aria-hidden', 'true');
    tile.append(handle);
    handle.addEventListener('pointerdown', event => startDrag(event, grid, tile, key));
    handle.addEventListener('dblclick', event => {
      event.preventDefault(); event.stopPropagation();
      const current = readStore(key);
      delete current[tile.dataset.ktKey];
      writeStore(key, current);
      applySize(tile, null);
    });
  });
}

function startDrag(event, grid, tile, key) {
  if (event.button !== 0) return;
  event.preventDefault(); event.stopPropagation();
  const rect = tile.getBoundingClientRect();
  const start = { w: rect.width, h: rect.height, x: event.clientX, y: event.clientY };
  let last = null;
  const handle = event.currentTarget;
  handle.setPointerCapture?.(event.pointerId);
  tile.classList.add('kt-drag');
  const move = e => {
    last = dragSize(start, e.clientX - start.x, e.clientY - start.y);
    applySize(tile, last);
  };
  const stop = () => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', stop);
    handle.removeEventListener('pointercancel', stop);
    tile.classList.remove('kt-drag');
    if (!last) return;
    const current = readStore(key);
    current[tile.dataset.ktKey] = last;
    writeStore(key, current);
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', stop);
  handle.addEventListener('pointercancel', stop);
}

let scheduled = false;
function enhanceAll() {
  scheduled = false;
  document.querySelectorAll('.kpipanel .kpi-grid, .kpi-grid').forEach(enhanceGrid);
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(enhanceAll);
}

function init() {
  document.documentElement.style.setProperty('--kt-default-w', `${TILE_DEFAULT_W}px`);
  enhanceAll();
  new MutationObserver(records => {
    if (records.some(r => [...r.addedNodes].some(n => n.nodeType === 1 && (n.matches?.('.kc, .kpi-grid') || n.querySelector?.('.kc'))))) schedule();
  }).observe(document.body, { childList: true, subtree: true });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
else init();

window.EWTiles = { refresh: enhanceAll };
