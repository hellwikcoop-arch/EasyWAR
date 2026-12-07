import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import {
  START_VIEW_KEY, columnNumber, insetFromRect, normalizeStartView, readStartView, stageEyebrow, tileRowSize, writeStartView,
} from '../src/launcher-columns-core.js';
import { HUD_CARDS, REVEAL_CARDS, START_CARDS } from '../src/launcher-hud-core.js';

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

test('columnNumber: сталий двозначний номер за місцем у переліку HUD, а не серед видимих колонок', () => {
  assert.deepEqual(HUD_CARDS.map(card => columnNumber(HUD_CARDS, card.id)), ['01', '02', '03', '04', '05', '06', '07', '08']);
  assert.equal(columnNumber(HUD_CARDS, 'dshv'), '05');
  // Номер рахується від повного переліку: схована (вимкнена) колонка не зсуває решту.
  const visible = HUD_CARDS.filter(card => card.id !== 'air' && card.id !== 'artillery');
  assert.deepEqual(visible.map(card => columnNumber(HUD_CARDS, card.id)), ['01', '03', '05', '06', '07', '08']);
  const many = Array.from({ length: 12 }, (_, at) => ({ id: `m${at}` }));
  assert.equal(columnNumber(many, 'm9'), '10');
  assert.equal(columnNumber(many, 'm11'), '12');
  for (const [cards, id] of [[HUD_CARDS, 'немає'], [HUD_CARDS, ''], [HUD_CARDS, undefined], [[], 'pvk'], [null, 'pvk'], [undefined, 'pvk'], [[null, { id: 'pvk' }], 'x']]) {
    assert.equal(columnNumber(cards, id), '');
  }
  assert.equal(columnNumber([null, { id: 'pvk' }], 'pvk'), '02');
});

