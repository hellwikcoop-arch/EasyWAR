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
import { MODULE_SHEET_FILES, moduleSheetViews } from './helpers/easybase-module-sheets.mjs';
import {
  FILE_STATES, FILE_TILES, GAP_TEXTS, GKP_MISSING_REASON, LINK_UNIT, RANGE_FUTURE_MONTHS, RANGE_GAP_DAYS, RANGE_PAST_MONTHS, XLS_HINT,
  buildDataset, gkpReason, monthOfText, subunitShort,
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
    'positions', 'people', 'f21', 'links', 'fuel', 'fuelMode', 'moduleRows', 'journal', 'range', 'gaps', 'problems']);
  assert.deepEqual(data.moduleRows, { gkp: [], flights: [], fuelNorms: [], fleet: [], checks: [] }, 'граф ГКП і доданих стовпців у синтетичній теці немає');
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
    // У синтетичній Д-02 у графі «Відпустка» лише дата: тривалості немає (days: null); порожня клітинка — null.
    assert.deepEqual(person.leave, truth.leaveStart ? { start: truth.leaveStart, days: null } : null, `${where}: відпустка — лише дата`);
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

test('весь доступний період: від найранішої до найпізнішої дати подій у вікні навколо сьогодні; строки ЛЛК і ПМО меж не задають', async (t) => {
  const output = await readFolder(t);
  if (!output) return;
  const data = build(output);
  // Рішення власника «Обріж» (08.12.2026): строки ЛЛК + 12 міс. і ПМО — не події, тож у переліку дат їх більше немає
  // (раніше період сягав найпізнішого строку ЛЛК). У синтетичній теці відпустки без тривалості — кінців відпусток немає.
  const dates = [
    ...data.fuel.map(row => row.date), ...data.journal.map(entry => entry.date),
    ...data.people.flatMap(person => [person.parachute === 'звільн' ? null : person.parachute, person.leave?.start]),
  ].filter(Boolean).sort();
  assert.deepEqual(data.range, { from: dates[0], to: dates[dates.length - 1], outside: 0, outliers: [] });
  assert.deepEqual([RANGE_PAST_MONTHS, RANGE_FUTURE_MONTHS, RANGE_GAP_DAYS], [180, 36, 365], 'вікно плану: −15 років … +3 роки; відокремлена дата — понад рік від решти');
  assert.ok(data.range.from >= addMonths(TODAY, -180) && data.range.to <= addMonths(TODAY, 36));
  const lastDue = data.people.map(person => person.llkDue).filter(Boolean).sort().pop();
  assert.ok(lastDue > data.range.to, `найпізніший строк ЛЛК (${lastDue}) лежить за межею періоду (${data.range.to}) і не розширює її`);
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

test('ПММ: рядок з отриманим без використаного й залишку — прогалина «Отримано й використано»', () => {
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
  assert.deepEqual(data.problems, []);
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
  const outlier = { date: '2001-10-10', source: 'person', id: data.people[0].id, field: 'parachute', reason: 'window' };
  assert.deepEqual(data.range, { from: '2026-11-05', to: '2026-12-02', outside: 1, outliers: [outlier] });
  assert.deepEqual(data.journal.map(entry => [entry.id, entry.cells]), [['w2', 0], ['w3', 1]]);
  const empty = buildDataset(raw([]), { today: TODAY });
  assert.deepEqual(empty.range, { from: TODAY, to: TODAY, outside: 0, outliers: [] });
  assert.deepEqual(empty.people, []);
  assert.equal(empty.gaps.find(gap => gap.id === 'gkp').text, GKP_MISSING_REASON);
});

test('весь доступний період: вікно −15 років … +3 роки; дати поза ним названо (R13)', () => {
  const roster = view('А.xlsx', 'БР', 'roster', [...ROSTER_FIELDS, field('G', 'Стрибки з парашутом'), field('H', 'Відпустка')], [
    record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { F: '01.02.1990', G: '01.03.2012', H: '01.06.2011' }),
  ]);
  const journal = [
    { id: 1, fileName: 'А.xlsx', sheet: 'БР', recordKey: 'Тестенко Іван Петрович', cells: '["G4"]', writtenAt: '2022-03-01T08:00:00Z' },
    { id: 2, fileName: 'А.xlsx', sheet: 'БР', recordKey: 'Тестенко Іван Петрович', cells: '["G4"]', writtenAt: '2010-01-15T08:00:00Z' },
    { id: 3, fileName: 'А.xlsx', sheet: 'БР', recordKey: 'Тестенко Іван Петрович', cells: '["G4"]', writtenAt: '2030-02-01T08:00:00Z' },
  ];
  const data = buildDataset({ ...raw([roster]), journal }, { today: TODAY });
  const personId = data.people[0].id;
  assert.deepEqual(data.range, {
    from: '2012-03-01', to: '2022-03-01', outside: 3,
    outliers: [
      { date: '2010-01-15', source: 'journal', id: 'w2', field: 'time', reason: 'window' },
      { date: '2011-06-01', source: 'person', id: personId, field: 'leave', reason: 'window' },
      { date: '2030-02-01', source: 'journal', id: 'w3', field: 'time', reason: 'window' },
    ],
  });
});

/* --- «Весь доступний період»: строки й відокремлені дати (рішення власника «Обріж», 08.12.2026) --- */

const RANGE_FIELDS = [...ROSTER_FIELDS, field('G', 'Стрибки з парашутом'), field('H', 'Відпустка'), field('J', 'ЛЛК', { kind: 'date' })];
const rangeRoster = rows => view('А.xlsx', 'БР', 'roster', RANGE_FIELDS, rows.map(([name, values], index) =>
  record(4 + index, name, ['Навчальна ланка', 'Екіпажі'], { F: `0${index + 1}.02.1990`, ...values })));
const writes = dates => dates.map((date, index) => ({
  id: index + 1, fileName: 'А.xlsx', sheet: 'БР', recordKey: 'Тестенко Іван Петрович', cells: '["G4"]', writtenAt: `${date}T08:00:00Z`,
}));

test('весь доступний період: одна давня відпустка — «далеко від решти дат», строк ЛЛК меж не задає і не перелічується', () => {
  const roster = rangeRoster([
    ['Тестенко Іван Петрович', { G: '15.08.2023', H: '09.02.2016', J: '20.11.2026' }],
    ['Пробний Петро Іванович', { G: '10.05.2025', H: '01.07.2024', J: '01.03.2026' }],
    ['Зразковий Олег Петрович', { H: '01.03.2026' }],
  ]);
  const data = buildDataset({ ...raw([roster]), journal: writes(['2026-11-30', '2026-12-02', '2031-01-01']) }, { today: TODAY });
  const id = surname => data.people.find(person => person.surname === surname).id;
  assert.equal(data.people.find(person => person.surname === 'Тестенко').llkDue, '2027-11-20', 'строк ЛЛК є, але він не подія');
  assert.deepEqual(data.range, {
    from: '2023-08-15', to: '2026-12-02', outside: 2,
    outliers: [
      { date: '2016-02-09', source: 'person', id: id('Тестенко'), field: 'leave', reason: 'isolated' },
      { date: '2031-01-01', source: 'journal', id: 'w3', field: 'time', reason: 'window' },
    ],
  });
  assert.ok(data.range.outliers.every(item => !['llkDue', 'pmoDue', 'due'].includes(item.field)), 'строків у переліку немає');
});

const NAMES = ['Тестенко Іван Петрович', 'Пробний Петро Іванович', 'Зразковий Олег Петрович', 'Прикладенко Андрій Олегович',
  'Умовний Сергій Андрійович', 'Макетенко Микола Сергійович'];
const dmy = iso => iso.split('-').reverse().join('.');
const dayAfter = (iso, days) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
/** «Журнал польотів»: рядок на кожну дату — скільки завгодно дат подій (джерело 'flights'). */
const flightLog = dates => view('Журнал польотів.xlsx', 'Журнал', 'unknown',
  [field('A', '№ з/п'), field('B', 'П.І.Б.', { key: true }), field('C', 'Дата польоту'), field('D', 'Наліт за політ, год')],
  dates.map((iso, index) => ({ row: 4 + index, rows: 1, key: NAMES[0], section: [], vacant: false,
    values: { A: String(index + 1), B: NAMES[0], C: dmy(iso), D: '1' } })));
/** Польоти щомісяця з 10.01.2026 (останній — не пізніше за сьогодні, 07.12.2026). */
const monthly = count => Array.from({ length: count }, (_, index) => addMonths('2026-01-10', index));
const rangeOf = (views, journal = []) => buildDataset({ ...raw(views), journal }, { today: TODAY }).range;
const reasons = range => range.outliers.map(item => [item.date, item.field, item.reason]);

test('весь доступний період: менше 4 різних дат подій — відокремлених не шукаємо, хоч би записів і було більше', () => {
  const roster = rangeRoster([[NAMES[0], { H: '09.02.2016' }]]);
  const data = buildDataset({ ...raw([roster]), journal: writes(['2026-11-30', '2026-12-02']) }, { today: TODAY });
  assert.deepEqual(data.range, { from: '2016-02-09', to: '2026-12-02', outside: 0, outliers: [] });
  // Правка рецензії: пороги рахують різні календарні дати. Відпустка й три польоти одного дня — лише 2 дати, тож нічого
  // не відрізано (раніше період стискався до одного дня 30.11.2026, а відпустку позначало «далеко від решти дат»).
  const sameDay = buildDataset(raw([rangeRoster([[NAMES[0], { H: '01.02.2024' }]]), flightLog(['2026-11-30', '2026-11-30', '2026-11-30'])]), { today: TODAY });
  assert.equal(sameDay.moduleRows.flights.length, 3);
  assert.deepEqual(sameDay.range, { from: '2024-02-01', to: '2026-11-30', outside: 0, outliers: [] });
});

test('весь доступний період: з кожного кінця — до max(2, 1 %) відокремлених дат подій', () => {
  // Дві давні дати (кожна понад рік від наступної) і одна завчасна наприкінці (політ 2029 року, пізніше за сьогодні) —
  // усі три «далеко від решти дат»: дев'ять польотів 2026 року — щонайменше втричі більше, ніж відрізано.
  const roster = rangeRoster([[NAMES[0], { G: '01.03.2014', H: '09.02.2016' }]]);
  const many = rangeOf([roster, flightLog([...monthly(9), '2029-06-01'])]);
  assert.deepEqual([many.from, many.to], ['2026-01-10', '2026-09-10']);
  assert.deepEqual(reasons(many), [['2014-03-01', 'parachute', 'isolated'], ['2016-02-09', 'leave', 'isolated'], ['2029-06-01', 'date', 'isolated']]);
  // Відпустка з тривалістю — дві близькі дати (початок і кінець): відрізано обидві як одну групу.
  const pair = rangeOf([rangeRoster([[NAMES[0], { H: '09.02.2016, 21 діб' }]]), flightLog(monthly(6))]);
  assert.deepEqual(reasons(pair), [['2016-02-09', 'leave', 'isolated'], ['2016-02-29', 'leaveEnd', 'isolated']]);
  assert.deepEqual([pair.from, pair.to], ['2026-01-10', '2026-06-10']);
  // Три давні дати за 9 дат подій: з одного кінця можна відрізати лише дві — найраніші; третя лишається початком періоду.
  const three = rangeRoster([[NAMES[0], { G: '01.03.2012', H: '01.03.2014' }], [NAMES[1], { H: '01.03.2016' }]]);
  const capped = rangeOf([three, flightLog(monthly(6))]);
  assert.deepEqual(capped.outliers.map(item => item.date), ['2012-03-01', '2014-03-01']);
  assert.equal(capped.from, '2016-03-01');
  // 1 %: за 300 дат подій межа — 3 відокремлені дати з кінця, за 299 — 2.
  const daily = count => flightLog(Array.from({ length: count }, (_, index) => dayAfter('2026-01-01', index)));
  const share = count => rangeOf([three, daily(count)]);
  assert.deepEqual([share(297).from, share(297).outside], ['2026-01-01', 3], '300 дат подій: відрізано всі три давні');
  assert.deepEqual([share(296).from, share(296).outside], ['2016-03-01', 2], '299 дат подій: лише дві');
  // Лишається щонайменше 2 різні дати: 300 польотів одного дня й три давні дати — третю давню не відрізано.
  const oneDay = rangeOf([three, flightLog(Array.from({ length: 300 }, () => '2026-11-30'))]);
  assert.deepEqual([oneDay.from, oneDay.to, oneDay.outside], ['2016-03-01', '2026-11-30', 2]);
});

test('весь доступний період: мала група проти малої — не «далеко від решти»; лишається втричі більше дат, ніж відрізано', () => {
  // Правка рецензії: група з двох дат 2023 року проти двох (трьох) 2025 року — це половина (дві п'ятих) даних, а не
  // відокремлені дати; нічого не відрізано (раніше період починався з 01.06.2025).
  const jumps = dates => rangeRoster(dates.map((date, index) => [NAMES[index], { G: date }]));
  const twoTwo = rangeOf([jumps(['01.03.2023', '15.03.2023', '01.06.2025', '20.06.2025'])]);
  assert.deepEqual(twoTwo, { from: '2023-03-01', to: '2025-06-20', outside: 0, outliers: [] });
  const twoThree = rangeOf([jumps(['01.03.2023', '15.03.2023', '01.06.2025', '20.06.2025', '10.07.2025'])]);
  assert.deepEqual(twoThree, { from: '2023-03-01', to: '2025-07-10', outside: 0, outliers: [] });
  // Одна дата проти трьох — утричі більше: давню відрізано.
  const oneThree = rangeOf([jumps(['01.03.2021', '01.06.2025', '20.06.2025', '10.07.2025'])]);
  assert.deepEqual([oneThree.from, reasons(oneThree)], ['2025-06-01', [['2021-03-01', 'parachute', 'isolated']]]);
  // Чотири дати, усі за роки одна від одної: відрізано одну з початку — далі лишилося б менше ніж утричі більше.
  const sparse = rangeOf([rangeRoster([[NAMES[0], { G: '01.03.2012', H: '01.03.2014' }], [NAMES[1], { H: '01.03.2016' }]]), flightLog(['2022-05-01'])]);
  assert.deepEqual([sparse.from, sparse.to, sparse.outside], ['2014-03-01', '2022-05-01', 1]);
  // Відпустка до 366 діб: її кінець тримає початок у тій самій групі (365 днів між ними), без тривалості — початок відрізано.
  const long = rangeOf([rangeRoster([[NAMES[0], { H: '01.03.2025, 366 діб' }]]), flightLog(monthly(9).slice(3))]);
  assert.deepEqual(long, { from: '2025-03-01', to: '2026-09-10', outside: 0, outliers: [] });
  const bare = rangeOf([rangeRoster([[NAMES[0], { H: '01.03.2025' }]]), flightLog(monthly(9).slice(3))]);
  assert.deepEqual([bare.from, reasons(bare)], ['2026-04-10', [['2025-03-01', 'leave', 'isolated']]]);
});

test('весь доступний період: з кінця відрізано лише дати, пізніші за сьогодні; записи журналу змін — ніколи', () => {
  // Правка рецензії: п'ять стрибків 2024 року й два записи EasyWAR цього тижня — записи журналу (час запису, а не набрана
  // вручну дата) лишаються в періоді, тож він доходить до сьогодні (раніше їх відрізало як «далеко від решти дат»).
  const jumps = rangeRoster(NAMES.slice(0, 5).map((name, index) => [name, { G: ['01.03.2024', '10.04.2024', '20.05.2024', '01.06.2024', '10.07.2024'][index] }]));
  assert.deepEqual(rangeOf([jumps], writes(['2026-12-05', '2026-12-07'])), { from: '2024-03-01', to: '2026-12-07', outside: 0, outliers: [] });
  // Відпустка, що почалася цього місяця (не пізніше за сьогодні), — справжні останні дані, не «далеко від решти».
  const current = rangeRoster([...NAMES.slice(0, 5).map((name, index) => [name, { G: ['01.03.2024', '10.04.2024', '20.05.2024', '01.06.2024', '10.07.2024'][index] }]),
    [NAMES[5], { H: '01.12.2026' }]]);
  assert.deepEqual(rangeOf([current]), { from: '2024-03-01', to: '2026-12-01', outside: 0, outliers: [] });
  // Давній запис журналу на початку теж лишається.
  assert.deepEqual(rangeOf([flightLog(monthly(6))], writes(['2022-05-01'])), { from: '2022-05-01', to: '2026-06-10', outside: 0, outliers: [] });
});

test('дата народження з пробілом чи переносом — та сама дата для особи: інша дата — інша особа', () => {
  const book = (fileName, birth) => view(fileName, 'БР', 'roster', ROSTER_FIELDS, [
    record(4, 'Тестенко Іван Іванович', ['Навчальна ланка', 'Екіпажі'], { F: birth }),
  ]);
  for (const spaced of ['11.06. 1970', '11 .06.1970', '11.06.\n1970']) {
    const data = buildDataset(raw([book('А.xlsx', spaced), book('Б.xlsx', '05.03.1985')]), { today: TODAY });
    assert.deepEqual(data.people.map(person => [person.id, person.birthDate]),
      [['тестенко і і|1970-06-11', '1970-06-11'], ['тестенко і і|1985-03-05', '1985-03-05']], JSON.stringify(spaced));
  }
  const same = buildDataset(raw([book('А.xlsx', '11.06.\n1970'), book('Б.xlsx', '11.06.1970')]), { today: TODAY });
  assert.deepEqual(same.people.map(person => [person.id, person.positionIds.length]), [['тестенко і і|1970-06-11', 2]]);
});

test('Ф-21: за ПІБ, навіть коли дата народження інша (розбіжність окремо); тезок розрізняє дата; латинські ініціали', () => {
  const roster = view('А.xlsx', 'БР', 'roster', ROSTER_FIELDS, [
    record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { F: '01.02.1990' }),
    record(5, 'Пробний Петро Іванович', ['Навчальна ланка', 'Екіпажі'], { F: '02.03.1991' }),
    record(6, 'Зразковий Олег Петрович', ['Навчальна ланка', 'Екіпажі'], { F: '03.04.1992' }),
    record(7, 'Зразковий Остап Павлович', ['Навчальна ланка', 'Екіпажі'], { F: '04.05.1993' }),
    record(8, 'Умовний Андрій Іванович', ['Навчальна ланка', 'Екіпажі'], { F: '05.06.1994' }),
  ]);
  const row = (number, name, birth) => ({ row: number, rows: 1, key: name, section: [], vacant: false, values: { C: name, D: birth } });
  const training = view('Ф.xlsx', 'Навчальна ланка', 'training', TRAINING_FIELDS, [
    row(5, 'ТЕСТЕНКО І.П.', '01.02.1991'),
    row(6, 'ЗРАЗКОВИЙ О.П.', '04.05.1993'),
    row(7, 'ЗРАЗКОВИЙ О.П.', ''),
    row(8, 'ЗРАЗКОВИЙ О.П.', '01.01.1980'),
    row(9, 'УМОВНИЙ A.I.', '05.06.1994'),
    row(10, 'УМОВНИХ A.І.', '05.06.1994'),
    row(11, 'ПРОБНИЙ П.І.', '02.03.1991'),
  ]);
  const data = buildDataset(raw([roster, training]), { today: TODAY });
  const idOf = name => data.people.find(person => person.name === name).id;
  assert.deepEqual(data.f21.map(item => [item.row, item.match, item.personId]), [
    [5, 'name', idOf('Тестенко Іван Петрович')],
    [6, 'name', idOf('Зразковий Остап Павлович')],
    [7, null, null],
    [8, null, null],
    [9, 'name', idOf('Умовний Андрій Іванович')],
    [10, 'birth', idOf('Умовний Андрій Іванович')],
    [11, 'name', idOf('Пробний Петро Іванович')],
  ]);
  assert.deepEqual(data.links.birthMismatch, [
    { personId: idOf('Тестенко Іван Петрович'), recordId: data.f21[0].id, left: '1990-02-01', right: '1991-02-01' },
  ]);
  assert.deepEqual(data.links.conflicts, [], 'розбіжність дати — не конфлікт значень');
  const twins = [idOf('Зразковий Олег Петрович'), idOf('Зразковий Остап Павлович')];
  assert.deepEqual(data.links.ambiguous, [{ recordId: data.f21[2].id, candidates: twins }, { recordId: data.f21[3].id, candidates: twins }]);
  assert.deepEqual(data.links.unmatched, [data.f21[2].id, data.f21[3].id]);
});

