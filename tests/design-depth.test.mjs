// Стиль «Глибина»: токени в src/design-depth.css і шар «Робочого середовища».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('токени «Глибини»: кольори з макета, лише змінні, без зовнішніх адрес', async () => {
  const css = await read('src/design-depth.css');
  for (const token of ['--dp-bg-0: #070d18', '--dp-surface-1: #111c2e', '--dp-line: #2c4466', '--dp-text: #e8effa', '--dp-glow: #8fb4e8',
    '--dp-ps: #3b82f6', '--dp-rv: #d4a537', '--dp-hit: #34c77b', '--dp-damaged: #f2a93b', '--dp-missed: #f04b4b', '--dp-depth-3', '--dp-perspective']) {
    assert.ok(css.includes(token), token);
  }
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  assert.match(body, /^:root\s*\{[^}]*\}$/, 'файл містить лише :root зі змінними');
  assert.doesNotMatch(css, /url\(|@import|https?:/);
});

test('«Робоче середовище»: токени до workspace.css, шар «Глибини» після нього', async () => {
  const index = await read('src/workspace/index.html');
  const order = ['../design-depth.css', './workspace.css', './workspace-depth.css'].map(href => index.indexOf(`href="${href}"`));
  assert.ok(order.every(i => i > 0), 'усі три стилі підключено');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'порядок: токени → модуль → шар');
});

test('шар «Глибини»: колір кожного застосунку, недоступні без світіння, нахил вимикається', async () => {
  const css = await read('src/workspace/workspace-depth.css');
  for (const id of ['easygreen', 'easydoc', 'easyslide', 'weather', 'sun', 'easypay', 'easyfly', 'collectives', 'collective-demo']) {
    assert.match(css, new RegExp(`\\.ws-card\\[data-app="${id}"\\] \\{ --app:`), id);
  }
  assert.match(css, /\.ws-card\.is-unavailable:hover/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*transform: none/);
  assert.match(css, /:root\[data-motion="off"\] \.ws-card:hover \{ transition: none; transform: none; \}/);
  assert.doesNotMatch(css, /--interactive-line:/, 'контрастна рамка кнопок лишається з workspace.css');
  assert.doesNotMatch(css, /url\(|@import|https?:/);
});

test('шар «Глибини» знає всі застосунки каталогу', async () => {
  const core = await read('src/workspace/workspace-core.js');
  const css = await read('src/workspace/workspace-depth.css');
  const ids = [...core.matchAll(/^\s+id: '([a-z-]+)',$/gm)].map(m => m[1]);
  assert.ok(ids.length >= 9);
  for (const id of ids) assert.ok(css.includes(`[data-app="${id}"]`), id);
});

test('шар «Глибини»: поява екрана через translate, вимикається «зменшити рух» і data-motion=off', async () => {
  const css = await read('src/workspace/workspace-depth.css');
  assert.match(css, /@keyframes dp-rise \{\s*from \{ opacity: 0; translate: 0 var\(--dp-rise, 18px\); \}/);
  assert.doesNotMatch(css.match(/@keyframes dp-rise[\s\S]*?\n\}/)[0], /transform/, 'рух не перебиває нахил карток');
  for (const sel of ['.ws-topbar-home', '.ws-home-heading', '.ws-cards > .ws-card']) {
    assert.ok(css.includes(`${sel} {`), sel);
  }
  assert.match(css, /animation: dp-rise [^;]*backwards;/);
  assert.doesNotMatch(css, /animation: dp-rise [^;]*(forwards|both|infinite)/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*\.ws-cards > \.ws-card \{ animation: none; \}/);
  assert.match(css, /:root\[data-motion="off"\] \.ws-cards > \.ws-card \{ animation: none; \}/);
});
