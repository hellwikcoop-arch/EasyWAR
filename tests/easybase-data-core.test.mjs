// Набір даних easyBASE (src/workspace/easybase/easybase-data-core.js) на синтетичній теці.
// Книги збирає tests/fixtures/easybase-synthetic.mjs (порт генератора прототипу, лише вигадані
// прізвища, умовні частини й аеродроми), розпізнає їх справжній читач Rust через
// tests/helpers/easybase-reader.mjs; без cargo ці перевірки пропускаються. Окремі правила
// (та сама назва підрозділу в іншій книзі, підрозділ більшості аркуша, неоднозначні зв'язки,
// вікно періоду) перевіряються на малих записах у формі відповіді читача — без cargo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  BOOK_SURNAMES, PERSONAL_VALUES, PHONE_PREFIX, SYNTHETIC_FILES, SYNTHETIC_LOCATIONS, SYNTHETIC_MARK_KEYS,
  SYNTHETIC_SUBUNITS, SYNTHETIC_SURNAMES, SYNTHETIC_TODAY, SYNTHETIC_UNIT_CODES, SYNTHETIC_YEARS,
  syntheticJournal, syntheticModel, syntheticWorkbooks,
} from './fixtures/easybase-synthetic.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';
import {
  FILE_STATES, FILE_TILES, GAP_TEXTS, GKP_MISSING_REASON, XLS_HINT, buildDataset, gkpReason, monthOfText, subunitShort,
} from '../src/workspace/easybase/easybase-data-core.js';
import { tableKey } from '../src/workspace/tables-label-core.js';

const TODAY = SYNTHETIC_TODAY;
const runs = new Map();

/** Відповідь читача на синтетичну теку (один запуск cargo на варіант). */
async function readFolder(t, options = {}) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  const key = JSON.stringify(options);
  if (!runs.has(key)) runs.set(key, syntheticWorkbooks(options).then(cases => readBooks(cases)));
  return runs.get(key);
}

const build = (output, extra = {}) => buildDataset({ ...output, journal: syntheticJournal(), ...extra }, { today: TODAY });
const sum = (items, fn) => items.reduce((total, item) => total + fn(item), 0);
const close = (a, b, where) => assert.ok(Math.abs(a - b) < 1e-6, `${where}: ${a} ≠ ${b}`);
const personOf = (data, id) => data.people.find(person => person.id === id);
const addMonths = (iso, months) => {
  const [year, month, day] = iso.split('-').map(Number);
  const index = year * 12 + month - 1 + months;
  const y = Math.floor(index / 12);
  const m = index % 12 + 1;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
};

/** Перейменувати книгу у відповіді читача (імітація .xls: читач Rust читає лише справжні байти .xlsx). */
function asLegacy(output, from, to, reason) {
  const rename = item => (item.fileName === from ? { ...item, fileName: to, format: 'xls', writable: false, readOnlyReason: reason } : item);
  return {
    ...output,
    files: output.files.map(file => (file.name === from ? { ...file, name: to, format: 'xls', writable: false, readOnlyReason: reason } : file)),
    books: output.books.map(rename),
    views: output.views.map(view => (view.fileName === from ? { ...view, fileName: to, writable: false, readOnlyReason: reason } : view)),
    extras: output.extras.map(item => (item.fileName === from ? { ...item, fileName: to } : item)),
  };
}

/* ======================================================= синтетична тека через читач */

test('синтетична тека: детерміновано, той самий результат за будь-якого порядку відповідей', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  assert.deepEqual(build(output), data);
  assert.deepEqual(JSON.parse(JSON.stringify(data)), data, 'набір даних — звичайні дані без функцій і undefined');
  const shuffled = { ...output, files: [...output.files].reverse(), books: [...output.books].reverse(), views: [...output.views].reverse() };
  assert.deepEqual(build(shuffled), data);
  assert.deepEqual(Object.keys(data), ['today', 'folder', 'years', 'unitCodes', 'locations', 'subunits', 'tables', 'files', 'columns',
    'positions', 'people', 'f21', 'links', 'fuel', 'fuelMode', 'journal', 'range', 'gaps', 'problems']);
  assert.equal(data.today, TODAY);
  assert.deepEqual(data.years, { hoursYear: SYNTHETIC_YEARS.year, hoursYearPrev: SYNTHETIC_YEARS.prev, current: SYNTHETIC_YEARS.year });
  assert.deepEqual(data.problems, [], 'у синтетичній теці немає неможливих дат і нечислових значень');
});

