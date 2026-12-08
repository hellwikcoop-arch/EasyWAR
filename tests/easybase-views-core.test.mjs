// easyBASE, ядро видів модулів і звітів (easybase-views-core.js): синтетична частина тестів прототипу
// (test/core.test.mjs: види всіх 45 модулів, показники, що сходяться, періоди й свій період, фільтри, зв'язок,
// копії, додані стовпці, видалення стовпця, документ теки, персоналізація, звіти), перенесена на синтетичну
// теку через справжній читач (tests/helpers/easybase-reader.mjs + syntheticWorkbooks() + buildDataset) і на
// малі записи у формі відповіді читача (tests/helpers/easybase-module-sheets.mjs). Лише вигадані дані.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SYNTHETIC_FILES, SYNTHETIC_FOLDER, SYNTHETIC_SURNAMES, SYNTHETIC_TODAY, syntheticJournal, syntheticWorkbooks } from './fixtures/easybase-synthetic.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';
import { makeContract } from './helpers/easybase-view-contract.mjs';
import { moduleSheetViews } from './helpers/easybase-module-sheets.mjs';
import { NOW } from './helpers/easybase-boundaries.mjs';
import { GKP_MISSING_REASON, LINK_UNIT, buildDataset, gkpReason } from '../src/workspace/easybase/easybase-data-core.js';
import { ART_KINDS, CATALOG, CATALOG_SECTIONS, COPY_LIMIT, LABELS, MODULE_IDS, MSG, catalogFor, moduleOf } from '../src/workspace/easybase/easybase-catalog-core.js';
import { deserialize, serialize } from '../src/workspace/easybase/easybase-doc-core.js';
import { FILTER_ROLES } from '../src/workspace/easybase/easybase-roles-core.js';
import * as S from '../src/workspace/easybase/easybase-state-core.js';
import { KLASSES, rankWords } from '../src/workspace/easybase/easybase-text-core.js';
import { NBSP, count, hoursKpi, hours, hoursSum, num, tons, OF_PERSONS, OF_POSITIONS } from '../src/workspace/easybase/easybase-format-core.js';
import { MARKS, VIEW_MODULES, createEasybaseCore, defaultLayout, defaultState, medicalWindow } from '../src/workspace/easybase/easybase-views-core.js';

const TODAY = SYNTHETIC_TODAY;
const AS_OF = 'станом на 07.12.2026';
const PERIODS = [{ mode: 'week' }, { mode: 'month' }, { mode: 'all' }, { mode: 'range', from: '2026-09-01', to: '2026-10-31' }];
const FUEL = ['kpi-fuel', 'fuel-left', 'fuel-flow'];
const { checkResult } = makeContract({ today: TODAY, filterRoles: FILTER_ROLES, moduleOf: id => moduleOf(null, id) });
const unitFilter = value => ({ role: 'unit', value, label: value });
const sum = (list, fn) => list.reduce((total, item) => total + fn(item), 0);
const digits = textValue => Number(String(textValue).replace(/[^\d,]/g, '').replace(',', '.'));
/** Модулі, яким потрібні графи поза формами (4), і модулі таблиці ГКП (2). */
const ADDED = ['hours-monthly', 'fuel-norm', 'fleet', 'checks'];
const GKP = ['gkp-controls', 'gkp-break'];
const STATIC = ['p-text', 'p-image', 'p-carousel'];

/* ------------------------------------------------------------------ синтетична тека через читач */

const runs = new Map();
async function readFolder(t, options = {}, { drop = [] } = {}) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  const key = JSON.stringify([options, drop]);
  if (!runs.has(key)) runs.set(key, syntheticWorkbooks(options).then(cases => readBooks(cases.filter(item => !drop.includes(item.name)))));
  return runs.get(key);
}
const build = output => buildDataset({ ...output, journal: syntheticJournal() }, { today: TODAY, folder: SYNTHETIC_FOLDER });
async function folder(t, options, drop) {
  const output = await readFolder(t, options, drop);
  if (!output) return null;
  const dataset = build(output);
  return { output, dataset, core: createEasybaseCore(dataset) };
}
function okView(core, ref, state) {
  const result = core.viewFor(ref, state);
  assert.equal(result.status, 'ok', `${ref}: ${result.meta.hint}`);
  return result.view;
}
function walkPicks(value, out) {
  if (Array.isArray(value)) value.forEach(item => walkPicks(item, out));
  else if (value && typeof value === 'object') Object.keys(value).forEach(key => { if (key === 'pick') out.push(value[key]); else walkPicks(value[key], out); });
}
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

/* ------------------------------------------------------------------ малі записи у формі відповіді читача */

const field = (id, label, extra = {}) => ({ id, column: 1, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true, ...extra });
function handRoster(years = [2030, 2031]) {
  const fields = [field('A', '№ з/п', { kind: 'number' }), field('B', 'Посада'), field('C', 'Військове звання'), field('D', 'П.І.Б.', { key: true }),
    field('E', 'Дата народження', { kind: 'date' }), field('F', 'Клас'), field('G', 'Загальний наліт'), field('H', `Наліт за ${years[0]}`),
    field('I', `Наліт за ${years[1]}`), field('J', 'ЛЛК', { kind: 'date' })];
  const record = (row, name, section, values) => ({ row, rows: 1, key: name, section, vacant: false, values: { D: name, ...values } });
  return {
    fileName: 'Навчальний розрахунок.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null,
    layout: {
      sheet: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', headerFirstRow: 2, headerLastRow: 3, fields, notes: [], records: [
        record(5, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Командування'],
          { A: '1', B: 'Командир ланки', C: 'м-р', E: '01.02.1990', F: '1 клас', G: '1200,5', H: '110', I: '95', J: '15.01.2031' }),
        record(6, 'Пробний Петро Іванович', ['Навчальна ланка', 'Екіпажі'],
          { A: '2', B: 'Командир екіпажу', C: 'к-н', E: '02.03.1991', F: '2 клас', G: '800', H: '90,5', I: '70', J: '20.03.2030' }),
        { row: 7, rows: 1, key: 'вакант', section: ['Навчальна ланка', 'Екіпажі'], vacant: true, values: { A: '3', B: 'Штурман', D: 'вакант' } },
      ],
    },
  };
}
const handDataset = (views, today) => buildDataset({ files: [], books: [], views, extras: [], errors: [] }, { today });

/* ================================================================== без читача */

test('ядро без таблиць: усі 45 модулів — вид або «Немає даних» із поясненням, без помилок; невідомий модуль — помилка', () => {
  const core = createEasybaseCore(handDataset([], TODAY));
  const state = core.defaultState();
  assert.deepEqual(VIEW_MODULES, MODULE_IDS);
  assert.deepEqual(VIEW_MODULES, Object.values(CATALOG_SECTIONS).flat());
  assert.equal(VIEW_MODULES.length, 45);
  assert.ok(Object.isFrozen(VIEW_MODULES) && Object.isFrozen(core) && Object.isFrozen(MARKS));
  assert.deepEqual(core.VIEW_MODULES, VIEW_MODULES);
  for (const id of VIEW_MODULES) {
    const result = core.viewFor(id, state);
    checkResult(result, id);
    assert.equal(result.meta.title, moduleOf(null, id).title);
    assert.notEqual(result.status, 'error', `${id}: без таблиць — «Немає даних», не помилка`);
    if (result.status === 'empty') assert.ok(result.meta.hint, `${id}: пояснення до «Немає даних»`);
  }
  assert.equal(okView(core, 'kpi-files', state).valueText, '0');
  assert.match(core.viewFor('kpi-staffing', state).meta.hint, /^Бракує стовпців: «.+»\.$/);
  assert.equal(core.viewFor('journal', state).meta.hint, MSG.noJournal);
  assert.equal(core.viewFor('hours-monthly', state).meta.hint, 'Бракує стовпців: «Дата польоту», «Наліт за політ, год».');
  for (const id of GKP) assert.equal(core.viewFor(id, state).meta.hint, GKP_MISSING_REASON, id);
  // Напис і зображення не залежать від таблиць; банер каже, чого бракує його показнику («Наліт частини»).
  assert.deepEqual(['p-text', 'p-image'].map(id => core.viewFor(id, state).status), ['ok', 'ok']);
  assert.equal(core.viewFor('p-banner', state).meta.hint, core.viewFor('kpi-hours', state).meta.hint);
  assert.match(core.viewFor('p-banner', state).meta.hint, /^Бракує стовпців: /u);
  const unknown = core.viewFor('немає-такого', state);
  assert.deepEqual([unknown.status, unknown.view, unknown.meta.title, unknown.meta.hint], ['error', null, MSG.unknownModule, MSG.unknownModule]);
  assert.deepEqual(core.head(state), { title: 'Основні показники', sub: `таблиць 0 · осіб 0 · типів ПС 0 · ${AS_OF}`, folder: '', today: TODAY, todayText: AS_OF,
    counts: { files: 0, persons: 0, types: 0 } });
  assert.deepEqual([core.filesReport(state), core.unitOptions(), core.peopleList(state).rows], [[], [], []]);
  assert.equal(core.peopleList(state).countText, '0 осіб');
  assert.deepEqual(core.filePreview(state, 'немає'), { columns: [], rows: [], total: 0, shownText: '' });
  assert.deepEqual(core.columnsReport(state, 'немає'), { table: null, columns: [], structure: [], removed: [], almost: [], lacking: [], inFile: [] });
  assert.equal(core.menuFor(state, 'немає'), null);
  assert.throws(() => createEasybaseCore(handDataset([], TODAY), { today: '07.12.2026' }), /рррр-мм-дд|today/i);
});

test('типове розміщення — з ядра стану (розділ 6.6), «свій період» стрічки ЛЛК — від «сьогодні»', () => {
  const core = createEasybaseCore(handDataset([], TODAY));
  assert.deepEqual(defaultLayout(TODAY), S.defaultLayout(TODAY));
  assert.deepEqual(core.defaultLayout(), S.defaultLayout(TODAY));
  assert.deepEqual(core.defaultState(), defaultState(TODAY));
  assert.deepEqual(core.defaultState(), S.defaultState(TODAY));
  const timeline = core.defaultLayout().instances.find(inst => inst.moduleId === 'medical-timeline');
  assert.deepEqual(timeline.ownPeriod, { mode: 'range', from: '2026-11-01', to: '2027-02-28' });
  assert.deepEqual(medicalWindow('2027-01-15'), { mode: 'range', from: '2026-12-01', to: '2027-03-31' });
  const other = createEasybaseCore(handDataset([], '2027-01-15'));
  assert.deepEqual(other.defaultLayout().instances.find(inst => inst.moduleId === 'medical-timeline').ownPeriod, medicalWindow('2027-01-15'));
  assert.equal(other.today, '2027-01-15');
});

test('роки в підписах — із заголовків таблиць, не сталі: «Наліт за 2031»', () => {
  const dataset = handDataset([handRoster([2030, 2031])], '2031-03-01');
  assert.deepEqual([dataset.years.hoursYear, dataset.years.hoursYearPrev], [2031, 2030]);
  const core = createEasybaseCore(dataset);
  const state = core.defaultState();
  const contract = makeContract({ today: '2031-03-01', filterRoles: FILTER_ROLES, moduleOf: id => moduleOf(dataset, id) });
  for (const id of VIEW_MODULES) contract.checkResult(core.viewFor(id, state), id);
  const records = okView(core, 'records', state);
  assert.equal(records.columns.find(col => col.key === 'hoursYear').label, 'Наліт за 2031');
  assert.deepEqual(records.rows.map(row => [row.name, row.hoursYear]), [['Тестенко Іван Петрович', '95:00'], ['Пробний Петро Іванович', '70:00'], ['вакант', '—']]);
  assert.equal(records.shownText, 'Показано 3 з 3');
  const roles = core.columnsReport(state, dataset.tables[0].id).columns.map(col => [col.label, col.roleLabel]);
  assert.ok(roles.some(([label, role]) => label === 'Наліт за 2031' && role === 'Наліт за 2031'));
  assert.ok(roles.some(([label, role]) => label === 'Наліт за 2030' && role === 'Наліт за 2030'));
  // ЛЛК рахується від «сьогодні» ядра: 20.03.2030 + 12 міс. = 20.03.2031 — за 19 днів.
  const medical = okView(core, 'kpi-medical', state);
  assert.deepEqual([medical.valueText, medical.note], ['0', 'Спливає за 30 днів: 1 · осіб з датою: 2']);
  assert.deepEqual(medical.chip, { text: 'скоро 1', tone: 'warn', pick: { role: 'medicalStatus', value: 'soon', label: 'спливає за 30 днів' } });
  const person = dataset.people.find(p => p.surname === 'Пробний');
  assert.deepEqual(core.medicalOf(person.id), {
    passed: '2030-03-20', llkDue: '2031-03-20', pmoDue: '2030-09-20', llkDays: 19, pmoDays: -162, status: 'soon', chip: { text: 'ЛЛК скоро', tone: 'warn' },
  });
  assert.equal(core.medicalOf('немає'), null);
  assert.deepEqual(okView(core, 'kpi-staffing', state).note, 'Зайнято 2 з 3 посад');
  assert.equal(okView(core, 'kpi-hours', state).valueText, hoursKpi(2000.5));
  assert.deepEqual(core.head(state).sub, 'таблиць 1 · осіб 2 · типів ПС 0 · станом на 01.03.2031');
  // Колишні пропозиції теж беруть роки із заголовків.
  const year = okView(core, 'hours-year', state);
  assert.deepEqual([year.sub, year.valueText, year.note, year.delta.label], ['2031 рік, усі особи разом', hoursSum(165), `2030 рік: ${hoursSum(200.5)}`, 'проти 2030 року']);
  assert.deepEqual(okView(core, 'hours-unit', state).series.map(item => item.label), ['2030 рік', '2031 рік']);
  assert.equal(core.viewFor('hours-unit', state).meta.title, 'Наліт за підрозділами: 2030 і 2031');
});

