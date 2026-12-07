// easyBASE: як читати текст клітинок (easybase-text-core.js). Лише вигадані рядки.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  KLASSES, RANK_CODES, acTypesOf, dateOf, foldLookalikes, isEmptyCell, klassOf, leaveOf, markOf, matchText,
  medicalDateOf, normRank, parachuteOf, parseDate, parseHours, parseNumber, rankWords, romanMonth,
  stripAmbulatory, typeKey, unitHoursOf,
} from '../src/workspace/easybase/easybase-text-core.js';
import { BIRTH_PIVOT, parseBirth } from '../src/workspace/person-identity-core.js';
import { rankFull } from '../src/workspace/tables-people-core.js';
import { aircraftName } from '../src/workspace/tables-aircraft-core.js';
import { foldLookalikes as labelFold } from '../src/workspace/tables-label-core.js';

test('foldLookalikes — та сама функція, що в tables-label-core.js', () => {
  assert.equal(foldLookalikes, labelFold);
  assert.equal(matchText("  ЛЛK  Обов'язки "), 'ллк обов’язки');
});

test('isEmptyCell: порожньо, пробіли або сама риска', () => {
  for (const value of ['', '   ', '-', '–', '—', '−', ' - ', null, undefined]) assert.equal(isEmptyCell(value), true, String(value));
  for (const value of ['0', 'х', '--', '1']) assert.equal(isEmptyCell(value), false, value);
});

test('дати дд.мм.рррр і дд.мм.рр, з пробілами й переносом рядка', () => {
  assert.equal(parseDate('11.06.1970'), '1970-06-11');
  assert.equal(parseDate('1.6.1970'), '1970-06-01');
  assert.equal(parseDate('11.06. \n 1970'), '1970-06-11');
  assert.equal(parseDate('11 . 06 . 1970'), '1970-06-11');
  assert.equal(parseDate('11.06.1970 р.'), '1970-06-11');
  assert.equal(parseDate('11.06.1970 року'), '1970-06-11');
  assert.equal(parseDate('11.06.1970.'), '1970-06-11');
  assert.equal(parseDate('2026-03-05'), '2026-03-05');
});

test('двозначний рік: для решти дат — 20рр', () => {
  assert.equal(parseDate('05.03.26'), '2026-03-05');
  assert.equal(parseDate('05.03.87'), '2087-03-05');
  assert.equal(parseDate('05.03.05'), '2005-03-05');
});

test('двозначний рік народження: до BIRTH_PIVOT включно — 20рр, далі — 19рр', () => {
  assert.equal(BIRTH_PIVOT, 10);
  assert.equal(parseDate('05.03.10', { birth: true }), '2010-03-05');
  assert.equal(parseDate('05.03.11', { birth: true }), '1911-03-05');
  assert.equal(parseDate('05.03.87', { birth: true }), '1987-03-05');
  assert.equal(parseDate('05.03.00', { birth: true }), '2000-03-05');
});

test('дата народження читається так само, як parseBirth (одне правило BIRTH_PIVOT)', () => {
  for (const value of ['05.03.10', '05.03.11', '05.03.87', '5.3.05', '11.06.1970', '29.02.1988', '29.02.1989', '31.04.90', '01.01.1899', 'невідомо']) {
    assert.equal(parseDate(value, { birth: true }), parseBirth(value), value);
  }
  // Де parseBirth (EasyFLY, строгий) дату не бачить, easyBASE бачить ту саму дату з пробілами чи
  // переносом; ідентичність особи в easyBASE береться саме з цієї дати (easybase-data-core.js).
  for (const value of ['11.06. 1970', '11.06.\n1970', '11 .06.1970', ' 11 . 06 . 70 ']) {
    assert.equal(parseBirth(value), null, JSON.stringify(value));
    assert.equal(parseDate(value, { birth: true }), '1970-06-11', JSON.stringify(value));
  }
});

test('неможлива дата → null з поясненням, ніколи не «підправлена»', () => {
  for (const value of ['29.02.26', '31.04.2026', '1.1.197', '00.01.2026', '01.13.2026', '01.01.1899', '01.01.2101', '2026-02-30', '32.01.2026']) {
    assert.deepEqual(dateOf(value), { value: null, problem: 'impossible' }, value);
  }
  assert.deepEqual(dateOf('29.02.2028'), { value: '2028-02-29', problem: null });
  assert.deepEqual(dateOf('невідомо'), { value: null, problem: 'not-a-date' });
  assert.deepEqual(dateOf('2026'), { value: null, problem: 'not-a-date' });
  assert.deepEqual(dateOf('-'), { value: null, problem: 'empty' });
  assert.deepEqual(dateOf(''), { value: null, problem: 'empty' });
  assert.deepEqual(dateOf(null), { value: null, problem: 'empty' });
});

