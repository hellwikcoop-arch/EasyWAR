// Текстові контракти графіків easyBASE без DOM: easybase-charts.js, easybase-charts-core.js і easybase-modules.css.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { scanCss } from '../script/design-system/check_css.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const DOM = read('src/workspace/easybase/easybase-charts.js');
const CORE = read('src/workspace/easybase/easybase-charts-core.js');
const CSS = read('src/workspace/easybase/easybase-modules.css');
const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, '');

test('графіки й стилі: без innerHTML, без пунктиру, без адрес', () => {
  for (const [name, text] of [['easybase-charts.js', DOM], ['easybase-charts-core.js', CORE], ['easybase-modules.css', CSS]]) {
    for (const banned of ['innerHTML', 'insertAdjacentHTML', 'outerHTML', 'stroke-dasharray', 'strokeDasharray', 'backdrop-filter', 'text-shadow']) {
      assert.equal(text.includes(banned), false, `${name}: ${banned}`);
    }
    assert.doesNotMatch(text, /https?:\/\//, `${name}: адреса`);
  }
});

test('easybase-charts.js: SVG через createElementNS з простором імен workspace-dom.js', () => {
  assert.match(DOM, /^import \{ SVG_NS \} from '\.\.\/workspace-dom\.js';$/m);
  assert.match(DOM, /createElementNS\(SVG_NS, tag\)/);
  assert.match(read('src/workspace/workspace-dom.js'), /^export const SVG_NS = SVG;$/m);
});

test('easybase-charts.js: відкритий API для картки дашборда', () => {
  for (const sig of [
    'export function render(el, view, opts = {})',
    'export function renderTable(el, view, opts = {})',
    'export function renderState(el, status, opts = {})',
    'export function preview(kind, variant)',
    'export function icon(name, cls)',
    'export function hideTip()',
    'export function scrollCue(wrap)',
  ]) assert.ok(DOM.includes(sig), sig);
  assert.match(DOM, /export \{ tableOf, fmtNum as formatNumber \};/);
  for (const name of ['kinds', 'chartKinds', 'variants', 'palette', 'stateText']) assert.match(DOM, new RegExp(`export const ${name} =`));
  assert.match(DOM, /if \(opts\.asTable\) return renderTable\(el, view, opts\);/, '«Таблицею» — той самий виклик з asTable');
});

test('easybase-charts.js: позначки — кнопки з назвою «підпис: значення», клавіатура, підказки на фокус і наведення', () => {
  assert.match(DOM, /createElement\(can \? 'button' : 'div'\)/);
  assert.match(DOM, /n\.type = 'button';/);
  assert.match(DOM, /setAttribute\('data-ebc-pick', ''\)/);
  assert.match(DOM, /setAttribute\('role', 'img'\)/, 'позначка без вибору — зображення з назвою');
  assert.match(DOM, /setAttribute\('aria-label', o\.name\)/);
  assert.match(DOM, /ctx\.onPick\(/, 'клік повідомляє дашборд через opts.onPick');
  for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End']) assert.ok(DOM.includes(`'${key}'`), key);
  assert.match(DOM, /tabIndex = i === 0 \? 0 : -1/, 'бігучий tabindex у групі');
  for (const ev of ['pointerenter', 'pointerleave', 'focus', 'blur']) assert.ok(DOM.includes(`addEventListener('${ev}'`), ev);
  assert.match(DOM, /role: 'tooltip'/);
  assert.match(DOM, /closest\('\.ws-easybase'\)/, 'підказка живе в секції easyBASE, а не в контейнері графіка');
  assert.match(DOM, /arcPath\(24, 24, 19, 0, v\)/, 'кільце KPI — дуга-шлях');
  assert.match(DOM, /shareArcs\(/, 'кільце частки — дуги-шляхи');
});

test('easybase-charts-core.js: без DOM, без поточного часу, без випадковості', () => {
  for (const banned of ['document.', 'window.', 'Date.now', 'Math.random']) assert.equal(CORE.includes(banned), false, banned);
  assert.doesNotMatch(CORE, /new Date\(\)/);
  assert.match(CORE, /^export function previewShapes\(kind, variant\) \{$/m);
});

/* ------------------------------------------------------------------ стилі */

function selectors(css) {
  const out = [];
  const text = stripComments(css);
  const re = /([^{}]+)\{/g;
  let m;
  while ((m = re.exec(text))) {
    const prelude = m[1].trim();
    if (!prelude || prelude.startsWith('@') || /^(from|to|\d+%)(\s*,\s*(from|to|\d+%))*$/.test(prelude)) continue;
    out.push(...prelude.split(/,(?![^()]*\))/).map(s => s.trim()).filter(Boolean));
  }
  return out;
}

test('easybase-modules.css: кожен селектор у межах .ws-easybase', () => {
  const list = selectors(CSS);
  assert.ok(list.length > 800, `селекторів: ${list.length}`);
  const loose = list.filter(sel => !sel.includes('.ws-easybase') && sel !== 'body > .ebc-tip');
  assert.deepEqual(loose, []);
  assert.doesNotMatch(stripComments(CSS), /(^|[}\s])\.eb-bar\b/, 'шапка .eb-bar лишається в easybase.css');
});

test('easybase-modules.css: межі 1340 / 1180 / 1024×700 / 700 / 390, зменшений рух і перемикач руху', () => {
  for (const media of [
    '@media (min-width:1181px) and (max-width:1340px)',
    '@media (max-width:1180px)',
    '@media (max-width:1024px),(max-height:700px)',
    '@media (max-width:700px)',
    '@media (max-width:390px)',
    '@media (prefers-reduced-motion:reduce)',
  ]) assert.ok(CSS.includes(media), media);
  assert.ok(CSS.includes(':root[data-motion="off"] .ws-easybase *'));
  assert.ok(CSS.includes('.ws-easybase[data-motion="off"] *'));
  const widths = [...stripComments(CSS).matchAll(/@media[^{]*\((?:max|min)-width:(\d+)px\)/g)].map(m => Number(m[1]));
  assert.deepEqual([...new Set(widths)].sort((a, b) => a - b), [390, 700, 1024, 1180, 1181, 1340], 'інших меж немає');
  // каталог поруч: сторінка росте праворуч (прототип .eb-wrap--wide), а не стискає сітку — це правило рамки сторінки
  assert.match(read('src/workspace/easybase/easybase.css'),
    /@media\(min-width:1281px\)\{\.ws-easybase\.ws-home-main:has\(\.eb-layout\[data-dock="open"\]\)\{max-width:1600px;/);
  assert.match(CSS, /\.ws-easybase \.eb-chart\{[^}]*container:ebchart \/ inline-size/);
});

test('easybase-modules.css: дизайн-система — нулі в перевірці CSS, шрифти не дрібніші за 12 px, фокус і статуси з токенів', () => {
  assert.deepEqual(scanCss(CSS), { blur: 0, photoBackground: 0, glow: 0, textShadow: 0, tinyText: 0, smallText: 0 });
  for (const m of stripComments(CSS).matchAll(/font:[^;}]*?(\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 12, m[0]);
  for (const m of stripComments(CSS).matchAll(/font-size:(\d+(?:\.\d+)?)px/g)) assert.ok(Number(m[1]) >= 12, m[0]);
  assert.ok(CSS.includes('--eb-focus:var(--tp-text-primary,#E6E8EB)'));
  assert.ok(CSS.includes('.ws-easybase .ebc-mark:focus-visible{outline:2px solid var(--eb-focus);outline-offset:2px}'));
  assert.ok(CSS.includes('--eb-warn:var(--tp-status-warning,#E9B65E)'));
  assert.ok(CSS.includes('--eb-bad:var(--tp-status-critical,#FF7474)'));
  assert.doesNotMatch(stripComments(CSS), /background:var\(--eb-panel\)/, 'робочі панелі непрозорі');
  for (const accent of ['lime', 'blue', 'teal', 'violet', 'silver']) assert.ok(CSS.includes(`.ws-easybase [data-accent="${accent}"]{--eb-accent:`), accent);
});

test('розкладка за прототипом: відступи, значки, таблиця-модуль, телефон, «Ще стовпці праворуч →»', () => {
  const css = stripComments(CSS);
  // скидання відступів h1–h4/p дашборда з нульовою специфічністю (прототип: .eb-page h1…p{margin:0})
  assert.ok(css.includes(':where(.ws-easybase .eb-dash,.ws-easybase .ws-tables-files,.ws-easybase .ws-tables-columns) :where(h1,h2,h3,h4,p){margin:0}'), 'скидання відступів: дашборд, плитки «Файлів» і панель «Стовпці»');
  assert.match(css, /\.ws-easybase \.eb-badge\{white-space:nowrap\}/);
  assert.match(css, /\.ws-easybase \.eb-badge-text\{min-width:0;overflow:hidden;text-overflow:ellipsis\}/);
  assert.ok(css.includes('.ws-easybase .eb-mod[data-kind="table"] .eb-table th,.ws-easybase .eb-mod[data-kind="table"] .eb-table td{padding-left:6px;padding-right:6px}'));
  assert.ok(css.includes('.ws-easybase .eb-mod[data-kind="table"] .eb-table--wide th,.ws-easybase .eb-mod[data-kind="table"] .eb-table--wide td{max-width:18ch}'));
  assert.ok(css.includes('.ws-easybase .eb-period-select{display:block;flex:1 1 100%;max-width:none}'), 'телефон: список періодів на весь рядок');
  assert.match(read('src/workspace/easybase/easybase.css'), /@media\(max-width:520px\)\{\s*\.ws-easybase\.ws-home-main\{margin-inline:12px\}/);
  assert.match(DOM, /export const MORE_COLUMNS = 'Ще стовпці праворуч →';/);
  assert.match(DOM, /hint\.setAttribute\('aria-hidden', 'true'\);/);
  assert.match(DOM, /hint\.toggleAttribute\('data-on', more\);/);
  assert.ok(css.includes('.ws-easybase .eb-table-more[data-on]{visibility:visible}'));
});

test('easybase-modules.css: стилі є для класів, які ставить easybase-charts.js', () => {
  const used = new Set(DOM.match(/'ebc-[a-z0-9-]+'/g).map(s => s.slice(1, -1)));
  for (const name of ['ebc-tip', 'ebc-kpi', 'ebc-bars', 'ebc-donut', 'ebc-arc', 'ebc-ring', 'ebc-cal', 'ebc-pivot', 'ebc-tl', 'ebc-tiles', 'ebc-stats', 'ebc-banner', 'ebc-smart']) {
    assert.ok(used.has(name), `${name} у easybase-charts.js`);
    assert.ok(CSS.includes(`.ws-easybase .${name}`), `${name} у стилях`);
  }
  for (const pv of ['ebc-pv-ring', 'ebc-pv-rarc']) assert.ok(CSS.includes(`.${pv}{`), pv);
});
