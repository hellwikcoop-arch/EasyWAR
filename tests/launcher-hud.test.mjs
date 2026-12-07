import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as hudCore from '../src/launcher-hud-core.js';
import {
  HUD_CARDS,
  REVEAL_CARDS,
  START_CARDS,
  bindLabel,
  cardStatus,
  customCardShown,
  hudCard,
  lockLines,
  startCardModel,
} from '../src/launcher-hud-core.js';

const read = (name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('вісім записів каталогу збігаються з реальними видами, телефон лише в ПВК і УДШВ', () => {
  assert.deepEqual(HUD_CARDS.map(card => card.id), ['pvk', 'air', 'army', 'artillery', 'dshv', 'rocket', 'custom', 'sso']);
  // Колонок радара (ліва/права) більше немає: порядок у переліку — це порядок і номери «Колонок».
  assert.ok(HUD_CARDS.every(card => !('side' in card)), 'поле side прибрано');
  assert.deepEqual(HUD_CARDS.filter(card => card.phone).map(card => card.id), ['pvk', 'dshv']);
  assert.equal(hudCard('artillery').slot, '');
  assert.equal(hudCard('sso').soon, true);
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

test('панель: сховану картку не відкриває, стан бере зі спільної моделі, ряд запуску без ССО і ВЛАСН', async () => {
  const js = await read('launcher-hud.js');
  assert.match(js, /START_CARDS\.filter\(card => !card\.soon\)/, 'рядок запуску без ССО і ВЛАСН');
  // Сховану картку (вимкнена в профілі, ВЛАСН без таблиць) панель не відкриває, а відкриту — закриває.
  assert.match(js, /if \(!startCards\.card\(id\)\?\.shown\) return;/);
  assert.match(js, /function refresh\(\) \{\n[^\n]*\n[^\n]*\n    if \(lockedId && !startCards\.card\(lockedId\)\?\.shown\) release\(\{ restoreFocus: false, fallback: firstShownColumn \}\);\n    else if \(lockedId\) fillPanel\(lockedId\);/);
  // Фокус із закритої панелі — на першу колонку, яку модель лишає видимою (DOM колонок оновлюється на кадр пізніше).
  assert.match(js, /const card = startCards\.cards\(\)\.find\(item => item\.shown\);\n    return card \? view\.querySelector\(`\.ew-col\[data-col="\$\{card\.id\}"\]`\) : null;/);
  // Лічильник ВЛАСН читає лише спільний стан (launcher-start-state.js), HUD власного читання не має.
  assert.match(js, /const startCards = startState\(\);/);
  assert.doesNotMatch(js, /loadCustom|customSeq|customProfile|list_dashboard_modules/);
});

test('стартовий екран: зміна профілю й повернення з модуля оновлюють панель, фон і лічильник ВЛАСН', async () => {
  const js = await read('launcher-hud.js');
  // Після повернення з модуля спільний стан сповіщає підписників: фон знову рухається.
  assert.match(js, /function refresh\(\) \{[\s\S]{0,600}\n    schedule\(\);\n  \}/);
  const html = await read('index.html');
  assert.match(html, /window\.addEventListener\('resize', fitStart\);/, 'fitStart слухає resize');
  // Зміна профілю, прив'язка таблиці, лічильник ВЛАСН — HUD перемальовується зі спільного стану.
  assert.match(js, /startCards\.subscribe\(refresh\);/);
  const state = await read('launcher-start-state.js');
  assert.match(state, /window\.addEventListener\('ew-profiles-changed', \(event\) => \{\n    void shared\.profileChanged\(event\?\.detail\?\.activeProfileId \?\? null\);/);
  // Повернення на стартовий екран (index.html знімає data-active-branch) — лічильник перечитується.
  assert.match(state, /if \(shownBranch && !branch\) void shared\.reloadCustom\(\);\n    shownBranch = branch;\n  \}\)\.observe\(document\.body, \{ attributes: true, attributeFilter: \['data-active-branch'\] \}\);/);
  assert.match(html, /delete document\.body\.dataset\.activeBranch;/, 'showBranches знімає data-active-branch');
});

test('розклад: смуги верху й низу, до 640px вони в стовпчик; ряд колонок до 900px росте за вмістом', async () => {
  const css = await read('launcher-hud.css');
  assert.match(css, /#view-start\.hud-ready \{\n  display: grid;\n  grid-template-rows: auto minmax\(0, 1fr\) auto;/);
  const phone = css.match(/@media \(max-width: 640px\) \{\n[\s\S]*?\n\}/)?.[0] || '';
  assert.match(phone, /\.hud-top, \.hud-dock \{ align-items: stretch; flex-direction: column; \}/);
  const columns = await read('launcher-columns.css');
  assert.match(columns, /@media \(max-width: 900px\) \{\n  #view-start\.hud-ready \{ grid-template-rows: auto minmax\(min-content, 1fr\) auto; \}/);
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
  // Знак EW, напис і «Обери свій рід військ» лишилися лише в заставці; емблем родів немає ніде.
  assert.doesNotMatch(js, /easywar-ew\.svg|easywar-logo\.webp|brand-art\/emblems\/|Обери свій рід військ/);
  assert.match(await read('startup-splash.js'), /'Обери свій рід військ'/);
  assert.match(js, /data-act="phone"/);
  assert.match(js, /prefers-reduced-motion/);
  assert.doesNotMatch(js, /fonts\.google|cdn\.|https?:\/\//);
  const css = await read('launcher-hud.css');
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.match(css, /html\[data-motion="off"\]/);
  assert.match(css, /-webkit-user-select:\s*none/);
  assert.match(css, /user-select:\s*none/);
});

test('зображення стартового екрана й заставки йдуть через new URL(import.meta.url), а не сирим шляхом', async () => {
  const sources = await Promise.all(['launcher-hud.js', 'launcher-columns.js', 'launcher-photos.js', 'startup-splash.js'].map(read));
  for (const src of sources) {
    assert.doesNotMatch(src, /(\.src\s*=\s*|=>\s*|SRC\s*=\s*)['`]\.\/brand-art\//, 'сирий шлях ./brand-art/ не потрапляє у dist');
    assert.doesNotMatch(src, /brand-art\/(emblems|branch-art)\//, 'емблем і фото карток радара більше немає');
  }
  const splash = await read('startup-splash.js');
  assert.match(splash, /new URL\('\.\/brand-art\/easywar-ew\.svg', import\.meta\.url\)/);
});

test('лаунчер: українські підписи, без фейкової телеметрії', async () => {
  const js = await read('launcher-hud.js');
  const core = await read('launcher-hud-core.js');
  for (const bad of ['SYS TELEMETRY', 'LOCAL-FIRST', 'Motion: ', 'AZM', "'CUSTOM'", "'SQLITE'", "'3D-мапа'"]) {
    assert.ok(!js.includes(bad) && !core.includes(bad), `лишився рядок ${bad}`);
  }
  assert.match(js, /ОФЛАЙН · ДАНІ ЛИШЕ НА ЦЬОМУ ПК/);
  assert.match(js, /Анімація: увімк\./);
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

test('назва картки в каталозі дорівнює <h3> її картки в index.html: колонки, панель і заставка не читають DOM', async () => {
  const html = await read('index.html');
  for (const card of HUD_CARDS) {
    const attr = card.id === 'pvk' || card.id === 'dshv' ? `aria-controls="${card.id}-tile"` : `data-branch="${card.id}"`;
    const button = html.match(new RegExp(`<button[^>]*class="branch-card[^"]*"[^>]*${attr}[^>]*>[\\s\\S]*?<h3>([^<]*)<\\/h3>`));
    assert.ok(button, `${card.id}: картка є в index.html`);
    const h3 = button[1];
    assert.equal(card.name, h3, `${card.id}: назва`);
  }
});

test('startCardModel: шість карток 01–06 і ВЛАСН 07 у порядку каталогу, ССО немає ніколи', () => {
  const model = startCardModel();
  assert.deepEqual(model.map(card => card.id), ['pvk', 'air', 'army', 'artillery', 'dshv', 'rocket', 'custom']);
  assert.deepEqual(model.map(card => card.number), ['01', '02', '03', '04', '05', '06', '07']);
  assert.deepEqual(model.filter(card => card.shown).map(card => card.id), ['pvk', 'air', 'army', 'artillery', 'dshv', 'rocket'], 'ВЛАСН без лічильника схована');
  for (const card of model) {
    assert.equal(card.name, hudCard(card.id).name);
    assert.equal(card.code, hudCard(card.id).code);
    assert.equal(card.description, hudCard(card.id).description, `${card.id}: опис для розгорнутої колонки`);
    assert.ok(card.description, `${card.id}: опис не порожній`);
    assert.equal('soon' in card, false, 'у моделі лише картки, що відкриваються: поля «у розробці» немає');
    assert.ok(Object.isFrozen(card) && Object.isFrozen(card.status));
  }
  // ССО не з'являється за жодного стану: її немає в моделі.
  for (const custom of [{}, { known: true, count: 3 }]) {
    assert.ok(!startCardModel({ shown: () => true, custom }).some(card => card.id === 'sso'));
  }
});

test('startCardModel: вимкнені в профілі модулі ховаються без зсуву номерів; ВЛАСН — за лічильником', () => {
  const only = ids => id => ids.includes(id);
  const model = startCardModel({ shown: only(['pvk', 'army', 'rocket']) });
  assert.deepEqual(model.filter(card => card.shown).map(card => card.number), ['01', '03', '06']);
  // ВЛАСН: невідомо / 0 / ≥1, і профіль мусить її дозволяти.
  const custom = (state, shown = () => true) => startCardModel({ shown, custom: state }).find(card => card.id === 'custom').shown;
  assert.equal(custom({}), false, 'невідомо (браузер, до входу)');
  assert.equal(custom({ known: true, count: 0 }), false);
  assert.equal(custom({ known: true, count: 2 }), true);
  assert.equal(custom({ known: true, count: 2 }, only(['air'])), false, 'профіль не обрав «Власний модуль»');
  // Усе, крім ВЛАСН, вимкнено: ВЛАСН видно, щоб екран не був порожнім.
  const lone = startCardModel({ shown: only(['custom']) });
  assert.deepEqual(lone.filter(card => card.shown).map(card => card.id), ['custom']);
});

test('startCardModel: стан картки — той самий cardStatus зі слота профілю й лічильника', () => {
  const table = slot => (slot === 'air' ? { profileApi: true, profileOpen: true, fileName: 'synthetic-air.xlsx' } : { profileApi: true, profileOpen: true, fileName: '' });
  const model = startCardModel({ table, custom: { known: true, count: 2 } });
  for (const card of model) {
    const expected = cardStatus(hudCard(card.id), { ...table(card.slot), customKnown: true, customCount: 2 });
    assert.deepEqual({ ...card.status }, expected, card.id);
  }
  assert.equal(model.find(card => card.id === 'air').status.label, 'ПІДКЛЮЧЕНО');
  assert.equal(model.find(card => card.id === 'rocket').status.label, 'ОЧІКУЄ ТАБЛИЦЮ');
  assert.equal(model.find(card => card.id === 'artillery').status.label, 'У МОДУЛІ');
  assert.equal(model.find(card => card.id === 'custom').status.file, '2 модулі SQLite');
});

test('запасний шлях: hud-ready ставлять колонки, без нього на load index.html показує старі картки', async () => {
  const html = await read('index.html');
  const inline = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.match(inline, /window\.addEventListener\('load', \(\) => setTimeout\(\(\) => \{\n    if \(!start\.classList\.contains\('hud-ready'\)\) \{ start\.classList\.add\('hud-failed'\); fitStart\(\); \}\n  \}, 0\)\);/);
  assert.match(inline, /const start = document\.getElementById\('view-start'\);/);
  const css = await read('launcher-hud.css');
  assert.match(css, /#view-start:not\(\.hud-ready\):not\(\.hud-failed\) > \.start-box/);
  const columns = await read('launcher-columns.js');
  const hud = await read('launcher-hud.js');
  assert.match(columns, /view\.classList\.add\('hud-ready'\);/);
  assert.doesNotMatch(hud, /classList\.add\('hud-ready'\)/, 'смуги без колонок не вважаються готовим екраном');
  // Колонки ставлять hud-ready синхронно після першого малювання, без await і rAF до нього.
  const tail = columns.slice(columns.indexOf("try { window.localStorage.removeItem('ew.startView');"));
  assert.ok(tail.indexOf('sync();') < tail.indexOf("view.classList.add('hud-ready');"));
  assert.doesNotMatch(columns, /\bawait\b/);
});

test('панель захоплення відкривається за id картки: «Таблиця й файли…» не клікає по чужих кнопках', async () => {
  const hud = await read('launcher-hud.js');
  assert.match(hud, /openPanel\(id, \{ returnFocus: opener = null \} = \{\}\) \{\n      if \(lockedId !== id\) \{ lock\(id, opener\); return; \}\n      fillPanel\(id\);\n      if \(opener\) modal\.show\(opener\);\n    \},\n    toast,/);
  assert.match(hud, /headName\.textContent = card\.name;/);
  const columns = await read('launcher-columns.js');
  assert.match(columns, /window\.EW_HUD\?\.openPanel\?\.\(id, \{ returnFocus: columns\.get\(id\)\?\.column \}\);/);
  for (const bad of ["querySelector(`[data-hud", "'.hud-state'", "'.hud-file'", 'source.click()', "querySelector('h3')", '.orbital']) {
    assert.ok(!columns.includes(bad), `колонки не читають DOM радара: ${bad}`);
  }
});

test('панель: шапка без емблем, прапорець «Вбудувати» ховається, фокус повертається й не тікає з діалогу', async () => {
  const hud = await read('launcher-hud.js');
  const css = await read('launcher-hud.css');
  // Шапка панелі — лише скорочення й назва: вузла емблеми немає.
  assert.doesNotMatch(hud, /headIcon|emblemImg|hud-ico|hud-art/);
  assert.match(hud, /head\.append\(headText, closeBtn\);/);
  assert.doesNotMatch(css, /hud-ico|hud-art/);
  // .hud-lock .ct-embed { display: flex } сильніший за [hidden] браузера: окреме правило для схованого.
  assert.match(css, /\.hud-lock \.ct-embed \{ display: flex;[^}]*\}\n[\s\S]{0,240}\.hud-lock \.ct-embed\[hidden\] \{ display: none; \}/);
  assert.match(css, /\.hud-lock:not\(\[hidden\]\) \{ animation: hud-lock-in/);
  // Показ і схов панелі разом із тлом, повернення фокуса й Tab по колу — launcher-focus-core.js; поведінку
  // перевіряє tests/launcher-focus-core.test.mjs, тут — лише проводка.
  assert.match(hud, /import \{ createModal, trapTab \} from '\.\/launcher-focus-core\.js';/);
  assert.match(hud, /const modal = createModal\(\{ panel, back, doc: document \}\);/);
  assert.match(hud, /lockedId = id;\n    fillPanel\(id\);\n    modal\.show\(opener\);\n    openBtn\.focus\(\);/);
  assert.match(hud, /function release\(options\) \{\n    if \(!lockedId\) return;\n    lockedId = '';\n    modal\.hide\(options\);\n  \}/);
  assert.doesNotMatch(hud.slice(hud.indexOf('const modal = createModal')), /\b(panel|back)\.hidden =/, 'після створення панель і тло ховає й показує лише createModal');
  assert.match(hud, /closeBtn\.addEventListener\('click', \(\) => release\(\)\);/);
  assert.match(hud, /back\.addEventListener\('click', \(\) => release\(\)\);/);
  // «Відкрити дашборд» фокус не повертає: на екрані вже модуль.
  assert.match(hud, /openBtn\.addEventListener\('click', \(\) => \{\n    const id = lockedId;\n    release\(\{ restoreFocus: false \}\);/);
  // Діалог модальний: Escape закриває, Tab і Shift+Tab ходять по колу лише видимими кнопками панелі.
  assert.match(hud, /if \(event\.key === 'Escape'\) \{ release\(\); return; \}\n[^\n]*\n    trapTab\(event, panel, document\);/);
});

test('повернення з модуля: фокус стає на колонку відкритого модуля, а не на початок сторінки', async () => {
  const columns = await read('launcher-columns.js');
  assert.match(columns, /window\.addEventListener\('ew:branch-open', \(event\) => \{\n    leftBranch = event\?\.detail\?\.branch \|\| '';/);
  assert.match(columns, /if \(document\.body\.dataset\.activeBranch \|\| !leftBranch\) return;/);
  // Лише коли фокус загублено (body, схований iframe модуля з кнопкою «додому», схована кнопка): не
  // перехоплюємо його в діалогу чи поля, що вже його взяли. Поведінка focusLost — у launcher-focus-core.test.mjs.
  assert.match(columns, /if \(canFocus\(column\) && focusLost\(document\.activeElement, document\.body\)\) column\.focus\(\{ preventScroll: true \}\);/);
  // Запасний екран (hud-failed): showBranches ставить фокус на картку щойно закритого модуля.
  const html = await read('index.html');
  const inline = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.match(inline, /function showBranches\(\) \{\n    const left = activeBranch;/);
  assert.match(inline, /if \(left && start\.classList\.contains\('hud-failed'\)\) \{\n      const a = document\.activeElement;\n      if \(!a \|\| a === document\.body \|\| a\.tagName === 'IFRAME' \|\| !a\.getClientRects\(\)\.length\) \{/);
  assert.match(html, /window\.dispatchEvent\(new CustomEvent\('ew:branch-open', \{ detail: \{ branch \} \}\)\);/);
});

test('запасний екран (hud-failed): картки відкривають модуль одразу, ССО не показується, ВЛАСН — лише за моделлю', async () => {
  const hud = await read('launcher-hud.js');
  assert.match(hud, /onBranchCard\(button\) \{\n      const id = button\?\.dataset\?\.branch \|\| '';\n      if \(id === 'sso'\) \{ toast\('Модуль ССО перебуває у розробці'\); return; \}\n      window\.EW_LAUNCHER\?\.openBranch\(id\);\n    \},/);
  // Кнопки командувань (ПВК, УДШВ) на запасному екрані розгортають свою плитку index.html: HUD їх не перехоплює.
  assert.doesNotMatch(hud, /data-cmd-card/);
  const css = await read('launcher-hud.css');
  assert.match(css, /#view-start\.hud-failed \.branch-card\[data-branch="sso"\],\n#view-start\.hud-failed:not\(\[data-custom-shown\]\) \.branch-card\[data-branch="custom"\] \{ display: none !important; \}/);
  assert.match(css, /#view-start\.hud-ready > \.start-box \{ display: none !important; \}/);
  // ВЛАСН на запасному екрані: атрибут ставить оболонка за моделлю (і одразу, і на кожне сповіщення моделі);
  // без оболонки атрибута немає, тож картка схована (невідомо — сховано).
  assert.match(hud, /function markCustom\(\) \{\n    view\.toggleAttribute\('data-custom-shown', Boolean\(startCards\.card\('custom'\)\?\.shown\)\);\n  \}/);
  assert.match(hud, /else if \(lockedId\) fillPanel\(lockedId\);\n    markCustom\(\);/);
  assert.match(hud, /startCards\.subscribe\(refresh\);\n  markCustom\(\);/);
});

test('оболонка (hud-shell): кнопки верхньої смуги й схов старих дублів не залежать від того, чи намалювались «Колонки»', async () => {
  const hud = await read('launcher-hud.js');
  const css = await read('launcher-hud.css');
  // Клас ставиться одразу після вставлення верхньої смуги, до будь-якого коду, що може кинути виняток пізніше.
  assert.match(hud, /else view\.prepend\(top\);\n(?:  \/\/[^\n]*\n)*  view\.classList\.add\('hud-shell'\);/);
  for (const selector of ['.ew-start-tools .btn {', '.ew-start-tools .btn:hover,', '.ew-start-tools .btn:focus-visible {', '.ew-start-tools .btn.has-tool-ico {']) {
    assert.ok(css.includes(`#view-start.hud-shell ${selector}`), `стиль кнопки інструментів під hud-shell: ${selector}`);
    assert.ok(!css.includes(`#view-start.hud-ready ${selector}`), `не лише під hud-ready: ${selector}`);
  }
  // Годинник, тло й «Зв’язок» уже в нижній смузі: старі дублі ховаються й на запасному екрані з оболонкою.
  assert.match(css, /#view-start\.hud-shell > \.ew-tech-field,\n#view-start\.hud-shell > \.ew-hud,\n#view-start\.hud-shell \.dev-banner,/);
  // «Зв’язок» у доці клікає по схованому банеру: його обробник лишається єдиним.
  assert.match(hud, /link\.addEventListener\('click', \(\) => dev\.click\(\)\);/);
});

test('радар прибрано повністю: файлів, правил, емблем і ключа вигляду не лишилося', async () => {
  const { readdir } = await import('node:fs/promises');
  const { existsSync } = await import('node:fs');
  const at = path => new URL(`../src/${path}`, import.meta.url);
  // Тризуб і логотип додано для радара (#293); після нього їх ніхто не підключав.
  for (const gone of ['launcher-radar.js', 'launcher-radar-core.js', 'brand-art/branch-art', 'brand-art/easywar-trident.webp', 'brand-art/easywar-logo.webp']) assert.equal(existsSync(at(gone)), false, gone);
  for (const id of HUD_CARDS.map(card => card.id)) assert.equal(existsSync(at(`brand-art/emblems/${id}.webp`)), false, `емблема ${id}`);
  // Знаки бригад «Таблиць» (tables-dashboard.js) лежать у тій самій теці й лишаються.
  for (const name of ['35-zmae', '456-brtra']) assert.ok(existsSync(at(`brand-art/emblems/${name}.webp`)), name);
  assert.equal(existsSync(new URL('./launcher-radar-core.test.mjs', import.meta.url)), false);
  for (const name of ['azimuthDeg', 'cardEdgePoint', 'readoutText', 'cardTilt', 'cardIdFromButton']) {
    assert.equal(name in hudCore, false, `${name} прибрано з launcher-hud-core.js`);
  }
  // Жоден верхній файл src (*.js, *.css, *.html) не згадує радарних вузлів, класів і вигляду.
  const files = (await readdir(at(''))).filter(name => /\.(js|css|html)$/.test(name));
  const bad = /launcher-radar|createRadarScope|orbital|orb-card|orb-col|hud-view-columns|hud-space|hud-scan|hud-wordmark|placeChecklist|brand-art\/(emblems|branch-art)\//;
  for (const name of files) assert.doesNotMatch(await read(name), bad, name);
  const keyUsers = [];
  for (const name of files) if ((await read(name)).includes('ew.startView')) keyUsers.push(name);
  assert.deepEqual(keyUsers, ['launcher-columns.js'], 'ключ вигляду згадує лише рядок його видалення');
});

test('«Повторити інтро» при вимкненій анімації не мовчить: підказка замість порожнього кліку', async () => {
  const hud = await read('launcher-hud.js');
  assert.match(hud, /const replay = el\('button', 'hud-chip', '▶ Повторити інтро'\);/);
  // boot() при вимкненій анімації нічого не робить, тож кнопка пояснює, чому, і де її ввімкнути.
  assert.match(hud, /function boot\(\) \{\n    if \(motionOff\(\)\) return;/);
  assert.match(hud, /replay\.addEventListener\('click', \(\) => \{\n    if \(motionOff\(\)\) toast\('Інтро не грає, поки анімацію вимкнено: увімкніть її кнопкою «Анімація»\.'\);\n    else boot\(\);\n  \}\);/);
  assert.doesNotMatch(hud, /replay\.addEventListener\('click', boot\)/);
});

test('мертвий CSS після радара прибрано: змінні без var(), правила для неможливих станів', async () => {
  const hudCss = await read('launcher-hud.css');
  const columnsCss = await read('launcher-columns.css');
  for (const name of ['--hud-panel', '--hud-panel-on', '--hud-dim', '--hud-gold', '--hud-snap']) {
    assert.ok(!hudCss.includes(`${name}:`) && !columnsCss.includes(name), `${name} не оголошено й не згадано`);
  }
  // Кожна оголошена змінна --hud-* десь використовується.
  for (const [, name] of hudCss.matchAll(/^\s+(--hud-[a-z-]+):/gm)) {
    const used = [hudCss, columnsCss, await read('start-dust.css')].some(css => css.includes(`var(${name}`));
    assert.ok(used, `${name} використовується`);
  }
  assert.doesNotMatch(hudCss, /\.ct-phone|\.ct-bind/, 'кнопки панелі мають власні класи hud-bind');
  assert.doesNotMatch(columnsCss, /\.ew-cols\[hidden\]/, 'ряд колонок цілком не ховається');
  // Колонок щонайбільше сім (шість постійних і ВЛАСН): затримок підйому — для 2..7.
  assert.doesNotMatch(columnsCss, /\.ew-col:nth-child\(8\)/);
  assert.match(columnsCss, /body\.is-booting \.ew-col:nth-child\(7\) \{ animation-delay: 360ms; \}/);
});