test('колонки: шість постійних номерів 01–06, ВЛАСН — 07, ССО колонки не має', async () => {
  assert.deepEqual(START_CARDS.map(card => columnNumber(HUD_CARDS, card.id)), ['01', '02', '03', '04', '05', '06']);
  assert.deepEqual(REVEAL_CARDS.map(card => columnNumber(HUD_CARDS, card.id)), ['07']);
  const js = await read('launcher-columns.js');
  assert.match(js, /for \(const card of \[\.\.\.START_CARDS, \.\.\.REVEAL_CARDS\]\) \{/);
  // Вимкнена в профілі й схована за станом профілю картка однаково ховає колонку; розгорнута — згортається.
  assert.match(js, /column\.hidden = source\.classList\.contains\('ew-module-off'\) \|\| source\.classList\.contains\('ew-start-hidden'\);/);
  assert.match(js, /if \(openId && columns\.get\(openId\)\?\.column\.hidden\) collapse\(false\);/);
});

test('tileRowSize: шість плиток — по три в ряд, сім-вісім — по чотири', () => {
  assert.equal(tileRowSize(6), 3);
  assert.equal(tileRowSize(5), 3);
  for (const n of [0, 1, 2, 3, 4, 7, 8, 9]) assert.equal(tileRowSize(n), 4, `${n} плиток`);
  for (const bad of [undefined, null, '', 'x', NaN]) assert.equal(tileRowSize(bad), 4);
  assert.equal(tileRowSize('6'), 3);
});

test('плитки: число в ряду ставить sync() разом із прихованістю колонок', async () => {
  const js = await read('launcher-columns.js');
  const sync = js.slice(js.indexOf('function sync() {'), js.indexOf('function', js.indexOf('function sync() {') + 10));
  assert.ok(sync.indexOf('column.hidden =') < sync.indexOf('strip.dataset.tileRow'), 'спершу прихованість, потім ряд');
  assert.match(sync, /strip\.dataset\.tileRow = String\(tileRowSize\(shown\)\);/);
  const css = await read('launcher-columns.css');
  assert.match(css, /@media \(min-width: 561px\) and \(max-width: 900px\) \{ \.ew-cols\[data-tile-row="3"\] \.ew-col \{ flex-basis: 32%; \} \}/);
  // Типово (сім-вісім плиток) — по чотири; на телефоні — по дві.
  const tiles = css.slice(css.indexOf('@media (max-width: 900px) {'), css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(tiles, /\.ew-col \{[^}]*flex: 1 1 24%/);
  assert.match(tiles, /@media \(max-width: 560px\) \{ \.ew-col \{ flex-basis: 49%;/);
});

test('stageEyebrow: надрядок «номер — код», без номера лишається сам код', () => {
  assert.equal(stageEyebrow('05', 'УДШВ'), '05 — УДШВ');
  assert.equal(stageEyebrow(columnNumber(HUD_CARDS, 'custom'), 'ВЛАСН'), '07 — ВЛАСН');
  assert.equal(stageEyebrow('', 'ПВК'), 'ПВК');
  assert.equal(stageEyebrow(undefined, 'ПВК'), 'ПВК');
  assert.equal(stageEyebrow('03', ''), '');
  assert.equal(stageEyebrow('03', null), '');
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

test('колонки: шапка без емблем — сталий номер, скорочення, назва у два рядки і стан із лампочкою', async () => {
  const js = await read('launcher-columns.js');
  const css = await read('launcher-columns.css');
  // Емблем-піктограм немає ні в колонці, ні в розгорнутому вигляді: вузли не створюються, а не ховаються.
  assert.doesNotMatch(js, /el\('img'|createElement\('img'\)|ew-col-emblem|brand-art\/emblems|\.src\s*=/);
  assert.doesNotMatch(css, /ew-col-emblem/);
  // Номер — з місця картки в HUD_CARDS; порядок вузлів шапки: номер, скорочення, назва, стан.
  assert.match(js, /const number = columnNumber\(HUD_CARDS, card\.id\);/);
  assert.match(js, /head\.append\(el\('span', 'ew-col-index', number\), el\('span', 'ew-col-code', card\.code\), el\('span', 'ew-col-name', [^)]*\)[^)]*\), state\);/);
  assert.doesNotMatch(css, /counter-reset|counter-increment|counter\(/);
  assert.match(js, /codeNode\.textContent = stageEyebrow\(entry\.number, card\.code\);/);
  // Кількість видимих колонок іде в CSS: від неї рахується ширина назви в найвужчій колонці.
  assert.match(js, /strip\.style\.setProperty\('--ew-col-n', String\(Math\.max\(1, shown\)\)\);/);
  assert.match(css, /@supports \(width: 1cqw\) \{\n  @media \(min-width: 901px\) \{\n    \.ew-col-name, \.ew-col-state \{\n      max-width: calc\(\(100cqw - \(var\(--ew-col-n, 8\) - 1\) \* var\(--ew-col-gap\)\) \/ \(var\(--ew-col-n, 8\) - 1 \+ var\(--ew-col-grow\)\) - 2 \* var\(--ew-head-pad\)\);/);
  assert.match(css, /\.ew-col:hover, \.ew-col:focus-visible \{ flex-grow: var\(--ew-col-grow\);/);

  // Назва: два врівноважені рядки, місце на два рядки, без трьох крапок і не дрібніша за 11px.
  const rule = selector => css.match(new RegExp(`\\n${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[^}]*\\}`))?.[0] || '';
  const name = rule('.ew-col-name');
  assert.match(name, /min-height: 2\.6em;/);
  assert.match(name, /font: 500 clamp\(11px, \.83vw, 12px\)\/1\.3 var\(--ew-display\);/);
  assert.match(name, /text-transform: uppercase;/);
  assert.match(name, /text-wrap: balance;/);
  assert.doesNotMatch(name, /nowrap|overflow: hidden|line-clamp/);
  assert.doesNotMatch(css, /text-overflow|ellipsis|line-clamp/);
  // Скорочення: рядок вищий за літери Oswald (інакше вони виходять за межі рядка), поля це компенсують.
  const code = rule('.ew-col-code');
  assert.match(code, /font: 600 clamp\(24px, 2\.3vw, 34px\)\/1\.5 var\(--ew-display\);/);
  assert.match(code, /margin: calc\(clamp\(10px, calc\(4vh - 20px\), 16px\) - \.25em\) 0 -\.25em;/);
  assert.match(code, /white-space: nowrap;/);
  // Жоден кегль шапки чи сцени не менший за 11px.
  for (const [, size] of css.matchAll(/font(?:-size)?: [^;]*?(\d+(?:\.\d+)?)px/g)) assert.ok(Number(size) >= 11, `кегль ${size}px`);
  for (const [, size] of css.matchAll(/font(?:-size)?: [^;]*?clamp\((\d+(?:\.\d+)?)px, [^)]*vw/g)) assert.ok(Number(size) >= 11, `нижня межа ${size}px`);

  // Стан: квадратна лампочка кольору тексту, лише коли підпис не порожній; довгий підпис переноситься.
  assert.match(css, /\.ew-col-state:not\(:empty\)::before, \.ew-col-status b:not\(:empty\)::before \{\n  content: ""; display: inline-block; width: 5px; height: 5px; [^}]*background: currentColor;\n\}/);
  assert.doesNotMatch(css, /\.ew-col-state::before|\.ew-col-status b::before/);
  const state = rule('.ew-col-state');
  assert.match(state, /overflow-wrap: break-word;/);
  assert.doesNotMatch(state, /nowrap|overflow: hidden/);
  assert.match(css, /\.ew-col-state\[data-tone="bound"\] \{ color: #86efac; \}\n\.ew-col-state\[data-tone="wait"\] \{ color: #fbbf24; \}/);
  assert.match(css, /\.ew-col-status b\[data-tone="bound"\] \{ color: #86efac; \}\n\.ew-col-status b\[data-tone="wait"\] \{ color: #fbbf24; \}/);

  // Риска під номером у спокої нейтральна; колір роду — лише під мишею чи з фокусом, разом зі скороченням.
  assert.match(css, /\.ew-col-index::after \{[^}]*background: rgba\(203, 213, 225, \.5\); \}/);
  assert.match(css, /\.ew-col:hover \.ew-col-index::after, \.ew-col:focus-visible \.ew-col-index::after \{ background: var\(--accent\); \}/);
  assert.match(css, /\.ew-col:hover \.ew-col-code, \.ew-col:focus-visible \.ew-col-code \{ color: var\(--accent\); \}/);
  assert.match(css, /\.ew-col:hover \.ew-col-name, \.ew-col:focus-visible \.ew-col-name \{ color: #f8fafc; \}/);
  // Фокус із клавіатури малюється на шарі над фото: тінь самої кнопки лежить під фото й не видна.
  assert.match(css, /\.ew-col:focus-visible::after \{\n  box-shadow: inset 0 0 0 2px var\(--accent\), inset 0 0 0 4px rgba\(4, 8, 17, \.92\), inset 0 0 0 6px #f8fafc;\n\}/);
  assert.doesNotMatch(css, /\.ew-col:focus-visible \{[^}]*box-shadow/);
  // Плитки: затемнення під шапкою і екран, що гортається до нижніх рядів.
  const tiles = css.slice(css.indexOf('@media (max-width: 900px) {'), css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(tiles, /#view-start\.hud-ready\.hud-view-columns \{ grid-template-rows: auto minmax\(min-content, 1fr\) auto; \}/);
  assert.match(tiles, /\.ew-col-head \{[^}]*background: linear-gradient\(180deg, rgba\(4, 8, 17, \.68\) 0, rgba\(4, 8, 17, \.68\) calc\(100% - 36px\), transparent 100%\);/);
});

test('колонки: Oswald підключено з репозиторію під власною назвою, без мережі', async () => {
  const css = await read('launcher-columns.css');
  const faces = css.match(/@font-face \{[^}]*\}/g) || [];
  assert.equal(faces.length, 4);
  const seen = [];
  for (const face of faces) {
    assert.match(face, /font-family: "EW Columns";/);
    assert.match(face, /font-display: swap;/);
    assert.match(face, /unicode-range: U\+/);
    const [, file, subset, weight] = face.match(/src: url\("\.\/guides\/fonts\/(oswald-(cyrillic|latin)-(500|600)-normal\.woff2)"\) format\("woff2"\);/) || [];
    assert.ok(file, face);
    assert.match(face, new RegExp(`font-weight: ${weight};`));
    assert.ok((await stat(new URL(`../src/guides/fonts/${file}`, import.meta.url))).size > 5_000, file);
    seen.push(`${subset}-${weight}`);
  }
  assert.deepEqual(seen.sort(), ['cyrillic-500', 'cyrillic-600', 'latin-500', 'latin-600']);
  // Кирилиця з «ґ», латиниця з цифрами й тире — усе, що є в шапках і надрядку.
  assert.match(css, /unicode-range: U\+0301, U\+0400-045F, U\+0490-0491,/);
  assert.match(css, /unicode-range: U\+0000-00FF, [^;]*U\+2000-206F,/);
  assert.ok((await stat(new URL('../src/guides/fonts/licenses/oswald.txt', import.meta.url))).size > 1_000);
  assert.doesNotMatch(css, /https?:|\/\/fonts\.|@import|url\("\/|url\(\/|PT Sans|pt-sans/i);
  // Oswald — лише через змінну --ew-display; опис, службовий рядок і пігулки лишаються шрифтом HUD.
  assert.match(css, /--ew-display: "EW Columns", "Arial Narrow", "Roboto Condensed", var\(--hud-sans\);/);
  assert.equal(css.match(/"EW Columns"/g).length, 5);
  assert.match(css, /\.ew-col-desc \{[^}]*font: 400 15px\/1\.6 var\(--hud-sans\);/);
  assert.match(css, /\.ew-col-status \{[^}]*font: 700 11px\/1\.4 var\(--hud-sans\);/);
  assert.doesNotMatch(css, /\.hud-chip[^{]*\{[^}]*--ew-display/);
});

test('колонки: розгорнутий вигляд — надрядок, пігулки HUD, стрілки поза назвою кнопки, суцільне бліде скорочення', async () => {
  const js = await read('launcher-columns.js');
  const css = await read('launcher-columns.css');
  // Стрілки — окремі вузли, сховані від читача екрана; назва кнопки — лише текст.
  assert.match(js, /const node = el\('span', 'ew-col-arrow', glyph\);\n    node\.setAttribute\('aria-hidden', 'true'\);/);
  assert.match(js, /const backBtn = el\('button', 'hud-chip ew-col-back'\);/);
  assert.match(js, /backBtn\.append\(arrow\('←'\), el\('span', '', 'Усі роди військ'\)\);/);
  assert.match(js, /openBtn\.append\(openLabel, arrow\('→'\)\);/);
  assert.match(js, /openLabel\.textContent = `Відкрити дашборд \$\{card\.code\}`;/);
  assert.match(js, /const tableBtn = el\('button', 'hud-chip', 'Таблиця й файли…'\);/);
  assert.doesNotMatch(js, /textContent = `[^`]*[←→]/);
  assert.match(css, /\.ew-col-arrow \{ font: 600 14px\/1 var\(--hud-sans\); letter-spacing: 0; \}/);
  // Пігулки: ціль натискання не нижча за 32px і видиме кільце фокуса.
  // Для модулів без таблиці кнопка «Таблиця й файли…» схована: власний display пігулки не має її повертати.
  assert.match(js, /tableBtn\.hidden = !card\.slot;/);
  assert.match(css, /\.ew-col-stage \.hud-chip \{ display: inline-flex;[^}]*\}\n[^\n]*\n\.ew-col-stage \.hud-chip\[hidden\] \{ display: none; \}/);
  const [, chipHeight] = css.match(/\.ew-col-stage \.hud-chip \{[^}]*min-height: (\d+)px;/) || [];
  assert.ok(Number(chipHeight) >= 32, `пігулка ${chipHeight}px`);
  assert.match(css, /\.ew-col-stage \.hud-chip:focus-visible, \.ew-col-open:focus-visible \{ outline: 2px solid #f8fafc; outline-offset: 2px; \}/);
  assert.match(css, /\.ew-col-open \{[^}]*min-height: 44px;[^}]*font: 500 15px\/1\.2 var\(--ew-display\);/);
  // Надрядок із рискою кольору роду; назва — не більша за 58px, врівноважена.
  assert.match(css, /\.ew-col-stage-code::before \{ content: ""; flex: none; width: 28px; height: 2px; background: var\(--accent\); \}/);
  assert.match(css, /\.ew-col-title \{[^}]*font: 500 clamp\(32px, 4vw, 58px\)\/1\.1 var\(--ew-display\);[^}]*text-wrap: balance;/);
  // Велике скорочення: суцільне, без контуру, з обмеженим розміром (п’ять літер уміщаються на телефоні).
  const ghost = css.match(/\n\.ew-col-ghost \{[^}]*\}/)[0];
  assert.match(ghost, /font: 600 clamp\(96px, 17vw, 260px\)\/\.9 var\(--ew-display\);/);
  assert.match(ghost, /color: #e6ebf2; color: color-mix\(in srgb, var\(--accent\) 22%, #fff\);/);
  assert.match(ghost, /mask-image: linear-gradient\(180deg, #000 30%, transparent 98%\);/);
  assert.doesNotMatch(css, /text-stroke|color: transparent/);
});

test('колонки: правки рев’ю — одна розширена колонка, кільце над затемненням, зсув фото УДШВ, контраст рядка файла', async () => {
  const js = await read('launcher-columns.js');
  const css = await read('launcher-columns.css');
  const hud = await read('launcher-hud-core.js');
  // Після Escape фокус лишається на колонці: якщо мишею наведено іншу, фокусована не розширюється вдруге.
  assert.match(css, /\.ew-cols:has\(\.ew-col:hover\) \.ew-col:focus-visible:not\(:hover\) \{ flex-grow: 1; \}/);
  // Коли рух вимкнено, колонки не розширюються ні від наведення, ні від фокуса.
  assert.match(css, /html\[data-motion="off"\] \.ew-col:hover, html\[data-motion="off"\] \.ew-col:focus-visible \{ flex-grow: 1; \}/);
  // На плитках рамка й кільце фокуса малюються над затемненням шапки.
  const tiles = css.slice(css.indexOf('@media (max-width: 900px) {'), css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(tiles, /\.ew-col::after \{ z-index: 1; \}/);
  // УДШВ: кадр позначено, і у високому вікні фото зсувається праворуч, не далі за запас кадру; на плитках зсуву немає.
  assert.match(js, /stage\.dataset\.card = id;/);
  assert.match(css, /@media \(min-width: 901px\) \{\n  \.ew-col-stage\[data-card="dshv"\] \.ew-col-stage-art \{\n    background-position-x: calc\(50% \+ clamp\(0px, [^;]*79\.9vh - 50vw[^;]*\)\);/);
  // Рядок файла в розгорнутому вигляді — кольором опису, не приглушеним; затемнення тягнеться далі у вузькому вікні.
  assert.match(css, /\.ew-col-status span \{ color: #cbd5e1;/);
  assert.match(css, /transparent max\(58%, calc\(1200px - 100%\)\)/);
  // «Таблиця 1» не розривається між рядками.
  assert.match(hud, /«Таблиця 1»/);
});

test('колонки: винищувач ПС у смузі наближено, розгорнутий вигляд показує весь кадр', async () => {
  const css = await read('launcher-columns.css');
  assert.match(css, /\.ew-col\[data-col="air"\] \.ew-col-art \{ background-size: auto 190%; background-position: 50% 69\.5%; \}/);
  // Наближення стосується лише смуги, не фото розгорнутого вигляду.
  assert.doesNotMatch(css, /\.ew-col-stage[^{]*\[data-card="air"\]/);
});