test('номер частини: прийнятий зв’язок, та сама назва, «в/ч» у заголовку аркуша чи в посаді; інакше — немає', () => {
  const fuelFields = [field('B', 'Військова частина', { key: true }), field('C', 'Дислокація', { key: true }), field('D', 'Отримано, т', { kind: 'number' })];
  const fuel = view('П.xlsx', 'Червень 2026', 'fuel', fuelFields, ['А0001', 'А0002', 'А0003', 'Тренувальна група'].map((code, index) => ({
    row: 7 + index, rows: 1, key: code, section: [], vacant: false, values: { B: code, C: 'Аеродром Північний', D: '1' },
  })));
  const titled = view('А.xlsx', 'БР', 'roster', ROSTER_FIELDS, [
    record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { B: 'Командир ланки', F: '01.02.1990' }),
  ]);
  const plain = view('Б.xlsx', 'БР', 'roster', ROSTER_FIELDS, [
    record(4, 'Пробний Петро Іванович', ['Управління'], { B: 'Начальник штабу в\\ч А0002', F: '02.03.1991' }),
    record(5, 'Умовний Андрій Іванович', ['Тренувальна група'], { B: 'Штурман', F: '03.04.1992' }),
    record(6, 'Макетенко Сергій Олегович', ['Вертолітна ланка'], { B: 'Командир (в/ч А0001)', F: '04.05.1993' }),
    record(7, 'Шаблонний Тарас Іванович', ['Вертолітна ланка'], { B: 'Технік в.ч. А0003', F: '05.06.1994' }),
    record(8, 'Вигаданко Олег Петрович', ['Група керівництва польотами'], { B: 'Керівник польотів А0003', F: '06.07.1995' }),
  ]);
  const extras = [{ fileName: 'А.xlsx', sheet: 'БР', titleLines: [{ row: 1, cells: [{ text: 'Бойовий розрахунок' }, { text: 'військової частини А0001' }] }] }];
  const input = { ...raw([titled, plain, fuel]), extras };
  const codes = data => data.subunits.map(item => [item.name, item.unitCode, item.unitCodeSource, item.unitCodes, item.unitCodeCandidates]);
  const derived = [
    ['Навчальна ланка', 'А0001', 'title', ['А0001'], ['А0001']],
    ['Управління', 'А0002', 'text', ['А0002'], ['А0002']],
    ['Тренувальна група', 'Тренувальна група', 'name', ['Тренувальна група'], ['Тренувальна група']],
    ['Вертолітна ланка', null, null, [], ['А0001', 'А0003']],
    ['Група керівництва польотами', null, null, [], []],
  ];
  const data = buildDataset(input, { today: TODAY });
  assert.deepEqual(data.unitCodes, ['А0001', 'А0002', 'А0003', 'Тренувальна група']);
  assert.deepEqual(codes(data), derived, 'кілька різних номерів чи жодного доказу — номера немає');
  assert.deepEqual(data.links.unit, { id: LINK_UNIT, state: 'none' });

  const maps = { [LINK_UNIT]: { 'вертолітна ланка': ['А0003'], 'Група керівництва польотами': ['А0001', 'А0002'], 'навчальна ланка': [] } };
  const accepted = buildDataset(input, { today: TODAY, decisions: { links: { accepted: [LINK_UNIT], declined: [], maps } } });
  assert.deepEqual(codes(accepted), [
    ['Навчальна ланка', null, 'decision', [], ['А0001']],
    derived[1], derived[2],
    ['Вертолітна ланка', 'А0003', 'decision', ['А0003'], ['А0001', 'А0003']],
    ['Група керівництва польотами', 'А0001', 'decision', ['А0001', 'А0002'], []],
  ], 'карта прийнятого зв’язку переважає; порожній список — явне «не вказано», виведений номер не діє');
  assert.deepEqual(accepted.links.unit, { id: LINK_UNIT, state: 'accepted' });
  const declined = buildDataset(input, { today: TODAY, decisions: { links: { accepted: [], declined: [LINK_UNIT], maps } } });
  assert.deepEqual(codes(declined), derived, 'карта відхиленого зв’язку не читається');
  assert.deepEqual(declined.links.unit, { id: LINK_UNIT, state: 'declined' });
  assert.deepEqual(codes(buildDataset(input, { today: TODAY, decisions: { links: { maps } } })), derived, 'без рішення карта не читається');
  assert.deepEqual(codes(buildDataset(input, { today: TODAY, decisions: { unitCodes: { 'вертолітна ланка': 'А0003' } } })), derived, 'ключа unitCodes у документі теки немає');

  const single = view('П.xlsx', 'Червень 2026', 'fuel', fuelFields, [
    { row: 7, rows: 1, key: 'А0001', section: [], vacant: false, values: { B: 'А0001', C: 'Аеродром Північний', D: '1' } },
  ]);
  const quiet = buildDataset(raw([view('В.xlsx', 'БР', 'roster', ROSTER_FIELDS, [record(4, 'Тестенко Іван Петрович', ['Навчальна ланка'], { F: '01.02.1990' })]), single]), { today: TODAY });
  assert.equal(quiet.subunits[0].unitCode, null, 'єдиний номер у книзі ПММ мовчки не приписується');
});

