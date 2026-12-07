#!/usr/bin/env node
// Статична перевірка CSS за стандартом 3.0 (DS-012): рахує в кожному файлі src/ порушення
// DS-001 (розмиття, фото-фон), DS-008 (кольорове світіння, тінь тексту) і DS-003 (дрібний текст)
// і порівнює з базовою лінією css-baseline.json. Лічильник у файлі може лише зменшуватися
// («храповик»): новий файл із порушенням або більше порушень, ніж у базовій лінії, — помилка.
// Перевіряє *.css і вбудовані <style> у *.html. «Офіс» (EasyDoc, EasyGreen, EasySlide) не
// перевіряється за рішенням власника 07.12.2026.
//
// Запуск:
//   node script/design-system/check_css.mjs            звіт і порівняння з базовою лінією (код 1 при регресії)
//   node script/design-system/check_css.mjs --json     те саме у JSON
//   node script/design-system/check_css.mjs --write    переписати базову лінію (лише коли лічильники зменшились)
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.join(here, '..', '..');
export const BASELINE_PATH = path.join(here, 'css-baseline.json');

export const RULES = Object.freeze({
  blur: 'DS-001 розмиття під панелями (backdrop-filter)',
  photoBackground: 'DS-001/DS-002 фото або постер як фон (url(...webp|jpg|png) у background)',
  glow: 'DS-008 кольорове світіння (box-shadow/filter: drop-shadow з насиченим кольором)',
  textShadow: 'DS-008 тінь тексту (text-shadow)',
  tinyText: 'DS-003 текст менше 12 px',
  smallText: 'DS-003 робочий текст 12–13 px (вимога ≥ 14 px; підпис позначається /* ds:caption */ у блоці)',
});

/** Файли, які перевірка оминає: сам шар стандарту (містить правила-«вимикачі») і «Офіс». */
export const EXCLUDE = [
  /^src\/tactical-3\.css$/,
  /^src\/workspace\/(easydoc|easygreen|easyslide)\//,
  /^src\/public\/workspace\/(easydoc|easygreen|easyslide)\//,
];

const SKIP_DIRS = new Set(['node_modules', 'models', 'map-assets', 'fonts']);

export function listFiles(dir = 'src') {
  const out = [];
  const walk = (rel) => {
    for (const name of readdirSync(path.join(ROOT, rel))) {
      const r = `${rel}/${name}`;
      const st = statSync(path.join(ROOT, r));
      if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) walk(r); }
      else if (/\.(css|html)$/.test(name) && !EXCLUDE.some((re) => re.test(r))) out.push(r);
    }
  };
  walk(dir);
  return out.sort();
}