test('числа: апостроф, хвіст «т», тонкі й нерозривні пробіли', () => {
  assert.equal(parseNumber("131'"), 131);
  assert.equal(parseNumber("1'250"), 1250);
  assert.equal(parseNumber('55т'), 55);
  assert.equal(parseNumber('55 т'), 55);
  assert.equal(parseNumber('12,5 т.'), 12.5);
  assert.equal(parseNumber('12.5'), 12.5);
  assert.equal(parseNumber('1 250,5'), 1250.5);
  assert.equal(parseNumber('1 250'), 1250);
  assert.equal(parseNumber('1 250'), 1250);
  assert.equal(parseNumber('1 250'), 1250);
  assert.equal(parseNumber('−5'), -5);
  assert.equal(parseNumber('-5'), -5);
  assert.equal(parseNumber('0'), 0);
});

test('числа: «-» чи порожньо → null, ніколи не 0; не число → null', () => {
  for (const value of ['-', '–', '—', '', '  ', null, undefined, '12/3', '3а', 'тонна', '1.2.3', '12 34', '05.03.2026']) {
    assert.equal(parseNumber(value), null, String(value));
  }
});

test('години Г:ХХ → години', () => {
  assert.equal(parseHours('384:50'), 384 + 50 / 60);
  assert.equal(parseHours('0:30'), 0.5);
  assert.equal(parseHours('10:20:30'), 10 + 20 / 60 + 30 / 3600);
  assert.equal(parseHours('12,5'), 12.5);
  assert.equal(parseHours('1:5'), null);
  assert.equal(parseHours('1:60'), null);
  assert.equal(parseHours('-'), null);
});

test('звання в одному написанні через rankFull', () => {
  for (const [value, code] of [
    ['ст.л-т', 'ст. л-т'],
    ['ст. л-т', 'ст. л-т'],
    ['ст. \nл-т', 'ст. л-т'],
    ['Старший лейтенант', 'ст. л-т'],
    ['л-нт', 'л-т'],
    ['підп-к', 'п/п-к'],
    ['п/п-к', 'п/п-к'],
    ['кап.', 'к-н'],
    ['к-н', 'к-н'],
    ['k-н', 'к-н'],
    ['полк.', 'п-к'],
    ['м-р.', 'м-р'],
    ['старшина', 'ст-на'],
    ['майстер-сержант', 'м-с-т'],
    ['мл.с-т', 'мл. с-т'],
    ['головний сержант', 'гол. с-т'],
  ]) assert.equal(normRank(value), code, value);
  assert.equal(normRank('генерал-майор'), 'генерал-майор');
  assert.equal(normRank('  невідоме   звання '), 'невідоме звання');
  assert.equal(normRank('-'), null);
  assert.equal(normRank(''), null);
  assert.equal(rankWords('кап.'), 'капітан');
  assert.equal(rankWords(''), '');
  for (const code of RANK_CODES) {
    assert.notEqual(rankFull(code), code, `rankFull знає ${code}`);
    assert.equal(normRank(code), code);
    assert.equal(normRank(rankFull(code)), code);
  }
});

test('клас льотчика', () => {
  for (const [value, klass] of [
    ['1', '1 клас'],
    ['1 клас', '1 клас'],
    ['2 кл.', '2 клас'],
    ['1-й клас', '1 клас'],
    ['льотчик 1 класу', '1 клас'],
    ['3кл', '3 клас'],
    ['ІІ клас', '2 клас'],
    ['II клас', '2 клас'],
    ['б/к', 'без класу'],
    ['бк', 'без класу'],
    ['б.к.', 'без класу'],
    ['без кл.', 'без класу'],
    ['без класу', 'без класу'],
    ['Снайпер', 'снайпер'],
    ['льотчик-снайпер', 'снайпер'],
  ]) assert.equal(klassOf(value), klass, value);
  for (const value of ['VII', '4', '', '-', 'клас']) assert.equal(klassOf(value), null, value);
  assert.deepEqual(KLASSES, ['снайпер', '1 клас', '2 клас', '3 клас', 'без класу']);
});

