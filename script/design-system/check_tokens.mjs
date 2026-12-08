#!/usr/bin/env node
// Числова перевірка DESIGN_TOKENS.json: контраст WCAG 2.2, ΔE2000 між сусідніми
// поверхнями і статусами, симуляції порушень кольорового зору.
// Запуск: node script/design-system/check_tokens.mjs [--json]
// Код виходу 1, якщо хоч одна обов'язкова пара не проходить.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { contrastRatio, deltaE2000, simulateCvd, round } from './color-metrics.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const TOKENS_PATH = path.join(here, '..', '..', 'docs', 'design-system', 'DESIGN_TOKENS.json');

export function loadTokens(file = TOKENS_PATH) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Повертає { rows, failures } для теми. */
export function checkTheme(tokens, themeName = 'dark') {
  const theme = tokens.themes[themeName];
  if (!theme || theme.status === 'not-defined') return { rows: [], failures: [], skipped: themeName };
  const c = Object.fromEntries(Object.entries(theme.color).map(([k, v]) => [k, v.value]));
  const lim = tokens.checks;
  const rows = [];
  const push = (group, pair, metric, value, min, required = true) => {
    const ok = value >= min;
    rows.push({ group, pair, metric, value: round(value), min, ok, required });
  };
  const surfaces = ['background', 'surface-navigation', 'surface-card', 'surface-input'];
  for (const s of surfaces) {
    push('Текст', `text-primary / ${s}`, 'контраст', contrastRatio(c['text-primary'], c[s]), lim['text-on-surface-min']);
    push('Текст', `text-secondary / ${s}`, 'контраст', contrastRatio(c['text-secondary'], c[s]), lim['text-on-surface-min']);
    push('Графіка', `border-control / ${s}`, 'контраст', contrastRatio(c['border-control'], c[s]), lim['graphics-on-surface-min']);
    push('Графіка', `status-warning / ${s}`, 'контраст', contrastRatio(c['status-warning'], c[s]), lim['graphics-on-surface-min']);
    push('Графіка', `status-critical / ${s}`, 'контраст', contrastRatio(c['status-critical'], c[s]), lim['graphics-on-surface-min']);
  }
  push('Текст на заливці статусу', 'background / status-warning', 'контраст', contrastRatio(c.background, c['status-warning']), lim['text-on-surface-min']);
  push('Текст на заливці статусу', 'background / status-critical', 'контраст', contrastRatio(c.background, c['status-critical']), lim['text-on-surface-min']);
  for (let i = 0; i < surfaces.length - 1; i += 1) {
    const a = surfaces[i];
    const b = surfaces[i + 1];
    push('Поверхні', `${a} / ${b}`, 'ΔE2000', deltaE2000(c[a], c[b]), lim['surface-step-min-deltaE'], Boolean(lim['surface-step-required']));
  }
  push('Статуси', 'status-warning / status-critical', 'ΔE2000', deltaE2000(c['status-warning'], c['status-critical']), lim['status-pair-min-deltaE']);
  for (const kind of ['protanopia', 'deuteranopia', 'tritanopia']) {
    const w = simulateCvd(c['status-warning'], kind);
    const k = simulateCvd(c['status-critical'], kind);
    push(`Симуляція: ${kind}`, `status-warning (${w}) / status-critical (${k})`, 'ΔE2000', deltaE2000(w, k), lim['status-pair-cvd-min-deltaE']);
    push(`Симуляція: ${kind}`, `status-warning (${w}) / surface-card`, 'контраст', contrastRatio(w, c['surface-card']), lim['graphics-on-surface-min']);
    push(`Симуляція: ${kind}`, `status-critical (${k}) / surface-card`, 'контраст', contrastRatio(k, c['surface-card']), lim['graphics-on-surface-min']);
  }
  const failures = rows.filter((r) => r.required && !r.ok);
  return { rows, failures };
}

export function renderMarkdown(result, themeName) {
  const lines = [`### Тема «${themeName}»`, '', '| Група | Пара | Метрика | Значення | Мінімум | Результат |', '|---|---|---|---|---|---|'];
  for (const r of result.rows) {
    const mark = r.ok ? 'проходить' : r.required ? '**НЕ проходить**' : 'нижче порогу (довідково)';
    lines.push(`| ${r.group} | ${r.pair} | ${r.metric} | ${r.value} | ${r.min} | ${mark} |`);
  }
  return lines.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const tokens = loadTokens();
  let bad = 0;
  for (const theme of Object.keys(tokens.themes)) {
    const res = checkTheme(tokens, theme);
    if (res.skipped) {
      console.log(`Тема «${theme}»: не задана, пропущено.`);
      continue;
    }
    if (process.argv.includes('--json')) console.log(JSON.stringify(res, null, 2));
    else console.log(renderMarkdown(res, theme), '\n');
    bad += res.failures.length;
  }
  console.log(bad ? `Не проходять: ${bad}` : 'Усі обов\'язкові пари проходять.');
  process.exit(bad ? 1 : 0);
}
