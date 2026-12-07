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
  assert.match(js, /brand-art\/easywar-ew\.svg/);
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
  assert.match(hud, /new URL\('\.\/brand-art\/easywar-ew\.svg', import\.meta\.url\)/);
  assert.match(splash, /new URL\('\.\/brand-art\/easywar-ew\.svg', import\.meta\.url\)/);
  for (const id of HUD_CARDS.map(card => card.id)) {
    assert.match(splash, new RegExp(`new URL\\('\\./brand-art/emblems/${id}\\.webp', import\\.meta\\.url\\)`));
  }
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

test('поліровка карток: нахил за курсором обмежений, центр — без нахилу, поза карткою — до краю', async () => {
  const { cardTilt } = await import('../src/launcher-hud-core.js');
  const rect = { left: 100, top: 50, width: 200, height: 100 };
  assert.deepEqual(cardTilt(rect, 200, 100), { rx: 0, ry: 0, px: 0, py: 0, mx: 50, my: 50 });
  const corner = cardTilt(rect, 300, 50);
  assert.equal(corner.ry, -5, 'правий бік під курсором піднімається до глядача');
  assert.equal(corner.rx, -5, 'верхній бік під курсором піднімається до глядача');
  assert.deepEqual([corner.mx, corner.my], [100, 0]);
  assert.deepEqual(cardTilt(rect, 9999, -9999), corner, 'курсор поза карткою обрізається до краю');
  assert.equal(cardTilt(rect, 100, 150, 3).ry, 3);
  assert.deepEqual(cardTilt({ width: 0, height: 0 }, 1, 1), { rx: 0, ry: 0, px: 0, py: 0, mx: 50, my: 50 });
  assert.deepEqual(cardTilt(rect, NaN, 1).rx, 0);
});

test('поліровка карток: лише миша й увімкнена анімація, вимкнення прибирає світіння й переходи', async () => {
  const js = await read('launcher-hud.js');
  assert.match(js, /event\.pointerType !== 'mouse' \|\| motionOff\(\)/);
  assert.match(js, /requestAnimationFrame\(apply\)/);
  assert.match(js, /el\('span', 'hud-edge'\)/);
  assert.match(js, /\n    bindTilt\(button\);/, 'нахил підключено до кожної картки');
  assert.match(js, /if \(button\.classList\.contains\('is-tilting'\)\) reset\(\);/, 'вимкнення анімації під курсором прибирає нахил');
  assert.match(js, /function syncMotionLabel\(\) \{\n    if \(motionOff\(\)\) tiltResets\.forEach/, 'перемикач «Анімація» скидає нахил одразу');
  const css = await read('launcher-hud.css');
  assert.match(css, /\.orb-card\.is-tilting \.hud-edge \{ opacity: 1; \}/, 'світіння видно під курсором');
  assert.match(css, /\.orb-card\.is-locked \.hud-edge \{\n  --mx: 50%; --my: 50%;\n  animation: hud-lock-edge/);
  assert.match(css, /html\[data-motion="off"\] \.orb-card \{ --rx: 0deg !important; --ry: 0deg !important; \}/);
  assert.match(css, /html:not\(\[data-motion="full"\]\) \.orb-card \{ --rx: 0deg !important; --ry: 0deg !important; \}/);
  // Маска кільця — лише на ::after; на самому .hud-edge вона обрізала б відсвіт ::before.
  const edgeRule = css.match(/#view-start\.hud-ready \.orb-card \.hud-edge \{[^}]*\}/)[0];
  assert.doesNotMatch(edgeRule, /mask/);
  assert.match(css, /\.hud-edge::after \{\n  padding: 1\.5px;[^}]*mask: linear-gradient/);
  assert.match(css, /rotateX\(var\(--rx, 0deg\)\) rotateY\(var\(--ry, 0deg\)\)/);
  assert.match(css, /html\[data-motion="off"\] \.orb-card \.hud-edge \{ opacity: 0 !important; \}/);
  assert.match(css, /html\[data-motion="off"\] #view-start\.hud-ready \.orb-col \.orb-card\.is-locked,\nhtml\[data-motion="off"\] #view-start\.hud-ready \.orb-col \.orb-card\.is-tilting \{ transition: none !important; \}/);
  assert.match(css, /\.hud-lock:not\(\[hidden\]\) \{ animation: hud-lock-in/);
});

test('HUD: емблеми й фото родів військ із макета лаунчера власника', async () => {
  const js = await readFile(new URL('../src/launcher-hud.js', import.meta.url), 'utf8');
  for (const id of ['pvk', 'air', 'army', 'artillery', 'dshv', 'rocket', 'custom', 'sso']) {
    assert.ok(js.includes(`${id}: new URL('./brand-art/branch-art/${id}.webp', import.meta.url).href`), `${id}: фото`);
    const art = await readFile(new URL(`../src/brand-art/branch-art/${id}.webp`, import.meta.url));
    assert.equal(art.subarray(8, 12).toString(), 'WEBP');
    assert.ok(art.length < 20 * 1024, `${id}: легке фото`);
  }
  assert.match(js, /button\.prepend\(artLayer\(card\.id\), icon\)/);
  assert.match(js, /art\.setAttribute\('aria-hidden', 'true'\)/);
  const css = await readFile(new URL('../src/launcher-hud.css', import.meta.url), 'utf8');
  assert.match(css, /\.hud-art \{[^}]*z-index: -1; pointer-events: none;/);
});

test('верхня смуга: значки «Робоче середовище», easyWIKI і «3D-карта» — плитки власника', async () => {
  const js = await readFile(new URL('../src/launcher-hud.js', import.meta.url), 'utf8');
  for (const id of ['workspace', 'easywiki', 'map3d']) {
    assert.ok(js.includes(`${id}: new URL('./brand-art/tool-icons/${id}.webp', import.meta.url).href`), id);
    const file = await readFile(new URL(`../src/brand-art/tool-icons/${id}.webp`, import.meta.url));
    assert.equal(file.subarray(8, 12).toString(), 'WEBP', id);
    assert.ok(file.length < 16 * 1024, `${id}: легкий значок`);
  }
  assert.match(js, /toolIcon\(workspaceBtn, 'workspace'\);/);
  assert.match(js, /toolIcon\(wikiBtn, 'easywiki'\);/);
  assert.match(js, /toolIcon\(mapBtn, 'map3d'\);/);
  assert.match(js, /img\.alt = '';/);
});
