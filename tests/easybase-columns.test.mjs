// easyBASE, каталог «За стовпцями» (DOM, src/workspace/easybase/easybase-columns.js) на малому підставному DOM:
// поле «Таблиця» і графи з data-fk, «Видалити стовпець…» → попередження (alertdialog) з чесним останнім реченням
// → «Повернути»; «Підтвердити»; «Додати стовпці…» — закритий варіант каже причину й нічого не міняє, відкритий
// пише рішення в документ теки; «Відкрити в EasyGreen» під «Немає даних» кличе лише маршрут редактора. Телефонів і
// «службового користування» немає. Лише вигадані дані (без cargo); файлів ніхто не пише.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PHONE, ROSTER, columnsFolder } from './helpers/easybase-columns-folder.mjs';
import { MSG, catalogFor } from '../src/workspace/easybase/easybase-catalog-core.js';
import { fileKeptText } from '../src/workspace/easybase/easybase-state-core.js';
import { ownNoteText } from '../src/workspace/easybase/easybase-columns-core.js';

/* ------------------------------------------------------------ підставний DOM (лише те, що треба el() і icon()) */

class Node {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.className = '';
    this._text = '';
  }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => (typeof child === 'string' ? child : child.textContent)).join(''); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return name === 'class' ? this.className : this.attributes[name] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  click() { for (const fn of this.listeners.click ?? []) fn({ type: 'click' }); }
  dispatch(type) { for (const fn of this.listeners[type] ?? []) fn({ type }); }
  append(...items) { for (const item of items) this.children.push(item); }
  get nodes() { return this.children.filter(child => typeof child !== 'string'); }
  all(test) { return this.nodes.flatMap(node => [...(test(node) ? [node] : []), ...node.all(test)]); }
  querySelector(selector) { return this.all(node => ` ${node.className} `.includes(` ${selector.slice(1)} `))[0] ?? null; }
}

globalThis.document = {
  createElement: tag => new Node(tag),
  createElementNS: (_ns, tag) => new Node(tag),
};

const { createColumnsUi } = await import('../src/workspace/easybase/easybase-columns.js');

const byFk = (root, fk) => root.all(node => node.getAttribute('data-fk') === fk)[0] ?? null;
const hasClass = cls => node => ` ${node.className} `.includes(` ${cls} `);

/** Дашборд у мініатюрі: стан теки, apply, діалог (вміст збирається в окремий вузол), голос і маршрут редактора. */
function harness(options = {}) {
  const f = columnsFolder(options);
  const ui = { catTable: null };
  const calls = { apply: [], say: [], toast: [], render: [], opened: [], dialogs: [] };
  let state = f.state;
  const ctx = {
    get: () => ({ core: f.core, state, dataset: f.dataset, ui }),
    apply: (next, opts) => {
      calls.apply.push(opts);
      if (next.notice) return false;
      state = next;
      return true;
    },
    dialog: opts => {
      const box = new Node('div');
      const dialog = { opts, box, closed: false };
      opts.build?.(box, (fn) => { dialog.closed = true; fn?.(); });
      calls.dialogs.push(dialog);
      return dialog;
    },
    field: (label, control) => { const node = new Node('label'); node.append(label, control); return node; },
    say: text => calls.say.push(text),
    toast: (text, bad) => calls.toast.push([text, bad]),
    render: key => calls.render.push(key),
    openInEditor: async fileName => { calls.opened.push(fileName); },
  };
  return { f, ui, calls, ctx, columns: createColumnsUi(ctx), state: () => state };
}
const filled = h => { const list = new Node('div'); h.columns.fill(list); return list; };

