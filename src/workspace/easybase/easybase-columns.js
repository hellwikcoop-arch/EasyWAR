// easyBASE: каталог «За стовпцями», попередження «Видалити стовпець…», «Повернути» і діалог «Додати стовпці…»
// (DOM; план easyBASE, P6 ч. 2; прототип app.js fillColumns / columnsBlock / askDelete / askColumns). Моделі —
// easybase-columns-core.js; стан, перемальовування, діалоги (з пасткою Tab і поверненням фокуса) і голос
// (aria-live) дає дашборд теки через `ctx`. Рішення лише в документі теки: файл користувача тут не змінюється,
// «Відкрити в EasyGreen» відкриває його наявним маршрутом редактора й нічого не пише.
// DOM лише через createElement і textContent. Перевірка — tests/easybase-columns.test.mjs.
import { MSG } from './easybase-catalog-core.js';
import { icon } from './easybase-charts.js';
import { el } from './easybase-emblem.js';
import { canLine, inFileNote, stateChip } from './easybase-files.js';
import { FILES_TEXT, inFileForgotText, roleSaidText } from './easybase-files-core.js';
import {
  COLUMNS_TEXT, addDialog, addLabel, columnsView, deleteDialog, fillAction, pickTable, restoredText, tableOptions,
} from './easybase-columns-core.js';

function action(cls, text, fk, onClick, more = {}) {
  return el('button', { type: 'button', class: cls, text, 'data-fk': fk, onclick: onClick, ...more });
}

/**
 * Частини каталогу й карток, що працюють зі стовпцями. `ctx`:
 * - `get()` → { core, state, dataset, ui } — поточне ядро теки й стан (`ui.catTable` — обрана таблиця);
 * - `apply(next, { focus, say })` — записати рішення теки, перемалювати, сказати (див. easybase-dashboard.js);
 * - `dialog({ title, text, alert, build(box, done), actions, cancel })` — діалог дашборда;
 * - `field(label, control, col)` — підписане поле; `say(text)` — aria-live; `toast(text, bad)`;
 * - `openInEditor(fileName)` → проміс: відкрити файл теки у вікні редактора (`table_repo_open_in_editor`);
 * - `render(focusKey)` — перемалювати дашборд.
 */