test('SPEC §8: підрозділи, штат і вакансії сходяться', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const model = syntheticModel();
  assert.deepEqual(data.subunits.map(item => item.name), SYNTHETIC_SUBUNITS);
  assert.deepEqual(data.subunits.map(item => [item.short, item.tiny]),
    [['Управління', 'Упр.'], ['1 ае', '1 ае'], ['2 ае', '2 ае'], ['Верт. ланка', 'Верт.']]);
  assert.ok(data.subunits.every(item => item.unitCode === null), 'кілька частин у ПММ і жодної карти зв’язку — номера частини немає');
  assert.equal(data.positions.length, model.positions.length);
  assert.equal(data.positions.length, 62);
  for (const file of [SYNTHETIC_FILES.cmd, SYNTHETIC_FILES.nav]) {
    assert.deepEqual(
      data.positions.filter(pos => pos.fileName === file).map(pos => [pos.subunit, pos.crewRole, pos.title, pos.vacant]),
      model.positions.filter(pos => pos.fileName === file).map(pos => [pos.subunit, pos.crewRole, pos.title, pos.vacant]),
      file,
    );
  }
  const vacant = data.positions.filter(pos => pos.vacant);
  assert.equal(vacant.length, 8);
  vacant.forEach(pos => { assert.equal(pos.person, 'вакант'); assert.equal(pos.personId, null); assert.equal(pos.appointedAt, null); });
  const occupied = data.positions.filter(pos => !pos.vacant);
  assert.equal(occupied.length, sum(data.people, person => person.positionIds.length), 'зайняті посади = посади осіб');
  for (const pos of occupied) {
    const person = personOf(data, pos.personId);
    assert.ok(person?.positionIds.includes(pos.id), pos.id);
    assert.equal(pos.person, person.name);
    assert.match(pos.appointedAt, /^\d{4}-\d{2}-\d{2}$/u);
  }
  assert.equal(sum(data.subunits, item => item.positions), data.positions.length);
  assert.equal(sum(data.subunits, item => item.vacant), vacant.length);
  data.subunits.forEach(item => assert.equal(item.occupied + item.vacant, item.positions));
  for (const unit of data.subunits) {
    assert.equal(unit.positions, model.positions.filter(pos => pos.subunit === unit.name).length, unit.name);
  }
  assert.equal(new Set(data.positions.map(pos => pos.id)).size, data.positions.length);
});

test('SPEC §8: особи — значення з Д-02 збігаються з генератором', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const model = syntheticModel();
  assert.equal(data.people.length, model.people.length);
  assert.equal(new Set(data.people.map(person => person.id)).size, data.people.length);
  const ranks = ['л-т', 'ст. л-т', 'к-н', 'м-р', 'п/п-к', 'п-к'];
  for (const truth of model.people) {
    const person = data.people.find(item => item.key === truth.key && item.birthDate === truth.birthDate);
    assert.ok(person, `особа ${truth.key}`);
    const where = person.id;
    assert.equal(person.name, truth.name, where);
    assert.equal(person.surname, truth.surname, where);
    assert.equal(person.short, `${truth.surname.toLocaleUpperCase('uk')} ${truth.name.split(' ').slice(1).map(word => `${word[0]}.`).join('')}`);
    assert.ok(SYNTHETIC_SURNAMES.includes(person.surname), where);
    assert.ok(ranks.includes(person.rank), `${where}: звання ${person.rank}`);
    for (const field of ['rank', 'klass', 'hoursTotal', 'hoursYear', 'hoursYearPrev', 'llk', 'parachute', 'serviceYears', 'language', 'subunit', 'crewRole']) {
      assert.deepEqual(person[field], truth[field], `${where}: ${field}`);
    }
    assert.deepEqual(person.education, truth.education, `${where}: освіта`);
    assert.deepEqual(person.leave, { start: truth.leaveStart, days: null }, `${where}: відпустка — лише дата`);
    assert.deepEqual(person.hoursByType, truth.hoursByType, `${where}: наліт по типах`);
    close(sum(person.hoursByType, item => item.hours), person.hoursTotal, `${where}: наліт по типах = загальний`);
    assert.deepEqual(person.combat, truth.combat, `${where}: підготовка до БД`);
    assert.deepEqual(person.instructor, truth.instructor, `${where}: інструктор`);
    assert.equal(person.positionIds.length, truth.positions, where);
    assert.ok(person.age >= 24 && person.age <= 52, `${where}: вік ${person.age}`);
    assert.equal(person.llkDue, addMonths(person.llk, 12));
    assert.equal(person.pmoDue, addMonths(person.llk, 6));
    assert.equal(person.inF21, truth.inF21, `${where}: є у Ф-21`);
  }
  assert.deepEqual(data.people.map(person => person.medicalStatus).filter(status => status === 'expired').length, 3, 'прострочена ЛЛК у трьох');
  assert.equal(data.people.filter(person => person.medicalStatus === 'soon').length, 5, 'ЛЛК спливає за 30 днів у п’ятьох');
  assert.ok(data.people.some(person => person.llkAmbulatory), '«амбул.» знято, ознака лишилася');
});

test('дедуплікація між двома Д-02: одна особа, дві посади, порожні графи доповнено з другого рядка', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const model = syntheticModel();
  const shared = data.people.filter(person => person.key === model.shared.key);
  assert.equal(shared.length, 1);
  const [person] = shared;
  assert.deepEqual(person.positionIds.map(id => data.positions.find(pos => pos.id === id).fileName), [SYNTHETIC_FILES.cmd, SYNTHETIC_FILES.nav]);
  assert.equal(person.fileName, SYNTHETIC_FILES.cmd, 'запис бере значення першої книги');
  assert.deepEqual(Object.keys(person.filledFrom).sort(), [...model.shared.filled].sort());
  const navPosition = data.positions.find(pos => pos.id === person.positionIds[1]);
  for (const field of model.shared.filled) {
    assert.deepEqual(person.filledFrom[field], { table: navPosition.table, fileName: SYNTHETIC_FILES.nav, sheet: 'БР', row: navPosition.row });
    assert.notEqual(person[field], null, field);
  }
  assert.deepEqual(data.links.multiPosition, [{ personId: person.id, positionIds: person.positionIds }]);
  const others = data.people.filter(item => item !== person);
  assert.ok(others.every(item => Object.keys(item.filledFrom).length === 0));
});

test('той самий ключ, різні дати народження — дві особи зі спільним ключем', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const { sameKey } = syntheticModel();
  const twins = data.people.filter(person => person.key === sameKey.key);
  assert.equal(twins.length, 2);
  assert.deepEqual(twins.map(person => person.birthDate).sort(), [...sameKey.births].sort());
  assert.notEqual(twins[0].id, twins[1].id);
  assert.ok(twins.every(person => person.id.startsWith(`${sameKey.key}|`)), 'ідентифікатор — ключ і дата');
  assert.deepEqual(data.links.ambiguousPeople, []);
});

