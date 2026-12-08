// Картки осіб вкладки «Таблиці» (src/workspace/tables-people-core.js): лише синтетичні дані.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { medicalExam } from '../src/workspace/tables-dashboard-core.js';
import { entryRef, filterPeople, letterOf, medicalState, personTitle, rankFull, peopleModel, peopleSections, roleColumns, splitName, unitOfText, personSubunit, entryModules, personModules, dayNightPivots, pivotHeader, personTabs, PERSON_TABS } from '../src/workspace/tables-people-core.js';

const forms = [
  { id: 'a.xlsx|БР', label: 'a.xlsx · БР', columns: [
    { id: 'k', label: 'ПІБ', key: true }, { id: 'r', label: 'Військове звання' }, { id: 'p', label: 'Посада' },
    { id: 'm', label: 'ЛЛК' }, { id: 't', label: 'Загальний наліт' }, { id: 't2', label: 'Загальний наліт (2-й рядок)' },
  ] },
  { id: 'b.xls|Рівень', label: 'b.xls · Рівень', columns: [
    { id: 'k', label: 'ПІБ', key: true }, { id: 'b', label: 'Дата народження' }, { id: 't', label: 'Загальний наліт' },
  ] },
];
const rec = (over) => ({ vacant: false, fuel: false, section: '1 ланка', kindLabel: 'Бойовий розрахунок', writable: true, rank: '', klass: '', marks: [], aircraft: [], ...over });
const records = [
  rec({ key: 'ТЕСТЕНКО Петро Іванович', person: 'тестенко п і', formId: 'a.xlsx|БР', fileName: 'a.xlsx', sheet: 'БР', row: 8, rank: 'майор', values: { k: 'ТЕСТЕНКО Петро Іванович', r: 'майор', p: 'командир ланки', m: '01.03.2026', t: '120:30' } }),
  rec({ key: 'Тестенко П.І.', person: 'тестенко п і', formId: 'b.xls|Рівень', fileName: 'b.xls', sheet: 'Рівень', row: 5, writable: false, section: 'ТрАЕ', values: { b: '02.02.1990', t: '150' } }),
  rec({ key: 'Апріорний Ігор', person: 'апріорний і', formId: 'a.xlsx|БР', fileName: 'a.xlsx', sheet: 'БР', row: 10, values: { m: 'амбул. 01.11.25' } }),
  rec({ key: 'Вакантна посада', person: '', vacant: true, formId: 'a.xlsx|БР', fileName: 'a.xlsx', sheet: 'БР', row: 12, values: {} }),
];
const now = new Date(Date.UTC(2026, 11, 5, 12));

test('roleColumns знаходить графи за назвою і пропускає 2-й рядок', () => {
  assert.deepEqual(roleColumns(forms[0].columns), { rank: 'r', position: 'p', medical: 'm', total: 't' });
});

test('splitName виправляє ВЕЛИКЕ прізвище й дає ініціали', () => {
  assert.deepEqual(splitName('ТЕСТЕНКО Петро Іванович'), { surname: 'Тестенко', rest: 'Петро Іванович', initials: 'ТП' });
  assert.equal(splitName('').surname, '—');
});

test('medicalExam: дата в графі — пройдена ЛЛК; далі ПМО через 6 міс., потім ЛЛК ще через 6', () => {
  const llk = medicalExam('18.12.2025');
  assert.equal(llk.kind, 'ЛЛК');
  assert.equal(llk.ambulatory, false);
  assert.equal(medicalState(llk, now).due, '18.12.2026');
  assert.deepEqual(medicalState(llk, now).next, { kind: 'ЛЛК', due: '18.12.2026' });
  assert.equal(medicalState(llk, now).tone, 'warn');
  assert.equal(medicalState(llk, now).status, 'ЛЛК скоро');
  const amb = medicalExam('амбул.\n06.01.26');
  assert.equal(amb.kind, 'ЛЛК');
  assert.equal(amb.ambulatory, true);
  const state = medicalState(amb, now);
  assert.deepEqual(state.next, { kind: 'ЛЛК', due: '06.01.2027' }, 'ПМО 06.07.26 минув → наступна ЛЛК 06.01.27');
  assert.equal(state.status, 'ЛЛК', 'до 06.01.27 ще 32 дні');
  const before = medicalState(amb, new Date(Date.UTC(2026, 2, 1, 12)));
  assert.deepEqual(before.next, { kind: 'ПМО', due: '06.07.2026' }, 'до ПМО — наступне ПМО через півроку після ЛЛК');
  assert.equal(before.status, 'ЛЛК');
  assert.equal(medicalState(amb, new Date(Date.UTC(2026, 5, 20, 12))).status, 'ПМО скоро');
  assert.equal(medicalState(medicalExam('амбул 12.03.25'), now).status, 'ЛЛК прострочено');
  assert.equal(medicalExam('немає'), null);
  assert.equal(medicalState(null), null);
});

