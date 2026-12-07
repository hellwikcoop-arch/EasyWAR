// Назви граф без грифа (tables-label-core.js): cleanLabel, ключі граф і таблиць, moduleTitle картки.
// Лише вигадані підписи й назви файлів.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LOOKALIKES, cleanLabel, columnKey, columnKeys, foldLookalikes, tableKey,
} from '../src/workspace/tables-label-core.js';
import { moduleTitle } from '../src/workspace/tables-people-core.js';
import { detectLabel } from '../src/workspace/easybase/easybase-roles-core.js';

test('cleanLabel прибирає гриф «Для службового користування» і «ДСК» з розділовими знаками довкола', () => {
  for (const label of [
    'Наліт / Для службового користування /',
    'ДСК / Наліт',
    'Наліт (ДСК)',
    'Наліт [ДСК]',
    'Наліт (для службового користування)',
    'ДСК/Наліт',
    'Наліт-ДСК',
    'Наліт, ДСК',
    'ДСК ДСК / Наліт',
    'Для службового користування / Наліт',
    ' / Наліт / ',
    'Наліт\nДСК',
  ]) assert.equal(cleanLabel(label), 'Наліт', label);
});

test('cleanLabel лишає одну « / » між частинами, коли гриф стояв посередині', () => {
  assert.equal(cleanLabel('Наліт / ДСК / 2025'), 'Наліт / 2025');
  assert.equal(cleanLabel('Наліт / Для службового користування / 2025'), 'Наліт / 2025');
  assert.equal(cleanLabel('Наліт / / 2025'), 'Наліт / 2025');
  assert.equal(cleanLabel('Наліт ДСК 2025'), 'Наліт 2025');
  assert.equal(cleanLabel('Примітка: ДСК'), 'Примітка');
});

test('cleanLabel впізнає гриф, набраний змішано латиницею', () => {
  assert.equal(cleanLabel('Для cлужбового користування / Наліт'), 'Наліт');
  assert.equal(cleanLabel('ЛЛК ДCK'), 'ЛЛК');
  assert.equal(cleanLabel('Наліт (дcк)'), 'Наліт');
});

test('cleanLabel не ріже слово, у якому «дск» лише частина', () => {
  for (const label of ['Подскарбій / наліт', 'ДСКВ', 'АДСК', 'Перевідскладання']) {
    assert.equal(cleanLabel(label), label, label);
  }
  assert.equal(cleanLabel('ДСК / Подскарбій'), 'Подскарбій');
});

test('cleanLabel згортає пробіли й переноси та не чіпає одиночну риску без пробілів', () => {
  assert.equal(cleanLabel('Освіта,  рік\nвипуску'), 'Освіта, рік випуску');
  assert.equal(cleanLabel('№ з/п'), '№ з/п');
  assert.equal(cleanLabel('п/п-к'), 'п/п-к');
  assert.equal(cleanLabel('Тип-1'), 'Тип-1');
  assert.equal(cleanLabel(''), '');
  assert.equal(cleanLabel(null), '');
  assert.equal(cleanLabel(undefined), '');
  assert.equal(cleanLabel('Для службового користування'), '');
  assert.equal(cleanLabel('ДСК'), '');
});

test('foldLookalikes замінює лише латинських двійників кириличних літер', () => {
  assert.equal(foldLookalikes('ЛЛK'), 'ЛЛК');
  assert.equal(foldLookalikes('BE-76'), 'ВЕ-76');
  assert.equal(foldLookalikes('Q-1 z'), 'Q-1 z');
  assert.equal(foldLookalikes(null), '');
  assert.ok(Object.isFrozen(LOOKALIKES));
  for (const [latin, cyrillic] of Object.entries(LOOKALIKES)) {
    assert.match(latin, /^[A-Za-z]$/u);
    assert.match(cyrillic, /^[А-ЯІа-яі]$/u);
  }
});