test('рядок із номером «N/M» — посада й особа на місці', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const model = syntheticModel();
  const truth = model.positions.find(pos => pos.nm);
  const nm = data.positions.filter(pos => /^\d+\/\d+$/u.test(pos.number ?? ''));
  assert.equal(nm.length, 1);
  assert.equal(nm[0].fileName, truth.fileName);
  assert.equal(nm[0].title, truth.title);
  assert.equal(personOf(data, nm[0].personId).key, truth.personKey);
});

test('Ф-21: кілька записів на особу, зв’язок за ПІБ і за ініціалами з датою, розбіжності', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const model = syntheticModel();
  assert.equal(data.f21.length, model.f21.length);
  const keyOf = record => `${record.name}|${record.sheet}`;
  const truthByKey = new Map(model.f21.map(record => [keyOf(record), record]));
  assert.equal(truthByKey.size, model.f21.length);
  for (const record of data.f21) {
    const truth = truthByKey.get(keyOf(record));
    assert.ok(truth, keyOf(record));
    const where = keyOf(record);
    assert.equal(record.match, truth.match, `${where}: вид зв’язку`);
    assert.equal(record.personId ? personOf(data, record.personId).key : null, truth.personKey, `${where}: особа`);
    for (const field of ['birthDate', 'subunit', 'rank', 'hoursTotal', 'hoursYear', 'klass', 'klassMonth', 'planFlights', 'planHours']) {
      assert.deepEqual(record[field], truth[field], `${where}: ${field}`);
    }
    assert.deepEqual(record.meteo, truth.meteo, `${where}: метеоумови`);
    assert.deepEqual(record.meteoMonths, truth.meteoMonths, `${where}: місяці`);
    assert.deepEqual(Object.keys(record.meteo), [...SYNTHETIC_MARK_KEYS]);
  }
  const variant = data.f21.find(record => record.name === model.variant.name);
  assert.equal(variant.match, 'birth');
  assert.equal(personOf(data, variant.personId).key, model.variant.personKey);
  const dual = data.people.find(person => person.key === model.dual.personKey);
  assert.equal(dual.f21Ids.length, 2, 'особа на двох аркушах Ф-21');
  assert.deepEqual(data.links.multiRecord, [{ personId: dual.id, recordIds: dual.f21Ids }]);
  assert.equal(new Set(dual.f21Ids.map(id => data.f21.find(record => record.id === id).sheet)).size, 2);
  const unmatched = data.f21.filter(record => !record.personId);
  assert.equal(unmatched.length, 1);
  assert.deepEqual(data.links.unmatched, unmatched.map(record => record.id));
  assert.equal(unmatched[0].subunit, model.f21.find(record => !record.personKey).subunit, 'підрозділ більшості аркуша');
  assert.deepEqual(data.links.ambiguous, []);
  assert.deepEqual(data.links.linked, [...new Set(data.f21.map(record => record.personId).filter(Boolean))]);
  assert.equal(data.links.linked.length, new Set(model.f21.map(record => record.personKey).filter(Boolean)).size);
  assert.deepEqual(
    data.links.conflicts.map(item => [personOf(data, item.personId).key, item.kind, item.left, item.right]).sort(),
    model.conflicts.map(item => [item.personKey, item.kind, item.left, item.right]).sort(),
  );
  for (const conflict of data.links.conflicts) {
    const record = data.f21.find(item => item.id === conflict.recordId);
    assert.equal(record.personId, conflict.personId);
  }
  assert.deepEqual(data.links.conflicts.map(item => item.field).sort(), ['Військове звання', 'Загальний наліт', `Наліт за ${SYNTHETIC_YEARS.year}`].sort());
  for (const person of data.people.filter(item => item.inF21)) {
    const first = data.f21.find(record => record.id === person.f21Ids[0]);
    assert.deepEqual(person.plan, { hours: first.planHours, flights: first.planFlights });
    assert.deepEqual(person.meteo, first.meteo);
  }
});

test('пальне: місяці з назв аркушів, баланс сходиться, частини й аеродроми як у книзі', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const model = syntheticModel();
  assert.equal(data.fuelMode, 'monthly');
  assert.equal(data.fuel.length, model.fuel.length);
  assert.deepEqual(data.unitCodes, [...SYNTHETIC_UNIT_CODES]);
  assert.deepEqual(data.locations, [...SYNTHETIC_LOCATIONS]);
  for (const truth of model.fuel) {
    const row = data.fuel.find(item => item.month === truth.month && item.unitCode === truth.unitCode && item.location === truth.location);
    assert.ok(row, `${truth.unitCode} ${truth.month}`);
    assert.equal(row.date, truth.date, 'дата звіту — останній день місяця з назви аркуша');
    assert.equal(row.period, truth.month);
    for (const field of ['received', 'used', 'left', 'avgHours', 'totalHours']) close(row[field], truth[field], `${truth.month} ${field}`);
  }
  const pairs = [...new Set(data.fuel.map(row => `${row.unitCode}|${row.location}`))];
  for (const pair of pairs) {
    const rows = data.fuel.filter(row => `${row.unitCode}|${row.location}` === pair).sort((a, b) => a.month.localeCompare(b.month));
    for (let index = 1; index < rows.length; index += 1) {
      close(rows[index - 1].left + rows[index].received - rows[index].used, rows[index].left, `баланс ${pair} ${rows[index].month}`);
    }
  }
  assert.ok(!data.gaps.some(gap => gap.id === 'fuel-dynamics'));
});