/* ================================================================== синтетична тека */

test('кожен із 45 модулів дає правильний вид за кожного періоду і зі своїм періодом, і так само на типовому дашборді', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  let ok = 0;
  const OWN = { mode: 'range', from: '2026-10-01', to: '2026-11-30' };
  for (const period of PERIODS) {
    const shared = core.setPeriod(core.defaultState(), period);
    // Кожен модуль з датою на дашборді ще й зі своїм періодом: від спільної панелі не залежить.
    const own = shared.layout.instances.filter(inst => moduleOf(dataset, inst.moduleId).dateRole)
      .reduce((state, inst) => core.setOwnPeriod(state, inst.id, OWN), shared);
    for (const state of [shared, own]) {
      const refs = [...VIEW_MODULES, ...state.layout.instances.map(inst => inst.id)];
      for (const ref of refs) {
        const result = core.viewFor(ref, state);
        const where = `${ref}@${period.mode}${state === own ? '+свій' : ''}`;
        checkResult(result, where);
        const module = moduleOf(dataset, result.meta.moduleId);
        assert.equal(result.meta.title, module.title);
        assert.equal(result.meta.periodBound, Boolean(module.dateRole), `${where}: прив’язка до періоду`);
        if (ADDED.includes(module.id) || GKP.includes(module.id)) {
          // Граф таблиці ГКП і доданих стовпців у синтетичній теці немає: модуль недоступний і каже чому.
          assert.deepEqual([result.status, result.meta.hint], ['empty', GKP.includes(module.id) ? GKP_MISSING_REASON : result.meta.hint], where);
          assert.match(result.meta.hint, GKP.includes(module.id) ? /^Потрібна таблиця ГКП/u : /^Бракує стовпців: /u, where);
        } else if (module.id === 'leave-calendar') {
          assert.deepEqual([result.status, result.meta.hint], ['empty', MSG.leaveDays], where);
        } else if (!module.dateRole && !(module.id === 'p-carousel' && ref === module.id)) {
          assert.equal(result.status, 'ok', `${where}: модуль без дати має дані`);
        }
        const inst = state.layout.instances.find(item => item.id === ref);
        if (state === own && inst && module.dateRole) {
          assert.equal(result.meta.ownPeriod, true, where);
          assert.equal(result.meta.periodText, '01.10.2026–30.11.2026', where);
        }
        if (result.status === 'ok') ok += 1;
      }
    }
  }
  assert.ok(ok >= 320, `видів зі станом «ок»: ${ok}`);
  const week = core.setPeriod(core.defaultState(), { mode: 'week' });
  for (const id of FUEL) {
    const result = core.viewFor(id, week);
    assert.deepEqual([result.status, result.view, result.meta.statusText, result.meta.hint], ['empty', null, 'Немає даних', MSG.noFuelPeriod], id);
  }
});

test('показники сходяться: «Льотний склад» і вкладка, вакансії, наліт, пальне, ЛЛК і зв’язки', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const base = core.defaultState();
  const crewRole = dataset.positions.find(pos => pos.crewRole)?.crewRole;
  const cases = [null, unitFilter('1 авіаційна ескадрилья'), { role: 'crewRole', value: crewRole }, { role: 'rank', value: 'к-н' },
    { role: 'klass', value: '1 клас' }, { role: 'acType', value: 'Ан-26' }, { role: 'medicalStatus', value: 'soon' }, { role: 'vacant', value: 'occupied' }];
  for (const filter of cases) {
    const state = filter ? core.addFilter(base, filter) : base;
    if (filter) assert.equal(state.layout.filters.length, 1, JSON.stringify(filter));
    const people = core.peopleList(state);
    assert.equal(okView(core, 'kpi-people', state).valueText, num(people.rows.length), JSON.stringify(filter));
    assert.ok(people.rows.every(row => !row.vacant));
    for (const row of people.rows) ['name', 'short', 'rank', 'position', 'unit', 'klass', 'hoursText'].forEach(key => assert.ok(row[key], key));
  }
  const alone = dataset.f21.filter(record => !record.personId).length;
  assert.equal(core.peopleList(base).rows.length, dataset.people.length + alone);
  const occupied = dataset.positions.filter(pos => pos.personId).length;
  const linkedRecords = dataset.f21.filter(record => record.personId).length;
  const several = dataset.people.filter(p => p.positionIds.length + dataset.f21.filter(record => record.personId === p.id).length >= 2).length;
  assert.equal(okView(core, 'kpi-people', base).note, `Записів про осіб: ${occupied + linkedRecords + alone} · у кількох формах: ${several} · розділів: 4`);
  assert.equal(core.viewFor('kpi-people', base).meta.gap.text, `Лише у Ф-21, без пари в Д-02: ${count(alone, ['запис', 'записи', 'записів'])}. Їх пораховано як окремих осіб без посади.`);

  // Вакансії: картка, «Розділи», «Укомплектованість за підрозділами», «База даних».
  for (const filter of [null, unitFilter('2 авіаційна ескадрилья'), { role: 'crewRole', value: crewRole }]) {
    const state = filter ? core.addFilter(base, filter) : base;
    const positions = dataset.positions.filter(pos => !filter || (filter.role === 'unit' ? pos.subunit === filter.value : pos.crewRole === filter.value));
    const vacant = positions.filter(pos => !pos.personId).length;
    const taken = positions.length - vacant;
    const staffing = okView(core, 'kpi-staffing', state);
    assert.equal(staffing.valueText, `${Math.round(taken / positions.length * 100)}%`);
    assert.equal(staffing.chip.text, `вакант ${vacant}`);
    assert.equal(staffing.note, `Зайнято ${taken} з ${count(positions.length, OF_POSITIONS)}`);
    assert.ok(Math.abs(staffing.ring - taken / positions.length) < 1e-9);
    const sections = okView(core, 'sections', state);
    assert.equal(sum(sections.rows, row => row.values[0]), taken);
    assert.equal(sum(sections.rows, row => row.values[1]), vacant);
    if (vacant) {
      const share = okView(core, 'staffing', state);
      assert.equal(share.totalText, String(vacant));
      assert.equal(sum(share.items, item => item.value), vacant);
    }
    assert.match(core.viewFor('staffing', state).meta.sub, new RegExp(`зайнято ${taken} з ${positions.length}$`));
    assert.match(okView(core, 'records', state).shownText, new RegExp(` з ${positions.length}$`));
  }
  const vacantTotal = dataset.positions.filter(pos => !pos.personId).length;
  const vacancies = core.peopleList(core.addFilter(base, { role: 'vacant', value: 'vacant' }));
  assert.equal(vacancies.rows.length, vacantTotal);
  assert.ok(vacancies.rows.every(row => row.vacant) && vacancies.countText === `Вакантних посад: ${vacantTotal}`);
  const none = core.viewFor('staffing', core.addFilter(base, { role: 'vacant', value: 'occupied' }));
  assert.deepEqual([none.status, none.meta.hint], ['empty', MSG.noVacancies]);

  // Наліт: картка, плитки типів ПС, «Розділи».
  const withHours = dataset.people.filter(p => typeof p.hoursTotal === 'number');
  const total = sum(withHours, p => p.hoursTotal);
  const hoursCard = okView(core, 'kpi-hours', base);
  assert.equal(hoursCard.valueText, hoursKpi(total));
  assert.equal(hoursCard.note, `Осіб: ${withHours.length} · у середньому ${hours(total / withHours.length)}`);
  const tiles = okView(core, 'ac-types', base).tiles;
  assert.ok(Math.abs(sum(tiles, tile => digits(tile.sub)) - total) <= tiles.length + 1, 'сума плиток ≈ загальний наліт');
  // «Розділи» рахують наліт за посадами: особа на двох посадах — у двох рядках.
  const byPositions = sum(dataset.positions.filter(pos => pos.personId), pos => dataset.people.find(p => p.id === pos.personId).hoursTotal ?? 0);
  const sectionRows = okView(core, 'sections', base).rows;
  assert.ok(Math.abs(sum(sectionRows, row => digits(row.extraText)) - byPositions) <= sectionRows.length);

  // Пальне: картка, «Залишок», «Отримано й використано».
  const monthsList = [...new Set(dataset.fuel.map(row => row.month))].sort();
  const latest = dataset.fuel.filter(row => row.month === monthsList[monthsList.length - 1]);
  const fuel = okView(core, 'kpi-fuel', base);
  assert.equal(fuel.valueText, tons(sum(latest, row => row.left)));
  assert.equal(fuel.note, `Записів з залишком: ${latest.length} · станом на 30.11.2026`);
  assert.equal(fuel.bars.length, monthsList.length);
  const bars = okView(core, 'fuel-left', base).rows;
  assert.ok(Math.abs(sum(bars, row => row.value) - sum(latest, row => row.left)) < 0.051);
  assert.deepEqual(bars.map(row => row.value), bars.map(row => row.value).slice().sort((a, b) => b - a), 'смуги впорядковано');
  const flow = okView(core, 'fuel-flow', base);
  assert.deepEqual(flow.categories.map(item => item.key), monthsList);
  const monthly = key => monthsList.map(month => Math.round(sum(dataset.fuel.filter(row => row.month === month), row => row[key] ?? 0) * 10) / 10);
  assert.deepEqual(flow.series.map(item => item.values), [monthly('received'), monthly('used')]);
  assert.deepEqual(flow.series.map(item => item.label), ['Отримано', 'Використано']);

  // ЛЛК: картка, «Потребує уваги», вкладка.
  const medical = okView(core, 'kpi-medical', base);
  const expired = dataset.people.filter(p => core.medicalOf(p.id)?.status === 'expired').length;
  const soon = dataset.people.filter(p => core.medicalOf(p.id)?.status === 'soon').length;
  assert.deepEqual([medical.valueText, medical.note], [String(expired), `Спливає за 30 днів: ${soon} · осіб з датою: ${dataset.people.length}`]);
  assert.equal(medical.tone, expired ? 'bad' : 'warn');
  assert.deepEqual(medical.pick, { role: 'medicalStatus', value: 'expired', label: 'прострочено' });
  const attention = core.viewFor('attention', base).view;
  assert.equal(attention.rows.filter(row => row.chip.text === 'Прострочено').length + attention.rows.filter(row => row.chip.text === 'Скоро').length,
    Math.min(expired + soon, 8));
  assert.equal(core.peopleList(core.addFilter(base, { role: 'medicalStatus', value: 'expired' })).rows.length, expired);
  const links = okView(core, 'kpi-links', base);
  assert.deepEqual([links.valueText, links.note, links.tone], [String(several), `розбіжностей ${dataset.links.conflicts.length} · з ${dataset.people.length} осіб`, 'warn']);
  const marks = okView(core, 'kpi-marks', base);
  assert.ok(marks.note.endsWith(`з ${num(dataset.people.length * MARKS.length)} клітинок`));
  const ranks = okView(core, 'ranks', base);
  assert.equal(sum(ranks.rows, row => row.value), dataset.people.length);
  const klass = okView(core, 'klass', base);
  assert.equal(klass.totalText, String(dataset.people.filter(p => KLASSES.includes(p.klass)).length));
  assert.deepEqual(klass.items.map(item => item.key), KLASSES.filter(name => dataset.people.some(p => p.klass === name)));
});

test('період змінює лише модулі з датою; дані лежать у межах періоду', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const states = PERIODS.map(period => core.setPeriod(core.defaultState(), period));
  for (const id of VIEW_MODULES) {
    const module = moduleOf(dataset, id);
    const results = states.map(state => core.viewFor(id, state));
    if (!module.dateRole) {
      // Напис, зображення й карусель не мають ні таблиці, ні дати: рядка «станом на» в них немає.
      const asOf = ['p-text', 'p-image', 'p-carousel'].includes(id) ? '' : AS_OF;
      for (const result of results) {
        assert.deepEqual([result.meta.periodBound, result.meta.periodText, result.meta.ownPeriod], [false, asOf, false], id);
        assert.deepEqual(result.view, results[0].view, `${id}: вид не залежить від періоду`);
      }
    } else {
      results.forEach((result, i) => assert.equal(result.meta.periodText, core.periodRange(states[i]).text, id));
      // Недоступні модулі й календар відпусток без тривалостей порожні за будь-якого періоду.
      if (![...ADDED, ...GKP, 'leave-calendar'].includes(id)) {
        assert.notDeepEqual([results[0].status, results[0].view], [results[2].status, results[2].view], `${id}: тиждень і весь період різняться`);
      } else {
        assert.ok(results.every(result => result.status === 'empty' && result.meta.hint === results[0].meta.hint), id);
      }
    }
  }
  const [week, month, , range] = states;
  const inWeek = dataset.journal.filter(item => item.date >= '2026-12-01' && item.date <= TODAY);
  const journal = okView(core, 'journal', week);
  assert.equal(journal.rows.length, Math.min(inWeek.length, 8));
  journal.rows.forEach(row => assert.match(row.dateText, /^0[1-7]\.12\.2026 \d{2}:\d{2}$/));
  const times = journal.rows.map(row => row.dateText.split(' ').map(part => part.split('.').reverse().join('')).join(''));
  assert.deepEqual(times, times.slice().sort().reverse(), 'журнал — від нових записів');
  assert.deepEqual(okView(core, 'fuel-flow', month).categories.map(item => item.key), ['2026-11'], 'за місяць — один звіт, 30.11.2026');
  assert.equal(okView(core, 'kpi-fuel', month).bars.length, 1);
  assert.deepEqual(okView(core, 'fuel-flow', range).categories.map(item => item.key), ['2026-09', '2026-10']);
  assert.equal(okView(core, 'kpi-fuel', range).note, 'Записів з залишком: 4 · станом на 31.10.2026');
  const outside = core.setPeriod(core.defaultState(), { mode: 'range', from: '2020-01-01', to: '2020-01-31' });
  assert.deepEqual([core.viewFor('journal', outside).status, core.viewFor('journal', outside).meta.hint], ['empty', MSG.noJournalPeriod]);
});

