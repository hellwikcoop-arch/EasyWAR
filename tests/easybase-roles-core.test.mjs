// easyBASE: реєстр ролей граф (easybase-roles-core.js). Лише вигадані підписи, назви файлів і аркушів.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  FILTER_ROLES, ROLES, ROLE_BY_ID, ROLE_DECISIONS, ROLE_STATES, STRUCTURE_ROLES, carries, columnsByRole,
  detectFolder, detectLabel, detectSheet, hoursYears, markKeyOf, normalizeRoleDecisions, roleLabel,
  sheetRoles, structureRoles,
} from '../src/workspace/easybase/easybase-roles-core.js';
import { cleanLabel, columnKey } from '../src/workspace/tables-label-core.js';

const TODAY = '2026-12-07';
let nextId = 0;
const field = (label, extra = {}) => ({ id: `C${nextId += 1}`, kind: 'text', label, ...extra });
const sheet = (labels, { fileName = 'Книга А.xlsx', name = 'БР', kind = 'roster' } = {}) => ({
  fileName, sheet: name, kind, fields: labels.map(label => (typeof label === 'string' ? field(label) : label)),
});
const columnOf = (result, label) => result.columns.find(column => column.label === cleanLabel(label));

// Кожна роль реєстру з певною чи слабкою ознакою: підпис, вид форми, інші графи аркуша.
const DETECTORS = [
  ['phone', 'Телефон'],
  ['phone', 'Моб. тел.'],
  ['personalData', 'Сімейний стан'],
  ['personalData', 'Забезп. житлом'],
  ['personalData', 'Адреса проживання'],
  ['rowNumber', '№ з/п'],
  ['rowNumber', '№ за/сп'],
  ['rowNumber', '№'],
  ['position', 'Посада'],
  ['appointDate', 'Дата призначення'],
  ['rank', 'Військове звання'],
  ['rank', 'Звання'],
  ['person', 'П.І.Б.'],
  ['person', 'Прізвище та ініціали'],
  ['unit', 'Підрозділ'],
  ['crewRole', 'Категорія', { state: 'proposed' }],
  ['klass', 'Класність'],
  ['klass', 'Клас'],
  ['birthDate', 'Дата народження'],
  ['education', 'Освіта, рік випуску'],
  ['hoursTotal', 'Загальний наліт'],
  ['hoursYear', 'Наліт за 2026'],
  ['typeHours', 'Тип-1 / Наліт'],
  ['planHours', 'План нальоту на 2026'],
  ['planFlights', 'Запланована кількість польотів на 2026'],
  ['acType', 'Наліт по типах'],
  ['acType', 'Тип літака'],
  ['combatMarks', 'Підготовка до БД / день / пму'],
  ['instructorMarks', 'Інструкторська підготовка / ніч / СМУ'],
  ['meteoLevel', 'Рівень підготовки за метеоумовами / день / ВМП'],
  ['parachuteDate', 'Стрибки з парашутом'],
  ['medicalDate', 'ЛЛК'],
  ['medicalDate', 'ВЛК'],
  ['leaveDate', 'Відпустка'],
  ['serviceYears', 'Вислуга років'],
  ['language', 'Знання іноземної мови', { state: 'proposed' }],
  ['unitCode', 'Військова частина', { kind: 'fuel' }],
  ['location', 'Дислокація', { kind: 'fuel' }],
  ['reportDate', 'Станом на', { kind: 'fuel' }],
  ['reportPeriod', 'Період', { kind: 'fuel', state: 'proposed' }],
  ['fuelReceived', 'Пальне / Отримано, т', { kind: 'fuel' }],
  ['fuelUsed', 'Пальне / Використано, кг', { kind: 'fuel' }],
  ['fuelLeft', 'Пальне / Залишок, т', { kind: 'fuel' }],
  ['fuelStart', 'Пальне / Залишок на початок місяця', { kind: 'fuel' }],
  ['avgHours', 'Наліт / Середній наліт', { kind: 'fuel' }],
  ['unitHours', 'Наліт / Загальний наліт', { kind: 'fuel' }],
  ['unitHours', 'Наліт за в/ч'],
  ['gkpDuty', 'Обов’язки у складі ГКП'],
  ['gkpControls', 'Кількість керівництв'],
  ['gkpLastControl', 'Дата крайнього керівництва'],
  ['gkpCheckDate', 'Дата перевірки', { present: ['gkpDuty'] }],
  ['gkpCourses', 'Курси', { present: ['gkpDuty'] }],
  ['gkpLevel', 'Рівень підготовки', { present: ['gkpControls'] }],
  ['flightDate', 'Дата польоту'],
  ['flightHours', 'Наліт за політ, год'],
  ['fuelNorm', 'Норма витрати, кг/год'],
  ['boardNumber', 'Бортовий номер'],
  ['fleetType', 'Тип', { present: ['boardNumber'] }],
  ['fleetState', 'Стан', { present: ['boardNumber'] }],
  ['fleetResource', 'Залишок ресурсу, год'],
  ['checkDate', 'Дата перевірки'],
  ['checkTerm', 'Строк дії, міс.'],
];

