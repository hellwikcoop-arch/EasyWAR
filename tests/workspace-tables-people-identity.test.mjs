// «Льотний склад» і уточнена особа (src/workspace/tables-people-core.js, опція `identity`; плани §1.6):
// з identityId (person-identity-core.js) тезки з різними датами народження — різні картки, а кількість
// карток на синтетичній теці дорівнює kpi-people набору даних easyBASE. Типово групування як сьогодні
// (прізвище + ініціали). Помітки «Оновлює дані сама» стають лише на єдину особу з ключем.
// Лише синтетичні дані.
import test from 'node:test';
import assert from 'node:assert/strict';
import { attachSelfUpdates, peopleModel } from '../src/workspace/tables-people-core.js';
import { identityId } from '../src/workspace/person-identity-core.js';
import { dashboardModel } from '../src/workspace/tables-dashboard-core.js';
import { buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { createEasybaseCore } from '../src/workspace/easybase/easybase-views-core.js';
import { emptyState } from '../src/workspace/easybase/easybase-state-core.js';
import { SYNTHETIC_TODAY, syntheticJournal, syntheticWorkbooks } from './fixtures/easybase-synthetic.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';

const forms = [
  { id: 'a.xlsx|БР', kind: 'roster', label: 'a.xlsx · БР', columns: [
    { id: 'k', label: 'ПІБ', key: true }, { id: 'p', label: 'Посада' }, { id: 'b', label: 'Дата народження' },
  ] },
  { id: 'b.xls|Рівень', kind: 'training', label: 'b.xls · Рівень', columns: [
    { id: 'k', label: 'ПІБ', key: true }, { id: 'b', label: 'Дата народження' }, { id: 't', label: 'Загальний наліт' },
  ] },
];
const rec = over => ({ vacant: false, fuel: false, section: '1 ланка', kindLabel: '', writable: true, rank: '', klass: '', marks: [], aircraft: [], ...over });
const roster = (row, key, birth, extra = {}) => rec({ key, person: extra.person, formId: 'a.xlsx|БР', fileName: 'a.xlsx', sheet: 'БР', row, values: { k: key, p: 'льотчик', b: birth } });
const training = (row, key, birth, person) => rec({ key, person, formId: 'b.xls|Рівень', fileName: 'b.xls', sheet: 'Рівень', row, writable: false, values: { k: key, b: birth, t: '100' } });

// Два «Тестенко П. І.» з різними датами народження і третій запис Ф-21, що збігається з другим.
const twins = [
  roster(5, 'Тестенко Петро Іванович', '01.02.1990', { person: 'тестенко п і' }),
  roster(6, 'Тестенко Павло Ігорович', '03.04.1992', { person: 'тестенко п і' }),
  training(7, 'Тестенко П.І.', '03.04.1992', 'тестенко п і'),
  roster(8, 'Пробний Олег Петрович', '', { person: 'пробний о п' }),
  training(9, 'ПРОБНИЙ О.П.', '05.06.1991', 'пробний о п'),
];

test('peopleModel: типово — групування як сьогодні (прізвище + ініціали), id = key', () => {
  const people = peopleModel(twins, forms);
  assert.deepEqual(people.map(person => [person.id, person.key, person.entries.length]), [
    ['пробний о п', 'пробний о п', 2],
    ['тестенко п і', 'тестенко п і', 3],
  ]);
});

test('peopleModel з identity: тезки з різними датами — дві картки, Ф-21 приєднано за датою', () => {
  const people = peopleModel(twins, forms, { identity: identityId });
  assert.equal(people.length, 3);
  const byId = Object.fromEntries(people.map(person => [person.id, person]));
  assert.deepEqual(Object.keys(byId).sort(), ['пробний о п', 'тестенко п і|1990-02-01', 'тестенко п і|1992-04-03']);
  assert.deepEqual(byId['тестенко п і|1992-04-03'].entries.map(entry => entry.row), [6, 7], 'Ф-21 з датою 03.04.1992 — до Павла');
  assert.deepEqual(byId['тестенко п і|1990-02-01'].entries.map(entry => entry.row), [5]);
  assert.deepEqual(byId['пробний о п'].entries.map(entry => entry.row), [8, 9], 'особа розрахунку без дати бере запис Ф-21 з датою');
  assert.ok(people.every(person => person.key === person.id.split('|')[0]), 'key — завжди personKey');
});

test('peopleModel з identity: Ф-21 без пари — окрема картка; два розрахунки з тим самим ПІБ і без дат — одна', () => {
  const people = peopleModel([
    roster(5, 'Зразковий Іван Петрович', '', { person: 'зразковий і п' }),
    rec({ key: 'Зразковий Іван Петрович', person: 'зразковий і п', formId: 'c.xlsx|БР', fileName: 'c.xlsx', sheet: 'БР', row: 3, values: { k: 'Зразковий Іван Петрович' } }),
    training(9, 'Умовний А.Б.', '07.08.1993', 'умовний а б'),
    training(10, 'Умовний А.Б.', '', 'умовний а б'),
  ], [...forms, { id: 'c.xlsx|БР', kind: 'roster', label: 'c', columns: [{ id: 'k', label: 'ПІБ', key: true }] }], { identity: identityId });
  assert.deepEqual(people.map(person => [person.id, person.entries.length]), [
    ['зразковий і п', 2],
    ['умовний а б|1993-08-07', 2],
  ]);
});

test('peopleModel з identity: збіг id групи дістає «#2»', () => {
  const people = peopleModel([
    roster(5, 'Тестенко Петро Іванович', '', { person: 'тестенко п і' }),
    roster(6, 'Тестенко Павло Іванович', '', { person: 'тестенко п і' }),
  ], forms, { identity: identityId });
  assert.deepEqual(people.map(person => person.id).sort(), ['тестенко п і', 'тестенко п і#2'], 'Петро і Павло — різні люди');
});

test('attachSelfUpdates: помітка стає на картку єдиної особи з ключем', () => {
  const marks = { 'пробний о п': 'Оновлює дані сама · 05.12.2026', 'немає такого': 'x' };
  const plain = attachSelfUpdates(peopleModel(twins, forms), marks);
  assert.equal(plain.people.find(person => person.id === 'пробний о п').selfUpdate, 'Оновлює дані сама · 05.12.2026');
  assert.equal(plain.people.find(person => person.id === 'тестенко п і').selfUpdate, undefined);
  assert.deepEqual(plain.ambiguous, []);
  const identity = attachSelfUpdates(peopleModel(twins, forms, { identity: identityId }), marks);
  assert.equal(identity.people.find(person => person.id === 'пробний о п').selfUpdate, 'Оновлює дані сама · 05.12.2026');
});

test('attachSelfUpdates: дві особи з одним ключем і різними датами — помітки немає, пара неоднозначна', () => {
  const people = peopleModel(twins, forms, { identity: identityId });
  const result = attachSelfUpdates(people, { 'тестенко п і': 'Оновлює дані сама · 05.12.2026' });
  assert.ok(result.people.every(person => !person.selfUpdate));
  assert.deepEqual(result.ambiguous, [{ key: 'тестенко п і', ids: ['тестенко п і|1990-02-01', 'тестенко п і|1992-04-03'] }]);
  assert.equal(result.people.length, people.length);
  assert.equal(attachSelfUpdates(people, {}).ambiguous.length, 0, 'без помітки немає й неоднозначності');
});

test('синтетична тека: «Льотний склад» з identity дорівнює kpi-people easyBASE', async t => {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return;
  }
  const output = readBooks(await syntheticWorkbooks());
  const dataset = buildDataset({ ...output, journal: syntheticJournal() }, { today: SYNTHETIC_TODAY });
  const kpi = createEasybaseCore(dataset, { today: SYNTHETIC_TODAY }).viewFor('kpi-people', emptyState());
  assert.equal(kpi.status, 'ok');
  const books = output.files.map(file => ({
    file,
    summary: output.books.find(book => book.fileName === file.name),
    views: output.views.filter(view => view.fileName === file.name),
  }));
  const model = dashboardModel(books);
  const people = peopleModel(model.records, model.forms, { identity: identityId });
  assert.equal(String(people.length), kpi.view.valueText.replace(/\s/gu, ''));
  assert.equal(new Set(people.map(person => person.id)).size, people.length, 'id карток унікальні');
});

