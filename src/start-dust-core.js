/* Чиста логіка шару «Пил у світлі» на стартовому екрані (start-dust.js): промені світла згори
   й порошинки, що повільно спливають і спалахують, коли потрапляють у промінь. Відтворює настрій
   фону «Dust in Light» з каталогу AnimatedWebs без відеофайлу: усе малюється локально, без мережі.
   Без DOM, щоб тестувати окремо від UI. */

export const MIN_MOTES = 40;
export const MAX_MOTES = 220;
const AREA_PER_MOTE = 6500;
export const FRAME_MS = 33; // ≈30 кадрів за секунду: пил повільний, більше не потрібно

/** Промені за зразком «Dust in Light»: один широкий помаранчевий промінь із верхнього лівого кута
    навскіс донизу праворуч і слабший усередині нього. x0 — точка входу вгорі (частка ширини),
    angle — нахил від вертикалі в градусах,
    spread — ширина променя внизу екрана (частка діагоналі), power — яскравість 0..1. */
export const BEAMS = Object.freeze([
  Object.freeze({ x0: -0.02, angle: 54, spread: 0.5, power: 1 }),
  Object.freeze({ x0: 0.02, angle: 50, spread: 0.2, power: 0.55 }),
]);

/** Кількість порошинок пропорційна площі вікна, у межах [MIN_MOTES, MAX_MOTES]. */
export function moteCount(width, height) {
  const area = Math.max(0, width) * Math.max(0, height);
  return Math.min(MAX_MOTES, Math.max(MIN_MOTES, Math.round(area / AREA_PER_MOTE)));
}

/** Порошинки з випадковими позицією, розміром, глибиною й фазою; rand — джерело [0, 1) для тестів. */
export function createMotes(count, width, height, rand = Math.random) {
  return Array.from({ length: count }, () => {
    const depth = 0.3 + 0.7 * rand();
    return {
      x: rand() * width,
      y: rand() * height,
      r: 0.4 + depth * 1.3,
      depth,
      vy: -(0.004 + 0.01 * depth), // px за мс, догори; ближчі (більші) рухаються швидше
      sway: 0.004 + 0.008 * rand(),
      phase: rand() * Math.PI * 2,
    };
  });
}

const wrap = (value, size) => ((value % size) + size) % size;

/** Зсуває порошинки на dt мс: спливають догори з легким погойдуванням; верх переходить у низ. */
export function stepMotes(motes, width, height, dt, time = 0) {
  const step = Math.min(Math.max(Number(dt) || 0, 0), 64); // після паузи вкладки не стрибаємо
  if (!(width > 0) || !(height > 0)) return motes;
  for (const mote of motes) {
    mote.x = wrap(mote.x + Math.sin(time / 2600 + mote.phase) * mote.sway * step, width);
    mote.y = wrap(mote.y + mote.vy * step, height);
  }
  return motes;
}

/** Вісь променя у пікселях: точка входу вгорі й одиничний напрям донизу. */
export function beamAxis(beam, width, height) {
  const rad = (beam.angle * Math.PI) / 180;
  return { x: beam.x0 * width, y: 0, dx: Math.sin(rad), dy: Math.cos(rad), length: Math.hypot(width, height) };
}

/** Яскравість світла в точці: найсильніший промінь, гаусів спад від осі, згасання до низу. 0..1. */
export function beamGlow(x, y, width, height, beams = BEAMS) {
  if (!(width > 0) || !(height > 0)) return 0;
  let best = 0;
  for (const beam of beams) {
    const a = beamAxis(beam, width, height);
    const px = x - a.x;
    const py = y - a.y;
    const along = px * a.dx + py * a.dy;
    if (along < 0) continue;
    const t = along / a.length;
    const half = Math.max(1, (beam.spread * a.length * (0.25 + 0.75 * t)) / 2);
    const off = Math.abs(px * a.dy - py * a.dx);
    const glow = beam.power * Math.exp(-((off / half) ** 2)) * Math.max(0, 1 - t * 1.15);
    if (glow > best) best = glow;
  }
  return +Math.min(1, best).toFixed(4);
}

/** Прозорість порошинки: тьмяна в тіні, яскрава в промені, з повільним мерехтінням. */
export function moteAlpha(mote, glow, time = 0) {
  const twinkle = 0.75 + 0.25 * Math.sin(time / 1300 + mote.phase * 3);
  const alpha = (0.08 + 0.16 * mote.depth + 0.7 * glow) * twinkle;
  return +Math.min(0.95, Math.max(0, alpha)).toFixed(3);
}

/** «Дихання» променів: повільна зміна яскравості 0.8..1; без руху — рівно 0.9. */
export function beamBreath(time, index = 0, moving = true) {
  if (!moving) return 0.9;
  return +(0.9 + 0.1 * Math.sin(time / 4200 + index * 1.9)).toFixed(4);
}

/** Чи дозволено рух: перемикач «Анімація» лаунчера (data-motion) має пріоритет над системним
    «зменшити рух»; без перемикача вирішує система. */
export function motionAllowed({ dataMotion = '', prefersReduced = false } = {}) {
  if (dataMotion === 'off') return false;
  if (dataMotion === 'full') return true;
  return !prefersReduced;
}

/** Чи крутити кадри: лише коли рух дозволено, вкладку видно й не відкрито модуль. */
export function shouldAnimateDust({ motion = true, documentHidden = false, activeBranch = '' } = {}) {
  return Boolean(motion) && !documentHidden && !activeBranch;
}
