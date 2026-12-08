// easyBASE, вкладка «Файли» (DOM, src/workspace/easybase/easybase-files.js): плитки й панель «Стовпці»,
// зібрані на малому підставному DOM. Перевіряє, що в тексті сторінки є точні підписи стану, «Використовують
// модулі: …», «приховано» для особистих граф і примітка про телефони, а телефонів і «службового користування»
// немає; кнопки мають data-fk і викликають передані дії. Лише вигадані дані (без cargo).
import assert from 'node:assert/strict';
import test from 'node:test';
import { MODULE_SHEET_FILES, moduleSheetViews } from './helpers/easybase-module-sheets.mjs';
import { XLS_HINT, buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { createEasybaseCore } from '../src/workspace/easybase/easybase-views-core.js';
import { PHONES_NOTE, columnsPanel, filesInfo } from '../src/workspace/easybase/easybase-files-core.js';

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
  append(...items) { for (const item of items) this.children.push(item); }
  get nodes() { return this.children.filter(child => typeof child !== 'string'); }
  all(test) { return this.nodes.flatMap(node => [...(test(node) ? [node] : []), ...node.all(test)]); }
}

globalThis.document = {
  createElement: tag => new Node(tag),
  createElementNS: (_ns, tag) => new Node(tag),
};

const { columnsBlock, filesBlock } = await import('../src/workspace/easybase/easybase-files.js');

const wrap = items => { const root = new Node('div'); root.append(...[items].flat().filter(Boolean)); return root; };
const byFk = (root, fk) => root.all(node => node.getAttribute('data-fk') === fk)[0] ?? null;
const hasClass = cls => node => ` ${node.className} `.includes(` ${cls} `);

/* ------------------------------------------------------------ тека: аркуші модулів + телефон і особисті графи */

const TODAY = '2026-12-07';
const PHONE = '+380 50 000 00 0';
const field = (id, column, label) => ({ id, column, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true });

function folder() {
  const views = moduleSheetViews();
  const roster = views.find(view => view.fileName === MODULE_SHEET_FILES.roster);
  roster.layout.fields.push(field('G', 7, 'Телефон'), field('H', 8, 'Сімейний стан'), field('I', 9, 'Знання іноземної мови'));
  roster.layout.records.forEach((record, index) => Object.assign(record.values, { G: `${PHONE}${index}`, H: 'одружений', I: 'англійська' }));
  const files = [
    ...Object.values(MODULE_SHEET_FILES).map(name => ({ name, format: 'xlsx', writable: true })),
    { name: 'Архів 2019.xls', format: 'xls', writable: false, readOnlyReason: 'Формат .xls лише для перегляду.' },
    { name: 'Наказ.doc', format: 'doc', writable: false },
  ];
  const dataset = buildDataset({ files, books: [], views, extras: [], errors: [] }, { today: TODAY });
  const core = createEasybaseCore(dataset, { today: TODAY });
  const rosterTable = dataset.tables.find(table => table.fileName === MODULE_SHEET_FILES.roster).id;
  return { files, core, state: core.defaultState(), rosterTable };
}

test('плитки «Файлів»: точні підписи стану, «Використовують модулі: …», data-fk кнопок, без телефонів', () => {
  const { files, core, state } = folder();
  const opened = [];
  const root = wrap(filesBlock({
    files, info: filesInfo(core, state), folderLabel: 'Навчальна тека',
    actions: file => [Object.assign(new Node('button'), { textContent: 'Відкрити' })].map(button => {
      button.setAttribute('data-fk', `file-open:${file.name}`);
      button.addEventListener('click', () => opened.push(file.name));
      return button;
    }),
  }));
  const text = root.textContent;
  assert.ok(text.includes('Файли'));
  assert.ok(text.includes(`Тека «Навчальна тека» · файлів: ${files.length}`));
  const tiles = root.all(node => node.tagName === 'ARTICLE');
  assert.equal(tiles.length, files.length);
  const tile = name => tiles.find(node => node.getAttribute('data-file') === name);
  const roster = tile(MODULE_SHEET_FILES.roster);
  assert.ok(roster.textContent.includes('Внесення даних'));
  assert.match(roster.textContent, /Використовують модулі: Льотний склад/);
  assert.equal(roster.all(hasClass('eb-file-icon'))[0].textContent, 'XLSX');
  assert.ok(tile('Архів 2019.xls').textContent.includes('Лише перегляд'));
  assert.ok(tile('Архів 2019.xls').textContent.includes(XLS_HINT), 'підказка E2 на плитці .xls');
  const doc = tile('Наказ.doc').textContent;
  assert.ok(doc.includes('Перегляд в EasyDoc'));
  assert.ok(doc.includes('Word 97–2003 не читається'));
  // кнопка плитки — та, що дала вкладка; клік викликає її дію
  byFk(root, `file-open:${MODULE_SHEET_FILES.roster}`).click();
  assert.deepEqual(opened, [MODULE_SHEET_FILES.roster]);
  assert.ok(!text.includes(PHONE) && !/телефон/iu.test(text), 'телефонів на плитках немає');
  assert.ok(!/службового користування/iu.test(text));
});