test('peopleModel: одна картка на людину з усіх форм', () => {
  const people = peopleModel(records, forms, { now });
  assert.deepEqual(people.map(item => item.surname), ['Апріорний', 'Тестенко']);
  const person = people[1];
  assert.equal(person.name, 'ТЕСТЕНКО Петро Іванович');
  assert.equal(person.rank, 'майор');
  assert.equal(person.position, 'командир ланки');
  assert.equal(person.birth, '02.02.1990');
  assert.equal(person.hours, 150);
  assert.equal(person.forms, 2);
  assert.equal(person.medical.status, 'ЛЛК');
  assert.equal(person.medical.tone, 'good');
  assert.equal(people[0].medical.kind, 'ЛЛК');
  assert.deepEqual(person.sections, ['1 ланка', 'ТрАЕ']);
  assert.equal(person.entries.length, 2);
  assert.equal(person.entries[1].writable, false);
  assert.ok(person.entries[0].facts.some(fact => fact.label === 'Посада'));
  assert.ok(!person.entries[0].facts.some(fact => fact.label.includes('2-й рядок')));
  assert.equal(people[0].medical.tone, 'bad');
});

test('filterPeople і розділи', () => {
  const people = peopleModel(records, forms, { now });
  assert.equal(filterPeople(people, { query: 'майор' }).length, 1);
  assert.equal(filterPeople(people, { attention: true })[0].surname, 'Апріорний');
  assert.equal(filterPeople(people, { linked: true })[0].surname, 'Тестенко');
  assert.equal(filterPeople(people, { section: 'ТрАЕ' }).length, 1);
  assert.deepEqual(peopleSections(people), [{ value: '1 ланка', count: 2 }, { value: 'ТрАЕ', count: 1 }]);
  assert.equal(letterOf(people[0]), 'А');
});

test('filterPeople: повне слово звання знаходить скорочене; `only` — записи, що лишилися після фільтрів дашборда', () => {
  const card = (name, rank, entries) => ({ name, rank, position: 'льотчик', klass: '', sections: ['1 ланка'], forms: entries.length, medical: null, entries });
  const people = [
    card('Пробний Петро Іванович', 'кап.', [{ fileName: 'Розрахунок.xlsx', sheet: 'БР', row: 6 }]),
    card('Тестенко Іван Петрович', 'м-р', [{ fileName: 'Розрахунок.xlsx', sheet: 'БР', row: 5 }, { fileName: 'Ф-21.xlsx', sheet: 'Рівень', row: 9 }]),
    card('Зразковий Олег Петрович', 'ст. л-т', [{ fileName: 'Розрахунок.xlsx', sheet: 'БР', row: 7 }]),
  ];
  const names = list => list.map(person => person.name.split(' ')[0]);
  assert.deepEqual(names(filterPeople(people, { query: 'капітан' })), ['Пробний'], '«капітан» знаходить «кап.»');
  assert.deepEqual(names(filterPeople(people, { query: 'майор' })), ['Тестенко'], '«майор» знаходить «м-р»');
  assert.deepEqual(names(filterPeople(people, { query: 'старший лейтенант' })), ['Зразковий']);
  assert.deepEqual(names(filterPeople(people, { query: 'м-р' })), ['Тестенко'], 'скорочення теж шукається');
  assert.equal(entryRef({ fileName: 'Розрахунок.xlsx', sheet: 'БР', row: 5 }), 'розрахунок.xlsx|бр|r5', 'як id посад і записів Ф-21 easyBASE');
  assert.deepEqual(names(filterPeople(people, { only: new Set(['ф-21.xlsx|рівень|r9']) })), ['Тестенко'], 'картка проходить за будь-яким своїм записом');
  assert.deepEqual(filterPeople(people, { only: new Set() }), [], 'порожній набір — фільтр нікого не лишив');
  assert.equal(filterPeople(people, { only: null }).length, 3, 'null — без фільтрів дашборда');
  assert.deepEqual(names(filterPeople(people, { query: 'капітан', only: new Set(['розрахунок.xlsx|бр|r5']) })), [], 'пошук і фільтри діють разом');
});

