// Чиста логіка детального рельєфу 3D-карти: плитки нахилів 1° × 1° (~100 м/піксель, script/map_relief.py) поверх
// основного рельєфу heights.png (~600 м/піксель). Карта бере кілька плиток, найближчих до точки огляду, і малює ними
// світлотінь ярів, балок і схилів. Без DOM і three.js: перевіряється в node --test.

/** Стиснення нахилу й кривизни в плитках; мають збігатися з SLOPE_K і CURV_K у script/map_relief.py. */
export const SLOPE_K = 2.5;
export const CURV_K = 400;
/** Скільки плиток одночасно на відеокарті (шейдер має стільки ж семплерів). */
export const RELIEF_SLOTS = 4;
/** Відстань камери (одиниці сцени, ≈ 68,9 км), далі якої детальний рельєф плавно згасає й вимикається. */
export const RELIEF_FADE = [1.0, 1.8];

const atanh = x => 0.5 * Math.log((1 + x) / (1 - x));

/** Байт плитки (0..255) → нахил dh/dx (м/м), як декодує шейдер. */
export function decodeSlope(byte, k = SLOPE_K) {
  const v = Math.max(-0.996, Math.min(0.996, byte / 255 * 2 - 1));
  return atanh(v) / k;
}

/** Нахил → байт, як пише script/map_relief.py (для тестів і перевірки узгодженості). */
export function encodeSlope(slope, k = SLOPE_K) {
  return Math.max(1, Math.min(254, Math.round((0.5 + 0.5 * Math.tanh(slope * k)) * 255)));
}

/** Прямокутник плитки в координатах плити карти (u — за довготою, v — від півночі): [u0, v0, ширина, висота]. */
export function reliefRect(tile, meta) {
  const W = meta.lon1 - meta.lon0, H = meta.lat1 - meta.lat0;
  return [(tile.lon - meta.lon0) / W, (meta.lat1 - (tile.lat + 1)) / H, 1 / W, 1 / H];
}

/** До count плиток, чиї центри найближчі до (lon, lat), за відстанню в кілометрах; ближчі — першими. */
export function pickTiles(tiles, lon, lat, count = RELIEF_SLOTS) {
  const k = Math.cos(lat * Math.PI / 180);
  return tiles
    .map(t => ({ t, d: Math.hypot((t.lon + 0.5 - lon) * k, t.lat + 0.5 - lat) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, count)
    .map(x => x.t);
}

/** Чи вмикати детальний рельєф за відстанню камери: 1 зблизька, плавно до 0 на межі RELIEF_FADE. */
export function reliefWeight(dist) {
  const [a, b] = RELIEF_FADE;
  if (dist <= a) return 1;
  if (dist >= b) return 0;
  const t = (dist - a) / (b - a);
  return 1 - t * t * (3 - 2 * t);
}