// Тезки з різними датами народження у формі відповіді читача (без cargo): шапка «Льотного складу»,
// список карток і kpi-people кажуть одне число; типи ПС у шапці — ті самі, що в шапці «Основні показники».
test('тезки: шапка «Льотного складу», список і kpi-people — одне число осіб; типи ПС — як у шапці дашборда', async () => {
  const { heroLine, peopleData } = await import('../src/workspace/easybase/easybase-hero.js');
  const field = (id, label, extra = {}) => ({ id, column: 1, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true, ...extra });
  const row = (n, key, values) => ({ row: n, rows: 1, key, section: ['Ланка'], vacant: false, values: { D: key, ...values } });
  const view = { fileName: 'Розрахунок.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null, layout: {
    sheet: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', headerFirstRow: 2, headerLastRow: 3, notes: [],
    fields: [field('A', '№ з/п', { kind: 'number' }), field('B', 'Посада'), field('C', 'Військове звання'), field('D', 'П.І.Б.', { key: true }),
      field('E', 'Дата народження', { kind: 'date' }), field('F', 'Наліт по типах')],
    records: [
      row(5, 'Тестенко Петро Іванович', { A: '1', B: 'Командир ланки', C: 'м-р', E: '01.02.1990', F: 'Мі-8-500, Як-18-10' }),
      row(6, 'Тестенко Павло Ігорович', { A: '2', B: 'Льотчик', C: 'к-н', E: '03.04.1992', F: 'Мі-8-300' }),
      row(7, 'Пробний Олег Петрович', { A: '3', B: 'Льотчик', C: 'ст. л-т', E: '05.06.1991', F: 'Мі-24-100' }),
    ] } };
  const file = { name: view.fileName, path: view.fileName, kind: 'xlsx', size: 1, modified: 1 };
  const raw = { files: [file], books: [{ fileName: file.name, sheets: [] }], views: [view], extras: [], errors: [] };
  const core = createEasybaseCore(buildDataset(raw, { today: SYNTHETIC_TODAY }), { today: SYNTHETIC_TODAY });
  const state = core.defaultState();
  const kpi = core.viewFor(state.layout.instances.find(inst => inst.moduleId === 'kpi-people').id, state);
  const head = core.head(state);
  const data = peopleData([{ file, summary: raw.books[0], views: [view], error: null }], {});
  assert.equal(kpi.view.valueText, '3');
  assert.equal(data.people.length, 3, 'тезки — дві картки');
  assert.equal(data.model.totals.persons, 2, 'старий лік за прізвищем та ініціалами зливає тезок — шапка його не бере');
  assert.deepEqual(head.counts, { files: 1, persons: 3, types: 3 });
  const line = heroLine({ folderLabel: 'Навчальна', counts: head.counts, people: data.people.length, updated: 'оновлено 07.12.2026 09:00' });
  assert.equal(line, 'Тека «Навчальна» · таблиць 1 · осіб 3 · типів ПС 3 · оновлено 07.12.2026 09:00');
  assert.ok(head.sub.startsWith('таблиць 1 · осіб 3 · типів ПС 3 · '), head.sub);
  assert.equal(heroLine({ folderLabel: 'Навчальна', people: 3 }), 'Тека «Навчальна» · осіб 3', 'без ядра — картки осіб');
  assert.equal(heroLine({ folderLabel: 'Навчальна' }), 'Тека «Навчальна»');
});

