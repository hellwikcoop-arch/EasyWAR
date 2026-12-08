#!/usr/bin/env node
// Смоук дашборда easyBASE на справжній сторінці (workspace/app.html?app=easybase) у headless Chromium.
// Дані — лише синтетична тека з макета команд (easybase-mock.mjs → /tmp/easywar-easybase-mock.js,
// підключається addInitScript у кожен фрейм). Перенесено з прототипу (proto/test/smoke.mjs) з
// перевірками P4, P5 і P6 плану: розклад, періоди, свій період, фільтри, меню, «Таблицею», копії, каталог,
// конструктор (режим, «⠿» «←» «→», стрілки, перетягування мишею й пальцем, з каталогу, «Прийняти зміни?»,
// «Повернути типовий дашборд», персоналізація на картці — число банера не вписати, редактор каруселі,
// закриття easyBASE в оболонці з неприйнятими змінами), «Льотний склад» з фільтрами дашборда (осіб = kpi-people),
// «Файли» (стани плиток, «Використовують модулі», панель «Стовпці», «Підтвердити» / «Це не вона»), «За стовпцями»
// («Видалити стовпець…» / «Повернути», «Додати стовпці…»), зв’язки таблиць (смуга «Зв’язати», діалог номерів частин,
// шторка «Зв’язки таблиць», «Розірвати»), картки KPI мишею й з клавіатури, «Склад модуля», підказки позначок,
// «Розумний модуль», пошкоджений запис теки,
// карусель, стани (завантаження, помилка, застарілі), вкладки, «Картка підрозділу», живий регіон,
// перезавантаження, закритий профіль, приватність, бічна прокрутка, помилки консолі, «Весь доступний період» без
// строків і з переліком не врахованих дат (перемикач макета stray).
//
//   CARGO_TARGET_DIR=… node .claude/skills/run-easywar/easybase-mock.mjs        # один раз
//   node .claude/skills/run-easywar/easybase-smoke.mjs [--url http://localhost:4173/]
//        [--mock /tmp/easywar-easybase-mock.js] [--shots /tmp/easywar-shots/easybase]
//        [--only wide,phone] [--width 1180 --height 800] [--reduced-motion]
//
// Без --only і --width проходить усі екрани: wide 1440×900 (повний обхід), laptop 1180×800,
// small 1024×700, phone 390×844, reduced (1440, «зменшити рух»), clock (1440, годинник сторінки
// на паузі: карусель). --width/--height — один довільний екран; --reduced-motion — «зменшити рух»
// для всіх обраних екранів. Код виходу: 0 — усе пройшло, 1 — є збої, 2 — немає макета.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
function playwright() {
  try { return require('playwright'); } catch { /* немає в проєкті — беремо глобальний */ }
  return require(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const { PERSONAL_VALUES, SYNTHETIC_FOLDER, SYNTHETIC_FILES } = await import(new URL('../../../tests/fixtures/easybase-synthetic.mjs', import.meta.url).href);

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const BASE = opt('--url', process.env.EASYWAR_URL || 'http://localhost:4173/');
const MOCK = opt('--mock', '/tmp/easywar-easybase-mock.js');
const SHOTS = opt('--shots', '/tmp/easywar-shots/easybase');
const ONLY = (opt('--only', '') || '').split(',').filter(Boolean);
const REDUCED = args.includes('--reduced-motion');
const PAGE = new URL('workspace/app.html?app=easybase', BASE).href;

// Синтетичне «сьогодні» набору даних; сторінка живе за київським часом.
const NOW = new Date('2026-12-07T09:00:00+02:00');
// «Весь доступний період» — лише дати подій, без строків ЛЛК/ПМО і перевірок («Обріж»): до останньої відпустки.
const RANGES = { week: '01.12.2026–07.12.2026', month: '08.11.2026–07.12.2026', all: '04.05.2025–25.01.2027', chosen: '01.10.2026–31.10.2026' };
// Перелік не врахованих дат під «Весь доступний період» (перемикач макета stray: одна відпустка 2016 року).
const OUTLIERS = {
  note: 'Не враховано 1 дату — вона далеко від решти даних.', show: 'Показати', hide: 'Сховати', list: 'eb-outliers-list',
  date: '09.02.2016', what: 'Початок відпустки', why: 'далеко від решти дат',
};
const DEFAULT_ORDER = Array.from({ length: 20 }, (_, i) => `i${i + 1}`);
const DEFAULT_MODULES = ['kpi-people', 'kpi-staffing', 'kpi-marks', 'kpi-hours', 'kpi-fuel', 'kpi-medical', 'sections', 'staffing',
  'medical-timeline', 'attention', 'fuel-dynamics', 'fuel-left', 'klass', 'ranks', 'meteo', 'leave-calendar', 'plan-fact', 'p-carousel',
  'crew-ready', 'records'];
const FUEL_MODULES = ['kpi-fuel', 'fuel-dynamics', 'fuel-left'];
const MINE_TO_MODULE = { records: 'kpi-people', vacant: 'kpi-staffing', medical: 'kpi-medical', flight: 'kpi-hours', fuel: 'kpi-fuel', marks: 'kpi-marks' };
const COPY_LIMIT_TEXT = 'Один модуль на одній таблиці можна поставити не більш як 4 рази.';
const DOC_LOCKED = 'Розклад дашборда не збережеться: дані профілю закриті. Увійдіть у профіль із паролем.';
const STRIP_LOCKED = 'Рішення easyBASE недоступні: дані профілю закриті.';
const MOTION = { on: 'Анімація: увімк.', off: 'Анімація: вимк.', system: 'Анімація: вимк. (налаштування системи)' };
// Конструктор (P5): тексти прототипу; довгі — з ядра конструктора, щоб не розійтися з ним у розділових знаках.
const { RESET: RESET_TEXTS, leaveText } = await import(new URL('../../../src/workspace/easybase/easybase-edit-core.js', import.meta.url).href);
// «За стовпцями» (P6): тексти з ядер, щоб смоук не розійшовся з ними в розділових знаках.
const { MSG: CATALOG_MSG } = await import(new URL('../../../src/workspace/easybase/easybase-catalog-core.js', import.meta.url).href);
const { fileKeptText } = await import(new URL('../../../src/workspace/easybase/easybase-state-core.js', import.meta.url).href);
const { restoredText, ownNoteText } = await import(new URL('../../../src/workspace/easybase/easybase-columns-core.js', import.meta.url).href);
// Зв’язки таблиць (P6, ч. 3) і документ теки: тексти з ядер.
const { LINKS_TEXT, linkedText } = await import(new URL('../../../src/workspace/easybase/easybase-links-core.js', import.meta.url).href);
const { DOC_MSG, docKey } = await import(new URL('../../../src/workspace/easybase/easybase-doc-core.js', import.meta.url).href);
const { FILES_TEXT, inFileForgotText } = await import(new URL('../../../src/workspace/easybase/easybase-files-core.js', import.meta.url).href);
const ROSTER_FILE = SYNTHETIC_FILES.cmd;
const LEAVE_TITLE = 'Прийняти зміни?';
const LEAVE_BUTTONS = ['leave-stay:Редагувати далі', 'leave-discard:Не приймати', 'leave-accept:Прийняти'];
const EDIT_ENTER = 'Конструктор увімкнено. Зміни зберігаються лише після того, як ви їх приймете.';
const ACCEPTED = 'Зміни прийнято.';
const DISCARDED = 'Зміни не прийнято: модулі повернуто до вигляду, який був до конструктора. Період і фільтри залишилися як зараз.';
const RESET_TITLE = 'Повернути типовий розклад?';
const RESET_TEXT = RESET_TEXTS.text;
const RESET_DONE = 'Повернуто типовий розклад. Зміни ще не прийнято.';
const BANNER_NUMBER = 'Число береться з даних. Вписати його вручну не можна.';
const NOT_HERE = ' — немає на цих таблицях';
const PHONE_RE = /0000-000-\d+|\+?380\d{9}|\b0\d{2}[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}\b/u;
const SECRET_RE = /службового користування|ДСК/u;

let ASSERTS = 0;
function ok(cond, message) { ASSERTS += 1; if (!cond) throw new Error(message); }
function eq(actual, expected, what) {
  ok(JSON.stringify(actual) === JSON.stringify(expected), `${what}: очікувалось ${JSON.stringify(expected)}, є ${JSON.stringify(actual)}`);
}
function has(text, part, what) {
  ok(String(text ?? '').includes(part), `${what}: очікувалось «${part}» у ${JSON.stringify(String(text ?? '').slice(0, 240))}`);
}
function match(text, re, what) { ok(re.test(String(text ?? '')), `${what}: ${JSON.stringify(String(text ?? '').slice(0, 200))} не відповідає ${re}`); }

/* ------------------------------------------------------------------ дрібні помічники */

const fk = (t, key) => t.page.locator(`[data-fk="${key}"]`);
const card = (t, id) => t.page.locator(`#eb-grid > .eb-mod[data-id="${id}"]`);
const order = t => t.page.$$eval('#eb-grid > .eb-mod', list => list.map(n => n.getAttribute('data-id')));
const modules = t => t.page.$$eval('#eb-grid > .eb-mod', list => list.map(n => n.getAttribute('data-module')));
const idsOf = (t, moduleId) => t.page.$$eval(`#eb-grid > .eb-mod[data-module="${moduleId}"]`, list => list.map(n => n.getAttribute('data-id')));
const statusIds = (t, status) => t.page.$$eval(`#eb-grid > .eb-mod[data-status="${status}"]`, list => list.map(n => n.getAttribute('data-module')));
const focusKey = t => t.page.evaluate(() => document.activeElement?.getAttribute?.('data-fk') ?? null);
/** Елемент із фокусом справді видно: середина його рамки у вікні, і там саме він (не шапка, не край прокрутки). */
const focusSeen = t => t.page.evaluate(() => {
  const n = document.activeElement;
  if (!n || n === document.body) return false;
  const r = n.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;
  const hit = document.elementFromPoint(x, y);
  return Boolean(hit && (hit === n || n.contains(hit)));
});
const toastText = t => t.page.evaluate(() => document.querySelector('.eb-toast')?.textContent ?? '');
const toastBad = t => t.page.evaluate(() => Boolean(document.querySelector('.eb-toast.eb-toast--error')));
const chipCount = t => t.page.locator('.eb-fchip').count();
const body = (t, id) => t.page.locator(`[data-chart="${id}"]`).innerHTML();
const layoutSig = t => t.page.$$eval('#eb-grid > .eb-mod', list => list.map(n => ['data-id', 'data-module', 'data-w', 'data-style', 'data-accent', 'data-bg']
  .map(a => n.getAttribute(a)).join('|')));
const mock = (t, patch) => t.page.evaluate(p => window.__EASYBASE_MOCK__.set(p), patch);
const mockInfo = t => t.page.evaluate(() => {
  const m = window.__EASYBASE_MOCK__;
  return { unknown: [...m.unknown], folder: m.folder, keys: Object.keys(m.dump()), sets: m.calls.filter(c => c.cmd === 'profile_data_set').length };
});
const phone = t => t.vp.width <= 700;
const narrow = t => t.vp.width <= 1180;
const periodFocus = (t, m) => (phone(t) ? 'period-select' : `period:${m}`);

/** Чекати умову в сторінці (власне опитування: працює й тоді, коли годинник сторінки на паузі). */
async function until(t, fn, arg, what, timeout = 10000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await t.page.evaluate(fn, arg);
    if (value) return value;
    if (Date.now() > end) throw new Error(`не дочекався: ${what}`);
    await t.page.waitForTimeout(60);
  }
}
async function ready(t, count = null) {
  await until(t, n => {
    const cards = document.querySelectorAll('#eb-grid > .eb-mod');
    return cards.length > 0 && (n == null || cards.length === n) && !document.querySelector('.eb-mod[data-status="loading"]')
      && !document.querySelector('[data-fk="refresh"][aria-disabled="true"]');
  }, count, 'дашборд прочитав теку', 30000);
}
async function open(t, query = '') {
  await t.page.goto(PAGE + query);
}
async function hit(t, locator) {
  await locator.scrollIntoViewIfNeeded();
  // aria-disabled кнопки easyBASE клік приймають: вони пояснюють, чому дія недоступна.
  await locator.click({ force: (await locator.getAttribute('aria-disabled')) === 'true' });
}
const hitFk = (t, key) => hit(t, fk(t, key));
async function liveText(t) { await t.page.waitForTimeout(120); return t.page.evaluate(() => document.querySelector('.eb-dash > .eb-sr[aria-live="polite"]')?.textContent ?? ''); }
async function dropToast(t) { await t.page.evaluate(() => document.querySelector('.eb-toast')?.click()); }
async function setPeriod(t, m) {
  if (phone(t)) {
    eq(await fk(t, `period:${m}`).isVisible(), false, 'на телефоні кнопок періоду не видно');
    await fk(t, 'period-select').selectOption(m);
    await t.page.waitForTimeout(80);
    eq(await fk(t, 'period-select').inputValue(), m, 'значення списку періодів');
  } else await hitFk(t, `period:${m}`);
}
async function noSideScroll(t, where) {
  // І сторінка, і #ws-container (у ньому гортається робоче середовище) не мають гортатися вбік.
  const m = await t.page.evaluate(() => {
    const box = document.getElementById('ws-container') ?? document.scrollingElement;
    return { sw: Math.max(document.documentElement.scrollWidth, box.scrollWidth), cw: Math.min(document.documentElement.clientWidth, box.clientWidth) };
  });
  ok(m.sw <= m.cw + 1, `${where}: сторінка гортається вбік (${m.sw} > ${m.cw})`);
}
async function noSideScrollDown(t, where) {
  const height = await t.page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollHeight);
  for (let y = 0; y < height; y += Math.max(300, t.vp.height - 100)) {
    await t.page.evaluate(top => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, top), y);
    await t.page.waitForTimeout(40);
    await noSideScroll(t, `${where}, y=${y}`);
  }
  await t.page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
}
async function inViewport(t, locator, what) {
  const b = await locator.boundingBox();
  ok(b, `${what}: немає на сторінці`);
  const vp = t.page.viewportSize();
  ok(b.x >= -1 && b.y >= -1 && b.x + b.width <= vp.width + 1 && b.y + b.height <= vp.height + 1,
    `${what} виходить за екран: ${JSON.stringify(b)} у ${JSON.stringify(vp)}`);
}
async function trapped(t, selector, presses = 10) {
  for (let i = 0; i < presses; i += 1) {
    await t.page.keyboard.press(i % 4 === 3 ? 'Shift+Tab' : 'Tab');
    const inside = await t.page.evaluate(sel => { const b = document.querySelector(sel); return Boolean(b && b.contains(document.activeElement)); }, selector);
    ok(inside, `фокус вийшов з ${selector} на натисканні Tab ${i + 1}`);
  }
}
async function rest(t) {
  let last = -1;
  let same = 0;
  for (let i = 0; i < 60 && same < 3; i += 1) {
    // Сторінка робочого середовища не гортається: гортається #ws-container (position: fixed; overflow: auto).
    const y = await t.page.evaluate(() => Math.round((document.getElementById('ws-container') ?? document.scrollingElement).scrollTop));
    same = y === last ? same + 1 : 0;
    last = y;
    await t.page.waitForTimeout(50);
  }
}
async function shot(t, name) {
  const file = path.join(SHOTS, `${t.name}-${name}.png`);
  if (!t.clock) await rest(t);
  await t.page.screenshot({ path: file });
  t.shots.push(file);
}
async function scrollToCard(t, id) {
  await t.page.evaluate(i => document.querySelector(`#eb-grid > .eb-mod[data-id="${i}"]`)?.scrollIntoView({ block: 'center' }), id);
  await rest(t);
}
async function privacy(t, where, { personal = true } = {}) {
  const text = await t.page.evaluate(() => document.body.innerText);
  ok(!SECRET_RE.test(text), `${where}: на сторінці гриф «${text.match(SECRET_RE)?.[0]}»`);
  const phoneHit = text.match(PHONE_RE);
  ok(!phoneHit, `${where}: на сторінці значення, схоже на телефон: «${phoneHit?.[0]}»`);
  if (personal) {
    const words = PERSONAL_VALUES.filter(value => new RegExp(`(^|[^а-яіїєґ])${value}`, 'iu').test(text));
    eq(words, [], `${where}: особисті графи на дашборді`);
  }
}
async function step(t, name, fn) {
  const from = ASSERTS;
  try {
    await fn();
  } catch (error) {
    try { await t.page.screenshot({ path: path.join(SHOTS, `fail-${t.name}.png`) }); } catch { /* сторінки вже немає */ }
    error.message = `[${t.name}] ${name}: ${error.message}`;
    throw error;
  }
  if (t.problems.length) throw new Error(`[${t.name}] ${name}: ${t.problems.join(' | ')}`);
  t.steps.push(`${name} (${ASSERTS - from})`);
}
async function menuOpen(t, id) {
  const open = await t.page.evaluate(i => {
    const b = document.querySelector(`[data-fk="menu:${i}"]`);
    return Boolean(document.querySelector('.eb-menu--fixed')) && b?.getAttribute('aria-expanded') === 'true';
  }, id);
  if (!open) {
    if (await t.page.locator('.eb-menu--fixed').count()) await t.page.keyboard.press('Escape');
    await hitFk(t, `menu:${id}`);
  }
  await until(t, () => Boolean(document.querySelector('.eb-menu--fixed')), null, 'меню відкрилося');
}
async function menuPick(t, id, key) { await menuOpen(t, id); await fk(t, `m:${id}:${key}`).click(); await t.page.waitForTimeout(60); }
async function closeMenu(t) {
  if (await t.page.locator('.eb-menu--fixed').count()) await t.page.keyboard.press('Escape');
  eq(await t.page.locator('.eb-menu--fixed').count(), 0, 'меню закрите');
}
/** Ключ першої кнопки меню з префіксом, яка ще не вибрана. */
async function menuOther(t, prefix) {
  return t.page.evaluate(p => [...document.querySelectorAll(`.eb-menu [data-fk^="${p}"]`)]
    .find(n => n.getAttribute('aria-pressed') !== 'true' && n.getAttribute('aria-checked') !== 'true')?.getAttribute('data-fk') ?? null, prefix);
}

/* ------------------------------------------------------------------ спільні частини обходів */

async function start(t) {
  const { page } = t;
  await open(t);
  await ready(t, 20);
  eq(await order(t), DEFAULT_ORDER, 'типовий розклад: порядок');
  eq(await modules(t), DEFAULT_MODULES, 'типовий розклад: модулі');
  const facts = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#eb-grid > .eb-mod')];
    return {
      lang: document.documentElement.lang,
      bad: cards.filter(c => c.hasAttribute('data-status')).map(c => `${c.dataset.id}:${c.getAttribute('data-status')}`),
      emptyCharts: [...document.querySelectorAll('[data-chart]')].filter(n => !n.firstChild).map(n => n.getAttribute('data-chart')),
      title: document.querySelector('.eb-head-title')?.textContent,
      sub: document.querySelector('.eb-head-sub')?.textContent ?? '',
      folder: document.querySelector('.eb-toolbar select')?.selectedOptions?.[0]?.textContent ?? '',
      tabs: [...document.querySelectorAll('.eb-tabs [role="tab"]')].map(n => `${n.textContent}:${n.getAttribute('aria-selected')}:${n.tabIndex}`),
      period: document.querySelector('.eb-period-text')?.textContent,
      foot: document.querySelector('.eb-foot')?.textContent ?? '',
      live: document.querySelectorAll('.eb-dash > .eb-sr[aria-live="polite"]').length,
      noPeriod: document.querySelectorAll('#eb-grid .eb-badge--noperiod').length,
      ownPeriod: [...document.querySelectorAll('#eb-grid .eb-badge--ownperiod')].map(n => n.closest('.eb-mod').dataset.id),
      bars: document.querySelectorAll('.eb-bar').length,
      edit: ['aria-disabled', 'aria-pressed'].map(a => document.querySelector('[data-fk="edit-toggle"]')?.getAttribute(a) ?? null),
      mode: document.querySelector('.ws-easybase')?.getAttribute('data-mode') ?? null,
      focus: !document.activeElement || document.activeElement === document.body ? 'body' : document.activeElement.getAttribute('data-fk') || document.activeElement.id || document.activeElement.tagName,
    };
  });
  // Чорна шапка: вибір теки й кнопки не налазять одне на одне, на «← Розділи» чи Easy/BASE.
  const bar = await page.evaluate(() => {
    const rect = n => n.getBoundingClientRect();
    const cross = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const items = [...document.querySelectorAll('.eb-toolbar .ws-lib-toolbar > *')].filter(n => n.getClientRects().length);
    const fixed = [document.querySelector('.eb-back'), document.querySelector('.eb-brand')];
    const all = [...fixed, ...items];
    const overlaps = [];
    all.forEach((a, i) => all.slice(i + 1).forEach(b => { if (cross(rect(a), rect(b))) overlaps.push(`${a.textContent.trim() || a.tagName} × ${b.textContent.trim() || b.tagName}`); }));
    return { overlaps, select: Math.round(rect(document.querySelector('.eb-toolbar select')).width),
      outside: all.filter(n => rect(n).right > document.documentElement.clientWidth + 1 || rect(n).left < -1).length };
  });
  eq(bar.overlaps, [], 'шапка easyBASE: елементи налазять одне на одне');
  ok(bar.select >= 160, `вибір теки в шапці завузький: ${bar.select}px`);
  eq(bar.outside, 0, 'елементи шапки за краєм екрана');
  eq(facts.lang, 'uk', 'мова сторінки');
  eq(facts.bad, ['i16:empty'], 'модулі не в стані «Дані є» на старті (календар відпусток чесно порожній: у формі немає тривалостей)');
  eq(facts.emptyCharts, [], 'модулі з порожнім тілом');
  eq(facts.title, 'Основні показники', 'заголовок дашборда');
  has(facts.sub, 'станом на 07.12.2026', 'рядок шапки каже дату даних');
  eq(facts.folder, SYNTHETIC_FOLDER, 'тека в шапці easyBASE');
  eq(facts.tabs, ['Дашборд:true:0', 'Льотний склад:false:-1', 'Файли:false:-1'], 'вкладки теки: порядок і вибір');
  eq(facts.period, RANGES.all, 'типовий період — весь доступний');
  has(facts.foot, 'Телефони й особисті графи', 'примітка про телефони внизу дашборда');
  eq(facts.live, 1, 'один живий регіон дашборда');
  eq(facts.bars, 1, 'одна шапка easyBASE (шапка оболонки не дублюється)');
  eq(facts.edit, [null, 'false'], '«Конструктор» доступний і не натиснутий');
  eq(facts.mode, null, 'на старті конструктор вимкнено');
  eq(facts.focus, 'body', 'перше читання не забирає фокус');
  ok(facts.noPeriod > 0, 'жоден модуль не позначено «Не залежить від періоду»');
  eq(facts.ownPeriod, ['i9'], 'типово свій період має лише «Строки ЛЛК/ВЛК»');
  eq((await mockInfo(t)).unknown, [], 'команди, яких макет не знає');
  await privacy(t, 'дашборд');
  await noSideScroll(t, 'дашборд');
  await layout(t);
}

/** Розкладка за прототипом: відступи заголовків, значки в один рядок, таблиця на 1440, телефон. */
async function layout(t) {
  const m = await t.page.evaluate(() => {
    const cs = n => getComputedStyle(n);
    const i20 = document.querySelector('.eb-mod[data-id="i20"] .eb-table-wrap');
    const period = document.querySelector('.eb-period');
    const select = document.querySelector('.eb-period-select');
    return {
      margins: [...document.querySelectorAll('.eb-head-title, .eb-head-sub, #eb-grid .eb-mod-title, #eb-grid .eb-mod-sub')]
        .filter(n => n.getClientRects().length).map(n => `${cs(n).marginTop}/${cs(n).marginBottom}`),
      tallBadges: [...document.querySelectorAll('#eb-grid .eb-badge')].filter(b => b.offsetHeight > 24).map(b => `${b.closest('.eb-mod').dataset.id}:${b.textContent}`),
      shortBadge: [...document.querySelectorAll('#eb-grid .eb-mod[data-w="2"] .eb-badge--noperiod')].map(b => `${b.title}|${b.querySelector('.eb-sr')?.textContent}`)[0] ?? '',
      i20: i20 ? { sw: i20.scrollWidth, cw: i20.clientWidth, hint: Boolean(i20.parentNode.querySelector('.eb-table-more[data-on]')) } : null,
      gutter: Math.round(document.querySelector('#eb-grid').getBoundingClientRect().left),
      select: select && cs(select).display !== 'none' ? Math.round(select.getBoundingClientRect().width) : 0,
      periodInner: Math.round(period.clientWidth - parseFloat(cs(period).paddingLeft) - parseFloat(cs(period).paddingRight)),
    };
  });
  // Типові відступи браузера в h3/p дашборда не діють (як у прототипі): знизу нуль, згори — лише власні 2–4 px підрядків.
  ok(m.margins.every(v => /^(0|2|4)px\/0px$/.test(v)), `відступи заголовків і підрядків: ${[...new Set(m.margins)].join(', ')}`);
  eq(m.tallBadges, [], 'значки модулів — в один рядок');
  eq(m.shortBadge, 'Не залежить від періоду|Не залежить від періоду', 'вузька картка: «Без періоду», повний текст у підказці й для читача екрана');
  if (t.vp.width === 1440) ok(m.i20.sw <= m.i20.cw + 1, `«База даних» на 1440 вміщається без прокрутки (${m.i20.sw} > ${m.i20.cw})`);
  if (m.i20.sw > m.i20.cw + 2) eq(m.i20.hint, true, 'таблиця ширша за картку: під нею «Ще стовпці праворуч →»');
  if (phone(t)) ok(m.select >= m.periodInner - 1, `список періодів на весь рядок (${m.select} з ${m.periodInner})`);
  if (t.vp.width <= 520) eq(m.gutter, 12, 'поля сторінки на телефоні — 12 px');
}

async function periods(t, { shots = false } = {}) {
  const { page } = t;
  const text = () => page.locator('.eb-period-text').textContent();
  const seen = {};
  const fuel = {};
  const staff = {};
  for (const m of ['week', 'month', 'range', 'all']) {
    await setPeriod(t, m);
    if (!phone(t)) {
      for (const other of ['week', 'month', 'all', 'range']) {
        eq(await fk(t, `period:${other}`).getAttribute('aria-pressed'), other === m ? 'true' : 'false', `кнопка ${other}, коли вибрано ${m}`);
      }
    }
    seen[m] = await text();
    match(seen[m], /^\d\d\.\d\d\.\d{4}–\d\d\.\d\d\.\d{4}$/u, `текст періоду ${m}`);
    eq(await fk(t, 'period-from').count(), m === 'range' ? 1 : 0, `поля дат лише для «Обраного періоду» (${m})`);
    eq(await page.locator('.eb-outliers').count(), 0, `синтетичні дати всі враховано — примітки «Не враховано» немає (${m})`);
    fuel[m] = await body(t, 'i11');
    staff[m] = await body(t, 'i8');
    eq(await focusKey(t), periodFocus(t, m), 'фокус лишається на перемикачі періоду');
    if (shots) { await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0)); await shot(t, `period-${m}`); }
  }
  eq(seen.week, RANGES.week, 'тиждень');
  eq(seen.month, RANGES.month, 'місяць');
  eq(seen.all, RANGES.all, 'весь доступний період');
  ok(fuel.week !== fuel.all, '«Динаміка ПММ» не відреагувала на період');
  ok(staff.week === staff.all, 'модуль «Не залежить від періоду» змінився з періодом');
  eq(await page.locator('.eb-period [data-fk^="period:"]').count(), 4, 'рівно чотири спільні періоди');
  await setPeriod(t, 'range');
  await fk(t, 'period-from').fill('2026-10-01');
  await fk(t, 'period-to').fill('2026-10-31');
  eq(await text(), RANGES.chosen, 'обраний період');
  if (shots) { await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0)); await shot(t, 'period-range-chosen'); }
  await setPeriod(t, 'all');
  eq(await text(), seen.all, 'знову весь період');
}

