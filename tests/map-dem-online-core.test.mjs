import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DEM_SOURCE, DEM_GRID, decodeTerrarium, lonLatToTile, tilesForBox, sampleMosaic, edgeFade, buildDelta, sampleDelta, needsRecentre,
} from '../src/map-dem-online-core.js';

test('Terrarium: R·256 + G + B/256 − 32768', () => {
  assert.equal(decodeTerrarium(128, 0, 0), 0);
  assert.equal(decodeTerrarium(129, 4, 128), 256 + 4 + 0.5);
  assert.equal(decodeTerrarium(127, 255, 0), -1);
});

test('тайли веб-Меркатора: Київ на z12 і покриття прямокутника', () => {
  const t = lonLatToTile(30.52, 50.45, 12);
  assert.equal(Math.floor(t.x), 2395); assert.equal(Math.floor(t.y), 1381);
  const list = tilesForBox(30.4, 50.4, 30.6, 50.5, 12);
  assert.ok(list.length >= 4 && list.length <= 12);
  assert.ok(list.every(k => k.z === 12 && k.key === `12/${k.x}/${k.y}`));
  assert.ok(list.some(k => k.x === 2395 && k.y === 1381));
});

test('мозаїка: білінійно між тайлами, null без тайла', () => {
  const S = 4, z = 2, store = new Map();
  for (const [x, y] of [[2, 1], [3, 1], [2, 2], [3, 2]]) store.set(`${z}/${x}/${y}`, new Float32Array(S * S).fill(x * 10 + y));
  const get = k => store.get(k) || null;
  // точка на стику чотирьох тайлів (lon 90, lat 0): середнє з чотирьох значень
  const v = sampleMosaic(get, 90, 0, z, S);
  assert.ok(Math.abs(v - (21 + 31 + 22 + 32) / 4) < 1e-9, String(v));
  assert.equal(sampleMosaic(get, -100, 0, z, S), null);
});

test('згасання біля краю квадрата: 0 на межі, 1 усередині', () => {
  assert.equal(edgeFade(0, 0.5), 0); assert.equal(edgeFade(0.5, 0.5), 1);
  assert.ok(edgeFade(0.05, 0.5) > 0 && edgeFade(0.05, 0.5) < 1);
  assert.equal(edgeFade(1.2, 0.5), 0);
});

test('квадрат поправки: справжня мінус вбудована, з урахуванням моря й відсутніх тайлів', () => {
  const rect = { x0: 10, z0: 20, size: 2 }, n = 16;
  const inv = (x, z) => [x, z];                        // тотожна «проєкція»
  const res = buildDelta({ rect, n, inv, real: (lon) => (lon < 11 ? 300 : -5), coarse: () => 100 });
  const c = sampleDelta({ data: res.data, n, rect }, 10.6, 21);   // ліва половина, далеко від краю
  assert.ok(Math.abs(c - 200) < 1e-3, String(c));
  const sea = sampleDelta({ data: res.data, n, rect }, 11.4, 21);  // справжня висота нижче нуля → 0 − 100
  assert.ok(Math.abs(sea + 100) < 1e-3, String(sea));
  assert.equal(res.data[0], (300 - 100) * edgeFade(0.5 / n, 0.5 / n));
  assert.equal(res.missing, 0);
  assert.equal(sampleDelta({ data: res.data, n, rect }, 50, 50), 0);  // поза квадратом
  assert.equal(sampleDelta(null, 10, 20), 0);
  const holes = buildDelta({ rect, n, inv, real: () => null, coarse: () => 100 });
  assert.ok(holes.missing > 0.5 && holes.data.every(v => v === 0));
});

test('квадрат перебудовується, коли ціль відійшла на чверть сторони', () => {
  const r = { x0: 0, z0: 0, size: 4 };
  assert.equal(needsRecentre(null, 0, 0), true);
  assert.equal(needsRecentre(r, 2.5, 2), false);
  assert.equal(needsRecentre(r, 3.2, 2), true);
});

test('джерело висот: лише хост AWS без ключа, адресу дозволено в CSP застосунку', () => {
  assert.equal(DEM_SOURCE.url(12, 1, 2), 'https://elevation-tiles-prod.s3.amazonaws.com/terrarium/12/1/2.png');
  assert.ok(DEM_GRID >= 256);
  const conf = readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8');
  assert.ok(conf.includes(DEM_SOURCE.host), 'img-src у tauri.conf.json має містити хост висот');
  assert.doesNotMatch(conf, /google/i);
});
