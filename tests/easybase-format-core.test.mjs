// easyBASE: запис чисел, годин, дат і відмінків (src/workspace/easybase/easybase-format-core.js).
// Очікування перенесено з тестів прототипу easyBASE (core.test.mjs, «запис чисел, годин і дат»);
// дати — рядки «рррр-мм-дд», без «зараз».
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../src/workspace/easybase/easybase-format-core.js';

const NBSP = ' ';
const GROUP = ' ';

test('розряди — нерозривним пробілом звичайної ширини, кома, справжній мінус', () => {
  assert.equal(F.GROUP, GROUP);
  assert.equal(F.NBSP, NBSP);
  assert.notEqual(F.GROUP, ' ', 'вузький пробіл у шрифті дашборда майже не видно');
  assert.equal(F.num(1234567.891, 1), `1${GROUP}234${GROUP}567,9`);
  assert.deepEqual(
    [F.num(0), F.num(999), F.num(1000), F.num(43.7, 1), F.num(55, 1), F.num(-5), F.num(-0.04, 1), F.num(NaN)],
    ['0', '999', `1${GROUP}000`, '43,7', '55', '−5', '0', '—'],
  );
  assert.deepEqual([F.num(Infinity), F.num('12'), F.num(null), F.num(undefined)], ['—', '—', '—', '—']);
  assert.equal(F.num(-1234.5, 1), `−1${GROUP}234,5`);
});

test('години «Г:ХХ», сума годин, тонни, відсотки', () => {
  assert.deepEqual([F.hours(0), F.hours(1.5), F.hours(5677.5), F.hours(0.999), F.hours(12345.25)],
    ['0:00', '1:30', '5677:30', '1:00', '12345:15']);
  assert.deepEqual([F.hours(-1.25), F.hours(-0.001), F.hours(NaN)], ['−1:15', '0:00', '—']);
  assert.equal(F.hoursSum(93836.5), `93${GROUP}837${NBSP}год`);
  assert.equal(F.hoursKpi(9999.5), '9999:30');
  assert.equal(F.hoursKpi(10000), `10${GROUP}000${NBSP}год`);
  assert.equal(F.tons(90.7), `90,7${NBSP}т`);
  assert.equal(F.tons(1200), `1${GROUP}200${NBSP}т`);
  assert.deepEqual([F.percent(0.125, 1), F.percent(0.87), F.percent(1)], [`12,5${NBSP}%`, `87${NBSP}%`, `100${NBSP}%`]);
  assert.equal(F.percentKpi(0.873), '87%');
  assert.deepEqual([F.signedPercent(0.058), F.signedPercent(-0.432), F.signedPercent(0)], [`+5,8${NBSP}%`, `−43,2${NBSP}%`, `0${NBSP}%`]);
  assert.equal(F.signedPercent(0.0004), `0${NBSP}%`, 'менше за 0,05 % — без знака');
});

test('дати, час, діапазон і місяці', () => {
  assert.deepEqual([F.date('2026-12-07'), F.date('2027-02-28'), F.date('x')], ['07.12.2026', '28.02.2027', '—']);
  assert.deepEqual([F.date('2026-02-30'), F.date(null), F.date('07.12.2026')], ['—', '—', '—']);
  assert.equal(F.dateTime('2026-12-03T11:55'), '03.12.2026 11:55');
  assert.equal(F.rangeText('2026-11-01', '2027-02-28'), '01.11.2026–28.02.2027');
  assert.deepEqual([F.monthShort('2026-06'), F.monthLong('2026-06'), F.monthShort('2026-12')], ['чер', 'червень 2026', 'гру']);
  assert.equal(F.monthGenitive('2026-06'), 'червня 2026 року');
  assert.equal(F.monthIndex('2026-01'), 0);
  assert.deepEqual(F.MONTHS, ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень',
    'жовтень', 'листопад', 'грудень']);
  assert.equal(F.MONTHS_SHORT.length, 12);
  assert.equal(F.MONTHS_GENITIVE[11], 'грудня');
});

test('відмінки за числом і перелік', () => {
  const persons = ['особа', 'особи', 'осіб'];
  assert.deepEqual([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 54, 101, 111].map(n => F.plural(n, persons)),
    ['особа', 'особи', 'особи', 'осіб', 'осіб', 'осіб', 'осіб', 'особа', 'особи', 'осіб', 'особи', 'особа', 'осіб']);
  assert.equal(F.count(1234, persons), `1${GROUP}234 особи`);
  assert.deepEqual(F.PERSONS, persons);
  assert.equal(F.count(0, F.DAYS), '0 днів');
  assert.equal(F.count(3, F.YEARS), '3 роки');
  assert.equal(F.count(21, F.RECORDS), '21 запис');
  assert.equal(F.count(2, F.TABLES), '2 таблиці');
  assert.equal(F.plural(-1, F.OF_PERSONS), 'особи');
  assert.equal(F.plural(5, F.OF_POSITIONS), 'посад');
  assert.equal(F.more(12), 'І ще 12.');
  assert.equal(F.quote('П.І.Б.'), '«П.І.Б.»');
  assert.deepEqual([F.joinAnd([]), F.joinAnd(['А']), F.joinAnd(['А', 'Б']), F.joinAnd(['А', 'Б', 'В'])], ['', 'А', 'А і Б', 'А, Б і В']);
  assert.deepEqual([F.unitText('А1234'), F.unitText('B123'), F.unitText('Командування')], ['в/ч А1234', 'в/ч B123', 'Командування']);
});

test('дати рядками: переступні роки, місяці, дні тижня, вік', () => {
  assert.equal(F.isIso('2028-02-29'), true);
  assert.equal(F.isIso('2026-02-29'), false);
  assert.equal(F.isIso('2026-13-01'), false);
  assert.equal(F.isIso(20261207), false);
  assert.equal(F.pad2(7), '07');
  assert.equal(F.daysInMonth(2026, 2), 28);
  assert.equal(F.addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(F.addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(F.diffDays('2027-01-01', '2026-12-07'), 25);
  assert.equal(F.isoOfDay(F.dayNumber('2026-12-07')), '2026-12-07');
  assert.equal(F.addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(F.addMonths('2026-12-07', -12), '2025-12-07');
  assert.equal(F.addMonths('2026-12-07', 6), '2027-06-07');
  assert.equal(F.monthEnd('2028-02'), '2028-02-29');
  assert.equal(F.weekday('2026-12-07'), 0, '7 грудня 2026 — понеділок');
  assert.equal(F.weekday('2026-12-13'), 6);
  assert.equal(F.ageOn('1990-12-08', '2026-12-07'), 35);
  assert.equal(F.ageOn('1990-12-07', '2026-12-07'), 36);
});

test('джерельний код: без «зараз», без DOM і мережі', () => {
  const source = readFileSync(new URL('../src/workspace/easybase/easybase-format-core.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /Date\.now\s*\(|new Date\(\s*\)|Math\.random/);
  assert.doesNotMatch(source, /\b(?:document|window|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|WebSocket)\b/);
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|outerHTML|https?:\/\//);
});
