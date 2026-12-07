// Чиста логіка вигляду «Колонки» стартового екрана (launcher-columns.js): вибір вигляду,
// збереження, геометрія розгортання колонки. Без DOM і без вигаданих чисел.

export const START_VIEW_KEY = 'ew.startView';
export const START_VIEWS = Object.freeze(['radar', 'columns']);

/** Збережене значення → вигляд; усе невідоме — «Радар» (поточний вигляд за замовчуванням). */
export function normalizeStartView(value) {
  return value === 'columns' ? 'columns' : 'radar';
}

export function readStartView(storage) {
  try { return normalizeStartView(storage?.getItem(START_VIEW_KEY)); } catch { return 'radar'; }
}

export function writeStartView(storage, view) {
  try { storage?.setItem(START_VIEW_KEY, normalizeStartView(view)); } catch { /* приватний режим: лишається до перезапуску */ }
}

/**
 * clip-path inset(), що вирізає з області `host` прямокутник колонки `rect`:
 * з нього розгортання починається і в нього згортається назад.
 */
export function insetFromRect(rect, host) {
  const px = value => `${Math.max(0, Math.round(value))}px`;
  const top = rect.top - host.top;
  const left = rect.left - host.left;
  const right = host.left + host.width - (rect.left + rect.width);
  const bottom = host.top + host.height - (rect.top + rect.height);
  return `inset(${px(top)} ${px(right)} ${px(bottom)} ${px(left)})`;
}