test('журнал: за зростанням часу, лише книги .xlsx із записами, ключі — особи теки', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  assert.equal(data.journal.length, syntheticJournal().length);
  const times = data.journal.map(entry => entry.time);
  assert.deepEqual(times, [...times].sort());
  const names = new Set(data.people.map(person => person.name));
  for (const entry of data.journal) {
    assert.ok(entry.time >= '2026-10-01T00:00' && entry.time <= `${TODAY}T23:59`, entry.time);
    assert.equal(entry.date, entry.time.slice(0, 10));
    assert.ok(entry.cells >= 1 && entry.cells === entry.refs.length);
    assert.equal(entry.table, tableKey(entry.fileName, entry.sheet));
    if (entry.fileName === SYNTHETIC_FILES.nav) assert.ok(names.has(entry.key), `журнал: ${entry.key}`);
    else assert.equal(entry.fileName, SYNTHETIC_FILES.pmm);
  }
});

test('весь доступний період: від найранішої до найпізнішої дати даних у вікні навколо сьогодні', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const dates = [
    ...data.fuel.map(row => row.date), ...data.journal.map(entry => entry.date),
    ...data.people.flatMap(person => [person.parachute === 'звільн' ? null : person.parachute, person.leave?.start, person.llkDue, person.pmoDue]),
  ].filter(Boolean).sort();
  assert.deepEqual(data.range, { from: dates[0], to: dates[dates.length - 1], outside: 0 });
  assert.ok(data.range.from >= addMonths(TODAY, -36) && data.range.to <= addMonths(TODAY, 24));
});

test('графи: справжні підписи без грифа, особисті без значень, телефонів немає', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const labels = file => data.columns.filter(column => column.fileName === file).map(column => column.label);
  for (const file of [SYNTHETIC_FILES.cmd, SYNTHETIC_FILES.nav]) {
    for (const label of ['№ з/п', 'Посада (згідно штату)', 'Дата призначення на посаду', 'Військове звання', 'П.І.Б.', 'Дата народження',
      'Освіта, рік випуску', 'Клас', 'Загальний наліт', `Наліт за ${SYNTHETIC_YEARS.prev}`, `Наліт за ${SYNTHETIC_YEARS.year}`, 'Наліт по типах',
      'Підготовка до БД / день / пму', 'Підготовка до БД / ніч / мін', 'Підготовка в якості інструктора / день / пму', 'Стрибки з парашутом',
      'ЛЛК', 'Відпустка', 'Сімейний стан', 'Забезп. житлом', 'Вислуга / календ.', 'Знання іноземної мови', 'Примітка']) {
      assert.ok(labels(file).includes(label), `${file}: ${label}`);
    }
    assert.ok(!labels(file).includes('Телефони'), 'графу телефонів відкинуто');
  }
  for (const label of ['Прізвище та ініціали', 'Тип літака', 'Класність льотного складу / 1 клас', 'Рівень підготовки за метеоумовами / День / ПМУ',
    `Заплановано на ${SYNTHETIC_YEARS.year} рік / польотів`, `Заплановано на ${SYNTHETIC_YEARS.year} рік / наліт`]) {
    assert.ok(labels(SYNTHETIC_FILES.f21).includes(label), `Ф-21: ${label}`);
  }
  assert.deepEqual([...new Set(labels(SYNTHETIC_FILES.pmm))], ['Військова частина', 'Дислокація', 'Пальне / Отримано, т', 'Пальне / Використано, т',
    'Пальне / Залишок, т', 'Наліт / Середній наліт на 1 члена екіпажу', 'Наліт / Загальний наліт за в/ч']);
  assert.ok(data.columns.every(column => column.role !== 'phone'));
  assert.deepEqual([...new Set(data.columns.filter(column => column.personal).map(column => column.label))].sort(), ['Забезп. житлом', 'Сімейний стан']);
  assert.ok(data.columns.filter(column => column.label === 'Примітка').every(column => column.roleState === 'unknown' && column.role === null));
  assert.ok(data.columns.filter(column => column.label === 'Знання іноземної мови').every(column => column.roleState === 'proposed'));
  assert.ok(data.columns.filter(column => /^Класність льотного складу/u.test(column.label)).every(column => column.roleState === 'ambiguous'));
  assert.ok(data.columns.filter(column => column.label === 'Військова частина').every(column => column.role === 'unitCode'));
  assert.equal(new Set(data.columns.map(column => column.id)).size, data.columns.length);
  data.columns.forEach(column => assert.ok(['text', 'number', 'date', 'mark'].includes(column.type), column.id));

  const json = JSON.stringify(data);
  for (const value of PERSONAL_VALUES) assert.ok(!json.includes(value), `особисте значення «${value}» не потрапляє в набір`);
  assert.ok(!json.includes(PHONE_PREFIX), 'значень телефонів немає');
  assert.ok(!/ДСК|службового користування/iu.test(json), 'грифа немає ніде');
});

test('жодних сторонніх прізвищ: особи й записи Ф-21 — лише з вигаданих списків', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  const allowed = new Set([...SYNTHETIC_SURNAMES, ...BOOK_SURNAMES].map(name => name.toLocaleUpperCase('uk')));
  data.people.forEach(person => assert.ok(allowed.has(person.surname.toLocaleUpperCase('uk')), person.surname));
  data.f21.forEach(record => assert.ok(allowed.has(record.name.split(' ')[0]), record.name));
  assert.deepEqual([...new Set(data.people.map(person => person.surname))].sort(), [...SYNTHETIC_SURNAMES].sort(), 'кожне прізвище зі списку використано');
});