test('свій період: модуль від’єднується від спільної панелі й повертається до неї', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core } = run;
  const state = core.defaultState();
  const week = core.setPeriod(state, { mode: 'week' });
  const fuelId = state.layout.instances.find(inst => inst.moduleId === 'fuel-left').id;
  assert.equal(core.viewFor(fuelId, week).status, 'empty');
  const detached = core.setOwnPeriod(week, fuelId, { mode: 'all' });
  const own = core.viewFor(fuelId, detached);
  assert.deepEqual([own.status, own.meta.ownPeriod, own.meta.periodText], ['ok', true, core.periodRange(detached, { mode: 'all' }).text]);
  assert.deepEqual(core.viewFor(fuelId, core.setPeriod(detached, { mode: 'month' })).view, own.view, 'спільний період не чіпає модуль зі своїм періодом');
  assert.equal(core.menuFor(detached, fuelId).period.own, true);
  const back = core.setOwnPeriod(detached, fuelId, null);
  assert.deepEqual([core.viewFor(fuelId, back).meta.ownPeriod, core.viewFor(fuelId, back).meta.periodText], [false, '01.12.2026–07.12.2026']);
  const people = state.layout.instances.find(inst => inst.moduleId === 'kpi-people').id;
  assert.equal(core.viewFor(people, core.setOwnPeriod(state, people, { mode: 'week' })).meta.ownPeriod, false, 'модуль без дати не має свого періоду');
  assert.equal(core.menuFor(state, people).period, null);
  assert.equal(core.menuFor(state, people).periodNote, MSG.periodNoDate);
  assert.deepEqual(core.menuFor(state, fuelId).period.modes.map(mode => mode.label), ['Тиждень', 'Місяць', 'Весь доступний період', 'Обраний період']);
});

test('фільтр діє лише на модулі, чиї таблиці мають цю роль; решта показує його як «не діє»', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const crewRole = dataset.positions.find(pos => pos.crewRole)?.crewRole;
  const values = { unit: 'Управління', crewRole, rank: 'к-н', klass: '2 клас', acType: 'Ан-26', vacant: 'occupied', medicalStatus: 'ok' };
  // Як у прототипі; модулі ГКП тут без таблиці ГКП (фільтр не діє — нижче вони перевірені з аркушем ГКП),
  // а «Вакантні посади» діє і на Ф-21: у реєстрі кожна таблиця з «П.І.Б.» має роль вакансії.
  const expected = {
    unit: { applied: ['kpi-people', 'kpi-staffing', 'sections', 'ranks', 'meteo', 'plan-fact', 'crew-ready', 'records', 'kpi-links', 'p-smart', 'p-banner', 'checks'],
      ignored: ['kpi-fuel', 'fuel-left', 'fuel-flow', 'fuel-dynamics', 'fuel-norm', 'journal', 'kpi-files', 'files-state', 'hours-monthly', 'fleet', 'gkp-controls', 'gkp-break'] },
    crewRole: { applied: ['kpi-people', 'ranks', 'crew-ready', 'kpi-links'], ignored: ['meteo', 'plan-fact', 'fuel-left', 'gkp-controls', 'journal'] },
    rank: { applied: ['ranks', 'kpi-people', 'meteo', 'plan-fact'], ignored: ['fuel-left', 'kpi-files', 'fleet', 'gkp-controls'] },
    klass: { applied: ['klass', 'meteo'], ignored: ['kpi-fuel', 'journal'] },
    acType: { applied: ['ac-types', 'meteo', 'kpi-hours'], ignored: ['gkp-controls', 'fuel-flow'] },
    vacant: { applied: ['kpi-staffing', 'sections', 'staffing', 'records', 'meteo', 'plan-fact'], ignored: ['gkp-break', 'fuel-left'] },
    medicalStatus: { applied: ['kpi-medical', 'attention', 'medical-timeline'], ignored: ['meteo', 'plan-fact', 'fuel-dynamics', 'files-state', 'gkp-break'] },
  };
  for (const role of FILTER_ROLES) {
    const state = core.addFilter(core.defaultState(), { role, value: values[role], label: values[role] });
    assert.equal(state.layout.filters.length, 1, role);
    for (const id of expected[role].applied) {
      const meta = core.viewFor(id, state).meta;
      assert.deepEqual(meta.appliedFilters.map(item => item.role), [role], `${id}: фільтр ${role} має діяти`);
      assert.deepEqual(meta.ignoredFilters, []);
      assert.equal(meta.appliedFilters[0].label, LABELS.filterRoles[role]);
    }
    for (const id of expected[role].ignored) {
      const meta = core.viewFor(id, state).meta;
      assert.deepEqual(meta.ignoredFilters, [{ role, label: LABELS.filterColumns[role] }], `${id}: фільтр ${role} не має діяти`);
      assert.deepEqual(meta.appliedFilters, []);
      assert.deepEqual(meta.ignoredTexts, [`${MSG.filterIgnored} «${LABELS.filterColumns[role]}»`]);
    }
    for (const id of VIEW_MODULES) {
      const result = core.viewFor(id, state);
      checkResult(result, `${id}+${role}`);
      // Напис, зображення й карусель не мають таблиці: фільтр їх не стосується зовсім.
      assert.equal(result.meta.appliedFilters.length + result.meta.ignoredFilters.length, STATIC.includes(id) ? 0 : 1, `${id}: фільтр ${role} або діє, або ні`);
    }
  }
  // З аркушем ГКП фільтри за званням, класом і ЛЛК діють на модулі ГКП, а за підрозділом — ні.
  const sheets = createEasybaseCore(handDataset(moduleSheetViews(), TODAY));
  const appliedIn = (id, filter) => sheets.viewFor(id, sheets.addFilter(sheets.defaultState(), filter)).meta;
  for (const [id, filter] of [['gkp-controls', { role: 'rank', value: 'к-н' }], ['gkp-controls', { role: 'klass', value: '2 клас' }],
    ['gkp-break', { role: 'rank', value: 'м-р' }], ['gkp-break', { role: 'medicalStatus', value: 'expired' }]]) {
    assert.deepEqual(appliedIn(id, filter).appliedFilters.map(item => item.role), [filter.role], `${id}+${filter.role}`);
  }
  for (const id of ['gkp-controls', 'gkp-break', 'fleet', 'hours-monthly', 'fuel-norm']) {
    assert.deepEqual(appliedIn(id, unitFilter('Навчальна ланка')).ignoredFilters, [{ role: 'unit', label: LABELS.filterColumns.unit }], id);
  }
  assert.deepEqual(appliedIn('checks', unitFilter('Навчальна ланка')).appliedFilters.map(item => item.role), ['unit']);
});

test('фільтр справді відбирає дані, а на модулі без ролі не впливає', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const base = core.defaultState();
  const unit = '2 авіаційна ескадрилья';
  const state = core.addFilter(base, unitFilter(unit));
  const people = dataset.people.filter(p => p.subunit === unit);
  const alone = dataset.f21.filter(record => !record.personId && record.subunit === unit).length;
  assert.equal(okView(core, 'kpi-people', state).valueText, String(people.length + alone));
  assert.equal(sum(okView(core, 'ranks', state).rows, row => row.value), people.length);
  assert.equal(okView(core, 'klass', state).totalText, String(people.filter(p => KLASSES.includes(p.klass)).length));
  assert.deepEqual(okView(core, 'sections', state).rows.map(row => row.label), [unit]);
  assert.ok(okView(core, 'records', state).rows.every(row => row.unit === unit));
  for (const id of ['fuel-left', 'fuel-flow', 'kpi-fuel', 'journal', 'kpi-files', 'files-state']) {
    assert.deepEqual(core.viewFor(id, state).view, core.viewFor(id, base).view, `${id}: фільтр без ролі не змінює вид`);
  }
  const two = core.addFilter(state, { role: 'klass', value: '1 клас', label: '1 клас' });
  const firstClass = people.filter(p => p.klass === '1 клас').length + dataset.f21.filter(r => !r.personId && r.subunit === unit && r.klass === '1 клас').length;
  assert.equal(okView(core, 'kpi-people', two).valueText, String(firstClass));
  assert.equal(core.peopleList(two).rows.length, firstClass);
  const type = core.addFilter(base, { role: 'acType', value: 'Мі-8', label: 'Мі-8' });
  const typed = dataset.people.filter(p => p.hoursByType.some(item => item.type === 'Мі-8')).length
    + dataset.f21.filter(r => !r.personId && r.acTypes.includes('Мі-8')).length;
  assert.equal(okView(core, 'kpi-people', type).valueText, String(typed));
  const expiredOnly = core.addFilter(base, { role: 'medicalStatus', value: 'expired' });
  assert.equal(okView(core, 'kpi-medical', core.addFilter(base, { role: 'medicalStatus', value: 'pmo' })).valueText, '0');
  assert.equal(okView(core, 'kpi-people', expiredOnly).valueText, okView(core, 'kpi-medical', base).valueText);
});

test('фільтр «Посади», що діє на модуль, справді відбирає: записи Ф-21 і таблиці ГКП — особи, «вакантні» їх відкидають', async t => {
  // Малі аркуші (без cargo): модулі ГКП.
  const sheets = createEasybaseCore(handDataset(moduleSheetViews(), TODAY));
  const plain = sheets.defaultState();
  for (const id of GKP) {
    const vacant = sheets.viewFor(id, sheets.addFilter(plain, { role: 'vacant', value: 'vacant' }));
    assert.deepEqual(vacant.meta.appliedFilters.map(item => item.role), ['vacant'], id);
    assert.deepEqual([vacant.status, vacant.meta.hint], ['empty', 'За цим фільтром осіб у групі немає.'], id);
    assert.deepEqual(sheets.viewFor(id, sheets.addFilter(plain, { role: 'vacant', value: 'occupied' })).view, sheets.viewFor(id, plain).view, id);
  }
  const run = await folder(t);
  if (!run) return;
  const { core } = run;
  const base = core.defaultState();
  const vacant = core.addFilter(base, { role: 'vacant', value: 'vacant' });
  const occupied = core.addFilter(base, { role: 'vacant', value: 'occupied' });
  for (const id of ['meteo', 'plan-fact']) {
    const result = core.viewFor(id, vacant);
    assert.deepEqual([result.meta.appliedFilters.map(item => item.role), result.meta.ignoredFilters], [['vacant'], []], id);
    assert.deepEqual([result.status, result.meta.hint], ['empty', 'За цим фільтром осіб у Ф-21 немає.'], id);
    assert.equal(core.viewFor(id, occupied).status, 'ok', id);
    assert.deepEqual(core.viewFor(id, occupied).view, core.viewFor(id, base).view, `${id}: «зайняті» — усі записи Ф-21`);
  }
  // Загальне правило: фільтр «вакантні», що діє на модуль, не лишає його вид таким, як без фільтра
  // («Вакантні посади» й так показують лише вакантні).
  for (const id of VIEW_MODULES) {
    const result = core.viewFor(id, vacant);
    if (id === 'staffing' || result.status !== 'ok' || !result.meta.appliedFilters.length) continue;
    assert.notDeepEqual(result.view, core.viewFor(id, base).view, `${id}: фільтр діє, а вид не змінився`);
  }
});

test('значення у видах, на які можна клацнути, дають придатний фільтр', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const state = core.defaultState();
  const picks = [];
  for (const id of VIEW_MODULES) {
    const module = moduleOf(dataset, id);
    const found = [];
    walkPicks(core.viewFor(id, state).view, found);
    for (const item of found) {
      assert.ok(module.pickRoles.includes(item.role), `${id}: клацання за роллю ${item.role} не з каталогу`);
      picks.push(item);
    }
    if (module.pickRoles.length) assert.ok(found.length > 0, `${id}: має бути на що клацнути`);
  }
  assert.ok(picks.length > 20, `клацань: ${picks.length}`);
  for (const item of picks) assert.deepEqual(core.addFilter(state, item).layout.filters, [item], `клацання ${item.role}=${item.value}`);
  assert.deepEqual([...new Set(picks.map(item => item.role))].sort(), ['acType', 'klass', 'medicalStatus', 'rank', 'unit', 'vacant']);
});

