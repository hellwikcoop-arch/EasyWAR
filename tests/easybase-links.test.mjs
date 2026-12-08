// easyBASE, зв'язки таблиць (DOM, src/workspace/easybase/easybase-links.js) на малому підставному DOM: смуга на
// картці пального («Зв’язати» / «Не зв’язувати», на малій картці — питання в діалозі), «Зв’язати» без виведеної карти
// відкриває діалог номерів частин (без жодного номера не закривається), з виведеною — зв'язує одразу; шторка
// «Зв’язки таблиць» — шар дашборда (повернення фокуса), розбіжності з межею 300 і чесним «Показано 300 з N», запис
// відкривається у «Файлах», «Розірвати» / «Повернути пропозицію». Телефонів і «службового користування» немає.
// Лише вигадані дані (без cargo); файлів ніхто не пише.
import assert from 'node:assert/strict';
import test from 'node:test';
import { linksFolder } from './helpers/easybase-links-folder.mjs';
import { LINK_UNIT } from '../src/workspace/easybase/easybase-data-core.js';
import { MSG } from '../src/workspace/easybase/easybase-catalog-core.js';
import { LINKS_TEXT } from '../src/workspace/easybase/easybase-links-core.js';

/* ------------------------------------------------------------ підставний DOM (лише те, що треба el()) */

class Node {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.className = '';
    this.value = '';
    this.scrollTop = 0;
    this._text = '';
  }
  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() { return this._text + this.children.map(child => (typeof child === 'string' ? child : child.textContent)).join(''); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return name === 'class' ? this.className : this.attributes[name] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  click() { for (const fn of this.listeners.click ?? []) fn({ type: 'click' }); }
  dispatch(type) { for (const fn of this.listeners[type] ?? []) fn({ type }); }
  focus() { globalThis.document.activeElement = this; }
  append(...items) { for (const item of items) this.children.push(item); }
  get nodes() { return this.children.filter(child => typeof child !== 'string'); }
  all(test) { return this.nodes.flatMap(node => [...(test(node) ? [node] : []), ...node.all(test)]); }
  querySelector(selector) {
    const fk = selector.match(/^\[data-fk="(.+)"\]$/u);
    if (fk) return this.all(node => node.getAttribute('data-fk') === fk[1])[0] ?? null;
    return this.all(node => ` ${node.className} `.includes(` ${selector.slice(1)} `))[0] ?? null;
  }
}

globalThis.document = {
  activeElement: null,
  createElement: tag => new Node(tag),
  createElementNS: (_ns, tag) => new Node(tag),
};

const { createLinksUi } = await import('../src/workspace/easybase/easybase-links.js');

const byFk = (root, fk) => root.all(node => node.getAttribute('data-fk') === fk)[0] ?? null;
const hasClass = cls => node => ` ${node.className} `.includes(` ${cls} `);

/** linksModel у мініатюрі: `n` розбіжностей звання. */
function fakeLinks(n) {
  const entry = (file, row) => ({ key: 'Тестенко Іван Петрович', fileName: file, sheet: 'БР', row, writable: true, formId: `${file}|БР`, values: {} });
  return {
    people: n + 1, linked: [], duplicates: [], pairs: [{ a: 'А.xlsx', b: 'Б.xlsx', people: n }],
    fields: [{ id: 'rank', label: 'Військове звання', count: n }],
    conflicts: Array.from({ length: n }, (_, i) => ({ person: `особа ${i}`, key: `Особа ${i}`, field: 'rank', label: 'Військове звання',
      variants: [{ text: 'м-р', suspect: false, entries: [entry('А.xlsx', 4 + i)] }, { text: 'к-н', suspect: false, entries: [entry('Б.xlsx', 4 + i)] }] })),
  };
}