export function createColumnsUi(ctx) {
  /* ------------------------------------------------------------ «За стовпцями» */

  /** Вміст каталогу у вигляді «За стовпцями»: поле «Таблиця» і стовпці обраної таблиці. */
  function fill(list) {
    const { core, state, ui } = ctx.get();
    const { options, unread } = tableOptions(core, state);
    ui.catTable = pickTable(options, ui.catTable);
    if (!options.length) {
      list.append(el('p', { class: 'eb-note', role: 'status', text: COLUMNS_TEXT.noTables }));
      if (unread) list.append(el('p', { class: 'eb-note eb-note--sm', text: unread }));
      return;
    }
    const select = el('select', { class: 'eb-input eb-select', 'data-fk': 'cat-table' },
      options.map(item => el('option', { value: item.id, text: item.label, selected: item.id === ui.catTable })));
    select.value = ui.catTable;
    select.addEventListener('change', () => { ui.catTable = select.value; ctx.render('cat-table'); });
    list.append(ctx.field(COLUMNS_TEXT.table, select, true));
    if (unread) list.append(el('p', { class: 'eb-note eb-note--sm', text: unread }));
    list.append(block(ui.catTable));
  }

  /** Стовпці таблиці: роль і стан, що з них можна побудувати, «Підтвердити» / «Це не вона», «Видалити стовпець…». */
  function block(tableId) {
    const { core, state } = ctx.get();
    const view = columnsView(core, state, tableId);
    const box = el('section', { class: 'eb-cat eb-cat-columns', 'aria-label': `${FILES_TEXT.columns}: ${view?.caption ?? ''}` });
    if (!view) {
      box.append(el('p', { class: 'eb-note eb-note--sm', text: FILES_TEXT.noTable }));
      return box;
    }
    const cap = el('h3', { class: 'eb-cat-group', text: view.heading });
    if (view.caption) cap.append(el('small', { text: view.caption }));
    box.append(cap);
    if (view.hint) box.append(el('p', { class: 'eb-note eb-note--sm', text: view.hint }));
    const inFile = inFileNote(view.inFile, 'cc-forget-added', forgetAdded);
    if (inFile) box.append(inFile);
    if (view.empty) box.append(el('p', { class: 'eb-note eb-note--sm', text: view.empty }));
    box.append(el('div', { class: 'eb-cols' }, view.columns.map(column => columnRow(column))));
    for (const text of [view.structure, view.almost, view.lacking]) if (text) box.append(el('p', { class: 'eb-note eb-note--sm', text }));
    if (view.removed.length) {
      box.append(el('h3', { class: 'eb-cat-group', text: view.removedHeading }, el('small', { text: view.removedNote })),
        el('div', { class: 'eb-cols' }, view.removed.map(item => el('div', { class: 'eb-col', 'data-col': item.id },
          el('div', { class: 'eb-col-name', text: item.label }),
          el('div', { class: 'eb-col-actions' }, action('eb-btn eb-btn--sm', COLUMNS_TEXT.restore, `cc-back:${item.id}`, () => restore(item),
            { 'aria-label': item.restoreLabel }))))));
    }
    box.append(el('p', { class: 'eb-note eb-note--sm eb-phones-note', text: view.phones }));
    return box;
  }

  function columnRow(column) {
    const name = el('div', { class: 'eb-col-name', text: column.label });
    if (column.mark) name.append(' ', el('span', { class: 'eb-newcol', text: column.mark }));
    const buttons = [
      column.canConfirm ? action('eb-btn eb-btn--sm', FILES_TEXT.confirm, `cc-ok:${column.id}`, () => role(column, 'confirmed'), { 'aria-label': column.confirmLabel }) : null,
      column.canReject ? action('eb-btn eb-btn--sm', FILES_TEXT.reject, `cc-no:${column.id}`, () => role(column, 'rejected'), { 'aria-label': column.rejectLabel }) : null,
      action('eb-btn eb-btn--sm eb-btn--ghost', COLUMNS_TEXT.delete, `cc-del:${column.id}`, () => askDelete(column),
        { 'aria-label': column.deleteLabel, 'aria-haspopup': 'dialog' }),
    ].filter(Boolean);
    return el('div', { class: 'eb-col', 'data-col': column.id },
      name,
      stateChip(column.chip.tone, column.chip.text),
      el('div', { class: 'eb-col-role', text: column.role }),
      el('div', { class: 'eb-col-actions' }, buttons),
      canLine(column),
      column.blocked ? el('p', { class: 'eb-col-almost', text: column.blocked }) : null,
      column.almost ? el('p', { class: 'eb-col-almost', text: column.almost }) : null,
      column.personalNote ? el('p', { class: 'eb-col-personal', text: column.personalNote }) : null);
  }

  function role(column, decision) {
    const { core, state } = ctx.get();
    ctx.apply(core.setRoleState(state, column.id, decision), { focus: `cc-del:${column.id}`, say: roleSaidText(column, decision) });
  }
  function restore(item) {
    const { core, state } = ctx.get();
    ctx.apply(core.restoreColumn(state, item.id), { focus: `cc-del:${item.id}`, say: restoredText(item.label) });
  }
  /** «Забути» додані в easyBASE стовпці, які вже є у файлі: модулі й далі беруть дані з файла. */
  function forgetAdded(ids) {
    const { core, state } = ctx.get();
    ctx.apply(core.forgetAdded(state, ids), { focus: 'cat-table', say: inFileForgotText(ids.length) });
  }

  /**
   * Попередження «Видалити стовпець «…»?»: що втратить дані, чесне останнє речення; не забороняє ніколи.
   * `mount` — вузол для діалогу поза дашбордом (панель «Стовпці» вкладки «Файли»); `hide(model)` — тоді рішення
   * виконує вкладка (документ теки й фокус після оновлення її панелі), інакше — каталог «За стовпцями».
   */
  function askDelete(column, { mount = null, hide = null } = {}) {
    const { core, state } = ctx.get();
    const model = deleteDialog(core, state, column.id);
    if (!model) return;
    ctx.dialog({
      alert: true,
      mount,
      title: model.title,
      build: box => {
        box.append(el('div', { class: 'eb-strip', role: 'note', 'data-describes': '' }, icon('warn'), el('span', { text: model.text })));
        if (model.modules.length) {
          box.append(el('ul', { class: 'eb-dialog-list' }, model.modules.map(item => el('li', {},
            el('b', { text: item.title }), el('small', { text: item.effect })))));
        }
        for (const text of [model.filters, model.banners, model.after]) if (text) box.append(el('p', { class: 'eb-dialog-text', text }));
      },
      actions: [
        { label: model.cancel, fk: 'del-cancel', focus: true },
        {
          label: model.confirm, cls: 'eb-btn--danger', fk: 'del-ok', keepFocus: true,
          run: () => {
            if (hide) { hide(model); return; }
            const fresh = ctx.get();
            ctx.apply(fresh.core.hideColumn(fresh.state, column.id), { focus: model.restorable ? `cc-back:${column.id}` : 'cat-table', say: model.said });
          },
        },
      ],
    });
  }

  /* ------------------------------------------------------------ «Додати стовпці…» */

  /** Кнопка на картці каталогу модуля, якому бракує стовпців. */
  function addButton(entry) {
    return action('eb-btn eb-btn--sm', COLUMNS_TEXT.add, `cat-add:${entry.id}`, () => askAdd(entry),
      { 'aria-label': addLabel(entry.title), 'aria-haspopup': 'dialog' });
  }

  /**
   * Діалог «Додати стовпці для модуля «…»?»: стовпці модуля й два варіанти; фокус — на радженому (`data-autofocus`).
   * Закритий варіант лишається видимим і доступним з клавіатури (aria-disabled), а натискання на нього каже причину,
   * нічого не змінюючи.
   */
  function askAdd(entry) {
    const { dataset } = ctx.get();
    const model = addDialog(dataset, entry);
    if (!model) return;
    ctx.dialog({
      title: model.title,
      text: model.text,
      build: (box, done) => {
        box.append(el('ul', { class: 'eb-dialog-list' }, model.columns.map(item => el('li', {},
          el('b', { text: item.label }), el('small', { text: item.note })))));
        box.append(el('div', { class: 'eb-choices', role: 'group', 'aria-label': 'Куди додати стовпці' }, model.choices.map(choice => {
          const node = el('button', {
            type: 'button', class: 'eb-choice', 'data-fk': choice.fk, 'aria-disabled': choice.blocked ? 'true' : null,
            'data-place': choice.place, 'data-autofocus': choice.advised ? '' : null,
          }, el('b', { text: choice.title }), el('small', { text: choice.text }));
          node.addEventListener('click', () => {
            if (choice.blocked) { ctx.say(`${COLUMNS_TEXT.blocked}: ${choice.text}`); return; }
            done(() => {
              const fresh = ctx.get();
              ctx.apply(fresh.core.addColumns(fresh.state, model.moduleId, choice.place), { focus: `cat-place:${model.moduleId}`, say: choice.said ?? model.said });
            }, true);
          });
          return node;
        })));
      },
      actions: [{ label: model.cancel, fk: 'cols-cancel' }],
    });
  }

  /* ------------------------------------------------------------ незаповнений модуль */

  /** «Відкрити в EasyGreen»: файл відкривається у вікні редактора; EasyWAR його не пише. */
  async function openFile(open) {
    try {
      await ctx.openInEditor(open.fileName);
      ctx.say(open.said);
    } catch (error) {
      ctx.toast(String(error?.message ?? error ?? 'Не вдалося відкрити файл.'), true);
    }
  }

  /**
   * Під станом «Немає даних» модуля з доданими, але ще не заповненими стовпцями: кнопка «Відкрити в EasyGreen»
   * (основна таблиця) або примітка про окрему таблицю. `chart` — уже намальований стан (charts.renderState).
   * Примітка окремої таблиці стає замість підказки §1.9: та згадує кнопку, якої тут немає.
   */
  function decorateState(chart, moduleId, res, fk) {
    const { core, state } = ctx.get();
    const model = fillAction(core, state, moduleId, res);
    if (!model) return;
    const box = chart.querySelector('.eb-state') ?? chart;
    const hint = box.querySelector('.eb-state-text');
    if (model.note && hint?.textContent === MSG.unfilled) {
      hint.textContent = model.note;
      hint.className = 'eb-state-text eb-state-note';
    } else if (model.note) box.append(el('p', { class: 'eb-state-text eb-state-note', text: model.note }));
    if (model.open) box.append(action('eb-btn eb-btn--sm', model.open.label, fk, () => openFile(model.open), { 'aria-label': model.open.aria }));
  }

  /** Те саме на картці каталогу: підказка §1.9 і кнопка, а для окремої таблиці — лише примітка, коли модуль уже можна поставити. */
  function catalogNotes(entry) {
    if (!entry.columnsAdded || !entry.available) return [];
    const { core, state } = ctx.get();
    const model = fillAction(core, state, entry.id);
    if (!model) return [];
    const res = core.viewFor(entry.id, state);
    if (model.note) return [el('p', { class: 'eb-cat-adds', text: model.note })];
    return [
      el('p', { class: 'eb-cat-adds', text: res.meta.hint }),
      model.open ? action('eb-btn eb-btn--sm', model.open.label, `cat-editor:${entry.id}`, () => openFile(model.open), { 'aria-label': model.open.aria }) : null,
    ].filter(Boolean);
  }

  return Object.freeze({ fill, block, askDelete, askAdd, addButton, decorateState, catalogNotes });
}