test('вигляд «Особи»: DOM без innerHTML і сховищ, перемикач у вкладці', () => {
  const view = readFileSync(new URL('../src/workspace/tables-people.js', import.meta.url), 'utf8');
  for (const bad of ['innerHTML', 'localStorage', 'sessionStorage', 'fetch(']) assert.ok(!view.includes(bad), bad);
  const tab = readFileSync(new URL('../src/workspace/tables.js', import.meta.url), 'utf8');
  assert.ok(tab.includes("['people', 'Льотний склад']"));
  // «Льотний склад» — вигляд дашборда easyBASE: той самий peopleView (easybase-hero.js).
  const dash = readFileSync(new URL('../src/workspace/easybase/easybase-dashboard.js', import.meta.url), 'utf8');
  assert.ok(dash.includes('return { refresh, setView, checkStale, dispose, leave, isDirty: dirty, editing, files };'));
  const hero = readFileSync(new URL('../src/workspace/easybase/easybase-hero.js', import.meta.url), 'utf8');
  assert.ok(hero.includes('peopleView('));
  assert.ok(hero.includes('peopleModel(model.records, model.forms, { identity: identityId })'));
  // Шапка «Льотного складу» не рахує осіб за прізвищем та ініціалами: числа — з ядра easyBASE.
  assert.ok(!hero.includes('totals.persons') && !hero.includes('aircraftModel'));
  assert.ok(dash.includes('counts: () => (core && state ? core.head(state).counts : null)'));
});

test('ініціали з крапками не змінюються, «Без розділу» ховається поруч із назвою', () => {
  assert.equal(splitName('Авраменко О.О.').rest, 'О.О.');
  const people = peopleModel([
    rec({ key: 'Тест А.Б.', person: 'тест а б', formId: 'a.xlsx|БР', fileName: 'a.xlsx', sheet: 'БР', row: 3, section: 'Без розділу', values: {} }),
    rec({ key: 'Тест А.Б.', person: 'тест а б', formId: 'b.xls|Рівень', fileName: 'b.xls', sheet: 'Рівень', row: 4, section: 'ВЕ', values: {} }),
  ], forms, { now });
  assert.deepEqual(people[0].sections, ['ВЕ']);
});

test('звання повністю й шапка відкритої картки', () => {
  assert.equal(rankFull('к-н'), 'капітан');
  assert.equal(rankFull('п/п-к'), 'підполковник');
  assert.equal(rankFull('ст.л-т'), 'старший лейтенант');
  assert.equal(rankFull('генерал'), 'генерал');
  const [, person] = peopleModel(records, forms, { now });
  assert.equal(personTitle(person), 'майор Тестенко Петро Іванович');
});