// Фільтри дашборда (клацання по значенню) діють і на «Льотний склад»: картки відбираються за записами,
// що лишилися в peopleList ядра (peopleRefs), — тож число карток і kpi-people однакові з фільтрами й без.
const { peopleRefs } = await import('../src/workspace/easybase/easybase-dashboard-core.js');
const { filterPeople } = await import('../src/workspace/tables-people-core.js');

function filteredCount(core, state, people) {
  const kpi = core.viewFor(state.layout.instances.find(inst => inst.moduleId === 'kpi-people').id, state);
  const cards = filterPeople(people, { only: peopleRefs(core.peopleList(state, '')) });
  return { kpi: Number(kpi.view.valueText.replace(/\s/gu, '')), cards: cards.length, names: cards.map(person => person.name) };
}

test('фільтри дашборда на «Льотному складі»: число карток = kpi-people (тезки, без cargo)', async () => {
  const { peopleData } = await import('../src/workspace/easybase/easybase-hero.js');
  const field = (id, label, extra = {}) => ({ id, column: 1, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true, ...extra });
  const row = (n, key, section, values) => ({ row: n, rows: 1, key, section: [section], vacant: false, values: { D: key, ...values } });
  const view = { fileName: 'Розрахунок.xlsx', digest: 'синтетичний', writable: true, readOnlyReason: null, layout: {
    sheet: 'БР', kind: 'roster', kindLabel: 'Бойовий розрахунок', headerFirstRow: 2, headerLastRow: 3, notes: [],
    fields: [field('A', '№ з/п', { kind: 'number' }), field('B', 'Посада'), field('C', 'Військове звання'), field('D', 'П.І.Б.', { key: true }),
      field('E', 'Дата народження', { kind: 'date' }), field('F', 'Клас')],
    records: [
      row(5, 'Тестенко Петро Іванович', '1 ланка', { A: '1', B: 'Командир ланки', C: 'м-р', E: '01.02.1990', F: '1 клас' }),
      row(6, 'Тестенко Павло Ігорович', '1 ланка', { A: '2', B: 'Льотчик', C: 'к-н', E: '03.04.1992', F: '2 клас' }),
      row(7, 'Пробний Олег Петрович', '2 ланка', { A: '3', B: 'Льотчик', C: 'к-н', E: '05.06.1991', F: '2 клас' }),
      row(8, 'Зразковий Іван Олегович', '2 ланка', { A: '4', B: 'Штурман', C: 'ст. л-т', E: '07.08.1994', F: '3 клас' }),
    ] } };
  const file = { name: view.fileName, path: view.fileName, kind: 'xlsx', size: 1, modified: 1 };
  const raw = { files: [file], books: [{ fileName: file.name, sheets: [] }], views: [view], extras: [], errors: [] };
  const core = createEasybaseCore(buildDataset(raw, { today: SYNTHETIC_TODAY }), { today: SYNTHETIC_TODAY });
  const { people } = peopleData([{ file, summary: raw.books[0], views: [view], error: null }], {});
  let state = core.defaultState();
  assert.deepEqual(filteredCount(core, state, people), { kpi: 4, cards: 4, names: people.map(person => person.name) }, 'без фільтрів — усі');
  assert.equal(peopleRefs(core.peopleList(state, '')), null, 'без фільтрів картки не відбираються');

  const captain = core.dataset.people.find(person => person.name.startsWith('Тестенко Павло')).rank;
  state = core.addFilter(state, { role: 'rank', value: captain });
  const rank = filteredCount(core, state, people);
  assert.equal(rank.kpi, 2);
  assert.equal(rank.cards, rank.kpi, 'звання: картки = kpi-people');
  assert.ok(rank.names.some(name => /Павло/u.test(name)) && !rank.names.some(name => /Петро Іванович/u.test(name)), 'тезки розрізняються й за фільтром');

  const unit = core.dataset.people.find(person => person.name.startsWith('Пробний')).subunit;
  state = core.addFilter(state, { role: 'unit', value: unit });
  const both = filteredCount(core, state, people);
  assert.deepEqual([both.kpi, both.cards], [1, 1], 'два фільтри разом');

  state = core.clearFilters(core.addFilter(core.defaultState(), { role: 'klass', value: core.dataset.people.find(person => person.name.startsWith('Зразковий')).klass }));
  assert.deepEqual(filteredCount(core, state, people).cards, 4, '«Скинути всі» повертає всіх');
  const vacant = filteredCount(core, core.addFilter(core.defaultState(), { role: 'vacant', value: 'vacant' }), people);
  assert.deepEqual([vacant.kpi, vacant.cards], [0, 0], 'фільтр «вакантні»: осіб немає ні в kpi, ні в списку');
});

