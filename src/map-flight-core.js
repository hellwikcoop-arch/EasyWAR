// Чиста логіка польоту цілей шару МУЛЯЖ-ПЛАНШЕТ на 3D-карті: між оновленнями (раз на ~10 с) ціль летить далі
// своїм курсом із реальною швидкістю типу, а нове положення з повідомлення приймається плавно, без стрибка.
// Без DOM і three.js: перевіряється в node --test.

/** Типова швидкість, км/год, коли повідомлення її не має (порядок величин для кожного типу). */
export const SPEED_KMH = {
  fpv: 90, shahed: 185, reactive_shahed: 500, uav: 140, drone: 140,
  cruise_missile: 750, missile: 900, kab: 450, avia: 750,
};
/** Найдовше, скільки секунд ціль летить «наосліп» після останньої відомої точки; далі стоїть і чекає оновлення. */
export const COAST_MAX_S = 45;
/** За скільки секунд маркер переходить зі свого поточного місця на нове з повідомлення. */
export const BLEND_S = 2.5;
const KM_PER_DEG = 111.32;

/** Тип моделі на карті для типу цілі з повідомлення. */
export function modelKind(kind){
  const k = String(kind || '').toLowerCase();
  if (k.includes('reactive') || k.includes('jet')) return 'jetshahed';
  if (k.includes('shahed') || k.includes('geran')) return 'shahed';
  if (k.includes('cruise')) return 'cruise';
  if (k.includes('ballistic') || k === 'missile') return 'ballistic';
  if (k.includes('kab')) return 'kab';
  if (k.includes('avia') || k.includes('aircraft') || k.includes('plane')) return 'plane';
  if (k.includes('fpv')) return 'fpv';
  return 'uav';
}

/** Швидкість, км/год: з повідомлення, якщо вона правдоподібна (1..2000), інакше типова для типу. */
export function speedKmh(item){
  const s = Number(item && item.speed);
  if (isFinite(s) && s > 0 && s <= 2000) return s;
  const k = String(item && item.kind || '').toLowerCase();
  return SPEED_KMH[k] || (modelKind(k) === 'shahed' ? SPEED_KMH.shahed : 180);
}

/** Точка, у яку прилетить ціль із (lon, lat) курсом bearing (градуси від півночі за годинниковою) через km кілометрів. */
export function destination(lon, lat, bearing, km){
  const r = (Number(bearing) || 0) * Math.PI / 180;
  const dLat = km * Math.cos(r) / KM_PER_DEG;
  const dLon = km * Math.sin(r) / (KM_PER_DEG * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  return { lon: lon + dLon, lat: lat + dLat };
}

/**
 * Час, до якого належить точка з повідомлення, мс: час останнього спостереження, якщо він правдоподібний
 * (не пізніше прийому й не давніше двох хвилин), інакше час прийому.
 */
export function fixTime(seenMs, recvMs){
  const s = Number(seenMs);
  if (isFinite(s) && s >= recvMs - 120000 && s <= recvMs + 5000) return Math.min(s, recvMs);
  return recvMs;
}

/** Де ціль зараз: від останньої відомої точки fix {lon, lat, t, bearing, speed} летить курсом не довше COAST_MAX_S. */
export function coast(fix, nowMs, maxS = COAST_MAX_S){
  const t = Math.max(0, Math.min(maxS, (nowMs - fix.t) / 1000));
  return destination(fix.lon, fix.lat, fix.bearing, fix.speed * t / 3600);
}

const smooth = x => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/** Найкоротший поворот від курсу a до b, градуси (-180..180]. */
export function turnDeg(a, b){
  let d = ((b - a) % 360 + 540) % 360 - 180;
  if (d === -180) d = 180;
  return d;
}

/** Плавний перехід зі старого місця й курсу на нове за BLEND_S: k = 0 — старе, 1 — нове. */
export function blendPose(from, to, k){
  const s = smooth(k);
  return { lon: from.lon + (to.lon - from.lon) * s, lat: from.lat + (to.lat - from.lat) * s, bearing: (from.bearing + turnDeg(from.bearing, to.bearing) * s + 360) % 360 };
}

/** Крен, градуси (праворуч — додатний), з якого ціль входить у поворот із кутовою швидкістю turnRate °/с. */
export function bankDeg(turnRate, kind){
  const k = kind === 'ballistic' || kind === 'kab' ? 0 : kind === 'fpv' ? 0.6 : 2.2;
  return Math.max(-35, Math.min(35, turnRate * k));
}

/** Детерміноване 0..1 з рядка (ідентифікатора цілі): кожна ціль трохи по-своєму гойдається. */
export function hash01(text){
  let h = 2166136261;
  for (const ch of String(text || '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100000) / 100000;
}
