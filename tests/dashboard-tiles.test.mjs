import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { TILE_MAX_W, TILE_MIN_H, TILE_MIN_W, clampSize, dragSize, parseSizes, serializeSizes, storageKey, tileKey } from '../src/dashboard-tiles-core.js';

test('storageKey: ключ лише з безпечних символів, окремий для сторінки й панелі', () => {
  assert.equal(storageKey('rocket', 'p-kpis'), 'ew.tiles.rocket.p-kpis');
  assert.equal(storageKey('ПС/1', ''), 'ew.tiles._1.x');
  assert.notEqual(storageKey('air', 'p-kpis'), storageKey('pvk', 'p-kpis'));
});

test('tileKey: підпис плитки без зайвих пробілів, порожній — порядковий номер', () => {
  assert.equal(tileKey('  Пуски\n за добу ', 3), 'Пуски за добу');
  assert.equal(tileKey('', 3), '#3');
  assert.equal(tileKey('x'.repeat(100), 0).length, 80);
});

test('clampSize і dragSize тримають розмір у межах, висота необов’язкова', () => {
  assert.deepEqual(clampSize(10, 0), { w: TILE_MIN_W, h: null });
  assert.deepEqual(clampSize(5000, 5000).w, TILE_MAX_W);
  assert.deepEqual(clampSize('abc', 'abc'), { w: null, h: null });
  assert.deepEqual(dragSize({ w: 150, h: 200 }, 30, -300), { w: 180, h: TILE_MIN_H });
});

test('parseSizes: пошкоджений JSON і чужі значення не ламають дашборд', () => {
  assert.deepEqual(parseSizes('{bad'), {});
  assert.deepEqual(parseSizes('[1,2]'), {});
  assert.deepEqual(parseSizes(null), {});
  const sizes = parseSizes(serializeSizes({ 'Пуски': { w: 200, h: 150 }, junk: 'x', tiny: { w: 1, h: 1 } }));
  assert.deepEqual(sizes, { 'Пуски': { w: 200, h: 150 }, tiny: { w: TILE_MIN_W, h: TILE_MIN_H } });
});

test('обидва дашборди підключають dashboard-tiles.js, а CSS має правила для .kpi-grid.kt', async () => {
  for (const page of ['air', 'rocket']) {
    const html = await readFile(new URL(`../src/${page}.html`, import.meta.url), 'utf8');
    assert.match(html, /<script type="module" src="\.\/dashboard-tiles\.js"><\/script>/, page);
  }
  const css = await readFile(new URL('../src/dashboard-layout.css', import.meta.url), 'utf8');
  assert.match(css, /\.kpi-grid\.kt:is\(#p-kpis, \*\) \{ display: flex !important/);
  assert.match(css, /\.kt-h \{ position: absolute/);
  const js = await readFile(new URL('../src/dashboard-tiles.js', import.meta.url), 'utf8');
  assert.doesNotMatch(js, /sessionStorage|fetch\(|XMLHttpRequest/, 'лише localStorage, без мережі');
});

test('порядок: плитка без ручної ширини заповнює ряд, назва переноситься замість обрізання, шапка ПС/УДШВ не обрізає файл', async () => {
  const css = await readFile(new URL('../src/dashboard-layout.css', import.meta.url), 'utf8');
  assert.match(css, /> \.kc:not\(\[style\*="--kt-w"\]\) \{ flex: 1 1 var\(--kt-default-w, 150px\) !important;/);
  assert.match(css, /\.kc \.k-l \{ white-space: normal;[^}]*-webkit-line-clamp: 2/);
  assert.doesNotMatch(css, /\.kc \.k-l \{ white-space: nowrap/);
  const kit = await readFile(new URL('../src/ui-kit.css', import.meta.url), 'utf8');
  assert.doesNotMatch(kit, /\.filechip \.nm \{ max-width: 64px; \}/);
  assert.match(kit, /html\[data-command="dshv"\] \.appbar \.filechip \.cnt \{ display: none; \}/);
});
