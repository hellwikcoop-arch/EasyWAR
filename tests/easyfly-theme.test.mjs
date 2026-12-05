// EasyFLY «тепле світіння»: текстові контракти теми (easyfly.css), локального шрифту і екрана «ДАШБОРД».
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';

const dir = new URL('../src/workspace/easyfly/', import.meta.url);
const css = readFileSync(new URL('easyfly.css', dir), 'utf8');
const FONT_FILES = ['cyrillic', 'latin'].flatMap(s => [300, 400, 500, 600].map(w => `manrope-${s}-${w}-normal.woff2`));

test('тема: локальний Manrope, тепла палітра, без мережевих шрифтів', () => {
  assert.match(css, /@font-face\s*{[^}]*font-family:\s*"Manrope"/);
  for (const f of FONT_FILES) {
    assert.ok(css.includes(`url('./fonts/${f}')`), `у CSS немає ${f}`);
    assert.ok(existsSync(new URL(`fonts/${f}`, dir)), `немає файлу ${f}`);
  }
  assert.ok(existsSync(new URL('fonts/OFL.txt', dir)), 'немає ліцензії OFL.txt');
  for (const c of ['#141414', '#e66a37', '#f89654', '#1a0d06']) assert.ok(css.toLowerCase().includes(c), c);
  assert.doesNotMatch(css, /fonts\.googleapis|https?:\/\//);
  assert.match(css, /\.ef-bnav-item\s*{[^}]*(min-height|height):\s*48px/);
  assert.match(css, /prefers-reduced-motion/);
});
