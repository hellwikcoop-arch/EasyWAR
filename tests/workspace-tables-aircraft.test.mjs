import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { AIRCRAFT, aircraftFieldsOf, aircraftHours, aircraftModel, aircraftName, recordAircraft } from '../src/workspace/tables-aircraft-core.js';
import { aircraftFacet, matchesFacet } from '../src/workspace/tables-dashboard-core.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const hoursOf = text => Object.fromEntries(aircraftHours(text).map(item => [item.id, item.hours]));

test('Таблиці: типи й наліт з тексту графи', () => {
  assert.deepEqual(hoursOf('Мі-2-15, Мі-8-599'), { 'mi-8': 599, 'mi-2': 15 });
  assert.deepEqual(hoursOf('Як-52–19 Л-39 – 115 Ан-26-1670'), { 'an-26': 1670, 'l-39': 115, 'yak-52': 19 });
  assert.deepEqual(hoursOf('SAAB 340 -78; Ан-24'), { 'an-24': null, 'saab-340': 78 });
  assert.deepEqual(hoursOf('Мі-8МТВ 120, Мі-8 300'), { 'mi-8': 300 }, 'той самий тип двічі — більший наліт');
  assert.deepEqual(hoursOf('Мі-24 40,5'), { 'mi-24': 40.5 });
  assert.deepEqual(hoursOf('Мі-28, Ан-260, Нім-8'), {}, 'чужі номери й слова не плутаємо');
  assert.deepEqual(hoursOf(''), {});
  assert.equal(aircraftName('saab-340'), 'SAAB 340');
  assert.ok(AIRCRAFT.every(item => item.re instanceof RegExp));
});

const layout = {
  sheet: 'БР', kind: 'roster',
  fields: [
    { id: 'B', label: 'П.І.Б.', key: true },
    { id: 'C', label: 'Тип літака' },
    { id: 'D', label: 'Наліт по типах' },
    { id: 'E', label: 'Загальний наліт' },
  ],
  records: [
    { row: 5, key: 'Тестенко Іван Іванович', values: { C: 'Ан-26', D: 'Ан-26-500, Л-39-20' } },
    { row: 7, key: 'Пробний Петро Петрович', values: { C: 'Мі-8', D: 'Мі-8 - 100' } },
    { row: 9, key: '', vacant: true, values: { C: 'Мі-8' } },
  ],
};

test('Таблиці: графи з типами й записи', () => {
  assert.deepEqual(aircraftFieldsOf(layout).map(field => field.id), ['C', 'D']);
  assert.deepEqual(aircraftFieldsOf({ ...layout, kind: 'fuel' }), []);
  assert.deepEqual(recordAircraft(layout, layout.records[2]), [], 'вакантна посада — без типів');
  assert.deepEqual(recordAircraft(layout, layout.records[0]).map(item => item.id).sort(), ['an-26', 'l-39']);
});

test('Таблиці: підсумок за типами без дублів осіб і фільтр', () => {
  const second = {
    ...layout, sheet: 'Рівень',
    records: [{ row: 3, key: 'Тестенко І.І.', values: { D: 'Ан-26 – 650' } }],
  };
  const books = [{ views: [{ layout }, { layout: second }] }];
  const person = record => record.key.split(' ')[0];
  const model = aircraftModel(books, person);
  const an26 = model.find(item => item.id === 'an-26');
  assert.equal(an26.people, 1, 'та сама особа в двох формах — одна');
  assert.equal(an26.hours, 650, 'наліт особи — найбільший із записів');
  assert.equal(an26.art, 'an-26');
  assert.equal(model.find(item => item.id === 'mi-8').people, 1);
  assert.deepEqual(model.map(item => item.id).sort(), ['an-26', 'l-39', 'mi-8']);

  const facet = aircraftFacet('mi-8');
  assert.equal(facet.label, 'Тип: Мі-8');
  assert.equal(matchesFacet({ aircraft: ['mi-8'] }, facet), true);
  assert.equal(matchesFacet({ aircraft: ['an-26'] }, facet), false);
  assert.equal(matchesFacet({}, facet), false);
});

test('Таблиці: силуети й плакат є у файлах і підключені', () => {
  for (const item of AIRCRAFT.filter(type => type.art)) {
    assert.ok(existsSync(new URL(`../src/brand-art/aircraft/${item.art}.png`, import.meta.url)), item.art);
  }
  assert.ok(existsSync(new URL('../src/brand-art/tables-hero.webp', import.meta.url)));
  const ui = read('src/workspace/tables-dashboard.js');
  assert.match(ui, /id: 'ws-dash-aircraft'/);
  assert.match(ui, /brand-art\/aircraft\//);
  for (const art of new Set(AIRCRAFT.map(type => type.art).filter(Boolean))) {
    assert.ok(ui.includes(`'${art}': new URL('../brand-art/aircraft/${art}.png'`), `силует ${art} підключено`);
  }
  assert.ok(AIRCRAFT.every(type => type.art), 'у кожного типу є силует');
  assert.doesNotMatch(ui, /innerHTML/);
  for (const name of ['35-zmae', '456-brtra']) {
    assert.ok(existsSync(new URL(`../src/brand-art/emblems/${name}.webp`, import.meta.url)), name);
    assert.ok(ui.includes(`brand-art/emblems/${name}.webp`), `знак ${name} підключено`);
    assert.ok(existsSync(new URL(`../src/brand-art/emblems/${name}-hero.webp`, import.meta.url)), `${name}-hero`);
    assert.ok(ui.includes(`brand-art/emblems/${name}-hero.webp`), `фон ${name} підключено`);
  }
  assert.match(ui, /--unit-art:url\(/);
  assert.match(ui, /'Знак підрозділу в шапці'/);
  assert.match(read('src/workspace/tables.js'), /emblem: emblemStore\(profile, folderId\)/);
  assert.match(read('src/workspace/tables.js'), /'tables\.emblems'/);
  const css = read('src/workspace/workspace.css');
  assert.match(css, /\.ws-dash-hero\.has-art\{[^}]*tables-hero\.webp/);
  assert.match(css, /\.ws-dash-hero\.has-art\.is-unit\{[^}]*var\(--unit-art\)/);
  assert.match(css, /\.ws-dash-type-art\{[^}]*mask:var\(--art\)/);
});
