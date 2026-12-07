// Компонент KPI стандарту 3.0 (DS-010, docs/design-system/KPI_COMPONENTS.md): чиста логіка.
// Bullet graph замість прогрес-кілець: смуги допуску (градації сірого), брусок значення, риска цілі.
// Стан — за STATUS_SYSTEM.md: форма + символ + слово; колір лише допоміжний і лише не для норми.

/** Стани і три їхні носії (форма, символ, слово). */
export const KPI_STATES = Object.freeze({
  norm: Object.freeze({ shape: 'circle', symbol: '', word: 'Норма' }),
  warning: Object.freeze({ shape: 'triangle', symbol: '!', word: 'Увага' }),
  critical: Object.freeze({ shape: 'diamond', symbol: '×', word: 'Критично' }),
  unknown: Object.freeze({ shape: 'ring', symbol: '?', word: 'Немає даних' }),
  counter: Object.freeze({ shape: 'none', symbol: '', word: 'Ціль не задана' }),
});

export const DIRECTIONS = Object.freeze(['higher', 'lower', 'neutral']);

const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const clampPct = (v, max) => (max > 0 ? Math.round(Math.min(100, Math.max(0, (v / max) * 100)) * 100) / 100 : 0);

/** Число українською: пробіл у тисячах, кома в дробовій частині. */
export function formatNumber(value, digits = 0) {
  if (value === null) return '—';
  const fixed = Math.abs(value).toFixed(digits).split('.');
  const int = fixed[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${value < 0 ? '−' : ''}${int}${fixed[1] ? `,${fixed[1]}` : ''}`;
}

/** Оцінка значення відносно цілі й допуску з урахуванням «напрямку добра». */
export function evaluate(value, target, tolerance = 0, direction = 'higher') {
  if (value === null) return 'unknown';
  if (target === null) return 'counter';
  const tol = Math.max(0, tolerance ?? 0);
  if (direction === 'lower') return value <= target ? 'norm' : value <= target + tol ? 'warning' : 'critical';
  if (direction === 'neutral') {
    const gap = Math.abs(value - target);
    return gap <= tol ? 'norm' : gap <= tol * 2 ? 'warning' : 'critical';
  }
  return value >= target ? 'norm' : value >= target - tol ? 'warning' : 'critical';
}

/** Смуги допуску від 0 до максимуму шкали; рівень 0 — погано, 1 — прийнятно, 2 — добре. */
export function bands(target, tolerance, direction, max) {
  if (target === null || max <= 0) return [];
  const tol = Math.max(0, tolerance ?? 0);
  const pct = (v) => clampPct(v, max);
  let cuts;
  if (direction === 'lower') cuts = [[0, target, 2], [target, target + tol, 1], [target + tol, max, 0]];
  else if (direction === 'neutral') cuts = [[0, target - tol * 2, 0], [target - tol * 2, target - tol, 1], [target - tol, target + tol, 2], [target + tol, target + tol * 2, 1], [target + tol * 2, max, 0]];
  else cuts = [[0, target - tol, 0], [target - tol, target, 1], [target, max, 2]];
  return cuts
    .map(([from, to, level]) => ({ from: pct(Math.max(0, from)), to: pct(Math.min(max, to)), level }))
    .filter((b) => b.to > b.from);
}

/** Зміна від попереднього періоду: символ і слово за знаком, тон — за оцінкою поточного стану. */
export function change(value, previous, state, unit = '', digits = 0) {
  if (value === null || previous === null) return null;
  const delta = value - previous;
  const symbol = delta > 0 ? '▲' : delta < 0 ? '▼' : '■';
  const word = delta > 0 ? 'зросло' : delta < 0 ? 'впало' : 'без змін';
  const sign = delta > 0 ? '+' : '';
  return { delta, symbol, word, text: `${sign}${formatNumber(delta, digits)}${unit ? ` ${unit}` : ''}`, tone: state === 'warning' || state === 'critical' ? state : 'neutral' };
}

/**
 * Модель KPI. Обов'язкові: title, value, unit, period. target/tolerance — якщо є план.
 * Без одиниці, періоду й цілі показник — «лічильник» без оцінки стану (KPI_COMPONENTS.md §1).
 */
export function kpiModel(input = {}) {
  const value = num(input.value);
  const target = num(input.target);
  const tolerance = num(input.tolerance) ?? 0;
  const previous = num(input.previous);
  const direction = DIRECTIONS.includes(input.direction) ? input.direction : 'higher';
  const digits = Number.isInteger(input.digits) ? input.digits : 0;
  const unit = String(input.unit ?? '').trim();
  const period = String(input.period ?? '').trim();
  const missing = ['title', 'unit', 'period'].filter((k) => !String(input[k] ?? '').trim());
  const state = missing.length ? (value === null ? 'unknown' : 'counter') : evaluate(value, target, tolerance, direction);
  const maxCandidates = [num(input.max), value, target === null ? null : target + tolerance * (direction === 'neutral' ? 2 : 1) * 1.25, 1].filter((v) => v !== null);
  const max = num(input.max) ?? Math.max(...maxCandidates);
  const s = KPI_STATES[state];
  return {
    title: String(input.title ?? '').trim(),
    unit,
    period,
    direction,
    value,
    target,
    tolerance,
    max,
    missing,
    isKpi: missing.length === 0 && target !== null,
    state,
    shape: s.shape,
    symbol: s.symbol,
    word: s.word,
    valueText: formatNumber(value, digits),
    targetText: target === null ? 'ціль не задана' : `ціль ${formatNumber(target, digits)}${tolerance ? ` ± ${formatNumber(tolerance, digits)}` : ''}`,
    valuePct: value === null ? 0 : clampPct(value, max),
    targetPct: target === null ? null : clampPct(target, max),
    bands: bands(target, tolerance, direction, max),
    change: change(value, previous, state, unit, digits),
  };
}

/** Текст для aria-label: усе, що компонент показує, словами. */
export function kpiLabel(m) {
  const parts = [m.title, `${m.valueText}${m.unit ? ` ${m.unit}` : ''}`, m.period, m.targetText, m.word];
  if (m.change) parts.push(`${m.change.word} на ${m.change.text}`);
  return parts.filter(Boolean).join(', ');
}
