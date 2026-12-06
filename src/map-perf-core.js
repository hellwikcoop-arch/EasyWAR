// Чиста логіка швидкодії 3D-карти: адаптивна роздільність кадру. Коли кадр стабільно повільний (нижче ~25 к/с),
// карта малює менше пікселів (крок 0,25 до 1,0), а коли знову швидко (понад ~45 к/с) — повертає чіткість.
// Між порогами — без змін, тож екран, обмежений 30 Гц (кадр 33 мс), роздільність не знижує. Без DOM: node --test.

export const SLOW_MS = 40;
export const FAST_MS = 22;
export const RATIO_STEP = 0.25;
export const MIN_RATIO = 1;

/** Нова частка пікселів екрана за медіанним часом кадру medianMs, не вище maxRatio (пристрій) і не нижче MIN_RATIO. */
export function adaptPixelRatio(cur, medianMs, maxRatio){
  const top = Math.max(MIN_RATIO, maxRatio);
  if (!(medianMs > 0)) return Math.min(cur, top);
  if (medianMs > SLOW_MS && cur > MIN_RATIO) return Math.max(MIN_RATIO, cur - RATIO_STEP);
  if (medianMs < FAST_MS && cur < top) return Math.min(top, cur + RATIO_STEP);
  return Math.min(cur, top);
}

/** Медіана останніх count значень кільцевого буфера ring (Float32Array), де next — індекс наступного запису. */
export function recentMedian(ring, next, filled, count){
  const n = Math.min(count, filled), out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = ring[(next - 1 - i + ring.length) % ring.length];
  out.sort((a, b) => a - b);
  return n ? out[n >> 1] : 0;
}
