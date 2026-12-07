// easyBASE, ядро видів модулів і звітів (easybase-views-core.js): частина тестів прототипу
// (test/core.test.mjs: види, показники, що сходяться, періоди, фільтри, зв'язок, звіти), перенесена на
// синтетичну теку через справжній читач (tests/helpers/easybase-reader.mjs + syntheticWorkbooks() +
// buildDataset) і на малі записи у формі відповіді читача. Лише вигадані дані.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { SYNTHETIC_FILES, SYNTHETIC_FOLDER, SYNTHETIC_SURNAMES, SYNTHETIC_TODAY, syntheticJournal, syntheticWorkbooks } from './fixtures/easybase-synthetic.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';
import { makeContract } from './helpers/easybase-view-contract.mjs';
import { LINK_UNIT, buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { CATALOG, CATALOG_SECTIONS, COPY_LIMIT, LABELS, MSG, moduleOf } from '../src/workspace/easybase/easybase-catalog-core.js';
import { FILTER_ROLES } from '../src/workspace/easybase/easybase-roles-core.js';
import * as S from '../src/workspace/easybase/easybase-state-core.js';
import { KLASSES, rankWords } from '../src/workspace/easybase/easybase-text-core.js';
import { count, hoursKpi, hours, num, tons, OF_POSITIONS } from '../src/workspace/easybase/easybase-format-core.js';
import { MARKS, VIEW_MODULES, createEasybaseCore, defaultLayout, defaultState, medicalWindow } from '../src/workspace/easybase/easybase-views-core.js';

const TODAY = SYNTHETIC_TODAY;
const AS_OF = 'станом на 07.12.2026';
const PERIODS = [{ mode: 'week' }, { mode: 'month' }, { mode: 'all' }, { mode: 'range', from: '2026-09-01', to: '2026-10-31' }];
const FUEL = ['kpi-fuel', 'fuel-left', 'fuel-flow'];
const { checkResult } = makeContract({ today: TODAY, filterRoles: FILTER_ROLES, moduleOf: id => moduleOf(null, id) });
const unitFilter = value => ({ role: 'unit', value, label: value });
const sum = (list, fn) => list.reduce((total, item) => total + fn(item), 0);
const digits = textValue => Number(String(textValue).replace(/[^\d,]/g, '').replace(',', '.'));
const REMAINING = CATALOG.map(module => module.id).filter(id => !VIEW_MODULES.includes(id));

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

test('ядро без таблиць: модулі з даних — «Немає даних» із поясненням; невідомий модуль і ще не перенесені — помилка', () => {
  const core = createEasybaseCore(handDataset([], TODAY));
  const state = core.defaultState();
  assert.deepEqual(VIEW_MODULES, CATALOG_SECTIONS.base);
  assert.equal(VIEW_MODULES.length, 20);
  assert.ok(Object.isFrozen(VIEW_MODULES) && Object.isFrozen(core) && Object.isFrozen(MARKS));
  assert.deepEqual(core.VIEW_MODULES, VIEW_MODULES);
  for (const id of VIEW_MODULES) {
    const result = core.viewFor(id, state);
    checkResult(result, id);
    assert.notEqual(result.status, 'error', `${id}: без таблиць — «Немає даних», не помилка`);
    if (result.status === 'empty') assert.ok(result.meta.hint, `${id}: пояснення до «Немає даних»`);
  }
  assert.equal(okView(core, 'kpi-files', state).valueText, '0');
  assert.match(core.viewFor('kpi-staffing', state).meta.hint, /^Бракує стовпців: «.+»\.$/);
  assert.equal(core.viewFor('journal', state).meta.hint, MSG.noJournal);
  for (const id of REMAINING) {
    const result = core.viewFor(id, state);
    checkResult(result, id);
    assert.deepEqual([result.status, result.view, result.meta.hint, result.meta.title], ['error', null, MSG.unknownModule, moduleOf(null, id).title], id);
  }
  const unknown = core.viewFor('немає-такого', state);
  assert.deepEqual([unknown.status, unknown.view, unknown.meta.title, unknown.meta.hint], ['error', null, MSG.unknownModule, MSG.unknownModule]);
  assert.deepEqual(core.head(state), { title: 'Основні показники', sub: `таблиць 0 · осіб 0 · типів ПС 0 · ${AS_OF}`, folder: '', today: TODAY, todayText: AS_OF });
  assert.deepEqual([core.filesReport(state), core.unitOptions(), core.peopleList(state).rows], [[], [], []]);
  assert.equal(core.peopleList(state).countText, '0 осіб');
  assert.deepEqual(core.filePreview(state, 'немає'), { columns: [], rows: [], total: 0, shownText: '' });
  assert.deepEqual(core.columnsReport(state, 'немає'), { table: null, columns: [], structure: [], removed: [], almost: [], lacking: [] });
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
});

/* ================================================================== синтетична тека */

test('кожен із 20 модулів дає правильний вид за кожного періоду, і так само на типовому дашборді', async t => {
  const run = await folder(t);
  if (!run) return;
  const { core, dataset } = run;
  let ok = 0;
  for (const period of PERIODS) {
    const state = core.setPeriod(core.defaultState(), period);
    const refs = [...VIEW_MODULES, ...state.layout.instances.filter(inst => VIEW_MODULES.includes(inst.moduleId)).map(inst => inst.id)];
    for (const ref of refs) {
      const result = core.viewFor(ref, state);
      checkResult(result, `${ref}@${period.mode}`);
      const module = moduleOf(dataset, result.meta.moduleId);
      assert.equal(result.meta.title, module.title);
      assert.equal(result.meta.periodBound, Boolean(module.dateRole), `${ref}: прив’язка до періоду`);
      if (!module.dateRole) assert.equal(result.status, 'ok', `${ref}@${period.mode}: модуль без дати має дані`);
      if (result.status === 'ok') ok += 1;
    }
    for (const inst of state.layout.instances.filter(item => !VIEW_MODULES.includes(item.moduleId))) {
      const result = core.viewFor(inst.id, state);
      checkResult(result, `${inst.moduleId}@${period.mode}`);
      assert.deepEqual([result.status, result.meta.hint], ['error', MSG.unknownModule], inst.moduleId);
    }
  }
  assert.ok(ok >= 120, `видів зі станом «ок»: ${ok}`);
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
      for (const result of results) {
        assert.deepEqual([result.meta.periodBound, result.meta.periodText, result.meta.ownPeriod], [false, AS_OF, false], id);
        assert.deepEqual(result.view, results[0].view, `${id}: вид не залежить від періоду`);
      }
    } else {
      results.forEach((result, i) => assert.equal(result.meta.periodText, core.periodRange(states[i]).text, id));
      assert.notDeepEqual([results[0].status, results[0].view], [results[2].status, results[2].view], `${id}: тиждень і весь період різняться`);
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
  const expected = {
    unit: { applied: ['kpi-people', 'kpi-staffing', 'sections', 'ranks', 'records', 'kpi-links'], ignored: ['kpi-fuel', 'fuel-left', 'fuel-flow', 'journal', 'kpi-files', 'files-state'] },
    crewRole: { applied: ['kpi-people', 'ranks', 'kpi-links'], ignored: ['fuel-left', 'journal'] },
    rank: { applied: ['ranks', 'kpi-people'], ignored: ['fuel-left', 'kpi-files'] },
    klass: { applied: ['klass'], ignored: ['kpi-fuel', 'journal'] },
    acType: { applied: ['ac-types', 'kpi-hours'], ignored: ['fuel-flow'] },
    vacant: { applied: ['kpi-staffing', 'sections', 'staffing', 'records'], ignored: ['fuel-left'] },
    medicalStatus: { applied: ['kpi-medical', 'attention'], ignored: ['files-state'] },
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
      assert.equal(result.meta.appliedFilters.length + result.meta.ignoredFilters.length, 1, `${id}: фільтр ${role} або діє, або ні`);
    }
  }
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
  for (const id of FUEL) assert.equal('linkSuggestion' in core.viewFor(id, base).meta, false, `${id}: без фільтра пропозиції немає`);
  const state = core.addFilter(base, unitFilter('Управління'));
  for (const id of FUEL) {
    const result = core.viewFor(id, state);
    assert.deepEqual(result.meta.linkSuggestion, { id: LINK_UNIT, text: MSG.linkUnit }, id);
    assert.deepEqual(result.meta.ignoredFilters, [{ role: 'unit', label: 'Підрозділ' }]);
    assert.deepEqual(result.view, core.viewFor(id, base).view, `${id}: до відповіді нічого не змінюється`);
  }
  for (const id of VIEW_MODULES.filter(item => !FUEL.includes(item))) {
    assert.equal('linkSuggestion' in core.viewFor(id, state).meta, false, `${id}: пропозиція лише в модулях пального`);
  }
  assert.equal(core.linksReport(state)[0].status, 'open');

  const mapped = core.setLinkMap(core.acceptLink(state, LINK_UNIT), LINK_UNIT, { Управління: ['А0001'] });
  for (const id of FUEL) {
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
  // Без номерів частини підрозділу зв’язок діє, але записів ПММ для підрозділу немає — і це сказано.
  const bare = core.acceptLink(state, LINK_UNIT);
  assert.deepEqual([core.viewFor('fuel-left', bare).status, core.viewFor('fuel-left', bare).meta.hint], ['empty', 'За цим фільтром у ПММ записів немає.']);
  assert.equal(core.linksReport(mapped)[0].status, 'accepted');

  const declined = core.declineLink(state, LINK_UNIT);
  for (const id of FUEL) {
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
      assert.deepEqual([result.status, result.meta.periodBound, result.meta.periodText], ['ok', false, AS_OF], FUEL[i]);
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
  for (const id of VIEW_MODULES) {
    const result = failedRosters.viewFor(id, failedRosters.defaultState());
    checkResult(result, `${id}: Д-02 не прочитано`);
    const kinds = moduleOf(null, id).kinds;
    // Ніколи не «Немає даних»: або помилка з назвами файлів, або вид з іншої таблиці і «частина даних».
    assert.notEqual(result.status, 'empty', id);
    if (result.status === 'error') {
      assert.ok(kinds.includes('roster'), `${id}: помилка лише там, де Д-02 могли дати дані`);
      assert.deepEqual([result.meta.statusText, result.meta.hint],
        [LABELS.statuses.error, `Не вдалося прочитати таблиці ${names.map(name => `«${name}»`).join(', ')}.`], id);
    } else if (kinds.includes('roster')) {
      assert.ok(result.meta.partial, `${id}: вид з Ф-21 — лише частина даних`);
    }
    if (kinds.length === 1 && kinds[0] === 'roster') assert.equal(result.status, 'error', id);
    if (!kinds.length || kinds.includes('fuel')) assert.equal(result.status, 'ok', `${id}: інші таблиці прочитано`);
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

test('у коді ядра немає «зараз», мережі, DOM, сторонніх прізвищ і текстів лише для прототипу', () => {
  const source = readFileSync(new URL('../src/workspace/easybase/easybase-views-core.js', import.meta.url), 'utf8');
  for (const banned of ['ПРОТОТИП', 'Про прототип', 'Скинути прототип', 'Заповнити прикладом', 'Показати, як буде', 'є сьогодні', 'пропозиція:', 'stroke-dasharray']) {
    assert.equal(source.includes(banned), false, `«${banned}»`);
  }
  assert.doesNotMatch(source, /Date\.now\s*\(|new Date\(\s*\)|Math\.random/);
  assert.doesNotMatch(source, /\b(?:document|window|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|WebSocket)\b/);
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML|https?:\/\//);
  for (const surname of SYNTHETIC_SURNAMES) assert.equal(source.includes(surname), false, surname);
  assert.doesNotMatch(source, /\b20[0-9]{2}\b(?!-)/u, 'роки в коді не вписано');
});
