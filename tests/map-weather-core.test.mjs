import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  WEATHER_GRID, weatherGridPoints, windVector, weatherField, sampleWeather, cellHash, fallbackCover,
  cellDegrees, cloudCells, cloudPuffs, cloudPresence, cloudBaseFromDew, cloudType, CLOUD_TYPES, cloudSourceText, precipFromCode, fallbackWeather, rainStreaks, windText, windFlowSpeed,
} from '../src/map-weather-core.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('сітка погоди: 32 вузли над Україною, у межах 22,5–40° сх. д. і 44,5–52° пн. ш.', () => {
  const pts = weatherGridPoints();
  assert.equal(pts.length, WEATHER_GRID.cols * WEATHER_GRID.rows);
  assert.equal(pts.length, 32);
  for (const p of pts) {
    assert.ok(p.longitude >= 22.5 && p.longitude <= 40);
    assert.ok(p.latitude >= 44.5 && p.latitude <= 52);
  }
});

test('windVector: західний вітер (дме з 270°) несе повітря на схід', () => {
  const w = windVector(10, 270);
  assert.ok(near(w.u, 10) && near(w.v, 0, 1e-9));
  const n = windVector(5, 0);   // північний вітер несе на південь
  assert.ok(near(n.v, -5) && near(n.u, 0, 1e-9));
  assert.deepEqual(windVector(null, 90), { u: 0, v: 0 });
});

test('weatherField: нижня хмарність важить більше, пропуски заповнюються середнім, без відповідей — null', () => {
  assert.equal(weatherField([]), null);
  assert.equal(weatherField([{ i: 0, j: 0 }]), null, 'без хмарності вузол не рахується');
  const f = weatherField([
    { i: 0, j: 0, cloud_cover: 100, cloud_cover_low: 0, wind_speed: 4, wind_direction: 270, time: '2026-12-05T13:00' },
    { i: 1, j: 0, cloud_cover: 40, cloud_cover_low: 80, wind_speed: 4, wind_direction: 270, time: '2026-12-05T14:00' },
    { i: 99, j: 0, cloud_cover: 50 },   // поза сіткою — відкидається
  ]);
  assert.equal(f.points, 2);
  assert.ok(near(f.cover[0], 0.35, 1e-6));
  assert.ok(near(f.cover[1], 0.65 * 0.8 + 0.35 * 0.4, 1e-6));
  assert.ok(near(f.cover[5], (f.cover[0] + f.cover[1]) / 2, 1e-6), 'вузол без відповіді — середнє');
  assert.equal(f.time, '2026-12-05T14:00');
  assert.ok(near(f.u[3], 4, 1e-5));
});

test('sampleWeather: у вузлі — значення вузла, між вузлами — плавно, за межами — край', () => {
  const obs = weatherGridPoints().map(p => ({ i: p.i, j: p.j, cloud_cover: p.i * 10, cloud_cover_low: p.i * 10, wind_speed: 0, wind_direction: 0 }));
  const f = weatherField(obs);
  assert.ok(near(sampleWeather(f, 25, 47).cover, 0.1, 1e-5));
  assert.ok(near(sampleWeather(f, 26.25, 47).cover, 0.15, 1e-5));
  assert.ok(near(sampleWeather(f, 10, 47).cover, 0, 1e-5));
  assert.ok(near(sampleWeather(f, 60, 60).cover, 0.7, 1e-5));
});

test('хмари в клітинках: детерміновані, густіші при більшій хмарності, пливуть разом із повітрям', () => {
  assert.equal(cellHash(3, 4, 1), cellHash(3, 4, 1));
  assert.notEqual(cellHash(3, 4, 1), cellHash(4, 3, 1));
  for (let k = 0; k < 50; k++) { const h = cellHash(k, -k, 2); assert.ok(h >= 0 && h < 1); }
  const none = cloudCells(35, 48.5, 6, { lon: 0, lat: 0 }, () => 0);
  const half = cloudCells(35, 48.5, 6, { lon: 0, lat: 0 }, () => 0.5);
  const full = cloudCells(35, 48.5, 6, { lon: 0, lat: 0 }, () => 1);
  assert.equal(none.length, 0);
  assert.equal(full.length, 13 * 13);
  assert.ok(half.length > 40 && half.length < 130, `приблизно половина клітинок: ${half.length}`);
  for (const c of full) { assert.ok(c.base >= 1100 && c.base <= 1800); assert.ok(c.size > 0 && c.size < 9); assert.ok(['cumulus', 'stratocumulus'].includes(c.type)); }
  // зсув повітря на одну клітинку переносить ту саму хмару на одну клітинку далі
  const { dLon } = cellDegrees(48.5);
  const moved = cloudCells(35 + dLon, 48.5, 6, { lon: dLon, lat: 0 }, () => 0.5);
  const a = half.find(c => c.ix === half[0].ix && c.iy === half[0].iy), b = moved.find(c => c.ix === a.ix && c.iy === a.iy);
  assert.ok(b && near(b.lon - a.lon, dLon, 1e-9) && near(b.lat, a.lat, 1e-12));
});

