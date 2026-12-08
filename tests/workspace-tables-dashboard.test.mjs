// Дашборд вкладки «Таблиці»: чиста модель (tables-dashboard-core.js) на синтетичних формах і
// текстові контракти вигляду. Лише вигадані прізвища та числа.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  aircraftSummary, sectionShare, chartFacet, dashboardModel, filterDashboardRecords, matchesFacet, flightFieldsOf, formColumnsText, hoursText, parseDay, personKey, isMarked, loadDashboardBooks, numberText, parseQuantity,
} from '../src/workspace/tables-dashboard-core.js';
import { chartModel } from '../src/dashboard-module-charts-core.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

const roster = {
  fileName: 'БР синтетичний.xlsx',
  writable: true,
  layout: {
    sheet: 'БР',
    kind: 'roster',
    kindLabel: 'Бойовий розрахунок',
    fields: [
      { id: 'C', label: 'П.І.Б.', kind: 'text', key: true, editable: false },
      { id: 'H', label: 'Наліт за 2026', kind: 'number', key: false, editable: true },
      { id: 'H+1', label: 'Наліт за 2026 (2-й рядок)', kind: 'number', key: false, editable: true },
      { id: 'M', label: 'День ПМУ', kind: 'mark', key: false, editable: true },
      { id: 'N', label: 'Ніч ПМУ', kind: 'mark', key: false, editable: true },
    ],
    records: [
      { row: 8, rows: 2, key: 'Тестенко І.І.', section: ['Управління'], vacant: false, values: { H: '120:30', 'H+1': '10', M: '+', N: ' ' } },
      { row: 10, rows: 2, key: 'Прикладенко П.П.', section: ['1 АЕ'], vacant: false, values: { H: '80,5', M: '+ ', N: '+' } },
      { row: 12, rows: 2, key: 'Зразковий С.С.', section: ['1 АЕ'], vacant: false, values: { H: '', M: '-', N: '' } },
      { row: 14, rows: 1, key: '', section: ['1 АЕ'], vacant: true, values: {} },
    ],
  },
};

const fuel = {
  fileName: 'Додаток по ПММ.xlsx',
  writable: true,
  layout: {
    sheet: 'Лист1',
    kind: 'fuel',
    kindLabel: 'Забезпечення пальним (ПММ)',
    fields: [
      { id: 'B', label: 'Військова частина', kind: 'text', key: true, editable: false },
      { id: 'D', label: 'Отримано пального', kind: 'text', key: false, editable: true },
      { id: 'E', label: 'Використано пального', kind: 'number', key: false, editable: true },
      { id: 'F', label: 'Залишок пального', kind: 'text', key: false, editable: true },
    ],
    records: [
      { row: 7, rows: 1, key: 'А0001 · Аеродром 1', section: [], vacant: false, values: { D: '20т', E: '5', F: '55т' } },
      { row: 8, rows: 1, key: 'А0002 · Аеродром 2', section: [], vacant: false, values: { D: '10', E: '2,5', F: '40 т' } },
    ],
  },
};