test('файли й таблиці: стан, вид форми, заголовок аркуша без грифа', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  assert.deepEqual(data.files.map(file => [file.name, file.kind, file.format, file.state, file.records, file.vacant]), [
    [SYNTHETIC_FILES.cmd, 'xlsx', 'Excel', FILE_STATES.writable, 30, 3],
    [SYNTHETIC_FILES.nav, 'xlsx', 'Excel', FILE_STATES.writable, 32, 5],
    [SYNTHETIC_FILES.f21, 'xlsx', 'Excel', FILE_STATES.writable, 17, 1],
    [SYNTHETIC_FILES.pmm, 'xlsx', 'Excel', FILE_STATES.writable, 24, 0],
  ]);
  const nav = data.tables.find(table => table.fileName === SYNTHETIC_FILES.nav);
  assert.equal(nav.title, 'Бойовий розрахунок штурманів і помічників (синтетичний)', 'гриф із заголовка прибрано');
  assert.deepEqual(nav.structure.map(item => item.role), ['unit', 'crewRole']);
  const fuel = data.tables.filter(table => table.kind === 'fuel');
  assert.equal(fuel.length, 6);
  fuel.forEach(table => assert.deepEqual(table.structure.map(item => item.role), ['reportDate']));
  assert.deepEqual(data.tables.filter(table => table.kind === 'training').map(table => table.short), ['Управління', '1 ае', '2 ае', 'Верт. ланка']);
  for (const file of data.files) assert.deepEqual(file.tables, data.tables.filter(table => table.fileName === file.name).map(table => table.id));
  assert.equal(data.gaps.find(gap => gap.id === 'gkp').text, GKP_MISSING_REASON);
  assert.equal(data.gaps.find(gap => gap.id === 'leave-calendar').text, GAP_TEXTS.leave);
});

test('Excel 97–2003 і Word 97–2003: стани, підказки й причина для ГКП (ERRATA E1/E2)', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const reason = 'Excel 97–2003: лише перегляд';
  const cmdXls = SYNTHETIC_FILES.cmd.replace(/\.xlsx$/u, '.xls');
  const f21Xls = SYNTHETIC_FILES.f21.replace(/\.xlsx$/u, '.xls');
  let legacy = asLegacy(output, SYNTHETIC_FILES.cmd, cmdXls, reason);
  legacy = asLegacy(legacy, SYNTHETIC_FILES.f21, f21Xls, reason);
  const gkp = 'Таблиця комісування ГКП.doc';
  const note = 'Пам’ятка.docx';
  legacy.files = [...legacy.files,
    { name: gkp, size: 1, modified: '2026-12-01T08:00:00Z', format: 'doc', writable: false, readOnlyReason: 'Word 97–2003' },
    { name: note, size: 1, modified: '2026-12-01T08:00:00Z', format: 'docx', writable: false, readOnlyReason: null }];
  const data = build(legacy);
  assert.deepEqual(data.files.map(file => [file.name, file.format, file.state, file.tile, file.hint]), [
    [cmdXls, 'Excel 97–2003', FILE_STATES.viewOnly, null, XLS_HINT],
    [SYNTHETIC_FILES.nav, 'Excel', FILE_STATES.writable, null, null],
    [f21Xls, 'Excel 97–2003', FILE_STATES.viewOnly, null, XLS_HINT],
    [SYNTHETIC_FILES.pmm, 'Excel', FILE_STATES.writable, null, null],
    [note, 'Word', FILE_STATES.docx, FILE_TILES.docx, null],
    [gkp, 'Word 97–2003', FILE_STATES.doc97, FILE_TILES.doc97, null],
  ]);
  assert.equal(FILE_STATES.viewOnly, 'Лише перегляд');
  assert.equal(FILE_STATES.doc97, 'Word 97–2003 не читається');
  assert.equal(FILE_TILES.doc97, 'Перегляд в EasyDoc');
  assert.equal(FILE_TILES.docx, 'Знімок за датою');
  assert.equal(XLS_HINT, 'Excel 97–2003 (.xls): EasyWAR може лише показати файл. Щоб вносити дані, збережіть його як «Книга Excel (.xlsx)» у цій самій теці.');
  const gap = data.gaps.find(item => item.id === 'gkp');
  assert.equal(gap.text, gkpReason(gkp));
  assert.equal(gap.text, 'Таблиця «Таблиця комісування ГКП.doc» — документ Word 97–2003. Форм із таких файлів EasyWAR зараз не читає: файл лише відкривається в EasyDoc. Збережіть таблицю як книгу Excel (.xlsx) — тоді ці модулі можна буде побудувати.');
  assert.equal(data.files.find(file => file.name === gkp).records, 0);
  assert.equal(data.people.length, build(output).people.length, 'дані з .xls читаються так само');
  assert.equal(data.f21.length, build(output).f21.length);
});

test('0 книг Ф-21 і 0 книг ПММ: особи ті самі, Ф-21 і пального немає', async (t) => {
  const output = await readFolder(t, { training: 0, fuel: 0 });
  if (!output) return;
  const data = build(output, { journal: syntheticJournal().filter(entry => entry.fileName !== SYNTHETIC_FILES.pmm) });
  const model = syntheticModel({ training: 0, fuel: 0 });
  assert.equal(data.people.length, model.people.length);
  assert.deepEqual(data.f21, []);
  assert.ok(data.people.every(person => !person.inF21 && person.plan === null && person.meteo === null));
  assert.deepEqual(data.links.linked, []);
  assert.deepEqual(data.links.conflicts, []);
  assert.deepEqual(data.fuel, []);
  assert.equal(data.fuelMode, 'none');
  assert.deepEqual(data.unitCodes, []);
  assert.ok(!data.gaps.some(gap => gap.id.startsWith('fuel')));
  assert.equal(data.positions.length, 62);
});

