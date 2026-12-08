/*
 * Світло під курсором на плитках стартового екрана (ідея компонента CursorSpotlight, без React).
 * Один делегований обробник на контейнер: на картці під мишею ставить --sl-x/--sl-y (у відсотках)
 * і клас is-lit; сам градієнт малює CSS (workspace-depth.css, .ws-card::before).
 * Дотик ігнорується, рух вимикається системним «зменшити рух» і html[data-motion="off"].
 */

/** Точка курсора всередині прямокутника у відсотках, обмежена 0…100. */
export function spotlightPoint(rect, clientX, clientY) {
  const pct = (value, start, size) => (size > 0 ? Math.min(100, Math.max(0, ((value - start) / size) * 100)) : 50);
  return {
    x: Math.round(pct(clientX, rect.left, rect.width) * 10) / 10,
    y: Math.round(pct(clientY, rect.top, rect.height) * 10) / 10,
  };
}

function motionOff(win) {
  if (win.document.documentElement.getAttribute('data-motion') === 'off') return true;
  try { return win.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

/** Вмикає світло для карток `selector` усередині `container`; повертає функцію вимкнення. */
export function attachSpotlight(container, selector = '.ws-card', win = window) {
  let lit = null;
  let frame = 0;
  let last = null;
  const dim = () => { lit?.classList.remove('is-lit'); lit = null; };
  const paint = () => {
    frame = 0;
    if (!last) return;
    const { card, x, y } = last;
    const point = spotlightPoint(card.getBoundingClientRect(), x, y);
    card.style.setProperty('--sl-x', `${point.x}%`);
    card.style.setProperty('--sl-y', `${point.y}%`);
    if (lit !== card) { dim(); lit = card; card.classList.add('is-lit'); }
  };
  const move = event => {
    if (event.pointerType === 'touch') return;
    const card = event.target.closest?.(selector);
    if (!card || !container.contains(card) || card.classList.contains('is-unavailable') || motionOff(win)) { dim(); return; }
    last = { card, x: event.clientX, y: event.clientY };
    if (!frame) frame = win.requestAnimationFrame(paint);
  };
  const leave = () => { last = null; dim(); };
  container.addEventListener('pointermove', move);
  container.addEventListener('pointerleave', leave);
  return () => {
    container.removeEventListener('pointermove', move);
    container.removeEventListener('pointerleave', leave);
    if (frame) win.cancelAnimationFrame(frame);
    leave();
  };
}
