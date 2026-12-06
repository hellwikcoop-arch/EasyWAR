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

test('ДАШБОРД: текстовий контракт екрана', () => {
  const src = readFileSync(new URL('views/dashboard.js', dir), 'utf8');
  assert.match(src, /import \{[^}]*dashboardView[^}]*\} from '\.\.\/dashboard-core\.js'/);
  for (const text of ['ДАШБОРД', 'Мої відпустки', 'Чергові перевірки', 'Оберіть себе у списку пілотів', "ctx.go('chrono')", "ctx.go('settings')", "role: 'img'"]) {
    assert.ok(src.includes(text), text);
  }
  assert.doesNotMatch(src, /innerHTML/);
  assert.match(css, /\.ef-dash-chip-pill\s*{[^}]*text-overflow:\s*ellipsis/);
  assert.match(css, /\.ef-dash-chip\s*{[^}]*min-height:\s*44px/);
});

test('тема: заголовок ДАШБОРД — IBM Plex Mono, число дуги — Playfair Display (правка власника)', () => {
  for (const f of ['ibm-plex-mono', 'playfair-display'].flatMap(n => ['cyrillic', 'latin'].map(s => `${n}-${s}-700-normal.woff2`))) {
    assert.ok(css.includes(`url('./fonts/${f}')`), `у CSS немає ${f}`);
    assert.ok(existsSync(new URL(`fonts/${f}`, dir)), `немає файлу ${f}`);
  }
  assert.match(css, /\.ef-dash-title\s*{[^}]*font-family:\s*"IBM Plex Mono"/);
  assert.match(css, /\.ef-dash-arc-value\s*{[^}]*font-family:\s*"Playfair Display"/);
});

test('Календар: екран на логіці calendar-core, ціль дня ≥ 44 px, без мережі', () => {
  const view = readFileSync(new URL('views/calendar.js', dir), 'utf8');
  assert.match(view, /from '\.\.\/calendar-core\.js'/);
  for (const name of ['yearView', 'dayItems', 'addMark', 'updateMark', 'deleteMark']) assert.ok(view.includes(name), name);
  assert.doesNotMatch(view, /innerHTML/);
  assert.match(css, /\.ef-cal-day\s*{[^}]*min-height:\s*44px/);
  assert.doesNotMatch(css, /https?:\/\//);
});

test('рецензія: після вибору дня чи року фокус лишається на натиснутій кнопці', () => {
  const view = readFileSync(new URL('views/calendar.js', dir), 'utf8');
  assert.match(view, /'data-date': day\.date/);
  assert.match(view, /focus: `\[data-date="\$\{day\.date\}"\]`/);
  assert.match(view, /focus: '\.ef-cal-year-btn\[data-dir="prev"\]'/);
  assert.match(view, /focus: '\.ef-cal-year-btn\[data-dir="next"\]'/);
  assert.match(view, /ef-cal-tone-\$\{day\.dueTone\}/);
});
