// Особа в таблицях теки: personIdentity уточнює personKey повним ПІБ і датою народження.
// Лише вигадані ПІБ і дати.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  identityId, parseBirth, personIdentity, personKeyOf, sameIdentity, sameName,
} from '../src/workspace/person-identity-core.js';
import { sameName as exportedByEasyfly } from '../src/workspace/tables-easyfly-core.js';
import { personKey } from '../src/workspace/tables-dashboard-core.js';
import { roleColumns } from '../src/workspace/tables-people-core.js';

const fields = [
  { id: 'A', label: '№ з/п' },
  { id: 'B', label: 'Посада' },
  { id: 'D', label: 'П.І.Б.', key: true },
  { id: 'E', label: 'Дата народження' },
];
const roles = roleColumns(fields);
const person = (key, birth = '') => ({ key, values: { E: birth } });
const identity = (key, birth) => personIdentity(person(key, birth), roles);

test('personKeyOf(personIdentity(r)) збігається з personKey(r.key) для будь-яких записів', () => {
  const keys = [
    'Тестенко Іван Іванович', 'ТЕСТЕНКО І.І.', 'Тестенко\nІван Іванович', '  Пробний   П.П. ', 'Умовна Олена',
    'Вигаданий', 'вакант', "Д'Артаньян Орест Оксанович", '', '   ', null, undefined,
  ];
  for (const key of keys) {
    for (const birth of ['', '11.08.1987', '31.02.1990', 'невідомо']) {
      const value = personIdentity(person(key, birth), roles);
      assert.equal(personKeyOf(value), personKey(key), JSON.stringify([key, birth]));
      assert.equal(value.key, personKey(key));
    }
    assert.equal(personKeyOf(personIdentity({ key })), personKey(key), 'без ролей теж');
  }
  assert.equal(personKeyOf(null), '');
});

test('дата народження береться з графи ролі birth і приводиться до рррр-мм-дд', () => {
  assert.equal(roles.birth, 'E');
  assert.equal(identity('Тестенко Іван Іванович', '11.08.1987').birth, '1987-08-11');
  assert.equal(identity('Тестенко Іван Іванович', ' 1.2.1990 ').birth, '1990-02-01');
  assert.equal(identity('Тестенко Іван Іванович', '11.08.87').birth, '1987-08-11', 'двозначний рік: 87 → 1987');
  assert.equal(identity('Тестенко Іван Іванович', '05.03.05').birth, '2005-03-05', 'двозначний рік: 05 → 2005');
  // Межа правила плану: до 10 включно — 20xx, далі — 19xx; повний і скорочений запис однієї дати збігаються.
  assert.equal(identity('Тестенко Іван Іванович', '01.02.10').birth, '2010-02-01', 'двозначний рік: 10 → 2010');
  assert.equal(identity('Тестенко Іван Іванович', '01.02.11').birth, '1911-02-01', 'двозначний рік: 11 → 1911');
  assert.equal(identity('Тестенко Іван Іванович', '01.02.99').birth, '1999-02-01', 'двозначний рік: 99 → 1999');
  assert.equal(identity('Тестенко Іван Іванович', '11.08.87').birth, identity('Тестенко Іван Іванович', '11.08.1987').birth);
  assert.equal(identity('Тестенко Іван Іванович', '29.02.2000').birth, '2000-02-29', 'високосний рік');
  // Не дата чи неможлива дата не розрізняє людей: birth = null.
  for (const bad of ['', '31.02.1990', '45.13.1988', '29.02.1999', 'невідомо', '11.08.1987 р.', '11/08/1987', '11.08', '11.08.1850']) {
    assert.equal(identity('Тестенко Іван Іванович', bad).birth, null, JSON.stringify(bad));
  }
  assert.equal(personIdentity({ key: 'Тестенко І.І.', values: { E: '11.08.1987' } }).birth, null, 'без ролей дата не читається');
  assert.equal(personIdentity({ key: 'Тестенко І.І.', values: { E: '11.08.1987' } }, { position: 'B' }).birth, null);
  assert.equal(parseBirth(undefined), null);
  assert.equal(identity('Тестенко Іван Іванович', '11.08.1987').full, 'Тестенко Іван Іванович');
  assert.equal(identity('Тестенко\nІван Іванович', '').full, 'Тестенко Іван Іванович', 'переноси рядків у ПІБ — пробіл');
});