/** «Обріж»: одна відпустка 2016 року (перемикач макета stray) — межі ті самі, примітка й перелік «Показати». */
async function outliers(t, { shots = false } = {}) {
  const { page } = t;
  const stray = await page.evaluate(() => window.__EASYBASE_MOCK__.stray);
  ok(stray?.expect?.where, 'макет знає, яку дату відпустки підмінює (перемикач stray)');
  eq(stray.note, OUTLIERS.note, 'текст примітки в ядрі easyBASE');
  await mock(t, { stray: true });
  await page.reload();
  await ready(t);
  await setPeriod(t, 'all');
  eq(await page.locator('.eb-period-text').textContent(), RANGES.all, 'межі «Весь доступний період» не зсунулися через дату 2016 року');
  const note = page.locator('.eb-outliers-note > span');
  const toggle = fk(t, 'outliers-toggle');
  const list = page.locator(`#${OUTLIERS.list}`);
  eq(await note.textContent(), OUTLIERS.note, 'примітка під межами');
  eq(await toggle.textContent(), OUTLIERS.show, 'кнопка «Показати»');
  eq(await toggle.evaluate(n => n.tagName), 'BUTTON', 'розкривачка — кнопка');
  eq(await toggle.getAttribute('aria-expanded'), 'false', 'перелік згорнуто (aria-expanded)');
  eq(await toggle.getAttribute('aria-controls'), OUTLIERS.list, 'кнопка керує переліком (aria-controls)');
  eq(await list.isVisible(), false, 'перелік сховано до натискання');
  await toggle.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(80);
  eq(await fk(t, 'outliers-toggle').textContent(), OUTLIERS.hide, 'після Enter — «Сховати»');
  eq(await fk(t, 'outliers-toggle').getAttribute('aria-expanded'), 'true', 'перелік розгорнуто (aria-expanded)');
  eq(await focusKey(t), 'outliers-toggle', 'фокус лишився на кнопці');
  eq(await list.isVisible(), true, 'перелік видно');
  eq(await list.getAttribute('aria-label'), 'Не враховані дати', 'назва переліку');
  const rows = await page.$$eval('.eb-outliers-row', list => list.map(n => ({
    reason: n.getAttribute('data-reason'),
    parts: [...n.children].map(c => `${c.className}=${c.textContent}`),
  })));
  eq(rows, [{ reason: 'isolated', parts: [`eb-outliers-date=${OUTLIERS.date}`, `eb-outliers-what=${OUTLIERS.what}`,
    `eb-outliers-where=${stray.expect.where}`, `eb-outliers-why=${OUTLIERS.why}`] }], 'рядок переліку: дата, графа, де, причина');
  await noSideScroll(t, 'перелік не врахованих дат');
  await privacy(t, 'перелік не врахованих дат');
  if (shots) { await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0)); await shot(t, 'period-outliers'); }
  await page.keyboard.press('Space');
  await page.waitForTimeout(80);
  eq(await fk(t, 'outliers-toggle').getAttribute('aria-expanded'), 'false', 'пробіл згортає перелік');
  eq(await list.isVisible(), false, 'перелік знову сховано');
  eq(await focusKey(t), 'outliers-toggle', 'фокус лишився на кнопці після пробілу');
  for (const m of ['week', 'month', 'range']) {
    await setPeriod(t, m);
    eq(await page.locator('.eb-outliers').count(), 0, `примітки немає в періоді ${m}`);
  }
  await setPeriod(t, 'all');
  eq(await note.textContent(), OUTLIERS.note, 'примітка повернулася з «Весь доступний період»');
  await mock(t, { stray: false });
  await page.reload();
  await ready(t);
  eq(await page.locator('.eb-outliers').count(), 0, 'без перемикача stray примітки знову немає');
}

async function twoChips(t, { shots = false } = {}) {
  const { page } = t;
  eq(await chipCount(t), 0, 'на старті чипів немає');
  const first = page.locator('[data-chart="i7"] [data-ebc-pick]').first();
  await hit(t, first);
  eq(await chipCount(t), 1, 'один чип після кліку на значення');
  const added = await toastText(t);
  has(added, 'Додано фільтр', 'повідомлення про фільтр');
  eq(await liveText(t), added, 'повідомлення дійшло до живого регіону');
  eq(await fk(t, 'chips-clear').count(), 0, '«Скинути всі» з одним чипом не показано');
  ok(await page.locator('#eb-grid .eb-mod-foot').count() > 0, 'жоден модуль не каже, що на нього діє фільтр');
  const second = page.locator('[data-chart="i14"] [data-ebc-pick]').first();
  await hit(t, second);
  eq(await chipCount(t), 2, 'два чипи різних ролей');
  eq(await fk(t, 'chips-clear').count(), 1, '«Скинути всі» з двома чипами');
  if (shots) {
    await page.evaluate(() => { const n = document.querySelector('.eb-fchips'); (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, n.getBoundingClientRect().top + (document.getElementById('ws-container') ?? document.scrollingElement).scrollTop - 260); });
    await shot(t, 'filters');
  }
  await noSideScroll(t, 'два чипи');
  // Один чип прибрати хрестиком, повернути, потім скинути всі.
  const role = await page.locator('.eb-fchip [data-fk^="chip:"]').last().getAttribute('data-fk');
  await hitFk(t, role);
  eq(await chipCount(t), 1, 'чип прибрано хрестиком');
  has(await toastText(t), 'прибрано.', 'повідомлення про прибраний чип');
  await hit(t, second);
  eq(await chipCount(t), 2, 'другий чип знову');
  await hitFk(t, 'chips-clear');
  eq(await chipCount(t), 0, 'усі чипи скинуто');
  eq(await toastText(t), 'Усі фільтри скинуто.', 'повідомлення «Скинути всі»');
  eq(await focusKey(t), periodFocus(t, 'all'), 'фокус після «Скинути всі» — на періоді');
  await dropToast(t);
}

async function menuKeys(t, id, { shots = false } = {}) {
  const { page } = t;
  const anchor = fk(t, `menu:${id}`);
  await anchor.scrollIntoViewIfNeeded();
  await anchor.focus();
  await page.keyboard.press('Enter');
  await until(t, () => Boolean(document.querySelector('.eb-menu--fixed')), null, 'меню з клавіатури');
  eq(await anchor.getAttribute('aria-expanded'), 'true', 'кнопка меню каже, що меню відкрите');
  ok(await page.evaluate(() => document.querySelector('.eb-menu--fixed').contains(document.activeElement)), 'фокус у меню після відкриття');
  const k1 = await focusKey(t);
  await page.keyboard.press('ArrowDown');
  const k2 = await focusKey(t);
  ok(k2 && k2 !== k1, `стрілка вниз пересуває фокус у меню (${k1} → ${k2})`);
  await page.keyboard.press('ArrowUp');
  eq(await focusKey(t), k1, 'стрілка вгору повертає фокус');
  await trapped(t, '.eb-menu--fixed', 8);
  await inViewport(t, page.locator('.eb-menu--fixed'), 'меню');
  if (shots) await shot(t, 'menu');
  await page.keyboard.press('Escape');
  eq(await page.locator('.eb-menu--fixed').count(), 0, 'Escape закриває меню');
  eq(await focusKey(t), `menu:${id}`, 'фокус повертається на кнопку меню');
}

async function catalog(t, { shots = false } = {}) {
  const { page } = t;
  await hitFk(t, 'catalog-toggle');
  await until(t, () => document.querySelectorAll('.eb-layout[data-dock="open"] .eb-cat-card').length > 0, null, 'каталог відкрився');
  eq(await fk(t, 'catalog-toggle').getAttribute('aria-expanded'), 'true', 'кнопка каталогу каже, що він відкритий');
  const dockRole = () => page.evaluate(() => {
    const d = document.querySelector('.eb-dock');
    const by = d?.getAttribute('aria-labelledby');
    return [d?.getAttribute('role'), d?.getAttribute('aria-modal'), by ? document.getElementById(by)?.textContent : d?.getAttribute('aria-label')].join('|');
  });
  // Модальна шторка на вузькому екрані — діалог і для читача екрана; на широкому — бічна панель.
  eq(await dockRole(), narrow(t) ? 'dialog|true|Каталог модулів' : 'complementary||Каталог модулів', 'роль каталогу');
  if (t.vp.width >= 1341) {
    // Каталог поруч: сторінка росте праворуч, тож KPI лишаються по три в ряду, а не по два.
    const rows = await page.evaluate(() => {
      const tops = [...document.querySelectorAll('#eb-grid > .eb-mod[data-kind="kpi"]')].map(n => Math.round(n.getBoundingClientRect().top));
      return tops.filter(top => top === tops[0]).length;
    });
    eq(rows, 3, 'каталог поруч: KPI по три в ряду');
  }
  if (narrow(t)) {
    eq(await page.locator('.eb-scrim').count(), 1, 'вузький екран: каталог висувною панеллю з тінню');
    eq(await focusKey(t), 'cat-close', 'фокус на «Закрити каталог»');
    await trapped(t, '.eb-dock', 8);
    await inViewport(t, page.locator('.eb-dock'), 'каталог');
  }
  const countOf = async filter => {
    const label = await fk(t, `cat-f:${filter}`).getAttribute('aria-label');
    return Number(String(label).split(': ').pop());
  };
  const shown = () => page.locator('.eb-dock .eb-cat-card').count();
  const status = () => page.locator('.eb-dock [role="status"]').first().textContent();
  const all = await countOf('all');
  ok(all > 20, `у каталозі замало модулів: ${all}`);
  for (const filter of ['all', 'available', 'unavailable', 'simple', 'composite', 'complex', 'personal']) {
    await hitFk(t, `cat-f:${filter}`);
    const n = await countOf(filter);
    eq(await shown(), n, `фільтр каталогу ${filter}: картки = лічильник`);
    eq(await fk(t, `cat-f:${filter}`).getAttribute('aria-pressed'), 'true', `фільтр ${filter} вибрано`);
    eq(await status(), `Показано модулів: ${n} з ${all}.`, `рядок стану каталогу (${filter})`);
    if (filter === 'unavailable' && n) {
      eq(await page.locator('.eb-dock .eb-cat-card[data-available="true"]').count(), 0, 'серед недоступних немає доступних');
      eq(await page.locator('.eb-dock .eb-cat-reason').count(), n, 'кожен недоступний каже причину');
    }
  }
  await hitFk(t, 'cat-f:all');
  // «Доступні N» на кнопці — те саме число, що в заголовку групи «Доступні · N»; персоналізація — окремо
  const groupCount = id => page.evaluate(name => {
    const h = [...document.querySelectorAll('.eb-dock .eb-cat-group')].find(n => n.firstChild?.textContent.startsWith(`${name} · `));
    return h ? Number(h.firstChild.textContent.split(' · ').pop()) : 0;
  }, id);
  const available = await countOf('available');
  eq(await groupCount('Доступні'), available, 'кнопка «Доступні» і заголовок групи — одне число');
  eq(available + (await groupCount('Персоналізація')) + (await countOf('unavailable')), all, 'доступні + персоналізація + недоступні = усі');
  await fk(t, 'cat-search').fill('пальне');
  const fuel = await shown();
  ok(fuel > 0 && fuel < all, `пошук «пальне»: ${fuel} з ${all}`);
  const texts = await page.$$eval('.eb-dock .eb-cat-card', list => list.map(n => n.textContent.toLocaleLowerCase('uk')));
  ok(texts.every(text => text.includes('пальн') || text.includes('пмм')), 'пошук «пальне» показав модуль без пального');
  eq(await countOf('all'), fuel, 'лічильник «Усі» рахує знайдене');
  await fk(t, 'cat-search').fill('жжжжж');
  eq(await shown(), 0, 'дивний запит нічого не знаходить');
  has(await page.locator('.eb-dock').textContent(), 'За цим запитом модулів немає.', 'порожній пошук каже про це');
  await hitFk(t, 'cat-all');
  eq(await shown(), all, '«Показати всі» повертає весь каталог');
  eq(await fk(t, 'cat-search').inputValue(), '', 'поле пошуку очищено');
  // «За стовпцями»: перемикач-сегмент (aria-pressed), вибір таблиці, стовпці з «Видалити стовпець…»; назад — «Модулі».
  eq(await fk(t, 'cat-view:modules').getAttribute('aria-pressed'), 'true', 'каталог відкривається на «Модулі»');
  await hitFk(t, 'cat-view:columns');
  await until(t, () => Boolean(document.querySelector('.eb-dock .eb-cat-columns')), null, 'каталог «За стовпцями»');
  eq([await fk(t, 'cat-view:columns').getAttribute('aria-pressed'), await fk(t, 'cat-view:modules').getAttribute('aria-pressed')],
    ['true', 'false'], '«За стовпцями» вибрано, «Модулі» знято');
  eq(await focusKey(t), 'cat-view:columns', 'фокус лишився на «За стовпцями»');
  has(await liveText(t), 'За стовпцями', 'живий регіон каже, який вигляд каталогу');
  ok((await fk(t, 'cat-table').locator('option').count()) > 1, 'вибір таблиці: кілька таблиць');
  ok((await page.locator('.eb-dock .eb-cat-columns [data-fk^="cc-del:"]').count()) > 0, 'стовпці з «Видалити стовпець…»');
  eq(await page.locator('.eb-dock .eb-cat-card').count(), 0, 'у вигляді «За стовпцями» карток модулів немає');
  await privacy(t, 'каталог «За стовпцями»');
  if (narrow(t)) await trapped(t, '.eb-dock', 8);
  if (shots) await shot(t, 'catalog-columns');
  await hitFk(t, 'cat-view:modules');
  await until(t, () => document.querySelectorAll('.eb-dock .eb-cat-card').length > 0, null, 'каталог «Модулі»');
  eq(await shown(), all, 'назад на «Модулі»: увесь каталог');
  if (shots) await shot(t, 'catalog');
  const target = (await fk(t, 'cat-place:unit-card').count()) ? 'unit-card'
    : (await page.locator('.eb-dock [data-fk^="cat-place:"]').first().getAttribute('data-fk')).slice('cat-place:'.length);
  const before = (await order(t)).length;
  await hitFk(t, `cat-place:${target}`);
  eq((await order(t)).length, before + 1, 'модуль поставлено з каталогу');
  has(await toastText(t), 'поставлено на дашборд.', 'повідомлення про поставлений модуль');
  eq(await liveText(t), await toastText(t), 'повідомлення про модуль дійшло до живого регіону');
  if (narrow(t)) {
    await page.keyboard.press('Escape');
    eq(await page.locator('.eb-layout[data-dock="open"]').count(), 0, 'Escape закриває каталог');
    eq(await focusKey(t), 'catalog-toggle', 'фокус повертається на кнопку каталогу');
    eq(await page.locator('.eb-scrim').count(), 0, 'тінь під каталогом зникла');
  } else {
    await hitFk(t, 'cat-close');
    eq(await page.locator('.eb-layout[data-dock="open"]').count(), 0, 'каталог закрито');
  }
  const placed = (await idsOf(t, target)).pop();
  ok(placed, `поставленого модуля ${target} немає в сітці`);
  await noSideScroll(t, 'після каталогу');
  if (shots) { await scrollToCard(t, placed); await shot(t, 'placed'); }
  return { moduleId: target, id: placed };
}

/** Меню знака бригади: стрілки, Home, End; Escape закриває його й повертає фокус на знак. */
async function emblemKeys(t) {
  const { page } = t;
  if (!(await fk(t, 'emblem').count())) { t.notes.push('знак бригади не вибирається: дані профілю закриті'); return; }
  // на телефоні рамку знака сховано, щоб перший модуль був на першому екрані (як у прототипі)
  if (!(await fk(t, 'emblem').isVisible())) { eq(phone(t), true, 'знак бригади сховано лише на телефоні'); return; }
  await fk(t, 'emblem').focus();
  await page.keyboard.press('Enter');
  await until(t, () => Boolean(document.activeElement?.closest?.('.ws-dash-badge-menu')), null, 'фокус у меню знака');
  eq(await fk(t, 'emblem').getAttribute('aria-expanded'), 'true', 'знак каже, що меню відкрите');
  const roles = await page.$$eval('.ws-dash-badge-menu [role^="menuitem"]', list => list.map(n => n.getAttribute('role')));
  ok(roles.length >= 3 && roles.includes('menuitemradio') && roles.includes('menuitem'), `пункти меню знака: ${roles.join(', ')}`);
  const label = () => page.evaluate(() => document.activeElement?.textContent ?? '');
  const first = await label();
  await page.keyboard.press('ArrowDown');
  ok((await label()) !== first, 'стрілка вниз — наступний пункт');
  await page.keyboard.press('End');
  eq(await label(), 'Без знака', 'End — останній пункт');
  await page.keyboard.press('Home');
  eq(await label(), (await page.$$eval('.ws-dash-badge-menu [role^="menuitem"]', list => list[0].textContent)), 'Home — перший пункт');
  await page.keyboard.press('Escape');
  eq(await page.locator('.ws-dash-badge-menu').count(), 0, 'Escape закриває меню знака');
  eq(await focusKey(t), 'emblem', 'фокус повертається на знак');
  eq(await page.locator('#eb-grid').count(), 1, 'дашборд на місці');
}

async function tabs(t) {
  const { page } = t;
  const tab = m => page.locator(`#ws-tables-tab-${m}`);
  const before = await layoutSig(t);
  await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
  await tab('dash').focus();
  await page.keyboard.press('ArrowRight');
  await until(t, () => document.querySelector('#ws-tables-tab-people')?.getAttribute('aria-selected') === 'true', null, 'вкладка «Льотний склад»');
  eq(await page.evaluate(() => document.activeElement?.id), 'ws-tables-tab-people', 'стрілка праворуч переводить фокус на «Льотний склад»');
  eq(await tab('people').getAttribute('tabindex'), '0', 'вибрана вкладка в порядку Tab');
  eq(await tab('dash').getAttribute('tabindex'), '-1', 'невибрана вкладка поза порядком Tab');
  await page.waitForTimeout(200);
  eq(await page.locator('#eb-grid').count(), 0, '«Льотний склад» без сітки модулів');
  await privacy(t, '«Льотний склад»', { personal: false });
  await noSideScroll(t, '«Льотний склад»');
  await page.keyboard.press('End');
  await until(t, () => document.querySelector('#ws-tables-tab-files')?.getAttribute('aria-selected') === 'true', null, 'вкладка «Файли»');
  eq(await page.evaluate(() => document.activeElement?.id), 'ws-tables-tab-files', 'End — остання вкладка');
  await noSideScroll(t, '«Файли»');
  await page.keyboard.press('Home');
  await until(t, () => document.querySelector('#ws-tables-tab-dash')?.getAttribute('aria-selected') === 'true', null, 'вкладка «Дашборд»');
  eq(await page.evaluate(() => document.activeElement?.id), 'ws-tables-tab-dash', 'Home — перша вкладка');
  await ready(t);
  eq(await layoutSig(t), before, 'дашборд після вкладок той самий');
  await page.keyboard.press('ArrowLeft');
  await until(t, () => document.querySelector('#ws-tables-tab-files')?.getAttribute('aria-selected') === 'true', null, 'стрілка ліворуч з першої — на останню');
  await page.keyboard.press('Home');
  await ready(t);
}

/* ------------------------------------------------------------------ P6: «Льотний склад» і «Файли» */

const PHONES_NOTE = 'Телефони й особисті графи на дашборді, у прев’ю та перевірках не показуються. У редакторі запису вони лишаються: це ваш файл.';
const kpiPeople = async t => Number(String(await t.page.locator('#eb-grid > .eb-mod[data-module="kpi-people"] .ebc-kpi-value').first().textContent()).replace(/\D+/gu, ''));
/** Осіб на «Льотному складі»: сума лічильників плиток ескадрилей (верхній рівень штату). */
const peopleShown = t => t.page.$$eval('.ws-people-tiles.is-top .ws-people-tile-count', list => list.reduce((sum, n) => sum + Number(n.textContent), 0));
const tabTo = async (t, mode) => {
  await t.page.locator(`#ws-tables-tab-${mode}`).click();
  await until(t, m => document.querySelector(`#ws-tables-tab-${m}`)?.getAttribute('aria-selected') === 'true', mode, `вкладка ${mode}`);
  await t.page.waitForTimeout(150);
};

/** «Льотний склад»: фільтри дашборда смужкою з «Скинути всі», осіб стільки ж, скільки на kpi-people; пошук за повним званням. */
async function peopleFilters(t, { shots = false } = {}) {
  const { page } = t;
  await setPeriod(t, 'all');
  eq(await chipCount(t), 0, 'без фільтрів');
  const all = await kpiPeople(t);
  await tabTo(t, 'people');
  await until(t, () => document.querySelectorAll('.ws-people-tiles.is-top .ws-people-tile-count').length > 0, null, 'плитки штату');
  eq(await peopleShown(t), all, 'без фільтрів: осіб на «Льотному складі» = kpi-people');
  has(await page.locator('.ws-easybase .eb-fchips').first().textContent(), 'Фільтрів немає', 'смужка без фільтрів пояснює, звідки вони');
  // Пошук за повним словом звання: «майор» знаходить тих, у кого в таблиці «м-р»/«майор».
  await page.locator('[data-fk="people-search"]').fill('майор');
  await page.waitForTimeout(150);
  // Картка: «звання · посада» (.ws-people-meta); у таблиці звання скорочене («м-р»).
  const ranks = await page.$$eval('.ws-people-card .ws-people-meta', list => [...new Set(list.map(n => n.textContent.split(' · ')[0].trim()))]);
  ok(ranks.length > 0, 'пошук «майор» знаходить осіб');
  ok(ranks.every(rank => /^(м-р|майор)$/iu.test(rank)), `пошук «майор»: інші звання ${JSON.stringify(ranks)}`);
  await page.locator('[data-fk="people-search"]').fill('');
  await page.waitForTimeout(150);
  // Два фільтри на дашборді (підрозділ і звання) — на «Льотному складі» ті самі чипи й те саме число.
  await tabTo(t, 'dash');
  await ready(t);
  await hit(t, page.locator('[data-chart="i7"] [data-ebc-pick]').first());
  await hit(t, page.locator('[data-chart="i14"] [data-ebc-pick]').first());
  eq(await chipCount(t), 2, 'два чипи на дашборді');
  const filtered = await kpiPeople(t);
  ok(filtered < all, `фільтри зменшили kpi-people (${filtered} з ${all})`);
  await dropToast(t);
  await tabTo(t, 'people');
  eq(await page.locator('.eb-fchip').count(), 2, '«Льотний склад»: два чипи');
  eq(await fk(t, 'pchips-clear').count(), 1, '«Льотний склад»: «Скинути всі»');
  eq(await peopleShown(t), filtered, 'з фільтрами: осіб на «Льотному складі» = kpi-people');
  if (shots) await shot(t, 'people-filters');
  await noSideScroll(t, '«Льотний склад» з фільтрами');
  await privacy(t, '«Льотний склад» з фільтрами', { personal: false });
  await hitFk(t, 'pchips-clear');
  await until(t, () => document.querySelectorAll('.eb-fchip').length === 0, null, 'чипи скинуто');
  eq(await peopleShown(t), all, 'після «Скинути всі»: усі особи');
  eq(await focusKey(t), 'people-search', 'фокус після «Скинути всі» — у пошуку');
  await tabTo(t, 'dash');
  await ready(t);
  eq(await chipCount(t), 0, 'дашборд: фільтри скинуто й тут');
}