test('зв’язок «Підрозділ ↔ Військова частина»: пропозиція, «Зв’язати» з номерами, «Не зв’язувати», «Розірвати»', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const base = core.defaultState();
  // Пропозиція — у кожному модулі, що бере дані лише з ПММ (і в недоступній ще «Витраті пального на годину»).
  const LINKED = [...FUEL, 'fuel-dynamics', 'fuel-norm'];
  for (const id of LINKED) assert.equal('linkSuggestion' in core.viewFor(id, base).meta, false, `${id}: без фільтра пропозиції немає`);
  const state = core.addFilter(base, unitFilter('Управління'));
  for (const id of LINKED) {
    const result = core.viewFor(id, state);
    assert.deepEqual(result.meta.linkSuggestion, { id: LINK_UNIT, text: MSG.linkUnit }, id);
    assert.deepEqual(result.meta.ignoredFilters, [{ role: 'unit', label: 'Підрозділ' }]);
    assert.deepEqual(result.view, core.viewFor(id, base).view, `${id}: до відповіді нічого не змінюється`);
  }
  for (const id of VIEW_MODULES.filter(item => !LINKED.includes(item))) {
    assert.equal('linkSuggestion' in core.viewFor(id, state).meta, false, `${id}: пропозиція лише в модулях пального`);
  }
  assert.equal(core.linksReport(state)[0].status, 'open');

  const mapped = core.setLinkMap(core.acceptLink(state, LINK_UNIT), LINK_UNIT, { Управління: ['А0001'] });
  for (const id of LINKED) {
    const result = core.viewFor(id, mapped);
    checkResult(result, `${id}+зв’язок`);
    assert.equal('linkSuggestion' in result.meta, false);
    // Підпис фільтра каже, що через зв’язок береться вся частина підрозділу, а не пальне лише управління.
    assert.deepEqual(result.meta.appliedFilters, [{ role: 'unit', label: 'Підрозділ', value: 'Управління', via: 'вся в/ч А0001 (через зв’язок)' }]);
    assert.deepEqual(result.meta.ignoredFilters, []);
  }
  const own = dataset.fuel.filter(row => row.unitCode === 'А0001' && row.month === '2026-11');
  assert.ok(own.length > 0);
  assert.deepEqual(okView(core, 'fuel-left', mapped).rows.map(row => row.label), own.map(row => `в/ч А0001 · ${row.location}`));
  assert.equal(okView(core, 'kpi-fuel', mapped).valueText, tons(sum(own, row => row.left)));
  // Номерів частини в підрозділу немає (ні в карті, ні в таблицях): зв’язок діє, але зіставити рядки ПММ
  // немає з чим — це сказано прямо, з назвою підрозділу, а не як «записів немає».
  const bare = core.acceptLink(state, LINK_UNIT);
  assert.deepEqual(dataset.subunits.find(item => item.name === 'Управління').unitCodes, []);
  const blind = 'У підрозділу «Управління» не вказано номерів частин: зв’язку «Підрозділ ↔ Військова частина» немає з чим зіставити рядки ПММ. '
    + 'Вкажіть номери в зв’язку.';
  for (const id of [...FUEL, 'fuel-dynamics']) {
    const result = core.viewFor(id, bare);
    assert.deepEqual([result.status, result.meta.hint], ['empty', blind], id);
    assert.deepEqual(result.meta.appliedFilters, [{ role: 'unit', label: 'Підрозділ', value: 'Управління' }], `${id}: без номерів — без «через зв’язок»`);
  }
  // Номер є, а рядків із ним у ПММ немає — це справді «записів немає».
  const elsewhere = core.setLinkMap(bare, LINK_UNIT, { Управління: ['Б9999'] });
  assert.deepEqual([core.viewFor('fuel-left', elsewhere).status, core.viewFor('fuel-left', elsewhere).meta.hint], ['empty', 'За цим фільтром у ПММ записів немає.']);
  assert.equal(core.linksReport(mapped)[0].status, 'accepted');

  const declined = core.declineLink(state, LINK_UNIT);
  for (const id of LINKED) {
    const result = core.viewFor(id, declined);
    assert.equal('linkSuggestion' in result.meta, false);
    assert.deepEqual(result.meta.ignoredFilters, [{ role: 'unit', label: 'Підрозділ' }]);
    assert.deepEqual(result.view, core.viewFor(id, base).view);
  }
  assert.ok('linkSuggestion' in core.viewFor('fuel-left', core.breakLink(mapped, LINK_UNIT)).meta, 'після «Розірвати» пропозиція повертається');
  assert.deepEqual(core.viewFor('fuel-left', core.acceptLink(core.breakLink(mapped, LINK_UNIT), LINK_UNIT)).meta.appliedFilters[0].via,
    'вся в/ч А0001 (через зв’язок)', 'карта номерів лишається після «Розірвати»');
  assert.equal('linkSuggestion' in core.viewFor('fuel-left', core.addFilter(base, { role: 'klass', value: 'снайпер' })).meta, false, 'лише для фільтра за підрозділом');
});

test('ПММ лише з річним підсумком: модулі пального не залежать від періоду й кажуть, чого бракує', async t => {
  const run = await folder(t, { fuel: 2 }, { drop: [SYNTHETIC_FILES.pmm] });
  if (!run) return;
  const { core, dataset } = run;
  assert.equal(dataset.fuelMode, 'snapshot');
  const results = PERIODS.map(period => FUEL.map(id => core.viewFor(id, core.setPeriod(core.defaultState(), period))));
  for (const row of results) {
    row.forEach((result, i) => {
      checkResult(result, `${FUEL[i]}: знімок`);
      // дати звіту в книзі немає — модуль не каже «станом на» сьогодні, а чесно «без дати звіту»
      assert.deepEqual([result.status, result.meta.periodBound, result.meta.periodText], ['ok', false, 'без дати звіту'], FUEL[i]);
      assert.deepEqual(result.view, results[0][i].view, `${FUEL[i]}: від періоду не залежить`);
    });
  }
  const state = core.defaultState();
  const kpi = core.viewFor('kpi-fuel', state);
  assert.equal(kpi.view.sub, 'Залишок за ПММ, 2026 рік');
  assert.equal(kpi.view.valueText, tons(sum(dataset.fuel.filter(row => typeof row.left === 'number'), row => row.left)));
  assert.equal(kpi.meta.gap.text, MSG.fuelMonthly);
  assert.equal(core.viewFor('fuel-left', state).meta.sub, 'За ПММ · підсумок за 2026 рік');
  const flow = core.viewFor('fuel-flow', state);
  assert.equal(flow.meta.sub, 'Пальне за ПММ · підсумок за 2026 рік');
  assert.equal(flow.view.dimLabel, 'Військова частина');
  assert.ok(flow.view.categories.every(item => /^в\/ч А000\d$|^—$/.test(item.label)));
  assert.ok(flow.meta.gap.text.endsWith(MSG.fuelMonthly));
  assert.equal(core.menuFor(state, state.layout.instances.find(inst => inst.moduleId === 'kpi-fuel').id).period, null);
});

test('файл, який не вдалося прочитати: модуль — помилка, якщо інших таблиць його виду немає, інакше «частина даних» з назвою файла', async t => {
  const output = await readFolder(t);
  if (!output) return;
  const failedTraining = createEasybaseCore(build({
    ...output, views: output.views.filter(view => view.fileName !== SYNTHETIC_FILES.f21),
    errors: [{ fileName: SYNTHETIC_FILES.f21, sheet: null, error: 'синтетична помилка читання' }],
  }));
  const state = failedTraining.defaultState();
  const people = failedTraining.viewFor('kpi-people', state);
  checkResult(people, 'kpi-people: Ф-21 не прочитано');
  assert.equal(people.status, 'ok');
  assert.deepEqual(people.meta.partial, {
    text: `Частина даних: не вдалося прочитати таблицю «${SYNTHETIC_FILES.f21}».`, countText: '', colIds: [], columns: [],
  });
  assert.equal('partial' in failedTraining.viewFor('kpi-staffing', state).meta, false, 'модуль лише з Д-02 не зачеплено');
  const file = failedTraining.filesReport(state).find(item => item.name === SYNTHETIC_FILES.f21);
  assert.deepEqual([file.stateKey, file.state, file.tone, file.summary, file.error, file.readable],
    ['error', LABELS.statuses.error, 'bad', 'Форм не прочитано.', 'синтетична помилка читання', false]);
  const files = failedTraining.viewFor('kpi-files', state).view;
  assert.deepEqual([files.note, files.noteTone], ['Для внесення даних: 3 · не прочитано: 1', 'warn']);

  const failedRosters = createEasybaseCore(build({
    ...output, views: output.views.filter(view => view.fileName !== SYNTHETIC_FILES.cmd && view.fileName !== SYNTHETIC_FILES.nav),
    errors: [SYNTHETIC_FILES.cmd, SYNTHETIC_FILES.nav].map(fileName => ({ fileName, sheet: null, error: 'синтетична помилка читання' })),
  }));
  const names = [SYNTHETIC_FILES.cmd, SYNTHETIC_FILES.nav].sort((a, b) => a.localeCompare(b, 'uk'));
  const whole = createEasybaseCore(build(output));
  for (const id of VIEW_MODULES) {
    const result = failedRosters.viewFor(id, failedRosters.defaultState());
    checkResult(result, `${id}: Д-02 не прочитано`);
    const module = moduleOf(null, id);
    const kinds = module.kinds;
    // Там, де Д-02 могли дати дані, ніколи не «Немає даних»: або помилка з назвами файлів, або вид з іншої
    // таблиці і «частина даних» (персоналізація про частину даних не каже).
    if (kinds.includes('roster')) assert.notEqual(result.status, 'empty', id);
    if (result.status === 'error') {
      assert.ok(kinds.includes('roster'), `${id}: помилка лише там, де Д-02 могли дати дані`);
      assert.deepEqual([result.meta.statusText, result.meta.hint],
        [LABELS.statuses.error, `Файли ${names.map(name => `«${name}»`).join(', ')} пошкоджено або не читаються. Перевірте їх на вкладці «Файли».`], id);
      assert.doesNotMatch(result.meta.hint, /Не вдалося прочитати/, `${id}: пояснення не повторює заголовок стану`);
    } else if (kinds.includes('roster') && module.group === 'data') {
      assert.ok(result.meta.partial, `${id}: вид з Ф-21 — лише частина даних`);
    }
    if (kinds.length === 1 && kinds[0] === 'roster') assert.equal(result.status, 'error', id);
    if (id === 'p-banner') {
      // Показник банера («Наліт частини») — з Д-02: банер каже те саме, що й сам показник.
      assert.deepEqual([result.status, result.meta.hint], ['empty', failedRosters.viewFor('kpi-hours', failedRosters.defaultState()).meta.hint]);
    } else if ([...ADDED, ...GKP, 'p-carousel'].includes(id)) {
      // Недоступні модулі, банер без показника й порожня карусель кажуть те саме, що й без збою читання.
      assert.equal(result.status === 'empty' && result.meta.hint === whole.viewFor(id, whole.defaultState()).meta.hint, !kinds.includes('roster'), id);
    } else if (!kinds.length || kinds.includes('fuel')) {
      assert.equal(result.status, 'ok', `${id}: інші таблиці прочитано`);
    }
  }
  assert.match(failedRosters.viewFor('kpi-people', failedRosters.defaultState()).meta.partial.text, /^Частина даних: не вдалося прочитати таблицю «Д-02/);
});

test('частина даних: стовпець прибрано в одній із двох таблиць — модуль каже, що враховано не все', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const column = dataset.columns.find(col => col.role === 'hoursTotal' && col.fileName === SYNTHETIC_FILES.cmd);
  const hidden = core.hideColumn(core.defaultState(), column.id);
  const result = core.viewFor('kpi-hours', hidden);
  checkResult(result, 'kpi-hours: прибрано стовпець');
  const counted = dataset.people.filter(p => p.table !== column.table && typeof p.hoursTotal === 'number').length;
  assert.deepEqual(result.meta.partial, {
    text: `Частина даних: немає стовпця «${column.label}» у таблиці «${dataset.tables.find(table => table.id === column.table).label}».`,
    countText: `Враховано ${counted} з ${count(dataset.people.length, ['особи', 'осіб', 'осіб'])}.`, colIds: [column.id], columns: [column.label],
  });
  assert.equal(result.view.note.startsWith(`Осіб: ${counted}`), true);
  assert.deepEqual(core.columnsReport(hidden, column.table).removed, [{ id: column.id, label: column.label }]);
  assert.equal('partial' in core.viewFor('kpi-hours', core.restoreColumn(hidden, column.id)).meta, false);
});

