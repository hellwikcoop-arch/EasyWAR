// Чиста логіка об'ємних хмар 3D-карти: сітка точок погоди над Україною, поле хмарності й вітру з відповідей
// модуля «Погода» (Rust-команда weather_online_fetch, Open-Meteo), процедурний запас без мережі і розкладка
// хмар по клітинках «повітряної» сітки, що зсувається за вітром. Без DOM, three.js і Tauri: перевіряється в node --test.
//
// Мережу ця частина не відкриває: запити робить лише команда модуля «Погода», і Rust пропускає їх тільки тоді,
// коли користувач сам увімкнув у «Погоді» онлайн-оновлення. Назовні йдуть лише координати вузлів цієї сітки
// (однакові для всіх, округлені до 0,01°).

/** Вузли сітки погоди: 8 × 4 = 32 точки від Закарпаття до Донбасу й від Криму до Полісся. */
export const WEATHER_GRID = Object.freeze({ lon0: 22.5, lat0: 44.5, step: 2.5, cols: 8, rows: 4 });
/** Як часто оновлювати поле хмарності, поки карта відкрита й онлайн у «Погоді» ввімкнено. */
export const WEATHER_REFRESH_MINUTES = 60;
/** Клітинка повітряної сітки, км: у кожній — не більше однієї хмари. */
export const CLOUD_CELL_KM = 5;
/** Хмарність без мережі: середня частка неба під хмарами в процедурному полі. */
export const FALLBACK_COVER = 0.4;
const KM_PER_DEG_LAT = 111.32;

const finite = v => typeof v === 'number' && Number.isFinite(v);
const clamp01 = v => Math.min(1, Math.max(0, v));

/** Усі вузли сітки, рядками з півдня на північ. */
export function weatherGridPoints(grid = WEATHER_GRID) {
  const out = [];
  for (let j = 0; j < grid.rows; j++) for (let i = 0; i < grid.cols; i++)
    out.push({ i, j, latitude: grid.lat0 + j * grid.step, longitude: grid.lon0 + i * grid.step });
  return out;
}

/** Метеорологічний напрям (звідки дме, °) і швидкість (м/с) → вектор руху повітря: u на схід, v на північ, м/с. */
export function windVector(speed, fromDeg) {
  if (!finite(speed) || !finite(fromDeg)) return { u: 0, v: 0 };
  const to = (fromDeg + 180) * Math.PI / 180;
  return { u: speed * Math.sin(to), v: speed * Math.cos(to) };
}

/**
 * Поле з відповідей служби: для кожного вузла — хмарність (частка 0..1, нижня важить більше, бо саме вона дає
 * купчасті хмари над містом) і вітер. Вузли без відповіді заповнюються середнім по решті; без жодної відповіді — null.
 */
export function weatherField(observations, grid = WEATHER_GRID) {
  const n = grid.cols * grid.rows, cover = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n), has = new Uint8Array(n);
  let sumC = 0, sumU = 0, sumV = 0, count = 0, newest = '';
  for (const o of observations || []) {
    if (!o || !finite(o.i) || !finite(o.j) || o.i < 0 || o.j < 0 || o.i >= grid.cols || o.j >= grid.rows) continue;
    const total = finite(o.cloud_cover) ? o.cloud_cover / 100 : null, low = finite(o.cloud_cover_low) ? o.cloud_cover_low / 100 : null;
    if (total == null && low == null) continue;
    const k = o.j * grid.cols + o.i, c = clamp01(low == null ? total : total == null ? low : 0.65 * low + 0.35 * total);
    const w = windVector(o.wind_speed, o.wind_direction);
    cover[k] = c; u[k] = w.u; v[k] = w.v; has[k] = 1;
    sumC += c; sumU += w.u; sumV += w.v; count++;
    if (typeof o.time === 'string' && o.time > newest) newest = o.time;
  }
  if (!count) return null;
  for (let k = 0; k < n; k++) if (!has[k]) { cover[k] = sumC / count; u[k] = sumU / count; v[k] = sumV / count; }
  return { grid, cover, u, v, points: count, time: newest };
}