test('ПММ: наліт кількох частин в одній клітинці розподілено за частиною й аеродромом', () => {
  const fields = [
    field('B', 'Військова частина', { key: true }), field('C', 'Дислокація', { key: true }), field('D', 'Отримано, т', { kind: 'number' }),
    field('G', 'Інформація про наліт членів екіпажу / Середній наліт на 1 члена екіпажу'),
    field('H', 'Інформація про наліт членів екіпажу / Загальний наліт за в/ч'),
  ];
  const row = (number, code, place, values) => ({ row: number, rows: 1, key: `${code} — ${place}`, section: [], vacant: false, values: { B: code, C: place, D: '1', ...values } });
  // Об'єднані клітинки: значення лише у верхньому рядку; середній записано по частинах, загальний — по аеродромах.
  const fuel = view('П.xlsx', 'Лист1', 'fuel', fields, [
    row(7, 'А0001', 'Аеродром Північний', { G: 'А0001 - 40:00/10:00', H: 'А0001 -12:30 , А0002-4:10' }),
    row(8, 'А0002', 'Аеродром Північний', { G: '', H: '' }),
    row(9, 'А0001', 'Аеродром Східний', { G: 'А0002 - 20:30/5:00', H: 'А0001 - 27:30, А0002 - 16:20' }),
    row(10, 'А0002', 'Аеродром Східний', {}),
    row(11, 'А0003', 'Аеродром Північний', { G: 'уточнюється', H: '6:15' }),
  ]);
  const data = buildDataset(raw([fuel]), { today: TODAY });
  const expected = [[12.5, 10], [4 + 10 / 60, 5], [27.5, 10], [16 + 20 / 60, 5], [6.25, null]];
  data.fuel.forEach((item, index) => {
    close(item.totalHours, expected[index][0], `рядок ${item.row}: загальний`);
    if (expected[index][1] == null) assert.equal(item.avgHours, null, `рядок ${item.row}: середній`);
    else close(item.avgHours, expected[index][1], `рядок ${item.row}: середній`);
  });
  assert.deepEqual(data.problems.map(item => [item.row, item.problem]), [[11, 'not-a-number']], '«не число» — лише для клітинки без частин');
});

