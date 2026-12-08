// Синтетичні теки для зв'язків таблиць (P6, ч. 3): бойовий розрахунок із підрозділами, Ф-21 з неточними
// збігами (латинські літери в імені, лише дата народження, тезки, різні дати) і книга ПММ із номерами частин.
// Прізвища — лише з вигаданого списку, номери частин — умовні (А0001…), телефонів немає.
import { buildDataset } from '../../src/workspace/easybase/easybase-data-core.js';
import { createEasybaseCore } from '../../src/workspace/easybase/easybase-views-core.js';

export const LINKS_TODAY = '2026-12-07';
const field = (id, label, extra = {}) => ({ id, column: 1, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true, ...extra });
const ROSTER_FIELDS = [
  field('A', '№ з/п', { kind: 'number' }), field('B', 'Посада'), field('D', 'Військове звання'),
  field('E', 'П.І.Б.', { key: true }), field('F', 'Дата народження', { kind: 'date' }),
];
const TRAINING_FIELDS = [field('B', 'Військове звання'), field('C', 'Прізвище та ініціали', { key: true }), field('D', 'Дата народження')];
const FUEL_FIELDS = [field('B', 'Військова частина', { key: true }), field('C', 'Дислокація', { key: true }), field('D', 'Отримано, т', { kind: 'number' }),
  field('E', 'Використано, т', { kind: 'number' }), field('F', 'Залишок, т', { kind: 'number' })];
const person = (row, key, section, values) => ({ row, rows: 1, key, section, vacant: false, values: { E: key, ...values } });
const view = (fileName, sheet, kind, kindLabel, fields, records) => ({
  fileName, digest: 'синтетичний', writable: true, readOnlyReason: null,
  layout: { sheet, kind, kindLabel, headerFirstRow: 2, headerLastRow: 3, fields, records, notes: [] },
});
const fuelRow = (row, code) => ({ row, rows: 1, key: `${code} — Аеродром Північний`, section: [], vacant: false,
  values: { B: code, C: 'Аеродром Північний', D: '10', E: '4', F: '6' } });
export const ROSTER = 'Бойовий розрахунок.xlsx';
export const TRAINING = 'Ф-21.xlsx';
export const FUEL = 'ПММ.xlsx';

/**
 * Тека: «Навчальна ланка» (номера в таблицях немає), «Управління» (номер А0002 у графі «Посада»), Ф-21 з неточними
 * збігами, ПММ з А0001 і А0002. `titled` — заголовок розрахунку «військової частини А0001» і лише «Навчальна ланка»
 * (тоді номер виводиться для кожного підрозділу). `decisions` — рішення документа теки.
 * → { dataset, core, state }.
 */
export function linksFolder({ titled = false, decisions = undefined } = {}) {
  const staff = [
    person(4, 'Тестенко Іван Петрович', ['Навчальна ланка', 'Екіпажі'], { B: 'Командир ланки', F: '01.02.1990' }),
    person(5, 'Пробний Петро Іванович', ['Навчальна ланка', 'Екіпажі'], { B: 'Командир екіпажу', F: '02.03.1991' }),
    person(6, 'Зразковий Олег Петрович', ['Навчальна ланка', 'Екіпажі'], { B: 'Штурман', F: '03.04.1992' }),
    person(7, 'Зразковий Остап Павлович', ['Навчальна ланка', 'Екіпажі'], { B: 'Штурман', F: '04.05.1993' }),
    person(8, 'Умовний Андрій Іванович', ['Навчальна ланка', 'Екіпажі'], { B: 'Льотчик', F: '05.06.1994' }),
  ];
  if (!titled) {
    staff.push(person(9, 'Макетенко Сергій Олегович', ['Управління', 'Командування'], { B: 'Начальник штабу в/ч А0002', F: '06.07.1995' }),
      person(10, 'Тестенко Іван Петрович', ['Управління', 'Командування'], { B: 'Заступник командира', F: '01.02.1990' }));
  }
  const roster = view(ROSTER, 'БР', 'roster', 'Бойовий розрахунок', ROSTER_FIELDS, staff);
  const row = (number, name, birth) => ({ row: number, rows: 1, key: name, section: [], vacant: false, values: { C: name, D: birth } });
  const training = view(TRAINING, 'Навчальна ланка', 'training', 'Рівень підготовки', TRAINING_FIELDS, [
    row(5, 'ТЕСТЕНКО І.П.', '01.02.1991'),
    row(6, 'ЗРАЗКОВИЙ О.П.', ''),
    row(7, 'УМОВНИЙ A.I.', '05.06.1994'),
    row(8, 'УМОВНИХ A.І.', '05.06.1994'),
    row(9, 'ПРОБНИЙ П.І.', '02.03.1991'),
  ]);
  const fuel = view(FUEL, 'Листопад 2026', 'fuel', 'Забезпечення пальним (ПММ)', FUEL_FIELDS, [fuelRow(7, 'А0001'), fuelRow(8, 'А0002')]);
  const extras = titled ? [{ fileName: ROSTER, sheet: 'БР', titleLines: [{ row: 1, cells: [{ text: 'Бойовий розрахунок' }, { text: 'військової частини А0001' }] }] }] : [];
  const files = [ROSTER, TRAINING, FUEL].map(name => ({ name, format: 'xlsx', writable: true }));
  const raw = { files, books: [], views: [roster, training, fuel], extras, errors: [] };
  const dataset = buildDataset(raw, { today: LINKS_TODAY, decisions });
  const core = createEasybaseCore(dataset, { today: LINKS_TODAY });
  const state = decisions ? { ...core.defaultState(), decisions } : core.defaultState();
  return { dataset, core, state, raw, rebuild: next => buildDataset(raw, { today: LINKS_TODAY, decisions: next }) };
}