test('кожна ознака реєстру впізнає свою графу', () => {
  for (const [role, label, { kind = 'roster', present = [], state = 'confirmed' } = {}] of DETECTORS) {
    const found = detectLabel(label, { kind, present: new Set(present) });
    assert.equal(found.role, role, label);
    assert.equal(found.state, state, label);
  }
});

test('у таблиці ознак є кожна роль реєстру, яку можна розпізнати', () => {
  const covered = new Set(DETECTORS.map(([role]) => role));
  for (const entry of ROLES) {
    if (entry.detect || entry.weak) assert.ok(covered.has(entry.id), `немає перевірки для ${entry.id}`);
    else assert.equal(entry.system, true, `${entry.id} без ознак має бути службовою роллю`);
  }
});

test('реєстр: унікальні id, підписи, типи; посилання між ролями існують', () => {
  assert.ok(Object.isFrozen(ROLES));
  assert.equal(new Set(ROLES.map(entry => entry.id)).size, ROLES.length);
  for (const entry of ROLES) {
    assert.ok(Object.isFrozen(entry));
    assert.ok(entry.label, entry.id);
    assert.ok(['text', 'number', 'date', 'mark'].includes(entry.type), entry.id);
    for (const id of [...(entry.beats ?? []), ...(entry.provides ?? [])]) assert.ok(ROLE_BY_ID[id], `${entry.id} → ${id}`);
    if (entry.dateRole) assert.equal(entry.type, 'date', entry.id);
  }
  for (const id of FILTER_ROLES) assert.ok(ROLE_BY_ID[id]?.filterable, id);
  for (const list of Object.values(STRUCTURE_ROLES)) for (const id of list) assert.ok(ROLE_BY_ID[id], id);
  assert.equal(roleLabel('rank'), 'Військове звання');
  assert.equal(roleLabel('щось'), 'щось');
  assert.deepEqual(ROLE_STATES, ['confirmed', 'proposed', 'ambiguous', 'unknown', 'rejected']);
  assert.deepEqual(ROLE_DECISIONS, ['confirmed', 'rejected']);
});

test('ознаки зважають на вид форми й інші графи аркуша', () => {
  assert.equal(detectLabel('Загальний наліт', { kind: 'roster' }).role, 'hoursTotal');
  assert.equal(detectLabel('Загальний наліт', { kind: 'fuel' }).role, 'unitHours');
  assert.equal(detectLabel('Отримано', { kind: 'roster' }).role, null);
  assert.equal(detectLabel('Отримано', { kind: 'fuel' }).role, 'fuelReceived');
  assert.equal(detectLabel('Тип', { kind: 'roster' }).role, null);
  assert.equal(detectLabel('Курси', { kind: 'roster' }).role, null);
  assert.equal(detectLabel('Дата перевірки', { present: new Set(['gkpLastControl']) }).role, 'gkpCheckDate');
  assert.equal(detectLabel('Дата перевірки').role, 'checkDate');
});