test('метеоумови у Ф-21: порожні графи — даних немає (null), «0» — заповнено без допуску, «+» і місяць — допуск', () => {
  const METEO = [['F', 'День / ПМУ'], ['G', 'День / СМУ'], ['H', 'День / ВМП'], ['I', 'Ніч / ПМУ'], ['J', 'Ніч / СМУ'], ['K', 'Ніч / ВМП']];
  const meteo = cells => Object.fromEntries(METEO.map(([id], index) => [id, cells[index] ?? '']));
  const row = (number, key, birth, cells) => ({ row: number, rows: 1, key, section: [], vacant: false, values: { C: key, D: birth, ...meteo(cells) } });
  const training = view('Ф.xlsx', 'Навчальна ланка', 'training',
    [...TRAINING_FIELDS, ...METEO.map(([id, tail]) => field(id, `Рівень підготовки за метеоумовами / ${tail}`))], [
      row(5, 'ТЕСТЕНКО І.П.', '01.02.1990', ['+', 'IV']),
      row(6, 'ПРОБНИЙ П.І.', '02.03.1991', ['0', '0', '0', '0', '0', '0']),
      row(7, 'ЗРАЗКОВИЙ С.О.', '03.04.1992', []),
      row(8, 'МОДЕЛЬНИЙ А.В.', '04.05.1993', ['-', '–', '-', '', '', '']),
    ]);
  const data = buildDataset(raw([training]), { today: TODAY });
  const none = { dayPmu: false, daySmu: false, dayMin: false, nightPmu: false, nightSmu: false, nightMin: false };
  assert.deepEqual(data.f21.map(record => [record.meteo, record.meteoMonths]), [
    [{ ...none, dayPmu: true, daySmu: true }, { daySmu: 4 }],
    [none, {}],
    [null, null],
    [null, null],
  ], 'як «Інструктор» у Д-02: без жодної заповненої клітинки — null, а не «без допуску»');
});