test('«За стовпцями»: поле «Таблиця», графи з «Видалити стовпець…», без телефонів', () => {
  const h = harness();
  const list = filled(h);
  const select = byFk(list, 'cat-table');
  assert.ok(select, 'поле «Таблиця»');
  assert.deepEqual(select.nodes.map(node => node.textContent), [ROSTER, 'ПММ навчальна.xlsx']);
  assert.equal(h.ui.catTable, h.f.tableOf(ROSTER), 'типово — перша таблиця');
  const rank = h.f.columnOf(ROSTER, 'Військове звання');
  const del = byFk(list, `cc-del:${rank.id}`);
  assert.equal(del.textContent, 'Видалити стовпець…');
  assert.equal(del.getAttribute('aria-label'), 'Видалити стовпець «Військове звання»');
  assert.equal(del.getAttribute('aria-haspopup'), 'dialog');
  const text = list.textContent;
  assert.match(text, /Можна побудувати зараз: .*Військові звання/u);
  assert.ok(text.includes('Телефони й особисті графи на дашборді'), 'примітка про телефони');
  assert.ok(!text.includes(PHONE) && !/телефон:/iu.test(text), 'номерів і графи телефону немає');
  assert.ok(!/службового користування/iu.test(text));

  // Інша таблиця — через поле; дашборд перемальовує з фокусом на полі.
  select.value = h.f.tableOf('ПММ навчальна.xlsx');
  select.dispatch('change');
  assert.equal(h.ui.catTable, h.f.tableOf('ПММ навчальна.xlsx'));
  assert.deepEqual(h.calls.render, ['cat-table']);
});

test('«Видалити стовпець…»: попередження з чесним реченням, «Скасувати» у фокусі, далі «Повернути»', () => {
  const h = harness();
  const rank = h.f.columnOf(ROSTER, 'Військове звання');
  byFk(filled(h), `cc-del:${rank.id}`).click();
  const [dialog] = h.calls.dialogs;
  assert.equal(dialog.opts.alert, true, 'попередження — alertdialog');
  assert.equal(dialog.opts.title, 'Видалити стовпець «Військове звання»?');
  const strip = dialog.box.all(hasClass('eb-strip'))[0];
  assert.equal(strip.getAttribute('data-describes'), '', 'смужка описує діалог');
  assert.ok(strip.textContent.endsWith(fileKeptText(ROSTER)), strip.textContent);
  const items = dialog.box.all(node => node.tagName === 'LI').map(node => node.textContent);
  assert.ok(items.includes('Військові званнязалишиться без даних · на дашборді'), items.join(' | '));
  const [cancel, ok] = dialog.opts.actions;
  assert.deepEqual([cancel.label, cancel.focus, ok.label, ok.cls], ['Скасувати', true, 'Видалити стовпець', 'eb-btn--danger']);
  assert.equal(h.state().decisions.hiddenColumns.length, 0, 'до «Видалити» нічого не змінено');

  ok.run();
  assert.deepEqual(h.state().decisions.hiddenColumns, [rank.id]);
  assert.deepEqual(h.calls.apply.at(-1), { focus: `cc-back:${rank.id}`, say: `Стовпець «Військове звання» приховано в easyBASE. ${fileKeptText(ROSTER)}` });

  const list = filled(h);
  assert.equal(byFk(list, `cc-del:${rank.id}`), null, 'прихованої графи серед стовпців немає');
  assert.ok(list.textContent.includes('Приховані в easyBASE · 1'));
  assert.ok(list.textContent.includes('у файлі вони лишаються'));
  const back = byFk(list, `cc-back:${rank.id}`);
  assert.equal(back.getAttribute('aria-label'), 'Повернути стовпець «Військове звання»');
  back.click();
  assert.deepEqual(h.state().decisions.hiddenColumns, []);
  assert.deepEqual(h.calls.apply.at(-1), { focus: `cc-del:${rank.id}`, say: 'Стовпець «Військове звання» повернуто.' });
  assert.equal(h.f.core.viewFor('ranks', h.state()).status, 'ok', 'залежний модуль знову з даними');
});

test('«Видалити стовпець…» з панелі «Стовпці» вкладки «Файли»: той самий діалог у вузлі вкладки, рішення — через вкладку', () => {
  const h = harness();
  const rank = h.f.columnOf(ROSTER, 'Військове звання');
  const mount = new Node('div');
  const hidden = [];
  h.columns.askDelete(rank, { mount, hide: model => hidden.push([model.title, model.restorable, model.said]) });
  const [dialog] = h.calls.dialogs;
  assert.equal(dialog.opts.mount, mount, 'діалог у вузлі вкладки');
  assert.equal(dialog.opts.alert, true);
  dialog.opts.actions[1].run();
  assert.deepEqual(hidden, [['Видалити стовпець «Військове звання»?', true, `Стовпець «Військове звання» приховано в easyBASE. ${fileKeptText(ROSTER)}`]]);
  assert.equal(h.calls.apply.length, 0, 'каталог «За стовпцями» не чіпає стан сам');
});