test('римські місяці й позначки сітки', () => {
  assert.equal(romanMonth('I'), 1);
  assert.equal(romanMonth('IV'), 4);
  assert.equal(romanMonth('ХІІ'), 12);
  assert.equal(romanMonth('xi.'), 11);
  assert.equal(romanMonth('XIII'), null);
  assert.equal(romanMonth('5'), null);
  assert.equal(romanMonth(''), null);
  assert.deepEqual(markOf('ІХ'), { marked: true, month: 9 });
  assert.deepEqual(markOf('+'), { marked: true, month: null });
  assert.deepEqual(markOf('-'), { marked: false, month: null });
  assert.deepEqual(markOf('0'), { marked: false, month: null });
  assert.deepEqual(markOf(''), { marked: false, month: null });
});

test('типи ПС: відомі — через tables-aircraft-core.js, з нальотом', () => {
  assert.deepEqual(acTypesOf('Мі-2-15, Мі-8-599'), [
    { key: 'mi-2', name: aircraftName('mi-2'), hours: 15, known: true },
    { key: 'mi-8', name: aircraftName('mi-8'), hours: 599, known: true },
  ]);
});

test('типи ПС: невідомі — за ключем без різниці латиниці й кирилиці', () => {
  assert.equal(typeKey('BE-76'), typeKey('ВЕ 76'));
  assert.deepEqual(acTypesOf('BE-76-12, ВЕ-76 – 20'), [{ key: 'ВЕ76', name: 'BE-76', hours: 20, known: false }]);
  assert.deepEqual(acTypesOf('Тип-1 – 4'), [{ key: 'ТИП1', name: 'Тип-1', hours: 4, known: false }]);
  assert.deepEqual(acTypesOf('Тип-1'), [{ key: 'ТИП1', name: 'Тип-1', hours: null, known: false }]);
  assert.deepEqual(acTypesOf('АК1-15'), [{ key: 'АК1', name: 'АК1', hours: 15, known: false }]);
  assert.deepEqual(acTypesOf('Тип-2: 7:30'), [{ key: 'ТИП2', name: 'Тип-2', hours: 7.5, known: false }]);
  assert.equal(acTypesOf('АТ3, АТ-3').length, 1);
  assert.equal(acTypesOf('Robinson-44, R-44-30').length, 2);
  assert.deepEqual(acTypesOf('Ан-26 – 4959,5'), [{ key: 'an-26', name: aircraftName('an-26'), hours: 4959.5, known: true }]);
  assert.deepEqual(acTypesOf('Ан-26 – 1200,25, Л-39 – 80').map(item => [item.key, item.hours]), [['an-26', 1200.25], ['l-39', 80]]);
  assert.deepEqual(acTypesOf('Тип-1 – 12,5'), [{ key: 'ТИП1', name: 'Тип-1', hours: 12.5, known: false }]);
  assert.deepEqual(acTypesOf('-'), []);
  assert.deepEqual(acTypesOf(''), []);
});

test('наліт кількох частин в одній клітинці: за номерами частин аркуша', () => {
  const codes = ['А0001', 'А0002', 'А0003'];
  assert.deepEqual(unitHoursOf('А0001 -12:30 , А0002-4:10', codes), [
    { code: 'А0001', first: 12.5, second: null }, { code: 'А0002', first: 4 + 10 / 60, second: null },
  ]);
  assert.deepEqual(unitHoursOf('А0003 - 40:00/10:00', codes), [{ code: 'А0003', first: 40, second: 10 }]);
  assert.deepEqual(unitHoursOf('a0002 – 12,5 / 2,5', codes), [{ code: 'А0002', first: 12.5, second: 2.5 }], 'латинська «a», десяткова кома');
  assert.deepEqual(unitHoursOf('А0001 —\n7', codes), [{ code: 'А0001', first: 7, second: null }]);
  assert.deepEqual(unitHoursOf('А00011 - 5, ХА0001 - 6', codes), [], 'номер — лише окремим словом');
  assert.deepEqual(unitHoursOf('А0004 - 5', codes), [], 'номер, якого немає в графі «Військова частина», — ні');
  assert.deepEqual(unitHoursOf('А0001 уточнюється', codes), []);
  assert.deepEqual(unitHoursOf('12:30', codes), []);
  assert.deepEqual(unitHoursOf('', codes), []);
  assert.deepEqual(unitHoursOf('А0001 - 5'), []);
});