test('2 книги Ф-21 і 2 книги ПММ: ті самі записи Ф-21, річний підсумок — період із заголовка', async (t) => {
  const two = await readFolder(t, { training: 2, fuel: 2 });
  if (!two) return;
  const one = await readFolder(t);
  const data = build(two);
  const base = build(one);
  const strip = record => ({ ...record, id: null, table: null, fileName: null, row: null });
  assert.deepEqual(data.f21.map(strip).map(record => `${record.name}|${record.sheet}|${record.match}`).sort(),
    base.f21.map(strip).map(record => `${record.name}|${record.sheet}|${record.match}`).sort());
  assert.ok(data.f21.filter(record => record.sheet === 'Верт. ланка').every(record => record.fileName === SYNTHETIC_FILES.f21Second));
  assert.equal(data.links.conflicts.length, 3);
  assert.deepEqual(data.people.map(person => person.id), base.people.map(person => person.id));
  const model = syntheticModel({ training: 2, fuel: 2 });
  assert.equal(data.fuel.length, model.fuel.length);
  assert.equal(data.fuelMode, 'mixed');
  const year = data.fuel.filter(row => row.fileName === SYNTHETIC_FILES.pmmYear);
  assert.equal(year.length, 4);
  for (const row of year) {
    assert.equal(row.date, null);
    assert.equal(row.month, null);
    assert.equal(row.period, String(SYNTHETIC_YEARS.year), 'рік — з рядка заголовка аркуша');
    const truth = model.fuel.find(item => item.period && item.unitCode === row.unitCode && item.location === row.location);
    for (const field of ['received', 'used', 'left', 'avgHours', 'totalHours']) close(row[field], truth[field], `${row.key} ${field}`);
  }
  const yearTable = data.tables.find(table => table.fileName === SYNTHETIC_FILES.pmmYear);
  assert.deepEqual(yearTable.structure.map(item => item.role), ['reportPeriod']);
  assert.ok(!data.gaps.some(gap => gap.id === 'fuel-dynamics'), 'місячна книга є — динаміку можна побудувати');
});

test('лише річний підсумок ПММ: режим «знімок» і прогалина «Пальне за місяцями»', async (t) => {
  const two = await readFolder(t, { training: 2, fuel: 2 });
  if (!two) return;
  const only = name => name !== SYNTHETIC_FILES.pmm;
  const output = {
    ...two,
    files: two.files.filter(file => only(file.name)),
    books: two.books.filter(book => only(book.fileName)),
    views: two.views.filter(view => only(view.fileName)),
    extras: two.extras.filter(item => only(item.fileName)),
  };
  const data = build(output, { journal: [] });
  assert.equal(data.fuelMode, 'snapshot');
  assert.equal(data.fuel.length, 4);
  assert.deepEqual(data.gaps.find(gap => gap.id === 'fuel-dynamics'), {
    id: 'fuel-dynamics', modules: ['fuel-dynamics'], text: 'у книзі ПММ лише річний підсумок, без місяців',
  });
});

/* ======================================================= малі записи у формі відповіді читача */

const field = (id, label, extra = {}) => ({ id, column: 1, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true, ...extra });
const ROSTER_FIELDS = [
  field('A', '№ з/п', { kind: 'number' }), field('B', 'Посада'), field('D', 'Військове звання'),
  field('E', 'П.І.Б.', { key: true }), field('F', 'Дата народження', { kind: 'date' }),
];
const TRAINING_FIELDS = [field('B', 'Військове звання'), field('C', 'Прізвище та ініціали', { key: true }), field('D', 'Дата народження')];
const record = (row, key, section, values, vacant = false) => ({ row, rows: 1, key, section, vacant, values: { E: key, ...values } });
const view = (fileName, sheet, kind, fields, records) => ({
  fileName, digest: 'синтетичний', writable: true, readOnlyReason: null,
  layout: { sheet, kind, kindLabel: kind === 'roster' ? 'Бойовий розрахунок' : 'Рівень підготовки', headerFirstRow: 2, headerLastRow: 3, fields, records, notes: [] },
});
const raw = views => ({ files: [], books: [], views, extras: [], errors: [] });

