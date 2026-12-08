// easyBASE, вкладка «Файли» (DOM): плитки файлів теки з виглядом прототипу (значок, назва, рядок формату,
// стан E1/E2, «Використовують модулі: …», «додано, бо потрібен модулю «…»», додані стовпці) і панель
// «Стовпці» відкритого аркуша (роль і стан кожної графи, «Підтвердити» / «Це не вона», «Видалити стовпець…»,
// «приховано» для особистих граф, примітка про телефони, рядок рішень без таблиць і рядок доданих стовпців,
// що вже є у файлі, — обидва з «Забути»). Моделі дає
// easybase-files-core.js; дії передає tables.js (вкладка «Таблиці»), рішення зберігає дашборд теки в
// документі теки. Файл користувача тут не змінюється. DOM лише через createElement і textContent.
// Перевірка — tests/easybase-files-core.test.mjs і текстові контракти tests/workspace-tables.test.mjs.
import { icon } from './easybase-charts.js';
import { el } from './easybase-emblem.js';
import { FILES_TEXT, fileTile, neededText, usedByText } from './easybase-files-core.js';

// Значок без кольору як єдиного носія: кожен стан має іконку й слово.
const CHIP_ICON = { good: 'ok', warn: 'warn', bad: 'bad', neutral: 'neutral', accent: 'info', confirmed: 'ok', proposed: 'info', ambiguous: 'warn', unknown: 'neutral' };
const quote = text => `«${text}»`;

/** Значок стану: іконка й слово (`eb-chip eb-chip--<тон>`). */
export function stateChip(tone, text) {
  return el('span', { class: `eb-chip eb-chip--${tone}` }, icon(CHIP_ICON[tone] ?? 'neutral'), el('span', { text }));
}

function action(cls, text, fk, onClick, more = {}) {
  return el('button', { type: 'button', class: cls, text, 'data-fk': fk, onclick: onClick, ...more });
}

/**
 * Вміст вкладки «Файли»: заголовок, рядок рішень без таблиць і плитки. `files` — скан теки; `info` —
 * filesInfo(...) з дашборда або null (ще читає); `actions(file)` — кнопки плитки («Відкрити», «Відкрити в …»);
 * `onForget()` — «Забути» рішення для таблиць, яких немає в теці.
 */
export function filesBlock({ files = [], info = null, folderLabel = '', loading = false, actions = () => [], onForget = null } = {}) {
  const head = el('div', { class: 'eb-head eb-files-head' },
    el('div', { class: 'eb-head-main' },
      el('div', {}, el('h2', { class: 'eb-head-title', text: FILES_TEXT.title }),
        el('p', { class: 'eb-head-sub', text: `Тека ${quote(folderLabel)} · файлів: ${files.length}` }))));
  const orphans = info?.orphans && onForget
    ? el('div', { class: 'eb-strip', role: 'note' }, icon('warn'), el('span', { text: `${info.orphans.text}.` }),
      action('eb-btn eb-btn--sm', FILES_TEXT.forget, 'files-forget', onForget, { 'aria-label': `${FILES_TEXT.forget}: ${info.orphans.text}` }))
    : null;
  const tiles = files.map(file => fileArticle(file, info ? info.files.get(String(file.name).toLocaleLowerCase('uk')) ?? null : null, actions(file)));
  const own = (info?.own ?? []).map(ownArticle);
  return [
    head,
    !info && loading ? el('p', { class: 'eb-note eb-note--sm', role: 'status', text: FILES_TEXT.loading }) : null,
    orphans,
    el('div', { class: 'eb-files' }, tiles, own),
  ];
}

