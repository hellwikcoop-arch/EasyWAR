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

/**
 * Код погоди WMO → опади: rain 0..1 (мряка слабка, злива й град — найсильніші), storm 1 для грози (95–99).
 * snow 0..1 — снігопад (71–77, 85, 86): слабкий, помірний, сильний, снігові зерна, снігові зливи.
 */
export function precipFromCode(code) {
  if (!finite(code)) return { rain: 0, storm: 0, snow: 0 };
  const RAIN = { 51: 0.2, 53: 0.3, 55: 0.4, 56: 0.35, 57: 0.45, 61: 0.45, 63: 0.7, 65: 1, 66: 0.6, 67: 0.9, 80: 0.55, 81: 0.8, 82: 1, 95: 0.85, 96: 1, 99: 1 };
  const SNOW = { 71: 0.3, 73: 0.6, 75: 1, 77: 0.25, 85: 0.6, 86: 1 };
  return { rain: RAIN[code] || 0, storm: code >= 95 && code <= 99 ? 1 : 0, snow: SNOW[code] || 0 };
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
  const rain = new Float32Array(n), storm = new Float32Array(n), snow = new Float32Array(n);
  const lowA = new Float32Array(n), totalA = new Float32Array(n), base = new Float32Array(n), hasBase = new Uint8Array(n);
  let sumC = 0, sumU = 0, sumV = 0, sumL = 0, sumT = 0, sumB = 0, nB = 0, count = 0, newest = '';
  for (const o of observations || []) {
    if (!o || !finite(o.i) || !finite(o.j) || o.i < 0 || o.j < 0 || o.i >= grid.cols || o.j >= grid.rows) continue;
    const total = finite(o.cloud_cover) ? o.cloud_cover / 100 : null, low = finite(o.cloud_cover_low) ? o.cloud_cover_low / 100 : null;
    if (total == null && low == null) continue;
    const k = o.j * grid.cols + o.i;
    let c = clamp01(low == null ? total : total == null ? low : 0.65 * low + 0.35 * total);
    if (o.weather_code === 0) c = Math.min(c, 0.05); else if (o.weather_code === 1) c = Math.min(c, 0.18);   // «ясно» і «переважно ясно» — неба без хмар
    const lo = clamp01(low == null ? total : low), to = clamp01(total == null ? low : Math.max(total, lo)), b = cloudBaseFromDew(o.temperature, o.dew_point);
    lowA[k] = lo; totalA[k] = to; sumL += lo; sumT += to;
    if (b != null) { base[k] = b; hasBase[k] = 1; sumB += b; nB++; }
    const w = windVector(o.wind_speed, o.wind_direction);
    const pr = precipFromCode(o.weather_code);
    cover[k] = Math.max(c, pr.rain || pr.snow ? 0.6 : 0); u[k] = w.u; v[k] = w.v; rain[k] = pr.rain; storm[k] = pr.storm; snow[k] = pr.snow; has[k] = 1;   // де дощить чи сніжить, там і хмари
    sumC += c; sumU += w.u; sumV += w.v; count++;
    if (typeof o.time === 'string' && o.time > newest) newest = o.time;
  }
  if (!count) return null;
  for (let k = 0; k < n; k++) if (!has[k]) { cover[k] = sumC / count; u[k] = sumU / count; v[k] = sumV / count; lowA[k] = sumL / count; totalA[k] = sumT / count; }   // опади в пропущених вузлах не вигадуються
  for (let k = 0; k < n; k++) if (!hasBase[k]) base[k] = nB ? sumB / nB : DEFAULT_BASE_M;
  return { grid, cover, u, v, rain, storm, snow, low: lowA, total: totalA, base, points: count, time: newest };
}

/** Білінійне значення поля в точці; за межами сітки береться найближчий край. */
export function sampleWeather(field, lon, lat) {
  const g = field.grid, x = Math.min(g.cols - 1, Math.max(0, (lon - g.lon0) / g.step)), y = Math.min(g.rows - 1, Math.max(0, (lat - g.lat0) / g.step));
  const i = Math.min(g.cols - 2, Math.floor(x)), j = Math.min(g.rows - 2, Math.floor(y)), fx = x - i, fy = y - j;
  const at = (arr) => {
    const a = arr[j * g.cols + i], b = arr[j * g.cols + i + 1], c = arr[(j + 1) * g.cols + i], d = arr[(j + 1) * g.cols + i + 1];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
  };
  const out = { cover: at(field.cover), u: at(field.u), v: at(field.v), rain: field.rain ? at(field.rain) : 0, storm: field.storm ? at(field.storm) : 0, snow: field.snow ? at(field.snow) : 0 };
  if (field.low) { out.low = at(field.low); out.total = at(field.total); out.base = at(field.base); }
  return out;
}

