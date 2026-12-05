import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SLOW_MS, FAST_MS, RATIO_STEP, MIN_RATIO, adaptPixelRatio, recentMedian } from '../src/map-perf-core.js';

test('повільний кадр знижує роздільність кроками до 1×, швидкий повертає до межі пристрою', () => {
  assert.equal(adaptPixelRatio(2, SLOW_MS + 5, 2), 2 - RATIO_STEP);
  assert.equal(adaptPixelRatio(MIN_RATIO, 80, 2), MIN_RATIO);
  assert.equal(adaptPixelRatio(1.5, FAST_MS - 5, 2), 1.5 + RATIO_STEP);
  assert.equal(adaptPixelRatio(2, 10, 2), 2);
  assert.equal(adaptPixelRatio(1.5, 10, 1), 1, 'не вище межі пристрою');
});

test('екран на 30 Гц (кадр 33 мс) роздільність не змінює', () => {
  assert.equal(adaptPixelRatio(2, 33.3, 2), 2);
  assert.equal(adaptPixelRatio(1.25, 33.3, 2), 1.25);
  assert.equal(adaptPixelRatio(2, 0, 2), 2);
});

test('медіана останніх кадрів кільцевого буфера', () => {
  const ring = new Float32Array([10, 20, 30, 40, 50]);
  assert.equal(recentMedian(ring, 2, 5, 3), 20);   // останні: 20, 10, 50
  assert.equal(recentMedian(ring, 0, 0, 3), 0);
});

test('карта: адаптивна роздільність, далекі будинки не малюються, міст у пам\'яті не більше CITY_CAP', () => {
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /from '\.\/map-perf-core\.js'/);
  assert.match(app, /adaptPixelRatio\(renderer\.getPixelRatio\(\)/);
  assert.match(app, /const LOAD_DIST = 1\.6, UNLOAD_DIST = 2\.4, SHOW_DIST = 0\.7, VIL_SHOW = 0\.4, CITY_CAP = isMobile \? 2 : 5;/);
  assert.match(app, /if \(ready\.length >= CITY_CAP\)/);
  assert.match(app, /packDist\(c\) < VIL_SHOW/, "хати клітинки — за відстанню до її краю, а не центру");
});

test('якість: тіні будинків за сонцем зблизька, серпанок повітря, анізотропія 16×', () => {
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /const bldShadowMat = new THREE\.MeshBasicMaterial\(/);
  assert.match(app, /vec2 off = -sd\.xz \/ max\(sd\.y, 0\.16\) \* hy;/);
  assert.match(app, /m\.userData\.shadow = sh;/);
  assert.match(app, /bldShadowsOn = !!visible && !isMobile && qualityShadows;/);
  assert.match(app, /const SHADOW_DIST = 0\.25;/);
  assert.match(app, /haze = max\(haze, \(1\.0 - exp\(-camDist \/ 1\.45\)\)/);
  assert.match(app, /const ANISO = Math\.min\(isMobile \? 8 : 16,/);
});