test('звіти: «Файли», перші рядки, «За стовпцями», «Льотний склад», заголовок, банер, підрозділи, меню', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const state = core.defaultState();
  const files = core.filesReport(state);
  assert.deepEqual(files.map(file => file.name), [SYNTHETIC_FILES.cmd, SYNTHETIC_FILES.nav, SYNTHETIC_FILES.f21, SYNTHETIC_FILES.pmm]);
  assert.ok(files.every(file => file.stateKey === 'write' && file.tone === 'good' && file.state === 'Внесення даних' && file.readable && !file.own));
  const cmd = files[0];
  assert.equal(cmd.summary, `Бойовий розрахунок · записів ${cmd.records} · вакантних ${cmd.vacant}`);
  assert.match(files[2].summary, /^Рівень підготовки · записів \d+ · вакантних \d+ · аркушів 4$/);
  assert.match(files[3].summary, /^Забезпечення пальним \(ПММ\) · записів 24 · аркушів 6$/);
  assert.deepEqual(okView(core, 'files-state', state).rows.map(row => row.primary), files.map(file => file.name));

  const cmdTable = dataset.tables.find(table => table.fileName === SYNTHETIC_FILES.cmd);
  const preview = core.filePreview(state, cmdTable.id, 30);
  const personal = preview.columns.map((col, i) => (col.personal ? i : -1)).filter(i => i >= 0);
  assert.ok(personal.length >= 2);
  preview.rows.forEach(row => personal.forEach(i => assert.equal(row[i], 'приховано', 'особисті дані не показуються')));
  assert.equal(preview.rows.length, 30);
  const nameAt = preview.columns.findIndex(col => col.label === 'П.І.Б.');
  assert.equal(preview.rows.filter(row => row[nameAt] === 'вакант').length, dataset.positions.filter(pos => pos.table === cmdTable.id && !pos.personId).length);
  const fuelTable = dataset.tables.find(table => table.kind === 'fuel');
  assert.equal(core.filePreview(state, fuelTable.id).shownText, `Показано 4 з ${dataset.fuel.filter(row => row.table === fuelTable.id).length}`);

  const report = core.columnsReport(state, cmdTable.id);
  assert.equal(report.columns.length, dataset.columns.filter(col => col.table === cmdTable.id).length);
  assert.deepEqual(report.structure.map(item => item.roleLabel), ['Підрозділ', 'Категорія']);
  for (const col of report.columns.filter(item => item.personal)) {
    assert.deepEqual([col.note, col.canBuild, col.almost, col.canConfirm, col.canReject], [MSG.personal, [], [], false, false]);
  }
  const klassCol = report.columns.find(col => col.role === 'klass');
  assert.deepEqual([klassCol.roleLabel, klassCol.roleStateLabel, klassCol.canConfirm, klassCol.canReject], ['Клас', 'підтверджено', false, true]);
  assert.ok(klassCol.canBuild.some(item => item.id === 'klass'));
  assert.ok(report.columns.find(col => col.role === 'person').almost.some(item => item.id === 'checks'));
  const rejected = core.setRoleState(state, klassCol.id, 'rejected');
  assert.equal(core.columnsReport(rejected, cmdTable.id).columns.find(col => col.id === klassCol.id).roleStateLabel, 'не визначено');

  const people = core.peopleList(state);
  assert.equal(people.total, people.rows.length);
  const colonels = core.peopleList(state, 'полковник');
  assert.ok(colonels.rows.length > 0 && colonels.rows.every(row => rankWords(row.rank).includes('полковник')));
  assert.equal(colonels.countText, `Знайдено ${colonels.rows.length} з ${people.total}`);
  const found = core.peopleList(state, 'тестенко');
  assert.ok(found.rows.length >= 1 && found.rows.every(row => row.name.startsWith('Тестенко')));
  const filtered = core.peopleList(core.addFilter(state, { role: 'klass', value: 'снайпер' }));
  assert.deepEqual(filtered.appliedFilters, [{ role: 'klass', label: 'Клас', value: 'снайпер' }]);

  const types = new Set(dataset.people.flatMap(p => p.hoursByType.map(item => item.type)));
  assert.deepEqual(core.head(state), {
    title: 'Основні показники', sub: `таблиць 4 · осіб ${people.total} · типів ПС ${types.size} · ${AS_OF}`, folder: SYNTHETIC_FOLDER, today: TODAY, todayText: AS_OF,
    counts: { files: 4, persons: people.total, types: types.size },
  });
  assert.deepEqual(core.bannerSources(state).map(item => item.id), CATALOG.filter(module => module.kind === 'kpi' && module.group === 'data').map(module => module.id));
  assert.ok(core.bannerSources(state).every(item => item.available));
  assert.deepEqual(core.unitOptions(), dataset.subunits.map(item => ({ id: item.name, label: item.name, short: item.short })));

  const peopleId = state.layout.instances.find(inst => inst.moduleId === 'kpi-people').id;
  const menu = core.menuFor(state, peopleId);
  assert.deepEqual([menu.moduleId, menu.copiesText, menu.canCopy, menu.opensTab, menu.opensTabLabel], ['kpi-people', `1 з ${COPY_LIMIT}`, true, 'people', LABELS.tabs.people]);
  assert.deepEqual(menu.sizes.map(item => item.w), S.sizesFor('kpi-people'));
  assert.deepEqual(menu.carousels.map(item => [item.title, item.has]), [['Карусель 1', false]]);
  const carouselId = state.layout.instances.find(inst => inst.moduleId === 'p-carousel').id;
  assert.deepEqual(core.menuFor(state, carouselId).carousels, []);
  assert.equal(core.menuFor(state, carouselId).periodNote, MSG.periodCarousel);
  assert.deepEqual(core.menuFor(core.addSlide(state, carouselId, peopleId), peopleId).carousels.map(item => item.has), [true]);
});

test('ядро чисте й детерміноване: стан і набір даних не змінюються, вид щоразу будується наново', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset, output } = run;
  const state = deepFreeze(core.addFilter(core.setPeriod(core.defaultState(), { mode: 'month' }), unitFilter('Управління')));
  const snapshot = JSON.stringify(state);
  const datasetSnapshot = JSON.stringify(dataset);
  const id = state.layout.instances[2].id;
  const table = dataset.tables[0].id;
  const reads = () => [
    ...VIEW_MODULES.map(ref => core.viewFor(ref, state)), ...state.layout.instances.map(inst => core.viewFor(inst.id, state)),
    core.filesReport(state), core.filePreview(state, table), core.columnsReport(state, table), core.peopleList(state, 'ко'),
    core.head(state), core.menuFor(state, id), core.bannerSources(state), core.unitOptions(),
  ];
  const first = reads();
  assert.equal(JSON.stringify(state), snapshot, 'вхідний стан не змінився');
  assert.equal(JSON.stringify(dataset), datasetSnapshot, 'набір даних не змінився');
  assert.deepEqual(reads(), first, 'ті самі відповіді вдруге');
  assert.deepEqual(createEasybaseCore(build(output)).viewFor('records', state), core.viewFor('records', state), 'нове ядро з тієї самої теки — той самий вид');
  const klass = core.viewFor('klass', state);
  klass.view.items.length = 0;
  klass.meta.appliedFilters.push({ role: 'rank' });
  assert.ok(core.viewFor('klass', state).view.items.length > 0, 'вид щоразу будується наново');
  assert.equal(core.viewFor('klass', state).meta.appliedFilters.length, 1);
  const files = core.filesReport(state);
  files[0].sheets.length = 0;
  assert.ok(core.filesReport(state)[0].sheets.length > 0);
});

test('ЛЛК: картка, «Потребує уваги», стрічка строків і готовність екіпажів показують те саме', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const state = core.defaultState();
  const expired = dataset.people.filter(p => p.llkDue && p.llkDue < TODAY);
  const soon = dataset.people.filter(p => p.llkDue && p.llkDue >= TODAY && p.llkDue <= '2027-01-06');
  assert.deepEqual([expired.length, soon.length], [3, 5]);
  const kpi = okView(core, 'kpi-medical', state);
  assert.deepEqual([kpi.valueText, kpi.tone, kpi.note], ['3', 'bad', `Спливає за 30 днів: 5 · осіб з датою: ${dataset.people.filter(p => p.llkDue).length}`]);
  assert.deepEqual(kpi.pick, { role: 'medicalStatus', value: 'expired', label: 'прострочено' });
  const attention = okView(core, 'attention', state);
  assert.equal(attention.rows.filter(row => row.chip.text === 'Прострочено').length, 3);
  assert.equal(attention.rows.filter(row => row.chip.text === 'Скоро').length, 5);
  const timelineId = state.layout.instances.find(inst => inst.moduleId === 'medical-timeline').id;
  const timeline = okView(core, timelineId, state);
  assert.deepEqual([timeline.from, timeline.to], ['2026-11-01', '2027-02-28']);
  assert.equal(timeline.items.filter(item => item.statusLabel === 'Прострочено').length, 3);
  assert.equal(timeline.items.filter(item => item.sub.startsWith('ЛЛК') && item.statusLabel === 'Скоро').length, 5);
  assert.ok(timeline.items.some(item => item.sub.startsWith('ПМО')));
  assert.ok(!JSON.stringify(timeline).includes('Чинна'), 'дійсну ЛЛК названо так, як в easyBASE');
  const ready = core.viewFor('crew-ready', state);
  assert.equal(ready.view.items[1].sub.startsWith('ЛЛК 3 · без допуску '), true);
  assert.equal(ready.view.rows.filter(row => row.chip.text === 'ЛЛК прострочено').length, 3);
  // Тривалості відпусток у формі немає: модуль не вгадує, а каже, чого бракує.
  assert.match(ready.meta.gap.text, /^Бракує: тривалості відпусток \(у \d+ ос/u);
  assert.equal(core.peopleList(core.addFilter(state, { role: 'medicalStatus', value: 'expired' })).rows.length, 3);
});

test('колишні пропозиції сходяться з набором даних: вік, вислуга, наліт за рік і за підрозділами, стрибки, картка підрозділу', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const state = core.defaultState();
  const people = dataset.people;
  const age = okView(core, 'age', state);
  assert.equal(sum(age.bins, bin => bin.count), people.filter(p => p.birthDate).length);
  assert.deepEqual(age.unitForms, ['рік', 'роки', 'років']);
  const service = okView(core, 'service', state);
  assert.equal(sum(service.bins, bin => bin.count), people.filter(p => typeof p.serviceYears === 'number').length);
  const year = okView(core, 'hours-year', state);
  const now = sum(people.filter(p => typeof p.hoursYear === 'number'), p => p.hoursYear);
  assert.equal(year.valueText, hoursSum(now));
  assert.equal(year.delta.label, `проти ${dataset.years.hoursYearPrev} року`);
  assert.equal(year.sub, `${dataset.years.hoursYear} рік, усі особи разом`);
  const units = okView(core, 'hours-unit', state);
  assert.deepEqual(units.series.map(item => item.label), [`${dataset.years.hoursYearPrev} рік`, `${dataset.years.hoursYear} рік`]);
  assert.equal(Math.round(sum(units.series[1].values, value => value ?? 0)), Math.round(now), 'наліт за підрозділами в сумі — наліт за рік');
  const jump = core.viewFor('parachute', state);
  assert.ok(jump.view.items.some(item => item.label === 'Звільнені від стрибків'));
  assert.doesNotMatch(JSON.stringify(jump.view) + jump.meta.sub, /Звільнено|кого звільнено/u, 'не має звучати як звільнення зі служби');
  assert.equal(sum(jump.view.items, item => item.value), people.length);
  // Картка підрозділу — ті самі посади, що й «Укомплектованість за підрозділами».
  const placed = core.place(state, 'unit-card');
  const card = core.viewFor(placed.lastId, placed);
  const unit = dataset.subunits[0];
  assert.equal(card.meta.sub, unit.name);
  assert.equal(card.view.items[0].sub, `${num(unit.occupied)} з ${count(unit.positions, OF_POSITIONS)}`);
  const other = core.setSettings(placed, placed.lastId, { unit: dataset.subunits[3].name });
  assert.equal(core.viewFor(placed.lastId, other).meta.sub, dataset.subunits[3].name);
  assert.equal(core.viewFor(placed.lastId, core.setSettings(placed, placed.lastId, { unit: 'Невідомий' })).meta.sub, unit.name, 'невідомий підрозділ не приймається');
  // Фільтр за підрозділом перекриває налаштування картки.
  assert.equal(core.viewFor(placed.lastId, core.addFilter(placed, unitFilter(dataset.subunits[2].name))).meta.sub, dataset.subunits[2].name);
  const klassUnit = okView(core, 'klass-unit', state);
  assert.equal(sum(klassUnit.rows, row => sum(row.values, value => value ?? 0)), people.filter(p => p.klass).length);
  const instructors = core.viewFor('instructors', state);
  assert.match(instructors.meta.sub, /^Осіб із допуском інструктора: \d+$/u);
  assert.equal(instructors.view.max, Math.max(...instructors.view.rows.flatMap(row => row.values)));
});

