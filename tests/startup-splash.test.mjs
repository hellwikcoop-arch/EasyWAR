import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { HUD_CARDS, REVEAL_CARDS, START_CARDS } from '../src/launcher-hud-core.js';
import { columnNumber } from '../src/launcher-columns-core.js';
import * as splashCore from '../src/startup-splash-core.js';
import {
  SPLASH,
  SPLASH_COLUMN_TILES,
  SPLASH_SLOGAN,
  introStage,
  progressValue,
  shouldRunSplash,
  splashClockMs,
  splashColumnTiles,
  splashFinished,
  tileDelayMs,
  visibleTileCount,
} from '../src/startup-splash-core.js';

const read = (name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('інтро показує ті самі модулі, що й стартовий екран: код, колір, номер, назва картки', async () => {
  assert.deepEqual(SPLASH_COLUMN_TILES.map(t => t.id), [...START_CARDS, ...REVEAL_CARDS].map(c => c.id), 'зліва направо в порядку лаунчера, ВЛАСН сьомою');
  assert.ok(!SPLASH_COLUMN_TILES.some(t => t.id === 'sso'), 'схованої ССО в інтро немає');
  const html = await read('index.html');
  for (const tile of SPLASH_COLUMN_TILES) {
    const card = HUD_CARDS.find(c => c.id === tile.id);
    assert.equal(tile.code, card.code, `${tile.id}: код як у лаунчері`);
    assert.equal(tile.accent, card.accent, `${tile.id}: колір як у лаунчері`);
    assert.equal(tile.number, columnNumber(HUD_CARDS, tile.id), `${tile.id}: номер колонки як у лаунчері`);
    assert.equal(tile.label, card.name, `${tile.id}: назва — з каталогу карток`);
    assert.equal(tile.soon, Boolean(card.soon));
    assert.ok(html.includes(`<h3>${tile.label}</h3>`), `${tile.id}: «${tile.label}» — назва картки стартового екрана`);
    assert.match(tile.label, /^[А-ЯІЇЄҐа-яіїєґ’' ]+$/, `${tile.id}: назва українською`);
  }
  assert.deepEqual(SPLASH_COLUMN_TILES.map(t => t.number), ['01', '02', '03', '04', '05', '06', '07']);
});

test('колонки інтро — ті, що показує лаунчер; без лаунчера чи без збігу — шість постійних', () => {
  const six = START_CARDS.map(c => c.id);
  assert.deepEqual(splashColumnTiles().map(t => t.id), six, 'лаунчер ще не готовий');
  assert.deepEqual(splashColumnTiles([]).map(t => t.id), six);
  assert.deepEqual(splashColumnTiles(['невідома']).map(t => t.id), six, 'жоден id не збігся: панель не порожня');
  assert.deepEqual(splashColumnTiles(null).map(t => t.id), six);
  assert.deepEqual(splashColumnTiles(['pvk', 'dshv', 'custom']).map(t => t.id), ['pvk', 'dshv', 'custom'], 'ВЛАСН поруч з іншими — і в інтро');
  assert.deepEqual(splashColumnTiles(['custom']).map(t => t.number), ['07'], 'профіль лише з ВЛАСН: інтро з однією колонкою, як лаунчер');
  assert.deepEqual(splashColumnTiles(['air', 'sso', 'rocket']).map(t => t.id), ['air', 'rocket'], 'ССО колонки не має');
});

test('контракт із колонками: прихована колонка має hidden, колонка — data-col з id картки', async () => {
  const columns = await read('launcher-columns.js');
  const js = await read('startup-splash.js');
  assert.match(columns, /column\.dataset\.col = card\.id;/);
  assert.match(columns, /column\.hidden = !card\?\.shown;/);
  assert.doesNotMatch(columns, /strip\.hidden = /, 'смуга колонок не ховається');
  assert.match(js, /document\.querySelectorAll\('#view-start \.ew-cols \.ew-col:not\(\[hidden\]\)'\)\]\.map\(col => col\.dataset\.col\)/);
  assert.match(js, /const columnTiles = splashColumnTiles\(shownIds\);/);
  const core = await read('startup-splash-core.js');
  assert.doesNotMatch(core, /LABELS/, 'назви не дублюються: беруться з card.name');
  assert.match(core, /label: card\.name,/);
});

test('радар прибрано: інтро завжди «Колонки», вибір вигляду ніхто не читає', async () => {
  for (const name of ['SPLASH_TILES', 'SPLASH_COLUMNS', 'splashView']) assert.equal(name in splashCore, false, `${name} прибрано`);
  const core = await read('startup-splash-core.js');
  const js = await read('startup-splash.js');
  for (const src of [core, js]) {
    assert.doesNotMatch(src, /readStartView|splashView|ew\.startView|SPLASH_TILES|SPLASH_COLUMNS|columnsView/);
    assert.doesNotMatch(src, /ew-intro__radar|ew-intro__ring|ew-intro__sweep|is-sweeping|brand-art\/emblems\//);
  }
  assert.match(js, /el\('div', 'ew-intro ew-intro--columns'\)/, 'сцена колонок будується завжди');
  assert.match(js, /root\.classList\.add\('is-columns'\)/);
  // Правил старої сцени радара (кільця, промінь, модулі з емблемами у двох колонках) у стилях теж немає.
  const css = await read('startup-splash.css');
  assert.doesNotMatch(css, /ew-intro__(scene|center|radar|rings?|ticks|sweep|glow|col\b|col--|mod|emblem|code|label)|is-sweeping|у двох колонках/);
});

test('вузьке вікно: плитки заставки — як у лаунчері, слоган не виходить за край вікна', async () => {
  const js = await read('startup-splash.js');
  const css = await read('startup-splash.css');
  assert.match(js, /import \{ tileRowSize \} from '\.\/launcher-columns-core\.js';/);
  assert.match(js, /panel\.dataset\.tileRow = String\(tileRowSize\(colEls\.length\)\);/);
  const narrow = css.match(/@media \(max-width: 900px\) \{\n[\s\S]*?\n\}/)?.[0] || '';
  assert.match(narrow, /\.ew-intro__colx \{ flex: 1 1 calc\(25% - 2px\); \}/);
  assert.match(narrow, /\.ew-intro__panel\[data-tile-row="3"\] \.ew-intro__colx \{ flex-basis: calc\(33\.333% - 2px\); \}/);
  const phone = css.match(/@media \(max-width: 560px\) \{\n[\s\S]*?\n\}/)?.[0] || '';
  assert.match(phone, /flex-basis: calc\(50% - 2px\);/);
  // Ті самі межі, що в launcher-columns.css: 4 в ряд, 5–6 — по 3, на телефоні по 2.
  const launcher = await read('launcher-columns.css');
  assert.match(launcher, /@media \(min-width: 561px\) and \(max-width: 900px\) \{ \.ew-cols\[data-tile-row="3"\] \.ew-col \{ flex-basis: 32%; \} \}/);
  assert.match(launcher, /@media \(max-width: 560px\) \{ \.ew-col \{ flex-basis: 49%;/);
  assert.match(js, /top: `\$\{Math\.min\(rect\.bottom, window\.innerHeight\) - 34\}px`/);
});

test('інтро збирається по черзі: логотип → панель → колонки зліва направо → слоган → смужка', () => {
  const n = SPLASH_COLUMN_TILES.length;
  assert.ok(SPLASH.markInMs < SPLASH.wordInMs && SPLASH.wordInMs < SPLASH.subtitleInMs, 'EW → easyWAR → підпис');
  assert.ok(SPLASH.subtitleInMs < SPLASH.panelInMs, 'панель після підпису');
  assert.ok(SPLASH.panelInMs < SPLASH.tilesStartMs, 'колонки після панелі');
  assert.ok(SPLASH.brandOutMs <= SPLASH.tilesStartMs, 'логотип іде до першої колонки й не перекриває фото');
  assert.ok(tileDelayMs(n - 1) < SPLASH.sloganInMs, 'слоган після останньої колонки');
  assert.ok(SPLASH.sloganInMs < SPLASH.introMs, 'слоган до смужки завантаження');
  assert.ok(SPLASH.introMs + SPLASH.progressMinMs <= 7000, 'уся заставка коротка: не довше ≈7 с');
  assert.deepEqual(introStage(0), { mark: false, word: false, subtitle: false, slogan: false, brandOut: false, panel: false, tiles: 0 });
  const mid = introStage(SPLASH.tilesStartMs);
  assert.equal(mid.mark && mid.word && mid.subtitle && mid.panel && mid.brandOut, true);
  assert.equal(mid.tiles, 1);
  assert.equal(mid.slogan, false);
  const end = introStage(SPLASH.introMs);
  assert.equal(end.tiles, n);
  assert.equal(end.slogan, true);
});

test('модулі з’являються один за одним', () => {
  assert.equal(tileDelayMs(0), SPLASH.tilesStartMs);
  assert.equal(tileDelayMs(1) - tileDelayMs(0), SPLASH.tileStaggerMs);
  assert.equal(visibleTileCount(0), 0);
  assert.equal(visibleTileCount(SPLASH.tilesStartMs - 1), 0);
  assert.equal(visibleTileCount(SPLASH.tilesStartMs), 1);
  assert.equal(visibleTileCount(tileDelayMs(2)), 3);
  assert.equal(visibleTileCount(1e9), SPLASH_COLUMN_TILES.length);
});

test('progress never completes before the launcher is ready', () => {
  assert.equal(progressValue(-500, true), 0);
  assert.equal(progressValue(SPLASH.progressMinMs / 2, true), 0.5);
  assert.equal(progressValue(SPLASH.progressMinMs * 10, true), 1);
  assert.equal(progressValue(SPLASH.progressMinMs * 10, false), 0.9, 'waiting for the launcher holds the bar at 90%');
  assert.equal(splashFinished(SPLASH.progressMinMs + SPLASH.holdMs, false), false);
  assert.equal(splashFinished(SPLASH.progressMinMs, true), false, 'bar must be full and held first');
  assert.equal(splashFinished(SPLASH.progressMinMs + SPLASH.holdMs, true), true);
});

test('годинник рахує від першого кадру й не йде в мінус', () => {
  assert.equal(splashClockMs(1500), 1500);
  assert.equal(splashClockMs(-20), 0);
  assert.equal(splashClockMs(undefined), 0);
  assert.equal(splashClockMs(NaN), 0);
});

test('reduced motion skips the splash', () => {
  assert.equal(shouldRunSplash({ reducedMotion: true }), false);
  assert.equal(shouldRunSplash({ reducedMotion: false }), true);
  assert.equal(shouldRunSplash(), true);
});

test('index.html hosts an empty splash shell and loads its stylesheet and module', async () => {
  const html = await read('index.html');
  assert.match(html, /<link href="\.\/startup-splash\.css" rel="stylesheet"\/>/);
  assert.match(html, /<body>\s*<!--[^>]*-->\s*<div class="ew-splash" id="ew-splash"><\/div>/, 'shell is the first element, so it covers the launcher from the first paint');
  assert.match(html, /<script type="module" src="\.\/startup-splash\.js"><\/script>\s*<\/body>/);
  assert.ok(
    html.indexOf('<script type="module" src="./startup-splash.js">') > html.indexOf('<script type="module" src="./launcher-tools.js">'),
    'launcher tools load first',
  );
});

test('заставка локальна, без відео й мережі, і не тримає користувача', async () => {
  const js = await read('startup-splash.js');
  const css = await read('startup-splash.css');
  assert.doesNotMatch(js, /https?:\/\//, 'no network addresses');
  assert.doesNotMatch(js, /\bfetch\s*\(|<video|createElement\('video'\)|\.mp4/, 'жодного відео й запитів');
  assert.doesNotMatch(js, /localStorage|sessionStorage|indexedDB/, 'splash stores nothing');
  const core = await read('startup-splash-core.js');
  assert.doesNotMatch(core, /localStorage|sessionStorage\??\.setItem\(['"]ew\.|indexedDB/, 'ядро заставки нічого не зберігає і не читає вигляд');
  assert.match(js, /new URL\('\.\/brand-art\/easywar-ew\.svg', import\.meta\.url\)/, 'монограма EW — локальний файл');
  // Кадри колонок — з того самого переліку, що й смуги лаунчера (launcher-photos.js): у вузькій смузі
  // заставка показує той самий віддалений кадр, а не повне фото власника.
  assert.match(js, /import \{ stripPhoto \} from '\.\/launcher-photos\.js';/);
  assert.match(js, /art\.style\.backgroundImage = `url\("\$\{stripPhoto\(tile\.id\)\}"\)`;/);
  assert.doesNotMatch(js, /brand-art\/columns\/|PHOTO_SRC/, 'власного переліку фото в заставці немає');
  const columns = await read('launcher-columns.js');
  assert.match(columns, /art\.style\.backgroundImage = `url\("\$\{stripPhoto\(card\.id\)\}"\)`;/, 'смуга лаунчера — той самий stripPhoto');
  const { stripPhoto, COLUMN_PHOTO_SRC, PHOTO_SRC } = await import('../src/launcher-photos.js');
  for (const card of HUD_CARDS) {
    assert.equal(stripPhoto(card.id), COLUMN_PHOTO_SRC[card.id] || PHOTO_SRC[card.id], card.id);
    assert.ok(stripPhoto(card.id).endsWith(COLUMN_PHOTO_SRC[card.id] ? `/brand-art/columns/${card.id}-column.webp` : `/brand-art/columns/${card.id}.webp`), card.id);
  }
  assert.equal(stripPhoto('немає'), '');
  // Наближення кадру ПС прибрано і в лаунчері, і тут: кадр смуги вже віддалений.
  assert.doesNotMatch(css, /data-col="air"/);
  assert.match(js, /#view-start \.ew-cols \.ew-col:not\(\[hidden\]\)/, '«Колонки» беруть рівно ті колонки, що показує лаунчер');
  assert.match(js, /e\.key === 'Escape'|event\.key === 'Escape'/, 'Escape skips');
  assert.match(js, /prefers-reduced-motion: reduce/, 'respects reduced motion');
  assert.match(js, /launcher\.inert = true[\s\S]*launcher\.inert = false/, 'launcher is not focusable under the splash and is released afterwards');
  assert.match(css, /animation: ew-splash-failsafe 0s linear 20s forwards/, 'CSS removes the splash even if the script never runs');
  assert.match(css, /html\[data-motion="off"\] \.ew-intro__grid/, 'перемикач «Анімація: вимк.» зупиняє фонові рухи');
});

test('слоган під логотипом — один рядок українською', () => {
  assert.match(SPLASH_SLOGAN, /[А-Яа-яІіЇїЄєҐґ]/, 'slogan is in Ukrainian');
  assert.ok(SPLASH_SLOGAN.length <= 48, 'slogan fits on one line');
});

test('усі написи заставки — великими літерами через CSS, у коді звичайний регістр', async () => {
  const css = await read('startup-splash.css');
  for (const cls of ['.ew-intro__slogan', '.ew-intro__colx-name', '.ew-intro__subtitle', '.ew-splash__loading-text', '.ew-splash__skip']) {
    const block = css.match(new RegExp(`${cls.replace('.', '\\.')}\\s*\\{[^}]*\\}`));
    assert.ok(block && /text-transform: uppercase/.test(block[0]), `${cls} is uppercase`);
  }
  assert.notEqual(SPLASH_SLOGAN, SPLASH_SLOGAN.toUpperCase(), 'text is stored in normal case');
  for (const tile of SPLASH_COLUMN_TILES) assert.notEqual(tile.label, tile.label.toUpperCase());
});

test('uplink-смужка: кроки лише з реальних подій, ступінчасті поділки й табло', async () => {
  const core = await import('../src/startup-splash-core.js');
  const { uplinkPhase, litTicks, uplinkPercent, UPLINK_PHASES } = core;
  assert.deepEqual(UPLINK_PHASES.map(p => p.id), ['page', 'fonts', 'launch', 'ready']);
  assert.equal(uplinkPhase({}).id, 'page');
  assert.equal(uplinkPhase({ pageLoaded: true }).id, 'fonts');
  assert.equal(uplinkPhase({ pageLoaded: true, fontsReady: true }).id, 'launch', '«Готово» лише на 100%');
  assert.equal(uplinkPhase({ done: true }).id, 'ready');
  assert.equal(litTicks(0), 0);
  assert.equal(litTicks(0.5), 12);
  assert.equal(litTicks(0.999), 23, 'остання поділка лише на 100%');
  assert.equal(litTicks(1), 24);
  assert.equal(litTicks(NaN), 0);
  assert.equal(uplinkPercent(0.47), '047');
  assert.equal(uplinkPercent(1), '100');
  for (const p of UPLINK_PHASES) assert.notEqual(p.label, p.label.toUpperCase(), 'текст у звичайному регістрі');
  const js = await read('startup-splash.js');
  assert.match(js, /uplinkPhase\(\{ pageLoaded, fontsReady: fontsLoaded, done: ready && progress >= 1 \}\)/);
  assert.match(js, /ew-uplink__ticks/);
  const css = await read('startup-splash.css');
  assert.match(css, /html\[data-motion="off"\] \.ew-uplink__rail i/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*\.ew-uplink__rail i, \.ew-uplink__fx \{ animation: none; \}/);
  assert.doesNotMatch(css.slice(css.indexOf('.ew-uplink')), /https?:\/\/(?!www\.w3\.org)/, 'без зовнішніх запитів');
});