/** Білінійне значення поля в точці; за межами сітки береться найближчий край. */
export function sampleWeather(field, lon, lat) {
  const g = field.grid, x = Math.min(g.cols - 1, Math.max(0, (lon - g.lon0) / g.step)), y = Math.min(g.rows - 1, Math.max(0, (lat - g.lat0) / g.step));
  const i = Math.min(g.cols - 2, Math.floor(x)), j = Math.min(g.rows - 2, Math.floor(y)), fx = x - i, fy = y - j;
  const at = (arr) => {
    const a = arr[j * g.cols + i], b = arr[j * g.cols + i + 1], c = arr[(j + 1) * g.cols + i], d = arr[(j + 1) * g.cols + i + 1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
  return { cover: at(field.cover), u: at(field.u), v: at(field.v) };
}

// Детермінований хеш клітинки → 0..1: та сама клітинка повітря завжди дає ту саму хмару.
export function cellHash(ix, iy, salt = 0) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(salt | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = cellHash(ix, iy, 7), b = cellHash(ix + 1, iy, 7), c = cellHash(ix, iy + 1, 7), d = cellHash(ix + 1, iy + 1, 7);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

/** Процедурна хмарність без мережі: плавні «фронти» розміром ~100 км навколо FALLBACK_COVER. */
export function fallbackCover(lon, lat) {
  const n = 0.6 * valueNoise(lon * 0.9, lat * 1.3) + 0.4 * valueNoise(lon * 2.3 + 11, lat * 3.1 + 5);
  return clamp01(FALLBACK_COVER + (n - 0.5) * 0.9);
}

/** Розмір клітинки повітряної сітки в градусах біля широти lat. */
export function cellDegrees(lat, km = CLOUD_CELL_KM) {
  return { dLat: km / KM_PER_DEG_LAT, dLon: km / (KM_PER_DEG_LAT * Math.cos(lat * Math.PI / 180)) };
}

/**
 * Хмари у вікні навколо (lon, lat) з напівшириною half клітинок. drift — зсув повітря від початку, у градусах
 * {lon, lat}: клітинки рахуються в системі повітря, тож хмари пливуть разом із ним і не «перескакують».
 * coverAt(lon, lat) → 0..1. Кожна хмара — центр, висота основи (м), розмір (км) і зерно для частинок.
 */
export function cloudCells(lon, lat, half, drift, coverAt, km = CLOUD_CELL_KM) {
  const { dLat, dLon } = cellDegrees(lat, km), out = [];
  const ax = Math.floor((lon - drift.lon) / dLon), ay = Math.floor((lat - drift.lat) / dLat);
  for (let iy = ay - half; iy <= ay + half; iy++) for (let ix = ax - half; ix <= ax + half; ix++) {
    const cLon = (ix + 0.2 + 0.6 * cellHash(ix, iy, 1)) * dLon + drift.lon, cLat = (iy + 0.2 + 0.6 * cellHash(ix, iy, 2)) * dLat + drift.lat;
    const cover = coverAt(cLon, cLat);
    if (cellHash(ix, iy, 3) >= cover) continue;
    out.push({ ix, iy, lon: cLon, lat: cLat, base: 1100 + 700 * cellHash(ix, iy, 4), size: (0.45 + 0.55 * cellHash(ix, iy, 5)) * km * (0.7 + 0.5 * cover), seed: cellHash(ix, iy, 6) });
  }
  return out;
}

/** Частинки однієї хмари: зміщення від центру (км на схід і північ), висота над основою (м), радіус (км), яскравість. */
export function cloudPuffs(cloud, maxPuffs = 18) {
  const n = Math.max(6, Math.min(maxPuffs, Math.round(7 + cloud.size * 2.5))), out = [];
  for (let k = 0; k < n; k++) {
    const a = cellHash(cloud.ix * 31 + k, cloud.iy, 11) * Math.PI * 2, r = Math.sqrt(cellHash(cloud.ix, cloud.iy * 17 + k, 12)) * cloud.size * 0.5;
    const up = cellHash(cloud.ix + k, cloud.iy - k, 13);
    out.push({ east: Math.cos(a) * r, north: Math.sin(a) * r * 0.7, height: up * 700 * (1 - r / (cloud.size * 0.5 + 1e-6)) + 120, radius: cloud.size * (0.15 + 0.12 * cellHash(k, cloud.ix, 14)) * (1.15 - 0.4 * up), light: 0.75 + 0.25 * up });
  }
  return out;
}

/** Підпис до кнопки «Хмари»: звідки взято хмарність. */
export function cloudSourceText(field, error) {
  if (field) return `Хмари за погодою Open-Meteo (модуль «Погода»): ${field.points} точок, ${field.time ? field.time.replace('T', ' ') : 'щойно'}`;
  if (error) return 'Хмари процедурні: онлайн-оновлення в модулі «Погода» вимкнено або служба недоступна';
  return 'Хмари процедурні (без мережі)';
}