function fileArticle(file, info, actions) {
  const tile = fileTile(file, info);
  return el('article', { class: 'eb-file', 'data-file': tile.name },
    el('div', { class: 'eb-file-icon', 'aria-hidden': 'true', text: tile.icon }),
    el('div', { class: 'eb-file-main' },
      el('h4', { class: 'eb-file-name', text: tile.name }),
      el('p', { class: 'eb-file-line', text: tile.line }),
      tile.hint ? el('p', { class: 'eb-file-hint', text: tile.hint }) : null,
      tile.error ? el('p', { class: 'eb-file-hint', text: tile.error }) : null,
      tile.used ? el('p', { class: 'eb-file-line eb-file-used', text: tile.used }) : null,
      tile.needed.length ? el('p', { class: 'eb-file-line' }, tile.needed.map(text => el('span', { class: 'eb-newcol', text }))) : null,
      tile.added ? el('p', { class: 'eb-file-line', text: tile.added }) : null,
      tile.inFile ? el('p', { class: 'eb-file-line eb-file-infile', text: tile.inFile }) : null),
    stateChip(tile.tone, tile.state),
    el('div', { class: 'eb-file-actions' }, actions));
}

/** Окрема таблиця модуля, якої ще немає в теці (стовпці збережено лише в easyBASE). */
function ownArticle(row) {
  return el('article', { class: 'eb-file is-own', 'data-file': row.name },
    el('div', { class: 'eb-file-icon', 'aria-hidden': 'true' }, icon('table')),
    el('div', { class: 'eb-file-main' },
      el('h4', { class: 'eb-file-name', text: row.name }),
      el('p', { class: 'eb-file-line', text: row.summary }),
      el('p', { class: 'eb-file-hint', text: row.hint }),
      row.needed.length ? el('p', { class: 'eb-file-line' }, row.needed.map(title => el('span', { class: 'eb-newcol', text: neededText(title) }))) : null,
      el('p', { class: 'eb-file-line eb-file-used', text: usedByText(row.usedBy) })));
}

/** «Можна побудувати зараз: …» — назви модулів жирним, як у прототипі (`canParts`; інакше — рядок `can`). */
export function canLine(column) {
  if (column.canParts) return el('p', { class: 'eb-col-can' }, column.canParts.lead, el('b', { text: column.canParts.titles }), '.');
  return column.can ? el('p', { class: 'eb-col-can', text: column.can }) : null;
}

/** Рядок «Додані в easyBASE стовпці вже є у файлі: …» з «Забути» (`inFileStrip`); `fk` — ключ кнопки. */
export function inFileNote(strip, fk, onForget) {
  if (!strip) return null;
  return el('div', { class: 'eb-strip eb-strip--info', role: 'note' }, icon('info'), el('span', { text: strip.text }),
    onForget ? action('eb-btn eb-btn--sm', strip.forget, fk, () => onForget(strip.ids), { 'aria-label': strip.label }) : null);
}

/**
 * Панель «Стовпці» відкритого аркуша. `panel` — columnsPanel(...) або null (аркуш не форма); `loading` — ядро
 * ще читає теку; `open` — розгорнуто; дії: `onToggle()`, `onRole(column, 'confirmed' | 'rejected')`,
 * `onDelete(column)` («Видалити стовпець…» — попередження дашборда), `onRestore(item)`, `onForget()`,
 * `onForgetAdded(ids)`. Кнопки мають `data-fk` (фокус повертається після оновлення).
 */
