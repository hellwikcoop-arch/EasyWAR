import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import {
  START_VIEW_KEY, insetFromRect, normalizeStartView, readStartView, writeStartView,
} from '../src/launcher-columns-core.js';
import { HUD_CARDS } from '../src/launcher-hud-core.js';

const read = path => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('вигляд стартового екрана: за замовчуванням радар, зберігається лише відоме значення', () => {
  assert.equal(normalizeStartView('columns'), 'columns');
  for (const value of ['radar', '', null, undefined, 'grid']) assert.equal(normalizeStartView(value), 'radar');
  const data = new Map();
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  assert.equal(readStartView(storage), 'radar');
  writeStartView(storage, 'columns');
  assert.equal(data.get(START_VIEW_KEY), 'columns');
  assert.equal(readStartView(storage), 'columns');
  writeStartView(storage, 'щось');
  assert.equal(readStartView(storage), 'radar');
  const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  assert.equal(readStartView(broken), 'radar');
  assert.doesNotThrow(() => writeStartView(broken, 'columns'));
  assert.equal(readStartView(null), 'radar');
});

test('insetFromRect: вирізає прямокутник колонки з екрана, без від’ємних значень', () => {
  const host = { left: 0, top: 0, width: 1440, height: 900 };
  assert.equal(insetFromRect({ left: 200, top: 96, width: 180, height: 700 }, host), 'inset(96px 1060px 104px 200px)');
  assert.equal(insetFromRect({ left: -10, top: -5, width: 1500, height: 1000 }, host), 'inset(0px 0px 0px 0px)');
  assert.equal(insetFromRect({ left: 10.4, top: 0.6, width: 100, height: 100 }, { left: 10, top: 0, width: 200, height: 200 }), 'inset(1px 100px 99px 0px)');
});

test('колонки: фото на кожен рід військ, підключення і вимикання руху', async () => {
  const js = await read('launcher-columns.js');
  for (const card of HUD_CARDS) {
    assert.ok(js.includes(`${card.id}: new URL('./brand-art/columns/${card.id}.webp', import.meta.url).href`), card.id);
    const file = await stat(new URL(`../src/brand-art/columns/${card.id}.webp`, import.meta.url));
    assert.ok(file.size > 5_000 && file.size < 400_000, `${card.id}: розмір фото`);
  }
  assert.match(await read('launcher-tools.js'), /import '\.\/launcher-hud\.js';\nimport '\.\/start-dust\.js';\nimport '\.\/launcher-columns\.js';/);
  assert.match(js, /window\.EW_LAUNCHER\?\.openBranch\(id\)/);
  assert.match(js, /if \(card\.soon\) \{ entry\.source\.click\(\); return; \}/);
  assert.match(js, /\['radar', 'Радар'\], \['columns', 'Колонки'\]/);
  assert.match(js, /stage\.setAttribute\('aria-modal', 'true'\)/);
  assert.doesNotMatch(js, /innerHTML|fetch\(|https?:\/\//);
  const css = await read('launcher-columns.css');
  assert.match(css, /#view-start\.hud-ready\.hud-view-columns > \.start-box \{ display: none !important; \}/);
  assert.match(css, /\.ew-col-art \{[^}]*filter: grayscale\(1\)/);
  assert.match(css, /\.ew-col:hover \.ew-col-art, \.ew-col:focus-visible \.ew-col-art \{ filter: none;/);
  // Під мишею фото показує власні кольори: суцільної заливки кольором роду немає, лише рамка.
  assert.match(css, /\.ew-col::after \{[^}]*box-shadow: inset 0 0 0 1px color-mix\(in srgb, var\(--accent\) 60%, transparent\)/);
  assert.doesNotMatch(css.match(/\.ew-col::after \{[^}]*\}/)[0], /background/);
  // Чорно-біле фото (УДШВ) отримує тон роду через data-mono, і в колонці, і в розгорнутому вигляді.
  assert.match(js, /const MONO_PHOTOS = new Set\(\['dshv'\]\);/);
  assert.match(js, /column\.toggleAttribute\('data-mono', MONO_PHOTOS\.has\(card\.id\)\);/);
  assert.match(js, /stage\.toggleAttribute\('data-mono', MONO_PHOTOS\.has\(id\)\);/);
  assert.match(css, /\.ew-col\[data-mono\] \.ew-col-art::after,\n\.ew-col-stage\[data-mono\] \.ew-col-stage-art::after \{[^}]*mix-blend-mode: color;/);
  assert.match(css, /html\[data-motion="off"\] :is\(\.ew-col, \.ew-col-art, \.ew-col-stage, \.ew-col-ghost, \.ew-col-body\) \{ transition: none !important; animation: none !important; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});

test('колонки: розгорнута колонка закриває тло, подвійний клік і чужий запуск модуля її не ламають', async () => {
  const js = await read('launcher-columns.js');
  // Тло під розгорнутою колонкою неактивне; знімається до повернення фокуса.
  assert.match(js, /const setBackdropInert = \(on\) => \{ for \(const node of view\.children\) if \(node !== stage\) node\.inert = on; \};/);
  assert.match(js, /view\.classList\.add\('ew-col-opened'\);\n    setBackdropInert\(true\);\n    openBtn\.focus/);
  const collapse = js.slice(js.indexOf('function collapse('), js.indexOf('function setView('));
  assert.ok(collapse.indexOf('setBackdropInert(false)') > 0 && collapse.indexOf('setBackdropInert(false)') < collapse.indexOf('lastFocus?.focus'));
  // Другий клік подвійного натискання не доходить ні до колонки, ні до кнопок сцени.
  assert.equal(js.match(/if \(event\.detail > 1\) return;/g).length, 4);
  assert.match(js, /stage\.classList\.remove\('is-open', 'is-closing'\);\n    if \(motionOff\(\)\)/);
  // Модуль, відкритий повз кнопку сцени, скидає її стан.
  const reset = js.slice(js.indexOf("window.addEventListener('ew:branch-open'"), js.indexOf('// Стан карток HUD'));
  for (const part of ["openId = '';", 'setBackdropInert(false);', 'stage.hidden = true;']) assert.ok(reset.includes(part), part);
  // У «Радарі» схована смуга не переписується щокадру.
  assert.match(js, /if \(queued \|\| strip\.hidden\) return;/);
});