test('«За стовпцями»: додані стовпці, що вже є у файлі, — рядок із «Забути»; назви модулів жирним', () => {
  const before = columnsFolder();
  const added = before.core.place(before.core.addColumns(before.state, 'checks', 'main'), 'checks');
  const h = harness({ checks: true, decisions: added.decisions });
  let state = added;
  const ctx = { ...h.ctx, apply: (next, opts) => { h.calls.apply.push(opts); state = next; return true; }, get: () => ({ core: h.f.core, state, dataset: h.f.dataset, ui: h.ui }) };
  const columns = createColumnsUi(ctx);
  const list = new Node('div');
  columns.fill(list);
  const strip = list.all(hasClass('eb-strip--info'))[0];
  assert.match(strip.textContent, /Додані в easyBASE стовпці вже є у файлі: «Дата перевірки», «Строк дії, міс\.»/u);
  const can = list.all(hasClass('eb-col-can'))[0];
  assert.ok(can.all(node => node.tagName === 'B').length === 1, 'назви модулів у <b>');
  byFk(list, 'cc-forget-added').click();
  assert.deepEqual(state.decisions.addedColumns, []);
  assert.deepEqual(h.calls.apply.at(-1), { focus: 'cat-table', say: 'Записи про додані стовпці забуто: дані беруться з файла.' });
});

test('«Підтвердити» в «За стовпцями»: рішення про роль, фокус на «Видалити стовпець…»', () => {
  const h = harness();
  const lang = h.f.columnOf(ROSTER, 'Знання іноземної мови');
  byFk(filled(h), `cc-ok:${lang.id}`).click();
  assert.equal(h.state().decisions.roles[lang.id], 'confirmed');
  assert.equal(h.calls.apply.at(-1).focus, `cc-del:${lang.id}`);
  assert.match(h.calls.apply.at(-1).say, /^Роль стовпця «Знання іноземної мови» підтверджено\.$/u);
});

test('«Додати стовпці…» для техніки: книга ПММ закрита з причиною, окрема таблиця — у документ теки', () => {
  const h = harness();
  const fleet = catalogFor(h.f.dataset, h.state()).find(entry => entry.id === 'fleet');
  const add = h.columns.addButton(fleet);
  assert.deepEqual([add.textContent, add.getAttribute('data-fk'), add.getAttribute('aria-label')],
    ['Додати стовпці…', 'cat-add:fleet', 'Додати стовпці для модуля «Справність техніки»']);
  add.click();
  const [dialog] = h.calls.dialogs;
  assert.equal(dialog.opts.title, 'Додати стовпці для модуля «Справність техніки»?');
  assert.deepEqual(dialog.box.all(node => node.tagName === 'LI').map(node => node.textContent),
    ['Бортовий номерновий стовпець', 'Тип ПСновий стовпець', 'Станновий стовпець', 'Залишок ресурсу, годновий стовпець']);
  const main = byFk(dialog.box, 'cols-main');
  const own = byFk(dialog.box, 'cols-own');
  assert.equal(main.getAttribute('aria-disabled'), 'true');
  assert.equal(own.getAttribute('aria-disabled'), null);
  assert.ok(own.textContent.includes('· радимо'));
  // Фокус при відкритті — на радженому варіанті, не на закритому.
  assert.deepEqual([main.getAttribute('data-autofocus'), own.getAttribute('data-autofocus')], [null, '']);
  main.click();
  assert.equal(dialog.closed, false, 'закритий варіант діалог не закриває');
  assert.deepEqual(h.state().decisions.addedColumns, []);
  assert.match(h.calls.say.at(-1), /^Цей варіант недоступний: Книга «ПММ навчальна\.xlsx» — про пальне/u);
  assert.deepEqual(dialog.opts.actions.map(item => [item.label, item.fk]), [['Скасувати', 'cols-cancel']]);

  own.click();
  assert.equal(dialog.closed, true);
  assert.ok(h.state().decisions.addedColumns.length === 4 && h.state().decisions.addedColumns.every(item => item.tableKey === 'own.fleet'));
  // Окрема таблиця — ще не файл: повідомлення не обіцяє «Відкрити в EasyGreen».
  assert.deepEqual(h.calls.apply.at(-1), { focus: 'cat-place:fleet', say: ownNoteText('Техніка') });
});

