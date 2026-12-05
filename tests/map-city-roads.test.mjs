import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const readSrc = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');

function loadGeoCoreIsolated() {
  const code = readSrc('map-app.js');
  const start = code.indexOf('function geoCore(){');
  let depth = 0, end = start;
  for (let i = code.indexOf('{', start); i < code.length; i++) {
    if (code[i] === '{') depth++;
    else if (code[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  return new vm.Script(`(${code.slice(start, end)})`).runInNewContext({ Math, Float32Array, Float64Array, Uint32Array, Uint8Array, Uint16Array, DataView, Error, String });
}

// Пакет DNR1: 'DNR1', u32 кількість, для кожної дороги u8 клас, u16 n, n × (u16 x, u16 y) у метрах від північно-західного кута
function packRoads(ways) {
  const bytes = [0x44, 0x4e, 0x52, 0x31, ways.length & 255, (ways.length >> 8) & 255, 0, 0];
  for (const [cls, pts] of ways) {
    bytes.push(cls, pts.length & 255, pts.length >> 8);
    for (const [x, y] of pts) bytes.push(x & 255, x >> 8, y & 255, y >> 8);
  }
  return new Uint8Array(bytes);
}

test('buildRoads: стрічки доріг із пакета DNR1 — дві вершини на точку, u уздовж у плитках, v упоперек 0..1, підрозбиття довгих сегментів', () => {
  const core = loadGeoCoreIsolated()();
  core.setup({ w: 2048, h: 1398, lon0: 21.9, lon1: 40.5, lat0: 44.05, lat1: 52.5, sp1: 45.7, sp2: 51, scale: 1 / 68900 });
  core.setHeights(new Float32Array(2048 * 1398).fill(120));
  const u8 = packRoads([
    [0, [[1000, 1000], [1400, 1000]]],          // магістраль 400 м → 5 сегментів по 80 м
    [4, [[2000, 2000], [2000, 2030], [2030, 2060]]],
    [2, [[3000, 3000]]],                        // одна точка — стрічки немає
  ]);
  const r = core.buildRoads(u8, { b: [34.85, 35.25, 48.37, 48.56], lonM: 73800 }, { widths: [14, 11, 9, 7, 5.5], tile: 12, maxSeg: 80 });
  assert.equal(r.count, 3);
  const points = r.pos.length / 6;
  assert.equal(points, 6 + 3, 'магістраль: 6 точок після підрозбиття, вулиця: 3');
  assert.equal(r.idx.length, (points - 2) * 6, 'по два трикутники на сегмент');
  assert.equal(r.grd.length, points * 2);
  for (let i = 0; i < r.pos.length; i++) assert.ok(Number.isFinite(r.pos[i]), 'без NaN');
  for (let i = 0; i < r.grd.length; i++) assert.equal(r.grd[i], 120, 'висота ґрунту з рельєфу');
  // u росте вздовж магістралі: кінець 400 м / 12 м = 33,3 плитки; v чергується 0 і 1
  assert.ok(Math.abs(r.uv[5 * 4] - 400 / 12) < 1e-3, `u наприкінці магістралі: ${r.uv[5 * 4]}`);
  assert.equal(r.uv[1], 0); assert.equal(r.uv[3], 1);
  // ширина магістралі 14 м: відстань між лівою й правою вершинами ≈ 14 м у сценних одиницях
  const dx = r.pos[0] - r.pos[3], dz = r.pos[2] - r.pos[5];
  assert.ok(Math.abs(Math.hypot(dx, dz) * 68900 - 14) < 0.5, `ширина ≈ 14 м: ${Math.hypot(dx, dz) * 68900}`);
  // кожен трикутник дивиться вгору (+y): інакше стрічку відсікає відбраковування задніх граней і доріг не видно
  for (let t = 0; t < r.idx.length; t += 3) {
    const [a, b, c] = [r.idx[t], r.idx[t + 1], r.idx[t + 2]].map(i => [r.pos[i * 3], r.pos[i * 3 + 2]]);
    const ny = (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1]);
    assert.ok(ny > 0, `трикутник ${t / 3} дивиться вниз`);
  }
  assert.throws(() => core.buildRoads(new Uint8Array([1, 2, 3, 4, 0, 0, 0, 0]), { b: [34.85, 35.25, 48.37, 48.56], lonM: 73800 }, { widths: [5] }), /формат доріг/);
});

test('дороги міст: пакети зареєстровано в cities3d.json, текстура асфальту є, карта їх підключає', () => {
  const cities = JSON.parse(readFileSync(new URL('../src/public/map-assets/cities3d.json', import.meta.url), 'utf8'));
  for (const c of cities) if (c.roads) {
    const buf = readFileSync(new URL(`../src/public/map-assets/${c.roads}`, import.meta.url));
    assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG', `${c.roads}: PNG-контейнер`);
    assert.ok(buf.length < 1_500_000, `${c.roads}: не більше 1,5 МБ`);
  }
  assert.ok(cities.some(c => c.roads), 'хоча б одне місто має дороги');
  const asphalt = readFileSync(new URL('../src/public/map-assets/road_asphalt.jpg', import.meta.url));
  assert.ok(asphalt.length > 2000 && asphalt.length < 200_000);
  const js = readSrc('map-app.js');
  // асфальт: темний, розмітка вздовж дороги (u уздовж, а запечене зображення — по висоті), той самий у «Мапі»
  assert.match(js, /tex\.center\.set\(0\.5, 0\.5\); tex\.rotation = Math\.PI\/2;/);
  assert.match(js, /roadAsphalt\.map = tex; roadMap\.map = tex;/);
  assert.match(js, /controls\.minDistance = 0\.004;/);
  assert.match(js, /const ROAD_WIDTHS = \[14, 11, 9, 7, 5\.5, 4, 3, 2\], ROAD_TILE = 12, ROAD_LIFT = 1\.3, PATH_LIFT = 1\.15;/);
  assert.match(js, /maxCls:PATH_CLS - 1\}/); assert.match(js, /minCls:PATH_CLS\}/);
  assert.match(js, /if \(c\.pathMesh\)\{ scene\.remove\(c\.pathMesh\); c\.pathMesh\.geometry\.dispose\(\); c\.pathMesh = null; \}/);
  assert.match(js, /if \(c\.pathMesh\) c\.pathMesh\.material = pm;/);
  assert.match(js, /const blob = await loadBlob\(c\.roads\)/); assert.match(js, /Geo\.call\('roads', \{blob, c:cc,/);
  assert.match(js, /if \(c\.roadMesh\)\{ scene\.remove\(c\.roadMesh\); c\.roadMesh\.geometry\.dispose\(\); c\.roadMesh = null; \}/);
  assert.match(js, /if \(c\.roadMesh\) c\.roadMesh\.material = rm;/);
  // кнопка HD вмикає знімки одним кліком, поповер з джерелом відкриває кнопка налаштувань
  assert.match(js, /btnHd\.addEventListener\('click', \(\) => setEnabled\(!enabled\)\)/);
  const html = readSrc('map.html');
  assert.match(html, /<button class="tog hd-opt" id="t-hd-opt" aria-expanded="false" aria-controls="pop-hd"/);
});

test('buildRoads: вулиці й доріжки — окремі сітки за класом (minCls/maxCls), індекси рахуються лише для взятих доріг', () => {
  const core = loadGeoCoreIsolated()();
  core.setup({ w: 2048, h: 1398, lon0: 21.9, lon1: 40.5, lat0: 44.05, lat1: 52.5, sp1: 45.7, sp2: 51, scale: 1 / 68900 });
  core.setHeights(new Float32Array(2048 * 1398).fill(50));
  const u8 = packRoads([
    [1, [[1000, 1000], [1060, 1000]]],          // вулиця: 2 точки
    [7, [[2000, 2000], [2020, 2000], [2040, 2010]]],   // доріжка: 3 точки
    [5, [[3000, 3000], [3000, 3040]]],          // проїзд: 2 точки
  ]);
  const c = { b: [34.85, 35.25, 48.37, 48.56], lonM: 73800 }, widths = [14, 11, 9, 7, 5.5, 4, 3, 2];
  const streets = core.buildRoads(u8, c, { widths, maxSeg: 80, maxCls: 4 });
  const paths = core.buildRoads(u8, c, { widths, maxSeg: 80, minCls: 5 });
  assert.equal(streets.pos.length / 6, 2);
  assert.equal(streets.idx.length, 6, 'один сегмент вулиці');
  assert.equal(paths.pos.length / 6, 5);
  assert.equal(paths.idx.length, (2 + 1) * 6, 'доріжка — два сегменти, проїзд — один, без обрізаних трикутників');
  const dx = paths.pos[0] - paths.pos[3], dz = paths.pos[2] - paths.pos[5];
  assert.ok(Math.abs(Math.hypot(dx, dz) * 68900 - 2) < 0.2, 'доріжка завширшки 2 м');
  for (const v of paths.idx) assert.ok(v < paths.pos.length / 3);
});
