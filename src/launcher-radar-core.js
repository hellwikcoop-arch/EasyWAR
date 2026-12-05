// Чиста логіка «фосфорного» радара лаунчера: кути, згасання відмітки, рельєф ізоліній.
// Без DOM, щоб тестувати окремо від інтерфейсу.

/** Період оберту променя, мс (збігається з колишньою CSS-анімацією .ring-sweep). */
export const SWEEP_PERIOD_MS = 5500;

/** Скільки градусів після проходу променя картка ще світиться. */
export const PING_SPAN_DEG = 110;

/** Кут променя в момент `time`, градуси за годинниковою стрілкою від «12 години». */
export function beamAngle(time, period = SWEEP_PERIOD_MS) {
  const t = Number.isFinite(time) ? time : 0;
  const a = ((t % period) / period) * 360;
  return a < 0 ? a + 360 : a;
}

/** Азимут точки `to` від центру `from` у тій самій системі (0° — вгору, за годинниковою). */
export function azimuthDeg(from, to) {
  const deg = (Math.atan2(to.x - from.x, from.y - to.y) * 180) / Math.PI;
  return deg < 0 ? deg + 360 : deg;
}

/** На скільки градусів промінь уже пройшов азимут `az` (0…360). */
export function sinceBeam(beam, az) {
  const d = (beam - az) % 360;
  return d < 0 ? d + 360 : d;
}

/** Яскравість відмітки 0…1: спалах у мить проходу, далі плавне згасання. */
export function pingLevel(delta, span = PING_SPAN_DEG) {
  if (!(delta >= 0) || delta >= span) return 0;
  const x = 1 - delta / span;
  return x * x;
}

/** Детермінований генератор, щоб рельєф був однаковим після кожного запуску. */
export function makeRng(seed = 20261205) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Поле висот cols×rows (значення 0…1): кілька октав згладженого шуму. */
export function heightField(cols, rows, seed) {
  const rng = makeRng(seed);
  const octaves = [
    { cell: 9, weight: 0.6 },
    { cell: 4, weight: 0.3 },
    { cell: 2, weight: 0.1 },
  ];
  const field = new Float32Array(cols * rows);
  for (const { cell, weight } of octaves) {
    const gw = Math.ceil(cols / cell) + 2;
    const gh = Math.ceil(rows / cell) + 2;
    const grid = Array.from({ length: gw * gh }, rng);
    for (let y = 0; y < rows; y += 1) {
      const gy = y / cell;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < cols; x += 1) {
        const gx = x / cell;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const a = grid[y0 * gw + x0];
        const b = grid[y0 * gw + x0 + 1];
        const c = grid[(y0 + 1) * gw + x0];
        const d = grid[(y0 + 1) * gw + x0 + 1];
        field[y * cols + x] += weight * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
  }
  return field;
}

/**
 * Ізолінії поля методом marching squares.
 * Повертає відрізки [x1, y1, x2, y2] у координатах сітки (0…cols-1, 0…rows-1).
 */
export function contourSegments(field, cols, rows, levels) {
  const out = [];
  const lerp = (a, b, level) => (a === b ? 0.5 : (level - a) / (b - a));
  for (const level of levels) {
    for (let y = 0; y < rows - 1; y += 1) {
      for (let x = 0; x < cols - 1; x += 1) {
        const tl = field[y * cols + x];
        const tr = field[y * cols + x + 1];
        const br = field[(y + 1) * cols + x + 1];
        const bl = field[(y + 1) * cols + x];
        const code = (tl > level ? 8 : 0) | (tr > level ? 4 : 0) | (br > level ? 2 : 0) | (bl > level ? 1 : 0);
        if (code === 0 || code === 15) continue;
        const top = [x + lerp(tl, tr, level), y];
        const right = [x + 1, y + lerp(tr, br, level)];
        const bottom = [x + lerp(bl, br, level), y + 1];
        const left = [x, y + lerp(tl, bl, level)];
        const pairs = {
          1: [[left, bottom]], 2: [[bottom, right]], 3: [[left, right]], 4: [[top, right]],
          5: [[left, top], [bottom, right]], 6: [[top, bottom]], 7: [[left, top]],
          8: [[left, top]], 9: [[top, bottom]], 10: [[left, bottom], [top, right]], 11: [[top, right]],
          12: [[left, right]], 13: [[bottom, right]], 14: [[left, bottom]],
        }[code];
        for (const [p, q] of pairs) out.push([p[0], p[1], q[0], q[1]]);
      }
    }
  }
  return out;
}

/**
 * Сила «відлуння» цілі за реальним станом картки (tone з cardStatus):
 * підключена таблиця відповідає повним спалахом, модуль без слота — слабшим,
 * картка, що чекає таблицю, — блідою порожнистою відміткою, «у розробці» — ледь помітною.
 * Невідомий стан не підсилюємо: краще тьмяна ціль, ніж вигаданий сигнал.
 */
export function echoForTone(tone) {
  switch (tone) {
    case 'bound': return { strength: 1, hollow: false };
    case 'module': return { strength: 0.7, hollow: false };
    case 'wait': return { strength: 0.45, hollow: true };
    case 'locked': return { strength: 0.15, hollow: true };
    default: return { strength: 0.3, hollow: true };
  }
}
