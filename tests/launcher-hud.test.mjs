import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  HUD_CARDS,
  azimuthDeg,
  bindLabel,
  cardEdgePoint,
  cardIdFromButton,
  cardStatus,
  hudCard,
  lockLines,
  readoutText,
} from '../src/launcher-hud-core.js';

const read = (name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('вісім карток HUD збігаються з реальними видами, телефон лише в ПВК і УДШВ', () => {
  assert.deepEqual(HUD_CARDS.map(card => card.id), ['pvk', 'air', 'army', 'artillery', 'dshv', 'rocket', 'custom', 'sso']);
  assert.deepEqual(HUD_CARDS.filter(card => card.side === 'left').map(card => card.id), ['pvk', 'air', 'army', 'artillery']);
  assert.deepEqual(HUD_CARDS.filter(card => card.phone).map(card => card.id), ['pvk', 'dshv']);
  assert.equal(hudCard('artillery').slot, '');
  assert.equal(hudCard('sso').soon, true);
  assert.equal(cardIdFromButton({ dataset: { branch: 'air' }, getAttribute: () => '' }), 'air');
  assert.equal(cardIdFromButton({ dataset: {}, getAttribute: name => (name === 'aria-controls' ? 'dshv-tile' : '') }), 'dshv');
});

test('стан картки береться зі слота профілю і не вигадує назву файлу', () => {
  const air = hudCard('air');
  assert.equal(cardStatus(air, { profileApi: true, profileOpen: true, fileName: 'zvedena.xlsx' }).label, 'ПІДКЛЮЧЕНО');
  assert.equal(cardStatus(air, { profileApi: true, profileOpen: true, fileName: 'zvedena.xlsx' }).file, 'zvedena.xlsx');
  assert.equal(cardStatus(air, { profileApi: true, profileOpen: true, fileName: '' }).label, 'ОЧІКУЄ ТАБЛИЦЮ');
  assert.match(cardStatus(air, { profileApi: true, profileOpen: false }).file, /Профіль не обрано/);
  assert.match(cardStatus(air, { profileApi: false }).file, /в застосунку/);
  assert.match(cardStatus(hudCard('artillery'), { profileApi: true, profileOpen: true, fileName: 'чужий.xlsx' }).file, /слота профілю немає/);
  assert.equal(cardStatus(hudCard('sso')).label, 'У РОЗРОБЦІ');
  const custom = cardStatus(hudCard('custom'), { customKnown: true, customCount: 2 });
  assert.equal(custom.file, '2 модулі SQLite');
  assert.equal(cardStatus(hudCard('custom'), { customKnown: true, customCount: 0 }).file, 'Модулів SQLite ще немає');
  assert.match(cardStatus(hudCard('custom'), {}).file, /SQLite/);
  for (const card of HUD_CARDS) {
    const status = cardStatus(card, { profileApi: true, profileOpen: true, fileName: 'a.xlsx', customKnown: true, customCount: 1 });
    assert.doesNotMatch(`${status.label} ${status.file}`, /%|н\/д|NO XLSX/i);
  }
});

test('панель захоплення показує прив’язку і окремий слот втрат лише для командувань', () => {
  const bound = { profileApi: true, profileOpen: true, fileName: 'pvk.xlsx' };
  assert.deepEqual(lockLines(hudCard('pvk'), bound, { fileName: 'losses.xlsx' }).map(line => line.text), [
    'Основна таблиця: pvk.xlsx',
    'Наші втрати: losses.xlsx',
  ]);
  assert.match(lockLines(hudCard('dshv'), { profileApi: true, profileOpen: true, fileName: '' })[1].text, /окремий слот/);
  assert.match(lockLines(hudCard('artillery'), bound)[0].text, /слота профілю немає/);
  assert.equal(lockLines(hudCard('air'), bound).length, 1);
  assert.equal(bindLabel(''), 'Прив’язати таблицю (.xlsx)');
  assert.equal(bindLabel('a.xlsx'), 'Замінити таблицю (.xlsx)');
});

test('азимут рахується від центру радара до внутрішнього краю картки', () => {
  assert.equal(azimuthDeg({ x: 0, y: 0 }, { x: 0, y: -10 }), 0);
  assert.equal(azimuthDeg({ x: 0, y: 0 }, { x: 10, y: 0 }), 90);
  assert.equal(azimuthDeg({ x: 0, y: 0 }, { x: 0, y: 10 }), 180);
  const edge = cardEdgePoint({ top: 10, height: 20, left: 0, right: 40 }, 'left');
  assert.deepEqual(edge, { x: 40, y: 20 });
  assert.equal(cardEdgePoint({ top: 0, height: 10, left: 5, right: 15 }, 'right').x, 5);
  assert.equal(readoutText(null), 'ОБЕРІТЬ МОДУЛЬ');
  assert.equal(readoutText(hudCard('pvk')), 'ОБРАНО: ПВК');
});

test('лончер підключає HUD і лишає запасний прямий запуск модуля', async () => {
  const html = await read('index.html');
  assert.match(html, /<link href="\.\/launcher-hud\.css" rel="stylesheet"\/>/);
  assert.match(await read('launcher-tools.js'), /import '\.\/launcher-hud\.js';/);
  assert.match(html, /querySelectorAll\('\.branch-card\[data-branch\]'\)/);
  assert.match(html, /window\.EW_HUD && typeof window\.EW_HUD\.onBranchCard === 'function'/);
  assert.match(html, /else openBranch\(btn\.dataset\.branch\)/);
  assert.match(html, /<script type="module" src="\.\/startup-splash\.js"><\/script>\s*<\/body>/);
  const js = await read('launcher-hud.js');
  assert.match(js, /EW_LAUNCHER\?\.openBranch/);
  assert.match(js, /brand-art\/easywar-trident\.webp/);
  assert.match(js, /Обери свій рід військ/);
  assert.doesNotMatch(js, /easywar-logo\.webp/);
  assert.match(js, /brand-art\/emblems\//);
  assert.match(js, /data-act="phone"/);
  assert.match(js, /prefers-reduced-motion/);
  assert.doesNotMatch(js, /fonts\.google|cdn\.|https?:\/\//);
  const css = await read('launcher-hud.css');
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /html\[data-motion="off"\]/);
  assert.match(css, /-webkit-user-select:\s*none/);
  assert.match(css, /user-select:\s*none/);
});

test('зображення HUD і заставки йдуть через new URL(import.meta.url), а не сирим шляхом', async () => {
  const hud = await read('launcher-hud.js');
  const splash = await read('startup-splash.js');
  for (const src of [hud, splash]) {
    assert.doesNotMatch(src, /(\.src\s*=\s*|=>\s*|SRC\s*=\s*)['`]\.\/brand-art\//, 'сирий шлях ./brand-art/ не потрапляє у dist');
  }
  for (const id of HUD_CARDS.map(card => card.id)) {
    assert.match(hud, new RegExp(`new URL\\('\\./brand-art/emblems/${id}\\.webp', import\\.meta\\.url\\)`));
  }
  assert.match(hud, /new URL\('\.\/brand-art\/easywar-trident\.webp', import\.meta\.url\)/);
  assert.match(splash, /new URL\('\.\/brand-art\/easywar-logo\.webp', import\.meta\.url\)/);
});

test('лаунчер: українські підписи, без фейкової телеметрії, подвійний клік відкриває модуль', async () => {
  const js = await read('launcher-hud.js');
  const core = await read('launcher-hud-core.js');
  for (const bad of ['SYS TELEMETRY', 'LOCAL-FIRST', 'Motion: ', 'AZM', "'CUSTOM'", "'SQLITE'", "'3D-мапа'"]) {
    assert.ok(!js.includes(bad) && !core.includes(bad), `лишився рядок ${bad}`);
  }
  assert.match(js, /addEventListener\('dblclick'/);
  assert.match(js, /ОФЛАЙН · ДАНІ ЛИШЕ НА ЦЬОМУ ПК/);
  assert.match(js, /Анімація: увімк\./);
});

test('лаунчер: ССО розмивається разом з іншими картками, коли захоплено модуль', async () => {
  const css = await read('launcher-hud.css');
  assert.match(css, /#view-start\.hud-ready\.hud-locked \.orb-card\[data-hud="sso"\] \{[^}]*filter: blur\([^)]+\) !important/);
});

test('лаунчер: 3D-нахил колонок лише в широкому розкладі й вимикається з анімацією', async () => {
  const css = await read('launcher-hud.css');
  assert.match(css, /@media \(min-width: 1041px\) \{[^@]*\.orbital \{ perspective: \d+px/);
  assert.match(css, /\.orb-col\.left \{ transform: rotateY\(\d+deg\)/);
  assert.match(css, /\.orb-col\.right \{ transform: rotateY\(-\d+deg\)/);
  assert.match(css, /html\[data-motion="off"\] #view-start\.hud-ready \.orb-col \{ transform: none; \}/);
});
