// Контракт виду модуля easyBASE (tests/helpers/easybase-view-contract.mjs — порт test/view-contract.mjs
// прототипу) на справжньому ядрі: фабрика createEasybaseCore і набір даних P2 (buildDataset) із синтетичної
// теки через читач, а для модулів з доданими графами й ГКП — з малих аркушів у формі відповіді читача.
// Окремо перевірено, що сам контракт не порожній: зіпсований вид він відкидає. Лише вигадані дані.
import test from 'node:test';
import assert from 'node:assert/strict';

import { SYNTHETIC_FOLDER, SYNTHETIC_TODAY, syntheticJournal, syntheticWorkbooks } from './fixtures/easybase-synthetic.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';
import { moduleSheetViews } from './helpers/easybase-module-sheets.mjs';
import { makeContract } from './helpers/easybase-view-contract.mjs';
import { LINK_UNIT, buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { CATALOG, moduleOf } from '../src/workspace/easybase/easybase-catalog-core.js';
import { FILTER_ROLES } from '../src/workspace/easybase/easybase-roles-core.js';
import { VIEW_MODULES, createEasybaseCore } from '../src/workspace/easybase/easybase-views-core.js';

const TODAY = SYNTHETIC_TODAY;
const PERIODS = [{ mode: 'week' }, { mode: 'month' }, { mode: 'all' }, { mode: 'range', from: '2026-09-01', to: '2026-10-31' }];
const unitFilter = value => ({ role: 'unit', value, label: value });

let folderRun = null;
async function synthetic(t) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  folderRun ??= syntheticWorkbooks().then(cases => readBooks(cases));
  const output = await folderRun;
  return buildDataset({ ...output, journal: syntheticJournal() }, { today: TODAY, folder: SYNTHETIC_FOLDER });
}
const sheets = () => buildDataset({ files: [], books: [], views: moduleSheetViews(), extras: [], errors: [] }, { today: TODAY });
const contractFor = dataset => makeContract({ today: dataset.today, filterRoles: FILTER_ROLES, moduleOf: id => moduleOf(dataset, id) });
/** Усі модулі каталогу й усі екземпляри дашборда (з кожним модулем каталогу, що ставиться). */
function refsOf(state) {
  return [...VIEW_MODULES, ...state.layout.instances.map(inst => inst.id)];
}
function fullState(core) {
  let state = core.defaultState();
  for (const id of VIEW_MODULES) if (!state.layout.instances.some(inst => inst.moduleId === id)) {
    const next = core.place(state, id);
    if (!next.notice) state = next;
  }
  return state;
}
function checkAll(core, contract, state, label) {
  let ok = 0;
  for (const ref of refsOf(state)) {
    const result = core.viewFor(ref, state);
    contract.checkResult(result, `${ref}${label}`);
    if (result.status === 'ok') ok += 1;
  }
  return ok;
}

test('контракт: кожен вид каталогу має перевірку, і кожен модуль — вид, відомий контракту', () => {
  const { VIEW } = contractFor(sheets());
  assert.deepEqual([...new Set(CATALOG.map(module => module.kind))].filter(kind => !VIEW[kind]), []);
  assert.equal(CATALOG.length, 45);
  assert.deepEqual(VIEW_MODULES, CATALOG.map(module => module.id));
});

test('контракт на синтетичній теці: кожен модуль за кожного періоду, зі своїм періодом, з кожним фільтром і їх поєднанням', async t => {
  const dataset = await synthetic(t);
  if (!dataset) return;
  const core = createEasybaseCore(dataset);
  const contract = contractFor(dataset);
  let ok = 0;
  for (const period of PERIODS) {
    const state = core.setPeriod(fullState(core), period);
    ok += checkAll(core, contract, state, `@${period.mode}`);
    const own = state.layout.instances.filter(inst => moduleOf(dataset, inst.moduleId).dateRole)
      .reduce((next, inst) => core.setOwnPeriod(next, inst.id, { mode: 'range', from: '2026-11-01', to: '2026-11-30' }), state);
    ok += checkAll(core, contract, own, `@${period.mode}+свій`);
  }
  assert.ok(ok > 300, `видів зі станом «ок»: ${ok}`);
  const crewRole = dataset.positions.find(pos => pos.crewRole).crewRole;
  const filters = [unitFilter('Управління'), unitFilter('Вертолітна ланка'), { role: 'crewRole', value: crewRole, label: crewRole },
    { role: 'rank', value: 'к-н', label: 'к-н' }, { role: 'klass', value: 'снайпер', label: 'снайпер' }, { role: 'acType', value: 'Мі-8', label: 'Мі-8' },
    { role: 'vacant', value: 'vacant' }, { role: 'vacant', value: 'occupied' }, { role: 'medicalStatus', value: 'expired' },
    { role: 'medicalStatus', value: 'soon' }, { role: 'medicalStatus', value: 'pmo' }, { role: 'medicalStatus', value: 'ok' }];
  for (const filter of filters) {
    let state = core.addFilter(fullState(core), filter);
    if (filter.role === 'unit') state = core.acceptLink(state, LINK_UNIT);
    assert.equal(state.layout.filters.length, 1, `фільтр ${filter.role} не прийнято`);
    checkAll(core, contract, state, `+${filter.role}=${filter.value}`);
  }
  let state = fullState(core);
  for (const filter of [unitFilter('1 авіаційна ескадрилья'), { role: 'klass', value: '2 клас', label: '2 клас' }, { role: 'rank', value: 'к-н', label: 'к-н' }]) {
    state = core.addFilter(state, filter);
  }
  checkAll(core, contract, state, '+три фільтри');
});

