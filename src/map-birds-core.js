// Чиста логіка птахів 3D-карти: розстановка птахів у зграї (клин гусей або вільна зграя дрібних птахів) і кермування
// зграї, щоб вона блукала поблизу точки огляду й не відлітала. Без DOM, three.js і мережі: перевіряється в node --test.
// Птахи — декорація для живості картини, а не дані: їхні положення вигадані.

/** Детерміноване псевдовипадкове 0..1 з цілого зерна (mulberry32). */
export function rand01(seed) {
  let t = (seed + 0x6D2B79F5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Зміщення птахів у зграї в її власних осях (вперед, праворуч, угору), у розмірах птаха.
 * kind 'v' — клин: ватажок попереду, два крила під кутом назад; 'flock' — вільна куля дрібних птахів.
 */
export function formationOffsets(kind, n, seed = 1) {
  const out = [];
  for (let k = 0; k < n; k++) {
    if (kind === 'v') {
      const rank = Math.ceil(k / 2), side = k === 0 ? 0 : (k % 2 ? 1 : -1);
      out.push({ forward: -rank * 1.6 + (rand01(seed * 97 + k) - 0.5) * 0.3, right: side * rank * 1.9, up: (rand01(seed * 31 + k) - 0.5) * 0.4 });
    } else {
      const r = Math.cbrt(rand01(seed * 13 + k)) * Math.cbrt(n) * 1.8, a = rand01(seed * 7 + k) * Math.PI * 2, b = (rand01(seed * 5 + k) - 0.5) * 1.2;
      out.push({ forward: Math.cos(a) * Math.cos(b) * r, right: Math.sin(a) * Math.cos(b) * r, up: Math.sin(b) * r * 0.5 });
    }
  }
  return out;
}

/**
 * Новий курс зграї (радіани, 0 — уздовж осі x, проти годинникової) за крок dt: повільно блукає, а якщо зграя далі за
 * radius від центру огляду (dx, dz — від центру до зграї), плавно повертає назад. wander — значення шуму -1..1.
 */
export function steerHeading(heading, dx, dz, radius, dt, wander) {
  let h = heading + wander * 0.35 * dt;
  const d = Math.hypot(dx, dz);
  if (d > radius * 0.7) {
    const home = Math.atan2(-dz, -dx);
    let diff = Math.atan2(Math.sin(home - h), Math.cos(home - h));
    const k = Math.min(1, (d - radius * 0.7) / (radius * 0.3));
    h += Math.max(-1, Math.min(1, diff)) * (0.4 + 1.6 * k) * dt;
  }
  return Math.atan2(Math.sin(h), Math.cos(h));
}

/** Частота змахів крил, рад/с: дрібні птахи махають частіше, гуси — повільно й широко. */
export function flapRate(kind) {
  return kind === 'v' ? 5.5 : 11;
}