test('конкретніша роль перемагає загальнішу', () => {
  assert.equal(detectLabel('Загальний наліт за 2026').role, 'hoursTotal');
  assert.equal(detectLabel('Середній наліт за 2026').role, 'avgHours');
  assert.equal(detectLabel('Інструкторська підготовка до БД').role, 'instructorMarks');
  assert.equal(detectLabel('Посада у складі ГКП').role, 'gkpDuty');
  assert.equal(detectLabel('Залишок ресурсу', { kind: 'fuel' }).role, 'fleetResource');
  assert.equal(detectLabel('Залишок на початок', { kind: 'fuel' }).role, 'fuelStart');
});

test('стани: підтверджено, пропозиція, кілька ролей, не визначено', () => {
  assert.equal(detectLabel('Військове звання').state, 'confirmed');
  assert.equal(detectLabel('Категорія').state, 'proposed');
  const several = detectLabel('Посада, звання');
  assert.equal(several.state, 'ambiguous');
  assert.deepEqual(several.candidates, ['position', 'rank']);
  assert.match(several.ambiguity, /Посада.*Військове звання/u);
  const grid = detectLabel('Класність / 1 клас');
  assert.equal(grid.role, 'klass');
  assert.equal(grid.state, 'ambiguous');
  assert.equal(grid.klassLevel, '1 клас');
  assert.match(grid.ambiguity, /позначку підготовки/u);
  const nothing = detectLabel('Примітка');
  assert.deepEqual([nothing.role, nothing.state, nothing.candidates], [null, 'unknown', []]);
});

test('ознаки читають підпис без грифа; «дск» усередині слова не заважає', () => {
  assert.equal(detectLabel('ДСК / Військове звання').role, 'rank');
  assert.equal(detectLabel('Наліт / Для службового користування / 2026').year, 2026);
  assert.equal(detectLabel('Подскарбій').role, null);
});

test('сітки позначок отримують ключ день/ніч × ПМУ/СМУ/мінімум', () => {
  assert.equal(detectLabel('Підготовка до БД / день / пму').markKey, 'dayPmu');
  assert.equal(detectLabel('Підготовка до БД / ніч / СМУ').markKey, 'nightSmu');
  assert.equal(detectLabel('Рівень підготовки за метеоумовами / Ніч / ВМП').markKey, 'nightMin');
  assert.equal(markKeyOf('ДСМУ'), 'daySmu');
  assert.equal(markKeyOf('НПМУ'), 'nightPmu');
  assert.equal(markKeyOf('день / мін'), 'dayMin');
  assert.equal(markKeyOf('пму'), null);
  assert.equal(markKeyOf('Звання'), null);
});

test('наліт на типі запам’ятовує тип; графа другого рядка бере роль першої', () => {
  assert.equal(detectLabel('Тип-1 / Наліт').acType, 'Тип-1');
  assert.equal(detectLabel('Тип-2, Тип-3 / наліт').role, 'typeHours');
  const second = detectLabel('Наліт по типах (2-й рядок)');
  assert.equal(second.role, 'acType');
  assert.equal(second.secondRow, true);
  assert.equal(detectLabel('Наліт по типах').secondRow, false);
});

test('телефони виключено зовсім, і рішення їх не повертає', () => {
  const result = detectSheet(sheet(['П.І.Б.', 'Телефон', 'Моб. телефон', 'Тел.']), {
    today: TODAY,
    decisions: { roles: { [columnKey('Книга А.xlsx', 'БР', 'Телефон')]: 'confirmed' } },
  });
  for (const label of ['Телефон', 'Моб. телефон', 'Тел.']) {
    const column = columnOf(result, label);
    assert.equal(column.excluded, true, label);
    assert.equal(column.decided, null, label);
    assert.equal(carries(column), false, label);
  }
  assert.deepEqual(result.roles.filter(role => role === 'phone'), []);
  assert.equal(columnsByRole(result.columns).phone, undefined);
});

