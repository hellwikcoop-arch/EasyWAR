// Optional browser gate for the start screen («Колонки», панель захоплення, запасний екран).
// Start Vite first (EASYWAR_URL, default http://127.0.0.1:1420/); Playwright is a development tool only.
// Synthetic state only: the browser build has no profiles, tables or Signal data.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const executablePath = process.env.CHROMIUM_PATH || ['/opt/pw-browsers/chromium', '/usr/bin/chromium'].find(path => existsSync(path));
const url = process.env.EASYWAR_URL || 'http://127.0.0.1:1420/';
const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });

async function startPage(context) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  return { page, errors };
}

async function dismissOnboarding(page) {
  const later = page.getByRole('button', { name: 'Не зараз' });
  await later.waitFor({ state: 'visible', timeout: 4000 }).then(() => later.click(), () => {});
}

// Стан панелі й фокуса одним викликом: що сховано, де фокус.
const panelState = page => page.evaluate(() => {
  const active = document.activeElement;
  return {
    panel: document.querySelector('.hud-lock').hidden,
    back: document.querySelector('.hud-lock-back').hidden,
    stage: document.querySelector('.ew-col-stage').hidden,
    activeCol: active?.dataset?.col || '',
    activeClass: active?.className || active?.tagName || '',
  };
});

async function openPanelFrom(page, id) {
  await page.focus(`.ew-col[data-col="${id}"]`);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ew-col-stage:not([hidden]) .ew-col-open');
  assert.equal((await panelState(page)).activeClass, 'ew-col-open', 'фокус у розгорнутій колонці — на «Відкрити дашборд»');
  await page.click('.ew-col-stage .hud-chip:not(.ew-col-back)');
  await page.waitForSelector('.hud-lock:not([hidden])');
  const state = await panelState(page);
  assert.equal(state.back, false, 'тло під панеллю');
  assert.equal(state.activeClass, 'hud-open', 'фокус у панелі — на «Відкрити дашборд»');
}

try {
  // 1. Панель захоплення: ×, Escape і клік по тлу закривають її разом із тлом і повертають фокус на колонку.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const { page, errors } = await startPage(context);
  await page.waitForSelector('#view-start.hud-ready.hud-shell .ew-col');
  await dismissOnboarding(page);
  // Рух вимкнено (reducedMotion): «Повторити інтро» не мовчить, а пояснює, чому підйому смуг немає.
  await page.getByRole('button', { name: '▶ Повторити інтро' }).click();
  assert.match(await page.locator('.hud-toast:not([hidden])').textContent(), /анімацію вимкнено/);
  for (const how of ['×', 'Escape', 'тло']) {
    await openPanelFrom(page, 'air');
    if (how === '×') await page.click('.hud-lock-x');
    else if (how === 'Escape') await page.keyboard.press('Escape');
    else await page.mouse.click(30, 450);
    const state = await panelState(page);
    assert.equal(state.panel, true, `${how}: панель сховано`);
    assert.equal(state.back, true, `${how}: тло сховано`);
    assert.equal(state.activeCol, 'air', `${how}: фокус на колонці ПС`);
  }
  // Після закриття клік по колонці доходить до неї (тло не лишилося поверх екрана).
  await page.click('.ew-col[data-col="rocket"]');
  await page.waitForSelector('.ew-col-stage[data-card="rocket"]:not([hidden])');
  await page.keyboard.press('Escape');
  assert.equal((await panelState(page)).activeCol, 'rocket', 'Escape згортає сцену, фокус — на колонці РВ');

  // 2. Tab у панелі й у розгорнутій колонці ходить по колу, не виходячи на body.
  await openPanelFrom(page, 'air');
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press(i % 2 ? 'Shift+Tab' : 'Tab');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.querySelector('.hud-lock').contains(document.activeElement)), true, `Tab ${i}: фокус у панелі`);
  }
  await page.keyboard.press('Escape');
  await page.focus('.ew-col[data-col="pvk"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ew-col-stage:not([hidden])');
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.querySelector('.ew-col-stage').contains(document.activeElement)), true, `Tab ${i}: фокус у сцені`);
  }
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.querySelector('.ew-col-stage').contains(document.activeElement)), true, 'Shift+Tab: фокус у сцені');

  // 3. Вихід із модуля кнопкою «додому» з шапки модуля (усередині iframe): фокус — на колонці модуля.
  await page.click('.ew-col-stage .ew-col-open');
  const frame = page.frameLocator('#frame-pvk');
  await frame.locator('#ew-launcher-home').click({ timeout: 60000 });
  await page.waitForFunction(() => !document.body.dataset.activeBranch);
  await page.waitForFunction(() => document.activeElement?.dataset?.col === 'pvk', null, { timeout: 3000 });
  assert.deepEqual(errors, [], 'без помилок сторінки');
  await context.close();

  // 4. Частковий збій: оболонка є, «Колонки» кинули виняток — запасні картки без ВЛАСН і ССО, кнопки
  // верхньої смуги зі стилями оболонки, без дубля «Зв’язку»; після «додому» фокус на картці модуля.
  const broken = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await broken.route(/\/launcher-columns\.js(\?|$)/u, async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: `throw new Error('synthetic columns failure');\n${await response.text()}` });
  });
  const fallback = await startPage(broken);
  await fallback.page.waitForSelector('#view-start.hud-failed.hud-shell');
  await dismissOnboarding(fallback.page);
  const look = await fallback.page.evaluate(() => {
    const shown = node => Boolean(node) && getComputedStyle(node).display !== 'none' && node.getClientRects().length > 0;
    const tool = document.querySelector('.hud-top .ew-start-tools .btn');
    return {
      ready: document.getElementById('view-start').classList.contains('hud-ready'),
      custom: shown(document.querySelector('.branch-card[data-branch="custom"]')),
      sso: shown(document.querySelector('.branch-card[data-branch="sso"]')),
      air: shown(document.querySelector('.branch-card[data-branch="air"]')),
      devBanner: shown(document.querySelector('.start-box .dev-banner')),
      toolRadius: tool ? getComputedStyle(tool).borderRadius : '',
    };
  });
  assert.equal(look.ready, false);
  assert.equal(look.air, true, 'запасні картки видно');
  assert.equal(look.custom, false, 'ВЛАСН без відомого лічильника схована й на запасному екрані');
  assert.equal(look.sso, false);
  assert.equal(look.devBanner, false, '«Зв’язок» лише в нижній смузі');
  assert.equal(look.toolRadius, '999px', 'кнопки верхньої смуги — пігулки оболонки');
  await fallback.page.click('.branch-card[data-branch="air"]');
  await fallback.page.frameLocator('#frame-air').locator('#ew-launcher-home').click({ timeout: 60000 });
  await fallback.page.waitForFunction(() => document.activeElement?.matches?.('.branch-card[data-branch="air"]'), null, { timeout: 3000 });
  assert.deepEqual(fallback.errors, ['synthetic columns failure']);
  await broken.close();
  console.log('launcher-start browser gate: ok');
} finally {
  await browser.close();
}