test('строки ЛЛК, ПМО і перевірок: у «Весь доступний період» майбутні строки після останньої події лишаються, в «Обраному періоді» — лише в межах', () => {
  // Рішення власника «Обріж» (08.12.2026): строки не задають меж «Весь доступний період», тож там їх обмежує лише вікно
  // −15 років … +3 роки від сьогодні (правка рецензії: раніше — нижня межа періоду, і прострочені строки зникали).
  const fields = [field('D', 'П.І.Б.', { key: true }), field('E', 'Дата народження', { kind: 'date' }), field('H', 'Відпустка'), field('J', 'ЛЛК', { kind: 'date' })];
  const rec = (row, name, values) => ({ row, rows: 1, key: name, section: ['Навчальна ланка', 'Екіпажі'], vacant: false, values: { D: name, ...values } });
  const roster = {
    fileName: 'Навчальний розрахунок.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null,
    layout: { sheet: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', headerFirstRow: 2, headerLastRow: 3, fields, notes: [], records: [
      rec(5, 'Тестенко Іван Петрович', { E: '01.02.1990', H: '01.10.2026', J: '20.11.2026' }),
      rec(6, 'Пробний Петро Іванович', { E: '02.03.1991', H: '01.11.2026', J: '10.06.2026' }),
    ] },
  };
  const dataset = handDataset([roster], TODAY);
  assert.deepEqual([dataset.range.from, dataset.range.to], ['2026-10-01', '2026-11-01'], 'період — за відпустками; строки ЛЛК (до 20.11.2027) його не розтягують');
  const core = createEasybaseCore(dataset);
  const all = core.setPeriod(core.defaultState(), { mode: 'all' });
  const result = core.viewFor('medical-timeline', all);
  assert.equal(result.status, 'ok', result.meta.hint);
  assert.deepEqual(result.view.items.map(item => [item.label, item.date]), [
    ['ПРОБНИЙ П.І.', '2026-12-10'], ['ТЕСТЕНКО І.П.', '2027-05-20'], ['ПРОБНИЙ П.І.', '2027-06-10'], ['ТЕСТЕНКО І.П.', '2027-11-20'],
  ], 'усі строки після останньої події (01.11.2026) — на шкалі');
  assert.deepEqual([result.view.from, result.view.to, result.meta.sub], ['2026-12-10', '2027-11-20', 'Подій за період: 4']);
  const chosen = core.viewFor('medical-timeline', core.setPeriod(all, { mode: 'range', from: '2026-12-01', to: '2027-06-30' }));
  assert.deepEqual(chosen.view.items.map(item => item.date), ['2026-12-10', '2027-05-20', '2027-06-10'], '«Обраний період»: строк 20.11.2027 поза ним');
  assert.equal(chosen.meta.sub, 'Подій за період: 3');
  const past = core.viewFor('medical-timeline', core.setPeriod(all, { mode: 'range', from: dataset.range.from, to: dataset.range.to }));
  assert.deepEqual([past.status, past.meta.hint], ['empty', MSG.noEvents], 'межі «Весь доступний період» як «Обраний період» — строків у них немає');
  // Строки перевірок техніки пілотування (01.03.2026 і 15.01.2026 + 12 міс.) — після останньої події теки (30.11.2026).
  const sheets = handDataset(moduleSheetViews(), TODAY);
  const checksCore = createEasybaseCore(sheets);
  const checks = okView(checksCore, 'checks', checksCore.setPeriod(checksCore.defaultState(), { mode: 'all' }));
  assert.deepEqual([sheets.range.to, checks.items.map(item => item.date)], ['2026-11-30', ['2027-01-15', '2027-03-01']]);
  const inRange = checksCore.viewFor('checks', checksCore.setPeriod(checksCore.defaultState(), { mode: 'range', from: sheets.range.from, to: sheets.range.to }));
  assert.deepEqual([inRange.status, inRange.meta.hint], ['empty', MSG.noEvents]);
});