test('особисті графи позначено, значень із них ніхто не бере', () => {
  const result = detectSheet(sheet(['П.І.Б.', 'Сімейний стан', 'Забезп. житлом']), { today: TODAY });
  for (const label of ['Сімейний стан', 'Забезп. житлом']) {
    const column = columnOf(result, label);
    assert.equal(column.personal, true, label);
    assert.equal(column.excluded, false, label);
    assert.equal(carries(column), false, label);
  }
  assert.ok(!result.roles.includes('personalData'));
  assert.equal(columnOf(result, 'П.І.Б.').personal, false);
});

test('рішення користувача переважають розпізнавання', () => {
  const book = sheet(['Категорія', 'Посада, звання', 'Військове звання', 'Примітка']);
  const decisions = {
    roles: {
      [columnKey('Книга А.xlsx', 'БР', 'Категорія')]: 'confirmed',
      [columnKey('Книга А.xlsx', 'БР', 'Посада, звання')]: 'confirmed',
      [columnKey('Книга А.xlsx', 'БР', 'Військове звання')]: 'rejected',
      [columnKey('Книга А.xlsx', 'БР', 'Примітка')]: 'confirmed',
    },
  };
  const result = detectSheet(book, { today: TODAY, decisions });
  const category = columnOf(result, 'Категорія');
  assert.deepEqual([category.role, category.state, category.decided], ['crewRole', 'confirmed', 'confirmed']);
  assert.deepEqual(category.detected, { role: 'crewRole', state: 'proposed' });
  const several = columnOf(result, 'Посада, звання');
  assert.deepEqual([several.role, several.state], ['position', 'confirmed']);
  const rank = columnOf(result, 'Військове звання');
  assert.deepEqual([rank.role, rank.state, rank.decided], ['rank', 'rejected', 'rejected']);
  assert.equal(carries(rank), false);
  assert.ok(!result.roles.includes('rank'));
  const note = columnOf(result, 'Примітка');
  assert.deepEqual([note.role, note.state, note.decided], [null, 'unknown', null]);
});

test('відхилена роль не повертається, навіть коли підпис отримав гриф чи графу пересунули', () => {
  const decisions = { roles: { [columnKey('Книга А.xlsx', 'БР', 'Військове звання')]: 'rejected' } };
  const moved = sheet(['П.І.Б.', 'Посада', 'Військове звання (ДСК)']);
  const result = detectSheet(moved, { today: TODAY, decisions });
  const rank = columnOf(result, 'Військове звання');
  assert.equal(rank.detected.state, 'confirmed');
  assert.equal(rank.state, 'rejected');
  assert.equal(carries(rank), false);
});

test('normalizeRoleDecisions лишає тільки confirmed / rejected', () => {
  assert.deepEqual(normalizeRoleDecisions({ a: 'confirmed', b: 'rejected', c: 'maybe', d: 1, '': 'confirmed' }), { a: 'confirmed', b: 'rejected' });
  assert.deepEqual(normalizeRoleDecisions(null), {});
  assert.deepEqual(normalizeRoleDecisions(['confirmed']), {});
  assert.deepEqual(normalizeRoleDecisions({ ['x'.repeat(401)]: 'confirmed' }), {});
});