test('частинки хмари: від 6 до 18, у межах хмари, вищі — менші й світліші', () => {
  const c = cloudCells(35, 48.5, 4, { lon: 0, lat: 0 }, () => ({ cover: 0.5, low: 0.5, total: 0.5 })).find(x => x.type === 'cumulus');
  assert.equal(c.type, 'cumulus');
  const puffs = cloudPuffs(c);
  assert.ok(puffs.length >= 6 && puffs.length <= 18);
  for (const p of puffs) {
    assert.ok(Math.hypot(p.east, p.north) <= c.size * 0.5 + 1e-9);
    assert.ok(p.height >= 120 && p.height <= 3500);
    assert.ok(p.radius > 0 && p.light >= 0.75 && p.light <= 1);
  }
});

test('процедурна хмарність у межах 0..1 і змінюється по країні', () => {
  const v = [];
  for (let lon = 23; lon < 40; lon += 1.7) for (let lat = 45; lat < 52; lat += 1.1) v.push(fallbackCover(lon, lat));
  for (const x of v) assert.ok(x >= 0 && x <= 1);
  assert.ok(Math.max(...v) - Math.min(...v) > 0.2);
});

test('підпис джерела хмар і зв’язок із картою: модуль «Погода», без власних мережевих запитів', () => {
  assert.match(cloudSourceText({ points: 32, time: '2026-12-05T14:00' }), /Open-Meteo.*32 точок.*2026-12-05 14:00/);
  assert.match(cloudSourceText(null, 'denied'), /процедурні.*«Погода»/);
  const core = readFileSync(new URL('../src/map-weather-core.js', import.meta.url), 'utf8');
  assert.doesNotMatch(core, /fetch\(|XMLHttpRequest|https?:\/\//, 'ядро не ходить у мережу');
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /from '\.\/map-weather-core\.js'/);
  assert.match(app, /invoke\('weather_online_fetch', \{latitude:p\.latitude, longitude:p\.longitude\}\)/);
  assert.doesNotMatch(app, /api\.open-meteo\.com|fetch\(['"`]https/, 'карта не звертається до служби напряму, лише через команду модуля «Погода»');
});

test('опади з коду погоди WMO: мряка слабша за зливу, гроза 95–99, сніг окремо від дощу, ясно — без опадів', () => {
  assert.deepEqual(precipFromCode(0), { rain: 0, storm: 0, snow: 0 });
  assert.deepEqual(precipFromCode(73), { rain: 0, storm: 0, snow: 0.6 });
  assert.deepEqual(precipFromCode(null), { rain: 0, storm: 0, snow: 0 });
  assert.ok(precipFromCode(71).snow < precipFromCode(75).snow && precipFromCode(86).snow === 1);
  assert.ok(precipFromCode(51).rain < precipFromCode(63).rain && precipFromCode(63).rain < precipFromCode(82).rain);
  assert.equal(precipFromCode(95).storm, 1); assert.equal(precipFromCode(99).storm, 1); assert.equal(precipFromCode(65).storm, 0);
});

test('поле з опадами: дощ і гроза у вузлах, хмарність під дощем не нижча 0,6, у пропусках опадів немає', () => {
  const f = weatherField([
    { i: 0, j: 0, cloud_cover: 20, cloud_cover_low: 10, weather_code: 95, wind_speed: 3, wind_direction: 200 },
    { i: 1, j: 0, cloud_cover: 90, cloud_cover_low: 90, weather_code: 3 },
  ]);
  assert.equal(f.storm[0], 1); assert.ok(f.rain[0] > 0.8); assert.ok(f.cover[0] >= 0.6);
  assert.equal(f.rain[1], 0); assert.equal(f.rain[2], 0, 'вузол без відповіді — без дощу');
  const s = sampleWeather(f, 23.75, 44.5);
  assert.ok(s.rain > 0 && s.rain < f.rain[0] && s.storm > 0 && s.storm < 1, 'між вузлами — плавно');
});

test('дощові й грозові хмари: частина хмар дощить, грозові — лише серед дощових, смуги під дощовою хмарою', () => {
  const wet = cloudCells(35, 48.5, 8, { lon: 0, lat: 0 }, () => ({ cover: 1, rain: 0.7, storm: 1 }));
  const dry = cloudCells(35, 48.5, 8, { lon: 0, lat: 0 }, () => ({ cover: 1, rain: 0, storm: 0 }));
  const rainy = wet.filter(c => c.rain > 0), stormy = wet.filter(c => c.storm);
  assert.ok(rainy.length > wet.length * 0.6, `більшість хмар дощить: ${rainy.length}/${wet.length}`);
  assert.ok(stormy.length > 0 && stormy.every(c => c.rain > 0), 'гроза лише з дощової хмари');
  assert.ok(dry.every(c => !c.rain && !c.storm));
  assert.equal(rainStreaks(dry[0]).length, 0);
  const st = rainStreaks(rainy[0]);
  assert.ok(st.length >= 20 && st.length <= 90);
  for (const p of st) { assert.ok(Math.hypot(p.east, p.north) <= rainy[0].size * 0.42 + 1e-9); assert.ok(p.phase >= 0 && p.phase < 1); }
  const tower = cloudPuffs(stormy[0]), flat = cloudPuffs(dry[0]);
  assert.ok(Math.max(...tower.map(p => p.height)) > Math.max(...flat.map(p => p.height)), 'грозова хмара вища');
  assert.ok(Math.max(...tower.map(p => p.light)) < 0.8, 'дощова хмара темніша');
  const fb = fallbackWeather(30, 49); assert.equal(fb.storm, 0); assert.ok(fb.rain >= 0 && fb.rain <= 0.5);
  assert.match(cloudSourceText({ points: 32, rain: new Float32Array([0.5, 0]), storm: new Float32Array([1, 0]) }), /гроза в 1 точках/);
});

test('карта малює дощ і блискавки з поля погоди', () => {
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /fallbackWeather/, 'без мережі опади теж процедурні');
  assert.match(app, /rainStreaks\(c, 40\)/, 'смуги дощу будуються під дощовими хмарами');
  assert.match(app, /attribute vec4 aRain;/);
  assert.match(app, /if \(c\.storm\)\{[^\n]*storms\.push/, 'блискавки — лише з грозових хмар');
  assert.match(app, /uFlash/, 'спалах підсвічує хмари');
  assert.match(app, /if \(!reduced\) lightning\(/, 'без анімації (зменшений рух) блискавок немає');
  assert.doesNotMatch(app, /smoothstep\(1\.0, 0\.(55|88)/, 'smoothstep з оберненими межами не визначений у GLSL');
});

test('вітер на карті показуємо КУДИ дме, як у модулі «Погода»', () => {
  const w = windVector(5, 270);            // із заходу → дме на схід
  const t = windText(w.u, w.v);
  assert.equal(t.toward, 90); assert.equal(t.point, 'Сх'); assert.match(t.text, /^дме на Сх \(90°\), 5,0 м\/с$/);
  assert.equal(windText(...Object.values(windVector(3, 45))).point, 'ПдЗх', 'з північного сходу → на південний захід');
  assert.equal(windText(0.1, 0).text, 'штиль');
  assert.equal(windText(NaN, 1).toward, null);
  assert.ok(windFlowSpeed(10, 1) > windFlowSpeed(5, 1) && windFlowSpeed(5, 2) > windFlowSpeed(5, 1));
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /const WindFlow = /);
  assert.match(app, /Clouds3D\.wind\(/, 'потік бере той самий вітер, що несе хмари');
  assert.match(app, /'ukr3d\.wind'/);
  const html = readFileSync(new URL('../src/map.html', import.meta.url), 'utf8');
  assert.match(html, /id="t-wind"/); assert.match(html, /id="windbox"/);
});

test('снігопад: хмари зі снігом сніжать, а не дощать, гроз у снігу немає, у підписі — сніг', () => {
  const f = weatherField([{ i: 0, j: 0, cloud_cover: 10, cloud_cover_low: 10, weather_code: 75 }, { i: 1, j: 0, cloud_cover: 50, weather_code: 63 }]);
  assert.equal(f.snow[0], 1); assert.equal(f.rain[0], 0); assert.ok(f.cover[0] >= 0.6, 'де сніжить, там хмари');
  assert.ok(sampleWeather(f, 23.75, 44.5).snow > 0);
  const snowy = cloudCells(35, 48.5, 8, { lon: 0, lat: 0 }, () => ({ cover: 1, rain: 0, storm: 1, snow: 0.8 }));
  const falling = snowy.filter(c => c.rain > 0);
  assert.ok(falling.length > snowy.length * 0.6 && falling.every(c => c.snow === 1 && !c.storm));
  assert.ok(rainStreaks(falling[0]).length > 0, 'снігові смуги будуються тим самим шляхом');
  assert.ok(cloudCells(35, 48.5, 8, { lon: 0, lat: 0 }, () => ({ cover: 1, rain: 0.7, storm: 0, snow: 0.2 })).every(c => !c.snow), 'де дощ сильніший — дощ');
  assert.match(cloudSourceText(f), /сніг у 1 точках/);
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /attribute vec4 aRainSeed;/); assert.match(app, /vSnow/, 'карта малює сніг пластівцями');
});

test('ясно — без хмар, похмуро — суцільно; «ясно» з коду погоди гасить хмарність', () => {
  assert.equal(cloudPresence(0.1), 0); assert.equal(cloudPresence(1), 1); assert.ok(cloudPresence(0.5) > 0.3 && cloudPresence(0.5) < 0.6);
  assert.equal(cloudCells(35, 48.5, 8, { lon: 0, lat: 0 }, () => 0.1).length, 0, 'до 12 % неба — жодної хмари');
  const f = weatherField([
    { i: 0, j: 0, cloud_cover: 40, cloud_cover_low: 30, weather_code: 0 },
    { i: 1, j: 0, cloud_cover: 100, cloud_cover_low: 100, weather_code: 61 },
  ]);
  assert.ok(f.cover[0] <= 0.0501, 'код 0 «ясно»'); assert.ok(f.rain[1] > 0);
  const clear = cloudCells(22.5, 44.5, 4, { lon: 0, lat: 0 }, (lo, la) => sampleWeather(f, 22.5, 44.5));
  const wet = cloudCells(25, 44.5, 4, { lon: 0, lat: 0 }, (lo, la) => sampleWeather(f, 25, 44.5));
  assert.equal(clear.length, 0, 'там, де ясно, хмар немає');
  assert.ok(wet.length > 81 * 0.6 && wet.some(c => c.rain > 0), 'де дощ — майже суцільно і дощить');
});

test('нижня межа хмар — з точки роси, як у прогнозі: 125 м на градус', () => {
  assert.equal(cloudBaseFromDew(10, 6), 500); assert.equal(cloudBaseFromDew(20, 4), 2000);
  assert.equal(cloudBaseFromDew(null, 4), null); assert.equal(cloudBaseFromDew(30, -20), 3500); assert.equal(cloudBaseFromDew(5, 5), 250);
  const f = weatherField(weatherGridPoints().map(p => ({ i: p.i, j: p.j, cloud_cover: 60, cloud_cover_low: 60, temperature: 18, dew_point: 2 })));
  assert.ok(near(f.base[0], 2000, 1e-3));
  const cs = cloudCells(30, 48, 6, { lon: 0, lat: 0 }, (lo, la) => sampleWeather(f, lo, la)).filter(c => c.type === 'cumulus');
  assert.ok(cs.length > 5 && cs.every(c => c.base >= 2000 * 0.88 - 1 && c.base <= 2000 * 1.12 + 1), 'основи купчастих — біля 2000 м');
});

test('різні хмари: вид за погодою, різні розміри й форми частинок', () => {
  assert.equal(cloudType({ cover: 1, rain: 0.7, storm: 1 }), 'cumulonimbus');
  assert.equal(cloudType({ cover: 0.9, rain: 0.5 }), 'nimbostratus');
  assert.equal(cloudType({ cover: 0.6, low: 0.1, total: 0.9 }, 0.3), 'altostratus');
  assert.equal(cloudType({ cover: 0.8, low: 0.8, total: 0.8 }, 0.3), 'stratocumulus');
  assert.equal(cloudType({ cover: 0.4, low: 0.4, total: 0.4 }, 0.3), 'cumulus');
  for (const t of ['cumulus', 'stratocumulus', 'nimbostratus', 'cumulonimbus', 'altostratus']) assert.ok(CLOUD_TYPES.includes(t));
  const cs = cloudCells(35, 48.5, 8, { lon: 0, lat: 0 }, () => ({ cover: 0.7, low: 0.5, total: 0.7 }));
  const sizes = cs.map(c => c.size);
  assert.ok(Math.max(...sizes) / Math.min(...sizes) > 2.5, 'поруч і великі купи, і дрібні клаптики');
  const mk = type => ({ ix: 3, iy: 4, size: 4, seed: 0.5, type, rain: type === 'nimbostratus' || type === 'cumulonimbus' ? 0.6 : 0 });
  const tower = cloudPuffs(mk('cumulonimbus')), veil = cloudPuffs(mk('altostratus')), sheet = cloudPuffs(mk('nimbostratus')), heap = cloudPuffs(mk('cumulus'));
  assert.ok(Math.max(...tower.map(p => p.height)) > 5000, 'грозова башта вище 5 км');
  assert.ok(veil.every(p => p.alpha < 0.6 && p.stretch > 2 && p.soft > 0.6), 'вуаль тонка, широка й розмита');
  assert.ok(sheet.every(p => p.light < 0.65 && p.height < 450), 'дощова пелена низька й темна');
  assert.ok(heap.every(p => p.stretch < 1.4 && p.alpha === 1), 'купчаста — щільна й округла');
});