test('підрозділ особи: з назви аркуша чи розділу, інакше — з її форми', () => {
  assert.equal(unitOfText('35змае (2)'), '35-zmae');
  assert.equal(unitOfText('35 ЗАЕ (2)'), '35-zmae');
  assert.equal(unitOfText('Управління 35 змае'), '35-zmae');
  assert.equal(unitOfText('БР Управління бригади'), '456-brtra');
  assert.equal(unitOfText('ТрВЕ Без розділу'), '456-brtra');
  assert.equal(unitOfText('Транспортна ланка'), '');
  assert.equal(unitOfText('Вертолітна ескадрилья'), '');
  const people = peopleModel([
    ...records,
    rec({ key: 'Бригадний Олег', person: 'бригадний о', formId: 'a.xlsx|БР', fileName: 'a.xlsx', sheet: 'БР', row: 14, section: 'Управління бригади', values: {} }),
    rec({ key: 'Змаєвий Степан', person: 'змаєвий с', formId: 'c.xlsx|35', fileName: 'c.xlsx', sheet: '35змае (2)', row: 9, values: {} }),
  ], [...forms, { id: 'c.xlsx|35', label: 'c', columns: [{ id: 'k', label: 'ПІБ', key: true }] }], { now });
  const unit = surname => people.find(item => item.surname === surname).unit;
  assert.equal(unit('Бригадний'), '456-brtra');
  assert.equal(unit('Апріорний'), '456-brtra', 'аркуш «БР» з управлінням бригади — увесь бригадний');
  assert.equal(unit('Змаєвий'), '35-zmae');
  const view = readFileSync(new URL('../src/workspace/tables-people.js', import.meta.url), 'utf8');
  assert.ok(view.includes('ws-people-craft-art'), 'силуети типів на картці');
});

test('підпис підрозділу над ім\'ям — ескадрилья людини, а не бригада', () => {
  assert.equal(personSubunit({ sections: ['Вертолітна ескадрилья · Льотчики-штурмани', 'Без розділу'] }), 'Вертолітна ескадрилья');
  assert.equal(personSubunit({ sections: ['Без розділу'] }), '');
  const view = readFileSync(new URL('../src/workspace/tables-people.js', import.meta.url), 'utf8');
  assert.ok(view.includes("'aria-label': 'Штат'") && !view.includes("'Розділ'"));
  assert.ok(view.includes('ws-person-rank'), 'звання дрібніше, ПІБ в одному рядку');
});

test('особиста картка модулями: теми, матриця рівня, зведення між таблицями', () => {
  const columns = [
    { id: 'k', label: 'ПІБ', key: true }, { id: 'n', label: '№ з/п' }, { id: 'p', label: 'Посада' }, { id: 'y', label: 'наліт у 2025 році' },
    { id: 'd1', label: 'РІВЕНЬ ПІДГОТОВКИ Для службового користування / день / ПМУ' }, { id: 'd2', label: 'РІВЕНЬ ПІДГОТОВКИ Для службового користування / день / СМУ' },
    { id: 'n1', label: 'РІВЕНЬ ПІДГОТОВКИ Для службового користування / ніч / ПМУ' }, { id: 'n2', label: 'РІВЕНЬ ПІДГОТОВКИ Для службового користування / ніч / СМУ' },
    { id: 'e', label: 'Порожня група / графа' },
  ];
  const modules = entryModules(columns, { k: 'Тестенко', n: '3', p: 'льотчик', y: '40', d1: '+', d2: 'IV', n1: '', n2: '' });
  assert.deepEqual(modules.map(item => [item.kind, item.title]), [['grid', 'Загальні дані'], ['pivot', 'Рівень підготовки']]);
  assert.deepEqual(modules[1].rows, ['День', 'Ніч']);
  assert.deepEqual(modules[1].cols, ['ПМУ', 'СМУ']);
  assert.deepEqual(modules[1].cells, [['+', 'IV'], ['', '']]);
  const person = { entries: [
    { form: 'А · БР', modules },
    { form: 'Б · Рівень', modules: [{ kind: 'grid', title: 'Загальні дані', items: [{ label: 'Наліт за 2025', value: '40' }, { label: 'Посада', value: 'старший льотчик' }] }] },
  ] };
  const result = personModules(person);
  assert.deepEqual(result.map(item => item.title), ['Служба', 'Льотна підготовка', 'Рівень підготовки']);
  assert.deepEqual(result[0].items, [{ label: 'Посада', value: 'льотчик / старший льотчик' }]);
  assert.deepEqual(result[1].items, [{ label: 'наліт у 2025 році', value: '40' }], '«наліт у 2025 році» = «Наліт за 2025», № з/п пропущено');
  assert.deepEqual(result[1].sources, ['А · БР', 'Б · Рівень']);
});

