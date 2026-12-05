// Екран «Новий модуль з вашої таблиці» у вікні каталогу: таблиця профілю (або обраний файл) → стовпці,
// позначені самі → готові картки з вашими даними → «Створити» одним натисканням. Тип діаграми обирати
// не треба: пропонуються лише модулі, у які лягають позначені стовпці. Логіка — у
// `dashboard-module-quick-core.js` (тестується окремо), тут лише розмітка й обмін із Rust. Файл таблиці
// лише читається. Створення з неповним чи «брудним» імпортом іде через звичайну форму («Налаштувати…»).
import { COUNT, columnSummary, detectHeaderIndex, previewText, profileColumns } from './dashboard-module-mapping-core.js';
import { rankSheets } from './dashboard-module-source-core.js';
import { rowCountLabel } from './dashboard-module-catalog-core.js';
import { autoSelect, defaultSheet, quickCreateRequest, quickSuggestions } from './dashboard-module-quick-core.js';

/** Скільки рядків таблиці видно під заголовками стовпців. */
const PREVIEW_ROWS = 4;

/**
 * `el` — фабрика елементів каталогу; `invoke` — виклик Tauri; `templates` — каталог шаблонів; `visual(template, rows, compact)`
 * малює картку; `create(request)` створює модуль і повертає `{ ok, message }`; `customize(template, preset)` відкриває
 * звичайну форму створення з уже прочитаною таблицею й вибором; `back()` — до каталогу.
 */