/** Дашборд у мініатюрі: стан теки, apply (з перебудовою набору даних), діалог, шари, голос, «Файли». */
function harness({ titled = false, links = fakeLinks(2), record = true } = {}) {
  const f = linksFolder({ titled });
  const ui = { view: 'stats' };
  const calls = { apply: [], toast: [], dialogs: [], pushed: [], dropped: [], opened: [], focused: [] };
  let state = f.state;
  let dataset = f.dataset;
  const layerNode = new Node('div');
  const peopleState = { links, marksAmbiguous: [], people: [] };
  let api = null;
  const ctx = {
    get: () => ({ core: f.core, state, dataset, ui }),
    apply: (next, opts) => {
      calls.apply.push(opts);
      if (next.notice) return false;
      state = next;
      dataset = f.rebuild(state.decisions);
      api.sync();
      return true;
    },
    dialog: opts => {
      const box = new Node('div');
      const dialog = { opts, box, closed: false, keepFocus: null };
      opts.build?.(box, (fn, keepFocus) => { dialog.closed = true; dialog.keepFocus = Boolean(keepFocus); fn?.(); });
      calls.dialogs.push(dialog);
      return dialog;
    },
    layers: { push: layer => calls.pushed.push(layer), drop: (layer, keepFocus) => calls.dropped.push([layer, Boolean(keepFocus)]), node: layerNode },
    focus: box => calls.focused.push(box),
    toast: (text, bad) => calls.toast.push([text, bad]),
    people: () => peopleState,
    onOpenRecord: record ? ref => calls.opened.push(ref) : null,
  };
  api = createLinksUi(ctx);
  return { f, ui, calls, ctx, links: api, layerNode, peopleState, state: () => state, setState: next => { state = next; } };
}
const fuelInst = (w = 4) => ({ id: 'i7', moduleId: 'fuel-left', w });
const suggestion = { id: LINK_UNIT, text: MSG.linkUnit };

test('смуга на картці пального: питання й дві кнопки; «Не зв’язувати» записує відмову, фокус — на меню модуля', () => {
  const h = harness();
  const strip = h.links.strip(fuelInst(), suggestion);
  assert.equal(strip.getAttribute('data-link'), LINK_UNIT);
  assert.equal(strip.all(node => node.tagName === 'P')[0].textContent, MSG.linkUnit);
  assert.equal(byFk(strip, 'link-yes:i7').textContent, 'Зв’язати');
  byFk(strip, 'link-no:i7').click();
  assert.deepEqual(h.state().decisions.links, { accepted: [], declined: [LINK_UNIT], maps: {} });
  assert.deepEqual(h.calls.apply.at(-1), { focus: 'menu:i7', say: LINKS_TEXT.declined });
  assert.equal(h.calls.dialogs.length, 0);
  // Мала картка: одна кнопка-питання, до відповіді нічого не змінюється.
  const small = harness();
  const ask = byFk(small.links.strip(fuelInst(2), suggestion), 'link-ask:i7');
  assert.deepEqual([ask.textContent, ask.getAttribute('aria-haspopup')], ['Зв’язати таблиці?', 'dialog']);
  ask.click();
  const dialog = small.calls.dialogs[0];
  assert.deepEqual([dialog.opts.title, dialog.opts.text, dialog.opts.actions.map(item => item.label)],
    ['Зв’язати таблиці?', MSG.linkUnit, ['Пізніше', 'Не зв’язувати', 'Зв’язати']]);
  assert.deepEqual(small.state().decisions.links.accepted, []);
});

test('«Зв’язати» без виведеної карти: діалог номерів частин; без жодного номера не закривається; з номерами — карта й зв’язок', () => {
  const h = harness();
  byFk(h.links.strip(fuelInst(), suggestion), 'link-yes:i7').click();
  assert.equal(h.calls.apply.length, 0, 'до відповіді в діалозі нічого не зв’язано');
  const dialog = h.calls.dialogs[0];
  assert.deepEqual([dialog.opts.title, dialog.opts.text, dialog.opts.back], [LINKS_TEXT.mapTitle, LINKS_TEXT.mapText, 'menu:i7']);
  const selects = dialog.box.all(node => node.tagName === 'SELECT');
  assert.deepEqual(selects.map(select => select.getAttribute('data-fk')), ['linkmap:0', 'linkmap:1']);
  assert.equal(selects[0].getAttribute('data-autofocus'), '', 'фокус — на першому списку');
  assert.deepEqual(dialog.box.all(hasClass('eb-linkmap-name')).map(node => node.textContent), ['Навчальна ланка', 'Управління']);
  assert.deepEqual(dialog.box.all(hasClass('eb-linkmap-note')).map(node => node.textContent), ['у таблицях номера немає', 'номер у графі «Посада» чи «Підрозділ»']);
  assert.deepEqual(selects.map(select => select.value), ['0', '2'], 'попередній вибір: виведений номер');
  assert.deepEqual(selects[0].all(node => node.tagName === 'OPTION').map(node => node.textContent), [LINKS_TEXT.none, 'А0001', 'А0002']);
  // Жодного номера: рядок стану каже, діалог лишається, нічого не записано.
  selects[1].value = '0';
  byFk(dialog.box, 'linkmap-ok').click();
  assert.equal(dialog.box.all(hasClass('eb-linkmap-status'))[0].textContent, LINKS_TEXT.pickOne);
  assert.deepEqual([dialog.closed, h.calls.apply.length, globalThis.document.activeElement], [false, 0, selects[0]]);
  selects[0].value = '1';
  selects[1].value = '2';
  byFk(dialog.box, 'linkmap-ok').click();
  assert.deepEqual([dialog.closed, dialog.keepFocus], [true, true]);
  assert.deepEqual(h.state().decisions.links, { accepted: [LINK_UNIT], declined: [], maps: { [LINK_UNIT]: { 'Навчальна ланка': ['А0001'], Управління: ['А0002'] } } });
  assert.deepEqual(h.calls.apply.at(-1), { focus: 'menu:i7', say: 'Зв’язано. Номери частин вказано для всіх підрозділів (2): фільтр за підрозділом діє й на таблицю ПММ.' });
  // «Скасувати» нічого не пише.
  const other = harness();
  byFk(other.links.strip(fuelInst(), suggestion), 'link-yes:i7').click();
  byFk(other.calls.dialogs[0].box, 'linkmap-cancel').click();
  assert.deepEqual([other.calls.dialogs[0].closed, other.calls.apply.length], [true, 0]);
});