const books = [
  {
    file: { name: 'БР синтетичний.xlsx', format: 'xlsx', writable: true },
    summary: { sheets: [{ name: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', records: 4, vacant: 1 }] },
    views: [roster],
    history: { journal: [
      { fileName: 'БР синтетичний.xlsx', sheet: 'БР', recordKey: 'Тестенко І.І.', cells: '["H8","M8"]', writtenAt: '2026-12-04T10:00:00Z' },
    ] },
  },
  {
    file: { name: 'Додаток по ПММ.xlsx', format: 'xlsx', writable: true },
    summary: { sheets: [{ name: 'Лист1', kind: 'fuel', kindLabel: 'Забезпечення пальним (ПММ)', records: 2, vacant: 0 }] },
    views: [fuel],
    history: { journal: [
      { fileName: 'Додаток по ПММ.xlsx', sheet: 'Лист1', recordKey: 'А0001 · Аеродром 1', cells: '["F7"]', writtenAt: '2026-12-05T08:30:00Z' },
    ] },
  },
  { file: { name: 'Рівень.xls', format: 'xls', writable: false }, views: [], error: 'Файл пошкоджено' },
  { file: { name: 'Довідка.docx', format: 'docx', writable: false }, views: [] },
];

test('parseQuantity розуміє числа з комою, одиницями й години:хвилини', () => {
  assert.equal(parseQuantity('12,5'), 12.5);
  assert.equal(parseQuantity('55т'), 55);
  assert.equal(parseQuantity('40 т'), 40);
  assert.equal(parseQuantity('1 250'), 1250);
  assert.ok(Math.abs(parseQuantity('384:50') - (384 + 50 / 60)) < 1e-9);
  assert.equal(parseQuantity(''), null);
  assert.equal(parseQuantity('01.02.2026'), null);
  assert.equal(parseQuantity('звільн'), null);
  assert.equal(parseQuantity('384:50/11:40'), null);
  assert.equal(hoursText(384 + 50 / 60), '384:50');
  assert.equal(numberText(1250.56), '1 250,6');
  assert.ok(isMarked('+ ') && isMarked('X') && !isMarked(' ') && !isMarked('-'));
});

test('dashboardModel рахує записи, вакантні, наліт, позначки й пальне лише з клітинок записів', () => {
  const model = dashboardModel(books);
  const kpi = Object.fromEntries(model.kpis.map(card => [card.id, card]));
  assert.equal(model.empty, false);
  assert.deepEqual(model.totals, { files: 4, forms: 2, people: 5, persons: 3, vacant: 1, sections: 2 });
  assert.equal(kpi.files.value, '4');
  assert.equal(kpi.files.note, 'Не прочитано: 1');
  assert.equal(kpi.records.value, '3');
  assert.equal(kpi.records.label, 'Льотний склад');
  // Вакантні — всередині картки «Укомплектованість»: 5 з 6 посад зайнято.
  assert.equal(kpi.vacant.label, 'Укомплектованість');
  assert.equal(kpi.vacant.value, '83%');
  assert.equal(kpi.vacant.vacant, 1);
  assert.equal(kpi.vacant.bar, 83);
  // 3 особи × 2 графи позначок = 6 клітинок, заповнено 3.
  assert.equal(kpi.marks.value, '50%');
  assert.equal(kpi.marks.note, '3 з 6 клітинок');
  // 120:30 + 10 + 80,5 = 211 год.
  assert.equal(kpi.flight.value, '211:00');
  assert.equal(kpi.fuel.value, '95');
  // Записи без розділу — окремою смугою, а не стовпчиком серед розділів.
  assert.deepEqual(model.sections.map(row => [row.section, row.records, row.vacant]), [['1 АЕ', 2, 1], ['Управління', 1, 0]]);
  assert.equal(model.noSection.records, 2);
  assert.equal(model.charts.find(chart => ['sections', 'staffing', 'flight'].includes(chart.id)), undefined);
  const flow = model.charts.find(chart => chart.id === 'fuel-flow');
  assert.deepEqual(flow.rows[1], { category: 'А0002 · Аеродром 2', value: 10, reference_value: 2.5 });
  assert.deepEqual({ ...model.staffing, bySection: undefined }, { total: 6, occupied: 5, vacant: 1, share: 83, bySection: undefined });
  assert.deepEqual(model.staffing.bySection, [{ section: '1 АЕ', vacant: 1, total: 3 }]);
  assert.equal(model.flightKnown, true);
  assert.equal(model.sections.reduce((sum, row) => sum + (row.hours ?? 0), 0) + (model.noSection.hours ?? 0), 211);
});

test('кожна діаграма дашборда будується спільним chartModel без запасної таблиці', () => {
  const model = dashboardModel(books);
  assert.ok(model.charts.length >= 3);
  for (const chart of model.charts) {
    const built = chartModel(chart.module, chart.rows);
    assert.equal(built.kind, chart.module.visualKind, chart.id);
    assert.equal(built.fallback, undefined, chart.id);
    assert.equal(built.empty, false, chart.id);
  }
});

test('стан таблиць, журнал записів (свіжі зверху) і пошук у базі записів', () => {
  const model = dashboardModel(books);
  assert.deepEqual(model.files.map(file => file.state.label), ['Внесення даних', 'Внесення даних', 'Не прочитано', 'Документ Word']);
  assert.equal(model.files[0].records, 3);
  assert.equal(model.files[0].vacant, 1);
  assert.equal(model.journal[0].fileName, 'Додаток по ПММ.xlsx');
  assert.equal(model.journal[0].when, '2026-12-05 08:30');
  assert.equal(model.journal[1].cells, 2);
  assert.equal(model.records.length, 6);
  assert.equal(filterDashboardRecords(model.records, { query: 'прикладенко' }).length, 1);
  assert.equal(filterDashboardRecords(model.records, { query: 'пмм' }).length, 2);
  assert.equal(filterDashboardRecords(model.records, { vacantOnly: true }).length, 1);
});

test('порожня тека дає порожню модель без діаграм', () => {
  const model = dashboardModel([]);
  assert.equal(model.empty, true);
  assert.equal(model.charts.length, 0);
  assert.equal(model.kpis.find(card => card.id === 'files').value, '0');
});

test('loadDashboardBooks читає наявними командами, помилка одного файла не зупиняє решту', async () => {
  const calls = [];
  const api = {
    inspect: async (folderId, name) => {
      calls.push(['inspect', name]);
      if (name === 'Зламаний.xlsx') throw new Error('Не вдалося прочитати');
      return { sheets: [{ name: 'БР', records: 4 }, { name: 'Лист2', records: 0 }] };
    },
    read: async (folderId, name, sheet) => { calls.push(['read', name, sheet]); return roster; },
    history: async (folderId, name) => { calls.push(['history', name]); return { journal: [] }; },
  };
  const result = await loadDashboardBooks(api, 'folder-1', [
    { name: 'БР.xlsx', format: 'xlsx', writable: true },
    { name: 'Зламаний.xlsx', format: 'xlsx', writable: true },
    { name: 'Рівень.xls', format: 'xls', writable: false },
    { name: 'Довідка.docx', format: 'docx', writable: false },
  ]);
  assert.equal(result.length, 4);
  assert.equal(result[1].error, 'Не вдалося прочитати');
  assert.deepEqual(calls, [
    ['inspect', 'БР.xlsx'], ['read', 'БР.xlsx', 'БР'], ['history', 'БР.xlsx'],
    ['inspect', 'Зламаний.xlsx'],
    ['inspect', 'Рівень.xls'], ['read', 'Рівень.xls', 'БР'],
  ]);
});

test('вигляд дашборда: лише textContent, спільні діаграми; вкладка «Дашборд» — модулі easyBASE', async () => {
  // tables-dashboard.js лишається до P9 (його моделі ще читає «Льотний склад»), але вкладка його не відкриває.
  const view = await read('src/workspace/tables-dashboard.js');
  const tables = await read('src/workspace/tables.js');
  assert.doesNotMatch(view, /innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(view, /from '\.\.\/dashboard-module-charts\.js'/);
  assert.match(view, /from '\.\.\/dashboard-module-charts-core\.js'/);
  assert.match(view, /import '\.\.\/dashboard-module-catalog\.css'/);
  assert.match(tables, /import\('\.\/easybase\/easybase-dashboard\.js'\)/);
  assert.doesNotMatch(tables, /tables-dashboard\.js/);
  assert.match(tables, /'Дашборд'/);
  // Нових команд Tauri дашборд не потребує: лише ті, що вже дозволені для вкладки.
  assert.doesNotMatch(view, /invoke\(/);
});

test('наліт без подвійного рахунку: «Загальний наліт», інакше найпізніший рік; ПММ не рахуємо', () => {
  const f = (id, label) => ({ id, label, kind: 'number', key: false, editable: true });
  const ids = layout => flightFieldsOf(layout).map(field => field.id);
  assert.deepEqual(ids({ kind: 'roster', fields: [f('I', 'Загальний наліт'), f('J', 'Наліт за ВНЗ'), f('L', 'Наліт за 2026'), f('M', 'Наліт по типах')] }), ['I']);
  assert.deepEqual(ids({ kind: 'training', fields: [f('H', 'наліт у 2025 році'), f('I', 'наліт у 2026 році')] }), ['I']);
  assert.deepEqual(ids({ kind: 'fuel', fields: [f('G', 'Загальний наліт за в/ч')] }), []);
});

test('особи без дублів між формами, звання, клас, ЛЛК і всі графи форми для «Бази даних»', () => {
  const field = (id, label, kind = 'text', key = false) => ({ id, label, kind, key, editable: !key });
  const br = {
    fileName: 'БР.xlsx', writable: true,
    layout: {
      sheet: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок',
      fields: [field('E', 'П.І.Б.', 'text', true), field('D', 'Військове звання'), field('H', 'клас'), field('I', 'Загальний наліт', 'number'), field('AE', 'ЛЛК', 'date'), field('Z', 'Пуски', 'text')],
      records: [
        { row: 8, rows: 2, key: 'Тестенко Іван Іванович', section: ['1 АЕ'], vacant: false, values: { D: 'к-н', H: '1', I: '1200', AE: '01.10.2025' } },
        { row: 10, rows: 2, key: 'Прикладенко Петро Петрович', section: ['1 АЕ'], vacant: false, values: { D: 'ст. л-т', H: '3', I: '300', AE: '20.12.2025' } },
        { row: 12, rows: 2, key: 'Зразковий Семен Семенович', section: ['1 АЕ'], vacant: false, values: { D: 'ст.л-т', I: '150', AE: '01.06.2026' } },
      ],
    },
  };
  const level = {
    fileName: 'Рівень.xls', writable: false,
    layout: {
      sheet: 'ТрАЕ', kind: 'training', kindLabel: 'Рівень підготовки',
      fields: [field('D', 'Прізвище та ініціали', 'text', true), field('G', 'Загальний наліт', 'number')],
      records: [{ row: 9, rows: 1, key: 'ТЕСТЕНКО І.І.', section: [], vacant: false, values: { G: '1250' } }],
    },
  };
  const model = dashboardModel([
    { file: { name: 'БР.xlsx', format: 'xlsx', writable: true }, views: [br] },
    { file: { name: 'Рівень.xls', format: 'xls', writable: false }, views: [level] },
    { file: { name: 'Стара довідка.doc', format: 'doc', writable: false }, views: [] },
  ], { now: new Date(Date.UTC(2026, 11, 5, 12)) });
  const kpi = Object.fromEntries(model.kpis.map(card => [card.id, card]));
  assert.equal(personKey('Тестенко Іван Іванович'), personKey('ТЕСТЕНКО І.І.'));
  assert.equal(parseDay('31.02.2026'), null);
  assert.equal(kpi.records.value, '3');
  assert.match(kpi.records.note, /у кількох формах: 1/);
  // Тестенко: у двох формах — більше з двох (1250), а не сума.
  assert.equal(kpi.flight.value, '1700:00');
  assert.deepEqual(model.charts.find(chart => chart.id === 'rank').rows, [{ category: 'ст.л-т', value: 2 }, { category: 'к-н', value: 1 }]);
  assert.deepEqual(model.charts.find(chart => chart.id === 'class').rows, [{ category: '1 клас', value: 1 }, { category: '3 клас', value: 1 }]);
  // ЛЛК: 01.10.2025 + 12 міс. — прострочено; 20.12.2025 — спливає за 15 днів; 01.06.2026 — гаразд.
  assert.equal(kpi.medical.value, '1');
  assert.deepEqual(model.attention.map(item => [item.key, item.status, item.due]), [
    ['Тестенко Іван Іванович', 'Прострочено', '01.10.2026'],
    ['Прикладенко Петро Петрович', 'Скоро', '20.12.2026'],
  ]);
  const form = model.forms.find(item => item.id === 'БР.xlsx|БР');
  // Порожня графа «Пуски» в «Базу даних» не потрапляє.
  assert.deepEqual(form.columns.map(column => column.id), ['E', 'D', 'H', 'I', 'AE']);
  const rows = filterDashboardRecords(model.records, { formId: form.id, query: 'ст.л-т' });
  // Звання нормалізоване: «ст. л-т» і «ст.л-т» знаходяться одним пошуком.
  assert.deepEqual(rows.map(row => row.row), [10, 12]);
  assert.deepEqual(formColumnsText(form.columns, rows[1]), ['Зразковий Семен Семенович', 'ст.л-т', '', '150', '01.06.2026']);
  assert.equal(model.files[2].state.label, 'Word 97–2003 не читається');
});

test('клік по діаграмі й картці фільтрує «Базу даних»', () => {
  const rec = (row, extra) => ({ row, key: `Особа ${row}`, section: '1 АЕ', kindLabel: 'Бойовий розрахунок', vacant: false, fuel: false, marks: [], values: {}, ...extra });
  const records = [
    rec(1, { rank: 'к-н', klass: '1 клас', marks: ['Пуски'] }),
    rec(2, { section: '1 АЕ · 2 ланка', rank: 'ст.л-т', klass: '3 клас' }),
    rec(3, { section: '2 АЕ', vacant: true, key: 'вакант' }),
    rec(4, { section: 'ПММ', kindLabel: 'Облік ПММ', fuel: true, key: 'ТС-1' }),
  ];
  const pick = facet => filterDashboardRecords(records, { facet }).map(record => record.row);
  assert.deepEqual(pick(chartFacet('sections', '1 АЕ')), [1, 2]);
  assert.deepEqual(pick(chartFacet('staffing', 'Вакантно')), [3]);
  assert.deepEqual(pick(chartFacet('staffing', 'Зайнято')), [1, 2]);
  assert.deepEqual(pick(chartFacet('rank', 'к-н')), [1]);
  assert.deepEqual(pick(chartFacet('class', '3 клас')), [2]);
  assert.deepEqual(pick(chartFacet('marks', 'Пуски')), [1]);
  assert.deepEqual(pick(chartFacet('kinds', 'Облік ПММ')), [4]);
  assert.deepEqual(pick(chartFacet('fuel-left', 'ТС-1')), [4]);
  assert.deepEqual(pick({ type: 'fuel' }), [4]);
  assert.equal(chartFacet('sections', 'Інші (згруповано)'), null);
  assert.equal(chartFacet('unknown', 'x'), null);
  assert.equal(matchesFacet(records[0], null), true);
  // Фільтр з кліку поєднується з пошуком.
  assert.deepEqual(filterDashboardRecords(records, { facet: chartFacet('sections', '1 АЕ'), query: 'особа 2' }).map(r => r.row), [2]);
});

test('дашборд: усе клікабельне, вакантну посаду можна призначити', async () => {
  const view = await read('src/workspace/tables-dashboard.js');
  for (const text of ["role', 'button'", 'onOpenFile', 'onAddRecord', '+ Додати особу', 'chartFacet', 'ws-dash-facet', "'Призначити'", 'data-chart']) {
    assert.ok(view.includes(text), `немає «${text}» у tables-dashboard.js`);
  }
  const tables = await read('src/workspace/tables.js');
  assert.ok(tables.includes('ПІБ нової особи'));
  assert.ok(tables.includes('onOpenFile'));
  assert.ok(tables.includes('addRecordFromDashboard'));
});

test('макет «Глибина»: смуга розділу від найбільшого й підсумок типів ПС без дублів осіб', () => {
  const rows = [{ section: 'А', records: 8, vacant: 2 }, { section: 'Б', records: 3, vacant: 0 }];
  assert.deepEqual(sectionShare(rows[0], rows), { occupied: 80, vacant: 20 });
  assert.deepEqual(sectionShare(rows[1], rows), { occupied: 30, vacant: 0 });
  const records = [
    { person: 'тестенко і', aircraft: ['mi-8'] },
    { person: 'тестенко і', aircraft: ['mi-8', 'mi-2'] },
    { person: 'прикладенко п', aircraft: [] },
    { vacant: true, aircraft: ['mi-8'] },
  ];
  assert.deepEqual(aircraftSummary([{ hours: 599 }, { hours: 15 }], records), { types: 2, people: 1, hours: 614 });
});

test('вигляд дашборда за макетом: щільна сітка показників, розділи, укомплектованість, стиль «Глибина»', async () => {
  const view = await read('src/workspace/tables-dashboard.js');
  const css = await read('src/workspace/workspace.css');
  const depth = await read('src/workspace/workspace-depth.css');
  for (const text of ['Записи і наліт за розділами', 'без розділу', 'Розподілити', 'Укомплектованість', 'ws-dash-split', 'is-summary', 'gridColumn']) assert.ok(view.includes(text), text);
  // Макет easyBASE (06.12.2026): кільце частки замість смуги, 6 карток у ряд, банер теки й заголовок.
  assert.match(view, /function ring\(/);
  assert.doesNotMatch(view, /function bar\(/);
  assert.match(view, /class: `ws-dash-frame ws-dash-badge/);
  assert.match(view, /class: 'ws-dash-head'/);
  const eb = await read('src/workspace/easybase/easybase.css');
  assert.match(eb, /\.ws-easybase \.ws-dash-kpis\{grid-template-columns:repeat\(6,/);
  assert.match(eb, /\.ws-easybase-page\{[^}]*--accent:#c6dc3a/);
  assert.match(await read('src/workspace/easybase/app.js'), /import '\.\/easybase\.css';/);
  assert.match(css, /\.ws-dash-kpis\{grid-template-columns:repeat\(4,/);
  assert.match(css, /\.ws-dash-types\{grid-template-columns:repeat\(6,/);
  assert.match(depth, /\.ws-dash-kpi \{[^}]*var\(--dp-panel\)/);
});

test('easyBASE: без банера, знак бригади перед «Основними показниками», тека — у шапці', async () => {
  // Знак бригади перенесено з tables-dashboard.js без змін у easybase-emblem.js; шапку малює easybase-dashboard.js.
  const dash = await read('src/workspace/easybase/easybase-dashboard.js');
  const emblem = await read('src/workspace/easybase/easybase-emblem.js');
  assert.doesNotMatch(dash, /Кабінет|is-banner|bannerTitle/);
  assert.match(dash, /class: 'eb-head-main' \}, *\n? *emblem\.enabled \? emblem\.unitBadge\(emblem\.chosen\(\)\) : null/);
  assert.match(emblem, /function unitBadge\(emblem\)/);
  assert.match(emblem, /class: `ws-dash-frame ws-dash-badge/);
  assert.match(emblem, /'Завантажити свій…'/);
  assert.match(emblem, /const EMBLEM_SIZE = 256;/);
  const tables = await read('src/workspace/tables.js');
  // Ключі даних профілю — лише малі літери: давня назва «tables.emblemImages» ніколи не зберігалася.
  assert.match(tables, /const EMBLEM_IMAGES_KEY = 'tables\.emblem-images';/);
  assert.doesNotMatch(tables, /'tables\.emblemImages'/);
  assert.match(tables, /emblemImage: emblemImageStore\(profile, folderId\)/);
  assert.match(tables, /const MODES = \[\['dash', 'Дашборд'\], \['people', 'Льотний склад'\], \['files', 'Файли'\]\];/);
  assert.match(tables, /initial\.mode : 'dash'/);
  assert.match(tables, /if \(toolbar\) toolbar\.replaceChildren\(folderBar\(\)\);/);
  const app = await read('src/workspace/easybase/app.js');
  assert.match(app, /'← Розділи'/);
  assert.match(app, /EW_WORKSPACE\?\.requestClose/);
  assert.match(app, /toolbar \}\)/);
});
