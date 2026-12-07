// Шар стандарту EasyWAR 3.0 (src/tactical-3.css): синхронність токенів, підключення останнім,
// і «храповик»: нових файлів із розмиттям під панелями не додаємо (DS-001, DS-012).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const css = readFileSync('src/tactical-3.css', 'utf8');
const tokens = JSON.parse(readFileSync('docs/design-system/DESIGN_TOKENS.json', 'utf8'));

test('кольори шару збігаються з DESIGN_TOKENS.json (темна тема)', () => {
  for (const [name, { value }] of Object.entries(tokens.themes.dark.color)) {
    const m = css.match(new RegExp(`--tp-${name}:\\s*(#[0-9A-Fa-f]{6})`));
    assert.ok(m, `немає --tp-${name}`);
    assert.equal(m[1].toUpperCase(), value.toUpperCase(), name);
  }
});

test('шар підключено останнім стилем на робочих сторінках', () => {
  const pages = { 'src/air.html': './tactical-3.css', 'src/rocket.html': './tactical-3.css',
    'src/artillery.html': './tactical-3.css', 'src/workspace/index.html': '../tactical-3.css' };
  for (const [page, href] of Object.entries(pages)) {
    const html = readFileSync(page, 'utf8');
    const links = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
    assert.equal(links.at(-1), href, page);
    const after = html.slice(html.lastIndexOf(`href="${href}"`));
    assert.doesNotMatch(after, /<style[\s>]/, `${page}: після шару не має бути <style>`);
  }
});

