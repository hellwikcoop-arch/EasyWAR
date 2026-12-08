// Компонент KPI стандарту 3.0 (bullet graph): src/kpi-bullet-core.js, src/kpi-bullet.js, src/kpi-bullet.css.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate, bands, change, kpiModel, kpiLabel, formatNumber, KPI_STATES } from '../src/kpi-bullet-core.js';

test('оцінка з урахуванням напрямку добра', () => {
  assert.equal(evaluate(60, 60, 5, 'higher'), 'norm');
  assert.equal(evaluate(56, 60, 5, 'higher'), 'warning');
  assert.equal(evaluate(54, 60, 5, 'higher'), 'critical');
  assert.equal(evaluate(3, 4, 2, 'lower'), 'norm');
  assert.equal(evaluate(6, 4, 2, 'lower'), 'warning');
  assert.equal(evaluate(7, 4, 2, 'lower'), 'critical');
  assert.equal(evaluate(52, 50, 2, 'neutral'), 'norm');
  assert.equal(evaluate(null, 50, 2), 'unknown');
  assert.equal(evaluate(5, null, 2), 'counter');
});

test('кожен стан має форму, символ і слово (STATUS_SYSTEM.md)', () => {
  for (const [key, s] of Object.entries(KPI_STATES)) {
    assert.ok(s.word, key);
    assert.ok(s.shape, key);
  }
  assert.equal(KPI_STATES.warning.symbol, '!');
  assert.equal(KPI_STATES.critical.symbol, '×');
  assert.equal(KPI_STATES.unknown.symbol, '?');
});

test('смуги допуску: погано · прийнятно · добре, у межах шкали', () => {
  assert.deepEqual(bands(60, 5, 'higher', 100), [{ from: 0, to: 55, level: 0 }, { from: 55, to: 60, level: 1 }, { from: 60, to: 100, level: 2 }]);
  assert.deepEqual(bands(4, 2, 'lower', 10).map((b) => b.level), [2, 1, 0]);
  assert.deepEqual(bands(null, 2, 'higher', 10), []);
});

test('колір зміни — за оцінкою стану, а не за знаком', () => {
  assert.deepEqual(change(48, 44, 'critical', 'од.'), { delta: 4, symbol: '▲', word: 'зросло', text: '+4 од.', tone: 'critical' });
  assert.equal(change(48, 52, 'norm').tone, 'neutral');
  assert.equal(change(48, 48, 'norm').word, 'без змін');
  assert.equal(change(48, null, 'norm'), null);
});

test('без одиниці, періоду чи цілі показник — лічильник без оцінки', () => {
  const noTarget = kpiModel({ title: 'Укомплектованість', value: 87, unit: '%', period: 'на зараз', max: 100 });
  assert.equal(noTarget.state, 'counter');
  assert.equal(noTarget.isKpi, false);
  assert.equal(noTarget.targetText, 'ціль не задана');
  const noPeriod = kpiModel({ title: 'Вильоти', value: 48, unit: 'од.', target: 60 });
  assert.equal(noPeriod.state, 'counter');
  assert.deepEqual(noPeriod.missing, ['period']);
});

test('повний KPI: значення, ціль, допуск, позиції на шкалі й текст для читача екрана', () => {
  const m = kpiModel({ title: 'Вильоти', value: 48, unit: 'од.', period: 'за добу', target: 60, tolerance: 5, previous: 44 });
  assert.equal(m.isKpi, true);
  assert.equal(m.state, 'critical');
  assert.ok(m.max >= 60);
  assert.ok(m.targetPct > m.valuePct);
  assert.equal(m.targetText, 'ціль 60 ± 5');
  assert.equal(kpiLabel(m), 'Вильоти, 48 од., за добу, ціль 60 ± 5, Критично, зросло на +4 од.');
  assert.equal(formatNumber(12345.5, 1), '12 345,5');
  assert.equal(formatNumber(-3), '−3');
});

test('CSS: без світіння й кольорових смуг допуску, брусок ≥ 8 px, текст ≥ 12 px', () => {
  const css = readFileSync('src/kpi-bullet.css', 'utf8');
  assert.doesNotMatch(css, /backdrop-filter|text-shadow|drop-shadow/);
  assert.match(css, /\.kpi-b-bar\s*\{[^}]*height:\s*8px/);
  assert.match(css, /\.kpi-b-target\s*\{[^}]*width:\s*2px/);
  for (const level of [0, 1, 2]) assert.doesNotMatch(css.match(new RegExp(`level-${level}\\s*\\{[^}]*\\}`))[0], /status/);
  for (const m of css.matchAll(/font-size:\s*(\d+)px/g)) assert.ok(Number(m[1]) >= 12, m[0]);
});