test('identityId: ключ, а коли відома дата народження — «ключ|дата»', () => {
  assert.equal(identityId(identity('ТЕСТЕНКО І.І.', '')), 'тестенко і і');
  assert.equal(identityId(identity('Тестенко Іван Іванович', '11.08.1987')), 'тестенко і і|1987-08-11');
  assert.equal(identityId(identity('Тестенко Іван Іванович', '31.02.1990')), 'тестенко і і', 'неможлива дата — як відсутня');
  assert.notEqual(
    identityId(identity('Тестенко Іван Іванович', '11.08.1987')),
    identityId(identity('Тестенко Іван Іванович', '07.05.1990')),
    'тезки з різними датами — різні ідентифікатори',
  );
  assert.equal(identityId(null), '');
});

test('sameIdentity: дати народження — збігаються або відома не в обох', () => {
  const a = identity('Тестенко Іван Іванович', '11.08.1987');
  assert.ok(sameIdentity(a, identity('Тестенко Іван Іванович', '11.08.1987')), 'дати збігаються');
  assert.ok(sameIdentity(a, identity('Тестенко Іван Іванович', '')), 'дати немає в другого — сумісні');
  assert.ok(sameIdentity(identity('Тестенко Іван Іванович', ''), a), 'дати немає в першого — сумісні');
  assert.ok(sameIdentity(identity('Тестенко Іван Іванович', ''), identity('Тестенко Іван Іванович', '')), 'дат немає в обох');
  assert.ok(sameIdentity(a, identity('Тестенко Іван Іванович', '31.02.1990')), 'неможлива дата — як відсутня');
  assert.ok(!sameIdentity(a, identity('Тестенко Іван Іванович', '07.05.1990')), 'дати різні — різні люди');
  assert.ok(!sameIdentity(a, identity('ТЕСТЕНКО І.І.', '07.05.1990')), 'різні дати й при ініціалах');
});

test('sameIdentity: повне ПІБ проти ініціалів — так само, як personKey', () => {
  const full = identity('Тестенко Іван Іванович', '11.08.1987');
  assert.ok(sameIdentity(full, identity('ТЕСТЕНКО І.І.', '11.08.1987')), 'ініціали сумісні з повним ПІБ');
  assert.ok(sameIdentity(full, identity('Тестенко І.І.', '')));
  assert.ok(sameIdentity(identity('ТЕСТЕНКО І.І.', ''), identity('Тестенко І. І.', '')), 'ініціали без різниці регістру й пробілів');
  // Ключ однаковий («тестенко і і»), але два повні імені різні: це різні люди.
  const other = identity('Тестенко Ігор Іванович', '');
  assert.equal(other.key, full.key);
  assert.ok(!sameIdentity(full, other), 'Іван і Ігор — не одна людина');
  assert.ok(sameIdentity(identity('ТЕСТЕНКО І.І.', ''), other), 'ініціали не виключають жодного з двох');
  assert.ok(!sameIdentity(identity('Тестенко Іван Іванович', ''), identity('Тестенко Іван Петрович', '')), 'по батькові різні');
  // Різні ключі чи порожній ключ — завжди різні.
  assert.ok(!sameIdentity(full, identity('Пробний Іван Іванович', '11.08.1987')));
  assert.ok(!sameIdentity(identity('', ''), identity('', '')));
  assert.ok(!sameIdentity(null, full));
});

test('sameName: те саме правило, що й у EasyFLY (одне місце, один експорт)', () => {
  assert.equal(exportedByEasyfly, sameName);
  assert.ok(sameName('ТЕСТЕНКО І.П.', 'Тестенко Іван Петрович'));
  assert.ok(!sameName('Тестенко Іван Петрович', 'Тестенко Ігор Павлович'));
  assert.ok(sameName('Тестенко', 'Тестенко Іван'), 'коротший запис не суперечить довшому');
});