test('будова форми дає свої ролі: розділи, аркуші, звіт ПММ', () => {
  assert.deepEqual(structureRoles('roster'), ['unit', 'crewRole']);
  assert.deepEqual(structureRoles('training'), ['unit']);
  assert.deepEqual(structureRoles('fuel'), ['reportDate']);
  assert.deepEqual(structureRoles('unknown'), []);
  const roster = detectSheet(sheet(['П.І.Б.', 'Військове звання']), { today: TODAY });
  assert.ok(roster.roles.includes('unit') && roster.roles.includes('crewRole'));
  assert.ok(roster.roles.includes('person') && roster.roles.includes('vacant'), 'П.І.Б. забезпечує вакантні посади');
  const training = detectSheet(sheet(['Прізвище та ініціали'], { name: 'ТрАЕ', kind: 'training' }), { today: TODAY });
  assert.ok(training.roles.includes('unit') && !training.roles.includes('crewRole'));
  const fuel = detectSheet(sheet(['Військова частина'], { name: 'Лист1', kind: 'fuel' }), { today: TODAY });
  assert.ok(fuel.roles.includes('reportDate'));
  const medical = detectSheet(sheet(['П.І.Б.', 'ЛЛК']), { today: TODAY });
  assert.ok(medical.roles.includes('medicalStatus'), 'ЛЛК забезпечує стан ЛЛК');
});

test('роки нальоту: hoursYear — найпізніший рік не пізніше сьогоднішнього, hoursYearPrev — рік перед ним', () => {
  assert.deepEqual(hoursYears([2024, 2025, 2026, 2027], TODAY), { hoursYear: 2026, hoursYearPrev: 2025, current: 2026 });
  assert.deepEqual(hoursYears([2024, 2026], TODAY), { hoursYear: 2026, hoursYearPrev: null, current: 2026 });
  assert.deepEqual(hoursYears([2025], '2026-01-02'), { hoursYear: 2025, hoursYearPrev: null, current: 2026 });
  assert.deepEqual(hoursYears([], TODAY), { hoursYear: null, hoursYearPrev: null, current: 2026 });
  assert.deepEqual(hoursYears([2030, 2027]), { hoursYear: 2030, hoursYearPrev: null, current: null });
  const folder = detectFolder([
    sheet(['П.І.Б.', 'Наліт за 2025', 'Наліт за 2026', 'Наліт за 2027', 'Наліт за 2023']),
    sheet(['Прізвище та ініціали', 'наліт у 2026 році', 'План нальоту на 2026', 'План нальоту на 2025', 'План нальоту'], { name: 'ТрАЕ', kind: 'training' }),
  ], { today: TODAY });
  assert.deepEqual(folder.years, { hoursYear: 2026, hoursYearPrev: 2025, current: 2026 });
  const [roster, training] = folder.sheets;
  assert.equal(columnOf(roster, 'Наліт за 2026').role, 'hoursYear');
  assert.equal(columnOf(roster, 'Наліт за 2025').role, 'hoursYearPrev');
  for (const label of ['Наліт за 2027', 'Наліт за 2023']) {
    const column = columnOf(roster, label);
    assert.deepEqual([column.role, column.state, column.note], [null, 'unknown', 'other-year'], label);
  }
  assert.equal(columnOf(training, 'наліт у 2026 році').role, 'hoursYear');
  assert.deepEqual([columnOf(training, 'План нальоту на 2026').role, columnOf(training, 'План нальоту на 2026').state], ['planHours', 'confirmed']);
  assert.equal(columnOf(training, 'План нальоту на 2025').role, null);
  assert.deepEqual([columnOf(training, 'План нальоту').role, columnOf(training, 'План нальоту').state], ['planHours', 'proposed']);
});

