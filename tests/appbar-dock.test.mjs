import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeFor, toolLabel, shouldDock, readCollapsed, SIDE_KEY } from '../src/appbar-dock-core.js';

test('елементи верхньої смуги: розділи, «Презентація» й назва таблиці — у бічне меню, перемикачі — у меню біля «?»', () => {
  assert.equal(placeFor({ className: 'tabs ind' }), 'nav');
  assert.equal(placeFor({ id: 'presentBtn', className: 'btn quiet' }), 'side');
  assert.equal(placeFor({ id: 'fileChip', className: 'filechip' }), 'side');
  for (const id of ['motionBtn', 'themeBtn', 'skinBtn']) assert.equal(placeFor({ id, className: 'btn' }), 'tools');
  assert.equal(placeFor({ id: '', className: 'btn quiet ref-filter-toggle' }), 'tools');
  assert.equal(placeFor({ id: '', className: 'ew-help-trigger' }), 'keep');
  assert.equal(placeFor({ className: 'brand' }), 'keep');
  assert.equal(placeFor(null), 'keep');
});

test('підписи перемикачів у меню біля «?» українською', () => {
  assert.equal(toolLabel({ id: 'themeBtn' }), 'Світла / темна тема');
  assert.equal(toolLabel({ id: 'skinBtn', textContent: '◈' }), 'Стиль «Пункт керування»');
  assert.equal(toolLabel({ className: 'btn quiet ref-filter-toggle' }), 'Період і формула ефективності');
  assert.equal(toolLabel({ id: 'x', title: ' Інше ' }), 'Інше');
});

test('розкладка лише на широкому екрані, з видимим дашбордом і бічним меню, без legacy', () => {
  const on = { wide: true, legacy: false, dashVisible: true, sideVisible: true };
  assert.equal(shouldDock(on), true);
  assert.equal(shouldDock({ ...on, wide: false }), false);
  assert.equal(shouldDock({ ...on, legacy: true }), false);
  assert.equal(shouldDock({ ...on, dashVisible: false }), false);
  assert.equal(shouldDock({ ...on, sideVisible: false }), false);
});

test('стан згортання: той самий ключ, що й у ПС', () => {
  assert.equal(SIDE_KEY, 'side.collapsed');
  assert.equal(readCollapsed('1'), true);
  assert.equal(readCollapsed('0'), false);
  assert.equal(readCollapsed(null), false);
});

test('дашборди ПС і РВ підключають модуль одразу після шару 3.0', () => {
  for (const page of ['src/air.html', 'src/rocket.html']) {
    const html = readFileSync(new URL(`../${page}`, import.meta.url), 'utf8');
    assert.match(html, /<link rel="stylesheet" href="\.\/tactical-3\.css">\n<script type="module" src="\.\/appbar-dock\.js"><\/script>/, page);
  }
  const js = readFileSync(new URL('../src/appbar-dock.js', import.meta.url), 'utf8');
  assert.match(js, /data-ds|dataset\.ds === 'legacy'/);
  assert.match(js, /side-toggle/);
  assert.doesNotMatch(js, /backdrop-filter/);
});