/** «Файли»: плитки з точними станами й модулями; панель «Стовпці» відкритого аркуша; рішення про роль; телефони. */
async function filesTab(t, { shots = false } = {}) {
  const { page } = t;
  await tabTo(t, 'files');
  await until(t, () => document.querySelectorAll('.ws-tables-files .eb-file').length > 0 && document.querySelector('.eb-file-used'), null, 'плитки «Файлів» з модулями', 15000);
  const tiles = await page.$$eval('.ws-tables-files .eb-file', list => list.map(n => ({
    name: n.getAttribute('data-file'), chip: n.querySelector('.eb-chip')?.textContent ?? '', used: n.querySelector('.eb-file-used')?.textContent ?? '',
    icon: n.querySelector('.eb-file-icon')?.textContent ?? '',
  })));
  match(await page.locator('.eb-files-head .eb-head-sub').textContent(), new RegExp(`файлів: ${tiles.length}$`, 'u'), 'шапка «Файлів» рахує плитки');
  for (const tile of tiles) {
    ok(['Внесення даних', 'Лише перегляд', 'Документ Word', 'Знімок за датою', 'Перегляд в EasyDoc', 'Word 97–2003 не читається'].includes(tile.chip), `плитка ${tile.name}: стан «${tile.chip}»`);
    match(tile.used, /^Використовують модулі: /u, `плитка ${tile.name}: модулі`);
    eq(tile.icon, tile.name.split('.').pop().toUpperCase(), `плитка ${tile.name}: значок формату`);
  }
  ok(tiles.some(tile => tile.chip === 'Внесення даних'), 'є файл для внесення даних');
  // E1: документ Word 97–2003 — лише «Відкрити в EasyDoc» і підказка, як зберегти таблицю в .xlsx.
  const doc = tiles.find(tile => tile.icon === 'DOC');
  ok(doc, 'у макеті є плитка .doc');
  if (doc) {
    eq(doc.chip, 'Word 97–2003 не читається', 'стан плитки .doc');
    const facts = await page.evaluate(name => {
      const tile = [...document.querySelectorAll('.ws-tables-files .eb-file')].find(n => n.getAttribute('data-file') === name);
      return { buttons: [...tile.querySelectorAll('button')].map(b => b.textContent), hint: tile.querySelector('.eb-file-hint')?.textContent ?? '' };
    }, doc.name);
    eq(facts.buttons, ['Відкрити в EasyDoc'], 'на плитці .doc лише «Відкрити в EasyDoc»');
    eq(facts.hint, FILES_TEXT.docHint, 'підказка E1 на плитці .doc');
  }
  if (shots) await shot(t, 'files');
  await noSideScroll(t, '«Файли»');
  await privacy(t, '«Файли»');
  // Відкрити перший файл: над редактором запису — згорнута панель «Стовпці».
  const name = await page.locator('[data-fk^="file-open:"]').first().getAttribute('data-fk');
  await hitFk(t, name);
  await until(t, () => Boolean(document.querySelector('[data-fk="cols-toggle"]')), null, 'панель «Стовпці»');
  const toggle = fk(t, 'cols-toggle');
  eq(await toggle.getAttribute('aria-expanded'), 'false', 'панель згорнута');
  ok(await page.evaluate(() => {
    const slot = document.querySelector('.ws-tables-columns-slot');
    const editor = document.querySelector('.ws-tables-split');
    return Boolean(slot && editor && slot.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING);
  }), 'редактор запису на місці, під панеллю «Стовпці»');
  await hit(t, toggle);
  await until(t, () => document.querySelector('[data-fk="cols-toggle"]')?.getAttribute('aria-expanded') === 'true', null, 'панель розгорнулась');
  eq(await focusKey(t), 'cols-toggle', 'фокус лишився на «Стовпці»');
  const panel = page.locator('.ws-tables-columns');
  const chips = await panel.locator('.eb-col .eb-chip').allTextContents();
  ok(chips.length > 0, 'у панелі є графи');
  ok(chips.every(text => ['підтверджено', 'пропозиція', 'кілька ролей', 'не визначено', 'приховано'].includes(text)), `стани граф: ${JSON.stringify([...new Set(chips)])}`);
  ok(chips.includes('приховано'), 'особисті графи — «приховано»');
  eq(await panel.locator('.eb-phones-note').textContent(), PHONES_NOTE, 'примітка про телефони');
  const text = await panel.innerText();
  ok(!PHONE_RE.test(text) && !/телефон/iu.test(text.replace(PHONES_NOTE, '')), 'у панелі «Стовпці» телефонів немає');
  ok(!SECRET_RE.test(text), 'у панелі «Стовпці» немає грифа');
  // «Підтвердити» → фокус на «Це не вона» тієї ж графи, рядок стану каже; «Це не вона» → назад; знову «Підтвердити».
  const okKey = await panel.locator('[data-fk^="cols-ok:"]').first().getAttribute('data-fk');
  if (okKey) {
    const id = okKey.slice('cols-ok:'.length);
    const chipOf = () => page.evaluate(i => document.querySelector(`.ws-tables-columns .eb-col[data-col="${CSS.escape(i)}"] .eb-chip`)?.textContent ?? '', id);
    await hitFk(t, okKey);
    await until(t, i => document.activeElement?.getAttribute('data-fk') === `cols-no:${i}`, id, 'фокус на «Це не вона»');
    eq(await chipOf(), 'підтверджено', 'графа підтверджена');
    match(await page.locator('.ws-lib-message').textContent(), /підтверджено\.$/u, 'рядок стану про підтвердження');
    await hitFk(t, `cols-no:${id}`);
    await until(t, i => document.activeElement?.getAttribute('data-fk') === `cols-ok:${i}`, id, 'фокус на «Підтвердити»');
    eq(await chipOf(), 'не визначено', 'графа «не та»');
    await hitFk(t, `cols-ok:${id}`);
    eq(await chipOf(), 'підтверджено', 'графа знову підтверджена');
    // Рішення вкладки «Файли» записується в документ теки одразу (не з паузою): у decisions.roles, не у файл.
    const roleOf = () => page.evaluate(i => {
      const dump = window.__EASYBASE_MOCK__.dump();
      const doc = Object.entries(dump).find(([k]) => k.startsWith('tables.easybase.'))?.[1];
      try { return (typeof doc === 'string' ? JSON.parse(doc) : doc)?.decisions?.roles?.[i] ?? null; } catch { return 'зіпсовано'; }
    }, id);
    try {
      await until(t, i => {
        const dump = window.__EASYBASE_MOCK__.dump();
        const doc = Object.entries(dump).find(([k]) => k.startsWith('tables.easybase.'))?.[1];
        try { return (typeof doc === 'string' ? JSON.parse(doc) : doc)?.decisions?.roles?.[i] === 'confirmed'; } catch { return false; }
      }, id, 'рішення записано в документ теки (decisions.roles)', 3000);
    } catch (error) {
      // Що саме пішло не так: роль у документі, кількість записів профілю, примітка про закритий профіль.
      const info = await mockInfo(t);
      const note = await page.locator('.eb-view > .eb-strip[role="note"]').allTextContents().catch(() => []);
      t.notes.push(`рішення про роль не в документі: роль=${JSON.stringify(await roleOf())}, записів=${info.sets}, примітки=${JSON.stringify(note)}`);
      throw error;
    }
    eq(await roleOf(), 'confirmed', 'у документі — саме «підтверджено»');
  } else t.notes.push('панель «Стовпці»: у першому файлі немає графи з «Підтвердити»');
  // Назви модулів після «Можна побудувати зараз:» — жирним (F5).
  const can = await panel.locator('.eb-col-can').first().evaluate(n => ({ text: n.textContent, bold: n.querySelector('b')?.textContent ?? '' })).catch(() => null);
  if (can) {
    ok(can.text.startsWith(`${FILES_TEXT.canBuild}: `) && can.bold.length > 0 && can.text.includes(can.bold), `назви модулів жирним: ${JSON.stringify(can)}`);
    ok(!can.text.endsWith('..'), 'одна крапка в кінці рядка');
  }
  // «Видалити стовпець…» у панелі «Стовпці» (F4): те саме попередження; «Скасувати» у фокусі, пастка Tab, Escape
  // повертає фокус на кнопку; «Видалити стовпець» — графа серед прихованих, фокус на «Повернути», файл не змінено.
  const delKey = await panel.locator('[data-fk^="cols-del:"]').first().getAttribute('data-fk');
  ok(delKey, 'у графи є «Видалити стовпець…»');
  if (delKey) {
    const colId = delKey.slice('cols-del:'.length);
    const label = await page.evaluate(i => document.querySelector(`.ws-tables-columns .eb-col[data-col="${CSS.escape(i)}"] .eb-col-name`)?.firstChild?.textContent ?? '', colId);
    eq(await fk(t, delKey).getAttribute('aria-haspopup'), 'dialog', '«Видалити стовпець…» відкриває діалог');
    const setsBefore = (await mockInfo(t)).sets;
    await hitFk(t, delKey);
    await until(t, () => Boolean(document.querySelector('.ws-tables-dialogs .eb-dialog[role="alertdialog"]')), null, 'попередження «Видалити стовпець…» у вкладці');
    eq(await page.locator('.ws-tables-dialogs .eb-dialog-title').textContent(), `Видалити стовпець «${label}»?`, 'заголовок попередження');
    eq(await focusKey(t), 'del-cancel', 'фокус на «Скасувати»');
    has(await page.locator('.ws-tables-dialogs .eb-dialog').innerText(), 'EasyWAR ваш файл не змінює', 'чесне останнє речення');
    await trapped(t, '.ws-tables-dialogs .eb-dialog', 6);
    await page.keyboard.press('Escape');
    eq(await page.locator('.ws-tables-dialogs .eb-dialog').count(), 0, 'Escape закриває попередження');
    eq(await focusKey(t), delKey, 'фокус повернувся на «Видалити стовпець…»');
    eq((await mockInfo(t)).sets, setsBefore, '«Скасувати» нічого не записує');
    await hitFk(t, delKey);
    await until(t, () => Boolean(document.querySelector('.ws-tables-dialogs [data-fk="del-ok"]')), null, 'попередження знову');
    await hitFk(t, 'del-ok');
    await until(t, i => document.activeElement?.getAttribute('data-fk') === `cols-restore:${i}`, colId, 'фокус на «Повернути» прихованої графи');
    match(await page.locator('.ws-lib-message').textContent(), /приховано в easyBASE\. У файлі «.+» стовпець лишається: EasyWAR ваш файл не змінює\.$/u, 'рядок стану після «Видалити»');
    await until(t, i => {
      const doc = Object.entries(window.__EASYBASE_MOCK__.dump()).find(([k]) => k.startsWith('tables.easybase.'))?.[1];
      try { return (typeof doc === 'string' ? JSON.parse(doc) : doc).decisions.hiddenColumns.includes(i); } catch { return false; }
    }, colId, 'прихована графа — у документі теки', 3000);
    ok(await page.evaluate(() => !window.__EASYBASE_MOCK__.calls.some(c => /^(excel_form_(write|preview|copy_for_date)|table_repo_journal_append)$/u.test(c.cmd))),
      'жодної команди запису у файл');
    await hitFk(t, `cols-restore:${colId}`);
    await until(t, i => Boolean(document.querySelector(`.ws-tables-columns [data-fk="cols-del:${CSS.escape(i)}"]`)), colId, '«Повернути» вертає графу');
  }
  if (shots) await shot(t, 'columns');
  // Сама панель не ширша за вікно (бічну прокрутку редактора запису на 390 px P6 не чіпає: він лишається як був).
  const box = await panel.evaluate(n => ({ right: Math.round(n.getBoundingClientRect().right), sw: n.scrollWidth, cw: n.clientWidth }));
  ok(box.right <= t.vp.width + 1 && box.sw <= box.cw + 1, `панель «Стовпці» ширша за вікно: ${JSON.stringify(box)}`);
  if (!phone(t)) await noSideScroll(t, 'відкритий файл з панеллю «Стовпці»');
  await page.getByRole('button', { name: '← До тек' }).click();
  await until(t, () => document.querySelectorAll('.ws-tables-files .eb-file').length > 0, null, 'назад до плиток');
  await tabTo(t, 'dash');
  await ready(t);
}

/* ------------------------------------------------------------------ «За стовпцями» (P6, частина 2) */

const READ_CMDS = new Set(['table_repo_list_folders', 'table_repo_scan', 'excel_form_inspect', 'excel_form_read', 'excel_form_check_extras',
  'excel_form_folder_journal', 'excel_form_history', 'collective_share_inbox', 'profile_data_get', 'profile_data_set', 'profile_data_remove',
  'profile_data_list']);
const callsFrom = (t, from) => t.page.evaluate(n => window.__EASYBASE_MOCK__.calls.slice(n).map(c => ({ cmd: c.cmd, fileName: c.fileName ?? null })), from);
const callCount = t => t.page.evaluate(() => window.__EASYBASE_MOCK__.calls.length);
/** Документ теки в пам’яті макета (рядком): рішення easyBASE лягають сюди, а не у файл. */
const folderDoc = t => t.page.evaluate(() => {
  const doc = Object.entries(window.__EASYBASE_MOCK__.dump()).find(([k]) => k.startsWith('tables.easybase.'))?.[1];
  return typeof doc === 'string' ? doc : JSON.stringify(doc ?? '');
});
async function openColumns(t) {
  if (!(await t.page.locator('.eb-layout[data-dock="open"]').count())) {
    await hitFk(t, (await fk(t, 'edit-catalog').count()) ? 'edit-catalog' : 'catalog-toggle');
    await until(t, () => Boolean(document.querySelector('.eb-layout[data-dock="open"]')), null, 'каталог відкрився');
  }
  if ((await fk(t, 'cat-view:columns').getAttribute('aria-pressed')) !== 'true') await hitFk(t, 'cat-view:columns');
  await until(t, () => Boolean(document.querySelector('.eb-dock .eb-cat-columns')), null, 'каталог «За стовпцями»');
}
async function closeCatalog(t) {
  if (!(await t.page.locator('.eb-layout[data-dock="open"]').count())) return;
  if ((await fk(t, 'cat-view:columns').getAttribute('aria-pressed')) === 'true') await hitFk(t, 'cat-view:modules');
  if (narrow(t)) await t.page.keyboard.press('Escape'); else await hitFk(t, 'cat-close');
  await until(t, () => !document.querySelector('.eb-layout[data-dock="open"]'), null, 'каталог закрито');
}
/** Ключ «Видалити стовпець…» графи `label` у вибраній таблиці. */
const delKey = (t, label) => t.page.evaluate(l => [...document.querySelectorAll('.eb-dock [data-fk^="cc-del:"]')]
  .map(n => n.getAttribute('data-fk')).find(k => k.endsWith(`|${l.toLocaleLowerCase('uk')}`)) ?? null, label);

/**
 * «Видалити стовпець…» → попередження (alertdialog) з чесним кінцем, Escape, «Видалити стовпець» → «Приховані в easyBASE»,
 * «Повернути»; жодного запису у файл, рішення — у документі теки. Далі в конструкторі «Додати стовпці…»: закритий варіант
 * для техніки (книга ПММ) каже причину, «Перевірки» додаються до основної таблиці, модуль — «Немає даних» з підказкою
 * й «Відкрити в EasyGreen» (маршрут редактора, без запису); «Не приймати» прибирає і стовпці, і модуль.
 */
