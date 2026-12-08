// Синтетична тека для «За стовпцями» (P6, ч. 2): бойовий розрахунок без граф перевірки, книга ПММ без норми
// витрати, без «Техніки» і «Журналу польотів» — усім чотирьом модулям із доданими стовпцями їх бракує. У
// розрахунку ще графа мови (роль — пропозиція) і графа телефону. Прізвища — лише з вигаданого списку.
import { MODULE_SHEET_FILES, moduleSheetViews } from './easybase-module-sheets.mjs';
import { buildDataset } from '../../src/workspace/easybase/easybase-data-core.js';
import { createEasybaseCore } from '../../src/workspace/easybase/easybase-views-core.js';

export const COLUMNS_TODAY = '2026-12-07';
export const ROSTER = MODULE_SHEET_FILES.roster;
export const ROSTER_XLS = 'Навчальний розрахунок.xls';
export const FUEL = MODULE_SHEET_FILES.fuel;
export const PHONE = '+380 50 000 00 0';
const field = (id, column, label) => ({ id, column, columnLetter: id, rowOffset: 0, label, kind: 'text', key: false, editable: true });

/**
 * `xls` — розрахунок як старий .xls (лише перегляд); `checks` — у файлі розрахунку вже є графи перевірки (користувач
 * дописав їх після «Додати стовпці…»); `decisions` — рішення документа теки для набору даних.
 * → { dataset, core, state, tableOf(файл), columnOf(файл, назва) }.
 */
export function columnsFolder({ xls = false, checks = false, decisions = undefined } = {}) {
  const views = moduleSheetViews({ without: ['gkp', 'fleet', 'flights'] });
  const roster = views.find(view => view.fileName === ROSTER);
  const gone = checks ? [] : ['E', 'F'];
  roster.layout.fields = roster.layout.fields.filter(item => !gone.includes(item.id))
    .concat(field('G', 7, 'Знання іноземної мови'), field('H', 8, 'Телефон'));
  roster.layout.records.forEach((record, index) => {
    for (const id of gone) delete record.values[id];
    Object.assign(record.values, { G: 'англійська', H: `${PHONE}${index}` });
  });
  const fuel = views.find(view => view.fileName === FUEL);
  fuel.layout.fields = fuel.layout.fields.filter(item => item.id !== 'H');
  for (const record of fuel.layout.records) delete record.values.H;
  if (xls) Object.assign(roster, { fileName: ROSTER_XLS, writable: false });
  const files = views.map(view => ({ name: view.fileName, format: /\.xls$/u.test(view.fileName) ? 'xls' : 'xlsx', writable: !/\.xls$/u.test(view.fileName) }));
  const dataset = buildDataset({ files, books: [], views, extras: [], errors: [] }, { today: COLUMNS_TODAY, decisions });
  const core = createEasybaseCore(dataset, { today: COLUMNS_TODAY });
  const tableOf = name => dataset.tables.find(table => table.fileName === name).id;
  const columnOf = (name, label) => dataset.columns.find(column => column.table === tableOf(name) && column.label === label);
  return { dataset, core, state: core.defaultState(), tableOf, columnOf };
}
