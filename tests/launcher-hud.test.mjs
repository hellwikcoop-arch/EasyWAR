import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  HUD_CARDS,
  REVEAL_CARDS,
  START_CARDS,
  azimuthDeg,
  bindLabel,
  cardEdgePoint,
  cardIdFromButton,
  cardStatus,
  customCardShown,
  hudCard,
  lockLines,
  readoutText,
} from '../src/launcher-hud-core.js';

const read = (name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('вісім записів HUD збігаються з реальними видами, телефон лише в ПВК і УДШВ', () => {
  assert.deepEqual(HUD_CARDS.map(card => card.id), ['pvk', 'air', 'army', 'artillery', 'dshv', 'rocket', 'custom', 'sso']);
  // Артилерія стоїть у правій колонці, хоча в переліку йде четвертою: 3 картки зліва, 3 справа.
  assert.deepEqual(START_CARDS.filter(card => card.side === 'left').map(card => card.id), ['pvk', 'air', 'army']);
  assert.deepEqual(START_CARDS.filter(card => card.side === 'right').map(card => card.id), ['artillery', 'dshv', 'rocket']);
  assert.equal(hudCard('artillery').side, 'right');
  assert.deepEqual(HUD_CARDS.filter(card => card.phone).map(card => card.id), ['pvk', 'dshv']);
  assert.equal(hudCard('artillery').slot, '');
  assert.equal(hudCard('sso').soon, true);
  assert.equal(cardIdFromButton({ dataset: { branch: 'air' }, getAttribute: () => '' }), 'air');
  assert.equal(cardIdFromButton({ dataset: {}, getAttribute: name => (name === 'aria-controls' ? 'dshv-tile' : '') }), 'dshv');
});

test('стартовий екран: шість карток, ССО схована завжди, ВЛАСН — лише з власними таблицями', () => {
  assert.deepEqual(HUD_CARDS.filter(card => card.hidden).map(card => card.id), ['custom', 'sso']);
  assert.deepEqual(START_CARDS.map(card => card.id), ['pvk', 'air', 'army', 'artillery', 'dshv', 'rocket']);
  assert.deepEqual(REVEAL_CARDS.map(card => card.id), ['custom']);
  assert.ok(Object.isFrozen(START_CARDS) && Object.isFrozen(REVEAL_CARDS));
  // Записи лишаються: hudCard() знаходить обидві сховані картки (тости, фото, CSS).
  assert.equal(hudCard('sso').soon, true);
  assert.equal(hudCard('sso').reveal, undefined, 'ССО не з’являється за станом профілю');
  assert.equal(hudCard('custom').reveal, true);
});

test('customCardShown: невідомо або 0 — схована, ≥1 — показана, порожній екран — показана', () => {
  assert.equal(customCardShown({}), false, 'стан невідомий (браузер, профіль не відкрито)');
  assert.equal(customCardShown(), false);
  assert.equal(customCardShown(null), false);
  assert.equal(customCardShown({ customKnown: false, customCount: 3 }), false, 'лічильник без відомого стану не рахується');
  assert.equal(customCardShown({ customKnown: true, customCount: 0 }), false);
  assert.equal(customCardShown({ customKnown: true, customCount: 1 }), true);
  assert.equal(customCardShown({ customKnown: true, customCount: 2 }), true);
  assert.equal(customCardShown({ customKnown: true, customCount: NaN }), false);
  // Запобіжник: якщо всі інші картки сховані, ВЛАСН лишається, щоб екран не був порожнім.
  assert.equal(customCardShown({}, 0), true);
  assert.equal(customCardShown({ customKnown: true, customCount: 0 }, 0), true);
  assert.equal(customCardShown({ customKnown: true, customCount: 0 }, 1), false);
  assert.equal(customCardShown({ customKnown: true, customCount: 0 }, undefined), false);
});

test('радар: вимкнені й сховані картки ховає правило сильніше за display:grid колонки', async () => {
  const css = await read('launcher-hud.css');
  const gate = await readFile(new URL('../src/profile-gate.css', import.meta.url), 'utf8');
  assert.match(css, /#view-start\.hud-ready \.orb-col \.orb-card \{[^}]*display: grid !important/);
  assert.match(css, /#view-start\.hud-ready \.orb-col \.orb-card\.ew-module-off,\n#view-start\.hud-ready \.orb-col \.orb-card\.ew-start-hidden \{ display: none !important; \}/);
  // Специфічність (id, класи): правило колонки (1,3,0) перебивало #view-start .ew-module-off (1,1,0); нове — (1,4,0).
  assert.match(gate, /#view-start \.ew-module-off/);
  const js = await read('launcher-hud.js');
  assert.match(js, /const START_HIDDEN = 'ew-start-hidden';/);
  assert.match(js, /for \(const card of \[\.\.\.START_CARDS, \.\.\.REVEAL_CARDS\]\)/);
  assert.match(js, /START_CARDS\.filter\(card => !card\.soon\)/, 'рядок запуску без ССО і ВЛАСН');
  assert.match(js, /customCardShown\(\{ customKnown, customCount \}, othersShown\)/);
  assert.match(js, /button\.inert = !show;/, 'схована картка не бере фокус Tab');
  // Схована картка не є ціллю радара, не наводиться і не відкривається подвійним кліком.
  assert.match(js, /const shownOnStart = button => /);
  assert.match(js, /function radarTargets\(\) \{[\s\S]{0,240}shownOnStart/);
  assert.match(js, /if \(backs\.has\(id\) && !shownOnStart\(backs\.get\(id\)\)\) return;/);
  // Інший профіль — старий лічильник не діє, доки не прийде новий.
  assert.match(js, /if \(customProfile !== undefined && profileId !== customProfile\) \{ customKnown = false; customCount = 0; \}/);
  assert.match(js, /if \(seq !== customSeq\) return;/);
});

test('стартовий екран: зв\'язка видимості карток, лічильника ВЛАСН і масштабу', async () => {
  const js = await read('launcher-hud.js');
  // Видимість на стартовому екрані — обидва класи: вимкнено в профілі й сховано за станом профілю.
  assert.match(js, /const shownOnStart = button => Boolean\(button\) && !button\.classList\.contains\('ew-module-off'\) && !button\.classList\.contains\(START_HIDDEN\);/);
  // Запобіжник порожнього екрана рахує лише шість постійних карток, не саму ВЛАСН і не ССО.
  assert.match(js, /const othersShown = START_CARDS\.filter\(card => shownOnStart\(backs\.get\(card\.id\)\)\)\.length;/);
  // Кожне оновлення карток (профіль, лічильник) проходить через syncStartCards.
  assert.match(js, /function refresh\(\) \{\n    for \(const \[id, button\] of backs\) paintCard\(button, hudCard\(id\)\);\n    syncStartCards\(\);/);
  const sync = js.match(/function syncStartCards\(\) \{[\s\S]*?\n  \}\n/)?.[0] || '';
  assert.ok(sync, 'syncStartCards знайдено');
  // Захоплену чи наведену картку, яку щойно сховано, відпускаємо (і ВЛАСН, і вимкнений модуль).
  assert.match(sync, /if \(lockedId && backs\.has\(lockedId\) && !shownOnStart\(backs\.get\(lockedId\)\)\) release\(\);/);
  assert.match(sync, /if \(hoverId && !shownOnStart\(backs\.get\(hoverId\)\)\) hoverId = '';/);
  // Змінився набір видимих карток — resize, щоб fitStart (index.html) переміряв масштаб.
  assert.match(sync, /const shownKey = \[\.\.\.backs\]\.filter\(\(\[, button\]\) => shownOnStart\(button\)\)/);
  assert.match(sync, /if \(startShownKey !== null && shownKey !== startShownKey\) requestAnimationFrame\(\(\) => window\.dispatchEvent\(new Event\('resize'\)\)\);\n    startShownKey = shownKey;/);
  const html = await read('index.html');
  assert.match(html, /window\.addEventListener\('resize', fitStart\);/, 'fitStart слухає resize');
  // Зміна профілю: скидання лічильника для іншого профілю, запам'ятати профіль, перемалювати, перечитати.
  const onProfiles = js.match(/window\.addEventListener\('ew-profiles-changed', \(event\) => \{[\s\S]*?\n  \}\);/)?.[0] || '';
  assert.match(onProfiles, /const profileId = event\?\.detail\?\.activeProfileId \?\? null;\n    if \(customProfile !== undefined && profileId !== customProfile\) \{ customKnown = false; customCount = 0; \}\n    customProfile = profileId;\n    refresh\(\);\n    void loadCustom\(\);/);
  // Повернення на стартовий екран (index.html знімає data-active-branch) — лічильник перечитується.
  assert.match(js, /if \(shownBranch && !branch\) void loadCustom\(\);\n    shownBranch = branch;\n  \}\)\.observe\(document\.body, \{ attributes: true, attributeFilter: \['data-active-branch'\] \}\);/);
  assert.match(html, /delete document\.body\.dataset\.activeBranch;/, 'showBranches знімає data-active-branch');
  // Відповідь читання: лише найновіша, і лише відомий стан дає лічильник.
  assert.match(js, /if \(seq !== customSeq\) return;[^\n]*\n    customKnown = known;\n    customCount = known \? count : 0;\n    refresh\(\);/);
});

test('радар до 1040px: колонки за верхом; до 640px середній ряд росте за вмістом; мертвої дуги orb-arc немає', async () => {
  const css = await read('launcher-hud.css');
  const narrow = css.match(/@media \(max-width: 1040px\) \{[\s\S]*?\n\}/)?.[0] || '';
  assert.match(narrow, /\.orbital \{ grid-template-columns: 1fr 1fr; align-items: start; \}/);
  // 641–1040px висоту добирає fitStart: ряд, що росте, дав би смугу прокрутки через похибку масштабу.
  assert.doesNotMatch(narrow, /minmax\(min-content/);
  const phone = css.match(/@media \(max-width: 640px\) \{\n[\s\S]*?\n\}/)?.[0] || '';
  assert.match(phone, /#view-start\.hud-ready:not\(\.hud-view-columns\) \{ grid-template-rows: auto minmax\(min-content, 1fr\) auto; \}/);
  assert.match(css, /#view-start\.hud-ready \{\n  display: grid;\n  grid-template-rows: auto minmax\(0, 1fr\) auto;/);
  // Ширше 1040px колонки лишаються по центру радара.
  assert.match(css, /\.orbital \{\n  width: 100%;[\s\S]{0,160}align-items: center;/);
  // Зсув orb-arc перебивав margin: 0 !important карток з index.html: клас нічого не робив.
  const js = await read('launcher-hud.js');
  assert.doesNotMatch(css + js, /orb-arc/);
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
