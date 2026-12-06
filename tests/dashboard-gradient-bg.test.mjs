import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  GRADIENT_FRAGMENT_SHADER,
  PLASMA_BACKGROUND,
  advanceGradientTime,
  gradientColors,
  gradientFallback,
  gradientUniforms,
  hexToRgb,
} from '../src/dashboard-gradient-bg-core.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('кольори фону перетворюються на шість трійок для шейдера', () => {
  assert.deepEqual(hexToRgb('#ff0080'), [1, 0, 128 / 255]);
  assert.deepEqual(hexToRgb('червоний'), [0, 0, 0]);
  const colors = gradientColors(PLASMA_BACKGROUND);
  assert.equal(colors.length, 18);
  assert.deepEqual(colors.slice(0, 3), hexToRgb('#2f0e16'));
  assert.deepEqual(colors.slice(15), hexToRgb(PLASMA_BACKGROUND.cols.at(-1)));
  assert.deepEqual(gradientColors({ cols: [] }), Array(18).fill(0));
});

test('кожен uniform шейдера, крім покадрових і кольорів, має значення з налаштувань', () => {
  const declared = [...GRADIENT_FRAGMENT_SHADER.matchAll(/\bu_[a-z]+\b/gu)].map(match => match[0]);
  const expected = new Set(declared);
  for (const perFrame of ['u_res', 'u_time', 'u_c']) expected.delete(perFrame);
  const set = gradientUniforms(PLASMA_BACKGROUND);
  assert.deepEqual([...new Set(set.map(item => item[0]))].sort(), [...expected].sort());
  const value = name => set.find(item => item[0] === name).slice(2);
  assert.deepEqual(value('u_style'), [6]);
  assert.deepEqual(value('u_n'), [4]);
  assert.deepEqual(value('u_flow'), [1, -0.6]);
  assert.deepEqual(value('u_mmode'), [0], 'фон не стежить за вказівником');
  assert.ok(Math.abs(value('u_angle')[0] - 29 * Math.PI / 180) < 1e-12);
});

test('час фону росте зі швидкістю з налаштувань і не стрибає після паузи', () => {
  assert.ok(Math.abs(advanceGradientTime(PLASMA_BACKGROUND, 1, 20) - (1 + 0.02 * 0.622)) < 1e-12);
  assert.ok(Math.abs(advanceGradientTime(PLASMA_BACKGROUND, 1, 60_000) - (1 + 0.05 * 0.622)) < 1e-12);
  assert.equal(advanceGradientTime(PLASMA_BACKGROUND, 1, -5), 1);
  const looped = { ...PLASMA_BACKGROUND, loop: 2 };
  assert.ok(Math.abs(advanceGradientTime(looped, 1.99, 40) - 0.03) < 1e-9);
});

test('запасний фон — нерухомий градієнт із тих самих кольорів', () => {
  assert.equal(gradientFallback(PLASMA_BACKGROUND), 'linear-gradient(120deg,#2f0e16,#d0254d,#000000,#000000)');
});

test('фон не звертається до мережі чи сховища і поважає налаштування руху', () => {
  const core = read('src/dashboard-gradient-bg-core.js');
  const view = read('src/dashboard-gradient-bg.js');
  for (const source of [core, view]) {
    assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|https?:\/\//u);
  }
  assert.match(view, /prefers-reduced-motion: reduce/u);
  assert.match(view, /document\.hidden/u);
  assert.match(view, /IntersectionObserver/u);
  assert.match(view, /aria-hidden/u);
});

test('«Плазма» ледь помітно поверх плаката: одне полотно позаду вмісту сторінки, плакат лишається', () => {
  const catalog = read('src/dashboard-module-catalog.js');
  assert.match(catalog, /const background = createGradientBackground\(\{ config: plasmaForBranch\(branch\), maxRatio: 0\.5 \}\);/u);
  assert.match(catalog, /document\.body\.prepend\(background\.canvas\)/u);
  assert.match(catalog, /document\.documentElement\.classList\.add\('ew-plasma'\)/u);
  const css = read('src/dashboard-module-catalog.css');
  assert.match(css, /\.ewmc-bg-page\{position:fixed;inset:0;z-index:-1;[^}]*opacity:\.22;pointer-events:none\}/u);
  assert.doesNotMatch(css, /html\.ew-plasma[^{]*\{background/u, 'плакат не вимикається');
  assert.doesNotMatch(css, /\.ewmc-bg-page\{[^}]*mix-blend-mode/u);
  assert.match(css, /html\[data-theme=light\] \.ewmc-bg-page\{display:none\}/u);
  const art = read('src/artillery-app.js');
  assert.match(art, /document\.body\.prepend\(plasma\.canvas\);\ndocument\.documentElement\.classList\.add\('ew-plasma'\);/u);
  assert.doesNotMatch(read('src/artillery.css'), /html\.ew-plasma/u, 'плакат артилерії не вимикається');
  assert.match(read('src/artillery.css'), /\.ewmc-bg-page \{[^}]*opacity: \.22;/u);
  assert.match(read('src/dashboard-gradient-bg.js'), /Math\.min\(window\.devicePixelRatio \|\| 1, maxRatio\)/u);
});

test('«Плазма» має кольори кожного роду військ, решта налаштувань — з експорту', async () => {
  const { BRANCH_PLASMA_COLORS, plasmaForBranch } = await import('../src/dashboard-gradient-bg-core.js');
  for (const branch of ['air', 'pvk', 'rocket', 'dshv', 'army', 'artillery', 'custom']) {
    const config = plasmaForBranch(branch);
    assert.deepEqual(config.cols, [...BRANCH_PLASMA_COLORS[branch], '#000000', '#000000']);
    assert.deepEqual(config.p, PLASMA_BACKGROUND.p);
    assert.equal(config.style, PLASMA_BACKGROUND.style);
    assert.ok(Object.isFrozen(config));
  }
  assert.equal(new Set(Object.values(BRANCH_PLASMA_COLORS).map(colors => colors[1])).size, 7);
  assert.equal(plasmaForBranch('невідомий'), PLASMA_BACKGROUND);
    const app = read('src/artillery-app.js');
  assert.match(app, /plasmaForBranch\('artillery'\)/);
  assert.match(read('src/artillery.css'), /html\[data-theme=light\] \.ewmc-bg-page \{ display: none; \}/);
});
