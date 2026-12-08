#!/usr/bin/env node
// Генерує docs/design/tokens.json із src/tokens.css і тем модулів (формат W3C Design Tokens).
// JSON — вхід для бібліотеки Figma (змінні й режими Dark/Light); руками не редагується.
//   node script/design-tokens.mjs           записати файл
//   node script/design-tokens.mjs --check   лише перевірити, що файл актуальний (код виходу 1, якщо ні)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');

// Теми модулів, що вже беруть значення з tokens.css: модуль → файл.
export const THEME_FILES = { artillery: 'src/artillery.css', custom: 'src/custom.css' };

const GROUPS = [
  [/^text-/, 'text', 'dimension'],
  [/^space-/, 'space', 'dimension'],
  [/^radius-/, 'radius', 'dimension'],
  [/^dur-/, 'duration', 'duration'],
  [/^ease-/, 'easing', 'cubicBezier'],
  [/^font-/, 'font', 'fontFamily'],
];

export function parseTokens(css) {
  const out = {};
  for (const m of css.matchAll(/(--ds-[\w-]+)\s*:\s*([^;]+);/g)) out[m[1].slice(5)] = m[2].trim();
  return out;
}

function themeBlocks(css) {
  const out = {};
  for (const m of css.matchAll(/:root(\[data-theme="light"\])?\s*\{([^}]*)\}/g)) {
    const mode = m[1] ? 'light' : 'dark';
    const vars = (out[mode] ??= {});
    for (const d of m[2].matchAll(/--([\w-]+)\s*:\s*var\(--ds-([\w-]+)\)\s*;/g)) vars[d[1]] = d[2];
  }
  return out;
}

const toValue = (type, raw) => {
  if (type === 'dimension') return raw;
  if (type === 'duration') return `${Math.round(parseFloat(raw) * 1000)}ms`;
  if (type === 'cubicBezier') return raw.match(/[-\d.]+/g).map(Number);
  if (type === 'fontFamily') return raw.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
  return raw;
};

export function buildTokens(tokensCss, themes) {
  const ds = parseTokens(tokensCss);
  const doc = { $description: 'EasyWAR design tokens. Згенеровано script/design-tokens.mjs із src/tokens.css; не редагувати.', color: {}, themes: {} };
  for (const [name, raw] of Object.entries(ds)) {
    const g = GROUPS.find(([re]) => re.test(name));
    if (g) (doc[g[1]] ??= {})[name.replace(g[0], '')] = { $type: g[2], $value: toValue(g[2], raw) };
    else doc.color[name] = { $type: 'color', $value: raw };
  }
  for (const [module, css] of Object.entries(themes)) {
    const modes = themeBlocks(css);
    doc.themes[module] = {};
    for (const [mode, vars] of Object.entries(modes)) {
      // Світла тема перевизначає лише частину назв: решта успадковується з темної.
      const merged = mode === 'light' ? { ...modes.dark, ...vars } : vars;
      doc.themes[module][mode] = Object.fromEntries(Object.entries(merged).map(([k, ref]) => [k, { $type: 'color', $value: `{color.${ref}}` }]));
    }
  }
  return JSON.stringify(doc, null, 2) + '\n';
}

export function currentTokensJson() {
  return buildTokens(read('src/tokens.css'), Object.fromEntries(Object.entries(THEME_FILES).map(([k, f]) => [k, read(f)])));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = new URL('docs/design/tokens.json', root);
  const json = currentTokensJson();
  if (process.argv.includes('--check')) {
    let old = '';
    try { old = readFileSync(target, 'utf8'); } catch {}
    if (old !== json) { console.error('docs/design/tokens.json застарів: запусти node script/design-tokens.mjs'); process.exit(1); }
    console.log('tokens.json актуальний');
  } else {
    writeFileSync(target, json);
    console.log('docs/design/tokens.json оновлено');
  }
}