test('день/ніч зводиться в таблицю з галочками: ДПМУ/НСМУ, групи задач, багаторівневий заголовок', () => {
  const columns = [
    { id: 'k', label: 'ПІБ', key: true },
    { id: 'a', label: 'ПІДГОТОВКА ПО ЗАДАЧАХ / Техніка пілотування / ДПМУ / Зліт' },
    { id: 'b', label: 'ПІДГОТОВКА ПО ЗАДАЧАХ / Техніка пілотування / НПМУ / Зліт' },
    { id: 'c', label: 'ПІДГОТОВКА ПО ЗАДАЧАХ / Бойове застосування / ДПМУ / Стрільба / НАР' },
    { id: 'd', label: 'ПІДГОТОВКА ПО ЗАДАЧАХ / Бойове застосування / ДПМУ / Стрільба / ГШ' },
    { id: 'x', label: 'Посада' },
  ];
  const { pivots, rest } = dayNightPivots(columns, { a: '+', b: '', c: '+', d: '-' });
  assert.deepEqual(rest.map(col => col.id), ['x'], 'ключ (ПІБ) не дублюється');
  assert.equal(pivots.length, 1);
  const group = pivots[0].module;
  assert.equal(group.kind, 'group');
  assert.equal(group.wide, true);
  assert.deepEqual(group.parts.map(part => [part.kind, part.title]), [['pivot', 'Техніка пілотування'], ['pivot', 'Бойове застосування']]);
  assert.deepEqual(group.parts[0].rows, ['День ПМУ', 'Ніч ПМУ']);
  assert.deepEqual(group.parts[0].cells, [['+'], ['']]);
  const header = pivotHeader([['Стрільба', 'НАР'], ['Стрільба', 'ГШ']]);
  assert.deepEqual(header[0].map(cell => [cell.text, cell.span]), [['Стрільба', 2]]);
  assert.deepEqual(header[1].map(cell => cell.text), ['НАР', 'ГШ']);
});

test('вкладки картки: особисті дані, підготовка, служба (вислуга, нагороди, інше — у службі)', () => {
  const modules = ['Служба', 'Льотна підготовка', 'Підготовка до БД', 'Вислуга', 'Заплановано на 2026 рік', 'Бойова робота й нагороди', 'Особисті дані', 'Інше']
    .map(title => ({ kind: 'grid', title, items: [] }));
  const tabs = personTabs(modules);
  assert.deepEqual(PERSON_TABS, ['Особисті дані', 'Підготовка', 'Служба']);
  assert.deepEqual(tabs['Особисті дані'].map(m => m.title), ['Особисті дані']);
  assert.deepEqual(tabs['Підготовка'].map(m => m.title), ['Льотна підготовка', 'Підготовка до БД', 'Заплановано на 2026 рік']);
  assert.deepEqual(tabs['Служба'].map(m => m.title), ['Служба', 'Вислуга', 'Бойова робота й нагороди', 'Інше']);
});