async function columnsFlow(t, { shots = false } = {}) {
  const { page } = t;
  await toTop(t);
  await dropToast(t);
  await openColumns(t);
  await fk(t, 'cat-table').selectOption({ label: ROSTER_FILE });
  await until(t, () => document.activeElement?.getAttribute('data-fk') === 'cat-table', null, 'фокус на виборі таблиці');
  const key = await delKey(t, 'Військове звання');
  ok(key, '«Видалити стовпець…» для «Військове звання»');
  const id = key.slice('cc-del:'.length);
  const from = await callCount(t);
  await hitFk(t, key);
  await until(t, () => Boolean(document.querySelector('.eb-dialog')), null, 'попередження «Видалити стовпець…»');
  const warn = await page.evaluate(() => {
    const box = document.querySelector('.eb-dialog');
    return { role: box.getAttribute('role'), title: box.querySelector('.eb-dialog-title')?.textContent ?? '',
      described: document.getElementById(box.getAttribute('aria-describedby'))?.textContent ?? '',
      modules: [...box.querySelectorAll('.eb-dialog-list li')].map(n => n.textContent),
      buttons: [...box.querySelectorAll('.eb-dialog-actions button')].map(n => `${n.getAttribute('data-fk')}:${n.textContent}`) };
  });
  eq(warn.role, 'alertdialog', 'попередження — alertdialog');
  eq(warn.title, 'Видалити стовпець «Військове звання»?', 'заголовок попередження');
  ok(warn.described.endsWith(fileKeptText(ROSTER_FILE)), `попередження закінчується чесно: «${warn.described}»`);
  ok(warn.modules.some(text => text.startsWith('Військові звання')), `модулі, що втратять дані: ${JSON.stringify(warn.modules)}`);
  eq(warn.buttons, ['del-cancel:Скасувати', 'del-ok:Видалити стовпець'], 'кнопки попередження й їхній порядок');
  eq(await focusKey(t), 'del-cancel', 'фокус на «Скасувати»');
  await trapped(t, '.eb-dialog', 6);
  await inViewport(t, page.locator('.eb-dialog'), 'попередження');
  if (shots) await shot(t, 'column-delete');
  await page.keyboard.press('Escape');
  await noDialog(t, 'Escape у попередженні');
  eq(await focusKey(t), key, 'Escape повертає фокус на «Видалити стовпець…»');
  await hitFk(t, key);
  await hitFk(t, 'del-ok');
  await noDialog(t, '«Видалити стовпець»');
  const hidden = `Стовпець «Військове звання» приховано в easyBASE. ${fileKeptText(ROSTER_FILE)}`;
  eq(await toastText(t), hidden, 'повідомлення після видалення');
  eq(await liveText(t), hidden, 'повідомлення дійшло до живого регіону');
  await until(t, k => document.activeElement?.getAttribute('data-fk') === k, `cc-back:${id}`, 'фокус на «Повернути»');
  eq(await fk(t, key).count(), 0, 'графи немає серед стовпців таблиці');
  has(await page.locator('.eb-dock .eb-cat-columns').textContent(), 'Приховані в easyBASE · 1', 'графа — у «Приховані в easyBASE»');
  await until(t, () => {
    const doc = Object.entries(window.__EASYBASE_MOCK__.dump()).find(([k]) => k.startsWith('tables.easybase.'))?.[1];
    const text = typeof doc === 'string' ? doc : JSON.stringify(doc ?? '');
    return /"hiddenColumns":\s*\[[^\]]*військове звання/u.test(text);
  }, null, 'рішення записано в документ теки (decisions.hiddenColumns)', 5000);
  if (shots) await shot(t, 'column-hidden');
  await hitFk(t, `cc-back:${id}`);
  eq(await toastText(t), restoredText('Військове звання'), 'повідомлення після «Повернути»');
  await until(t, k => document.activeElement?.getAttribute('data-fk') === k, key, 'фокус знову на «Видалити стовпець…»');
  const writes = (await callsFrom(t, from)).filter(c => !READ_CMDS.has(c.cmd));
  eq(writes, [], 'видалення й повернення графи нічого не пишуть у файли');
  await until(t, () => {
    const doc = Object.entries(window.__EASYBASE_MOCK__.dump()).find(([k]) => k.startsWith('tables.easybase.'))?.[1];
    const text = typeof doc === 'string' ? doc : JSON.stringify(doc ?? '');
    return /"hiddenColumns":\s*\[/u.test(text) && !/"hiddenColumns":\s*\[[^\]]*військове звання/u.test(text);
  }, null, 'графу повернуто і в документі теки', 5000);
  await dropToast(t);
  await closeCatalog(t);

  // «Додати стовпці…» — у конструкторі: «Не приймати» прибирає і стовпці, і поставлений модуль.
  await enterEdit(t);
  // На широкому екрані каталог у конструкторі відкривається поруч сам; інакше — кнопкою смуги.
  if (!(await page.locator('.eb-layout[data-dock="open"]').count())) await hitFk(t, 'edit-catalog');
  await until(t, () => Boolean(document.querySelector('.eb-layout[data-dock="open"] .eb-cat-card')), null, 'каталог у конструкторі');
  ok(await fk(t, 'cat-add:fleet').count(), '«Додати стовпці…» у модуля «Справність техніки»');
  await hitFk(t, 'cat-add:fleet');
  await until(t, () => Boolean(document.querySelector('.eb-dialog .eb-choices')), null, 'діалог «Додати стовпці…»');
  eq((await dlg(t)).title, 'Додати стовпці для модуля «Справність техніки»?', 'заголовок діалогу техніки');
  eq(await fk(t, 'cols-main').getAttribute('aria-disabled'), 'true', 'техніка: основна таблиця (книга ПММ) закрита');
  eq(await focusKey(t), 'cols-own', 'фокус на радженому варіанті «окрема таблиця»');
  await fk(t, 'cols-main').focus();
  await page.keyboard.press('Enter');
  has(await liveText(t), 'Цей варіант недоступний: Книга «Додаток по ПММ.xlsx» — про пальне', 'закритий варіант каже причину');
  eq(await page.locator('.eb-dialog').count(), 1, 'закритий варіант діалог не закриває');
  await trapped(t, '.eb-dialog', 6);
  if (shots) await shot(t, 'columns-add-fleet');
  await page.keyboard.press('Escape');
  await noDialog(t, 'Escape у «Додати стовпці…»');
  eq(await focusKey(t), 'cat-add:fleet', 'фокус повернувся на «Додати стовпці…»');
  await hitFk(t, 'cat-add:checks');
  await until(t, () => Boolean(document.querySelector('.eb-dialog .eb-choices')), null, 'діалог «Додати стовпці…» для перевірок');
  eq(await focusKey(t), 'cols-main', 'перевірки: фокус на радженій основній таблиці');
  await hitFk(t, 'cols-main');
  await noDialog(t, '«Додати до основної таблиці»');
  eq(await toastText(t), CATALOG_MSG.unfilled, 'повідомлення про додані стовпці');
  await until(t, () => document.activeElement?.getAttribute('data-fk') === 'cat-place:checks', null, 'фокус на «Поставити»');
  has(await page.locator('.eb-dock .eb-cat-card[data-module="checks"]').textContent(), CATALOG_MSG.unfilled, 'картка каталогу каже, що робити далі');
  ok(await fk(t, 'cat-editor:checks').count(), 'картка каталогу: «Відкрити в EasyGreen»');
  const placed = await placeFromCatalog(t, 'checks');
  const unfilled = card(t, placed);
  eq(await unfilled.getAttribute('data-status'), 'empty', 'поставлений модуль — без даних');
  has(await unfilled.textContent(), `Немає даних${CATALOG_MSG.unfilled}`, 'картка: «Немає даних» і підказка §1.9');
  await scrollToCard(t, placed);
  if (shots) await shot(t, 'columns-unfilled');
  const before = await callCount(t);
  await hitFk(t, `editor:${placed}`);
  has(await liveText(t), 'відкривається у вікні EasyGreen', 'живий регіон: файл відкривається в EasyGreen');
  eq((await callsFrom(t, before)).filter(c => c.cmd === 'table_repo_open_in_editor'), [{ cmd: 'table_repo_open_in_editor', fileName: ROSTER_FILE }],
    '«Відкрити в EasyGreen» — маршрут редактора для основної таблиці');
  ok(!(await folderDoc(t)).includes('add.checks'), 'до «Прийняти» стовпці в документ теки не записано');
  await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard');
  await until(t, () => !document.querySelector('.ws-easybase[data-mode="edit"]'), null, 'конструктор вимкнено');
  eq(await idsOf(t, 'checks'), [], '«Не приймати» прибрав поставлений модуль');
  ok(!(await folderDoc(t)).includes('add.checks'), '«Не приймати»: доданих стовпців у документі теки немає');
  await hitFk(t, 'catalog-toggle');
  await until(t, () => Boolean(document.querySelector('.eb-layout[data-dock="open"] .eb-cat-card')), null, 'каталог після «Не приймати»');
  ok(await fk(t, 'cat-add:checks').count(), '«Не приймати» повернув «Додати стовпці…» у «Перевірок»');
  await closeCatalog(t);
}

/**
 * «Додати стовпці…» — другий варіант: окрема таблиця easyBASE. Файла в теці не з’являється, тож модуль каже це
 * й не пропонує «Відкрити в EasyGreen»; у файли нічого не пишеться; «Не приймати» прибирає і стовпці, і модуль.
 */
async function columnsOwn(t, { shots = false } = {}) {
  const { page } = t;
  await toTop(t);
  await dropToast(t);
  const from = await callCount(t);
  await enterEdit(t);
  if (!(await page.locator('.eb-layout[data-dock="open"]').count())) await hitFk(t, 'edit-catalog');
  await until(t, () => Boolean(document.querySelector('.eb-layout[data-dock="open"] .eb-cat-card')), null, 'каталог у конструкторі');
  await hitFk(t, 'cat-add:fleet');
  await until(t, () => Boolean(document.querySelector('.eb-dialog .eb-choices')), null, 'діалог «Додати стовпці…»');
  eq(await focusKey(t), 'cols-own', 'фокус на радженому варіанті «окрема таблиця»');
  has(await fk(t, 'cols-own').textContent(), 'файла в теці не з’явиться', 'варіант чесно каже, що файла не буде');
  await page.keyboard.press('Enter');
  await noDialog(t, '«Створити окрему таблицю»');
  const said = ownNoteText('Техніка');
  eq(await toastText(t), said, 'повідомлення: окремої таблиці в теці ще немає (без обіцянки «Відкрити в EasyGreen»)');
  eq(await liveText(t), said, 'повідомлення дійшло до живого регіону');
  await until(t, () => document.activeElement?.getAttribute('data-fk') === 'cat-place:fleet', null, 'фокус на «Поставити»');
  const catText = await page.locator('.eb-dock .eb-cat-card[data-module="fleet"]').textContent();
  has(catText, said, 'картка каталогу каже, що окремої таблиці ще немає');
  ok(!catText.includes(CATALOG_MSG.unfilled), 'картка каталогу без підказки про кнопку «Відкрити в EasyGreen»');
  const placed = await placeFromCatalog(t, 'fleet');
  eq(await card(t, placed).getAttribute('data-status'), 'empty', 'модуль техніки — без даних');
  has(await card(t, placed).textContent(), said, 'картка каже, що окремої таблиці ще немає');
  ok(!(await card(t, placed).textContent()).includes(CATALOG_MSG.unfilled), 'картка окремої таблиці не згадує кнопку «Відкрити в EasyGreen»');
  eq(await fk(t, `editor:${placed}`).count(), 0, 'окрема таблиця — без «Відкрити в EasyGreen»');
  await scrollToCard(t, placed);
  if (shots) await shot(t, 'columns-add-own');
  eq((await callsFrom(t, from)).filter(c => !READ_CMDS.has(c.cmd)), [], '«Окрема таблиця» нічого не пише у файли й не створює їх');
  await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard');
  await until(t, () => !document.querySelector('.ws-easybase[data-mode="edit"]'), null, 'конструктор вимкнено');
  eq(await idsOf(t, 'fleet'), [], '«Не приймати» прибрав модуль техніки');
  ok(!(await folderDoc(t)).includes('add.fleet'), '«Не приймати»: доданих стовпців техніки в документі теки немає');
}

/** Короткий варіант на вужчих екранах: попередження вміщається, пастка фокусу, Escape повертає фокус. */
async function columnsShort(t, { shots = false } = {}) {
  const { page } = t;
  await toTop(t);
  await openColumns(t);
  await inViewport(t, fk(t, 'cat-table'), 'вибір таблиці');
  const key = await page.locator('.eb-dock [data-fk^="cc-del:"]').first().getAttribute('data-fk');
  await hitFk(t, key);
  await until(t, () => Boolean(document.querySelector('.eb-dialog')), null, 'попередження «Видалити стовпець…»');
  eq(await page.locator('.eb-dialog').getAttribute('role'), 'alertdialog', 'попередження — alertdialog');
  eq(await focusKey(t), 'del-cancel', 'фокус на «Скасувати»');
  await inViewport(t, page.locator('.eb-dialog'), 'попередження на вузькому екрані');
  await trapped(t, '.eb-dialog', 6);
  if (shots) await shot(t, 'column-delete');
  await page.keyboard.press('Escape');
  await noDialog(t, 'Escape у попередженні');
  eq(await focusKey(t), key, 'Escape повертає фокус на «Видалити стовпець…»');
  await closeCatalog(t);
}

/* ------------------------------------------------------------------ P5 (бекфіл): картки KPI, меню, склад модуля, підказки, документ теки */

/**
 * Картка KPI веде на свою вкладку мишею (клік по картці) і з клавіатури (Enter на назві); модуль без вкладки
 * («Готовність») нікуди не веде, і його меню так і каже.
 */
async function kpiOpen(t) {
  const { page } = t;
  await toTop(t);
  await dropToast(t);
  const [people] = await idsOf(t, 'kpi-people');
  const [hours] = await idsOf(t, 'kpi-hours');
  const [marks] = await idsOf(t, 'kpi-marks');
  ok(people && hours && marks, 'на дашборді немає карток «Льотний склад», «Наліт» чи «Готовність»');
  eq(await card(t, people).evaluate(n => n.classList.contains('eb-mod--link')), true, 'картка «Льотний склад» веде на вкладку');
  eq(await fk(t, `open:${people}`).getAttribute('aria-label'), 'Льотний склад. Відкрити вкладку «Льотний склад»', 'назва картки каже, куди веде');
  // Мишею: клік по числу картки (не по кнопці назви).
  await hit(t, card(t, people).locator('.ebc-kpi-value'));
  await until(t, () => document.querySelector('#ws-tables-tab-people')?.getAttribute('aria-selected') === 'true', null, 'клік по картці відкрив «Льотний склад»');
  await tabTo(t, 'dash');
  await ready(t);
  // З клавіатури: Enter на назві іншої картки; поки назва у фокусі, картку обведено.
  // Обведення — за :focus-visible, тож до назви йдемо клавішею Tab (Shift+Tab і назад).
  await fk(t, `open:${hours}`).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  eq(await focusKey(t), `open:${hours}`, 'Tab повертає фокус на назву картки');
  eq(await card(t, hours).evaluate(n => n.matches(':focus-within') && getComputedStyle(n).outlineStyle !== 'none'), true, 'картка «Наліт» обведена, поки назва у фокусі');
  await page.keyboard.press('Enter');
  await until(t, () => document.querySelector('#ws-tables-tab-people')?.getAttribute('aria-selected') === 'true', null, 'Enter на назві картки відкрив «Льотний склад»');
  await tabTo(t, 'dash');
  await ready(t);
  // «Готовність»: вкладки немає — ні кнопки назви, ні переходу з картки; меню пояснює.
  eq(await fk(t, `open:${marks}`).count(), 0, '«Готовність»: назва — не кнопка');
  eq(await card(t, marks).evaluate(n => n.classList.contains('eb-mod--link')), false, '«Готовність»: картка нікуди не веде');
  await hit(t, card(t, marks).locator('.ebc-kpi-value'));
  await page.waitForTimeout(250);
  eq(await page.evaluate(() => document.querySelector('#ws-tables-tab-dash')?.getAttribute('aria-selected')), 'true', 'клік по «Готовності» вкладку не змінив');
  await menuOpen(t, marks);
  eq(await page.locator('.eb-menu--fixed > :first-child').evaluate(n => [n.className, n.textContent]), ['eb-menu-note', `${CATALOG_MSG.noTab}.`],
    'меню «Готовності» починається поясненням, що модуль нікуди не веде');
  eq(await fk(t, `m:${marks}:open`).count(), 0, 'у меню «Готовності» немає «Відкрити вкладку»');
  await closeMenu(t);
  await noSideScroll(t, 'картки KPI');
}

/** «Склад модуля» в меню «⋯»: вимкнути кільце частки з клавіатури й увімкнути знову; меню й фокус лишаються. */
async function partsToggle(t, { shots = false } = {}) {
  const { page } = t;
  const [id] = await idsOf(t, 'kpi-staffing');
  ok(id, 'на дашборді немає картки «Укомплектованість»');
  await menuOpen(t, id);
  const group = page.locator('.eb-menu--fixed .eb-menu-group[aria-label="Склад модуля"]');
  eq(await group.locator('.eb-check').allTextContents(), ['число', 'кільце частки'], 'частини модуля в меню');
  const ring = fk(t, `m:${id}:part:ring`);
  eq(await ring.isChecked(), true, 'кільце частки увімкнене');
  eq(await card(t, id).locator('.ebc-ring').count(), 1, 'на картці є кільце');
  await ring.focus();
  await page.keyboard.press('Space');
  await until(t, i => !document.querySelector(`#eb-grid > .eb-mod[data-id="${i}"] .ebc-ring`), id, 'кільце зникло з картки');
  eq(await fk(t, `m:${id}:part:ring`).isChecked(), false, 'перемикач вимкнено');
  eq(await page.locator('.eb-menu--fixed').count(), 1, 'меню лишилося відкритим');
  eq(await focusKey(t), `m:${id}:part:ring`, 'фокус лишився на перемикачі');
  if (shots) await shot(t, 'parts');
  await page.keyboard.press('Space');
  await until(t, i => Boolean(document.querySelector(`#eb-grid > .eb-mod[data-id="${i}"] .ebc-ring`)), id, 'кільце повернулося');
  eq(await fk(t, `m:${id}:part:ring`).isChecked(), true, 'перемикач знову ввімкнено');
  await closeMenu(t);
}

/** Підказка позначки графіка: з’являється під мишею й на фокусі, ховається, коли миша чи фокус ідуть. */
async function chartTips(t, { shots = false } = {}) {
  const { page } = t;
  const [id] = await idsOf(t, 'fuel-dynamics');
  ok(id, 'на дашборді немає «Динаміки ПММ»');
  const marks = page.locator(`[data-chart="${id}"] .ebc-mark`);
  ok(await marks.count() > 1, 'у «Динаміці ПММ» немає позначок');
  const first = marks.first();
  await scrollToIn(t, first);
  const tip = () => page.evaluate(() => {
    const n = document.querySelector('.ebc-tip');
    return n ? { shown: !n.hidden, role: n.getAttribute('role'), text: n.textContent } : null;
  });
  const label = await first.getAttribute('aria-label');
  const head = label.split(':')[0];
  const b = await first.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await until(t, () => !document.querySelector('.ebc-tip')?.hidden, null, 'підказка під мишею');
  const hover = await tip();
  eq(hover.role, 'tooltip', 'підказка — role="tooltip"');
  ok(hover.text.startsWith(head), `підказка про ту саму позначку: «${hover.text}» / «${label}»`);
  await inViewport(t, page.locator('.ebc-tip'), 'підказка');
  if (shots) await shot(t, 'tooltip');
  await page.mouse.move(2, 2);
  await until(t, () => document.querySelector('.ebc-tip')?.hidden !== false, null, 'миша пішла — підказка сховалася');
  await first.focus();
  await until(t, () => !document.querySelector('.ebc-tip')?.hidden, null, 'підказка на фокусі');
  ok((await tip()).text.startsWith(head), 'на фокусі — підказка тієї самої позначки');
  await page.keyboard.press('ArrowRight');
  const next = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
  ok(next && next !== label, `стрілка праворуч пересуває фокус на наступну позначку («${next}»)`);
  ok((await tip()).text.startsWith(next.split(':')[0]), 'підказка йде за фокусом');
  await page.evaluate(() => document.activeElement?.blur());
  await until(t, () => document.querySelector('.ebc-tip')?.hidden !== false, null, 'фокус пішов — підказка сховалася');
}

/** «Розумний модуль» пояснює, чому показав саме цей показник; період йому не потрібен. */
async function smartExplains(t, { shots = false } = {}) {
  const { page } = t;
  await enterEdit(t);
  const id = await placeFromCatalog(t, 'p-smart');
  const facts = await card(t, id).evaluate(n => ({
    status: n.getAttribute('data-status'), head: n.querySelector('.ebc-smart-head')?.textContent ?? '',
    value: n.querySelector('.ebc-smart-value')?.textContent ?? '', reason: n.querySelector('.ebc-smart-reason')?.textContent ?? '',
  }));
  eq(facts.status, null, '«Розумний модуль» з даними');
  ok(facts.head && facts.value, `«Розумний модуль» показує показник: ${JSON.stringify(facts)}`);
  match(facts.reason, /^Обрано автоматично: це найбільша зміна серед \d+ показник/u, 'модуль пояснює, чому вибрав цей показник');
  has(facts.reason, 'Порівнюється наліт підрозділів за 2026 рік із 2025 роком', 'пояснення каже, що з чим порівнюється');
  await menuOpen(t, id);
  has(await page.locator('.eb-menu--fixed').textContent(), CATALOG_MSG.periodSmart, 'меню: чому модулю не потрібен період');
  await closeMenu(t);
  await scrollToCard(t, id);
  if (shots) await shot(t, 'smart');
  await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard');
  await until(t, () => !document.querySelector('.ws-easybase[data-mode="edit"]'), null, 'конструктор вимкнено');
  eq(await idsOf(t, 'p-smart'), [], '«Не приймати» прибрав «Розумний модуль»');
}

/** Пошкоджений запис теки в даних профілю: типовий розклад і примітка; сам запис мовчки не переписується. */
async function corruptedDoc(t, { shots = false } = {}) {
  const { page } = t;
  await page.waitForTimeout(700); // відкладений запис документа (400 мс) не має переписати зламаний запис
  const key = docKey((await mockInfo(t)).folder.id);
  const saved = await page.evaluate(k => window.__EASYBASE_MOCK__.dump()[k] ?? null, key);
  const broken = '{"format":"зламано';
  await page.evaluate(([k, v]) => window.__TAURI_INTERNALS__.invoke('profile_data_set', { key: k, value: v }), [key, broken]);
  await page.reload();
  await ready(t, 20);
  eq(await order(t), DEFAULT_ORDER, 'пошкоджений запис: типовий порядок');
  eq(await modules(t), DEFAULT_MODULES, 'пошкоджений запис: типові модулі');
  eq(await page.locator('.eb-view > .eb-strip[role="note"]').first().textContent(), DOC_MSG.corrupted, 'примітка про пошкоджений розклад');
  await page.waitForTimeout(700);
  eq(await page.evaluate(k => window.__EASYBASE_MOCK__.dump()[k], key), broken, 'пошкоджений запис не переписано самим читанням');
  await toTop(t);
  if (shots) await shot(t, 'corrupted');
  await privacy(t, 'дашборд із пошкодженим записом');
  // Повернути запис, як був.
  if (saved == null) await page.evaluate(k => window.__TAURI_INTERNALS__.invoke('profile_data_remove', { key: k }), key);
  else await page.evaluate(([k, v]) => window.__TAURI_INTERNALS__.invoke('profile_data_set', { key: k, value: v }), [key, saved]);
  await page.reload();
  await ready(t);
  eq(await page.locator('.eb-view > .eb-strip[role="note"]').count(), 0, 'після відновлення запису примітки немає');
}

/* ------------------------------------------------------------------ P6: зв’язки таблиць (частина 3) */

const LINK_ID = 'unit-unitCode';
/** Рішення про зв’язки в документі теки (decisions.links) або null. */
const readLinks = t => t.page.evaluate(() => {
  const doc = Object.entries(window.__EASYBASE_MOCK__.dump()).find(([k]) => k.startsWith('tables.easybase.'))?.[1];
  try {
    return (typeof doc === 'string' ? JSON.parse(doc) : doc)?.decisions?.links ?? null;
  } catch {
    return null;
  }
});
/** Документ теки пишеться з паузою: чекати, поки рішення про зв’язок справдить `test`. */
async function linksDoc(t, test, what, timeout = 5000) {
  const end = Date.now() + timeout;
  for (;;) {
    const links = await readLinks(t);
    if (links && test(links)) return links;
    if (Date.now() > end) throw new Error(`не дочекався: ${what} (${JSON.stringify(links)})`);
    await t.page.waitForTimeout(80);
  }
}
/** Смуги «Зв’язати» на картках: модуль, ключі кнопок, текст. */
const linkStrips = t => t.page.$$eval('#eb-grid > .eb-mod', list => list.filter(c => c.querySelector(':scope > [data-link]')).map(c => ({
  id: c.dataset.id, module: c.dataset.module, w: Number(c.dataset.w),
  keys: [...c.querySelectorAll(':scope > [data-link] [data-fk]')].map(n => n.getAttribute('data-fk')),
  text: c.querySelector(':scope > [data-link] p')?.textContent ?? '',
})));
/** Фільтр за першим підрозділом зі «Складу за підрозділами». */
async function unitFilter(t) {
  const [sections] = await idsOf(t, 'sections');
  ok(sections, 'на дашборді немає модуля підрозділів');
  await hit(t, t.page.locator(`[data-chart="${sections}"] [data-ebc-pick]`).first());
  eq(await chipCount(t), 1, 'фільтр за підрозділом');
  has(await t.page.locator('.eb-fchip').first().textContent(), 'Підрозділ', 'чип — за підрозділом');
  await dropToast(t);
}
/** Поставити картку «Зв’язки» з каталогу й прийняти зміни. */
async function placeLinks(t) {
  await enterEdit(t);
  const id = await placeFromCatalog(t, 'kpi-links');
  await leaveWith(t, () => hitFk(t, 'edit-done'), 'accept');
  await until(t, () => !document.querySelector('.ws-easybase[data-mode="edit"]'), null, 'конструктор вимкнено');
  await dropToast(t);
  return id;
}
const drawerFacts = t => t.page.evaluate(() => {
  const box = document.querySelector('.eb-links');
  if (!box) return null;
  const part = id => box.querySelector(`.eb-links-part[aria-labelledby="${id}"]`);
  const row = box.querySelector('.eb-links-decision');
  return {
    role: box.getAttribute('role'), modal: box.getAttribute('aria-modal'), title: document.getElementById(box.getAttribute('aria-labelledby'))?.textContent ?? '',
    parts: [...box.querySelectorAll('.eb-links-part > h3')].map(n => n.textContent),
    pairs: box.querySelectorAll('.eb-links-pairs li').length,
    conflicts: part('eb-links-conflicts')?.querySelectorAll('.eb-links-item').length ?? 0,
    recs: box.querySelectorAll('.eb-links-rec').length,
    cut: box.querySelectorAll('.eb-links-cut').length,
    inexact: part('eb-links-inexact')?.querySelectorAll('.eb-links-item').length ?? 0,
    opens: box.querySelectorAll('[data-fk^="links-open:"]').length,
    decision: row ? {
      status: row.getAttribute('data-status'), chip: row.querySelector('.eb-links-head .eb-chip')?.textContent ?? '',
      actions: [...row.querySelectorAll('.eb-links-actions button')].map(n => n.getAttribute('data-fk')),
      codes: [...row.querySelectorAll('.eb-links-codes li')].map(n => [n.querySelector('span')?.textContent ?? '', n.querySelector('small')?.textContent ?? '']),
    } : null,
  };
});
const mapFacts = t => t.page.evaluate(() => {
  const box = document.querySelector('.eb-dialog');
  if (!box) return null;
  return {
    title: box.querySelector('.eb-dialog-title')?.textContent ?? '', text: box.querySelector('.eb-dialog-text')?.textContent ?? '',
    rows: [...box.querySelectorAll('.eb-linkmap-row')].map(n => ({ name: n.querySelector('.eb-linkmap-name')?.textContent ?? '',
      options: [...n.querySelectorAll('option')].map(o => o.textContent), value: n.querySelector('select')?.value ?? null })),
    status: box.querySelector('.eb-linkmap-status')?.textContent ?? '',
    buttons: [...box.querySelectorAll('.eb-dialog-actions button')].map(n => `${n.getAttribute('data-fk')}:${n.textContent}`),
  };
});

/**
 * Зв’язок «Підрозділ ↔ Військова частина»: пропозиція лише з фільтром за підрозділом і лише на модулях пального;
 * «Не зв’язувати» → шторка «Зв’язки таблиць» з картки «Зв’язки» (мишею): розбіжності, неточні збіги, «Повернути
 * пропозицію», Escape; «Зв’язати» → діалог номерів частин (без номера не закривається, Escape нічого не зв’язує);
 * мала картка — «Зв’язати таблиці?» з клавіатури, «Пізніше», номер для першого підрозділу → зв’язано; шторка з меню
 * «⋯» з клавіатури — «Розірвати» (номери лишаються); «Відкрити запис» → «Файли». Файли не змінюються.
 */
async function linksFlow(t, { shots = false } = {}) {
  const { page } = t;
  await toTop(t);
  await dropToast(t);
  eq(await chipCount(t), 0, 'на старті фільтрів немає');
  const [kpi] = await idsOf(t, 'kpi-fuel');
  const [left] = await idsOf(t, 'fuel-left');
  ok(kpi && left && (await idsOf(t, 'fuel-dynamics')).length, 'модулі пального на дашборді');
  eq(Number(await card(t, kpi).getAttribute('data-w')), 2, 'картка «Пальне» мала');
  ok(Number(await card(t, left).getAttribute('data-w')) > 2, '«Залишок пального» не мала картка');
  const before = await readLinks(t);
  ok(!before || (!before.accepted.length && !before.declined.length), `до смоуку зв’язок не вирішено: ${JSON.stringify(before)}`);
  const from = await callCount(t);
  eq(await linkStrips(t), [], 'без фільтра за підрозділом пропозиції зв’язати немає');
  await unitFilter(t);
  const strips = await linkStrips(t);
  eq(strips.map(s => s.module).sort(), [...FUEL_MODULES].sort(), 'пропозиція — на кожному модулі пального й лише на них');
  for (const s of strips) {
    if (s.w <= 2) eq(s.keys, [`link-ask:${s.id}`], `мала картка ${s.id}: одна кнопка «Зв’язати таблиці?»`);
    else {
      eq(s.keys, [`link-yes:${s.id}`, `link-no:${s.id}`], `картка ${s.id}: «Зв’язати» / «Не зв’язувати»`);
      eq(s.text, CATALOG_MSG.linkUnit, `картка ${s.id}: текст пропозиції`);
    }
  }
  if (shots) {
    await scrollToCard(t, left);
    await shot(t, 'link-strip');
  }
  // «Не зв’язувати»: пропозиція зникає з усіх модулів пального, рішення — у документі теки.
  await hitFk(t, `link-no:${left}`);
  eq(await toastText(t), LINKS_TEXT.declined, 'повідомлення «Не зв’язано»');
  eq(await liveText(t), LINKS_TEXT.declined, 'повідомлення дійшло до живого регіону');
  eq(await linkStrips(t), [], 'після «Не зв’язувати» пропозицій немає');
  eq(await focusKey(t), `menu:${left}`, 'фокус — на меню модуля');
  await linksDoc(t, l => l.declined.includes(LINK_ID) && !l.accepted.length, 'рішення «Не зв’язувати» в документі теки');
  await dropToast(t);

  // Смуги вже немає, а до рішення можна дійти з меню картки пального: «Відкрити «Зв’язки таблиць»» (P6 review F8).
  await menuOpen(t, left);
  eq(await fk(t, `m:${left}:panel`).textContent(), `Відкрити «${LINKS_TEXT.drawer}»›`, 'у меню картки пального — шторка «Зв’язки таблиць»');
  ok(await fk(t, `m:${left}:open`).count() === 1, 'і перехід на вкладку лишився');
  await hitFk(t, `m:${left}:panel`);
  await until(t, () => Boolean(document.querySelector('.eb-links')), null, 'шторка з меню картки пального');
  eq((await drawerFacts(t)).decision.status, 'declined', 'у шторці — рішення «не зв’язано» з «Повернути пропозицію»');
  await page.keyboard.press('Escape');
  eq(await focusKey(t), `menu:${left}`, 'Escape повертає фокус на меню картки пального');

  // Картка «Зв’язки» (з каталогу) відкриває шторку «Зв’язки таблиць» мишею.
  const links = await placeLinks(t);
  eq(await fk(t, `open:${links}`).getAttribute('aria-label'), `Зв’язки. ${LINKS_TEXT.open}`, 'назва картки «Зв’язки» каже, що відкриває');
  eq(await fk(t, `open:${links}`).getAttribute('aria-haspopup'), 'dialog', 'назва картки «Зв’язки» відкриває діалог');
  await hit(t, card(t, links).locator('.ebc-kpi-value'));
  await until(t, () => Boolean(document.querySelector('.eb-links')), null, 'шторка «Зв’язки таблиць»');
  const d = await drawerFacts(t);
  eq([d.role, d.modal, d.title], ['dialog', 'true', LINKS_TEXT.drawer], 'шторка — модальний діалог «Зв’язки таблиць»');
  eq(d.parts, [LINKS_TEXT.conflicts, LINKS_TEXT.inexact, LINKS_TEXT.decisions], 'розділи шторки');
  ok(d.pairs > 0, 'пари таблиць');
  ok(d.conflicts > 0 && d.conflicts <= 300, `розбіжностей: ${d.conflicts}`);
  ok(d.recs > 0, 'значення розбіжностей відкривають записи');
  eq(d.cut, 0, 'розбіжностей менше 300: список не обрізано');
  ok(d.inexact > 0 && d.opens > 0, `неточні збіги з «Відкрити запис»: ${d.inexact} / ${d.opens}`);
  eq(d.decision, { status: 'declined', chip: 'не зв’язано', actions: [`links-restore:${LINK_ID}`], codes: [] }, 'рішення «не зв’язано» з «Повернути пропозицію»');
  // Згори шторки — числа картки «Зв’язки» з фільтром дашборда і чому розбіжності нижче рахуються інакше (F3).
  const cardValue = (await card(t, links).locator('.ebc-kpi-value').textContent()).trim();
  const summary = await page.locator('.eb-links .eb-links-card').innerText();
  ok(summary.startsWith(`Картка «Зв’язки»: у кількох таблицях ${cardValue} з `), `числа картки в шторці: ${summary.split('\n')[0]}`);
  match(summary, /Діє фільтр дашборда: Підрозділ — /u, 'шторка називає фільтр дашборда');
  has(summary, LINKS_TEXT.compareNote, 'пояснення, чому розбіжності нижче інші');
  ok(await page.evaluate(() => document.querySelector('.eb-links').contains(document.activeElement)), 'фокус у шторці');
  await trapped(t, '.eb-links', 8);
  await inViewport(t, page.locator('.eb-links'), 'шторка «Зв’язки таблиць»');
  const text = await page.locator('.eb-links').innerText();
  ok(!PHONE_RE.test(text) && !SECRET_RE.test(text), 'у шторці немає телефонів і грифа');
  const fields = await fk(t, 'links-field').locator('option').allTextContents();
  ok(fields[0].startsWith(LINKS_TEXT.allFields), `графа розбіжностей: спершу «Усі графи» (${fields[0]})`);
  if (fields.length > 1) {
    await fk(t, 'links-field').selectOption({ index: 1 });
    await until(t, () => document.activeElement?.getAttribute('data-fk') === 'links-field', null, 'фокус лишився на виборі графи');
    const narrowed = (await drawerFacts(t)).conflicts;
    ok(narrowed > 0 && narrowed <= d.conflicts, `одна графа звужує список: ${narrowed} з ${d.conflicts}`);
    await fk(t, 'links-field').selectOption({ index: 0 });
  }
  if (shots) await shot(t, 'links-drawer');
  await hitFk(t, `links-restore:${LINK_ID}`);
  eq(await toastText(t), LINKS_TEXT.restored, 'повідомлення «Пропозицію зв’язку повернуто»');
  eq(await focusKey(t), `links-row:${LINK_ID}`, 'фокус — на рядку зв’язку');
  eq((await drawerFacts(t)).decision.status, 'open', 'зв’язок знову не вирішено');
  await linksDoc(t, l => !l.declined.includes(LINK_ID) && !l.accepted.includes(LINK_ID), 'пропозицію повернуто і в документі теки');
  await page.keyboard.press('Escape');
  eq(await page.locator('.eb-links').count(), 0, 'Escape закриває шторку');
  eq(await focusKey(t), `open:${links}`, 'фокус повернувся на картку «Зв’язки»');
  eq((await linkStrips(t)).length, FUEL_MODULES.length, 'пропозиція знову на модулях пального');
  await dropToast(t);

  // «Зв’язати»: номерів частин із таблиць не видно — діалог відповідності; без номера він не закривається.
  await hitFk(t, `link-yes:${left}`);
  await until(t, () => Boolean(document.querySelector('.eb-dialog .eb-linkmap')), null, 'діалог номерів частин');
  const m = await mapFacts(t);
  eq([m.title, m.text], [LINKS_TEXT.mapTitle, LINKS_TEXT.mapText], 'заголовок і текст діалогу номерів частин');
  ok(m.rows.length >= 2, `рядки підрозділів: ${m.rows.length}`);
  for (const row of m.rows) {
    eq([row.options[0], row.value], [LINKS_TEXT.none, '0'], `«${row.name}»: спершу «не вказано»`);
    ok(row.options.includes('А0001'), `«${row.name}»: номери з таблиці ПММ`);
  }
  eq(m.buttons, ['linkmap-cancel:Скасувати', `linkmap-ok:${LINKS_TEXT.link}`], 'кнопки діалогу номерів частин');
  eq(await focusKey(t), 'linkmap:0', 'фокус на першому підрозділі');
  await trapped(t, '.eb-dialog', 6);
  await inViewport(t, page.locator('.eb-dialog'), 'діалог номерів частин');
  if (shots) await shot(t, 'link-map');
  await hitFk(t, 'linkmap-ok');
  eq((await mapFacts(t)).status, LINKS_TEXT.pickOne, 'без номера діалог просить вибрати');
  eq(await focusKey(t), 'linkmap:0', 'фокус — на першому списку');
  await page.keyboard.press('Escape');
  await noDialog(t, 'Escape у діалозі номерів частин');
  eq(await focusKey(t), `menu:${left}`, 'Escape повертає фокус на модуль');
  await page.waitForTimeout(500);
  ok(!((await readLinks(t))?.accepted ?? []).includes(LINK_ID), 'Escape нічого не зв’язав');

  // Мала картка: «Зв’язати таблиці?» з клавіатури; «Пізніше» нічого не вирішує; «Зв’язати» → номер першому підрозділу.
  await fk(t, `link-ask:${kpi}`).focus();
  await page.keyboard.press('Enter');
  await until(t, () => Boolean(document.querySelector('.eb-dialog')), null, '«Зв’язати таблиці?»');
  const ask = await dlg(t);
  eq([ask.title, ask.text], [LINKS_TEXT.ask, CATALOG_MSG.linkUnit], 'питання малої картки');
  eq(ask.buttons, [`link-later:${kpi}:${LINKS_TEXT.later}`, `link-no:${kpi}:${LINKS_TEXT.noLink}`, `link-yes:${kpi}:${LINKS_TEXT.link}`], 'кнопки питання');
  eq(await focusKey(t), `link-yes:${kpi}`, 'фокус на «Зв’язати»');
  if (shots) await shot(t, 'link-ask');
  await hitFk(t, `link-later:${kpi}`);
  await noDialog(t, '«Пізніше»');
  eq(await focusKey(t), `link-ask:${kpi}`, '«Пізніше» повертає фокус на кнопку картки');
  eq((await linkStrips(t)).length, FUEL_MODULES.length, '«Пізніше» нічого не вирішує');
  await hitFk(t, `link-ask:${kpi}`);
  await hitFk(t, `link-yes:${kpi}`);
  await until(t, () => document.activeElement?.getAttribute('data-fk') === 'linkmap:0', null, 'діалог номерів частин з малої картки');
  const first = m.rows[0].name;
  await fk(t, 'linkmap:0').selectOption({ label: 'А0001' });
  await hitFk(t, 'linkmap-ok');
  await noDialog(t, '«Зв’язати» з номером');
  const said = linkedText({ chosen: 1, total: m.rows.length, missing: m.rows.slice(1).map(row => row.name) });
  eq(await toastText(t), said, 'повідомлення: кому вказано номер, а хто лишився без нього');
  eq(await liveText(t), said, 'повідомлення дійшло до живого регіону');
  eq(await focusKey(t), `menu:${kpi}`, 'фокус — на меню малої картки');
  eq(await linkStrips(t), [], 'після «Зв’язати» пропозицій немає');
  for (const id of await page.$$eval('#eb-grid > .eb-mod', list => list.filter(c => ['kpi-fuel', 'fuel-dynamics', 'fuel-left'].includes(c.dataset.module)).map(c => c.dataset.id))) {
    has(await card(t, id).locator('.eb-mod-foot').textContent(), `${first} → вся в/ч А0001 (через зв’язок)`, `модуль ${id}: фільтр діє через зв’язок`);
  }
  await linksDoc(t, l => l.accepted.includes(LINK_ID) && JSON.stringify(l.maps[LINK_ID]) === JSON.stringify({ [first]: ['А0001'] }),
    'зв’язок і номер частини в документі теки');
  if (shots) {
    await scrollToCard(t, left);
    await shot(t, 'linked');
  }
  await dropToast(t);

  // Шторка з меню картки «Зв’язки» з клавіатури: номери частин і «Розірвати».
  const anchor = fk(t, `menu:${links}`);
  await anchor.scrollIntoViewIfNeeded();
  await anchor.focus();
  await page.keyboard.press('Enter');
  await until(t, () => Boolean(document.querySelector('.eb-menu--fixed')), null, 'меню картки «Зв’язки»');
  eq(await focusKey(t), `m:${links}:panel`, 'перший пункт меню — «Відкрити «Зв’язки таблиць»»');
  eq(await fk(t, `m:${links}:panel`).textContent(), `Відкрити «${LINKS_TEXT.drawer}»›`, 'текст пункту меню');
  await page.keyboard.press('Enter');
  await until(t, () => Boolean(document.querySelector('.eb-links')), null, 'шторка з меню');
  const accepted = (await drawerFacts(t)).decision;
  eq([accepted.status, accepted.chip], ['accepted', 'зв’язано'], 'зв’язок прийнято');
  eq(accepted.actions, [`links-break:${LINK_ID}`, `links-codes:${LINK_ID}`], '«Розірвати» і «Номери частин…»');
  eq(accepted.codes[0], [first, 'А0001 · вказано вами'], 'номер першого підрозділу — вказано вами');
  ok(accepted.codes.slice(1).every(([, small]) => small === 'номера немає'), 'решта підрозділів — без номера');
  await hitFk(t, `links-break:${LINK_ID}`);
  eq(await toastText(t), LINKS_TEXT.broken, 'повідомлення «Зв’язок розірвано»');
  eq(await focusKey(t), `links-row:${LINK_ID}`, 'фокус — на рядку зв’язку');
  await linksDoc(t, l => !l.accepted.includes(LINK_ID) && l.maps[LINK_ID]?.[first]?.[0] === 'А0001', 'зв’язок розірвано, номер частини лишився');
  eq((await linkStrips(t)).length, FUEL_MODULES.length, 'після «Розірвати» пропозиція знову на модулях пального');
  // «Відкрити запис» із неточних збігів: шторка закривається, запис — на «Файлах».
  const recKey = (await fk(t, 'links-open:0').evaluate(n => n.closest('.eb-links-item')?.querySelector('.eb-links-text')?.textContent ?? '')).match(/«([^»]+)»/u)?.[1] ?? null;
  ok(recKey, 'перший неточний збіг називає запис');
  await hitFk(t, 'links-open:0');
  // Відкритий файл замінює вкладки теки: редактор запису з панеллю «Стовпці», у полях — той самий запис.
  await until(t, key => Boolean(document.querySelector('.ws-tables-split [data-fk="cols-toggle"], [data-fk="cols-toggle"]'))
    && [...document.querySelectorAll('.ws-tables-split input')].some(n => n.value === key), recKey, '«Відкрити запис» — запис у редакторі на «Файлах»', 15000);
  eq(await page.locator('.eb-links').count(), 0, 'шторка закрилася');
  eq((await callsFrom(t, from)).filter(c => !READ_CMDS.has(c.cmd)), [], 'зв’язки нічого не пишуть у файли');
  await page.getByRole('button', { name: '← До тек' }).click();
  await until(t, () => Boolean(document.querySelector('#ws-tables-tab-dash')), null, 'назад до вкладок теки');
  if ((await page.locator('#ws-tables-tab-dash').getAttribute('aria-selected')) !== 'true') await tabTo(t, 'dash');
  await ready(t);
  // Прибрати за собою: фільтр і картку «Зв’язки».
  await hitFk(t, await page.locator('.eb-fchip [data-fk^="chip:"]').first().getAttribute('data-fk'));
  eq(await chipCount(t), 0, 'фільтр прибрано');
  await menuPick(t, links, 'remove');
  eq(await idsOf(t, 'kpi-links'), [], 'картку «Зв’язки» прибрано');
  await dropToast(t);
  await noSideScroll(t, 'після зв’язків');
}

/** Вужчі екрани: смуга вміщається в картку, діалог номерів частин і шторка вміщаються; Tab по колу, Escape. */
async function linksShort(t, { shots = false } = {}) {
  const { page } = t;
  await toTop(t);
  await dropToast(t);
  const start = await order(t);
  const [left] = await idsOf(t, 'fuel-left');
  await unitFilter(t);
  eq((await linkStrips(t)).length, FUEL_MODULES.length, 'пропозиція на модулях пального');
  const fits = await card(t, left).evaluate(c => {
    const box = c.getBoundingClientRect();
    return [...c.querySelectorAll(':scope > [data-link], :scope > [data-link] *')].every(n => {
      const r = n.getBoundingClientRect();
      return r.left >= box.left - 1 && r.right <= box.right + 1;
    });
  });
  ok(fits, 'смуга «Зв’язати» вміщається в картку');
  await scrollToCard(t, left);
  if (shots) await shot(t, 'link-strip');
  await hitFk(t, `link-yes:${left}`);
  await until(t, () => Boolean(document.querySelector('.eb-dialog .eb-linkmap')), null, 'діалог номерів частин');
  eq(await focusKey(t), 'linkmap:0', 'фокус на першому підрозділі');
  await inViewport(t, page.locator('.eb-dialog'), 'діалог номерів частин');
  await trapped(t, '.eb-dialog', 6);
  if (shots) await shot(t, 'link-map');
  await page.keyboard.press('Escape');
  await noDialog(t, 'Escape у діалозі номерів частин');
  eq(await focusKey(t), `menu:${left}`, 'Escape повертає фокус на модуль');
  const links = await placeLinks(t);
  await fk(t, `open:${links}`).focus();
  await page.keyboard.press('Enter');
  await until(t, () => Boolean(document.querySelector('.eb-links')), null, 'шторка «Зв’язки таблиць» з клавіатури');
  ok(await page.evaluate(() => document.querySelector('.eb-links').contains(document.activeElement)), 'фокус у шторці');
  await inViewport(t, page.locator('.eb-links'), 'шторка «Зв’язки таблиць»');
  await trapped(t, '.eb-links', 8);
  const width = await page.locator('.eb-links .eb-drawer-body').evaluate(n => [n.scrollWidth, n.clientWidth]);
  ok(width[0] <= width[1] + 1, `шторка гортається вбік: ${width.join(' > ')}`);
  if (shots) await shot(t, 'links-drawer');
  await page.keyboard.press('Escape');
  eq(await page.locator('.eb-links').count(), 0, 'Escape закриває шторку');
  eq(await focusKey(t), `open:${links}`, 'фокус повернувся на картку «Зв’язки»');
  await hitFk(t, await page.locator('.eb-fchip [data-fk^="chip:"]').first().getAttribute('data-fk'));
  eq(await chipCount(t), 0, 'фільтр прибрано');
  await menuPick(t, links, 'remove');
  eq(await idsOf(t, 'kpi-links'), [], 'картку «Зв’язки» прибрано');
  eq(await order(t), start, 'розклад той самий, що до зв’язків');
  const after = await readLinks(t);
  ok(!after || (!after.accepted.length && !after.declined.length), 'на вужчому екрані зв’язок не вирішено');
  await dropToast(t);
  await noSideScroll(t, 'після зв’язків');
}

async function reloadKeeps(t) {
  await t.page.waitForTimeout(700); // розклад записується з паузою 400 мс
  const sig = await layoutSig(t);
  const info = await mockInfo(t);
  ok(info.keys.includes(`tables.easybase.${info.folder.id}`), `документ теки не записано в дані профілю: ${info.keys.join(', ')}`);
  await t.page.reload();
  await ready(t, sig.length);
  eq(await layoutSig(t), sig, 'розклад після перезавантаження');
  return sig;
}

/* ------------------------------------------------------------------ конструктор (P5) */

const editMode = t => t.page.locator('.ws-easybase[data-mode="edit"]').count();
const dlg = t => t.page.evaluate(() => {
  const box = document.querySelector('.eb-dialog');
  if (!box) return null;
  return { title: box.querySelector('.eb-dialog-title')?.textContent ?? '', text: box.querySelector('.eb-dialog-text')?.textContent ?? '',
    buttons: [...box.querySelectorAll('.eb-dialog-actions button')].map(n => `${n.getAttribute('data-fk')}:${n.textContent}`) };
});
async function noDialog(t, what) { eq(await t.page.locator('.eb-dialog').count(), 0, `${what}: діалогу немає`); }
async function centerOf(locator, dx = 0.5, dy = 0.5) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  ok(b, 'елемента для перетягування немає на сторінці');
  return { x: Math.round(b.x + b.width * dx), y: Math.round(b.y + b.height * dy) };
}
/** Точка в елементі без прокрутки; і вона, і решта точок мають бути далі від країв вікна, ніж зона автопрокрутки. */
async function pointIn(t, locator, dx = 0.5, dy = 0.5) {
  const b = await locator.boundingBox();
  ok(b, 'елемента для перетягування немає на сторінці');
  const p = { x: Math.round(b.x + b.width * dx), y: Math.round(b.y + b.height * dy) };
  ok(p.y > 90 && p.y < t.vp.height - 90 && p.x > 0 && p.x < t.vp.width, `точка ${JSON.stringify(p)} у зоні автопрокрутки чи за екраном`);
  return p;
}
/** Поставити картку посередині вікна (щоб і джерело, і ціль були на екрані, далеко від країв). */
async function centerCard(t, id) {
  await t.page.evaluate(i => document.querySelector(`#eb-grid > .eb-mod[data-id="${i}"]`)?.scrollIntoView({ block: 'center' }), id);
  await rest(t);
}
/** Прокрутити вікно так, щоб верх елемента опинився на висоті `y`. */
async function alignTo(t, locator, y) {
  await rest(t);
  await locator.evaluate((n, top) => {
    const box = document.getElementById('ws-container') ?? document.scrollingElement;
    box.scrollTo({ top: Math.max(0, box.scrollTop + n.getBoundingClientRect().top - top), behavior: 'instant' });
  }, y);
  await rest(t);
}
const scrolled = t => t.page.evaluate(() => Math.round((document.getElementById('ws-container') ?? document.scrollingElement).scrollTop));
async function toTop(t) {
  await t.page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo({ top: 0, behavior: 'instant' }));
  await rest(t);
}
/** Поставити елемент посередині його власної прокрутки (список каталогу), не рухаючи вікно. */
async function centerInScroller(locator) {
  await locator.evaluate(n => {
    for (let p = n.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) {
        const r = n.getBoundingClientRect();
        const box = p.getBoundingClientRect();
        p.scrollTop += r.top - box.top - (box.height - r.height) / 2;
        return;
      }
    }
  });
}
/** Мишею: натиснути, повести кроками (поріг 6 px), постояти над ціллю (пауза заглушки 160 мс), `mid` — поки несемо. */
async function mouseDrag(t, from, to, mid = null) {
  const m = t.page.mouse;
  await m.move(from.x, from.y);
  await m.down();
  await m.move(from.x + 4, from.y + 3, { steps: 2 });
  await m.move(to.x, to.y, { steps: 14 });
  await t.page.waitForTimeout(260);
  await m.move(to.x + 2, to.y + 1, { steps: 2 });
  await t.page.waitForTimeout(120);
  if (mid) await mid();
  await m.up();
  await t.page.waitForTimeout(120);
}
/** Пальцем: справжні дотики через CDP (Input.dispatchTouchEvent) — сторінка бачить pointerType «touch». */
async function touchDrag(t, from, to, mid = null) {
  const cdp = await t.page.context().newCDPSession(t.page);
  const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] : [] });
  await t.page.evaluate(() => {
    window.__ebPointer = null;
    window.addEventListener('pointerdown', event => { window.__ebPointer = event.pointerType; }, { capture: true, once: true });
  });
  await touch('touchStart', from);
  eq(await t.page.evaluate(() => window.__ebPointer), 'touch', 'сторінка бачить дотик (pointerType)');
  for (let i = 1; i <= 16; i += 1) {
    await touch('touchMove', { x: Math.round(from.x + (to.x - from.x) * i / 16), y: Math.round(from.y + (to.y - from.y) * i / 16) });
    await t.page.waitForTimeout(16);
  }
  await t.page.waitForTimeout(260);
  await touch('touchMove', { x: to.x + 2, y: to.y + 1 });
  await t.page.waitForTimeout(120);
  if (mid) await mid();
  await touch('touchEnd', null);
  await cdp.detach();
  await t.page.waitForTimeout(120);
}
/** Видимість каталогу (бічної панелі чи шторки) і затемнення під нею: 'visible' / 'hidden' / 'none' (немає). */
const layerFacts = t => t.page.evaluate(() => {
  const vis = n => (n ? getComputedStyle(n).visibility : 'none');
  return { dock: vis(document.querySelector('.eb-dock')), scrim: vis(document.querySelector('.eb-scrim')) };
});
const dragFacts = t => t.page.evaluate(() => ({
  ghost: document.querySelectorAll('.eb-ghost').length,
  drop: [...document.querySelectorAll('#eb-grid > .eb-drop')].map(n => `${n.getAttribute('data-w')}:${n.textContent}`),
  dragging: [...document.querySelectorAll('#eb-grid > .eb-mod[data-dragging]')].map(n => n.dataset.id),
}));
/**
 * Вказівник стоїть над сіткою ~1 с: заглушка «Модуль стане тут» не стрибає між місцями (рев'ю P5 — над порожнечею
 * під низькою заглушкою вона мінялася кожні 160 мс). → її місце серед карток (без тієї, яку несуть).
 */