test('«Зв’язати» з виведеною картою (номер у заголовку аркуша) — зв’язано одразу, без діалогу', () => {
  const h = harness({ titled: true });
  byFk(h.links.strip(fuelInst(), suggestion), 'link-yes:i7').click();
  assert.equal(h.calls.dialogs.length, 0);
  assert.deepEqual(h.state().decisions.links, { accepted: [LINK_UNIT], declined: [], maps: {} });
  assert.deepEqual(h.calls.apply.at(-1), { focus: 'menu:i7', say: LINKS_TEXT.accepted });
});

test('шторка «Зв’язки таблиць»: шар дашборда з поверненням фокуса, три частини, межа 300 і запис у «Файлах»', () => {
  const h = harness({ links: fakeLinks(305) });
  h.links.open('open:i3');
  assert.equal(h.links.isOpen(), true);
  const layer = h.calls.pushed[0];
  assert.deepEqual([layer.kind, layer.back, layer.el.getAttribute('role'), layer.el.getAttribute('aria-modal'), layer.el.getAttribute('aria-labelledby')],
    ['drawer', 'open:i3', 'dialog', 'true', 'eb-links-title']);
  assert.equal(h.layerNode.children[0], layer.root);
  assert.equal(h.calls.focused[0], layer.el, 'фокус — у шторці');
  const aside = layer.el;
  assert.equal(aside.all(hasClass('eb-drawer-title'))[0].textContent, 'Зв’язки таблиць');
  assert.equal(byFk(aside, 'links-close').getAttribute('aria-label'), 'Закрити «Зв’язки таблиць»');
  assert.deepEqual(aside.all(hasClass('eb-cat-group')).map(node => node.textContent), ['Розбіжності між таблицями', 'Неточні збіги осіб', 'Рішення про зв’язки']);
  // Згори — числа картки «Зв’язки» і чому розбіжності нижче інші (P6 review F3).
  const card = aside.all(hasClass('eb-links-card'))[0];
  assert.equal(card.getAttribute('role'), 'note');
  assert.match(card.textContent, /^Картка «Зв’язки»: у кількох таблицях \d+ з \d+ ос/u);
  assert.ok(card.textContent.includes(LINKS_TEXT.compareNote));
  assert.deepEqual(aside.all(hasClass('eb-links-cut')).map(node => node.textContent), ['Показано 300 з 305 розбіжностей.']);
  const items = aside.all(hasClass('eb-links-item'));
  assert.equal(items.filter(node => !node.getAttribute('data-kind')).length, 300, 'розбіжностей не більше 300');
  assert.deepEqual(aside.all(hasClass('eb-links-pairs'))[0].textContent, 'А.xlsx ↔ Б.xlsx · осіб 305');
  // Неточні збіги — з набору даних теки.
  assert.deepEqual(items.filter(node => node.getAttribute('data-kind')).map(node => node.getAttribute('data-kind')),
    ['spelling', 'birth', 'birthDiff', 'positions', 'records', 'ambiguous']);
  // Значення відкриває запис у «Файлах»: шторка закривається без повернення фокуса (фокус іде у «Файли»).
  const chip = byFk(aside, 'links-rec:0:0:0');
  assert.deepEqual([chip.textContent, chip.getAttribute('title')], ['м-р — А.xlsx · БР', 'Відкрити запис «Тестенко Іван Петрович»']);
  chip.click();
  assert.deepEqual(h.calls.opened, [{ key: 'Тестенко Іван Петрович', fileName: 'А.xlsx', sheet: 'БР', row: 4 }]);
  assert.deepEqual(h.calls.dropped, [[layer, true]]);
  assert.equal(h.links.isOpen(), false);
  // Без маршруту до «Файлів» значення — просто текст.
  const plain = harness({ record: false });
  plain.links.open();
  assert.equal(byFk(plain.calls.pushed[0].el, 'links-rec:0:0:0'), null);
});

