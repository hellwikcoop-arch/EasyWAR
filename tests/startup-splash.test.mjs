import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { HUD_CARDS } from '../src/launcher-hud-core.js';
import {
  SPLASH,
  SPLASH_SLOGAN,
  SPLASH_TILES,
  introStage,
  progressValue,
  shouldRunSplash,
  splashClockMs,
  splashFinished,
  tileDelayMs,
  visibleTileCount,
} from '../src/startup-splash-core.js';

const read = (name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('інтро показує ті самі вісім модулів, що й стартовий екран: код, колір, колонка, назва картки', async () => {
  assert.equal(SPLASH_TILES.length, HUD_CARDS.length);
  assert.deepEqual([...SPLASH_TILES.map(t => t.id)].sort(), HUD_CARDS.map(c => c.id).sort());
  const html = await read('index.html');
  for (const tile of SPLASH_TILES) {
    const card = HUD_CARDS.find(c => c.id === tile.id);
    assert.equal(tile.code, card.code, `${tile.id}: код як у лаунчері`);
    assert.equal(tile.accent, card.accent, `${tile.id}: колір як у лаунчері`);
    assert.equal(tile.side, card.side, `${tile.id}: та сама колонка`);
    assert.equal(tile.soon, Boolean(card.soon));
    assert.ok(html.includes(`<h3>${tile.label}</h3>`), `${tile.id}: «${tile.label}» — назва картки стартового екрана`);
    assert.match(tile.label, /^[А-ЯІЇЄҐа-яіїєґ’' ]+$/, `${tile.id}: назва українською`);
  }
  // Поява рядками навхрест: лівий, правий, лівий…, у порядку колонок лаунчера.
  const left = HUD_CARDS.filter(c => c.side === 'left').map(c => c.id);
  const right = HUD_CARDS.filter(c => c.side === 'right').map(c => c.id);
  assert.deepEqual(SPLASH_TILES.map(t => t.id), left.flatMap((id, i) => [id, right[i]]).filter(Boolean));
});

test('сцена збирається по черзі: кільця → EW → easyWAR → підпис → модулі → слоган → смужка', () => {
  const order = [SPLASH.ringInMs, SPLASH.markInMs, SPLASH.wordInMs, SPLASH.subtitleInMs, SPLASH.tilesStartMs];
  for (let i = 1; i < order.length; i += 1) assert.ok(order[i - 1] < order[i], `крок ${i} після кроку ${i - 1}`);
  const lastTile = tileDelayMs(SPLASH_TILES.length - 1);
  assert.ok(lastTile < SPLASH.sloganInMs, 'слоган після останнього модуля');
  assert.ok(SPLASH.sloganInMs < SPLASH.introMs, 'слоган до смужки завантаження');
  assert.ok(SPLASH.introMs + SPLASH.progressMinMs <= 7000, 'уся заставка коротка: не довше ≈7 с');
  assert.deepEqual(introStage(0), { ring: false, mark: false, word: false, subtitle: false, sweep: false, slogan: false, tiles: 0 });
  const mid = introStage(SPLASH.tilesStartMs);
  assert.equal(mid.mark && mid.word && mid.subtitle && mid.ring, true);
  assert.equal(mid.tiles, 1);
  assert.equal(mid.slogan, false);
  const end = introStage(SPLASH.introMs);
  assert.equal(end.tiles, SPLASH_TILES.length);
  assert.equal(end.slogan, true);
});

test('модулі з’являються один за одним', () => {
  assert.equal(tileDelayMs(0), SPLASH.tilesStartMs);
  assert.equal(tileDelayMs(1) - tileDelayMs(0), SPLASH.tileStaggerMs);
  assert.equal(visibleTileCount(0), 0);
  assert.equal(visibleTileCount(SPLASH.tilesStartMs - 1), 0);
  assert.equal(visibleTileCount(SPLASH.tilesStartMs), 1);
  assert.equal(visibleTileCount(tileDelayMs(2)), 3);
  assert.equal(visibleTileCount(1e9), SPLASH_TILES.length);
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
  assert.match(js, /new URL\('\.\/brand-art\/easywar-ew\.svg', import\.meta\.url\)/, 'монограма EW — та сама, що в лаунчері');
  for (const card of HUD_CARDS) {
    assert.match(js, new RegExp(`new URL\\('\\./brand-art/emblems/${card.id}\\.webp', import\\.meta\\.url\\)`), `${card.id}: емблема лаунчера`);
  }
  assert.match(js, /e\.key === 'Escape'|event\.key === 'Escape'/, 'Escape skips');
  assert.match(js, /prefers-reduced-motion: reduce/, 'respects reduced motion');
  assert.match(js, /launcher\.inert = true[\s\S]*launcher\.inert = false/, 'launcher is not focusable under the splash and is released afterwards');
  assert.match(css, /animation: ew-splash-failsafe 0s linear 20s forwards/, 'CSS removes the splash even if the script never runs');
  assert.match(css, /html\[data-motion="off"\] \.ew-intro__grid/, 'перемикач «Анімація: вимк.» зупиняє фонові рухи');
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*\.ew-intro__label/, 'вузьке вікно: лише емблеми й коди');
});

test('слоган під логотипом — один рядок українською', () => {
  assert.match(SPLASH_SLOGAN, /[А-Яа-яІіЇїЄєҐґ]/, 'slogan is in Ukrainian');
  assert.ok(SPLASH_SLOGAN.length <= 48, 'slogan fits on one line');
});

test('усі написи заставки — великими літерами через CSS, у коді звичайний регістр', async () => {
  const css = await read('startup-splash.css');
  for (const cls of ['.ew-intro__slogan', '.ew-intro__label', '.ew-intro__subtitle', '.ew-splash__loading-text', '.ew-splash__skip']) {
    const block = css.match(new RegExp(`${cls.replace('.', '\\.')}\\s*\\{[^}]*\\}`));
    assert.ok(block && /text-transform: uppercase/.test(block[0]), `${cls} is uppercase`);
  }
  assert.notEqual(SPLASH_SLOGAN, SPLASH_SLOGAN.toUpperCase(), 'text is stored in normal case');
  for (const tile of SPLASH_TILES) assert.notEqual(tile.label, tile.label.toUpperCase());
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