/** Нижня межа хмар без даних про вологість, м. */
export const DEFAULT_BASE_M = 1400;

/**
 * Нижня межа купчастих хмар (рівень конденсації), м: ≈125 м на кожен градус між температурою й точкою роси.
 * Без температури або точки роси — null. Обмежено 250–3500 м.
 */
export function cloudBaseFromDew(temperature, dewPoint) {
  if (!finite(temperature) || !finite(dewPoint)) return null;
  return Math.min(3500, Math.max(250, 125 * Math.max(0, temperature - dewPoint)));
}

/** Частка клітинок під хмарами з хмарності 0..1: до 12 % неба — ясно, далі плавно до суцільної. */
export function cloudPresence(cover) {
  if (!(cover > 0.12)) return 0;
  return clamp01((cover - 0.12) / 0.88);
}

/** Види хмар на карті. */
export const CLOUD_TYPES = Object.freeze(['cumulus', 'stratocumulus', 'nimbostratus', 'cumulonimbus', 'altostratus']);

/**
 * Вид хмари з погоди в її клітинці. rain/storm — чи дощить саме ця хмара; low і total — нижня й загальна хмарність;
 * h — хеш клітинки 0..1 для різноманіття. Гроза — купчасто-дощова башта; суцільний дощ — шарувато-дощова пелена;
 * багато загальної хмарності при малій нижній — високошарувата; густа нижня — шарувато-купчаста; інакше — купчаста.
 */