test('detectFolder: ключі граф, повтори «#2», вхід у вигляді відповіді читача', () => {
  const result = detectFolder([{
    fileName: 'Книга Б.xlsx', sheet: 'БР (ДСК)',
    layout: {
      kind: 'roster',
      fields: [
        { id: 'B', kind: 'text', label: '№ з/п' },
        { id: 'E', kind: 'text', key: true, label: 'П.І.Б.' },
        { id: 'H', kind: 'text', label: 'Наліт по типах' },
        { id: 'H+1', kind: 'text', label: 'Наліт по типах (2-й рядок)' },
        { id: 'K', kind: 'date', label: 'ЛЛК' },
        { id: 'L', kind: 'date', label: 'ЛЛК' },
        { kind: 'text', label: 'без id' },
      ],
    },
  }], { today: TODAY });
  const [only] = result.sheets;
  assert.equal(only.sheet, 'БР');
  assert.equal(only.kind, 'roster');
  assert.equal(only.tableKey, 'книга б.xlsx|бр');
  assert.deepEqual(only.columns.map(column => column.key), [
    'книга б.xlsx|бр|№ з/п',
    'книга б.xlsx|бр|п.і.б.',
    'книга б.xlsx|бр|наліт по типах',
    'книга б.xlsx|бр|наліт по типах (2-й рядок)',
    'книга б.xlsx|бр|ллк',
    'книга б.xlsx|бр|ллк#2',
  ]);
  assert.equal(only.columns[1].isKey, true);
  assert.equal(only.columns[4].kind, 'date');
  const byRole = columnsByRole(only.columns);
  assert.deepEqual(byRole.acType.map(column => column.id), ['H', 'H+1']);
  assert.deepEqual(byRole.medicalDate.map(column => column.id), ['K', 'L']);
  assert.deepEqual(sheetRoles(only.columns, 'roster'), ['rowNumber', 'person', 'vacant', 'unit', 'crewRole', 'acType', 'medicalDate', 'medicalStatus']);
  assert.deepEqual(detectFolder(null).sheets, []);
  assert.deepEqual(detectSheet({ fileName: 'x.xlsx' }).columns, []);
});

test('реєстр погоджується з сьогоднішніми виразами дашборда (tables-dashboard-core.js)', () => {
  const source = readFileSync(new URL('../src/workspace/tables-dashboard-core.js', import.meta.url), 'utf8');
  const literal = name => {
    const match = new RegExp(`^const ${name} = /(.+)/([a-z]*);$`, 'mu').exec(source);
    assert.ok(match, `${name} у tables-dashboard-core.js`);
    return new RegExp(match[1], match[2]);
  };
  const lower = label => label.toLocaleLowerCase('uk');
  const cases = [
    ['FLIGHT_TOTAL', 'roster', 'hoursTotal', ['Загальний наліт', 'Загальний наліт за 2026']],
    ['FLIGHT_YEAR', 'roster', 'hoursYear', ['Наліт за 2026', 'наліт у 2026 році', 'Наліт / 2026']],
    ['FUEL_LEFT', 'fuel', 'fuelLeft', ['Пальне / Залишок, т', 'Наявність, т']],
    ['FUEL_IN', 'fuel', 'fuelReceived', ['Пальне / Отримано, т', 'Надійшло', 'Прибуло, т']],
    ['FUEL_OUT', 'fuel', 'fuelUsed', ['Пальне / Використано, кг', 'Витрачено', 'Видано']],
    ['RANK', 'roster', 'rank', ['Звання', 'Військове звання']],
    ['CLASS', 'roster', 'klass', ['Клас', 'Класність']],
    ['MEDICAL', 'roster', 'medicalDate', ['ЛЛК', 'ВЛК', 'Дата ЛЛК']],
  ];
  for (const [name, kind, role, labels] of cases) {
    const pattern = literal(name);
    for (const label of labels) {
      const text = name === 'CLASS' ? lower(label).trim() : lower(label);
      assert.ok(pattern.test(text), `${name} бачить «${label}»`);
      assert.equal(detectLabel(label, { kind }).role, role, `${name}: «${label}»`);
    }
  }
  // «Наліт» без року й без «загальний» дашборд бере лише тоді, коли інших граф нальоту нема; реєстр —
  // так само: пропозиція «Загальний наліт», якщо на аркуші немає іншого нальоту.
  assert.ok(literal('FLIGHT').test('наліт'));
  assert.deepEqual([detectLabel('Наліт').role, detectLabel('Наліт').state], ['hoursTotal', 'proposed']);
});