test('шторка: «Розірвати» й «Повернути пропозицію» — рішення в документі теки, фокус на рядку зв’язку; Escape-закриття — шар', () => {
  const h = harness();
  h.setState(h.f.core.acceptLink(h.state(), LINK_UNIT));
  h.links.open('menu:i3');
  let aside = h.calls.pushed[0].el;
  const row = () => aside.all(hasClass('eb-links-decision'))[0];
  assert.deepEqual([row().getAttribute('data-status'), row().all(hasClass('eb-chip'))[0].textContent], ['accepted', 'зв’язано']);
  assert.deepEqual(row().all(hasClass('eb-links-codes'))[0].all(node => node.tagName === 'LI').map(node => node.textContent),
    ['Навчальна ланканомера немає', 'УправлінняА0002 · номер у графі «Посада» чи «Підрозділ»']);
  assert.equal(byFk(aside, `links-codes:${LINK_UNIT}`).textContent, 'Номери частин…');
  byFk(aside, `links-break:${LINK_UNIT}`).click();
  assert.deepEqual(h.state().decisions.links.accepted, []);
  assert.deepEqual(h.calls.apply.at(-1), { focus: `links-row:${LINK_UNIT}`, say: 'Зв’язок розірвано.' });
  assert.equal(row().getAttribute('data-status'), 'open', 'шторка перемальована з нового стану');
  assert.equal(byFk(aside, `links-row:${LINK_UNIT}`).getAttribute('tabindex'), '-1');
  h.setState(h.f.core.declineLink(h.state(), LINK_UNIT));
  h.links.sync();
  byFk(aside, `links-restore:${LINK_UNIT}`).click();
  assert.deepEqual([h.state().decisions.links.declined, h.calls.apply.at(-1).say], [[], 'Пропозицію зв’язку повернуто.']);
  // «Номери частин…» прийнятого зв’язку: той самий діалог, кнопка «Зберегти номери», зв’язок лишається прийнятим.
  h.setState(h.f.core.acceptLink(h.state(), LINK_UNIT));
  h.links.sync();
  byFk(aside, `links-codes:${LINK_UNIT}`).click();
  const dialog = h.calls.dialogs.at(-1);
  assert.deepEqual([dialog.opts.back, byFk(dialog.box, 'linkmap-ok').textContent], [`links-codes:${LINK_UNIT}`, 'Зберегти номери']);
  dialog.box.all(node => node.tagName === 'SELECT')[0].value = '1';
  byFk(dialog.box, 'linkmap-ok').click();
  assert.deepEqual(h.state().decisions.links.accepted, [LINK_UNIT]);
  assert.equal(h.calls.apply.at(-1).say.startsWith('Номери частин збережено. Номери частин вказано для всіх підрозділів (2)'), true);
  // Закриття — через шар дашборда (там Escape, Tab по колу й повернення фокуса на `back`).
  h.calls.pushed[0].close();
  assert.deepEqual(h.calls.dropped.at(-1), [h.calls.pushed[0], false]);
  // Поза дашбордом шторки немає.
  h.links.open();
  aside = h.calls.pushed.at(-1).el;
  h.ui.view = 'people';
  h.links.sync();
  assert.equal(h.links.isOpen(), false);
});

test('шторка: поки «Льотний склад» читається — так і сказано; без розбіжностей — що графи збігаються; телефонів і грифа немає', () => {
  const h = harness({ links: null });
  h.links.open();
  const aside = h.calls.pushed[0].el;
  assert.equal(aside.all(node => node.getAttribute('role') === 'status')[0].textContent, LINKS_TEXT.loading);
  h.peopleState.links = fakeLinks(0);
  h.links.sync();
  assert.ok(aside.textContent.includes(LINKS_TEXT.noConflicts));
  assert.equal(aside.all(node => node.getAttribute('data-fk') === 'links-field').length, 0, 'без розбіжностей вибору графи немає');
  assert.equal(/\+380|0000-000|телефон|службового користування/iu.test(aside.textContent), false);
});