test('правило «та сама назва»: категорія, що є підрозділом в іншій книзі, — цей підрозділ', () => {
  const a = view('А.xlsx', 'БР', 'roster', ROSTER_FIELDS, [
    record(5, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Командування'], { B: 'Ком. ланки', F: '01.02.1990' }),
    record(6, 'Пробний Петро Іванович', ['Тренувальна група', 'Екіпажі'], { B: 'Командир екіпажу', F: '02.03.1991' }),
  ]);
  const b = view('Б.xlsx', 'БР', 'roster', ROSTER_FIELDS, [
    record(5, 'Зразковий Олег Петрович', ['Тренувальна група', 'Навчальна ланка'], { B: 'Штурман', F: '03.04.1992' }),
    record(6, 'Умовний Андрій Іванович', ['Тренувальна група', 'Штурмани'], { B: 'Штурман', F: '04.05.1993' }),
  ]);
  const data = buildDataset(raw([a, b]), { today: TODAY });
  const placed = data.positions.map(pos => [pos.fileName, pos.subunit, pos.crewRole]);
  assert.deepEqual(placed, [
    ['А.xlsx', 'Навчальна ланка', 'Командування'],
    ['А.xlsx', 'Тренувальна група', 'Екіпажі'],
    ['Б.xlsx', 'Навчальна ланка', null],
    ['Б.xlsx', 'Тренувальна група', 'Штурмани'],
  ]);
  assert.deepEqual(data.subunits.map(item => [item.name, item.positions]), [['Навчальна ланка', 2], ['Тренувальна група', 2]]);
});

test('підрозділ більшості аркуша; таблиця з одним рівнем розділів — розділ є підрозділом; графа «Підрозділ» переважає', () => {
  const twoLevels = view('А.xlsx', 'БР', 'roster', ROSTER_FIELDS, [
    record(4, 'Тестенко Іван Петрович', ['Командування'], { F: '01.02.1990' }),
    record(6, 'Пробний Петро Іванович', ['Навчальна ланка', 'Екіпажі'], { F: '02.03.1991' }),
    record(7, 'Зразковий Олег Петрович', ['Навчальна ланка', 'Штурмани'], { F: '03.04.1992' }),
  ]);
  const oneLevel = view('Б.xlsx', 'БР', 'roster', ROSTER_FIELDS, [
    record(4, 'Умовний Андрій Іванович', ['Тренувальна група'], { F: '04.05.1993' }),
    record(5, 'Макетенко Сергій Олегович', [], { F: '05.06.1994' }),
  ]);
  const withColumn = view('В.xlsx', 'БР', 'roster', [...ROSTER_FIELDS, field('G', 'Підрозділ')], [
    record(4, 'Шаблонний Тарас Іванович', ['Навчальна ланка', 'Екіпажі'], { F: '06.07.1995', G: 'Тренувальна група' }),
  ]);
  const data = buildDataset(raw([twoLevels, oneLevel, withColumn]), { today: TODAY });
  assert.deepEqual(data.positions.map(pos => [pos.row, pos.subunit, pos.crewRole]), [
    [4, 'Навчальна ланка', 'Командування'], [6, 'Навчальна ланка', 'Екіпажі'], [7, 'Навчальна ланка', 'Штурмани'],
    [4, 'Тренувальна група', null], [5, 'Тренувальна група', null],
    [4, 'Тренувальна група', 'Екіпажі'],
  ]);
});

test('Ф-21: неоднозначний збіг не зв’язується; без дати — лише за ПІБ; аркуш називає підрозділ', () => {
  const roster = view('А.xlsx', 'БР', 'roster', ROSTER_FIELDS.filter(item => item.id !== 'F'), [
    record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], {}),
    record(5, 'Тестенко Ігор Павлович', ['Навчальна ланка', 'Екіпажі'], {}),
    record(6, 'Пробний Олег Іванович', ['Тренувальна група', 'Екіпажі'], {}),
  ]);
  const training = view('Ф.xlsx', 'Тренувальна група', 'training', TRAINING_FIELDS, [
    { row: 5, rows: 1, key: 'ТЕСТЕНКО І.П.', section: [], vacant: false, values: { C: 'ТЕСТЕНКО І.П.' } },
    { row: 6, rows: 1, key: 'ВИГАДАНИЙ О.І.', section: [], vacant: false, values: { C: 'ВИГАДАНИЙ О.І.', D: '01.01.1990' } },
    { row: 7, rows: 1, key: 'вакант', section: [], vacant: true, values: { C: 'вакант' } },
  ]);
  const data = buildDataset(raw([roster, training]), { today: TODAY });
  assert.equal(data.people.length, 3, 'тезки з різними іменами — різні особи');
  assert.equal(data.f21.length, 2, 'вакантний рядок Ф-21 — не запис і не посада');
  const [same, other] = data.f21;
  assert.equal(same.personId, null);
  assert.equal(same.match, null);
  assert.deepEqual(data.links.ambiguous, [{ recordId: same.id, candidates: data.people.filter(person => person.key === 'тестенко і п').map(person => person.id) }]);
  assert.equal(other.personId, null, 'інше прізвище й немає дати в Д-02 — без зв’язку');
  assert.ok(data.f21.every(item => item.subunit === 'Тренувальна група'), 'без зв’язаних записів — підрозділ за назвою аркуша');
  assert.equal(data.positions.length, 3);
});

test('ПММ: рядок з отриманим без використаного й залишку — прогалина «Отримано й використано»; одна частина — номер підрозділів', () => {
  const fuelFields = [
    field('B', 'Військова частина', { key: true }), field('C', 'Дислокація', { key: true }), field('D', 'Отримано, т', { kind: 'number' }),
    field('E', 'Використано, т', { kind: 'number' }), field('F', 'Залишок, т', { kind: 'number' }),
  ];
  const fuel = {
    ...view('П.xlsx', 'Червень 2026', 'fuel', fuelFields, [
      { row: 7, rows: 1, key: 'А0001 — Аеродром Північний', section: [], vacant: false, values: { B: 'А0001', C: 'Аеродром Північний', D: '10', E: '4', F: '6' } },
      { row: 8, rows: 1, key: 'А0001 — Аеродром Східний', section: [], vacant: false, values: { B: 'А0001', C: 'Аеродром Східний', D: '5', E: '-', F: '' } },
    ]),
  };
  const roster = view('А.xlsx', 'БР', 'roster', ROSTER_FIELDS, [record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { F: '01.02.1990' })]);
  const data = buildDataset(raw([roster, fuel]), { today: TODAY });
  assert.equal(data.fuel[1].used, null, '«-» — null, не 0');
  const gap = data.gaps.find(item => item.id === 'fuel-flow');
  assert.deepEqual(gap.rows, [data.fuel[1].id]);
  assert.match(gap.text, /А0001 — Аеродром Східний/u);
  assert.equal(data.subunits[0].unitCode, 'А0001');
  const mapped = buildDataset(raw([roster, fuel]), { today: TODAY, decisions: { unitCodes: { 'навчальна ланка': 'А0002' } } });
  assert.equal(mapped.subunits[0].unitCode, 'А0002', 'карта зв’язку переважає');
});