test('плитка файла, узятого модулем на дашборді: «додано, бо потрібен модулю «…»»', () => {
  const { files, core, state } = folder();
  const placed = core.place(state, 'gkp-controls');
  const title = core.modules.find(module => module.id === 'gkp-controls').title;
  const root = wrap(filesBlock({ files, info: filesInfo(core, placed), folderLabel: 'Т' }));
  const gkp = root.all(node => node.getAttribute('data-file') === MODULE_SHEET_FILES.gkp)[0];
  const mark = gkp.all(hasClass('eb-newcol'))[0];
  assert.equal(mark.textContent, `додано, бо потрібен модулю «${title}»`);
  const before = wrap(filesBlock({ files, info: filesInfo(core, state), folderLabel: 'Т' }));
  const plain = before.all(node => node.getAttribute('data-file') === MODULE_SHEET_FILES.gkp)[0];
  assert.equal(plain.all(hasClass('eb-newcol')).length, 0, 'без модуля позначки немає');
});

test('«Файли» ще читають теку: плитки зі сканом і рядок стану без модулів', () => {
  const { files } = folder();
  const root = wrap(filesBlock({ files, info: null, folderLabel: 'Т', loading: true }));
  const status = root.all(node => node.getAttribute('role') === 'status')[0];
  assert.ok(status, 'є рядок стану');
  assert.equal(root.all(node => node.tagName === 'ARTICLE').length, files.length);
  assert.ok(!root.textContent.includes('Використовують модулі'), 'до читання теки модулів не вигадуємо');
});

test('панель «Стовпці»: згорнута — лише кнопка з aria-expanded; розгорнута — стани, «приховано», телефони лише в примітці', () => {
  const { core, state, rosterTable } = folder();
  const panel = columnsPanel(core.columnsReport(state, rosterTable));
  const calls = [];
  const handlers = {
    onToggle: () => calls.push(['toggle']), onRole: (column, decision) => calls.push([column.label, decision]),
    onRestore: () => calls.push(['restore']), onForget: () => calls.push(['forget']),
  };
  const closed = wrap(columnsBlock({ panel, open: false, sheet: 'БР', ...handlers }));
  const toggle = byFk(closed, 'cols-toggle');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(toggle.getAttribute('aria-controls'), 'ws-tables-columns-body');
  assert.equal(toggle.textContent, `▸ ${panel.summary}`);
  assert.equal(closed.all(hasClass('eb-col')).length, 0, 'згорнута панель графи не показує');
  toggle.click();
  assert.deepEqual(calls, [['toggle']]);

  const open = wrap(columnsBlock({ panel, open: true, sheet: 'БР', ...handlers }));
  assert.equal(byFk(open, 'cols-toggle').getAttribute('aria-expanded'), 'true');
  assert.ok(open.all(node => node.getAttribute('id') === 'ws-tables-columns-body').length === 1);
  const cols = open.all(hasClass('eb-col'));
  assert.equal(cols.length, panel.columns.length);
  const col = label => cols.find(node => node.all(hasClass('eb-col-name'))[0]?.textContent.startsWith(label));
  assert.ok(col('П.І.Б.').textContent.includes('підтверджено'));
  const lang = col('Знання іноземної мови');
  assert.ok(lang.textContent.includes('пропозиція'));
  const personal = col('Сімейний стан');
  assert.ok(personal.textContent.includes('приховано'));
  assert.ok(personal.textContent.includes('Особисті дані: модулі з цього стовпця не пропонуються.'));
  assert.equal(personal.all(node => node.tagName === 'BUTTON').length, 0, 'особисту графу не підтверджують');
  // «Підтвердити» / «Це не вона» — кнопки з data-fk за id графи
  const id = lang.getAttribute('data-col');
  byFk(open, `cols-ok:${id}`).click();
  byFk(open, `cols-no:${id}`).click();
  assert.deepEqual(calls.slice(1), [['Знання іноземної мови', 'confirmed'], ['Знання іноземної мови', 'rejected']]);
  assert.ok(byFk(open, `cols-ok:${id}`).getAttribute('aria-label').includes('Знання іноземної мови'));
  // Примітка про телефони — точний текст §1.9; поза нею «телефон» не трапляється, значень телефонів немає.
  const note = open.all(hasClass('eb-phones-note'))[0];
  assert.equal(note.textContent, PHONES_NOTE);
  const text = open.textContent;
  assert.ok(!text.includes(PHONE));
  assert.ok(!/телефон/iu.test(text.replace(PHONES_NOTE, '')), 'графи телефону в панелі немає');
  assert.ok(!/службового користування/iu.test(text));
});

test('панель «Стовпці» без форми й під час читання', () => {
  const loading = wrap(columnsBlock({ panel: null, loading: true, open: true, sheet: 'Лист1' }));
  assert.ok(loading.all(node => node.getAttribute('role') === 'status').length === 1);
  assert.ok(byFk(loading, 'cols-toggle').textContent.startsWith('▾ Стовпці'));
  const none = wrap(columnsBlock({ panel: null, loading: false, open: true, sheet: 'Лист1' }));
  assert.equal(none.all(node => node.getAttribute('role') === 'status').length, 0);
  assert.ok(none.all(hasClass('eb-note')).length === 1);
});