test('незаповнений модуль: «Відкрити в EasyGreen» кличе маршрут редактора; окрема таблиця — лише примітка', async () => {
  const h = harness();
  const entry = id => catalogFor(h.f.dataset, h.state()).find(item => item.id === id);
  h.columns.addButton(entry('checks')).click();
  byFk(h.calls.dialogs[0].box, 'cols-main').click();
  const res = h.f.core.viewFor('checks', h.state());
  assert.equal(res.meta.hint, MSG.unfilled);

  const chart = new Node('div');
  const box = new Node('div');
  box.className = 'eb-state';
  chart.append(box);
  h.columns.decorateState(chart, 'checks', res, 'editor:i1');
  const open = byFk(chart, 'editor:i1');
  assert.deepEqual([open.textContent, open.getAttribute('aria-label')], ['Відкрити в EasyGreen', `Відкрити «${ROSTER}» в EasyGreen`]);
  open.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(h.calls.opened, [ROSTER], 'відкрито основну таблицю, нічого не записано');
  assert.match(h.calls.say.at(-1), /відкривається у вікні EasyGreen/u);

  const notes = h.columns.catalogNotes(entry('checks'));
  assert.deepEqual(notes.map(node => node.textContent), [MSG.unfilled, 'Відкрити в EasyGreen']);
  assert.equal(notes[1].getAttribute('data-fk'), 'cat-editor:checks');

  h.columns.addButton(entry('hours-monthly')).click();
  byFk(h.calls.dialogs[1].box, 'cols-own').click();
  const own = h.columns.catalogNotes(entry('hours-monthly'));
  assert.equal(own.length, 1, 'для окремої таблиці — лише примітка, без підказки про кнопку');
  assert.equal(own.some(node => node.tagName === 'BUTTON'), false, 'для окремої таблиці кнопки редактора немає');
  assert.match(own[0].textContent, /^Окремої таблиці «Журнал польотів» у теці ще немає/u);
  assert.equal(own[0].textContent.includes('EasyGreen'), false);

  // На картці примітка окремої таблиці стає замість підказки §1.9, що згадує кнопку «Відкрити в EasyGreen».
  const ownRes = h.f.core.viewFor('hours-monthly', h.state());
  assert.equal(ownRes.meta.hint, MSG.unfilled);
  const ownChart = new Node('div');
  const ownBox = new Node('div');
  ownBox.className = 'eb-state';
  const hint = new Node('p');
  hint.className = 'eb-state-text';
  hint.textContent = MSG.unfilled;
  ownBox.append(hint);
  ownChart.append(ownBox);
  h.columns.decorateState(ownChart, 'hours-monthly', ownRes, 'editor:i2');
  assert.equal(byFk(ownChart, 'editor:i2'), null, 'окрема таблиця — без «Відкрити в EasyGreen»');
  assert.deepEqual(ownBox.nodes.map(node => node.textContent), [ownNoteText('Журнал польотів')]);
  assert.equal(ownBox.textContent.includes('EasyGreen'), false);
  assert.deepEqual(h.columns.catalogNotes(entry('fuel-norm')), [], 'модулю без доданих стовпців нічого');
});

test('«За стовпцями» без таблиць: рядок стану замість поля', () => {
  const h = harness();
  const empty = { ...h.ctx, get: () => ({ core: { dataset: { tables: [] }, filesReport: () => [] }, state: h.state(), ui: h.ui }) };
  const list = new Node('div');
  createColumnsUi(empty).fill(list);
  assert.equal(byFk(list, 'cat-table'), null);
  assert.equal(list.all(node => node.getAttribute('role') === 'status').length, 1);
});