test('контракт на аркушах з доданими графами й ГКП: усі 45 модулів за кожного періоду й фільтра', () => {
  const dataset = sheets();
  const core = createEasybaseCore(dataset);
  const contract = contractFor(dataset);
  const state = fullState(core);
  assert.ok(['hours-monthly', 'fuel-norm', 'fleet', 'checks', 'gkp-controls', 'gkp-break'].every(id => state.layout.instances.some(inst => inst.moduleId === id)),
    'модулі з доданими графами й ГКП стоять на дашборді');
  for (const period of PERIODS) checkAll(core, contract, core.setPeriod(state, period), `@${period.mode}`);
  for (const filter of [unitFilter('Навчальна ланка'), { role: 'rank', value: 'к-н', label: 'к-н' }, { role: 'klass', value: '1 клас', label: '1 клас' },
    { role: 'medicalStatus', value: 'expired' }, { role: 'vacant', value: 'vacant' }]) {
    checkAll(core, contract, core.addFilter(state, filter), `+${filter.role}=${filter.value}`);
  }
});

test('контракт не порожній: зіпсований вид або метадані відкидаються з місцем помилки', () => {
  const dataset = sheets();
  const core = createEasybaseCore(dataset);
  const { checkResult } = contractFor(dataset);
  const state = core.defaultState();
  const good = id => structuredClone(core.viewFor(id, state));
  const broken = (id, spoil, pattern) => {
    const result = good(id);
    checkResult(good(id), id);
    spoil(result);
    assert.throws(() => checkResult(result, id), pattern, `${id}: псування не помічено`);
  };
  broken('kpi-people', result => { result.view.extra = 1; }, /зайве поле «extra»/u);
  broken('kpi-people', result => { delete result.view.valueText; }, /немає поля «valueText»/u);
  broken('kpi-people', result => { result.view.tone = 'red'; }, /невідомий тон/u);
  broken('kpi-people', result => { result.meta.hint = 'Підказка'; }, /підказка при наявних даних/u);
  broken('kpi-people', result => { result.view.kind = 'bars'; }, /вид не збігається з каталогом|немає поля/u);
  broken('gkp-controls', result => { result.view.rows = Array.from({ length: 12 }, (_, i) => ({ key: `k${i}`, label: `Рядок ${i}`, value: i, valueText: String(i) })); },
    /не більш як 10 рядків/u);
  broken('gkp-controls', result => { result.view.rows[0].value = -1; }, /від’ємне/u);
  broken('gkp-controls', result => { result.view.rows[1].key = result.view.rows[0].key; }, /ключі повторюються/u);
  broken('gkp-break', result => { result.view.items[0].date = '2020-01-01'; }, /поза межами осі/u);
  broken('gkp-break', result => { result.view.items.reverse(); }, /не за датою/u);
  broken('gkp-break', result => { result.view.today = '2026-12-08'; }, /today/u);
  broken('fleet', result => { result.view.items[0].value = 0; }, /має бути більшим за нуль/u);
  broken('p-text', result => { result.view.valueText = '1'; }, /статичний напис не має числа/u);
  broken('p-image', result => { result.view.art = 'photo'; }, /art/u);
  broken('hours-monthly', result => { result.view.series[0].values.push(1); }, /довжина/u);
  broken('checks', result => { result.meta.periodText = 'станом на 07.12.2026'; }, /periodText/u);
  broken('kpi-files', result => { result.meta.copiesUsed = 5; }, /copiesUsed/u);
  broken('kpi-files', result => { result.meta.appliedFilters = [{ role: 'unit', label: 'Підрозділ', value: 'Управління', via: 'усі' }]; }, /via/u);
  broken('kpi-files', result => { result.meta.gap = { text: '' }; }, /непорожній текст/u);
  // Зведена таблиця: у малих аркушах її немає, тож вид складено вручну з метаданих «Допусків інструкторів».
  const meta = core.viewFor('instructors', state).meta;
  const pivot = {
    status: 'ok', meta: { ...meta, hint: null, statusText: 'Є дані' },
    view: { kind: 'pivot', rowLabel: 'Час доби', colLabel: 'Метеоумови', valueLabel: 'Допусків', cols: [{ key: 'ПМУ', label: 'ПМУ' }, { key: 'СМУ', label: 'СМУ' }],
      rows: [{ key: 'День', label: 'День', values: [2, 1], valueTexts: ['2', '1'], totalText: '3' }], colTotals: ['2', '1'], max: 2 },
  };
  assert.equal(meta.kind, 'pivot');
  checkResult(pivot, 'instructors');
  assert.throws(() => checkResult({ ...pivot, view: { ...pivot.view, max: 3 } }, 'instructors'), /max не дорівнює найбільшій клітинці/u);
  const empty = core.viewFor('leave-calendar', state);
  checkResult(empty, 'leave-calendar');
  assert.throws(() => checkResult({ ...empty, meta: { ...empty.meta, statusText: 'Помилка' } }, 'leave-calendar'), /«порожньо» не можна показувати як помилку/u);
  assert.throws(() => checkResult({ ...empty, view: { kind: 'calendar' } }, 'leave-calendar'), /вид при стані empty/u);
  assert.throws(() => checkResult({ ...empty, status: 'ok' }, 'leave-calendar'), /немає виду/u);
});