/** CSS-текст файлу: для HTML — лише вміст <style>, без base64 (легасі-файли великі). */
export function cssOf(file, text) {
  const src = text.replace(/url\(\s*['"]?data:[^)]*\)/g, 'url(data:)');
  if (!file.endsWith('.html')) return src;
  return [...src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
}

/** Колір насичений, якщо різниця між каналами ≥ 0,2 (чорні, сірі й білі тіні — не світіння). */
export function isSaturated(color) {
  let r, g, b;
  const hex = color.match(/^#([0-9a-f]{3,8})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join('');
    [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  } else {
    const m = color.match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    if (!m) return false;
    [r, g, b] = m.slice(1, 4).map(Number);
  }
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255 >= 0.2;
}

const COLOR_RE = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi;
const GLOW_VAR_RE = /var\(--[\w-]*(glow|accent|app|ping|neon)[\w-]*/i;

function declarations(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...clean.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)/gi)].map((m) => [m[1].toLowerCase(), m[2].trim()]);
}

/** Лічильники порушень у CSS-тексті. */
export function scanCss(css) {
  const count = Object.fromEntries(Object.keys(RULES).map((k) => [k, 0]));
  // Блок правила з позначкою /* ds:caption */ — підпис, для якого DS-003 дозволяє 12–13 px.
  const clean = css.replace(/\/\*\s*ds:caption\s*\*\//g, ' __dscaption__ ').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const block of clean.split('}')) scanBlock(block, block.includes('__dscaption__'), count);
  return count;
}

function scanBlock(css, caption, count) {
  for (const [prop, value] of declarations(css)) {
    const v = value.toLowerCase();
    if (/^(none|0|initial|unset|inherit|revert)\s*(!important)?$/.test(v)) continue;
    if (prop === 'backdrop-filter' || prop === '-webkit-backdrop-filter') count.blur++;
    else if (prop === 'text-shadow') count.textShadow++;
    else if (prop === 'box-shadow' || (prop === 'filter' && v.includes('drop-shadow'))) {
      const colors = v.match(COLOR_RE) || [];
      if (colors.some(isSaturated) || GLOW_VAR_RE.test(v)) count.glow++;
    } else if ((prop === 'background' || prop === 'background-image') && /url\([^)]*\.(webp|jpe?g|png|avif)/.test(v)) {
      count.photoBackground++;
    } else if (prop === 'font-size') {
      const px = v.match(/^([\d.]+)px/);
      const rem = v.match(/^([\d.]+)rem/);
      const size = px ? Number(px[1]) : rem ? Number(rem[1]) * 16 : null;
      if (size === null) continue;
      if (size < 12) count.tinyText++;
      else if (size < 14 && !caption) count.smallText++;
    }
  }
}

export function scanAll(files = listFiles()) {
  const result = {};
  for (const f of files) {
    const c = scanCss(cssOf(f, readFileSync(path.join(ROOT, f), 'utf8')));
    const nonZero = Object.fromEntries(Object.entries(c).filter(([, n]) => n > 0));
    if (Object.keys(nonZero).length) result[f] = nonZero;
  }
  return result;
}

export function loadBaseline(file = BASELINE_PATH) {
  return JSON.parse(readFileSync(file, 'utf8')).files;
}

/** Регресії: файл/правило, де зараз більше, ніж у базовій лінії. */
export function compare(current, baseline) {
  const regressions = [];
  const improved = [];
  for (const [file, counts] of Object.entries(current)) {
    for (const [rule, n] of Object.entries(counts)) {
      const was = baseline[file]?.[rule] ?? 0;
      if (n > was) regressions.push({ file, rule, was, now: n });
    }
  }
  for (const [file, counts] of Object.entries(baseline)) {
    for (const [rule, was] of Object.entries(counts)) {
      const now = current[file]?.[rule] ?? 0;
      if (now < was) improved.push({ file, rule, was, now });
    }
  }
  return { regressions, improved };
}

export function totals(map) {
  const t = Object.fromEntries(Object.keys(RULES).map((k) => [k, 0]));
  for (const counts of Object.values(map)) for (const [k, n] of Object.entries(counts)) t[k] += n;
  return t;
}

function main(argv) {
  const current = scanAll();
  if (argv.includes('--write')) {
    writeFileSync(BASELINE_PATH, JSON.stringify({
      note: 'Базова лінія статичної перевірки CSS (script/design-system/check_css.mjs). Лічильники можна лише зменшувати.',
      rules: RULES,
      files: current,
    }, null, 2) + '\n');
    console.log(`Базову лінію записано: ${Object.keys(current).length} файлів`);
    return 0;
  }
  const baseline = loadBaseline();
  const { regressions, improved } = compare(current, baseline);
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ totals: totals(current), baseline: totals(baseline), regressions, improved }, null, 2));
  } else {
    const t = totals(current);
    const b = totals(baseline);
    console.log('Правило | зараз | базова лінія');
    for (const k of Object.keys(RULES)) console.log(`${RULES[k]} | ${t[k]} | ${b[k]}`);
    for (const r of regressions) console.log(`РЕГРЕСІЯ ${r.file}: ${RULES[r.rule]} ${r.was} → ${r.now}`);
    if (improved.length) console.log(`Покращено ${improved.length} лічильників: оновіть базову лінію (--write).`);
  }
  return regressions.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