test('строки у «Весь доступний період»: прострочені до його початку й без жодної дати подій — на шкалі й у показнику; поза вікном — ні', () => {
  // Правка рецензії: строки не задають меж періоду, тож межа range.from не відрізає прострочений строк ЛЛК, а шкала
  // сходиться з показником «ЛЛК» (прострочено N). Строк, далі ніж +3 роки від сьогодні (описка в даті ЛЛК), — поза вікном.
  const fields = [field('D', 'П.І.Б.', { key: true }), field('E', 'Дата народження', { kind: 'date' }), field('G', 'Стрибки з парашутом'), field('J', 'ЛЛК', { kind: 'date' })];
  const rec = (row, name, values) => ({ row, rows: 1, key: name, section: ['Навчальна ланка', 'Екіпажі'], vacant: false, values: { D: name, ...values } });
  const sheet = records => ({
    fileName: 'Навчальний розрахунок.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null,
    layout: { sheet: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', headerFirstRow: 2, headerLastRow: 3, fields, notes: [], records },
  });
  const statuses = (dataset, period) => {
    const core = createEasybaseCore(dataset);
    const state = core.setPeriod(core.defaultState(), period);
    const timeline = core.viewFor('medical-timeline', state);
    return {
      items: timeline.status === 'ok' ? timeline.view.items.map(item => [item.label, item.date, item.statusLabel]) : [],
      expired: okView(core, 'kpi-medical', state).valueText,
    };
  };
  // Без жодної дати подій: період — сьогодні, а строки ЛЛК і ПМО — усі на шкалі (прострочений теж).
  const bare = handDataset([sheet([
    rec(5, 'Тестенко Іван Петрович', { E: '01.02.1990', J: '01.06.2025' }),
    rec(6, 'Пробний Петро Іванович', { E: '02.03.1991', J: '10.06.2026' }),
    rec(7, 'Зразковий Олег Петрович', { E: '03.04.1992', J: '01.01.2030' }),
  ])], TODAY);
  assert.deepEqual([bare.range.from, bare.range.to, bare.range.outside], [TODAY, TODAY, 0]);
  assert.deepEqual(statuses(bare, { mode: 'all' }), {
    items: [['ТЕСТЕНКО І.П.', '2026-06-01', 'Прострочено'], ['ПРОБНИЙ П.І.', '2026-12-10', 'Скоро'], ['ПРОБНИЙ П.І.', '2027-06-10', 'Дійсна']],
    expired: '1',
  }, 'строк ЛЛК 01.01.2031 (дата ЛЛК 2030 року — описка) — за +3 роки від сьогодні, на шкалі його немає');
  // Прострочений строк 01.03.2025 — раніше за початок періоду (15.09.2025): на шкалі лишається; в «Обраному періоді» — ні.
  const early = handDataset([sheet([
    rec(5, 'Тестенко Іван Петрович', { E: '01.02.1990', G: '15.09.2025', J: '01.03.2024' }),
    rec(6, 'Пробний Петро Іванович', { E: '02.03.1991', G: '01.11.2026', J: '10.06.2026' }),
  ])], TODAY);
  assert.deepEqual([early.range.from, early.range.to], ['2025-09-15', '2026-11-01']);
  const all = statuses(early, { mode: 'all' });
  assert.deepEqual(all.items[0], ['ТЕСТЕНКО І.П.', '2025-03-01', 'Прострочено']);
  assert.equal(all.items.filter(item => item[2] === 'Прострочено').length, Number(all.expired), 'шкала й показник «ЛЛК» сходяться');
  const chosen = statuses(early, { mode: 'range', from: early.range.from, to: early.range.to });
  assert.ok(chosen.items.every(([, date]) => date >= early.range.from && date <= early.range.to), '«Обраний період» — лише в межах');
});

test('журнал у «Весь доступний період»: записи поза ним — «За цей період записів через EasyWAR не було.», а не «ще не було»', () => {
  // Правка рецензії: «Записів через EasyWAR ще не було.» — лише для порожнього журналу.
  const journal = [{ id: 1, fileName: 'Навчальний розрахунок.xlsx', sheet: 'БР', recordKey: 'Тестенко Іван Петрович', cells: '["E5"]', writtenAt: '2031-02-01T08:00:00Z' }];
  const dataset = buildDataset({ files: [], books: [], views: moduleSheetViews(), extras: [], errors: [], journal }, { today: TODAY });
  assert.deepEqual(dataset.range.outliers.map(item => [item.source, item.reason]), [['journal', 'window']]);
  const core = createEasybaseCore(dataset);
  const all = core.viewFor('journal', core.setPeriod(core.defaultState(), { mode: 'all' }));
  assert.deepEqual([all.status, all.meta.hint], ['empty', MSG.noJournalPeriod]);
  const empty = createEasybaseCore(handDataset(moduleSheetViews(), TODAY));
  assert.equal(empty.viewFor('journal', empty.setPeriod(empty.defaultState(), { mode: 'all' })).meta.hint, MSG.noJournal);
});

test('модулі з доданими графами й ГКП: з аркушів — вид, що сходиться з рядками; без аркуша ГКП — причина, для .doc — з назвою файла', () => {
  const dataset = handDataset(moduleSheetViews(), TODAY);
  const core = createEasybaseCore(dataset);
  const state = core.defaultState();
  const contract = makeContract({ today: TODAY, filterRoles: FILTER_ROLES, moduleOf: id => moduleOf(dataset, id) });
  for (const id of VIEW_MODULES) contract.checkResult(core.viewFor(id, state), id);
  for (const id of [...ADDED, ...GKP]) {
    const result = core.viewFor(id, state);
    assert.equal(result.status, 'ok', `${id}: ${result.meta.hint}`);
    assert.equal(core.place(state, id).notice, null, `${id}: модуль ставиться на дашборд`);
  }
  const monthly = okView(core, 'hours-monthly', state);
  assert.deepEqual(monthly.points.map(point => point.key), ['2026-10', '2026-11']);
  assert.deepEqual(monthly.series[0].values, [1.5, 2.5]);
  assert.equal(core.viewFor('hours-monthly', state).meta.sub, 'За журналом польотів');
  assert.equal(core.viewFor('hours-monthly', core.setPeriod(state, { mode: 'week' })).meta.hint, 'За цей період польотів у журналі немає.');
  assert.deepEqual(okView(core, 'fuel-norm', state).rows, [{ key: 'А0001|Аеродром Північний', label: 'в/ч А0001 · Аеродром Північний', value: 200, valueText: `200${NBSP}кг/год · норма 180` }],
    'використано 4 т за 20 год — 200 кг на годину');
  const fleet = okView(core, 'fleet', state);
  assert.deepEqual([fleet.totalText, fleet.items.map(item => [item.label, item.value])],
    ['2', [['Справний', 1], ['Ремонт', 1]]], 'стани без бортів не показано');
  const checks = okView(core, 'checks', state);
  assert.deepEqual(checks.items.map(item => [item.label, item.date, item.statusLabel]), [['ПРОБНИЙ П.І.', '2027-01-15', 'Дійсна'], ['ТЕСТЕНКО І.П.', '2027-03-01', 'Дійсна']]);
  const controls = okView(core, 'gkp-controls', state);
  assert.deepEqual(controls.rows.map(row => [row.label, row.value]), [['Керівник польотів', 38], ['Помічник керівника польотів', 12]]);
  assert.equal(controls.measureLabel, 'Керівництв у 2026 році', 'рік — із заголовка «Кількість керівництв 2026»');
  assert.equal('gap' in core.viewFor('gkp-controls', state).meta, false);
  const pause = okView(core, 'gkp-break', state);
  assert.deepEqual(pause.items.map(item => [item.date, item.statusLabel]), [['2026-09-01', 'Понад 60 днів'], ['2026-11-20', 'До 30 днів']]);
  assert.equal(pause.items[1].sub, 'Керівник польотів · 17 днів без керівництва · перевірка 12.03.2026');
  assert.deepEqual(core.viewFor('gkp-controls', core.addFilter(state, { role: 'rank', value: 'к-н' })).view.rows.map(row => row.label), ['Помічник керівника польотів']);
  // Без аркуша ГКП: «Потрібна таблиця ГКП…»; документ Word 97–2003 з «ГКП» у назві — причина E1 з цією назвою.
  const bare = createEasybaseCore(handDataset(moduleSheetViews({ without: ['gkp'] }), TODAY));
  for (const id of GKP) assert.deepEqual([bare.viewFor(id, bare.defaultState()).status, bare.viewFor(id, bare.defaultState()).meta.hint], ['empty', GKP_MISSING_REASON], id);
  const doc = createEasybaseCore(buildDataset({ files: [{ name: 'Склад ГКП Навчальний.doc', format: 'doc' }], books: [], views: [], extras: [], errors: [] }, { today: TODAY }));
  for (const id of GKP) assert.equal(doc.viewFor(id, doc.defaultState()).meta.hint, gkpReason('Склад ГКП Навчальний.doc'), id);
  assert.equal(doc.place(doc.defaultState(), 'gkp-break').notice.tone, 'warn', 'недоступний модуль на дашборд не ставиться');
});

test('«Зв’язки»: розбіжність нальоту за рік рахується і тоді, коли у Ф-21 наліт за рік — лише графи «<тип> / Наліт у <рік>»', () => {
  const training = {
    fileName: 'Ф-21 навчальна.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null,
    layout: {
      sheet: 'Навчальна ланка', kind: 'training', kindLabel: 'Рівень підготовки', headerFirstRow: 2, headerLastRow: 3, notes: [],
      fields: [field('B', 'Військове звання'), field('C', 'Прізвище та ініціали', { key: true }), field('D', 'Дата народження'),
        field('F', 'Ан-26 / Наліт у 2031 році'), field('G', 'Ан-24 / Наліт у 2031 році')],
      records: [
        { row: 5, rows: 1, key: 'ТЕСТЕНКО І.П.', section: [], vacant: false, values: { B: 'м-р', C: 'ТЕСТЕНКО І.П.', D: '01.02.1990', F: '80', G: '10' } },
        { row: 6, rows: 1, key: 'ПРОБНИЙ П.І.', section: [], vacant: false, values: { B: 'к-н', C: 'ПРОБНИЙ П.І.', D: '02.03.1991', F: '50', G: '20' } },
      ],
    },
  };
  const dataset = handDataset([handRoster([2030, 2031]), training], '2031-03-01');
  assert.deepEqual(dataset.links.conflicts.map(item => [item.kind, item.left, item.right]), [['hoursYear', 95, 90]]);
  const core = createEasybaseCore(dataset);
  const links = core.viewFor('kpi-links', core.defaultState()).view;
  assert.deepEqual([links.valueText, links.note, links.tone], ['2', 'розбіжностей 1 · з 2 осіб', 'warn']);
});

test('метеоумови: запис Ф-21 з порожніми графами — «даних немає», а не «Без допуску»; «0» у графах — без допуску', () => {
  const roster = handRoster([2025, 2026]);
  roster.layout.fields.push(field('K', 'Відпустка', { kind: 'date' }));
  const METEO = [['F', 'День / ПМУ'], ['G', 'День / СМУ'], ['H', 'День / ВМП'], ['I', 'Ніч / ПМУ'], ['J', 'Ніч / СМУ'], ['K', 'Ніч / ВМП']];
  const row = (number, key, birth, cells) => ({ row: number, rows: 1, key, section: [], vacant: false,
    values: { C: key, D: birth, ...Object.fromEntries(METEO.map(([id], index) => [id, cells[index] ?? ''])) } });
  const training = second => ({
    fileName: 'Ф-21 навчальна.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null,
    layout: {
      sheet: 'Навчальна ланка', kind: 'training', kindLabel: 'Рівень підготовки', headerFirstRow: 2, headerLastRow: 3, notes: [],
      fields: [field('B', 'Військове звання'), field('C', 'Прізвище та ініціали', { key: true }), field('D', 'Дата народження'),
        ...METEO.map(([id, tail]) => field(id, `Рівень підготовки за метеоумовами / ${tail}`))],
      records: [row(5, 'ТЕСТЕНКО І.П.', '01.02.1990', ['+', 'IV']), row(6, 'ПРОБНИЙ П.І.', '02.03.1991', second)],
    },
  });
  const viewsOf = second => {
    const core = createEasybaseCore(handDataset([roster, training(second)], '2026-12-07'));
    const state = core.defaultState();
    return { meteo: core.viewFor('meteo', state), ready: core.viewFor('crew-ready', state) };
  };
  // «0» у кожній графі — заповнено, але без жодного допуску.
  const zero = viewsOf(['0', '0', '0', '0', '0', '0']);
  assert.deepEqual([zero.meteo.meta.sub, 'gap' in zero.meteo.meta], ['Ф-21: 2 особи · допуски за метеоумовами', false]);
  assert.deepEqual(zero.meteo.view.rows.map(item => item.values), [[1, 1, 0], [0, 0, 0]]);
  assert.equal(zero.ready.view.items[1].sub, 'ЛЛК 0 · без допуску 1 · відпустка 0');
  assert.deepEqual(zero.ready.view.rows.map(item => [item.primary, item.chip.text]), [['ПРОБНИЙ П.І.', 'Без допуску']]);
  assert.equal('gap' in zero.ready.meta, false, 'порожня графа «Відпустка» — не «лише дата»: смужки «Бракує» немає');
  // Порожні графи — даних немає: у зведенні допусків запису немає, у готовності — не «Без допуску», а смужка «Бракує».
  const empty = viewsOf([]);
  assert.equal(empty.meteo.meta.sub, 'Ф-21: 1 особа · допуски за метеоумовами');
  assert.equal(empty.meteo.meta.gap.text, 'Графи метеоумов заповнено лише в 1 з 2 записи Ф-21; решту не враховано.'
    + ' У графах — місяць отримання допуску; він рахується як допуск.');
  assert.deepEqual([empty.ready.view.items[0].valueText, empty.ready.view.items[1].sub], ['2', 'ЛЛК 0 · без допуску 0 · відпустка 0']);
  assert.match(empty.ready.meta.gap.text, /допусків за метеоумовами \(графи заповнено лише в 1 з 2 записи Ф-21; серед осіб цього списку без них 1\)/u);
});

// Ф-21 з допуском за метеоумовами для обох осіб `handRoster` («Готовність екіпажів» потребує цих граф).
function clearedTraining() {
  const METEO = [['F', 'День / ПМУ'], ['G', 'День / СМУ'], ['H', 'День / ВМП'], ['I', 'Ніч / ПМУ'], ['J', 'Ніч / СМУ'], ['K', 'Ніч / ВМП']];
  const row = (number, key, birth) => ({ row: number, rows: 1, key, section: [], vacant: false,
    values: { C: key, D: birth, ...Object.fromEntries(METEO.map(([id]) => [id, '+'])) } });
  return {
    fileName: 'Ф-21 навчальна.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null,
    layout: {
      sheet: 'Навчальна ланка', kind: 'training', kindLabel: 'Рівень підготовки', headerFirstRow: 2, headerLastRow: 3, notes: [],
      fields: [field('B', 'Військове звання'), field('C', 'Прізвище та ініціали', { key: true }), field('D', 'Дата народження'),
        ...METEO.map(([id, tail]) => field(id, `Рівень підготовки за метеоумовами / ${tail}`))],
      records: [row(5, 'ТЕСТЕНКО І.П.', '01.02.1990'), row(6, 'ПРОБНИЙ П.І.', '02.03.1991')],
    },
  };
}

test('відпустка: порожня клітинка — даних немає (не «лише дата» в готовності, не «бракує тривалості» в календарі); з тривалістю — у відпустці', () => {
  const viewsOf = (first, second) => {
    const roster = handRoster([2025, 2026]);
    roster.layout.fields.push(field('K', 'Відпустка', { kind: 'date' }));
    roster.layout.records[0].values.K = first;
    roster.layout.records[1].values.K = second;
    const core = createEasybaseCore(handDataset([roster, clearedTraining()], '2026-12-07'));
    const state = core.defaultState();
    return { calendar: core.viewFor('leave-calendar', state), ready: core.viewFor('crew-ready', state) };
  };
  // Обидві клітинки порожні (чи «-»): готовність без смужки «Бракує», календар — «немає записів», а не «лише дата».
  for (const [first, second] of [['', ''], ['-', '—']]) {
    const empty = viewsOf(first, second);
    const where = JSON.stringify([first, second]);
    assert.equal('gap' in empty.ready.meta, false, where);
    assert.equal(empty.ready.view.items[1].sub, 'ЛЛК 0 · без допуску 0 · відпустка 0', where);
    assert.deepEqual([empty.calendar.status, empty.calendar.meta.hint], ['empty', MSG.noSuchRows], where);
  }
  // Лише дата в одного, порожньо в другого: «лише дата» — в одній особі, календар каже, що бракує тривалостей.
  const dateOnly = viewsOf('01.07.2026', '');
  assert.equal(dateOnly.ready.meta.gap.text, `Бракує: тривалості відпусток (у ${count(1, OF_PERSONS)} лише дата). Відпустку й допуск для цих осіб не перевірено.`);
  assert.deepEqual([dateOnly.calendar.status, dateOnly.calendar.meta.hint], ['empty', MSG.leaveDays]);
  // Дата з тривалістю, що охоплює «сьогодні»: у відпустці до кінця; порожня клітинка другого — не прогалина.
  const withDays = viewsOf('01.12.2026, 20 діб', '');
  assert.equal('gap' in withDays.ready.meta, false);
  assert.equal(withDays.ready.view.items[1].sub, 'ЛЛК 0 · без допуску 0 · відпустка 1');
  assert.deepEqual(withDays.ready.view.rows.map(row => [row.primary, row.chip.text, row.dateText]), [['ТЕСТЕНКО І.П.', 'У відпустці', 'до 20.12.2026']]);
  assert.equal(withDays.calendar.status, 'ok');
  assert.ok(withDays.calendar.view.days.length > 0);
  assert.ok(withDays.calendar.view.days.every(day => day.count === 1 && day.items.join() === 'ТЕСТЕНКО І.П.'));
  assert.ok(withDays.calendar.view.days.every(day => day.date >= '2026-12-01' && day.date <= '2026-12-20'));
});

test('відпустка: об’єкт без прочитаної дати замість null (набір, складений не buildDataset) — даних немає, а не «лише дата»', () => {
  const roster = handRoster([2025, 2026]);
  roster.layout.fields.push(field('K', 'Відпустка', { kind: 'date' }));
  const withColumn = handDataset([roster, clearedTraining()], '2026-12-07');
  // Графа «Відпустка» є, а в особи — { start: null, days: null }: види читають це як «даних немає».
  const legacy = { ...withColumn, people: withColumn.people.map(person => ({ ...person, leave: { start: null, days: null } })) };
  const core = createEasybaseCore(legacy);
  const state = core.defaultState();
  assert.equal('gap' in core.viewFor('crew-ready', state).meta, false);
  const calendar = core.viewFor('leave-calendar', state);
  assert.deepEqual([calendar.status, calendar.meta.hint], ['empty', MSG.noSuchRows]);
});

test('рік керівництв ГКП — із заголовка графи, а не з «сьогодні»: торішня таблиця не стає цьогорічною', () => {
  const withLabel = (label, today) => {
    const views = structuredClone(moduleSheetViews());
    views.find(view => view.fileName === 'Таблиця ГКП.xlsx').layout.fields.find(item => item.id === 'F').label = label;
    const dataset = handDataset(views, today);
    const core = createEasybaseCore(dataset);
    return { dataset, core, result: core.viewFor('gkp-controls', core.defaultState()) };
  };
  // «Кількість керівництв 2025» у грудні 2026-го — 2025 рік; «… 2026» у січні 2027-го — 2026 рік.
  for (const [label, today, year] of [['Кількість керівництв 2025', '2026-12-07', 2025], ['Кількість керівництв 2026', '2027-01-10', 2026]]) {
    const { dataset, result } = withLabel(label, today);
    assert.equal(dataset.columns.find(col => col.role === 'gkpControls').year, year);
    assert.equal(result.status, 'ok', label);
    assert.equal(result.view.measureLabel, `Керівництв у ${year} році`, label);
    assert.equal(result.meta.sub, `Скільки керівництв польотами виконано у ${year} році за обов’язками у складі групи.`, label);
    assert.equal('gap' in result.meta, false, label);
    assert.deepEqual(result.view.rows.map(row => row.value), [38, 12]);
  }
  // Без року в заголовку рік не вгадується: підпис — назва графи, і смужка «Бракує» каже, чого не видно.
  const { result } = withLabel('Кількість керівництв', '2026-12-07');
  assert.equal(result.view.measureLabel, 'Кількість керівництв');
  assert.equal(result.meta.gap.text, 'Бракує: року в заголовку графи «Кількість керівництв» — за який рік ці керівництва, з таблиці не видно.');
  assert.doesNotMatch(JSON.stringify(result), /2026 році/u);
});

test('стовпці додано в easyBASE, а у файлі їх ще немає: модуль стоїть на дашборді й каже «Немає даних» з підказкою', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core } = run;
  const base = core.defaultState();
  for (const id of ADDED) {
    for (const where of ['own', 'main']) {
      const added = core.addColumns(base, id, where);
      if (added.notice) {
        // У книгу, що відкривається лише для перегляду, або без основної таблиці стовпці не дописуються.
        assert.equal(where, 'main', `${id}: окрема таблиця завжди можлива`);
        continue;
      }
      const placed = core.place(added, id);
      assert.equal(placed.notice, null, `${id}/${where}: модуль став доступним`);
      for (const ref of [placed.lastId, id]) {
        const result = core.viewFor(ref, placed);
        checkResult(result, `${id}/${where}`);
        assert.deepEqual([result.status, result.view, result.meta.statusText, result.meta.hint], ['empty', null, 'Немає даних', MSG.unfilled], `${id}/${where}`);
      }
      assert.equal(core.addColumns(added, id, where).notice.text, MSG.alreadyAdded);
      // Доданий стовпець прибрали — модуль знову недоступний, і екземпляр каже, чого бракує.
      const column = added.decisions.addedColumns.find(item => item.addedBy === id);
      const dropped = core.hideColumn(placed, column.id);
      assert.match(core.viewFor(placed.lastId, dropped).meta.hint, /^Бракує стовпців: /u, `${id}/${where}`);
    }
  }
  assert.equal(core.addColumns(base, 'klass', 'own').notice.text, MSG.unknownModule);
});