async function dropHolds(t, what) {
  const seen = [];
  for (let i = 0; i < 10; i += 1) {
    seen.push(await t.page.evaluate(() => {
      const grid = document.getElementById('eb-grid');
      const drop = grid?.querySelector(':scope > .eb-drop');
      if (!drop) return -1;
      const list = [...grid.children];
      return list.slice(0, list.indexOf(drop)).filter(n => n.classList.contains('eb-mod') && !n.hasAttribute('data-dragging')).length;
    }));
    await t.page.waitForTimeout(100);
  }
  eq([...new Set(seen)].length, 1, `${what}: заглушка стоїть на місці, поки вказівник нерухомий (${seen.join(',')})`);
  ok(seen[0] >= 0, `${what}: заглушки немає`);
  return seen[0];
}
/** Порядок, у якому модуль `id` стоїть на місці `index` (як core.move: місце серед карток без нього). */
const movedTo = (list, id, index) => { const rest = list.filter(x => x !== id); rest.splice(index, 0, id); return rest; };

async function enterEdit(t) {
  await toTop(t);
  await dropToast(t);
  await hitFk(t, 'edit-toggle');
  await until(t, () => Boolean(document.querySelector('.ws-easybase[data-mode="edit"]')), null, 'конструктор увімкнено');
  eq(await fk(t, 'edit-toggle').getAttribute('aria-pressed'), 'true', '«Конструктор» натиснуто');
}
/** «Завершити» без змін — одразу, без питання. */
async function leaveClean(t) {
  await hitFk(t, 'edit-done');
  await until(t, () => !document.querySelector('.ws-easybase[data-mode="edit"]'), null, 'конструктор вимкнено');
  await noDialog(t, 'вихід без змін');
  eq(await focusKey(t), 'edit-toggle', 'фокус на «Конструктор» після виходу');
}
/** Відкрити «Прийняти зміни?» (`how`: функція, що просить вийти) і натиснути `pick` (stay/discard/accept). */
async function leaveWith(t, how, pick, { shots = false } = {}) {
  await how();
  await until(t, () => Boolean(document.querySelector('.eb-dialog')), null, '«Прийняти зміни?»');
  const d = await dlg(t);
  eq(d.title, LEAVE_TITLE, 'заголовок діалогу виходу');
  eq(d.text, leaveText(false), 'текст діалогу виходу');
  eq(d.buttons, LEAVE_BUTTONS, 'кнопки діалогу виходу й їхній порядок');
  eq(await focusKey(t), 'leave-accept', 'фокус на «Прийняти»');
  if (shots) {
    await trapped(t, '.eb-dialog', 6);
    await shot(t, 'leave-dialog');
  }
  await hitFk(t, `leave-${pick}`);
  await noDialog(t, `«${pick}»`);
}

/** Повний обхід конструктора на широкому екрані. */
async function constructorFull(t) {
  const { page } = t;
  let before = null;
  await step(t, 'конструктор: режим, смуга, «⠿» «←» «→», каталог поруч, живий регіон', async () => {
    before = await layoutSig(t);
    await enterEdit(t);
    eq(await liveText(t), EDIT_ENTER, 'живий регіон: конструктор увімкнено');
    const f = await page.evaluate(() => ({
      bar: document.querySelector('.eb-edit-bar')?.textContent ?? '',
      buttons: [...document.querySelectorAll('.eb-edit-bar button')].map(n => n.getAttribute('data-fk')),
      cards: document.querySelectorAll('#eb-grid > .eb-mod').length,
      handles: [...document.querySelectorAll('#eb-grid > .eb-mod')].filter(c => ['drag', 'left', 'right']
        .every(k => c.querySelector(`[data-fk="${k}:${c.dataset.id}"]`))).length,
      handleLabel: document.querySelector('[data-fk="drag:i1"]')?.getAttribute('aria-label') ?? '',
      touch: getComputedStyle(document.querySelector('[data-fk="drag:i1"]')).touchAction,
      dashed: getComputedStyle(document.querySelector('#eb-grid > .eb-mod')).borderTopStyle,
      opens: document.querySelectorAll('#eb-grid [data-fk^="open:"]').length,
      dock: document.querySelectorAll('.eb-layout[data-dock="open"]').length,
      grips: document.querySelectorAll('.eb-dock [data-fk^="cat-drag:"]').length,
      draggable: document.querySelectorAll('.eb-dock .eb-cat-card[draggable="true"]').length,
    }));
    has(f.bar, 'Конструктор. Перетягуйте модулі за «⠿» або рухайте кнопками «←» і «→».', 'смуга конструктора');
    has(f.bar, 'Зміни ще не прийнято.', 'смуга каже, що зміни не прийнято');
    eq(f.buttons, ['edit-reset', 'edit-done'], 'кнопки смуги (каталог уже відкритий поруч)');
    eq(f.handles, f.cards, 'на кожній картці «⠿», «←» і «→»');
    match(f.handleLabel, /^Перетягнути модуль «.+»/u, 'підпис «⠿» для читача екрана');
    eq(f.touch, 'none', '«⠿» не гортає сторінку пальцем');
    eq(f.dashed, 'dashed', 'картки в конструкторі — пунктиром');
    eq(f.opens, 0, 'у конструкторі назви модулів нікуди не ведуть');
    eq(f.dock, 1, 'каталог відкрито поруч');
    ok(f.grips > 0 && f.grips === f.draggable, `у каталозі «⠿» на доступних модулях: ${f.grips} / ${f.draggable}`);
    await shot(t, 'constructor');
    await privacy(t, 'конструктор');
    await noSideScroll(t, 'конструктор');
  });

  await step(t, 'конструктор: «←» «→» і стрілки на «⠿»; краї; фокус лишається', async () => {
    const start = await order(t);
    const [a, , c] = start;
    const last = start[start.length - 1];
    await hitFk(t, `right:${a}`);
    eq(await order(t), movedTo(start, a, 1), '«→» — на одне місце праворуч');
    eq(await focusKey(t), `right:${a}`, 'фокус лишився на «→»');
    match(await liveText(t), new RegExp(`^Модуль «.+» тепер 2-й із ${start.length}\\.$`, 'u'), 'живий регіон каже нове місце');
    await hitFk(t, `left:${a}`);
    eq(await order(t), start, '«←» — назад');
    await hitFk(t, `left:${a}`);
    eq(await order(t), start, 'перший модуль не рухається ліворуч');
    eq(await toastText(t), 'Модуль уже перший.', 'повідомлення на лівому краї');
    await dropToast(t);
    await fk(t, `drag:${c}`).focus();
    await page.keyboard.press('ArrowRight');
    eq(await order(t), movedTo(start, c, 3), 'стрілка праворуч на «⠿»');
    eq(await focusKey(t), `drag:${c}`, 'фокус лишився на «⠿»');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowUp');
    eq(await order(t), movedTo(start, c, 1), 'стрілки ліворуч і вгору');
    await page.keyboard.press('ArrowDown');
    eq(await order(t), start, 'стрілка вниз');
    await fk(t, `drag:${last}`).focus();
    await page.keyboard.press('ArrowRight');
    eq(await order(t), start, 'останній модуль не рухається праворуч');
    eq(await toastText(t), 'Модуль уже останній.', 'повідомлення на правому краї');
    await dropToast(t);
    await toTop(t);
  });

  await step(t, 'конструктор: перетягування мишею — привид, заглушка «Модуль стане тут», нове місце', async () => {
    const start = await order(t);
    const [, b, , , e] = start;
    await alignTo(t, fk(t, `drag:${b}`), 120);
    const from = await pointIn(t, fk(t, `drag:${b}`));
    const to = await pointIn(t, card(t, e), 0.85, 0.3);
    await mouseDrag(t, from, to, async () => {
      const f = await dragFacts(t);
      eq(f.ghost, 1, 'привид картки під вказівником');
      eq(f.dragging, [b], 'картку, яку несуть, позначено');
      eq(f.drop.length, 1, 'одна заглушка на сітці');
      has(f.drop[0], 'Модуль стане тут', 'текст заглушки');
      match(await liveText(t), /^Модуль «.+» піднято\./u, 'живий регіон: модуль піднято');
      await shot(t, 'drag');
    });
    eq(await order(t), movedTo(start, b, 4), 'модуль став за п’ятим');
    eq(await dragFacts(t), { ghost: 0, drop: [], dragging: [] }, 'після відпускання ні привида, ні заглушки');
    eq(await focusKey(t), `drag:${b}`, 'фокус на «⠿» перенесеного модуля');
    match(await liveText(t), new RegExp(`^Модуль «.+» тепер 5-й із ${start.length}\\.$`, 'u'), 'живий регіон: нове місце');
    // Escape посеред перетягування скасовує його; відпущений поза сіткою модуль лишається на місці.
    const now = await order(t);
    const m = page.mouse;
    await toTop(t);
    const p = await centerOf(fk(t, `drag:${now[0]}`));
    const y0 = await scrolled(t);
    await m.move(p.x, p.y);
    await m.down();
    await m.move(p.x + 60, p.y + 120, { steps: 6 });
    await m.move(p.x + 60, t.vp.height - 20, { steps: 8 });
    await page.waitForTimeout(600);
    ok((await scrolled(t)) > y0 + 100, `біля нижнього краю дашборд не прокрутився сам: ${y0} → ${await scrolled(t)}`);
    await m.move(p.x + 60, 30, { steps: 8 });
    await page.waitForTimeout(400);
    const up = await scrolled(t);
    await page.waitForTimeout(300);
    ok((await scrolled(t)) < up, 'біля верхнього краю дашборд прокручується вгору');
    await page.keyboard.press('Escape');
    await m.up();
    await toTop(t);
    await noDialog(t, 'Escape посеред перетягування');
    eq(await order(t), now, 'Escape скасовує перетягування');
    eq(await toastText(t), 'Перетягування скасовано.', 'повідомлення про скасування');
    eq(await editMode(t), 1, 'після скасування конструктор лишається');
    await dropToast(t);
    await mouseDrag(t, await centerOf(fk(t, `drag:${now[0]}`)), { x: 6, y: 6 });
    eq(await order(t), now, 'відпущений поза сіткою модуль на місці');
    eq(await toastText(t), 'Модуль залишився на місці: його відпущено поза сіткою.', 'повідомлення про відпускання поза сіткою');
    await dropToast(t);
  });

  await step(t, 'конструктор: вікно перетнуло 1180 px посеред перетягування — шторка й затемнення не закривають сітку, на широкому каталог видно', async () => {
    const now = await order(t);
    const m = page.mouse;
    eq(await page.locator('.eb-layout[data-dock="open"]').count(), 1, 'каталог поруч відкритий');
    await alignTo(t, fk(t, `drag:${now[1]}`), 160);
    const p = await centerOf(fk(t, `drag:${now[1]}`));
    await m.move(p.x, p.y);
    await m.down();
    await m.move(p.x + 20, p.y + 30, { steps: 4 });
    await m.move(p.x + 40, p.y + 60, { steps: 6 });
    await page.waitForTimeout(200);
    eq((await dragFacts(t)).ghost, 1, 'модуль піднято');
    await page.setViewportSize({ width: 1024, height: t.vp.height });
    await page.waitForTimeout(300);
    eq(await layerFacts(t), { dock: 'hidden', scrim: 'hidden' }, 'на вузькому шторка каталогу й затемнення сховані, поки модуль несуть');
    const over = await centerOf(card(t, now[3]));
    await m.move(over.x, over.y, { steps: 6 });
    await page.waitForTimeout(400);
    eq((await dragFacts(t)).drop.length, 1, 'над сіткою — заглушка «Модуль стане тут»');
    await page.setViewportSize(t.vp);
    await page.waitForTimeout(300);
    eq(await layerFacts(t), { dock: 'visible', scrim: 'none' }, 'знову широко: каталог поруч видно, затемнення немає');
    await page.keyboard.press('Escape');
    await m.up();
    await toTop(t);
    eq(await order(t), now, 'Escape скасовує перетягування');
    eq(await layerFacts(t), { dock: 'visible', scrim: 'none' }, 'після скасування каталог поруч');
    await dropToast(t);
  });

  await step(t, 'конструктор: модуль з каталогу перетягуванням — за картку мишею, на місце серед модулів', async () => {
    const start = await order(t);
    const kpi = page.locator('.eb-dock .eb-cat-card[draggable="true"][data-module^="kpi-"]');
    const entry = (await kpi.count()) ? kpi.first() : page.locator('.eb-dock .eb-cat-card[draggable="true"]').first();
    const moduleId = await entry.getAttribute('data-module');
    const had = await idsOf(t, moduleId);
    // Ліва чверть першої картки посередині висоти: тут низька заглушка лишала під вказівником порожнечу (рев'ю P5).
    await alignTo(t, card(t, start[0]), 220);
    await centerInScroller(entry);
    const from = await pointIn(t, entry.locator('.eb-cat-prev'));
    const to = await pointIn(t, card(t, start[0]), 0.25, 0.5);
    await mouseDrag(t, from, to, async () => {
      const f = await dragFacts(t);
      eq([f.ghost, f.drop.length, f.dragging.length], [1, 1, 0], 'з каталогу: привид і заглушка, картки на сітці не ховаються');
      eq(await dropHolds(t, 'з каталогу'), 0, 'заглушка — на першому місці');
    });
    const added = (await idsOf(t, moduleId)).filter(id => !had.includes(id));
    eq(added.length, 1, `модуль ${moduleId} поставлено`);
    eq(await order(t), movedTo([...start, added[0]], added[0], 0), 'модуль з каталогу став на перше місце');
    eq(await focusKey(t), `drag:${added[0]}`, 'фокус на «⠿» нового модуля');
    has(await toastText(t), 'поставлено на дашборд.', 'повідомлення про поставлений модуль');
    await dropToast(t);
  });

  await step(t, '«Прийняти зміни?»: Escape і «Редагувати далі» лишають у конструкторі; «Не приймати» повертає все', async () => {
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'stay', { shots: true });
    eq(await editMode(t), 1, '«Редагувати далі» — конструктор лишається');
    eq(await focusKey(t), 'edit-done', 'фокус повернувся на «Завершити»');
    await hitFk(t, 'edit-done');
    await until(t, () => Boolean(document.querySelector('.eb-dialog')), null, '«Прийняти зміни?» вдруге');
    await page.keyboard.press('Escape');
    await noDialog(t, 'Escape у діалозі');
    eq(await editMode(t), 1, 'Escape у діалозі = «Редагувати далі»');
    eq(await focusKey(t), 'edit-done', 'фокус повернувся на «Завершити» після Escape');
    // Escape на верхньому рівні (фокус на «⠿») теж питає.
    await fk(t, 'drag:i1').focus();
    await leaveWith(t, () => page.keyboard.press('Escape'), 'discard');
    eq(await editMode(t), 0, '«Не приймати» вимикає конструктор');
    eq(await layoutSig(t), before, '«Не приймати» повертає розклад, який був до конструктора');
    eq(await liveText(t), DISCARDED, 'живий регіон: зміни не прийнято');
    eq(await focusKey(t), 'edit-toggle', 'фокус на «Конструктор»');
  });

  await step(t, 'конструктор: зміни до «Прийняти» не записуються; вкладка й «← Розділи» питають', async () => {
    await enterEdit(t);
    await leaveClean(t);
    await enterEdit(t);
    const start = await order(t);
    await hitFk(t, `right:${start[0]}`);
    await page.waitForTimeout(700);
    await page.reload();
    await ready(t, start.length);
    eq(await editMode(t), 0, 'після перезавантаження конструктор вимкнено');
    eq(await layoutSig(t), before, 'неприйняті зміни не записано: розклад із даних профілю — як до конструктора');
    await enterEdit(t);
    await hitFk(t, `right:${start[0]}`);
    await leaveWith(t, () => page.locator('#ws-tables-tab-people').click(), 'stay');
    eq(await page.locator('#ws-tables-tab-dash').getAttribute('aria-selected'), 'true', '«Редагувати далі» лишає вкладку «Дашборд»');
    await leaveWith(t, () => page.locator('.eb-back').click(), 'stay');
    eq(await editMode(t), 1, '«← Розділи» і «Редагувати далі» — конструктор лишається');
    await leaveWith(t, () => page.locator('#ws-tables-tab-people').click(), 'accept');
    await until(t, () => document.querySelector('#ws-tables-tab-people')?.getAttribute('aria-selected') === 'true', null, '«Прийняти» — і вкладка змінилася');
    await page.locator('#ws-tables-tab-dash').click();
    await ready(t, start.length);
    eq(await order(t), movedTo(start, start[0], 1), 'прийнятий порядок на дашборді');
    before = await reloadKeeps(t);
  });

  await step(t, '«Повернути типовий дашборд»: питає; повертає; «Не приймати» відновлює', async () => {
    await enterEdit(t);
    await hitFk(t, 'edit-reset');
    await until(t, () => Boolean(document.querySelector('.eb-dialog')), null, 'питання про типовий розклад');
    const d = await dlg(t);
    eq([d.title, d.text], [RESET_TITLE, RESET_TEXT], 'питання про типовий розклад: тексти');
    eq(d.buttons, ['reset-cancel:Скасувати', 'reset-ok:Повернути'], 'кнопки питання');
    eq(await focusKey(t), 'reset-cancel', 'фокус на «Скасувати»');
    await shot(t, 'reset-dialog');
    await page.keyboard.press('Escape');
    await noDialog(t, 'Escape у питанні');
    eq(await focusKey(t), 'edit-reset', 'фокус повернувся на кнопку');
    eq(await layoutSig(t), before, 'Escape нічого не змінив');
    await hitFk(t, 'edit-reset');
    await until(t, () => Boolean(document.querySelector('.eb-dialog')), null, 'питання вдруге');
    await hitFk(t, 'reset-ok');
    eq(await order(t), DEFAULT_ORDER, 'типовий порядок');
    eq(await modules(t), DEFAULT_MODULES, 'типові модулі');
    eq(await liveText(t), RESET_DONE, 'живий регіон: повернуто типовий розклад');
    eq(await focusKey(t), 'edit-reset', 'фокус на «Повернути типовий дашборд»');
    eq(await editMode(t), 1, 'конструктор лишається');
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard');
    eq(await layoutSig(t), before, '«Не приймати» скасовує «Повернути типовий дашборд»');
    await noSideScroll(t, 'після конструктора');
    eq((await mockInfo(t)).unknown, [], 'команди, яких макет не знає');
  });
  await personalEdit(t, { shots: true, accept: true });
  await carouselEdit(t, { shots: true });
  await shellClose(t);
}