test('відпустка: порожня клітинка чи «-» — даних немає (null), лише дата — без тривалості, дата з кількістю діб — обидва', () => {
  const fields = [...ROSTER_FIELDS, field('G', 'Відпустка')];
  const roster = cells => view('А.xlsx', 'БР', 'roster', fields, cells.map((cell, index) =>
    record(4 + index, ['Тестенко Іван Петрович', 'Пробний Петро Іванович', 'Зразковий Олег Петрович', 'Умовний Андрій Іванович', 'Макетенко Сергій Олегович'][index],
      ['Навчальна ланка', 'Екіпажі'], { F: `0${index + 1}.02.1990`, G: cell })));
  const data = buildDataset(raw([roster(['', '-', '01.07.2026', '01.07.2026, 20 діб', 'у відпустці'])]), { today: TODAY });
  assert.deepEqual(data.people.map(person => person.leave), [
    null, null, { start: '2026-07-01', days: null }, { start: '2026-07-01', days: 20 }, null,
  ], 'як у прототипі: без прочитаної дати — null, а не об’єкт із самих null');
  assert.deepEqual(data.problems.map(item => [item.row, item.label, item.problem]), [[8, 'Відпустка', 'not-a-date']], 'нечитана клітинка — у проблемах');
  assert.equal(data.gaps.find(gap => gap.id === 'leave-calendar')?.text, GAP_TEXTS.leave, 'у когось лише дата — прогалина');
  assert.deepEqual(data.range, { from: '2026-07-01', to: '2026-07-20', outside: 0, outliers: [] }, 'кінець відпустки — теж дата даних');
  // Порожні клітинки — не «лише дата»: прогалини «тривалості відпусток» немає; з тривалістю — теж немає.
  const empty = buildDataset(raw([roster(['', '-', '—'])]), { today: TODAY });
  assert.deepEqual(empty.people.map(person => person.leave), [null, null, null]);
  assert.equal(empty.gaps.some(gap => gap.id === 'leave-calendar'), false);
  const full = buildDataset(raw([roster(['01.07.2026, 20 діб', '', '10.08.2026 (14 днів)'])]), { today: TODAY });
  assert.deepEqual(full.people.map(person => person.leave), [{ start: '2026-07-01', days: 20 }, null, { start: '2026-08-10', days: 14 }]);
  assert.equal(full.gaps.some(gap => gap.id === 'leave-calendar'), false);
  // Порожня клітинка першої книги доповнюється з другої (як інші порожні графи).
  const second = view('Б.xlsx', 'БР', 'roster', fields, [record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { F: '01.02.1990', G: '05.09.2026, 10 діб' })]);
  const merged = buildDataset(raw([roster(['']), second]), { today: TODAY });
  assert.deepEqual(merged.people.map(person => [person.leave, person.filledFrom.leave?.fileName]), [[{ start: '2026-09-05', days: 10 }, 'Б.xlsx']]);
});