test('копії: п’яту копію модуля відхилено з точним текстом — і через «Поставити», і через «Копія»; лічильник у виді й меню', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core } = run;
  let state = core.defaultState();
  assert.equal(state.layout.instances.filter(inst => inst.moduleId === 'klass').length, 1);
  for (let i = 0; i < 3; i += 1) {
    state = core.place(state, 'klass');
    assert.equal(state.notice, null);
  }
  assert.equal(MSG.copyLimit, 'Один модуль на одній таблиці можна поставити не більш як 4 рази.');
  assert.equal(core.viewFor(state.lastId, state).meta.copiesUsed, COPY_LIMIT);
  assert.deepEqual([core.menuFor(state, state.lastId).canCopy, core.menuFor(state, state.lastId).copiesText], [false, `${COPY_LIMIT} з ${COPY_LIMIT}`]);
  const refused = core.place(state, 'klass');
  assert.deepEqual(refused.notice, { tone: 'warn', text: MSG.copyLimit });
  assert.deepEqual(refused.layout.instances, state.layout.instances, 'відмова нічого не змінює');
  assert.equal(core.copy(state, state.lastId).notice.text, MSG.copyLimit);
  assert.equal(core.place(refused, 'ranks').notice, null, 'наступна дія прибирає повідомлення');
  const removed = core.remove(state, state.lastId);
  assert.equal(core.viewFor(removed.layout.instances.find(inst => inst.moduleId === 'klass').id, removed).meta.copiesUsed, COPY_LIMIT - 1);
  assert.equal(core.place(removed, 'klass').notice, null, 'після прибирання копію знову можна поставити');
  // Копії показують той самий вид, доки налаштування однакові.
  const copies = state.layout.instances.filter(inst => inst.moduleId === 'klass').map(inst => core.viewFor(inst.id, state).view);
  copies.forEach(view => assert.deepEqual(view, copies[0]));
});

test('видалення стовпця: dependents називає саме ті модулі, що після нього лишаються без даних або з частиною даних', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  const state = core.defaultState();
  const cmd = SYNTHETIC_FILES.cmd;
  for (const role of ['medicalDate', 'hoursTotal', 'klass', 'birthDate']) {
    const column = dataset.columns.find(col => col.role === role && col.fileName === cmd);
    const report = core.dependents(state, column.id);
    const hidden = core.hideColumn(state, column.id);
    assert.ok(report.modules.length > 0, `${role}: хоч один модуль залежить`);
    for (const item of report.modules) {
      const before = core.viewFor(item.id, state);
      const after = core.viewFor(item.id, hidden);
      checkResult(after, `${item.id} без «${column.label}»`);
      assert.notEqual(before.status, 'empty', `${item.id}: до видалення мав дані`);
      if (item.full) {
        assert.equal(after.status, 'empty', `${item.id}: без даних`);
        assert.match(after.meta.hint, /^Бракує стовпців: /u, item.id);
      } else {
        assert.ok(after.meta.partial || after.status === 'ok', `${item.id}: частина даних`);
      }
    }
    // Модулі, яких немає у звіті, після видалення не стають недоступними.
    for (const id of VIEW_MODULES.filter(item => !report.modules.some(entry => entry.id === item))) {
      const before = core.viewFor(id, state);
      const after = core.viewFor(id, hidden);
      if (before.status === 'ok' && after.status === 'empty') assert.doesNotMatch(after.meta.hint, /^Бракує стовпців/u, `${id}: не названо в попередженні про «${column.label}»`);
    }
    assert.ok(report.text.startsWith(`Стовпець «${column.label}» у таблиці `), role);
    assert.ok(report.text.endsWith(`У файлі «${cmd}» стовпець лишається: EasyWAR ваш файл не змінює.`), role);
    assert.deepEqual(core.columnsReport(hidden, column.table).removed, [{ id: column.id, label: column.label }]);
  }
});

test('документ теки: serialize → deserialize повертає той самий стан і ті самі види', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  let busy = core.defaultState();
  const id = moduleId => busy.layout.instances.find(inst => inst.moduleId === moduleId).id;
  busy = core.setPeriod(busy, { mode: 'range', from: '2026-08-01', to: '2026-11-30' });
  busy = core.addFilter(core.addFilter(busy, unitFilter('1 авіаційна ескадрилья')), { role: 'medicalStatus', value: 'soon', label: 'спливає за 30 днів' });
  busy = core.setLinkMap(core.acceptLink(busy, LINK_UNIT), LINK_UNIT, { '1 авіаційна ескадрилья': ['А0001'] });
  busy = core.setOwnPeriod(busy, id('fuel-left'), { mode: 'month' });
  busy = core.togglePart(busy, id('kpi-staffing'), 'ring');
  busy = core.setVariant(core.resize(busy, id('klass'), 8), id('klass'), 'ring');
  busy = core.place(busy, 'p-banner');
  busy = core.setSettings(busy, busy.lastId, { heading: 'Заголовок', text: 'Текст', source: 'kpi-medical' });
  busy = core.copy(busy, id('ranks'));
  busy = core.addSlide(busy, id('p-carousel'), id('klass'));
  busy = core.setCarouselAuto(busy, id('p-carousel'), false);
  busy = core.addColumns(busy, 'fleet', 'own');
  busy = core.hideColumn(busy, dataset.columns.find(col => col.role === 'language').id);
  busy = core.move(busy, id('records'), 0);
  for (const state of [core.defaultState(), busy, core.place(core.defaultState(), 'klass')]) {
    const saved = serialize(state, { folderId: 'навчальна-тека', revision: 3 });
    const text = JSON.stringify(saved);
    const back = deserialize(text, { today: TODAY });
    assert.deepEqual([back.status, back.revision, back.note], ['ok', 3, null]);
    assert.deepEqual(back.state.layout, state.layout);
    assert.deepEqual(back.state.decisions, state.decisions);
    for (const ref of [...VIEW_MODULES, ...state.layout.instances.map(inst => inst.id)]) {
      assert.deepEqual(core.viewFor(ref, back.state), core.viewFor(ref, state), `${ref}: той самий вид після читання документа`);
    }
    assert.deepEqual(serialize(back.state, { folderId: 'навчальна-тека', revision: 3 }), saved, 'повторний запис — той самий документ');
  }
});

test('персоналізація: банер бере число лише з показника, напис і зображення змінюються, «розумний» пояснює вибір', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core } = run;
  let state = core.place(core.defaultState(), 'p-banner');
  const banner = state.lastId;
  const hoursKpiView = okView(core, 'kpi-hours', state);
  assert.deepEqual(okView(core, banner, state), { kind: 'banner', heading: 'Наліт частини', text: 'Число оновлюється само, коли змінюються дані в таблицях.',
    valueText: hoursKpiView.valueText, valueLabel: `${hoursKpiView.label} · ${hoursKpiView.sub}`, live: true, size: 'big' });
  state = core.setSettings(state, banner, { heading: 'Наш заголовок', text: 'Наш текст', valueText: '999', value: 999 });
  assert.deepEqual([okView(core, banner, state).heading, okView(core, banner, state).text], ['Наш заголовок', 'Наш текст']);
  assert.equal(okView(core, banner, state).valueText, hoursKpiView.valueText, 'вписане вручну число не приймається');
  state = core.setSettings(state, banner, { source: 'kpi-staffing' });
  assert.equal(okView(core, banner, state).valueText, okView(core, 'kpi-staffing', state).valueText);
  assert.equal(okView(core, banner, core.setSettings(state, banner, { source: 'klass' })).valueText, okView(core, 'kpi-staffing', state).valueText, 'джерело — лише показник');
  const filtered = core.addFilter(state, unitFilter('Вертолітна ланка'));
  assert.equal(okView(core, banner, filtered).valueText, okView(core, 'kpi-staffing', filtered).valueText, 'банер живий: реагує на фільтр');
  const fuelBanner = core.setSettings(state, banner, { source: 'kpi-fuel' });
  assert.equal(core.viewFor(banner, fuelBanner).meta.periodBound, true);
  assert.equal(core.viewFor(banner, core.setPeriod(fuelBanner, { mode: 'week' })).status, 'empty');

  state = core.place(state, 'p-text');
  const note = state.lastId;
  state = core.setSettings(state, note, { heading: 'Нагадування', text: 'Перевірити строки ЛЛК до кінця місяця.' });
  assert.deepEqual(okView(core, note, state), { kind: 'banner', heading: 'Нагадування', text: 'Перевірити строки ЛЛК до кінця місяця.', live: false, size: 'mid' });
  assert.equal(core.viewFor(note, state).meta.periodText, '');
  // Звідки дані в підзаголовку картки — «Персоналізація», як у прототипі; «не потрібна» — лише в каталозі.
  assert.equal(core.viewFor(note, state).meta.table, LABELS.groups.personal);
  for (const id of STATIC) assert.equal(core.viewFor(id, state).meta.table, 'Персоналізація', id);
  assert.equal(core.viewFor(banner, state).meta.table, core.viewFor('kpi-staffing', state).meta.table, 'банер — звідки його показник');
  assert.notEqual(core.viewFor('p-smart', state).meta.table, 'Персоналізація');
  assert.equal(catalogFor(core.dataset, state).find(item => item.id === 'p-text').tableLabel, 'не потрібна');
  state = core.place(state, 'p-image');
  const image = state.lastId;
  assert.deepEqual(ART_KINDS, ['contour', 'grid', 'bars']);
  for (const art of ART_KINDS) assert.equal(okView(core, image, core.setSettings(state, image, { art })).art, art);
  assert.equal(okView(core, image, core.setSettings(state, image, { art: 'photo' })).art, 'contour');
  assert.equal(okView(core, image, core.setSettings(state, image, { caption: 'Підпис' })).caption, 'Підпис');

  const smart = okView(core, 'p-smart', state);
  assert.match(smart.reason, /^Обрано автоматично: це найбільша зміна серед \d+ показників\./u);
  assert.ok(['up', 'down'].includes(smart.delta.dir));
  assert.match(okView(core, 'p-smart', core.addFilter(state, unitFilter('Вертолітна ланка'))).heading, /^Наліт за рік: Вертолітна ланка$/u,
    'без зв’язку пальне за підрозділом не порівнюється');
});

test('карусель: тримає будь-які модулі, без вибору інтервалу; слайди додаються, прибираються і переставляються', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core } = run;
  const base = core.defaultState();
  const id = base.layout.instances.find(inst => inst.moduleId === 'p-carousel').id;
  const carousel = okView(core, id, base);
  assert.deepEqual(carousel, { kind: 'carousel', auto: true, slides: [
    { ref: 'age', moduleId: 'age', title: 'Вік льотного складу' }, { ref: 'service', moduleId: 'service', title: 'Вислуга років' },
    { ref: 'hours-unit', moduleId: 'hours-unit', title: moduleOf(core.dataset, 'hours-unit').title }] });
  assert.deepEqual(Object.keys(base.layout.carousel[id]).sort(), ['auto', 'slides'], 'інтервал не зберігається й не вибирається');
  carousel.slides.forEach(slide => checkResult(core.viewFor(slide.ref, base), `слайд ${slide.ref}`));
  // Слайд за id модуля має сталий ключ `slide:<модуль>`, як у прототипі; модуль на дашборді — свій id.
  assert.equal(core.viewFor('age', base).meta.instanceId, 'slide:age');
  assert.equal(core.viewFor(id, base).meta.instanceId, id);
  const klass = base.layout.instances.find(inst => inst.moduleId === 'klass').id;
  const added = core.addSlide(base, id, klass);
  assert.deepEqual(core.slidesOf(added, id).map(slide => [slide.ref, slide.moduleId]).pop(), [klass, 'klass']);
  assert.equal(core.menuFor(added, klass).carousels[0].has, true);
  assert.equal(core.addSlide(added, id, klass).notice.text, MSG.carouselHas);
  assert.equal(core.addSlide(base, id, id).notice.text, MSG.carouselSelf);
  assert.equal(core.addSlide(base, id, 'p-carousel').notice.text, MSG.carouselSelf);
  assert.deepEqual(core.removeSlide(base, id, 1).layout.carousel[id].slides, ['age', 'hours-unit']);
  assert.deepEqual(core.moveSlide(base, id, 2, 0).layout.carousel[id].slides, ['hours-unit', 'age', 'service']);
  assert.equal(okView(core, id, core.setCarouselAuto(base, id, false)).auto, false);
  const emptied = core.removeSlide(core.removeSlide(core.removeSlide(base, id, 0), id, 0), id, 0);
  assert.deepEqual([core.viewFor(id, emptied).status, core.viewFor(id, emptied).meta.hint], ['empty', MSG.carouselEmpty]);
  const copied = core.copy(base, id);
  assert.deepEqual(copied.layout.carousel[copied.lastId], base.layout.carousel[id]);
  assert.equal(id in core.remove(base, id).layout.carousel, false);
  assert.equal(core.viewFor('p-carousel', base).meta.hint, MSG.carouselEmpty, 'карусель без місця на дашборді — без слайдів');
});

test('у коді ядра немає «зараз», мережі, DOM, сторонніх прізвищ і текстів лише для прототипу', () => {
  const source = readFileSync(new URL('../src/workspace/easybase/easybase-views-core.js', import.meta.url), 'utf8');
  for (const banned of ['ПРОТОТИП', 'Про прототип', 'Скинути прототип', 'Заповнити прикладом', 'Показати, як буде', 'є сьогодні', 'пропозиція:', 'stroke-dasharray']) {
    assert.equal(source.includes(banned), false, `«${banned}»`);
  }
  assert.doesNotMatch(source, /Date\.now\s*\(|Math\.random/);
  for (const [pattern, label] of NOW) assert.doesNotMatch(source, pattern, label);
  assert.doesNotMatch(source, /\b(?:document|window|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|WebSocket)\b/);
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML|https?:\/\//);
  for (const surname of SYNTHETIC_SURNAMES) {
    for (const form of [surname, surname.toLocaleUpperCase('uk')]) assert.equal(source.includes(form), false, form);
  }
  assert.doesNotMatch(source, /\b20[0-9]{2}\b(?!-)/u, 'роки в коді не вписано');
});