export function cloudType({ cover, low, total, rain = 0, storm = 0 }, h = 0.5) {
  const lo = finite(low) ? low : cover, to = finite(total) ? total : cover;
  if (storm) return 'cumulonimbus';
  if (rain) return cover > 0.55 || h < 0.6 ? 'nimbostratus' : 'cumulus';
  if (to > 0.45 && lo < 0.25 && h < 0.85) return 'altostratus';
  if (lo > 0.62 && h < 0.8) return 'stratocumulus';
  return 'cumulus';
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

/** Погода без мережі: процедурна хмарність, слабкий дощ лише під найщільнішими хмарами, без гроз. */
export function fallbackWeather(lon, lat) {
  const cover = fallbackCover(lon, lat);
  return { cover, rain: cover > 0.72 ? (cover - 0.72) / 0.28 * 0.5 : 0, storm: 0, snow: 0 };
}

/** Розмір клітинки повітряної сітки в градусах біля широти lat. */
export function cellDegrees(lat, km = CLOUD_CELL_KM) {
  return { dLat: km / KM_PER_DEG_LAT, dLon: km / (KM_PER_DEG_LAT * Math.cos(lat * Math.PI / 180)) };
}

const SIZE_BY_TYPE = { cumulus: 1, stratocumulus: 1.35, nimbostratus: 1.75, cumulonimbus: 1.6, altostratus: 1.9 };

/**
 * Хмари у вікні навколо (lon, lat) з напівшириною half клітинок. drift — зсув повітря від початку, у градусах
 * {lon, lat}: клітинки рахуються в системі повітря, тож хмари пливуть разом із ним і не «перескакують».
 * weatherAt(lon, lat) → число 0..1 (хмарність) або {cover, rain, storm}. Кожна хмара — центр, висота основи (м),
 * розмір (км), зерно для частинок і опади: rain 0..1 (сила опадів: дощова хмара темніша й вища), storm — гроза,
 * snow — опади йдуть снігом (де за погодою сніг сильніший за дощ).
 */
export function cloudCells(lon, lat, half, drift, weatherAt, km = CLOUD_CELL_KM) {
  const { dLat, dLon } = cellDegrees(lat, km), out = [];
  const ax = Math.floor((lon - drift.lon) / dLon), ay = Math.floor((lat - drift.lat) / dLat);
  for (let iy = ay - half; iy <= ay + half; iy++) for (let ix = ax - half; ix <= ax + half; ix++) {
    const cLon = (ix + 0.2 + 0.6 * cellHash(ix, iy, 1)) * dLon + drift.lon, cLat = (iy + 0.2 + 0.6 * cellHash(ix, iy, 2)) * dLat + drift.lat;
    const w = weatherAt(cLon, cLat), cover = typeof w === 'number' ? w : w.cover, wetRain = typeof w === 'number' ? 0 : w.rain || 0, stormW = typeof w === 'number' ? 0 : w.storm || 0;
    const snowW = typeof w === 'number' ? 0 : w.snow || 0, rainW = Math.max(wetRain, snowW), snow = snowW > wetRain ? 1 : 0;
    // де дощить, небо майже суцільне; де ясно (хмарність до 12 %) — хмар немає зовсім
    // хмари збиваються в поля й гряди, а не сиплються рівномірно: присутність трохи коливається повільним шумом
    const clump = 0.55 + 0.9 * valueNoise(cLon * 3.1 / km * 5, cLat * 4.3 / km * 5), pc = cloudPresence(cover);
    const presence = Math.max(pc >= 0.95 ? pc : Math.min(1, pc * clump), rainW > 0.05 ? 0.6 + 0.35 * Math.min(1, rainW) : 0);
    if (cellHash(ix, iy, 3) >= presence) continue;
    // дощ іде не з кожної хмари: частка дощових — за інтенсивністю; грозова — з найбільших дощових
    const rain = cellHash(ix, iy, 8) < Math.min(1, rainW * 1.4) ? Math.max(0.25, rainW) : 0;
    const storm = rain && !snow && cellHash(ix, iy, 9) < stormW * 0.6 ? 1 : 0;
    // у дощовому районі й сухі хмари між дощовими — та сама сіра пелена
    const hType = cellHash(ix, iy, 10), type = cloudType({ cover, low: typeof w === 'number' ? cover : w.low, total: typeof w === 'number' ? cover : w.total, rain: rain || (rainW > 0.3 && cover > 0.55 ? rainW : 0), storm }, hType);
    const dew = typeof w === 'number' ? null : w.base, hb = cellHash(ix, iy, 4);
    // нижня межа: з точки роси (як у прогнозі), інакше типова; у кожної хмари трохи своя
    let base = finite(dew) && dew > 0 ? dew * (0.88 + 0.24 * hb) : 1100 + 700 * hb;
    if (type === 'nimbostratus') base = Math.min(base, 500 + 500 * hb);
    else if (type === 'altostratus') base = Math.max(3000, base + 1800) + 900 * hb;
    else if (type === 'cumulonimbus') base = Math.min(base, 600 + 900 * hb);
    const hs = cellHash(ix, iy, 5), kind = SIZE_BY_TYPE[type];
    // розміри дуже різні: поруч із великими купами — дрібні клаптики
    const size = (0.28 + 0.72 * hs * hs) * km * (0.7 + 0.5 * cover) * kind * (1 + 0.2 * rain);
    out.push({ ix, iy, lon: cLon, lat: cLat, base, size, type, seed: cellHash(ix, iy, 6), rain, storm, snow: rain && snow ? 1 : 0 });
  }
  return out;
}

/**
 * Частинки однієї хмари: зміщення від центру (км на схід і північ), висота над основою (м), радіус (км), яскравість,
 * а ще stretch — у скільки разів частинка ширша, ніж висока, alpha — щільність і soft — розмитість краю (туманність).
 * Форма — за видом: купчаста — горбата «цвітна капуста», шарувато-купчаста — пласкі широкі грудки, шарувато-дощова —
 * низька темна пелена, купчасто-дощова — башта з ковадлом, високошарувата — тонка напівпрозора вуаль.
 */
export function cloudPuffs(cloud, maxPuffs = 18) {
  const type = cloud.type || 'cumulus', rain = cloud.rain || 0, out = [];
  const many = type === 'cumulus' ? 1 : type === 'cumulonimbus' ? 1.3 : 1.15;
  const n = Math.max(6, Math.min(maxPuffs, Math.round((7 + cloud.size * 2.5) * many)));
  const R = cloud.size * 0.5;
  for (let k = 0; k < n; k++) {
    const a = cellHash(cloud.ix * 31 + k, cloud.iy, 11) * Math.PI * 2, rr = Math.sqrt(cellHash(cloud.ix, cloud.iy * 17 + k, 12)), r = rr * R;
    const up = cellHash(cloud.ix + k, cloud.iy - k, 13), hk = cellHash(k, cloud.ix, 14), hs = cellHash(cloud.iy + k, cloud.ix - k, 15);
    const p = { east: Math.cos(a) * r, north: Math.sin(a) * r * 0.7, height: 0, radius: 0, light: 0, stretch: 1, alpha: 1, soft: 0.2 };
    if (type === 'cumulonimbus') {
      // башта: до 9 км угору, звужується, а вгорі розпливається ковадлом
      const t = k / (n - 1), top = t > 0.78;
      p.height = 120 + t * 7500; p.east *= top ? 1.6 : 0.55 + 0.3 * (1 - t); p.north *= top ? 1.6 : 0.55 + 0.3 * (1 - t);
      p.radius = cloud.size * (top ? 0.3 : 0.2 + 0.1 * hk); p.stretch = top ? 2.4 : 1.1; p.light = 0.6 - 0.25 * (1 - t); p.soft = top ? 0.5 : 0.25;
    } else if (type === 'nimbostratus') {
      p.height = 60 + up * 350; p.radius = cloud.size * (0.22 + 0.12 * hk); p.stretch = 1.8 + 0.8 * hs; p.light = 0.42 + 0.14 * up; p.soft = 0.55; p.alpha = 0.9;
    } else if (type === 'stratocumulus') {
      p.height = 80 + up * 450 * (1 - rr); p.radius = cloud.size * (0.17 + 0.1 * hk); p.stretch = 1.5 + 0.7 * hs; p.light = 0.8 + 0.15 * up; p.soft = 0.35;
    } else if (type === 'altostratus') {
      p.height = up * 300; p.radius = cloud.size * (0.22 + 0.12 * hk); p.stretch = 2.2 + 1.2 * hs; p.light = 0.92 + 0.08 * up; p.soft = 0.75; p.alpha = 0.35 + 0.2 * hk;
    } else {
      const tall = 1 + 1.2 * rain;   // дощова купчаста вища
      p.height = (up * 900 * (1 - rr)) * tall * (0.6 + 0.8 * cloud.seed) + 120;
      p.radius = cloud.size * (0.15 + 0.12 * hk) * (1.15 - 0.4 * up); p.stretch = 1 + 0.35 * hs; p.light = (0.75 + 0.25 * up) * (1 - 0.5 * rain); p.soft = 0.15 + 0.25 * hs;
    }
    out.push(p);
  }
  return out;
}

/**
 * Дощові смуги під хмарою: точки в межах основи (км від центру) і зерно фази падіння. Скільки смуг — за інтенсивністю й
 * розміром хмари; без дощу — порожньо.
 */
export function rainStreaks(cloud, maxStreaks = 90) {
  if (!cloud.rain) return [];
  const n = Math.min(maxStreaks, Math.round(20 + cloud.rain * cloud.size * 18)), out = [];
  for (let k = 0; k < n; k++) {
    const a = cellHash(cloud.ix * 13 + k, cloud.iy, 21) * Math.PI * 2, r = Math.sqrt(cellHash(cloud.ix, cloud.iy * 7 + k, 22)) * cloud.size * 0.42;
    out.push({ east: Math.cos(a) * r, north: Math.sin(a) * r * 0.7, phase: cellHash(k, cloud.iy + cloud.ix, 23) });
  }
  return out;
}

/** Підпис до кнопки «Хмари»: звідки взято хмарність. */
export function cloudSourceText(field, error) {
  if (field) {
    let wet = 0, storms = 0, snowy = 0; for (let k = 0; k < (field.rain || []).length; k++) { if (field.rain[k] > 0) wet++; if (field.storm[k] > 0) storms++; if (field.snow && field.snow[k] > 0) snowy++; }
    const extra = (storms ? `, гроза в ${storms} точках` : wet ? `, дощ у ${wet} точках` : '') + (snowy ? `, сніг у ${snowy} точках` : '');
    return `Хмари за погодою Open-Meteo (модуль «Погода»): ${field.points} точок${extra}, ${field.time ? field.time.replace('T', ' ') : 'щойно'}`;
  }
  if (error) return 'Хмари процедурні: онлайн-оновлення в модулі «Погода» вимкнено або служба недоступна';
  return 'Хмари процедурні (без мережі)';
}

// Румби як у модулі «Погода» (src/workspace/weather/weather-core.js): та сама скоропис без крапок.
const COMPASS = ['Пн', 'ПнСх', 'Сх', 'ПдСх', 'Пд', 'ПдЗх', 'Зх', 'ПнЗх'];

/**
 * Вітер для показу на карті — КУДИ дме, як і в модулі «Погода» (правило власника): u, v — складові руху повітря
 * на схід і північ, м/с. Повертає швидкість, напрям «куди» в градусах від півночі за годинниковою стрілкою, румб і підпис.
 */
export function windText(u, v) {
  if (!finite(u) || !finite(v)) return { speed: 0, toward: null, point: '', text: 'вітер невідомий' };
  const speed = Math.hypot(u, v);
  if (speed < 0.3) return { speed, toward: null, point: '', text: 'штиль' };
  const toward = Math.round(((Math.atan2(u, v) * 180 / Math.PI) + 360) % 360) % 360;
  const point = COMPASS[Math.round(toward / 45) % 8];
  return { speed, toward, point, text: `дме на ${point} (${toward}°), ${speed < 10 ? speed.toFixed(1).replace('.', ',') : Math.round(speed)} м/с` };
}

/**
 * Швидкість частинок потоку вітру на карті, одиниць сцени за секунду: пропорційна вітру й відстані камери, щоб
 * 5 м/с перетинали видиму ділянку за кілька секунд на будь-якому масштабі; dist — відстань камери до цілі.
 */
export function windFlowSpeed(speedMs, dist) {
  return Math.max(0, speedMs) * Math.max(dist, 0.004) * 0.018;
}
