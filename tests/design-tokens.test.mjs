import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { contrastRatio, deltaE2000, simulateCvd, hexToRgb } from '../script/design-system/color-metrics.mjs';
import { loadTokens, checkTheme, renderMarkdown } from '../script/design-system/check_tokens.mjs';

test('метрики кольору: контраст WCAG, ΔE2000, симуляції', () => {
  assert.equal(Math.round(contrastRatio('#FFFFFF', '#000000')), 21);
  assert.equal(Math.round(contrastRatio('#777777', '#FFFFFF') * 100) / 100, 4.48);
  assert.equal(Math.round(deltaE2000('#FF0000', '#FF0000')), 0);
  assert.ok(deltaE2000('#FF0000', '#00FF00') > 50);
  assert.equal(simulateCvd('#808080', 'deuteranopia').toLowerCase().slice(0, 3), '#80'.slice(0, 3));
  assert.deepEqual(hexToRgb('#1A1C1F'), [26, 28, 31]);
  assert.throws(() => hexToRgb('#12'));
});

test('DESIGN_TOKENS.json: усі обов’язкові пари темної теми проходять', () => {
  const tokens = loadTokens();
  assert.equal(tokens.status, 'approved-dark');
  assert.equal(tokens.themes.dark.color['border-control'].value, '#8A919B');
  const res = checkTheme(tokens, 'dark');
  assert.ok(res.rows.length > 20);
  assert.deepEqual(res.failures.map((r) => r.pair), [], JSON.stringify(res.failures));
  const md = renderMarkdown(res, 'dark');
  assert.match(md, /text-primary \/ surface-card/);
});

test('DESIGN_TOKENS.json: незадані теми позначені', () => {
  const tokens = loadTokens();
  assert.equal(checkTheme(tokens, 'light').skipped, 'light');
  assert.equal(tokens.themes['high-contrast'].status, 'not-defined');
});

test('docs/design-system: дев’ять файлів структури власника існують і написані українською', () => {
  const files = ['DESIGN_STANDARD.md', 'DESIGN_TOKENS.json', 'STATUS_SYSTEM.md', 'KPI_COMPONENTS.md', 'ACCESSIBILITY.md',
    'NOTIFICATION_POLICY.md', 'ACCEPTANCE_CRITERIA.md', 'VALIDATION_PROTOCOL.md', 'REFERENCES.md'];
  for (const f of files) assert.ok(existsSync(`docs/design-system/${f}`), f);
  const std = readFileSync('docs/design-system/DESIGN_STANDARD.md', 'utf8');
  for (const id of ['DS-001', 'DS-012']) assert.match(std, new RegExp(id));
  // Застереження розділу 6 мають бути збережені.
  assert.match(std, /ISA|IEC|MIL-STD|ISO/);
  assert.match(std, /85\s?%/);
  assert.match(std, /20 px/);
  const refs = readFileSync('docs/design-system/REFERENCES.md', 'utf8');
  assert.match(refs, /неперевірен/i);
  const ac = readFileSync('docs/design-system/ACCEPTANCE_CRITERIA.md', 'utf8');
  assert.equal((ac.match(/^- \[ \]/gm) || []).length, 19, 'Quality Gate має рівно 19 критеріїв');
});
