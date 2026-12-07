// KPI-плитки дашбордів («Ракетні удари» РВ, «Дашборд ПС/АА», ПВК, УДШВ): менший типовий розмір і ручний розмір
// кожної плитки окремо (власник, 2026-12-05). Чиста логіка без DOM: ключі сховища, межі розміру, серіалізація.
// Розміри зберігаються лише локально (localStorage), без жодних даних таблиці.

export const TILE_MIN_W = 120;
export const TILE_MAX_W = 720;
export const TILE_MIN_H = 72;
export const TILE_MAX_H = 760;
export const TILE_DEFAULT_W = 150;
export const STORAGE_PREFIX = 'ew.tiles.';

/** Ключ сховища для сторінки (команда модуля) і панелі (id секції дашборда). */
export function storageKey(page, panel) {
  const clean = value => String(value || '').trim().replace(/[^\w-]+/g, '_') || 'x';
  return `${STORAGE_PREFIX}${clean(page)}.${clean(panel)}`;
}

/** Стабільний ключ плитки — її підпис; порожній підпис дає порядковий номер. */
export function tileKey(label, index) {
  const text = String(label || '').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 80) : `#${index}`;
}

export function clampSize(width, height) {
  const w = Number.isFinite(+width) ? Math.round(Math.min(TILE_MAX_W, Math.max(TILE_MIN_W, +width))) : null;
  const h = Number.isFinite(+height) && +height > 0 ? Math.round(Math.min(TILE_MAX_H, Math.max(TILE_MIN_H, +height))) : null;
  return { w, h };
}

/** Читає збережені розміри: { [tileKey]: { w, h } }; пошкоджений запис → порожній об'єкт. */
export function parseSizes(raw) {
  try {
    const data = JSON.parse(raw || '{}');
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    const out = {};
    for (const [key, value] of Object.entries(data)) {
      if (!value || typeof value !== 'object') continue;
      const size = clampSize(value.w, value.h);
      if (size.w || size.h) out[key] = size;
    }
    return out;
  } catch {
    return {};
  }
}

export function serializeSizes(sizes) {
  return JSON.stringify(sizes || {});
}

/** Новий розмір після перетягування кута: початковий розмір плюс зсув вказівника. */
export function dragSize(start, dx, dy) {
  return clampSize(start.w + dx, Math.max(TILE_MIN_H, start.h + dy));
}