test('рішення користувача: відхилена роль не читається; неможлива дата — null і проблема', () => {
  const roster = view('А.xlsx', 'БР', 'roster', [...ROSTER_FIELDS, field('G', 'ЛЛК', { kind: 'date' })], [
    record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { D: 'к-н', F: '01.02.1990', G: '29.02.26' }),
  ]);
  const plain = buildDataset(raw([roster]), { today: TODAY });
  assert.equal(plain.people[0].rank, 'к-н');
  assert.equal(plain.people[0].llk, null, 'неможливу дату не «підправлено»');
  assert.deepEqual(plain.problems.map(item => [item.label, item.problem]), [['ЛЛК', 'impossible']]);
  const rankColumn = plain.columns.find(column => column.label === 'Військове звання');
  const decided = buildDataset(raw([roster]), { today: TODAY, decisions: { roles: { [rankColumn.id]: 'rejected' } } });
  assert.equal(decided.columns.find(column => column.id === rankColumn.id).roleState, 'rejected');
  assert.equal(decided.people[0].rank, null);
});

test('період: дати поза вікном не розширюють його; журнал — за зростанням, зіпсовані записи пропущено', () => {
  const roster = view('А.xlsx', 'БР', 'roster', [...ROSTER_FIELDS, field('G', 'Стрибки з парашутом')], [
    record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { F: '01.02.1990', G: '10.10.2001' }),
    record(5, 'Пробний Петро Іванович', ['Навчальна ланка', 'Екіпажі'], { F: '02.03.1991', G: '05.11.2026' }),
  ]);
  const journal = [
    { id: 3, fileName: 'А.xlsx', sheet: 'БР', recordKey: 'Пробний Петро Іванович', cells: '["G5"]', writtenAt: '2026-12-02T10:00:00Z' },
    { id: 2, fileName: 'А.xlsx', sheet: 'БР', recordKey: 'Тестенко Іван Петрович', cells: 'не json', writtenAt: '2026-11-30T09:00:00Z' },
    { id: 1, fileName: 'А.xlsx', sheet: 'БР', recordKey: 'x', cells: '[]', writtenAt: null },
  ];
  const data = buildDataset({ ...raw([roster]), journal }, { today: TODAY });
  assert.deepEqual(data.range, { from: '2026-11-05', to: '2026-12-02', outside: 1 });
  assert.deepEqual(data.journal.map(entry => [entry.id, entry.cells]), [['w2', 0], ['w3', 1]]);
  const empty = buildDataset(raw([]), { today: TODAY });
  assert.deepEqual(empty.range, { from: TODAY, to: TODAY, outside: 0 });
  assert.deepEqual(empty.people, []);
  assert.equal(empty.gaps.find(gap => gap.id === 'gkp').text, GKP_MISSING_REASON);
});

test('«сьогодні» обов’язкове; допоміжні: місяць із назви аркуша, скорочення підрозділу', () => {
  assert.throws(() => buildDataset(raw([])), /сьогодні/u);
  assert.throws(() => buildDataset(raw([]), { today: '07.12.2026' }), /рррр-мм-дд/u);
  assert.equal(monthOfText('Червень 2026'), '2026-06');
  assert.equal(monthOfText('Стан за листопада 2026 року'), '2026-11');
  assert.equal(monthOfText('06.2026'), '2026-06');
  assert.equal(monthOfText('Лист1'), null);
  assert.deepEqual(subunitShort('1 авіаційна ескадрилья'), { short: '1 ае', tiny: '1 ае' });
  assert.deepEqual(subunitShort('Вертолітна ланка'), { short: 'Верт. ланка', tiny: 'Верт.' });
  assert.deepEqual(subunitShort('Управління'), { short: 'Управління', tiny: 'Упр.' });
});

test('чисте ядро набору даних і читання теки: без DOM, «зараз», сховищ і мережі', () => {
  const core = readFileSync(new URL('../src/workspace/easybase/easybase-data-core.js', import.meta.url), 'utf8');
  for (const banned of [/Date\.now\(/u, /new Date\(\)/u, /localStorage|sessionStorage|indexedDB/u, /\bfetch\(/u, /https?:\/\//u, /innerHTML|document\.|window\./u, /Math\.random/u]) {
    assert.doesNotMatch(core, banned, `easybase-data-core.js: ${banned}`);
  }
  // Ядро не вписує таблиць, дат і років: «сьогодні» — з аргументу, роки — з підписів «Наліт за <рік>».
  assert.doesNotMatch(core, /20[2-3]\d-\d\d-\d\d|'20[2-3]\d'|\b202[4-9]\b/u, 'жодної вписаної дати чи року');
  const load = readFileSync(new URL('../src/workspace/easybase/easybase-load.js', import.meta.url), 'utf8');
  for (const banned of [/localStorage|sessionStorage|indexedDB/u, /\bfetch\(/u, /https?:\/\//u, /innerHTML|document\.|window\./u, /\.write\(|copyForDate|journalAppend/u]) {
    assert.doesNotMatch(load, banned, `easybase-load.js: ${banned}`);
  }
});