test('наліт за рік із граф «<тип> / Наліт у <рік>»; у графі нальоту тип — лише з годинами, одна назва на тип', () => {
  const roster = view('А.xlsx', 'БР', 'roster', [...ROSTER_FIELDS, field('G', 'Наліт за 2026'), field('H', 'Наліт по типах')], [
    record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { F: '01.02.1990', G: '15', H: 'Ан-26 – 800, Тип-1, Ан-24' }),
    record(5, 'Пробний Петро Іванович', ['Навчальна ланка', 'Екіпажі'], { F: '02.03.1991', G: '', H: 'Тип-1 - 40; ТИП 1 – 30' }),
  ]);
  const training = view('Ф.xlsx', 'Навчальна ланка', 'training', [...TRAINING_FIELDS, field('E', 'Тип літака'),
    field('F', 'Ан-26 / Наліт у 2026 році'), field('G', 'Ан-24, Мі-8 / Наліт у 2026 році'), field('H', 'Ан-26 / Наліт у 2025 році'),
    field('I', 'Загальний наліт')], [
    { row: 5, rows: 1, key: 'ТЕСТЕНКО І.П.', section: [], vacant: false, values: { C: 'ТЕСТЕНКО І.П.', D: '01.02.1990', E: 'Ан-26', F: '12,5', G: '7', H: '30', I: '900' } },
    { row: 6, rows: 1, key: 'ПРОБНИЙ П.І.', section: [], vacant: false, values: { C: 'ПРОБНИЙ П.І.', D: '02.03.1991', E: 'тип 1', F: '', G: '-', H: '', I: '100' } },
  ]);
  const data = buildDataset(raw([roster, training]), { today: TODAY });
  assert.deepEqual(data.years, { hoursYear: 2026, hoursYearPrev: 2025, current: 2026 });
  assert.deepEqual(data.columns.filter(column => column.role === 'typeHours').map(column => [column.label, column.yearRole]), [
    ['Ан-26 / Наліт у 2026 році', 'hoursYear'], ['Ан-24, Мі-8 / Наліт у 2026 році', 'hoursYear'], ['Ан-26 / Наліт у 2025 році', 'hoursYearPrev'],
  ]);
  const [first, second] = data.f21;
  assert.deepEqual([first.hoursYear, first.hoursYearPrev, first.hoursTotal], [19.5, 30, 900], 'сума граф типів за рік; загальний — окремо');
  assert.deepEqual(first.acTypes, ['Ан-26', 'Ан-24', 'Мі-8'], 'група в шапці — кожен тип окремо');
  assert.deepEqual([second.hoursYear, second.hoursYearPrev], [null, null], 'порожні графи — null, не 0');
  assert.deepEqual(second.acTypes, ['Тип-1'], 'назва невідомого типу — як уперше написано в теці');
  const [main, other] = data.people;
  assert.equal(main.hoursYear, 15, 'є графа «Наліт за рік» — графи типів не додаються');
  assert.deepEqual(main.hoursByType, [{ type: 'Ан-26', hours: 800 }], 'у графі нальоту тип без годин (відомий чи ні) не береться');
  assert.deepEqual(other.hoursByType, [{ type: 'Тип-1', hours: 40 }], 'одне написання на тип, більший наліт');
  assert.deepEqual(data.links.conflicts.filter(item => item.kind === 'hoursYear').map(item => [item.left, item.right]), [[15, 19.5]]);
});