test('columnKey однаковий з грифом і без нього, не залежить від регістру й пробілів', () => {
  const plain = columnKey('Книга А.xlsx', 'БР', 'Наліт');
  assert.equal(plain, 'книга а.xlsx|бр|наліт');
  assert.equal(columnKey('Книга А.xlsx', 'БР', 'Наліт / Для службового користування /'), plain);
  assert.equal(columnKey('Книга А.xlsx', 'БР', 'ДСК / Наліт'), plain);
  assert.equal(columnKey('Книга А.xlsx', 'БР', 'Наліт (ДСК)'), plain);
  assert.equal(columnKey('книга  а.xlsx', 'БР (ДСК)', ' НАЛІТ '), plain);
  assert.equal(columnKey('Книга А.xlsx', 'БР', "Обов'язки"), columnKey('Книга А.xlsx', 'БР', 'Обовʼязки'));
  assert.notEqual(columnKey('Книга А.xlsx', 'ТрАЕ', 'Наліт'), plain);
  assert.notEqual(columnKey('Книга Б.xlsx', 'БР', 'Наліт'), plain);
});

test('tableKey — файл і аркуш без грифа', () => {
  assert.equal(tableKey('Книга А.xlsx', 'Лист1'), 'книга а.xlsx|лист1');
  assert.equal(tableKey('Книга А.xlsx', 'Лист1 (ДСК)'), tableKey('Книга А.xlsx', 'Лист1'));
  assert.equal(tableKey(null, null), '|');
});

test('повторений на аркуші підпис отримує порядковий номер «#2», «#3»', () => {
  assert.equal(columnKey('Книга А.xlsx', 'БР', 'Наліт', 2), 'книга а.xlsx|бр|наліт#2');
  assert.equal(columnKey('Книга А.xlsx', 'БР', 'Наліт', 1), 'книга а.xlsx|бр|наліт');
  assert.equal(columnKey('Книга А.xlsx', 'БР', 'Наліт', 0), 'книга а.xlsx|бр|наліт');
  assert.deepEqual(columnKeys('Книга А.xlsx', 'БР', ['Наліт', 'Звання', 'Наліт (ДСК)', 'наліт']), [
    'книга а.xlsx|бр|наліт',
    'книга а.xlsx|бр|звання',
    'книга а.xlsx|бр|наліт#2',
    'книга а.xlsx|бр|наліт#3',
  ]);
  assert.deepEqual(columnKeys('Книга А.xlsx', 'БР', null), []);
});

test('детектор ролі однаково впізнає підпис з грифом і без нього', () => {
  for (const [plain, marked, role] of [
    ['Наліт за 2026', 'Наліт за 2026 (ДСК)', 'hoursYear'],
    ['Військове звання', 'ДСК / Військове звання', 'rank'],
    ['ЛЛК', 'ЛЛК / Для службового користування /', 'medicalDate'],
    ['Класність', 'Класність [ДСК]', 'klass'],
  ]) {
    assert.equal(detectLabel(plain).role, role, plain);
    assert.equal(detectLabel(marked).role, role, marked);
  }
});

test('moduleTitle: сьогоднішні назви модулів картки не змінилися', () => {
  for (const [label, title] of [
    ['РІВЕНЬ ПІДГОТОВКИ Для службового користування', 'Рівень підготовки'],
    ['РІВЕНЬ ПІДГОТОВКИ Для службового користування / день / ПМУ', 'РІВЕНЬ ПІДГОТОВКИ / день / ПМУ'],
    ['ПІДГОТОВКА ДО БД', 'Підготовка до бд'],
    ['КЛАСНІСТЬ', 'Класність'],
    ['п/п-к', 'П/п-к'],
    ['день', 'День'],
    ['Освіта,  рік\nвипуску', 'Освіта, рік випуску'],
    ['Наліт за 2026', 'Наліт за 2026'],
    ['НАЛІТ', 'НАЛІТ'],
    ['', ''],
    [null, ''],
    [undefined, ''],
    ['Для службового користування', ''],
  ]) assert.equal(moduleTitle(label), title, String(label));
});

test('moduleTitle тепер прибирає й коротке «ДСК» (раніше \\b не бачив кирилиці)', () => {
  assert.equal(moduleTitle('ДСК'), '');
  assert.equal(moduleTitle('Наліт (ДСК)'), 'Наліт');
  assert.equal(moduleTitle('ДСК / ПІДГОТОВКА'), 'Підготовка');
  assert.equal(moduleTitle('Наліт / Для службового користування /'), 'Наліт');
});