export function columnsBlock({ panel = null, loading = false, open = false, sheet = '', onToggle, onRole, onDelete = null, onRestore, onForget, onForgetAdded = null } = {}) {
  const bodyId = 'ws-tables-columns-body';
  const summary = panel ? panel.summary : loading ? `${FILES_TEXT.columns} · ${FILES_TEXT.loading}` : FILES_TEXT.columns;
  const toggle = action('eb-btn eb-btn--sm eb-cols-toggle', `${open ? '▾' : '▸'} ${summary}`, 'cols-toggle', onToggle,
    { 'aria-expanded': String(open), 'aria-controls': bodyId });
  const box = el('section', { class: 'eb-cat eb-file-view ws-tables-columns', 'aria-label': `${FILES_TEXT.columns}: аркуш ${quote(sheet)}` }, toggle);
  if (!open) return box;
  const body = el('div', { class: 'eb-cat', id: bodyId });
  box.append(body);
  if (!panel) {
    body.append(el('p', { class: 'eb-note eb-note--sm', role: loading ? 'status' : null, text: loading ? FILES_TEXT.loading : FILES_TEXT.noTable }));
    return box;
  }
  const cap = el('h3', { class: 'eb-cat-group', text: `${panel.title} · ${panel.count}` });
  if (panel.caption) cap.append(el('small', { text: panel.caption }));
  body.append(cap);
  if (panel.orphans) {
    body.append(el('div', { class: 'eb-strip', role: 'note' }, icon('warn'), el('span', { text: panel.orphans.text }),
      action('eb-btn eb-btn--sm', panel.orphans.forget, 'cols-forget', onForget, { 'aria-label': `${panel.orphans.forget}: ${panel.orphans.text}` })));
  }
  const inFile = inFileNote(panel.inFile, 'cols-forget-added', onForgetAdded);
  if (inFile) body.append(inFile);
  if (panel.empty) body.append(el('p', { class: 'eb-note eb-note--sm', text: panel.empty }));
  body.append(el('div', { class: 'eb-cols' }, panel.columns.map(column => columnRow(column, { onRole, onDelete }))));
  for (const text of [panel.structure, panel.almost, panel.lacking]) if (text) body.append(el('p', { class: 'eb-note eb-note--sm', text }));
  if (panel.removed.length) {
    const head = el('h3', { class: 'eb-cat-group', text: `${FILES_TEXT.removed} · ${panel.removed.length}` }, el('small', { text: FILES_TEXT.removedNote }));
    body.append(head, el('div', { class: 'eb-cols' }, panel.removed.map(item => el('div', { class: 'eb-col', 'data-col': item.id },
      el('div', { class: 'eb-col-name', text: item.label }),
      el('div', { class: 'eb-col-actions' }, action('eb-btn eb-btn--sm', FILES_TEXT.restore, `cols-restore:${item.id}`, () => onRestore(item), { 'aria-label': item.restoreLabel }))))));
  }
  body.append(el('p', { class: 'eb-note eb-note--sm eb-phones-note', text: panel.phones }));
  return box;
}

function columnRow(column, { onRole, onDelete }) {
  const name = el('div', { class: 'eb-col-name', text: column.label });
  if (column.mark) name.append(' ', el('span', { class: 'eb-newcol', text: column.mark }));
  const buttons = [
    column.canConfirm ? action('eb-btn eb-btn--sm', FILES_TEXT.confirm, `cols-ok:${column.id}`, () => onRole(column, 'confirmed'), { 'aria-label': column.confirmLabel }) : null,
    column.canReject ? action('eb-btn eb-btn--sm', FILES_TEXT.reject, `cols-no:${column.id}`, () => onRole(column, 'rejected'), { 'aria-label': column.rejectLabel }) : null,
    onDelete ? action('eb-btn eb-btn--sm eb-btn--ghost', FILES_TEXT.delete, `cols-del:${column.id}`, () => onDelete(column),
      { 'aria-label': column.deleteLabel, 'aria-haspopup': 'dialog' }) : null,
  ].filter(Boolean);
  return el('div', { class: 'eb-col', 'data-col': column.id },
    name,
    stateChip(column.chip.tone, column.chip.text),
    el('div', { class: 'eb-col-role', text: column.role }),
    buttons.length ? el('div', { class: 'eb-col-actions' }, buttons) : null,
    canLine(column),
    column.blocked ? el('p', { class: 'eb-col-almost', text: column.blocked }) : null,
    column.almost ? el('p', { class: 'eb-col-almost', text: column.almost }) : null,
    column.personalNote ? el('p', { class: 'eb-col-personal', text: column.personalNote }) : null);
}
