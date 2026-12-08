// Компонент KPI стандарту 3.0: DOM-рендер bullet graph за моделлю з kpi-bullet-core.js.
// Стилі — src/kpi-bullet.css (лише токени --tp-*, без світіння й кольорових смуг).
import { kpiLabel, kpiModel } from './kpi-bullet-core.js';

function node(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Рендерить KPI: приймає вхід kpiModel або готову модель. Повертає елемент .kpi-b. */
export function renderKpiBullet(input, doc = globalThis.document) {
  const m = input && 'bands' in input && 'state' in input ? input : kpiModel(input);
  const root = node(doc, 'figure', `kpi-b is-${m.state}`);
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', kpiLabel(m));
  root.dataset.state = m.state;

  const head = node(doc, 'figcaption', 'kpi-b-head');
  head.append(node(doc, 'span', 'kpi-b-title', m.title), node(doc, 'span', 'kpi-b-meta', [m.unit, m.period].filter(Boolean).join(' · ')));

  const row = node(doc, 'div', 'kpi-b-row');
  const value = node(doc, 'strong', 'kpi-b-value', m.valueText);
  if (m.unit) value.append(node(doc, 'small', 'kpi-b-unit', ` ${m.unit}`));
  const status = node(doc, 'span', `kpi-b-status shape-${m.shape}`);
  if (m.shape !== 'none') status.append(node(doc, 'i', 'kpi-b-mark', m.symbol));
  status.append(node(doc, 'span', 'kpi-b-word', m.word));
  // «Ціль не задана» показує рядок під шкалою; вдруге поруч зі значенням не повторюємо
  row.append(value);
  if (m.state !== 'counter') row.append(status);

  const graph = node(doc, 'div', 'kpi-b-graph');
  graph.setAttribute('aria-hidden', 'true');
  for (const b of m.bands) {
    const band = node(doc, 'span', `kpi-b-band level-${b.level}`);
    band.style.left = `${b.from}%`;
    band.style.width = `${b.to - b.from}%`;
    graph.append(band);
  }
  const bar = node(doc, 'span', 'kpi-b-bar');
  bar.style.width = `${m.valuePct}%`;
  graph.append(bar);
  if (m.targetPct !== null) {
    const tick = node(doc, 'span', 'kpi-b-target');
    tick.style.left = `${m.targetPct}%`;
    graph.append(tick);
  }

  const foot = node(doc, 'div', 'kpi-b-foot');
  foot.append(node(doc, 'span', 'kpi-b-goal', m.targetText));
  if (m.change) {
    const ch = node(doc, 'span', `kpi-b-change tone-${m.change.tone}`, `${m.change.symbol} ${m.change.word} ${m.change.text}`);
    foot.append(ch);
  }
  root.append(head, row, graph, foot);
  return root;
}