test('файли: .xlsm — книга Excel без розширення в назві таблиці; «gkp» латиницею — таблиця ГКП; порожні аркуші не перелічено', () => {
  const roster = view('Книга.xlsm', 'БР', 'roster', ROSTER_FIELDS, [record(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { F: '01.02.1990' })]);
  const input = {
    ...raw([roster]),
    files: [{ name: 'Книга.xlsm', format: 'xlsx', writable: true }, { name: 'gkp.doc', format: 'doc', writable: false }],
    books: [{
      fileName: 'Книга.xlsm', format: 'xlsx', writable: true,
      sheets: [{ name: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', records: 1, vacant: 0 }, { name: 'Лист2', kind: 'unknown', records: 0, vacant: 0 }],
    }],
  };
  const data = buildDataset(input, { today: TODAY });
  assert.deepEqual([data.tables[0].label, data.tables[0].short], ['Книга', 'Книга']);
  const book = data.files.find(item => item.name === 'Книга.xlsm');
  assert.deepEqual([book.kind, book.format, book.state], ['xlsx', 'Excel', FILE_STATES.writable]);
  assert.deepEqual(book.sheets.map(sheet => sheet.name), ['БР'], 'аркуш без записів і таблиці не перелічено');
  assert.equal(data.gaps.find(gap => gap.id === 'gkp').text, gkpReason('gkp.doc'));
  const bare = buildDataset(raw([roster]), { today: TODAY });
  assert.deepEqual([bare.files[0].kind, bare.files[0].state, bare.tables[0].label], ['xlsx', FILE_STATES.writable, 'Книга'], 'формат — з розширення');
  const gkpOf = name => buildDataset({ ...raw([]), files: [{ name, format: 'doc' }] }, { today: TODAY }).gaps.find(gap => gap.id === 'gkp').text;
  assert.equal(gkpOf('Таблиця GKP 2026.doc'), gkpReason('Таблиця GKP 2026.doc'));
  assert.equal(gkpOf('ГКП.doc'), gkpReason('ГКП.doc'));
  assert.equal(gkpOf('Журнал польотів.doc'), GKP_MISSING_REASON);
  assert.equal(gkpOf('Ugkpx.doc'), GKP_MISSING_REASON, '«gkp» — лише окремим словом');
});

test('рядки модулів із доданими графами: ГКП, техніка, журнал польотів, норма ПММ, перевірки — зі своїх аркушів', () => {
  const data = buildDataset(raw(moduleSheetViews()), { today: TODAY });
  assert.deepEqual(data.problems, []);
  const person = surname => data.people.find(p => p.surname === surname).id;
  const tableOf = fileName => data.tables.find(table => table.fileName === fileName).id;
  const where = (key, row) => ({ id: `${tableOf(MODULE_SHEET_FILES[key])}|r${row}`, table: tableOf(MODULE_SHEET_FILES[key]), fileName: MODULE_SHEET_FILES[key] });
  assert.deepEqual(data.moduleRows.gkp.map(({ short, ...row }) => row), [
    { ...where('gkp', 4), sheet: 'ГКП', row: 4, name: 'Тестенко Іван Петрович', personId: person('Тестенко'), duty: 'Керівник польотів', rank: 'м-р',
      klass: '1 клас', controls: 38, lastControl: '2026-11-20', checkDate: '2026-03-12', llk: '2026-05-15' },
    { ...where('gkp', 5), sheet: 'ГКП', row: 5, name: 'Пробний Петро Іванович', personId: person('Пробний'), duty: 'Помічник керівника польотів', rank: 'к-н',
      klass: '2 клас', controls: 12, lastControl: '2026-09-01', checkDate: '2026-02-10', llk: '2026-03-20' },
  ], 'особа ГКП — та сама, що в бойовому розрахунку');
  assert.deepEqual(data.moduleRows.flights, [
    { ...where('flights', 4), sheet: 'Журнал', row: 4, personId: person('Пробний'), date: '2026-11-03', month: '2026-11', hours: 2.5 },
    { ...where('flights', 5), sheet: 'Журнал', row: 5, personId: person('Тестенко'), date: '2026-10-20', month: '2026-10', hours: 1.5 },
  ]);
  assert.deepEqual(data.moduleRows.fleet.map(row => [row.board, row.type, row.state, row.resource]), [['01', 'Ан-26', 'Справний', 420], ['02', 'Мі-8', 'Ремонт', 35]]);
  assert.deepEqual(data.moduleRows.fuelNorms, [
    { ...where('fuel', 7), sheet: 'Листопад 2026', row: 7, unitCode: 'А0001', location: 'Аеродром Північний', norm: 180 },
  ]);
  assert.deepEqual(data.moduleRows.checks.map(row => [row.personId, row.date, row.months]),
    [[person('Тестенко'), '2026-03-01', 12], [person('Пробний'), '2026-01-15', 12]], 'перевірка особи — з її рядка бойового розрахунку');
  // «Дата перевірки» поруч із графами ГКП — перевірка ГКП, в іншому аркуші — перевірка техніки пілотування.
  const roles = fileName => data.tables.find(table => table.fileName === fileName).roles;
  assert.ok(roles(MODULE_SHEET_FILES.gkp).includes('gkpCheckDate') && !roles(MODULE_SHEET_FILES.gkp).includes('checkDate'));
  assert.ok(roles(MODULE_SHEET_FILES.roster).includes('checkDate'));
  assert.equal(data.gaps.some(gap => gap.id === 'gkp'), false, 'аркуш із графами ГКП є — прогалини ГКП немає');
  // «Весь доступний період» охоплює дати журналу польотів і перевірок. Строк перевірки (01.03.2026 + 12 міс. = 01.03.2027) —
  // не подія: за рішенням власника «Обріж» (08.12.2026) він меж не задає, тож період закінчується найпізнішою подією
  // (дата звіту ПММ 30.11.2026), а не строком, як було раніше.
  assert.deepEqual([data.range.from, data.range.to], ['2026-01-15', '2026-11-30']);
  assert.deepEqual(data.range.outliers, [], 'строк перевірки — не «не врахована дата»');
  const bare = buildDataset(raw(moduleSheetViews({ without: ['gkp', 'fleet', 'flights'] })), { today: TODAY });
  assert.deepEqual([bare.moduleRows.gkp, bare.moduleRows.fleet, bare.moduleRows.flights], [[], [], []]);
  assert.equal(bare.gaps.find(gap => gap.id === 'gkp').text, GKP_MISSING_REASON);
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