test('просто «Наліт»: пропозиція «Загальний наліт», лише коли на аркуші немає іншого нальоту', () => {
  for (const label of ['Наліт', 'Наліт, год', 'Наліт (год.)', 'наліт годин']) {
    const alone = columnOf(detectSheet(sheet(['П.І.Б.', label]), { today: TODAY }), label);
    assert.deepEqual([alone.role, alone.state], ['hoursTotal', 'proposed'], label);
    assert.equal(carries(alone), true, `${label}: дає роль модулям`);
  }
  for (const other of ['Загальний наліт', 'Наліт за 2026', 'Тип-1 / Наліт', 'Наліт за політ']) {
    const result = detectSheet(sheet(['П.І.Б.', other, 'Наліт']), { today: TODAY });
    assert.deepEqual([columnOf(result, 'Наліт').role, columnOf(result, 'Наліт').state], [null, 'unknown'], `поруч «${other}»`);
  }
  assert.equal(detectLabel('Наліт', { kind: 'fuel' }).role, null, 'у книзі ПММ — ні');
  assert.equal(detectLabel('Наліт у польотах на полігон').role, null, 'інший текст — ні');
  // Пропозиція не вмикає й не вимикає умов `needs` інших граф.
  const gkp = detectSheet(sheet(['П.І.Б.', 'Наліт', 'Дата перевірки']), { today: TODAY });
  assert.equal(columnOf(gkp, 'Дата перевірки').role, 'checkDate');
});

test('«<тип> / Наліт у <рік>» — наліт на типі за цей рік (yearRole), роки теки — і з таких граф', () => {
  const result = detectFolder([sheet(['Прізвище та ініціали', 'Ан-26 / Наліт у 2026 році', 'Ан-24, Мі-8 / Наліт у 2025 році',
    'Тип-1 / Наліт у 2019 році', 'Тип-1 / Наліт'], { kind: 'training', name: '1 ае' })], { today: TODAY });
  assert.deepEqual(result.years, { hoursYear: 2026, hoursYearPrev: 2025, current: 2026 });
  const [, current, previous, old, total] = result.sheets[0].columns;
  assert.deepEqual([current.role, current.year, current.yearRole, current.acType], ['typeHours', 2026, 'hoursYear', 'Ан-26']);
  assert.deepEqual([previous.role, previous.year, previous.yearRole, previous.acType], ['typeHours', 2025, 'hoursYearPrev', 'Ан-24, Мі-8']);
  assert.deepEqual([old.role, old.yearRole, old.note], ['typeHours', undefined, 'other-year']);
  assert.deepEqual([total.role, total.year, total.yearRole], ['typeHours', undefined, undefined]);
});

test('рік у заголовку «Кількість керівництв <рік>» — рік графи ГКП (а не «сьогодні»)', () => {
  assert.deepEqual(['Кількість керівництв 2025', 'Кількість керівництв у 2026 році', 'Кількість керівництв']
    .map(label => [detectLabel(label).role, detectLabel(label).year]), [['gkpControls', 2025], ['gkpControls', 2026], ['gkpControls', undefined]]);
});

test('чисті ядра easyBASE без DOM, «зараз», сховищ і мережі', () => {
  for (const path of [
    '../src/workspace/tables-label-core.js',
    '../src/workspace/easybase/easybase-text-core.js',
    '../src/workspace/easybase/easybase-roles-core.js',
  ]) {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    for (const banned of [/Date\.now\(/u, /new Date\(\)/u, /localStorage|sessionStorage|indexedDB/u, /\bfetch\(/u, /https:\/\//u, /innerHTML|document\.|window\./u]) {
      assert.doesNotMatch(source, banned, `${path}: ${banned}`);
    }
  }
});