test('шар прибирає розмиття, тіні тексту, фото-фон і світіння; лишає фокус', () => {
  assert.match(css, /backdrop-filter:\s*none\s*!important/);
  assert.match(css, /text-shadow:\s*none\s*!important/);
  assert.match(css, /background-image:\s*none\s*!important/);
  assert.match(css, /--ew-glow:\s*transparent/);
  assert.match(css, /:focus-visible[^{]*\{[^}]*outline:\s*2px solid/);
  assert.match(css, /data-ds="legacy"/);
  // шар сам не світиться: жодної кольорової тіні з розсіюванням
  for (const m of css.matchAll(/box-shadow:\s*([^;]+);/g)) {
    assert.doesNotMatch(m[1], /color-mix|--accent|--app|--ew-glow|--th-glow|#[0-9a-f]{3,6}/i, m[0]);
  }
});

// Файли, де розмиття ще лишилося на 07.12.2026 (знешкоджене шаром або поза робочими екранами).
// Список можна лише скорочувати; новий файл із backdrop-filter — порушення DS-001.
const BLUR_BASELINE = new Set([
  'src/air.html', 'src/aircraft-viewer.html', 'src/artillery.css', 'src/dashboard-layout.css',
  'src/dashboard-module-catalog.css', 'src/index.html', 'src/launcher-hud.css', 'src/launcher-tools.css',
  'src/map.css', 'src/profile-gate.css', 'src/public/module-editor.js', 'src/public/rocket-refs.js',
  'src/rocket.html', 'src/startup-splash.css', 'src/udshv-dashboard.css', 'src/ui-kit.css',
  'src/workspace/easybase/easybase.css', 'src/workspace/easyfly/easyfly.css', 'src/workspace/workspace.css',
]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (p === path.join('src', 'models') || name === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(css|html|js)$/.test(name)) out.push(p.split(path.sep).join('/'));
  }
  return out;
}

test('храповик DS-001: нових файлів із backdrop-filter немає', () => {
  const found = walk('src').filter((f) => f !== 'src/tactical-3.css' && /backdrop-filter/.test(readFileSync(f, 'utf8')));
  const extra = found.filter((f) => !BLUR_BASELINE.has(f));
  assert.deepEqual(extra, [], 'нові файли з розмиттям: приберіть або обґрунтуйте в docs/design-system/GAP_ANALYSIS.md');
});

test('«Офіс» (EasyDoc, EasyGreen, EasySlide) шар не змінює: рішення власника 07.12.2026', () => {
  const office = ['easydoc', 'easygreen', 'easyslide'];
  for (const id of office) assert.ok(css.includes(`[data-app="${id}"]`), id);
  // кожне правило карток «Робочого середовища» оминає картки офісу
  for (const rule of css.match(/[^{}]*\.ws-card[^{}]*\{/g) || []) {
    assert.match(rule, /\.ws-card:not\(:is\(\[data-app="easydoc"\]/, rule.trim());
  }
  // глобальні правила (розмиття, тіні тексту, фокус) теж оминають офіс, а токени «Глибини» повернено
  assert.match(css, /\*:not\(:is\(\[data-app="easydoc"\][^)]*\)[^{]*\{[^}]*backdrop-filter:\s*none/);
  assert.match(css, /:focus-visible:not\(:is\(\[data-app="easydoc"\]/);
  assert.match(css, /\[data-app="easyslide"\]\)\s*\{[^}]*--dp-surface-1:\s*#111c2e/);
  // вікно редактора офісу шар не підключає
  assert.doesNotMatch(readFileSync('src/workspace/app.html', 'utf8'), /tactical-3\.css/);
});

test('РВ/УДШВ: банер «Ракетні удари», картки KPI і рядки «Тип цілі» без фото й кольорових рамок (rocket.html не змінено)', () => {
  assert.match(css, /#p-kpis \.kh\.kh::before[\s\S]*?\{[^}]*background:\s*none\s*!important/);
  assert.match(css, /#p-kpis \.kc\.ewr-kc\.ewr-kc\.ewr-kc, \.tt-row\.ewr-tt\.ewr-tt\) \{[^}]*background:\s*var\(--tp-card-fill\)\s*!important[^}]*border-color:\s*var\(--tp-card-edge\)/);
  assert.match(css, /\.kc-t\.kc-t \{[^}]*box-shadow:\s*none/);
});

test('РВ/УДШВ: картку-постер із QR у бічному меню приховано шаром (rocket.html не змінено)', () => {
  assert.match(css, /:root\.rocket-ref24:not\(\[data-ds="legacy"\]\) body \.side \.side-foot\.side-foot \{\s*display:\s*none\s*!important/);
});

test('легкий салатовий відтінок: значення як у DESIGN_TOKENS.json, контраст не нижчий за затверджену тему', async () => {
  const { contrastRatio, deltaE2000, hexToRgb, rgbToHex } = await import('../script/design-system/color-metrics.mjs');
  const dark = tokens.themes.dark.color;
  const t = tokens.tint;
  for (const name of ['background', 'surface-navigation', 'surface-card', 'surface-input']) {
    assert.ok(css.includes(`--tp-${name}: ${t[name]}`), `--tp-${name} ${t[name]} немає в шарі`);
  }
  assert.ok(css.includes(`--tp-tint: ${t.tint}`));
  assert.match(css, new RegExp(`--tp-card-fill: linear-gradient\\(180deg, color-mix\\(in srgb, var\\(--tp-tint\\) ${t.cardTopMix * 100}%`));
  const mix = (a, b, p) => rgbToHex(hexToRgb(a).map((v, i) => Math.round(v * p + hexToRgb(b)[i] * (1 - p))));
  const top = mix(t.tint, t['surface-card'], t.cardTopMix);
  for (const bg of [t['surface-card'], top]) {
    assert.ok(contrastRatio(dark['text-primary'].value, bg) >= 4.5, `текст на ${bg}`);
    assert.ok(contrastRatio(dark['text-secondary'].value, bg) >= 4.5, `вторинний текст на ${bg}`);
  }
  assert.ok(contrastRatio(dark['text-secondary'].value, t['surface-input']) >= 4.5, 'вторинний текст на полі');
  assert.ok(contrastRatio(dark['border-control'].value, t['surface-input']) >= 3, 'рамка поля');
  assert.ok(deltaE2000(t['surface-navigation'], t['surface-card']) >= 2, 'навігація ≠ картка');
  assert.ok(deltaE2000(t['surface-card'], t['surface-input']) >= 2, 'картка ≠ поле');
});

test('легка фонова картинка лише на тлі сторінки (body), картки лишаються непрозорими', () => {
  assert.match(css, /body:not\(#ds\) \{\s*background:[^;]*url\("\.\/design-art\/bg-owner\.webp"\)[^;]*var\(--tp-background\) !important/);
  assert.match(css, /background-blend-mode: normal, color, normal !important/);
  assert.ok(readFileSync('src/design-art/bg-owner.webp').length > 1000);
  assert.match(css, /\.ws-screen \{\s*background: transparent !important/);
});
