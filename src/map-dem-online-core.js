// Чиста логіка онлайн-рельєфу 3D-карти: справжня форма поверхні (~25 м) довкола точки огляду з відкритих
// висот Mapzen Terrain Tiles (AWS Open Data, формат Terrarium). Вбудована сітка висот має ~600 м на піксель,
// тож карта зберігає лише ПОПРАВКУ «справжня висота − вбудована» у квадраті довкола цілі й додає її в шейдерах
// рельєфу, будинків, доріг і дерев. Без DOM і three.js: перевіряється в node --test.

/** Джерело висот: без ключа, CORS дозволено, ліцензія — див. src/models/CREDITS.md (Mapzen Terrain Tiles). */
export const DEM_SOURCE = {
  id: 'terrarium',
  host: 'https://elevation-tiles-prod.s3.amazonaws.com',
  url: (z, x, y) => `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${z}/${x}/${y}.png`,
  zoom: 12,       // ≈ 25 м на піксель на широті України; джерело всередині — SRTM 1″ (≈ 30 м)
  size: 256,
  attr: 'Висоти: Mapzen Terrain Tiles (AWS Open Data; SRTM, NASA)',
};
/** Сторона квадрата поправки, метри, і кількість текселів у ньому. */
export const DEM_WINDOW_M = 14000;
export const DEM_GRID = 512;
/** Частка сторони біля краю, де поправка плавно згасає до нуля (без сходинки на межі квадрата). */
export const DEM_FADE = 0.16;

/** Висота в метрах з пікселя Terrarium: R·256 + G + B/256 − 32768. */
export function decodeTerrarium(r, g, b){
  return r * 256 + g + b / 256 - 32768;
}

/** Дробові координати тайла веб-Меркатора для (lon, lat) на зумі z. */
export function lonLatToTile(lon, lat, z){
  const n = 2 ** z, la = Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180;
  return { x: (lon + 180) / 360 * n, y: (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n };
}

/** Тайли зуму z, що покривають прямокутник [lon0, lon1] × [lat0, lat1]: [{z, x, y, key}]. */
export function tilesForBox(lon0, lat0, lon1, lat1, z){
  const a = lonLatToTile(lon0, lat1, z), b = lonLatToTile(lon1, lat0, z), out = [];
  for (let y = Math.floor(a.y); y <= Math.floor(b.y); y++) for (let x = Math.floor(a.x); x <= Math.floor(b.x); x++) out.push({ z, x, y, key: `${z}/${x}/${y}` });
  return out;
}

/**
 * Білінійна висота з мозаїки тайлів: get(key) повертає Float32Array size² метрів або null (тайл ще не прийшов).
 * Повертає null, якщо бракує хоч одного з потрібних тайлів.
 */
export function sampleMosaic(get, lon, lat, z = DEM_SOURCE.zoom, size = DEM_SOURCE.size){
  const t = lonLatToTile(lon, lat, z), px = t.x * size - 0.5, py = t.y * size - 0.5;
  const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0;
  let acc = 0;
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++){
    const gx = x0 + i, gy = y0 + j, tx = Math.floor(gx / size), ty = Math.floor(gy / size);
    const tile = get(`${z}/${tx}/${ty}`);
    if (!tile) return null;
    const w = (i ? fx : 1 - fx) * (j ? fy : 1 - fy);
    acc += tile[(gy - ty * size) * size + (gx - tx * size)] * w;
  }
  return acc;
}

/** Вага поправки в точці квадрата (u, v ∈ 0..1): 1 усередині, плавно до 0 у смузі fade біля краю. */
export function edgeFade(u, v, fade = DEM_FADE){
  const d = Math.min(u, 1 - u, v, 1 - v);
  if (d <= 0) return 0;
  const t = Math.min(1, d / fade);
  return t * t * (3 - 2 * t);
}

/**
 * Квадрат поправки в координатах сцени. rect = {x0, z0, size} (одиниці сцени), n — текселів на сторону.
 * inv(x, z) → [lon, lat]; real(lon, lat) → метри або null; coarse(lon, lat) → вбудована висота, метри.
 * Довгота й широта рахуються точно лише у вузлах ґратки lattice × lattice і далі інтерполюються:
 * проєкція плавна, а точне обернення в кожному текселі коштувало б учетверо дорожче.
 * Тексель (i, j) лежить у data[j*n + i] з центром x0 + (i + 0.5)/n·size, z0 + (j + 0.5)/n·size.
 * Повертає {data, missing}: missing — частка текселів, для яких справжньої висоти ще немає (там поправка 0).
 */
export function buildDelta({ rect, n = DEM_GRID, inv, real, coarse, lattice = 32, fade = DEM_FADE }){
  const L = lattice + 1, lon = new Float64Array(L * L), lat = new Float64Array(L * L);
  for (let j = 0; j < L; j++) for (let i = 0; i < L; i++){
    const p = inv(rect.x0 + i / lattice * rect.size, rect.z0 + j / lattice * rect.size);
    lon[j * L + i] = p[0]; lat[j * L + i] = p[1];
  }
  const data = new Float32Array(n * n);
  let missing = 0;
  for (let j = 0; j < n; j++){
    const v = (j + 0.5) / n, gy = v * lattice, jy = Math.min(lattice - 1, Math.floor(gy)), fy = gy - jy;
    for (let i = 0; i < n; i++){
      const u = (i + 0.5) / n, w = edgeFade(u, v, fade);
      if (w <= 0) continue;
      const gx = u * lattice, ix = Math.min(lattice - 1, Math.floor(gx)), fx = gx - ix, k = jy * L + ix;
      const lo = (lon[k] * (1 - fx) + lon[k + 1] * fx) * (1 - fy) + (lon[k + L] * (1 - fx) + lon[k + L + 1] * fx) * fy;
      const la = (lat[k] * (1 - fx) + lat[k + 1] * fx) * (1 - fy) + (lat[k + L] * (1 - fx) + lat[k + L + 1] * fx) * fy;
      const h = real(lo, la);
      if (h == null){ missing++; continue; }
      data[j * n + i] = (Math.max(0, h) - coarse(lo, la)) * w;   // море й нижче нуля вбудована сітка теж тримає на нулі
    }
  }
  return { data, missing: missing / (n * n) };
}

/** Білінійна поправка (метри) у точці сцени (x, z) з квадрата {data, n, rect}; поза квадратом — 0. */
export function sampleDelta(win, x, z){
  if (!win) return 0;
  const { data, n, rect } = win, px = (x - rect.x0) / rect.size * n - 0.5, py = (z - rect.z0) / rect.size * n - 0.5;
  if (px < -0.5 || py < -0.5 || px > n - 0.5 || py > n - 0.5) return 0;
  const x0 = Math.max(0, Math.min(n - 2, Math.floor(px))), y0 = Math.max(0, Math.min(n - 2, Math.floor(py)));
  const fx = Math.max(0, Math.min(1, px - x0)), fy = Math.max(0, Math.min(1, py - y0)), i = y0 * n + x0;
  return data[i] * (1 - fx) * (1 - fy) + data[i + 1] * fx * (1 - fy) + data[i + n] * (1 - fx) * fy + data[i + n + 1] * fx * fy;
}

/** Чи треба перебудувати квадрат: ціль відійшла від його центру далі за чверть сторони (усе одно лишається в «чистій» зоні). */
export function needsRecentre(rect, x, z){
  if (!rect) return true;
  const cx = rect.x0 + rect.size / 2, cz = rect.z0 + rect.size / 2;
  return Math.max(Math.abs(x - cx), Math.abs(z - cz)) > rect.size / 4;
}