test('ЛЛК: «амбул.» знімається, дата всередині тексту знаходиться', () => {
  assert.deepEqual(stripAmbulatory('амбул.\n06.01.26'), { text: '06.01.26', ambulatory: true });
  assert.deepEqual(stripAmbulatory('18.12.2025'), { text: '18.12.2025', ambulatory: false });
  assert.deepEqual(medicalDateOf('амбул. 06.01.26'), { value: '2026-01-06', problem: null, ambulatory: true });
  assert.deepEqual(medicalDateOf('18.12.2025'), { value: '2025-12-18', problem: null, ambulatory: false });
  assert.deepEqual(medicalDateOf('ЛЛК 18.12.2025'), { value: '2025-12-18', problem: null, ambulatory: false });
  assert.deepEqual(medicalDateOf('31.02.2026'), { value: null, problem: 'impossible', ambulatory: false });
  assert.deepEqual(medicalDateOf('-'), { value: null, problem: 'empty', ambulatory: false });
});

test('стрибки з парашутом: «звільн…» — звільнений, дата, рік, порожньо, помилка', () => {
  assert.deepEqual(parachuteOf('Звільнений'), { status: 'exempt', value: null, year: null, problem: null });
  assert.deepEqual(parachuteOf('звільнена ЛЛК'), { status: 'exempt', value: null, year: null, problem: null });
  assert.deepEqual(parachuteOf('12.05.2026'), { status: 'date', value: '2026-05-12', year: 2026, problem: null });
  assert.deepEqual(parachuteOf('2025 р.'), { status: 'year', value: null, year: 2025, problem: null });
  assert.deepEqual(parachuteOf('-'), { status: 'empty', value: null, year: null, problem: null });
  assert.deepEqual(parachuteOf('31.02.26'), { status: 'invalid', value: null, year: null, problem: 'impossible' });
  assert.deepEqual(parachuteOf('не стрибав'), { status: 'invalid', value: null, year: null, problem: 'not-a-date' });
});

test('відпустка: порожньо чи «-» — даних немає (null), лише дата — без тривалості, дата з кількістю діб — обидва', () => {
  for (const value of ['', '  ', '-', '–', '—', null, undefined]) {
    assert.deepEqual(leaveOf(value), { value: null, problem: 'empty' }, JSON.stringify(value));
  }
  assert.deepEqual(leaveOf('01.07.2026'), { value: { start: '2026-07-01', days: null }, problem: null });
  assert.deepEqual(leaveOf('01.07. \n2026 р.'), { value: { start: '2026-07-01', days: null }, problem: null }, 'пробіли й перенос — як у dateOf');
  // Тривалість — ціле число діб після дати (як «Відпустка» показується в easyBASE: «01.07.2026, 20 діб»).
  for (const [value, days] of [['01.07.2026, 20 діб', 20], ['01.07.2026 (14 днів)', 14], ['01.07.2026 на 24 доби', 24],
    ['01.07.26 - 30 дн.', 30], ['01.07.2026;\n1 доба', 1], ['01.07.2026 15 д.', 15], ['01.07.2026 р., 10 діб', 10]]) {
    assert.deepEqual(leaveOf(value), { value: { start: '2026-07-01', days }, problem: null }, JSON.stringify(value));
  }
  // Не вгадуємо: неможлива дата чи кількість діб, інший текст — даних немає з поясненням.
  assert.deepEqual(leaveOf('31.04.2026, 10 діб'), { value: null, problem: 'impossible' });
  assert.deepEqual(leaveOf('01.07.2026, 0 діб'), { value: null, problem: 'impossible' });
  assert.deepEqual(leaveOf('01.07.2026, 400 діб'), { value: null, problem: 'impossible' });
  assert.deepEqual(leaveOf('у відпустці'), { value: null, problem: 'not-a-date' });
  assert.deepEqual(leaveOf('20 діб'), { value: null, problem: 'not-a-date' });
  assert.deepEqual(leaveOf('01.07.2026, 20 годин'), { value: null, problem: 'not-a-date' });
  assert.deepEqual(leaveOf('01.07.2026 - 20.07.2026'), { value: null, problem: 'not-a-date' }, 'проміжок дат — не тривалість у добах');
});