/** Короткий обхід конструктора на вужчих екранах: каталог шторкою, дотик на телефоні. */
async function constructorShort(t) {
  const { page } = t;
  let before = null;
  await step(t, 'конструктор: режим, «←» «→», стрілки, «Завершити» без змін', async () => {
    before = await layoutSig(t);
    await enterEdit(t);
    eq(await page.locator('.eb-layout[data-dock="open"]').count(), 0, 'на вузькому екрані каталог сам не відкривається');
    eq(await page.locator('.eb-edit-bar button').evaluateAll(list => list.map(n => n.getAttribute('data-fk'))),
      ['edit-catalog', 'edit-reset', 'edit-done'], 'кнопки смуги конструктора');
    await shot(t, 'constructor');
    await noSideScroll(t, 'конструктор');
    const start = await order(t);
    await hitFk(t, `right:${start[0]}`);
    eq(await order(t), movedTo(start, start[0], 1), '«→»');
    await fk(t, `drag:${start[0]}`).focus();
    await page.keyboard.press('ArrowLeft');
    eq(await order(t), start, 'стрілка ліворуч на «⠿»');
    // Крок з клавіатури, що виносить картку за край вікна, прокручує до неї: «⠿» з фокусом видно, не під краєм і не під шапкою.
    const steps = phone(t) ? 3 : 6;
    await toTop(t);
    await fk(t, `drag:${start[0]}`).focus();
    for (let i = 1; i <= steps; i += 1) {
      await page.keyboard.press('ArrowDown');
      await rest(t);
      eq(await focusKey(t), `drag:${start[0]}`, `фокус на «⠿» після кроку вниз ${i}`);
      ok(await focusSeen(t), `після кроку вниз ${i} «⠿» з фокусом видно у вікні`);
    }
    eq((await order(t)).indexOf(start[0]), steps, `${steps} кроки вниз`);
    for (let i = 1; i <= steps; i += 1) {
      await page.keyboard.press('ArrowUp');
      await rest(t);
      ok(await focusSeen(t), `після кроку вгору ${i} «⠿» з фокусом видно у вікні`);
    }
    eq(await order(t), start, 'стільки ж кроків угору — назад');
    await leaveClean(t);
  });
  await step(t, `конструктор: перетягування ${phone(t) ? 'пальцем' : 'мишею'} і з каталогу-шторки`, async () => {
    await enterEdit(t);
    const start = await order(t);
    const carry = phone(t) ? touchDrag : mouseDrag;
    // На телефоні модулі в один стовпець: несемо другий за третій (вертикальне правило для широких карток).
    const target = phone(t) ? start[2] : start[3];
    await alignTo(t, fk(t, `drag:${start[1]}`), 110);
    const from = await pointIn(t, fk(t, `drag:${start[1]}`));
    const to = await pointIn(t, card(t, target), phone(t) ? 0.7 : 0.85, 0.3);
    await carry(t, from, to, async () => {
      const f = await dragFacts(t);
      eq([f.ghost, f.drop.length, f.dragging], [1, 1, [start[1]]], 'привид, заглушка, позначена картка');
    });
    eq(await order(t), movedTo(start, start[1], phone(t) ? 2 : 3), 'модуль на новому місці');
    eq(await focusKey(t), `drag:${start[1]}`, 'фокус на «⠿» перенесеного модуля');
    await hitFk(t, 'edit-catalog');
    await until(t, () => Boolean(document.querySelector('.eb-layout[data-dock="open"] .eb-cat-card')), null, 'каталог-шторка');
    const grip = page.locator('.eb-dock [data-fk^="cat-drag:"]').first();
    const moduleId = (await grip.getAttribute('data-fk')).slice('cat-drag:'.length);
    const had = await idsOf(t, moduleId);
    const now = await order(t);
    await centerInScroller(grip.locator('xpath=ancestor::article[1]'));
    await centerCard(t, now[2]);
    const p = await pointIn(t, grip);
    const behind = await pointIn(t, card(t, now[2]), 0.3, 0.5);
    await carry(t, p, behind, async () => {
      eq(await page.evaluate(() => getComputedStyle(document.querySelector('.eb-dock')).visibility), 'hidden', 'шторка відходить, поки модуль несуть');
      await dropHolds(t, 'з шторки каталогу');
    });
    const added = (await idsOf(t, moduleId)).filter(id => !had.includes(id));
    eq(added.length, 1, `модуль ${moduleId} поставлено з шторки`);
    eq((await order(t)).filter(id => id !== added[0]), now, 'інші модулі на місцях');
    eq(await page.locator('.eb-layout[data-dock="open"]').count(), 0, 'шторка закрилася');
    eq(await focusKey(t), `drag:${added[0]}`, 'фокус на «⠿» нового модуля');
    await dropToast(t);
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard', { shots: true });
    eq(await layoutSig(t), before, '«Не приймати» повертає розклад');
    eq(await editMode(t), 0, 'конструктор вимкнено');
    await noSideScroll(t, 'після конструктора');
  });
  await personalEdit(t, { shots: true });
  await carouselEdit(t, { shots: true });
}

/** Під «зменшити рух»: конструктор без анімацій, вихід «Прийняти». */
async function constructorReduced(t) {
  const { page } = t;
  await step(t, 'конструктор під «зменшити рух»: без анімацій; «Прийняти» записує', async () => {
    await enterEdit(t);
    const start = await order(t);
    await hitFk(t, `right:${start[0]}`);
    const p = await centerOf(fk(t, `drag:${start[2]}`));
    const m = page.mouse;
    await m.move(p.x, p.y);
    await m.down();
    await m.move(p.x + 40, p.y + 30, { steps: 6 });
    const running = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').map(a => a.animationName || a.constructor.name));
    eq(running, [], 'анімації під час перетягування під «зменшити рух»');
    eq(await page.evaluate(() => getComputedStyle(document.querySelector('.eb-ghost')).transitionDuration), '0s', 'привид без переходів');
    await page.keyboard.press('Escape');
    await m.up();
    await dropToast(t);
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'accept');
    eq(await liveText(t), ACCEPTED, 'живий регіон: зміни прийнято');
    eq(await order(t), movedTo(start, start[0], 1), 'прийнятий порядок');
    await reloadKeeps(t);
  });
}

/* ------------------------------------------------------------------ персоналізація й карусель на картці (P5) */

/** Поставити модуль із каталогу «Поставити» (на вузькому екрані — з шторки, яку потім закрити Escape). → id нового модуля. */
async function placeFromCatalog(t, moduleId) {
  const had = await idsOf(t, moduleId);
  if (!(await t.page.locator('.eb-layout[data-dock="open"]').count())) {
    await hitFk(t, 'edit-catalog');
    await until(t, () => Boolean(document.querySelector('.eb-layout[data-dock="open"] .eb-cat-card')), null, 'каталог відкрився');
  }
  await hitFk(t, `cat-place:${moduleId}`);
  const added = (await idsOf(t, moduleId)).filter(id => !had.includes(id));
  eq(added.length, 1, `модуль ${moduleId} поставлено з каталогу`);
  await dropToast(t);
  if (narrow(t)) {
    await t.page.keyboard.press('Escape');
    eq(await t.page.locator('.eb-layout[data-dock="open"]').count(), 0, 'Escape закриває шторку каталогу');
  }
  return added[0];
}
const bannerHead = (t, id) => card(t, id).locator('.ebc-banner-heading').textContent();
const bannerNum = (t, id) => card(t, id).locator('.ebc-banner-num strong').textContent();
/** Поля персоналізації на картці: група, ключі, підписи, число (readOnly, aria-readonly, підказка). */
const personalForm = (t, id) => card(t, id).evaluate(c => {
  const box = c.querySelector(':scope > .eb-personal');
  if (!box) return null;
  const num = box.querySelector('[data-fk^="number:"]');
  return {
    group: `${box.getAttribute('role')}|${box.getAttribute('aria-label')}`,
    keys: [...box.querySelectorAll('[data-fk]')].map(n => n.getAttribute('data-fk')),
    labels: [...box.querySelectorAll('.eb-field > span')].map(n => n.textContent),
    number: num ? [num.readOnly, num.getAttribute('aria-readonly'), document.getElementById(num.getAttribute('aria-describedby'))?.textContent ?? ''] : null,
  };
});
async function scrollToIn(t, locator) {
  await locator.evaluate(n => n.scrollIntoView({ block: 'center' }));
  await rest(t);
}

/** Банер, напис і картка із зображенням редагуються на картці; число банера — лише з даних. */
async function personalEdit(t, { shots = false, accept = false } = {}) {
  const { page } = t;
  await step(t, 'персоналізація на картці: заголовок і текст, «Показник», число не вписати, зображення; «Не приймати» повертає', async () => {
    const before = await layoutSig(t);
    await enterEdit(t);
    const banner = await placeFromCatalog(t, 'p-banner');
    const text = await placeFromCatalog(t, 'p-text');
    const image = await placeFromCatalog(t, 'p-image');
    const b = await personalForm(t, banner);
    eq(b.keys, [`heading:${banner}`, `text:${banner}`, `source:${banner}`, `number:${banner}`], 'поля банера по порядку');
    eq(b.labels, ['Заголовок', 'Текст', 'Показник', 'Число'], 'підписи полів банера');
    eq(b.group, 'group|Налаштування модуля «Банер із показником»', 'група полів банера для читача екрана');
    eq(b.number, [true, 'true', BANNER_NUMBER], '«Число» лише для читання, з підказкою');
    const p = await personalForm(t, text);
    eq([p.keys, p.labels, p.number], [[`heading:${text}`, `text:${text}`], ['Заголовок', 'Текст'], null], 'поля напису');
    const i = await personalForm(t, image);
    eq([i.keys, i.labels], [[`art:${image}:contour`, `art:${image}:grid`, `art:${image}:bars`, `caption:${image}`], ['Підпис']], 'поля зображення');
    // Число банера не вписати: поле лише для читання, на картці те саме число з даних.
    await scrollToIn(t, fk(t, `number:${banner}`));
    const num0 = await fk(t, `number:${banner}`).inputValue();
    ok(num0.length > 0, 'у полі «Число» число з даних');
    eq(num0, await bannerNum(t, banner), '«Число» = число на картці');
    await fk(t, `number:${banner}`).click();
    await page.keyboard.type('12345');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Delete');
    eq(await fk(t, `number:${banner}`).inputValue(), num0, 'число банера не вписати з клавіатури');
    eq(await bannerNum(t, banner), num0, 'число на картці не змінилося');
    // Заголовок і текст — одразу на картці; курсор лишається в полі.
    await fk(t, `heading:${banner}`).click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Синтетичний банер');
    eq(await focusKey(t), `heading:${banner}`, 'фокус лишається в полі, поки друкуємо');
    eq(await bannerHead(t, banner), 'Синтетичний банер', 'заголовок банера оновлюється, поки друкуємо');
    await fk(t, `text:${banner}`).fill('Пояснення до синтетичного дашборда.');
    eq(await card(t, banner).locator('.ebc-banner-text').textContent(), 'Пояснення до синтетичного дашборда.', 'текст банера');
    // «Показник»: недоступний видно, але не обрати; інший доступний — число з нього, свій заголовок лишається.
    const opts = await fk(t, `source:${banner}`).evaluate(sel => [...sel.options].map(o => ({ value: o.value, text: o.textContent, off: o.disabled, on: o.selected })));
    ok(opts.length > 2, `у «Показник» замало пунктів: ${opts.length}`);
    eq(opts.filter(o => o.off).map(o => o.text.endsWith(NOT_HERE)), opts.filter(o => o.off).map(() => true), 'недоступний показник підписано');
    const other = opts.find(o => !o.off && !o.on);
    ok(other, 'у «Показник» є інший доступний показник');
    await fk(t, `source:${banner}`).selectOption(other.value);
    await page.waitForTimeout(80);
    eq(await fk(t, `source:${banner}`).inputValue(), other.value, 'обрано інший показник');
    eq(await focusKey(t), `source:${banner}`, 'фокус лишився на «Показник»');
    eq(await fk(t, `number:${banner}`).inputValue(), await bannerNum(t, banner), 'після зміни показника «Число» = число на картці');
    eq(await bannerHead(t, banner), 'Синтетичний банер', 'свій заголовок лишається після зміни показника');
    // Напис.
    await fk(t, `heading:${text}`).fill('Синтетичний напис');
    eq(await bannerHead(t, text), 'Синтетичний напис', 'заголовок напису');
    // Зображення: три вбудовані малюнки й підпис.
    eq(await fk(t, `art:${image}:contour`).getAttribute('aria-pressed'), 'true', 'типово — «Горизонталі»');
    await hitFk(t, `art:${image}:bars`);
    eq([await fk(t, `art:${image}:bars`).getAttribute('aria-pressed'), await fk(t, `art:${image}:contour`).getAttribute('aria-pressed')], ['true', 'false'], 'обрано «Навскісні смуги»');
    eq(await card(t, image).locator('.ebc-image').getAttribute('data-art'), 'bars', 'на картці інший малюнок');
    eq(await focusKey(t), `art:${image}:bars`, 'фокус лишився на кнопці малюнка');
    await fk(t, `caption:${image}`).fill('Синтетичний підпис');
    eq(await card(t, image).locator('.ebc-image figcaption').textContent(), 'Синтетичний підпис', 'підпис під малюнком');
    if (shots) { await scrollToIn(t, card(t, banner)); await shot(t, 'personal'); }
    await privacy(t, 'персоналізація на картці');
    await noSideScroll(t, 'персоналізація на картці');
    // Правки — частина змін конструктора: «Не приймати» повертає розклад без нових модулів і правок.
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard');
    eq(await layoutSig(t), before, '«Не приймати» прибирає поставлені модулі разом із правками');
  });
  if (!accept) return;
  await step(t, 'персоналізація: «Прийняти» записує правку; перезавантаження показує її з даних профілю', async () => {
    await enterEdit(t);
    const banner = await placeFromCatalog(t, 'p-banner');
    await fk(t, `heading:${banner}`).fill('Прийнятий банер');
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'accept');
    eq(await bannerHead(t, banner), 'Прийнятий банер', 'після «Прийняти» заголовок на картці');
    eq(await card(t, banner).locator('.eb-personal').count(), 0, 'поза конструктором полів на картці немає');
    await reloadKeeps(t);
    eq(await bannerHead(t, banner), 'Прийнятий банер', 'після перезавантаження заголовок із даних профілю');
    await enterEdit(t);
    await menuPick(t, banner, 'remove');
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'accept');
    eq((await idsOf(t, 'p-banner')).length, 0, 'банер прибрано');
  });
}

const slideNames = (t, id) => card(t, id).locator(':scope > .eb-slides .eb-slide-name').evaluateAll(list => list.map(n => n.textContent.replace(/^\d+\. /u, '')));
const dotNames = (t, id) => t.page.locator(`#eb-grid [data-fk^="cdot:${id}:"]`).evaluateAll(list => list.map(n => n.getAttribute('aria-label').replace(/^Слайд \d+: /u, '')));

/** Слайди каруселі на картці в конструкторі: «↑» «↓», стрілки на кнопках рядка, «✕», «Додати»; меню «⋯». */
async function carouselEdit(t, { shots = false } = {}) {
  const { page } = t;
  await step(t, 'карусель у конструкторі: «↑» «↓», стрілки, «✕», «Додати», меню «⋯»; живий регіон; «Не приймати» повертає', async () => {
    const c = (await idsOf(t, 'p-carousel'))[0];
    ok(c, 'на дашборді є карусель');
    const start = await dotNames(t, c);
    eq(start.length, 3, 'у типовій каруселі три слайди');
    await enterEdit(t);
    await scrollToIn(t, card(t, c).locator('.eb-slides'));
    eq(await slideNames(t, c), start, 'список слайдів на картці — як у каруселі');
    const rows = await card(t, c).locator('.eb-slides li').evaluateAll(list => list.map(li => [...li.querySelectorAll('button')]
      .map(b => `${b.textContent}|${b.getAttribute('aria-label')?.split(':')[0]}|${document.getElementById(b.getAttribute('aria-describedby'))?.textContent ?? ''}`)));
    eq(rows[0], ['↑|Вище|Стрілки вгору і вниз на кнопках рядка переставляють модуль.', '↓|Нижче|Стрілки вгору і вниз на кнопках рядка переставляють модуль.',
      '✕|Прибрати з каруселі|Стрілки вгору і вниз на кнопках рядка переставляють модуль.'], 'кнопки рядка, їхні назви й підказка про стрілки');
    await hitFk(t, `cs:down:${c}:0`);
    eq(await slideNames(t, c), [start[1], start[0], start[2]], '«↓» — слайд нижче');
    eq(await dotNames(t, c), [start[1], start[0], start[2]], 'карусель гортає в новому порядку');
    eq(await focusKey(t), `cs:down:${c}:1`, 'фокус на «↓» слайда, що переїхав');
    eq(await liveText(t), `Модуль «${start[0]}» тепер 2-й з 3 у каруселі.`, 'живий регіон каже нове місце');
    await page.keyboard.press('ArrowUp');
    eq(await slideNames(t, c), start, 'стрілка вгору на кнопці рядка — назад');
    eq(await focusKey(t), `cs:down:${c}:0`, 'фокус лишився на «↓» того самого слайда');
    await page.keyboard.press('ArrowUp');
    eq(await slideNames(t, c), start, 'перший слайд вище не йде');
    eq(await toastText(t), 'Модуль уже перший у каруселі.', 'повідомлення на верхньому краю');
    await dropToast(t);
    await hitFk(t, `cs:up:${c}:2`);
    eq(await slideNames(t, c), [start[0], start[2], start[1]], '«↑» — слайд вище');
    eq(await focusKey(t), `cs:up:${c}:1`, 'фокус на «↑» слайда, що переїхав');
    await fk(t, `cs:${c}:1`).focus();
    await page.keyboard.press('ArrowDown');
    eq(await slideNames(t, c), start, 'стрілка вниз на «✕» — слайд нижче');
    eq(await focusKey(t), `cs:${c}:2`, 'фокус на «✕» слайда, що переїхав');
    await page.keyboard.press('ArrowDown');
    eq(await toastText(t), 'Модуль уже останній у каруселі.', 'повідомлення на нижньому краю');
    await dropToast(t);
    // «✕» прибирає; фокус — на «✕» сусіднього рядка.
    await hitFk(t, `cs:${c}:2`);
    eq(await slideNames(t, c), start.slice(0, 2), '«✕» прибирає слайд');
    eq(await liveText(t), `Модуль «${start[2]}» прибрано з каруселі.`, 'живий регіон: прибрано');
    eq(await focusKey(t), `cs:${c}:1`, 'фокус на «✕» сусіднього слайда');
    // «Додати»: модуль каталогу й модуль з дашборда; уже додане не пропонується.
    const pick = fk(t, `cs-pick:${c}`);
    eq(await pick.evaluate(sel => [...sel.querySelectorAll('optgroup')].map(g => g.label)), ['На дашборді', 'З каталогу'], 'групи «Модуль для каруселі»');
    const fromCat = await pick.evaluate(sel => [...sel.querySelectorAll('optgroup')[1].children].map(o => [o.value, o.textContent]));
    eq([start[0], start[1]].filter(title => fromCat.some(([, label]) => label === title)), [], 'те, що вже в каруселі, не пропонується');
    const back = fromCat.find(([, label]) => label === start[2]);
    ok(back, 'прибраний слайд знову можна додати');
    await hitFk(t, `cs-add:${c}`);
    eq(await slideNames(t, c), start.slice(0, 2), '«Додати» без вибору нічого не додає');
    eq(await focusKey(t), `cs-pick:${c}`, '«Додати» без вибору веде до списку');
    await pick.selectOption(back[0]);
    await hitFk(t, `cs-add:${c}`);
    eq(await slideNames(t, c), start, '«Додати» ставить модуль у кінець каруселі');
    eq(await liveText(t), `Модуль «${start[2]}» додано до каруселі.`, 'живий регіон: додано');
    eq(await focusKey(t), `cs-pick:${c}`, 'фокус на списку модулів');
    const inst = await pick.evaluate(sel => { const o = sel.querySelector('optgroup option'); return o ? [o.value, o.textContent] : null; });
    ok(inst, 'у «На дашборді» є модуль');
    await pick.selectOption(inst[0]);
    await hitFk(t, `cs-add:${c}`);
    eq(await slideNames(t, c), [...start, inst[1]], 'модуль з дашборда додано до каруселі');
    eq(await dotNames(t, c), [...start, inst[1]], 'у каруселі чотири слайди');
    // Меню «⋯»: той самий список з «↑» «↓» «✕»; стрілки там ходять пунктами.
    await menuOpen(t, c);
    eq(await page.locator(`.eb-menu [data-fk^="m:${c}:slide:"]`).evaluateAll(list => list.slice(0, 3).map(n => n.getAttribute('data-fk'))),
      [`m:${c}:slide:up:${c}:0`, `m:${c}:slide:down:${c}:0`, `m:${c}:slide:${c}:0`], 'у меню в рядку слайда «↑» «↓» «✕»');
    await fk(t, `m:${c}:slide:down:${c}:0`).click();
    eq(await slideNames(t, c), [start[1], start[0], start[2], inst[1]], '«↓» у меню переставляє');
    eq(await focusKey(t), `m:${c}:slide:down:${c}:1`, 'фокус у меню на «↓» слайда, що переїхав');
    await page.keyboard.press('ArrowDown');
    eq(await slideNames(t, c), [start[1], start[0], start[2], inst[1]], 'у меню стрілка вниз не переставляє');
    eq(await focusKey(t), `m:${c}:slide:${c}:1`, 'у меню стрілка вниз веде до наступного пункту');
    await closeMenu(t);
    if (shots) { await scrollToIn(t, card(t, c).locator('.eb-slides')); await shot(t, 'carousel-edit'); }
    await noSideScroll(t, 'редактор каруселі');
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard');
    eq(await dotNames(t, c), start, '«Не приймати» повертає слайди каруселі');
  });
}

/* ------------------------------------------------------------------ закриття easyBASE в оболонці (P5) */

