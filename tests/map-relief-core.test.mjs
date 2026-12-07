import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import test from 'node:test';
import { SLOPE_K, CURV_K, RELIEF_SLOTS, decodeSlope, encodeSlope, reliefRect, pickTiles, reliefWeight } from '../src/map-relief-core.js';

const META = { lon0: 21.9, lon1: 40.5, lat0: 44.05, lat1: 52.5 };

test('нахил кодується й декодується узгоджено зі скриптом, плоско — 128', () => {
  for (const s of [0, 0.01, -0.05, 0.2, -0.6]) assert.ok(Math.abs(decodeSlope(encodeSlope(s)) - s) < 0.004 + Math.abs(s) * 0.03, `нахил ${s}`);
  assert.equal(encodeSlope(0), 128);
  assert.ok(decodeSlope(255) < 1.3 && decodeSlope(0) > -1.3, 'крайні байти не дають нескінченності');
  const py = readFileSync(new URL('../script/map_relief.py', import.meta.url), 'utf8');
  assert.match(py, new RegExp(`SLOPE_K = ${SLOPE_K}\\b`)); assert.match(py, new RegExp(`CURV_K = ${CURV_K}\\.0\\b`));
});

test('прямокутник плитки на плиті карти: v рахується від півночі', () => {
  const [u0, v0, w, h] = reliefRect({ lon: 34, lat: 48 }, META);
  assert.ok(Math.abs(u0 - (34 - 21.9) / 18.6) < 1e-12); assert.ok(Math.abs(v0 - (52.5 - 49) / 8.45) < 1e-12);
  assert.ok(Math.abs(w - 1 / 18.6) < 1e-12 && Math.abs(h - 1 / 8.45) < 1e-12);
});

test('найближчі плитки: спершу та, в якій стоїть огляд, з урахуванням стиснення довготи', () => {
  const tiles = [{ lon: 34, lat: 48 }, { lon: 35, lat: 48 }, { lon: 34, lat: 47 }, { lon: 30, lat: 50 }, { lon: 35, lat: 49 }];
  const p = pickTiles(tiles, 34.9, 48.5);
  assert.equal(p.length, RELIEF_SLOTS);
  assert.deepEqual(p[0], { lon: 34, lat: 48 });
  assert.ok(!p.some(t => t.lon === 30), 'далека плитка не береться');
});

test('детальний рельєф згасає з відстанню камери', () => {
  assert.equal(reliefWeight(0.2), 1); assert.equal(reliefWeight(5), 0);
  assert.ok(reliefWeight(1.4) > 0 && reliefWeight(1.4) < 1);
});

test('плитки рельєфу лежать у застосунку, карта бере їх без мережі', () => {
  const idxUrl = new URL('../src/public/map-assets/relief/index.json', import.meta.url);
  assert.ok(existsSync(idxUrl), 'індекс плиток зібрано');
  const idx = JSON.parse(readFileSync(idxUrl, 'utf8'));
  assert.ok(idx.tiles.length > 100, `плиток ${idx.tiles.length}`);
  assert.equal(idx.slopeK, SLOPE_K);
  for (const t of idx.tiles) assert.ok(existsSync(new URL(`../src/public/map-assets/relief/${t.file}`, import.meta.url)), t.file);
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /from '\.\/map-relief-core\.js'/);
  assert.match(app, /fetch\(ASSET\('relief\/index\.json'\)\)/);
  assert.match(app, /uniform sampler2D uRel0;/);
  assert.match(app, /Relief\.update\(\)/);
});