export function quickModule({ el, invoke, branch, templates, visual, create, customize, back }) {
  const model = { phase: 'loading', message: '', workbook: null, selection: '', sheet: '', sheetRows: null, headerIndex: -1, columns: [], selected: [], busy: false };
  let request = 0;
  const body = el('div', { class: 'ewmq-body', 'aria-live': 'polite' });
  const node = el('section', { class: 'ewmq', 'aria-labelledby': 'ewmc-dialog-title' },
    el('div', { class: 'ewmc-dialog-head' },
      el('div', {},
        el('button', { type: 'button', class: 'ewmc-back', text: '← До каталогу', onclick: () => back() }),
        el('p', { class: 'ewmc-eyebrow', text: 'Швидко' }),
        el('h2', { id: 'ewmc-dialog-title', text: 'Новий модуль з вашої таблиці' }),
        el('p', { text: 'Тип діаграми обирати не треба: EasyWAR сам позначить стовпці й покаже, якими можуть бути картки. Натисніть «Створити» під тією, що подобається. Файл лише читається.' })),
      el('button', { type: 'button', class: 'ewmc-close', 'aria-label': 'Закрити', text: '×', onclick: () => back(true) })),
    body);

  // Огляд таблиці в Rust: забувається, коли екран закривають, обирають інший файл або нічого з ним не створили.
  function release() {
    const selection = model.selection;
    model.selection = '';
    if (selection) invoke('read_module_source_sheet', { selection, release: true }).catch(() => {});
  }

  function setPhase(phase, message = '') {
    model.phase = phase;
    model.message = message;
    render();
  }

  async function start() {
    const id = ++request;
    setPhase('loading');
    try {
      const workbook = await invoke('inspect_linked_module_source', { branch });
      if (id !== request) return;
      if (!workbook) setPhase('none');
      else await useWorkbook(workbook, id);
    } catch (error) {
      if (id === request) setPhase('error', String(error));
    }
  }

  async function pickFile() {
    const id = ++request;
    try {
      const workbook = await invoke('pick_module_source');
      if (id !== request || !workbook) return;
      await useWorkbook(workbook, id);
    } catch (error) {
      if (id === request) setPhase('error', String(error));
    }
  }

  async function useWorkbook(workbook, id) {
    release();
    model.workbook = workbook;
    model.selection = workbook.selection;
    const name = defaultSheet(workbook);
    if (!name) setPhase('empty');
    else await openSheet(name, id);
  }

  async function openSheet(name, id = ++request) {
    model.sheet = name;
    setPhase('reading', name);
    try {
      const sheet = await invoke('read_module_source_sheet', { selection: model.selection, sheet: name });
      if (id !== request) return;
      model.sheetRows = sheet;
      setHeader(detectHeaderIndex(sheet?.rows));
      setPhase('ready');
    } catch (error) {
      if (id === request) setPhase('error', String(error));
    }
  }

  function setHeader(index) {
    model.headerIndex = index;
    model.columns = profileColumns(model.sheetRows?.rows, index);
    model.selected = autoSelect(model.columns);
  }

  function toggle(choice) {
    model.selected = model.selected.includes(choice) ? model.selected.filter(value => value !== choice) : [...model.selected, choice];
    renderReady();
  }

  async function createNow(entry, button) {
    if (model.busy) return;
    model.busy = true;
    for (const other of node.querySelectorAll('button[data-action="quick-create"]')) other.disabled = true;
    button.textContent = 'Створення…';
    const result = await create(quickCreateRequest(branch, entry));
    model.busy = false;
    if (result?.ok) return;
    button.textContent = 'Створити';
    for (const other of node.querySelectorAll('button[data-action="quick-create"]')) other.disabled = false;
    const status = node.querySelector('.ewmq-status');
    if (status) {
      status.textContent = result?.message || 'Не вдалося створити модуль.';
      status.classList.add('error');
    }
  }

  // Звичайна форма створення бере таблицю, аркуш, рядок заголовків і позначені стовпці; огляд у Rust тепер належить їй.
  function openForm(entry) {
    const preset = {
      workbook: model.workbook,
      origin: model.workbook.origin,
      selection: model.selection,
      ranked: rankSheets(entry.template.fields, model.workbook),
      sheet: model.sheet,
      sheetRows: model.sheetRows,
      headerIndex: model.headerIndex,
      selected: [...model.selected],
      title: entry.title,
    };
    model.selection = '';
    customize(entry.template, preset);
  }

  function fileButtons() {
    return el('button', { type: 'button', class: 'btn quiet', 'data-action': 'quick-pick-file', text: model.workbook ? 'Обрати інший файл…' : 'Обрати файл XLSX…', onclick: pickFile });
  }

  function render() {
    switch (model.phase) {
      case 'loading':
        body.replaceChildren(el('p', { class: 'ewmq-note', text: 'Шукаю таблицю, підключену до профілю…' }));
        break;
      case 'reading':
        body.replaceChildren(el('p', { class: 'ewmq-note', text: `Читаю аркуш «${model.message}»…` }));
        break;
      case 'none':
        body.replaceChildren(
          el('p', { class: 'ewmq-note', text: 'До профілю таблицю для цього дашборда не підключено. Оберіть файл XLSX: він лише читається й до профілю не прив\'язується.' }),
          el('div', { class: 'ewmq-actions' }, fileButtons()));
        break;
      case 'empty':
        body.replaceChildren(el('p', { class: 'ewmq-note', text: 'У книзі немає аркушів з даними.' }), el('div', { class: 'ewmq-actions' }, fileButtons()));
        break;
      case 'error':
        body.replaceChildren(el('p', { class: 'ewmq-note error', text: model.message || 'Таблицю не прочитано.' }),
          el('div', { class: 'ewmq-actions' }, el('button', { type: 'button', class: 'btn quiet', text: 'Спробувати знову', onclick: start }), fileButtons()));
        break;
      default:
        renderReady();
    }
  }

  function sheetPicker() {
    const sheets = Array.isArray(model.workbook?.sheets) ? model.workbook.sheets : [];
    if (sheets.length < 2) return null;
    const select = el('select', { 'aria-label': 'Аркуш таблиці' },
      sheets.map(sheet => el('option', { value: sheet.name, text: `${sheet.name} · ${rowCountLabel(Math.max(0, (sheet.rowCount ?? 1) - 1))}` })));
    select.value = model.sheet;
    select.addEventListener('change', () => openSheet(select.value));
    return el('label', { class: 'ewmq-sheet' }, el('span', { text: 'Аркуш' }), select);
  }

  function columnChips() {
    const chips = model.columns.filter(column => column.kind !== 'empty').map(column => {
      const on = model.selected.includes(column.index);
      return el('button', {
        type: 'button', class: 'ewmq-chip', 'aria-pressed': String(on), 'data-col': column.index,
        title: columnSummary(column), onclick: () => toggle(column.index),
      }, el('b', { text: column.label }), el('small', { text: columnSummary(column) }));
    });
    const counted = model.selected.includes(COUNT);
    chips.push(el('button', {
      type: 'button', class: 'ewmq-chip ewmq-count', 'aria-pressed': String(counted), 'data-action': 'quick-count',
      title: 'Кожен рядок таблиці рахується за одиницю: модуль сам підсумує їх і покаже частки.', onclick: () => toggle(COUNT),
    }, el('b', { text: '∑ Кількість записів' }), el('small', { text: 'кожен рядок = 1' })));
    return chips;
  }

  function previewTable() {
    const first = model.headerIndex + 1;
    const rows = (model.sheetRows?.rows ?? []).slice(first, first + PREVIEW_ROWS);
    if (!rows.length) return null;
    const shown = model.columns.filter(column => column.kind !== 'empty');
    return el('div', { class: 'ewmq-table', role: 'region', 'aria-label': 'Перші рядки таблиці', tabindex: '0' },
      el('table', {},
        el('thead', {}, el('tr', {}, shown.map(column => el('th', { scope: 'col', class: model.selected.includes(column.index) ? 'is-picked' : '', text: column.label })))),
        el('tbody', {}, rows.map(row => el('tr', {}, shown.map(column => el('td', {
          class: model.selected.includes(column.index) ? 'is-picked' : '',
          text: previewText(Array.isArray(row?.cells) ? row.cells[column.index] : null),
        })))))));
  }

  function suggestionCard(entry) {
    const createButton = el('button', { type: 'button', class: 'btn primary', 'data-action': 'quick-create', text: 'Створити', disabled: !entry.ready });
    createButton.addEventListener('click', () => createNow(entry, createButton));
    const gaps = entry.gaps;
    const why = entry.ready ? `${rowCountLabel(entry.rows.length)} з вашої таблиці`
      : `${rowCountLabel(entry.rows.length)}; є зауваження${gaps.skipped ? `, пропущено рядків: ${gaps.skipped}` : ''} — перевірте в «Налаштувати…»`;
    return el('article', { class: 'ewmq-card', 'data-template': entry.template.id },
      el('h3', { text: entry.title }),
      visual(entry.template, entry.rows, true),
      el('p', { class: 'ewmq-line', text: entry.line }),
      el('p', { class: entry.ready ? 'ewmq-rows' : 'ewmq-rows warn', text: why }),
      el('div', { class: 'ewmq-card-actions' },
        createButton,
        el('button', { type: 'button', class: 'btn quiet', 'data-action': 'quick-customize', text: 'Налаштувати…', onclick: () => openForm(entry) })));
  }

  function renderReady() {
    const suggestions = model.selected.length
      ? quickSuggestions(templates, model.sheetRows, { headerIndex: model.headerIndex, columns: model.columns, selected: model.selected })
      : [];
    const hint = !model.selected.length ? 'Позначте стовпці, які хочете бачити в модулі.'
      : suggestions.length ? `Позначено стовпців: ${model.selected.filter(choice => choice !== COUNT).length}${model.selected.includes(COUNT) ? ' і кількість записів' : ''}. Клацніть стовпець, щоб додати чи зняти його.`
        : 'Жоден модуль не бере такий набір стовпців. Зніміть позначку з одного з них.';
    body.replaceChildren(
      el('div', { class: 'ewmq-file' },
        el('p', {}, `Таблиця «${model.workbook.fileName}»`, model.workbook.origin === 'linked' ? ' · підключена до профілю' : ' · обрана вручну'),
        sheetPicker(),
        fileButtons()),
      el('h3', { class: 'ewmq-step', text: '1. Що показати' }),
      el('div', { class: 'ewmq-chips' }, columnChips()),
      previewTable(),
      el('p', { class: 'ewmq-hint', text: hint }),
      el('p', { class: 'ewmq-status', 'aria-live': 'polite' }),
      suggestions.length ? el('h3', { class: 'ewmq-step', text: '2. Оберіть картку' }) : null,
      suggestions.length ? el('div', { class: 'ewmq-grid' }, suggestions.map(suggestionCard)) : null,
    );
  }

  return { node, start, dispose: release };
}
