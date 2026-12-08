// Малі аркуші у формі відповіді читача для модулів, яким потрібні графи поза формами Д-02, Ф-21 і ПММ:
// таблиця ГКП, «Техніка», «Журнал польотів», норма витрати в книзі ПММ і перевірки техніки пілотування
// в бойовому розрахунку. Записи написано вручну, прізвища — лише з вигаданого списку (SPEC, правило 2).
const field = (id, label, extra = {}) => ({ id, column: 1, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true, ...extra });
const sheet = (fileName, name, kind, kindLabel, fields, records) => ({
  fileName, digest: 'синтетичний', writable: true, readOnlyReason: null,
  layout: { sheet: name, kind, kindLabel, headerFirstRow: 2, headerLastRow: 3, fields, records, notes: [] },
});
const record = (row, key, values, section = []) => ({ row, rows: 1, key, section, vacant: false, values });

export const MODULE_SHEET_FILES = Object.freeze({
  roster: 'Навчальний розрахунок.xlsx', gkp: 'Таблиця ГКП.xlsx', fleet: 'Техніка.xlsx', flights: 'Журнал польотів.xlsx', fuel: 'ПММ навчальна.xlsx',
});

/** Аркуші для «сьогодні» 07.12.2026; `without` прибирає аркуші за ключем із MODULE_SHEET_FILES. */
export function moduleSheetViews({ without = [] } = {}) {
  const views = {
    roster: sheet(MODULE_SHEET_FILES.roster, 'БР', 'roster', 'Бойовий розрахунок', [
      field('A', '№ з/п', { kind: 'number' }), field('B', 'Посада'), field('C', 'Військове звання'), field('D', 'П.І.Б.', { key: true }),
      field('E', 'Дата перевірки', { kind: 'date' }), field('F', 'Строк дії, міс.', { kind: 'number' }),
    ], [
      record(5, 'Тестенко Іван Петрович', { A: '1', B: 'Командир ланки', C: 'м-р', D: 'Тестенко Іван Петрович', E: '01.03.2026', F: '12' }, ['Навчальна ланка']),
      record(6, 'Пробний Петро Іванович', { A: '2', B: 'Командир екіпажу', C: 'к-н', D: 'Пробний Петро Іванович', E: '15.01.2026', F: '12' }, ['Навчальна ланка']),
    ]),
    gkp: sheet(MODULE_SHEET_FILES.gkp, 'ГКП', 'unknown', '', [
      field('A', '№ з/п'), field('B', 'Посада за штатом / обов’язки у складі ГКП'), field('C', 'Військове звання'), field('D', 'П.І.Б.', { key: true }),
      field('E', 'Клас'), field('F', 'Кількість керівництв 2026'), field('G', 'Дата перевірки'), field('H', 'Дата крайнього керівництва'), field('I', 'Дата ЛЛК'),
    ], [
      record(4, 'Тестенко Іван Петрович', { A: '1', B: 'Керівник польотів', C: 'м-р', D: 'Тестенко Іван Петрович', E: '1 клас', F: '38', G: '12.03.2026', H: '20.11.2026', I: '15.05.2026' }),
      record(5, 'Пробний Петро Іванович', { A: '2', B: 'Помічник керівника польотів', C: 'к-н', D: 'Пробний Петро Іванович', E: '2 клас', F: '12', G: '10.02.2026', H: '01.09.2026', I: '20.03.2026' }),
    ]),
    fleet: sheet(MODULE_SHEET_FILES.fleet, 'Техніка', 'unknown', '', [
      field('A', '№ з/п'), field('B', 'Бортовий номер'), field('C', 'Тип ПС'), field('D', 'Стан'), field('E', 'Залишок ресурсу, год'),
    ], [
      record(4, '01', { A: '1', B: '01', C: 'Ан-26', D: 'Справний', E: '420' }),
      record(5, '02', { A: '2', B: '02', C: 'Мі-8', D: 'Ремонт', E: '35' }),
    ]),
    flights: sheet(MODULE_SHEET_FILES.flights, 'Журнал', 'unknown', '', [
      field('A', '№ з/п'), field('B', 'П.І.Б.', { key: true }), field('C', 'Дата польоту'), field('D', 'Наліт за політ, год'),
    ], [
      record(4, 'Пробний Петро Іванович', { A: '1', B: 'Пробний Петро Іванович', C: '03.11.2026', D: '2:30' }),
      record(5, 'Тестенко Іван Петрович', { A: '2', B: 'Тестенко Іван Петрович', C: '20.10.2026', D: '1,5' }),
    ]),
    fuel: sheet(MODULE_SHEET_FILES.fuel, 'Листопад 2026', 'fuel', 'Забезпечення пальним (ПММ)', [
      field('B', 'Військова частина', { key: true }), field('C', 'Дислокація', { key: true }), field('D', 'Отримано, т', { kind: 'number' }),
      field('E', 'Використано, т', { kind: 'number' }), field('F', 'Залишок, т', { kind: 'number' }), field('G', 'Загальний наліт', { kind: 'number' }),
      field('H', 'Норма витрати, кг/год', { kind: 'number' }),
    ], [record(7, 'А0001 — Аеродром Північний', { B: 'А0001', C: 'Аеродром Північний', D: '10', E: '4', F: '6', G: '20', H: '180' })]),
  };
  return Object.entries(views).filter(([key]) => !without.includes(key)).map(([, view]) => view);
}