test('льотний склад: групи за підрозділом і льотною посадою, порядок граф, вік', async () => {
  const { crewRole, groupByRole, groupBySubunit, orderItems, ageText } = await import('../src/workspace/tables-people-core.js');
  assert.equal(crewRole('ком. корабля'), 'Командири екіпажів');
  assert.equal(crewRole('Ком. верт.'), 'Командири екіпажів');
  assert.equal(crewRole('пом. ком. корабля'), 'Льотчики');
  assert.equal(crewRole('льотчик-штурман'), 'Льотчики');
  assert.equal(crewRole('штурман ланки'), 'Командування', 'штурман ланки — у командуванні з командиром ланки');
  assert.equal(crewRole('штурман корабля'), 'Штурмани');
  assert.deepEqual(groupByRole([{ position: 'Льотчик-штурман' }]).map(g => g.title), ['Льотчики-штурмани']);
  assert.equal(crewRole('ком. ланки'), 'Командування');
  assert.equal(crewRole('бортовий авіаційний технік'), 'Бортові авіаційні техніки');
  assert.equal(crewRole('бортрадист'), 'Бортрадисти');
  assert.deepEqual(groupByRole([{ position: 'штурман' }, { position: 'ком. корабля' }]).map(g => g.title), ['Командири екіпажів', 'Штурмани']);
  const groups = groupBySubunit([{ sections: ['Б-ескадрилья'] }, { sections: [] }, { sections: ['А-ескадрилья · 1 ланка'] }]);
  assert.deepEqual(groups.map(g => g.title), ['А-ескадрилья', 'Б-ескадрилья', 'Підрозділ не вказано']);
  assert.deepEqual(orderItems('Особисті дані', [{ label: 'Телефони' }, { label: 'Освіта' }, { label: 'Дата народження' }]).map(i => i.label), ['Дата народження', 'Освіта', 'Телефони']);
  assert.equal(ageText('01.11.1997', new Date(2026, 11, 5)), '29 років');
  assert.equal(ageText('06.12.2005', new Date(2026, 11, 5)), '20 років');
  assert.equal(ageText('01.01.2005', new Date(2026, 11, 5)), '21 рік');
  assert.equal(ageText('—'), '');
});

test('staffTree: ескадрильї → командування, загони й ланки за порядком рядків', async () => {
  const { staffTree, staffGroups, squadronOf, UNASSIGNED } = await import('../src/workspace/tables-people-core.js');
  let n = 0;
  const p = (position, section, formId, row, unit = '456-brtra') => ({
    id: `p${++n}`, position, unit, sections: [section], entries: [{ formId, section, row }],
  });
  const ve = 'Вертолітна ескадрилья';
  const ae = 'Авіаційна ескадрилья';
  const people = [
    p('Ком. ве', ve, 'F|БР', 1), p('ЗК ве', ve, 'F|БР', 2),
    p('Ком. ланки', ve, 'F|БР', 3), p('Ком. верт.', ve, 'F|БР', 4),
    p('Ком. ланки', ve, 'F|БР', 5), p('Ком. верт.', ve, 'F|БР', 6),
    // АЕ записана за посадами: командири загонів підряд, потім командири кораблів.
    p('Ком.АЕ', ae, 'F|БР', 10), p('Ком. ав. загону', ae, 'F|БР', 11), p('Ком. ав. загону', ae, 'F|БР', 12), p('Ком. корабля', ae, 'F|БР', 13),
    p('Штурман ав. загону', `${ae} · Штурмани`, 'G|БР', 1), p('Штурман ав. загону', `${ae} · Штурмани`, 'G|БР', 2),
    p('Ком. змае', 'Управління 35 змае', 'F|35', 1, '35-zmae'), p('Ком. ав. загону', 'Авіаційний загін', 'F|35', 3, '35-zmae'),
    p('Штурман загону', 'Змішана авіаційна ескадрилья · Штурмани', 'G|35', 1, '35-zmae'),
  ];
  assert.equal(squadronOf(people[0]), ve);
  assert.equal(squadronOf(people[12]), '35 ЗМАЕ');
  const groups = staffGroups(people);
  assert.equal(groups.get('p4'), 'Ланка 1');
  assert.equal(groups.get('p6'), 'Ланка 2');
  assert.equal(groups.get('p9'), 'Загін 2');
  assert.equal(groups.get('p10'), undefined, 'загін командира корабля зі списку за посадами невідомий');
  assert.equal(groups.get('p12'), 'Загін 2', 'другий штурман загону — у другий загін');
  const tree = staffTree(people);
  assert.deepEqual(tree.map(item => item.title), [ae, ve, '35 ЗМАЕ']);
  assert.deepEqual(tree[0].groups.map(group => [group.title, group.people.length]), [['Командування ескадрильї', 1], ['Загін 1', 2], ['Загін 2', 2], [UNASSIGNED, 1]]);
  assert.deepEqual(tree[1].groups.map(group => group.title), ['Командування ескадрильї', 'Ланка 1', 'Ланка 2']);
  assert.deepEqual(tree[2].groups.map(group => [group.title, group.people.length]), [['Командування ескадрильї', 1], ['Авіаційний загін', 2]], '«Загін 1» злився з названим «Авіаційний загін»');
});