test('синтетична тека: з фільтрами дашборда «Льотний склад» = kpi-people', async t => {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return;
  }
  const { peopleData } = await import('../src/workspace/easybase/easybase-hero.js');
  const output = readBooks(await syntheticWorkbooks());
  const dataset = buildDataset({ ...output, journal: syntheticJournal() }, { today: SYNTHETIC_TODAY });
  const core = createEasybaseCore(dataset, { today: SYNTHETIC_TODAY });
  const books = output.files.map(file => ({
    file, summary: output.books.find(book => book.fileName === file.name), views: output.views.filter(view => view.fileName === file.name), error: null,
  }));
  const { people } = peopleData(books, {});
  const pick = role => dataset.people.map(person => person[role === 'unit' ? 'subunit' : role]).find(Boolean);
  const cases = [
    [], [{ role: 'unit', value: pick('unit') }], [{ role: 'rank', value: pick('rank') }], [{ role: 'klass', value: pick('klass') }],
    [{ role: 'unit', value: pick('unit') }, { role: 'rank', value: pick('rank') }],
    [{ role: 'acType', value: dataset.people.flatMap(person => person.hoursByType ?? []).map(item => item.type).find(Boolean) }],
    [{ role: 'medicalStatus', value: 'expired' }], [{ role: 'medicalStatus', value: 'ok' }], [{ role: 'crewRole', value: pick('crewRole') }],
    [{ role: 'vacant', value: 'occupied' }],
  ];
  for (const filters of cases) {
    const state = filters.reduce((acc, filter) => core.addFilter(acc, filter), core.defaultState());
    const { kpi, cards } = filteredCount(core, state, people);
    assert.equal(cards, kpi, `фільтри ${JSON.stringify(filters)}: картки ${cards} ≠ kpi-people ${kpi}`);
  }
});