/** Сторінка оболонки (workspace/index.html) з easyBASE у фреймі; `ft` — той самий обхід, але у фреймі. */
async function shellOpen(t) {
  const { page } = t;
  await page.locator('.ws-card[data-app="easybase"]').click();
  await until(t, () => document.getElementById('ws-app')?.hidden === false, null, 'easyBASE відкрито в оболонці');
  let frame = null;
  const end = Date.now() + 30000;
  while (!frame) {
    frame = page.frames().find(f => /\/workspace\/app\.html\?app=easybase/u.test(f.url())) ?? null;
    if (!frame && Date.now() > end) throw new Error('не дочекався фрейма easyBASE');
    if (!frame) await page.waitForTimeout(60);
  }
  const ft = { ...t, page: frame };
  await ready(ft);
  return ft;
}
async function shellAsk(t) {
  await t.page.evaluate(() => {
    window.__ebClosed = 'pending';
    window.EW_WORKSPACE.requestClose().then(value => { window.__ebClosed = value; });
  });
}
const shellClosed = t => t.page.evaluate(() => window.__ebClosed);

async function shellClose(t) {
  const { page } = t;
  await step(t, 'оболонка: закрити easyBASE з неприйнятими змінами — одне питання «Прийняти зміни?» у сторінці; «← Розділи» теж', async () => {
    await page.goto(new URL('workspace/index.html', BASE).href);
    let ft = await shellOpen(t);
    const start = await order(ft);
    // Без змін оболонка закриває одразу.
    await shellAsk(t);
    await until(t, () => window.__ebClosed === true, null, 'без змін easyBASE закривається одразу');
    eq(await page.locator('#ws-app').isHidden(), true, 'без змін — закрито без питань');
    ft = await shellOpen(t);
    await hitFk(ft, 'edit-toggle');
    await until(ft, () => Boolean(document.querySelector('.ws-easybase[data-mode="edit"]')), null, 'конструктор у фреймі');
    await hitFk(ft, `right:${start[0]}`);
    await shellAsk(t);
    await until(ft, () => Boolean(document.querySelector('.eb-dialog')), null, '«Прийняти зміни?» у сторінці easyBASE');
    const d = await dlg(ft);
    eq([d.title, d.text, d.buttons], [LEAVE_TITLE, leaveText(false), LEAVE_BUTTONS], 'питання оболонки — той самий діалог easyBASE');
    eq(await page.locator('#ws-confirm').isHidden(), true, 'смуга оболонки «Є незбережені зміни.» не питає вдруге');
    eq(await focusKey(ft), 'leave-accept', 'фокус у діалозі на «Прийняти»');
    eq(await page.evaluate(() => document.activeElement?.id), 'ws-frame', 'фокус оболонки — у фреймі easyBASE');
    await shot(t, 'shell-leave-dialog');
    await hitFk(ft, 'leave-stay');
    await until(t, () => window.__ebClosed === false, null, '«Редагувати далі» — easyBASE лишається');
    eq(await page.locator('#ws-app').isVisible(), true, 'easyBASE відкритий');
    eq(await editMode(ft), 1, 'конструктор лишається');
    // Фокус повертається на кнопку, з якої питали (у сторінці easyBASE), а не на контейнер #ws-container.
    await ft.page.waitForTimeout(120);
    eq(await focusKey(ft), `right:${start[0]}`, '«Редагувати далі» — фокус знову на «→», з якої питали');
    eq(await ft.page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName), 'BUTTON', 'фокус не на контейнері сторінки');
    eq(await page.evaluate(() => document.activeElement?.id), 'ws-frame', 'фокус оболонки — у фреймі easyBASE');
    await shellAsk(t);
    await until(ft, () => Boolean(document.querySelector('.eb-dialog')), null, 'питання вдруге');
    await page.keyboard.press('Escape');
    await until(t, () => window.__ebClosed === false, null, 'Escape у питанні = «Редагувати далі»');
    eq(await page.locator('#ws-app').isVisible(), true, 'після Escape easyBASE відкритий');
    await ft.page.waitForTimeout(120);
    eq(await focusKey(ft), `right:${start[0]}`, 'Escape — фокус знову на «→», з якої питали');
    eq(await page.evaluate(() => document.activeElement?.id), 'ws-frame', 'після Escape фокус оболонки — у фреймі easyBASE');
    // Клавіатура далі працює в easyBASE: «→» з клавіатури пересуває модуль.
    await page.keyboard.press('Enter');
    eq(await order(ft), movedTo(start, start[0], 2), 'Enter на «→» після Escape пересуває модуль ще на місце');
    await shellAsk(t);
    await until(ft, () => Boolean(document.querySelector('.eb-dialog')), null, 'питання втретє');
    await hitFk(ft, 'leave-discard');
    await until(t, () => window.__ebClosed === true, null, '«Не приймати» — easyBASE закрито');
    eq([await page.locator('#ws-app').isHidden(), await page.locator('#ws-home').isVisible()], [true, true], 'оболонка повернулася до розділів');
    eq(await page.evaluate(() => document.activeElement?.getAttribute('data-app')), 'easybase', 'фокус на картці easyBASE');
    // «← Розділи» у самому easyBASE: те саме одне питання; «Прийняти» записує й закриває.
    ft = await shellOpen(t);
    eq(await order(ft), start, '«Не приймати» не записав зміну');
    await hitFk(ft, 'edit-toggle');
    await until(ft, () => Boolean(document.querySelector('.ws-easybase[data-mode="edit"]')), null, 'конструктор у фреймі вдруге');
    await hitFk(ft, `right:${start[0]}`);
    await ft.page.locator('.eb-back').click();
    await until(ft, () => Boolean(document.querySelector('.eb-dialog')), null, '«← Розділи» питає «Прийняти зміни?»');
    eq(await page.locator('#ws-confirm').isHidden(), true, 'смуга оболонки не питає');
    await hitFk(ft, 'leave-accept');
    await until(t, () => document.getElementById('ws-app')?.hidden === true, null, '«Прийняти» — easyBASE закрито');
    ft = await shellOpen(t);
    eq(await order(ft), movedTo(start, start[0], 1), 'прийнятий порядок записано');
    await hitFk(ft, 'edit-toggle');
    await hitFk(ft, `left:${start[0]}`);
    await hitFk(ft, 'edit-done');
    await until(ft, () => Boolean(document.querySelector('.eb-dialog')), null, '«Прийняти зміни?» при поверненні порядку');
    await hitFk(ft, 'leave-accept');
    eq(await order(ft), start, 'порядок повернуто');
    await shellAsk(t);
    await until(t, () => window.__ebClosed === true, null, 'після «Прийняти» оболонка закриває без питань');
    await open(t);
    await ready(t, start.length);
  });
}

/* ------------------------------------------------------------------ повний обхід (широкий екран) */

async function fullWalk(t) {
  const { page } = t;

  await step(t, 'старт: 20 модулів, вкладки, шапка, примітка, без бічної прокрутки', async () => {
    await start(t);
    await shot(t, '01-dashboard');
    for (const [i, y] of [[2, 860], [3, 1720], [4, 2580]].entries()) {
      await page.evaluate(top => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, top), y[1]);
      await shot(t, `0${i + 2}-dashboard-lower`);
    }
    await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
  });

  await step(t, 'спільний період: чотири періоди й обраний діапазон', () => periods(t, { shots: true }));
  await step(t, '«Весь доступний період»: дата 2016 року не врахована — примітка, «Показати» з клавіатури, перелік', () => outliers(t, { shots: true }));

  await step(t, 'свій період модуля в меню «⋯»', async () => {
    eq(await card(t, 'i11').locator('.eb-badge--ownperiod').count(), 0, 'на старті «Динаміка ПММ» без свого періоду');
    await menuPick(t, 'i11', 'per:own');
    await until(t, () => Boolean(document.querySelector('[data-fk="m:i11:pmode:week"]')), null, 'режими свого періоду');
    await fk(t, 'm:i11:pmode:week').click();
    eq(await fk(t, 'm:i11:pmode:week').getAttribute('aria-pressed'), 'true', 'свій період — тиждень');
    await shot(t, 'own-period-menu');
    await closeMenu(t);
    eq(await card(t, 'i11').locator('.eb-badge--ownperiod').count(), 1, 'картка каже «Свій період»');
    const own = await body(t, 'i11');
    await setPeriod(t, 'month');
    eq(await body(t, 'i11'), own, 'спільний період не змінює модуль зі своїм періодом');
    await scrollToCard(t, 'i11');
    await shot(t, 'own-period');
    await menuPick(t, 'i11', 'per:shared');
    await closeMenu(t);
    eq(await card(t, 'i11').locator('.eb-badge--ownperiod').count(), 0, 'знову спільний період');
    await setPeriod(t, 'all');
  });

  await step(t, 'фільтри кліком: два чипи, хрестик, «Скинути всі», живий регіон', () => twoChips(t, { shots: true }));

  await step(t, 'картка KPI веде на вкладку мишею й з клавіатури; «Готовність» нікуди не веде, і меню каже чому', () => kpiOpen(t));

  await step(t, '«Склад модуля»: вимкнути й увімкнути кільце частки з клавіатури; меню й фокус лишаються', () => partsToggle(t, { shots: true }));

  await step(t, 'підказка позначки: під мишею, на фокусі, стрілкою — за фокусом; ховається', () => chartTips(t, { shots: true }));

  await step(t, '«Розумний модуль» пояснює вибір показника; «Не приймати» прибирає його', () => smartExplains(t, { shots: true }));

  await step(t, 'меню «⋯»: клавіші, пастка Tab, Escape; розмір, вид, стиль, колір, фон', async () => {
    await menuKeys(t, 'i8', { shots: true });
    await menuOpen(t, 'i8');
    const size = await menuOther(t, 'm:i8:size:');
    ok(size, 'немає іншого розміру');
    await fk(t, size).click();
    eq(await card(t, 'i8').getAttribute('data-w'), size.split(':').pop(), 'розмір картки');
    const style = await menuOther(t, 'm:i8:style:');
    await fk(t, style).click();
    eq(await card(t, 'i8').getAttribute('data-style'), style.split(':').pop(), 'стиль картки');
    const accent = await menuOther(t, 'm:i8:accent:');
    await fk(t, accent).click();
    eq(await card(t, 'i8').getAttribute('data-accent'), accent.split(':').pop(), 'колір картки');
    const bg = await menuOther(t, 'm:i8:bg:');
    await fk(t, bg).click();
    eq(await card(t, 'i8').getAttribute('data-bg'), bg.split(':').pop(), 'фон картки');
    await closeMenu(t);
    // Перший модуль із кількома видами (кнопки виду на картці).
    const vid = await page.evaluate(() => [...document.querySelectorAll('#eb-grid > .eb-mod')]
      .find(n => n.querySelectorAll('[data-fk^="view:"]').length > 1)?.getAttribute('data-id') ?? null);
    ok(vid, 'на дашборді немає модуля з кількома видами');
    const before = await body(t, vid);
    await menuOpen(t, vid);
    const view = await menuOther(t, `m:${vid}:view:`);
    ok(view, `у меню модуля ${vid} немає іншого виду`);
    await fk(t, view).click();
    await closeMenu(t);
    ok((await body(t, vid)) !== before, 'вид модуля змінився');
    eq(await fk(t, `view:${vid}:${view.split(':').pop()}`).getAttribute('aria-pressed'), 'true', 'кнопка виду на картці');
    await noSideScroll(t, 'після меню');
  });

  await step(t, 'знак бригади: меню з клавіатури, Escape', () => emblemKeys(t));

  await step(t, '«Таблицею»: двійник графіка й назад', async () => {
    const id = (await fk(t, 'table:i11').count()) ? 'i11'
      : (await page.locator('#eb-grid [data-fk^="table:"]').first().getAttribute('data-fk')).slice('table:'.length);
    eq(await page.locator(`[data-chart="${id}"] table`).count(), 0, 'на старті графік, не таблиця');
    await hitFk(t, `table:${id}`);
    ok(await page.locator(`[data-chart="${id}"] table`).count() > 0, 'таблиця замість графіка');
    eq(await fk(t, `table:${id}`).getAttribute('aria-pressed'), 'true', '«Таблицею» натиснуто');
    await scrollToCard(t, id);
    await shot(t, 'table-twin');
    await privacy(t, '«Таблицею»');
    await hitFk(t, `table:${id}`);
    eq(await page.locator(`[data-chart="${id}"] table`).count(), 0, 'знову графік');
  });

  await step(t, 'копії модуля до межі; п’ята — відмова з точним текстом; копії прибрано', async () => {
    eq((await idsOf(t, 'staffing')).length, 1, 'одна «Укомплектованість» на старті');
    for (let n = 2; n <= 4; n += 1) {
      await menuPick(t, 'i8', 'copy');
      eq((await idsOf(t, 'staffing')).length, n, `копія ${n}`);
      has(await toastText(t), 'поставлено поруч.', 'повідомлення про копію');
    }
    await menuPick(t, 'i8', 'copy');
    eq((await idsOf(t, 'staffing')).length, 4, 'п’ята копія не поставилась');
    eq(await toastText(t), COPY_LIMIT_TEXT, 'текст межі копій');
    eq(await toastBad(t), true, 'межа копій — повідомлення-попередження');
    eq(await liveText(t), COPY_LIMIT_TEXT, 'межа копій дійшла до живого регіону');
    has(await card(t, 'i8').locator('.eb-badge--copies').textContent(), '4 з 4', 'картка каже «копій 4 з 4»');
    await shot(t, 'copy-limit');
    await closeMenu(t);
    for (const id of (await idsOf(t, 'staffing')).filter(id => id !== 'i8')) {
      await menuPick(t, id, 'remove');
      has(await toastText(t), 'прибрано з дашборда.', 'повідомлення про прибраний модуль');
    }
    eq((await idsOf(t, 'staffing')).length, 1, 'копії прибрано');
    await dropToast(t);
  });

  let unit = null;
  await step(t, 'каталог: фільтри з лічильниками, пошук, порожній пошук, поставити модуль', async () => {
    unit = await catalog(t, { shots: true });
  });

  await step(t, '«Картка підрозділу»: список підрозділів', async () => {
    ok(unit?.moduleId === 'unit-card', `«Картки підрозділу» немає серед доступних у каталозі (${unit?.moduleId})`);
    const select = fk(t, `unit:${unit.id}`);
    const values = await select.locator('option').evaluateAll(list => list.map(n => n.value));
    ok(values.length >= 2, `у списку підрозділів замало значень: ${values.length}`);
    const before = await body(t, unit.id);
    const now = await select.inputValue();
    const next = values.find(value => value !== now);
    await select.selectOption(next);
    await t.page.waitForTimeout(80);
    eq(await fk(t, `unit:${unit.id}`).inputValue(), next, 'вибраний підрозділ');
    ok((await body(t, unit.id)) !== before, 'картка підрозділу не змінилася');
    eq(await focusKey(t), `unit:${unit.id}`, 'фокус лишається на списку');
  });

  await step(t, 'карусель: кнопки, крапки, клавіші, перемикач, відлік', async () => {
    const cur = () => page.locator('#eb-grid [data-fk^="cdot:i18:"][aria-current="true"]').getAttribute('data-fk');
    const count = () => card(t, 'i18').locator('.eb-carousel-count').textContent();
    await fk(t, 'cnext:i18').scrollIntoViewIfNeeded();
    eq(await cur(), 'cdot:i18:0', 'перший слайд');
    match(await count(), /^наступний через \d:\d\d$/u, 'відлік');
    await hitFk(t, 'cnext:i18');
    eq(await cur(), 'cdot:i18:1', '▶ — другий слайд');
    await hitFk(t, 'cprev:i18');
    eq(await cur(), 'cdot:i18:0', '◀ — перший слайд');
    await hitFk(t, 'cdot:i18:2');
    eq(await cur(), 'cdot:i18:2', 'крапка — третій слайд');
    await fk(t, 'track:i18').focus();
    await page.keyboard.press('Home');
    eq(await cur(), 'cdot:i18:0', 'Home — перший слайд');
    await page.keyboard.press('End');
    eq(await cur(), 'cdot:i18:2', 'End — останній слайд');
    await page.keyboard.press('ArrowLeft');
    eq(await cur(), 'cdot:i18:1', 'стрілка ліворуч');
    const inert = await page.$$eval('[data-fk="track:i18"] .eb-carousel-slide', list => list.map(n => n.inert));
    eq(inert, [true, false, true], 'неактивні слайди недоступні для фокусу');
    await hitFk(t, 'cauto:i18');
    eq(await fk(t, 'cauto:i18').getAttribute('aria-checked'), 'false', 'перемикач вимкнено');
    eq(await count(), 'гортання вимкнено', 'відлік каже, що гортання вимкнено');
    await hitFk(t, 'cauto:i18');
    eq(await fk(t, 'cauto:i18').getAttribute('aria-checked'), 'true', 'перемикач знову ввімкнено');
    match(await count(), /^наступний через \d:\d\d$/u, 'відлік знову');
    await scrollToCard(t, 'i18');
    await shot(t, 'carousel');
  });

  await step(t, 'вкладки теки: стрілки, Home, End; дашборд той самий', () => tabs(t));

  await constructorFull(t);

  await step(t, 'анімація', async () => {
    await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
    if (t.reduced) {
      eq(await fk(t, 'motion').textContent(), MOTION.system, 'перемикач анімації під «зменшити рух»');
      return;
    }
    eq(await fk(t, 'motion').textContent(), MOTION.on, 'анімація на старті');
    await hitFk(t, 'motion');
    eq(await page.locator('.ws-easybase[data-motion="off"]').count(), 1, 'анімацію вимкнено');
    eq(await fk(t, 'motion').getAttribute('aria-pressed'), 'false', 'стан перемикача');
    eq(await liveText(t), 'Анімацію вимкнено.', 'живий регіон про анімацію');
  });

  let saved = null;
  await step(t, 'перезавантаження відновлює розклад і анімацію з даних профілю', async () => {
    saved = await reloadKeeps(t);
    if (!t.reduced) {
      eq(await page.locator('.ws-easybase[data-motion="off"]').count(), 1, 'анімація вимкнена й після перезавантаження');
      ok((await mockInfo(t)).keys.includes('tables.easybase-ui'), 'запис інтерфейсу easyBASE не збережено');
      await hitFk(t, 'motion');
      eq(await page.locator('.ws-easybase[data-motion="off"]').count(), 0, 'анімацію знову ввімкнено');
    }
  });

  await step(t, 'стан «Дані завантажуються…» під час «Оновити»', async () => {
    await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
    await mock(t, { delay: 1500 });
    await hitFk(t, 'refresh');
    await until(t, () => {
      const cards = [...document.querySelectorAll('#eb-grid > .eb-mod')];
      return cards.length && cards.every(n => n.getAttribute('data-status') === 'loading');
    }, null, 'усі модулі завантажуються');
    eq(await fk(t, 'refresh').getAttribute('aria-disabled'), 'true', '«Оновити» недоступне під час читання');
    eq(await fk(t, 'refresh').textContent(), 'Читаю таблиці…', 'текст кнопки під час читання');
    const waits = await page.$$eval('#eb-grid .eb-mod-wait', list => [...new Set(list.map(n => n.textContent))]);
    eq(waits, ['Дані завантажуються…'], 'текст стану завантаження');
    await shot(t, 'loading');
    await mock(t, { delay: 0 });
    await ready(t);
    has(await toastText(t), 'Дані оновлено:', 'повідомлення після «Оновити»');
    eq(await layoutSig(t), saved, 'розклад після «Оновити»');
  });

  await step(t, 'стан «Дані застаріли…»: файл змінено після читання', async () => {
    await mock(t, { stale: true });
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await until(t, () => document.querySelectorAll('#eb-grid > .eb-mod[data-status="stale"]').length > 0, null, 'застарілі модулі');
    const stale = await statusIds(t, 'stale');
    ok(FUEL_MODULES.every(m => stale.includes(m)), `застарілими мали стати модулі ПММ: ${stale.join(', ')}`);
    ok(stale.every(m => FUEL_MODULES.includes(m)), `застарілими стали модулі без книги ПММ: ${stale.join(', ')}`);
    has(await card(t, 'i11').textContent(), 'Дані застаріли: таблицю змінено після читання', 'текст застарілих даних');
    has(await liveText(t), 'Дані застаріли', 'живий регіон про застарілі дані');
    await scrollToCard(t, 'i11');
    await shot(t, 'stale');
    await hitFk(t, 'stale:i11');
    await ready(t);
    eq((await statusIds(t, 'stale')).length, 0, 'після «Оновити» застарілих немає');
    has(await toastText(t), 'Дані оновлено:', 'повідомлення після оновлення застарілих');
  });

  await step(t, 'стан «Не вдалося прочитати таблицю»: книга ПММ не читається', async () => {
    await mock(t, { readError: true });
    await page.reload();
    await ready(t);
    const bad = await statusIds(t, 'error');
    ok(FUEL_MODULES.every(m => bad.includes(m)), `помилку мали показати модулі ПММ: ${bad.join(', ')}`);
    ok(bad.every(m => FUEL_MODULES.includes(m)), `помилку показали модулі без книги ПММ: ${bad.join(', ')}`);
    const errText = await card(t, 'i11').textContent();
    has(errText, 'Не вдалося прочитати таблицю', 'текст помилки на картці');
    has(errText, 'пошкоджено або не читається. Перевірте його на вкладці «Файли».', 'помилка каже, що робити');
    eq(errText.split('Не вдалося прочитати').length - 1, 1, 'заголовок помилки не повторюється в поясненні');
    const sub = await card(t, 'i11').locator('.eb-mod-sub').textContent();
    has(sub, 'Додаток по ПММ (не прочитано)', 'джерело модуля каже, що файл не прочитано');
    ok(!sub.includes('у теці немає'), `джерело модуля каже «у теці немає», хоча файл у теці є: ${sub}`);
    eq(await card(t, 'i8').getAttribute('data-status'), null, 'інші модулі працюють');
    await scrollToCard(t, 'i11');
    await shot(t, 'read-error');
    await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
    await shot(t, 'read-error-top');
    await mock(t, { readError: null });
    await page.reload();
    await ready(t);
    eq((await statusIds(t, 'error')).length, 0, 'помилка зникла, коли книга читається');
  });

  await step(t, 'банер, чий показник не читається: поля на картці лишаються, «Число» порожнє з причиною, «Показник» можна змінити', async () => {
    await enterEdit(t);
    const banner = await placeFromCatalog(t, 'p-banner');
    await fk(t, `source:${banner}`).selectOption('kpi-fuel');
    await page.waitForTimeout(80);
    await fk(t, `heading:${banner}`).fill('Банер ПММ');
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'accept');
    await mock(t, { readError: true });
    await page.reload();
    await ready(t);
    ok(await card(t, banner).getAttribute('data-status'), 'банер без показника — у стані «немає даних»');
    await enterEdit(t);
    const form = await personalForm(t, banner);
    ok(form, 'поля банера на картці є, хоч показник не читається');
    eq(form.keys, [`heading:${banner}`, `text:${banner}`, `source:${banner}`, `number:${banner}`], 'усі поля банера на місці');
    eq(await fk(t, `number:${banner}`).inputValue(), '', '«Число» порожнє, коли показника немає');
    eq(form.number.slice(0, 2), [true, 'true'], '«Число» лише для читання');
    has(form.number[2], `${BANNER_NUMBER} Зараз числа немає: `, 'підказка під «Число» каже, що числа зараз немає');
    has(form.number[2], 'пошкоджено або не читається', 'підказка під «Число» називає причину');
    eq(await fk(t, `source:${banner}`).inputValue(), 'kpi-fuel', '«Показник» лишається тим, що обрано');
    await scrollToIn(t, card(t, banner));
    await shot(t, 'banner-no-source');
    // Заголовок редагується; інший доступний показник повертає число.
    await fk(t, `heading:${banner}`).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' (синт.)');
    eq(await fk(t, `heading:${banner}`).inputValue(), 'Банер ПММ (синт.)', 'заголовок банера редагується без показника');
    eq(await focusKey(t), `heading:${banner}`, 'фокус лишається в заголовку');
    const opts = await fk(t, `source:${banner}`).evaluate(sel => [...sel.options].map(o => ({ value: o.value, off: o.disabled })));
    const other = opts.find(o => !o.off);
    ok(other, 'у «Показник» є доступний показник');
    await fk(t, `source:${banner}`).selectOption(other.value);
    await page.waitForTimeout(80);
    eq(await card(t, banner).getAttribute('data-status'), null, 'з доступним показником банер працює');
    const num = await fk(t, `number:${banner}`).inputValue();
    ok(num.length > 0, 'у «Число» з’явилося число');
    eq(num, await bannerNum(t, banner), '«Число» = число на картці');
    eq((await personalForm(t, banner)).number[2], BANNER_NUMBER, 'з показником підказка без причини');
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard');
    await mock(t, { readError: null });
    await page.reload();
    await ready(t);
    await enterEdit(t);
    await menuPick(t, banner, 'remove');
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'accept');
    eq((await idsOf(t, 'p-banner')).length, 0, 'банер прибрано');
  });

  await step(t, 'оновлення у фоні (після запису на «Файли», опитування EasyFLY) не забирає фокус: друк у полі, «Прийняти зміни?», меню «⋯»', async () => {
    // Фонове оновлення — це view.refresh() з tables.js; щоб викликати його тут, на сервері розробки до модуля
    // додається один рядок, що показує вид дашборда. У зібраному dist модуль має хешовану назву — крок пропускається.
    const probe = await fetch(new URL('workspace/tables.js', BASE)).then(r => (r.ok ? r.headers.get('content-type') ?? '' : ''), () => '');
    if (!probe.includes('javascript')) {
      t.notes.push('фонове оновлення не перевірено: модуль tables.js без хешу доступний лише на сервері розробки (vite), не в зібраному dist');
      return;
    }
    const route = /\/workspace\/tables\.js(\?.*)?$/u;
    await page.route(route, async request => {
      const res = await request.fetch();
      const body = (await res.text()).replace('entry.current = view;', 'entry.current = view; window.__ebView = view;');
      await request.fulfill({ response: res, body });
    });
    await page.reload();
    await ready(t);
    ok(await page.evaluate(() => typeof window.__ebView?.refresh === 'function'), 'вид дашборда доступний для фонового оновлення');
    const background = async () => {
      await page.evaluate(() => { window.__ebView.refresh(); });
      await until(t, () => Boolean(document.querySelector('#eb-grid > .eb-mod[data-status="loading"]')), null, 'фонове читання почалося');
    };
    const settled = () => until(t, () => !document.querySelector('#eb-grid > .eb-mod[data-status="loading"]'), null, 'фонове читання скінчилося');
    await mock(t, { delay: 500 });
    await enterEdit(t);
    const banner = await placeFromCatalog(t, 'p-banner');
    // Друк у полі: жодна літера не губиться, фокус лишається в полі.
    await fk(t, `heading:${banner}`).click();
    await page.keyboard.press('Control+A');
    await page.keyboard.type('Фон');
    await background();
    await page.keyboard.type(' не заважає', { delay: 20 });
    eq(await focusKey(t), `heading:${banner}`, 'під час фонового читання фокус у полі');
    await settled();
    await page.keyboard.type('.');
    eq(await fk(t, `heading:${banner}`).inputValue(), 'Фон не заважає.', 'жодна літера не загубилася');
    eq(await focusKey(t), `heading:${banner}`, 'після фонового читання фокус у полі');
    // «Прийняти зміни?»: фокус лишається в діалозі.
    await hitFk(t, 'edit-done');
    await until(t, () => Boolean(document.querySelector('.eb-dialog')), null, '«Прийняти зміни?»');
    eq(await focusKey(t), 'leave-accept', 'фокус на «Прийняти»');
    await background();
    eq(await focusKey(t), 'leave-accept', 'під час фонового читання фокус у діалозі');
    await settled();
    eq(await focusKey(t), 'leave-accept', 'після фонового читання фокус у діалозі');
    await page.keyboard.press('Escape');
    await until(t, () => !document.querySelector('.eb-dialog'), null, 'Escape закрив «Прийняти зміни?»');
    // Меню «⋯»: лишається відкритим, фокус на тому самому пункті.
    const first = (await order(t))[0];
    await menuOpen(t, first);
    await page.keyboard.press('ArrowDown');
    const item = await focusKey(t);
    ok(item?.startsWith(`m:${first}:`), `фокус у меню: ${item}`);
    await background();
    eq(await focusKey(t), item, 'під час фонового читання фокус у меню');
    await settled();
    eq(await focusKey(t), item, 'після фонового читання фокус у меню');
    eq(await page.locator('.eb-menu--fixed').count(), 1, 'меню лишилося відкритим');
    await closeMenu(t);
    eq(await focusKey(t), `menu:${first}`, 'після меню фокус на «⋯»');
    // «Оновити», натиснуте користувачем, лишає фокус на кнопці.
    await mock(t, { delay: 0 });
    await leaveWith(t, () => hitFk(t, 'edit-done'), 'discard');
    eq((await idsOf(t, 'p-banner')).length, 0, '«Не приймати» прибрало банер');
    await hitFk(t, 'refresh');
    await ready(t);
    eq(await focusKey(t), 'refresh', 'після «Оновити» фокус на кнопці');
    await page.unroute(route);
  });

  await step(t, 'закритий профіль: примітка, розклад не записується, після входу — збережений', async () => {
    await mock(t, { locked: true });
    await page.reload();
    await ready(t, 20);
    eq(await page.locator('.eb-view > .eb-strip[role="note"]').first().textContent(), DOC_LOCKED, 'примітка про закриті дані профілю');
    eq(await order(t), DEFAULT_ORDER, 'без даних профілю — типовий розклад');
    const sets = (await mockInfo(t)).sets;
    await menuPick(t, 'i8', `size:${(await card(t, 'i8').getAttribute('data-w')) === '4' ? '6' : '4'}`);
    await closeMenu(t);
    await page.waitForTimeout(700);
    eq((await mockInfo(t)).sets, sets, 'із закритим профілем нічого не записується');
    await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
    await shot(t, 'locked');
    await mock(t, { locked: false });
    await page.reload();
    await ready(t, saved.length);
    eq(await layoutSig(t), saved, 'після входу — збережений розклад');
    eq(await page.locator('.eb-view > .eb-strip[role="note"]').count(), 0, 'примітки вже немає');
  });

  await step(t, 'смуга «Мого дашборда»: шість плиток = числа KPI-карток (весь період, без фільтрів)', async () => {
    const probe = await fetch(new URL('workspace/tables-mine.js', BASE)).then(r => (r.ok ? r.headers.get('content-type') ?? '' : ''), () => '');
    if (!probe.includes('javascript')) {
      t.notes.push('смугу «Мого дашборда» не перевірено: модуль tables-mine.js доступний лише на сервері розробки (vite), не в зібраному dist');
      return;
    }
    await setPeriod(t, 'all');
    eq(await chipCount(t), 0, 'без фільтрів');
    const result = await page.evaluate(async () => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/dashboard-module-catalog.css';
      link.dataset.harness = '';
      document.head.append(link);
      const host = document.createElement('section');
      host.className = 'ewmc-tables';
      host.dataset.harness = '';
      host.style.cssText = 'margin:12px auto;max-width:1216px;padding:12px;background:#111;border-radius:12px';
      document.querySelector('.ws-easybase').prepend(host);
      const mod = await import('/workspace/tables-mine.js');
      mod.resetTablesStripCache();
      mod.mountTablesStrip(host, { invoke: window.__TAURI_INTERNALS__.invoke, target: null });
      return true;
    });
    ok(result, 'смугу не змонтовано');
    await until(t, () => document.querySelectorAll('.ewmc-tables [data-tile]').length === 6, null, 'шість плиток смуги', 15000);
    const tiles = await page.$$eval('.ewmc-tables [data-tile]', list => list.map(n => [n.getAttribute('data-tile'), n.querySelector('.ewmc-tables-value').textContent]));
    const cards = await page.$$eval('#eb-grid > .eb-mod[data-kind="kpi"]', list => Object.fromEntries(list.map(n => [n.dataset.module, n.querySelector('.ebc-kpi-value')?.textContent ?? ''])));
    const norm = text => String(text).replace(/\s+/gu, '');
    for (const [tile, value] of tiles) {
      eq(norm(value), norm(cards[MINE_TO_MODULE[tile]]), `плитка «${tile}» = картка ${MINE_TO_MODULE[tile]}`);
    }
    has(await page.locator('.ewmc-tables').textContent(), 'станом на 07.12.2026', 'смуга каже «станом на»');
    await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
    await rest(t);
    // Смуга згори й ряд KPI-карток під нею — на одному знімку.
    const bottom = await page.evaluate(() => Math.ceil(document.querySelector('#eb-grid > .eb-mod[data-id="i1"]').getBoundingClientRect().bottom + (document.getElementById('ws-container') ?? document.scrollingElement).scrollTop + 12));
    const stripShot = path.join(SHOTS, `${t.name}-mine-strip.png`);
    await page.screenshot({ path: stripShot, fullPage: true, clip: { x: 0, y: 0, width: t.vp.width, height: bottom } });
    t.shots.push(stripShot);
    // Закритий профіль: смуга рахує без рішень і каже про це.
    await mock(t, { locked: true });
    await page.evaluate(async () => {
      const mod = await import('/workspace/tables-mine.js');
      mod.resetTablesStripCache();
      mod.mountTablesStrip(document.querySelector('.ewmc-tables[data-harness]'), { invoke: window.__TAURI_INTERNALS__.invoke, target: null });
    });
    await until(t, text => (document.querySelector('.ewmc-tables')?.textContent ?? '').includes(text), STRIP_LOCKED, 'смуга про закриті дані профілю', 15000);
    await mock(t, { locked: false });
    await page.evaluate(() => document.querySelectorAll('[data-harness]').forEach(n => n.remove()));
  });

  await step(t, '«Льотний склад»: фільтри дашборда смужкою, «Скинути всі», осіб = kpi-people; пошук «майор»', () => peopleFilters(t, { shots: true }));

  await step(t, '«Файли»: плитки E1/E2 і модулі; «Стовпці»: стани, «приховано», «Підтвердити» / «Це не вона», примітка про телефони', () => filesTab(t, { shots: true }));

  await step(t, '«За стовпцями»: «Видалити стовпець…» з чесним текстом, «Повернути»; «Додати стовпці…» у конструкторі, «Немає даних», «Відкрити в EasyGreen», «Не приймати»', () => columnsFlow(t, { shots: true }));

  await step(t, '«Додати стовпці…»: окрема таблиця easyBASE — без файла й без «Відкрити в EasyGreen», у файли нічого; «Не приймати»', () => columnsOwn(t, { shots: true }));

  await step(t, 'зв’язки: смуга лише з фільтром за підрозділом, «Не зв’язувати», шторка «Зв’язки таблиць», «Повернути пропозицію», діалог номерів частин, «Зв’язати», «Розірвати», «Відкрити запис»', () => linksFlow(t, { shots: true }));

  await step(t, 'пошкоджений запис теки: типовий розклад і примітка, запис не переписано', () => corruptedDoc(t, { shots: true }));

  await step(t, 'посилання: tab=tables без mode → «Льотний склад»; focus=fuel → картка «Пальне»', async () => {
    const folder = (await mockInfo(t)).folder.id;
    await open(t, '&tab=tables');
    await until(t, () => document.querySelector('#ws-tables-tab-people')?.getAttribute('aria-selected') === 'true', null, '«Льотний склад» з посилання');
    await privacy(t, '«Льотний склад» з посилання', { personal: false });
    await open(t, `&tab=tables&mode=dash&folder=${folder}&focus=fuel`);
    await ready(t);
    await until(t, () => document.querySelector('#eb-grid > .eb-mod[data-focus]')?.getAttribute('data-module') === 'kpi-fuel', null, 'підсвічена картка «Пальне»', 5000);
    eq(await page.evaluate(() => document.activeElement?.closest('.eb-mod')?.getAttribute('data-module')), 'kpi-fuel', 'фокус на картці «Пальне»');
  });

  await step(t, 'кінець: приватність, бічна прокрутка, невідомі команди', async () => {
    await privacy(t, 'дашборд наприкінці');
    await noSideScrollDown(t, 'дашборд наприкінці');
    eq((await mockInfo(t)).unknown, [], 'команди, яких макет не знає');
  });
}