test('staffTree: «Ком. верт.» — не командир; тип ланки — з посади її командира', async () => {
  const { staffTree, groupLeader } = await import('../src/workspace/tables-people-core.js');
  let n = 0;
  const p = (position, row) => ({
    id: `q${++n}`, position, surname: `Особа${n}`, unit: '35-zmae', sections: ['Вертолітні ланки'],
    entries: [{ formId: 'F|35', section: 'Вертолітні ланки', row }],
  });
  const people = [
    p('Ком. змае', 1), p('Ком. верт.', 2),
    p('Ком. Ланки Мі-8', 3), p('Ком. верт.', 4),
    p('Ком. Ланки Мі-2', 5), p('Ком. верт.', 6), p('шт. ланки', 7),
  ];
  const [squadron] = staffTree(people);
  assert.deepEqual(squadron.groups.map(group => [group.title, group.people.length]),
    [['Командування ескадрильї', 1], ['Вертолітна ланка Мі-8', 2], ['Вертолітна ланка Мі-2', 3], ['Загін чи ланку не вказано', 1]]);
  assert.equal(groupLeader(squadron.groups[2].people).position, 'Ком. Ланки Мі-2');
  assert.equal(groupLeader([people[1], people[0]]).position, 'Ком. змае', '«Ком. верт.» не береться за командира');
  // Дві ланки з однаковим типом не зливаються: номер лишається.
  people[4].position = 'Ком. ланки Мі-8';
  assert.deepEqual(staffTree(people)[0].groups.slice(1, 3).map(group => group.title), ['Вертолітна ланка 1 (Мі-8)', 'Вертолітна ланка 2 (Мі-8)']);
});

test('Управління бригади — першим; люди за посадою, далі за рядком', async () => {
  const { staffTree, groupByRole, SQUADRONS } = await import('../src/workspace/tables-people-core.js');
  assert.equal(SQUADRONS[0], 'Управління бригади');
  let n = 0;
  const p = (surname, position, formId, row, section = 'Управління бригади') => ({
    id: `b${++n}`, surname, position, unit: '456-brtra', sections: [section],
    entries: [{ formId, section, row }],
  });
  const people = [
    p('Аарон', 'Нач. розвідки', 'G', 17, 'Управління бригади · Штурмани'), p('Борис', 'Ст. штурман', 'G', 8), p('Вітер', 'ЗК з ЛП в/ч', 'F', 11),
    p('Гліб', 'Ком. в/ч', 'F', 7), p('Дан', 'Нач СБП', 'F', 13), p('Ель', 'ЗК в/ч', 'F', 9), p('Жук', 'Штурман', 'G', 10),
  ];
  const [brigade] = staffTree(people);
  assert.equal(brigade.title, 'Управління бригади');
  assert.equal(brigade.groups.length, 1, 'управління бригади — одна група, без поділу');
  const roles = groupByRole(brigade.groups[0].people);
  assert.deepEqual(roles.map(role => [role.title, role.people.map(item => item.surname)]), [
    ['Командування', ['Гліб', 'Ель', 'Вітер', 'Дан']],
    ['Штурмани', ['Борис', 'Аарон', 'Жук']],
  ]);
});

test('rankInsignia: зірки офіцерських погонів', async () => {
  const { rankInsignia } = await import('../src/workspace/tables-people-core.js');
  assert.deepEqual(rankInsignia('к-н'), { stars: 4, senior: false, title: 'капітан' });
  assert.deepEqual(rankInsignia('ст.л-т'), { stars: 3, senior: false, title: 'старший лейтенант' });
  assert.deepEqual(rankInsignia('п-к'), { stars: 3, senior: true, title: 'полковник' });
  assert.deepEqual(rankInsignia('м-р'), { stars: 1, senior: true, title: 'майор' });
  assert.equal(rankInsignia('ст. с-т'), null, 'сержантам зірки не малюємо');
  assert.equal(rankInsignia(''), null);
});