/* ------------------------------------------------------------------ короткий обхід (вужчі екрани) */

async function shortWalk(t) {
  const { page } = t;
  await step(t, 'старт: 20 модулів, без бічної прокрутки згори донизу', async () => {
    await start(t);
    await shot(t, '01-dashboard');
    await noSideScrollDown(t, 'дашборд');
    if (phone(t)) {
      eq(await fk(t, 'period-select').isVisible(), true, 'на телефоні період — списком');
      await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 900));
      await shot(t, '02-dashboard-lower');
      await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
    }
  });
  await step(t, 'спільний період: чотири періоди', () => periods(t));
  await step(t, '«Весь доступний період»: дата 2016 року не врахована — примітка, «Показати» з клавіатури, перелік', () => outliers(t, { shots: phone(t) }));
  await step(t, 'фільтри кліком: два чипи, «Скинути всі»', () => twoChips(t, { shots: phone(t) }));
  await step(t, 'меню «⋯» вміщається на екрані: клавіші, Escape', async () => {
    await menuKeys(t, 'i8', { shots: true });
    await menuPick(t, 'i8', `size:${(await card(t, 'i8').getAttribute('data-w')) === '4' ? '6' : '4'}`);
    await inViewport(t, page.locator('.eb-menu--fixed'), 'меню після зміни розміру');
    await closeMenu(t);
    await noSideScroll(t, 'після меню');
  });
  await step(t, 'каталог висувною панеллю: пастка фокусу, фільтри, поставити, Escape', () => catalog(t, { shots: true }));
  await step(t, 'знак бригади: меню з клавіатури, Escape', () => emblemKeys(t));
  await step(t, 'вкладки теки вміщаються: стрілки, Home, End', () => tabs(t));
  await step(t, '«Льотний склад»: фільтри дашборда, осіб = kpi-people', () => peopleFilters(t, { shots: phone(t) }));
  await step(t, '«Файли» і «Стовпці» вміщаються; рішення про роль', () => filesTab(t, { shots: phone(t) }));
  await step(t, '«За стовпцями»: попередження «Видалити стовпець…» вміщається, пастка фокусу, Escape', () => columnsShort(t, { shots: phone(t) }));
  await step(t, 'зв’язки: смуга вміщається, діалог номерів частин і шторка «Зв’язки таблиць» вміщаються, пастка фокусу, Escape', () => linksShort(t, { shots: phone(t) }));
  await constructorShort(t);
  await step(t, 'перезавантаження відновлює розклад', async () => {
    await reloadKeeps(t);
    await privacy(t, 'дашборд після перезавантаження');
    eq((await mockInfo(t)).unknown, [], 'команди, яких макет не знає');
  });
  if (phone(t) || t.vp.width <= 1024) await touchTargets(t);
}

/**
 * Дотик (pointer:coarse, окремий контекст із hasTouch): у конструкторі, шторці каталогу, меню «⋯», «Прийняти зміни?»
 * і шапці немає цілей, менших за 44×44 px; кнопки вузької картки («⠿» «←» «→» «⋯») не вилазять за її край.
 */
async function touchTargets(t) {
  await step(t, 'дотик (pointer:coarse): цілі конструктора, каталогу, меню, діалогів, шапки й зв’язків — щонайменше 44×44 px', async () => {
    const context = await t.page.context().browser().newContext({
      viewport: t.vp, deviceScaleFactor: 1, locale: 'uk-UA', timezoneId: 'Europe/Kyiv', hasTouch: true, isMobile: true,
    });
    await context.addInitScript({ path: MOCK });
    await context.clock.install({ time: NOW });
    const page = await context.newPage();
    page.on('console', m => { if (m.type() === 'error' && !isFavicon(m.location()?.url)) t.problems.push(`помилка консолі (дотик): ${m.text()}`); });
    page.on('pageerror', e => t.problems.push(`помилка сторінки (дотик): ${e.message}`));
    const tt = { ...t, page };
    const small = () => page.evaluate(() => {
      const sel = ['.eb-bar button', '.eb-bar select', '.eb-head-actions button', '.eb-tab', '.eb-period-select', '.eb-edit-bar button',
        '.eb-mod-tools button', '.eb-personal button', '.eb-personal input', '.eb-personal select', '.eb-personal textarea', '.eb-slide-tools button',
        '.eb-slides-add button', '.eb-slides-add select', '.eb-dialog button', '.eb-dialog select', '.eb-menu button', '.eb-dock button', '.eb-dock input',
        '.eb-dock select', '.eb-mod-strip button', '.eb-links button', '.eb-links select'].join(', ');
      return [...document.querySelectorAll(sel)].filter(n => n.offsetWidth || n.offsetHeight).map(n => ({ n, r: n.getBoundingClientRect() }))
        .filter(({ r }) => Math.round(r.width) < 44 || Math.round(r.height) < 44)
        .map(({ n, r }) => `${n.getAttribute('data-fk') ?? n.textContent.trim().slice(0, 16)} ${Math.round(r.width)}×${Math.round(r.height)}`);
    });
    try {
      await open(tt);
      await ready(tt);
      eq(await page.evaluate(() => matchMedia('(pointer:coarse)').matches), true, 'сторінка бачить дотик (pointer:coarse)');
      await hitFk(tt, 'edit-toggle');
      await until(tt, () => Boolean(document.querySelector('.ws-easybase[data-mode="edit"]')), null, 'конструктор на дотиковому екрані');
      eq(await small(), [], 'конструктор: цілі не менші за 44 px');
      const outside = await page.evaluate(() => [...document.querySelectorAll('#eb-grid > .eb-mod')].filter(c => {
        const r = c.getBoundingClientRect();
        return [...c.querySelectorAll('.eb-mod-tools button')].some(b => { const q = b.getBoundingClientRect(); return q.left < r.left - 1 || q.right > r.right + 1; });
      }).map(c => c.dataset.id));
      eq(outside, [], 'кнопки кожної картки — в межах картки');
      await hitFk(tt, 'edit-catalog');
      await until(tt, () => Boolean(document.querySelector('.eb-layout[data-dock="open"] .eb-cat-card')), null, 'шторка каталогу');
      eq(await small(), [], 'шторка каталогу: цілі не менші за 44 px');
      await hitFk(tt, 'cat-view:columns');
      await until(tt, () => Boolean(document.querySelector('.eb-dock .eb-cat-columns')), null, 'каталог «За стовпцями» на дотиковому екрані');
      eq(await small(), [], 'каталог «За стовпцями»: цілі не менші за 44 px');
      await hitFk(tt, 'cat-view:modules');
      await until(tt, () => Boolean(document.querySelector('.eb-dock .eb-cat-card')), null, 'каталог «Модулі» на дотиковому екрані');
      await hitFk(tt, 'cat-add:checks');
      await until(tt, () => Boolean(document.querySelector('.eb-dialog .eb-choices')), null, '«Додати стовпці…» на дотиковому екрані');
      eq(await small(), [], '«Додати стовпці…»: варіанти й кнопки не менші за 44 px');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const first = (await order(tt))[0];
      await menuOpen(tt, first);
      eq(await small(), [], 'меню «⋯»: цілі не менші за 44 px');
      await closeMenu(tt);
      const image = await placeFromCatalog(tt, 'p-image');
      await placeFromCatalog(tt, 'p-carousel');
      eq(await small(), [], 'поля персоналізації й редактор каруселі: цілі не менші за 44 px');
      await scrollToIn(tt, card(tt, image));
      await shot(tt, 'touch-targets');
      await hitFk(tt, 'edit-done');
      await until(tt, () => Boolean(document.querySelector('.eb-dialog')), null, '«Прийняти зміни?» на дотиковому екрані');
      eq(await small(), [], '«Прийняти зміни?»: цілі не менші за 44 px');
      await hitFk(tt, 'leave-discard');
      await until(tt, () => !document.querySelector('.ws-easybase[data-mode="edit"]'), null, 'конструктор вимкнено на дотиковому екрані');
      // Зв’язки: смуга «Зв’язати», діалог номерів частин, шторка «Зв’язки таблиць».
      await unitFilter(tt);
      eq(await small(), [], 'смуга «Зв’язати»: кнопки не менші за 44 px');
      const [left] = await idsOf(tt, 'fuel-left');
      await hitFk(tt, `link-yes:${left}`);
      await until(tt, () => Boolean(document.querySelector('.eb-dialog .eb-linkmap')), null, 'діалог номерів частин на дотиковому екрані');
      eq(await small(), [], 'діалог номерів частин: списки й кнопки не менші за 44 px');
      await page.keyboard.press('Escape');
      const links = await placeLinks(tt);
      await hit(tt, card(tt, links).locator('.ebc-kpi-value'));
      await until(tt, () => Boolean(document.querySelector('.eb-links')), null, 'шторка «Зв’язки таблиць» на дотиковому екрані');
      eq(await small(), [], 'шторка «Зв’язки таблиць»: цілі не менші за 44 px');
      await page.keyboard.press('Escape');
    } finally {
      await context.close();
    }
  });
}

/* ------------------------------------------------------------------ «зменшити рух» */

async function reducedWalk(t) {
  const { page } = t;
  await step(t, 'старт під «зменшити рух»', () => start(t));
  await step(t, 'перемикач анімації каже про налаштування системи й пояснює', async () => {
    eq(await fk(t, 'motion').textContent(), MOTION.system, 'текст перемикача');
    eq(await fk(t, 'motion').getAttribute('aria-pressed'), 'false', 'перемикач не натиснутий');
    eq(await fk(t, 'motion').getAttribute('aria-disabled'), 'true', 'перемикач позначено недоступним');
    await hitFk(t, 'motion');
    has(await toastText(t), 'налаштуваннях системи', 'перемикач пояснює, де вмикається рух');
    await dropToast(t);
  });
  await step(t, 'без анімацій: карусель перескакує, анімацій CSS немає', async () => {
    await fk(t, 'cnext:i18').scrollIntoViewIfNeeded();
    await rest(t);
    const running = await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').map(a => a.animationName || a.constructor.name));
    eq(running, [], 'анімації, що грають під «зменшити рух»');
    eq(await page.evaluate(() => getComputedStyle(document.querySelector('[data-fk="track:i18"]')).scrollBehavior), 'auto', 'стрічка каруселі без плавного гортання');
    await fk(t, 'cnext:i18').click();
    const jump = await page.evaluate(() => { const n = document.querySelector('[data-fk="track:i18"]'); return [Math.round(n.scrollLeft), n.clientWidth]; });
    ok(Math.abs(jump[0] - jump[1]) <= 1, `карусель не перескочила одразу: ${jump.join(' / ')}`);
    await scrollToCard(t, 'i18');
    await shot(t, 'carousel');
    await page.evaluate(() => (document.getElementById('ws-container') ?? document.scrollingElement).scrollTo(0, 0));
    await shot(t, 'dashboard');
    await noSideScroll(t, 'дашборд під «зменшити рух»');
  });
  await constructorReduced(t);
}

/* ------------------------------------------------------------------ годинник: карусель гортає сама */

async function clockWalk(t) {
  const { page } = t;
  await step(t, 'карусель гортає сама раз на хвилину і стоїть, коли вимкнено', async () => {
    await open(t);
    await ready(t, 20);
    await page.clock.pauseAt(new Date(NOW.getTime() + 2000));
    await fk(t, 'cnext:i18').scrollIntoViewIfNeeded();
    const cur = () => page.locator('#eb-grid [data-fk^="cdot:i18:"][aria-current="true"]').getAttribute('data-fk');
    const count = () => card(t, 'i18').locator('.eb-carousel-count').textContent();
    const secondsLeft = async () => {
      const m = (await count()).match(/^наступний через (\d):(\d\d)$/u);
      ok(m, `відлік: ${await count()}`);
      return Number(m[1]) * 60 + Number(m[2]);
    };
    const settle = () => page.waitForTimeout(800);
    eq(await cur(), 'cdot:i18:0', 'перший слайд');
    const left = await secondsLeft();
    ok(left > 5, `замало часу до гортання: ${left}`);
    await page.clock.runFor(5000);
    eq(await secondsLeft(), left - 5, 'відлік через 5 с');
    eq(await cur(), 'cdot:i18:0', 'слайд через 5 с');
    await page.clock.runFor((left - 5) * 1000);
    eq(await cur(), 'cdot:i18:1', 'слайд через хвилину');
    await scrollToCard(t, 'i18');
    await shot(t, 'carousel-turning');
    await settle();
    eq(await count(), 'наступний через 1:00', 'відлік почався знову');
    await shot(t, 'carousel-turned');
    await hitFk(t, 'cauto:i18');
    eq(await count(), 'гортання вимкнено', 'вимкнено');
    await page.clock.runFor(150000);
    eq(await cur(), 'cdot:i18:1', 'вимкнена карусель стоїть');
    await hitFk(t, 'cauto:i18');
    eq(await count(), 'наступний через 1:00', 'увімкнено: повна хвилина');
    await page.clock.runFor(60000);
    eq(await cur(), 'cdot:i18:2', 'слайд через хвилину після ввімкнення');
    await settle();
    await page.clock.runFor(60000);
    eq(await cur(), 'cdot:i18:0', 'після останнього — перший');
    await settle();
    await hitFk(t, 'cnext:i18');
    await settle();
    await page.clock.runFor(30000);
    eq(await cur(), 'cdot:i18:1', 'ручне гортання починає хвилину знову');
    eq(await count(), 'наступний через 0:30', 'відлік після ручного гортання');
  });
}

/* ------------------------------------------------------------------ запуск */

const RUNS = [
  { name: 'wide', vp: { width: 1440, height: 900 }, walk: fullWalk },
  { name: 'laptop', vp: { width: 1180, height: 800 }, walk: shortWalk },
  { name: 'small', vp: { width: 1024, height: 700 }, walk: shortWalk },
  { name: 'phone', vp: { width: 390, height: 844 }, walk: shortWalk },
  { name: 'reduced', vp: { width: 1440, height: 900 }, reduced: true, walk: reducedWalk },
  { name: 'clock', vp: { width: 1440, height: 900 }, clock: true, walk: clockWalk },
];

function chosenRuns() {
  const width = Number(opt('--width', 0));
  if (width) {
    const height = Number(opt('--height', 900));
    return [{ name: `custom-${width}x${height}${REDUCED ? '-reduced' : ''}`, vp: { width, height }, reduced: REDUCED, walk: width >= 1300 ? fullWalk : shortWalk }];
  }
  return RUNS.filter(run => !ONLY.length || ONLY.some(part => run.name.includes(part)))
    .map(run => (REDUCED ? { ...run, name: `${run.name}-reduced`, reduced: true } : run));
}

const isFavicon = url => /\/favicon\.ico(\?|$)/u.test(String(url || ''));

async function main() {
  if (!existsSync(MOCK)) {
    console.error(`Немає макета команд ${MOCK}. Спершу: CARGO_TARGET_DIR=… node .claude/skills/run-easywar/easybase-mock.mjs`);
    process.exit(2);
  }
  mkdirSync(SHOTS, { recursive: true });
  const { chromium } = playwright();
  const executablePath = process.env.CHROMIUM_PATH || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
  const browser = await chromium.launch({ executablePath });
  const results = [];
  try {
    for (const run of chosenRuns()) {
      const context = await browser.newContext({
        viewport: run.vp, deviceScaleFactor: 1, locale: 'uk-UA', timezoneId: 'Europe/Kyiv',
        reducedMotion: run.reduced ? 'reduce' : 'no-preference',
      });
      await context.addInitScript({ path: MOCK });
      await context.clock.install({ time: NOW });
      const page = await context.newPage();
      const t = { name: run.name, vp: run.vp, reduced: Boolean(run.reduced), clock: Boolean(run.clock), page, problems: [], steps: [], shots: [], notes: [] };
      page.on('console', m => { if (m.type() === 'error' && !isFavicon(m.location()?.url)) t.problems.push(`помилка консолі: ${m.text()}`); });
      page.on('pageerror', e => t.problems.push(`помилка сторінки: ${e.message}`));
      page.on('response', r => { if (r.status() >= 400 && !isFavicon(r.url())) t.problems.push(`HTTP ${r.status()}: ${r.url()}`); });
      page.on('dialog', d => { t.problems.push(`системний діалог: ${d.type()}`); d.dismiss().catch(() => {}); });
      page.on('popup', () => t.problems.push('відкрилося нове вікно'));
      const from = ASSERTS;
      let error = null;
      try {
        await run.walk(t);
        if (t.problems.length) throw new Error(`[${run.name}] ${t.problems.join(' | ')}`);
      } catch (e) {
        error = e;
      }
      results.push({ run, t, asserts: ASSERTS - from, error });
      const size = `${run.vp.width}×${run.vp.height}${run.reduced ? ', зменшити рух' : ''}${run.clock ? ', годинник' : ''}`;
      console.log(`${error ? 'FAIL' : 'ok  '} ${run.name} (${size}): кроків ${t.steps.length}, перевірок ${ASSERTS - from}${error ? `\n     ${error.message.split('\n').slice(0, process.env.SMOKE_VERBOSE ? 30 : 1).join('\n     ')}` : ''}`);
      for (const note of t.notes) console.log(`     примітка: ${note}`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter(r => r.error);
  console.log('');
  for (const r of results) for (const line of r.t.steps) console.log(`  + ${r.run.name} · ${line}`);
  const shots = results.flatMap(r => r.t.shots);
  console.log(`\nзнімки (${shots.length}) у ${SHOTS}:`);
  for (const file of shots) console.log(`  ${path.basename(file)}`);
  const summary = `екранів ${results.length}, пройшло ${results.length - failed.length}, збоїв ${failed.length}, перевірок ${ASSERTS}`;
  if (failed.length) {
    console.error(`\nSMOKE FAILED: ${summary}`);
    process.exit(1);
  }
  console.log(`\nSMOKE PASSED: ${summary}; помилок консолі немає (крім favicon 404)`);
}

main().catch(error => { console.error(`SMOKE FAILED: ${error?.stack ?? error}`); process.exit(1); });
