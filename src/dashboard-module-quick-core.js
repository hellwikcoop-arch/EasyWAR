// «Новий модуль з вашої таблиці»: чиста логіка швидкого створення модуля без DOM і Tauri.
// Звичайний шлях починається з вибору шаблону в каталозі. Тут навпаки: спершу таблиця користувача,
// програма сама позначає типові стовпці (дата, категорія, число), а з каталогу лишаються лише ті
// шаблони, у які ці стовпці вкладаються. Зіставлення робить `dashboard-module-mapping-core.js`, план
// імпорту — `dashboard-module-source-core.js`; тут лише вибір за замовчуванням, відбір пропозицій і назва.
// Нічого не вгадується тихо: користувач бачить позначені стовпці й може зняти чи додати будь-який.

import { COUNT, rankTemplates } from './dashboard-module-mapping-core.js';
import { importGaps, importRows, planImport } from './dashboard-module-source-core.js';

/** Скільки пропозицій показується одразу. */
export const QUICK_SUGGESTIONS = 6;
/** Найдовша назва модуля (як `maxlength` поля назви у вікні створення). */
export const TITLE_MAX = 80;

const usable = column => column && column.kind !== 'empty';

/**
 * Стовпці, позначені за замовчуванням: перша категорія (2+ різних значень), перша дата й перше число,
 * яке не є номером запису. Без числа — «кількість записів», але лише тоді, коли є що рахувати (категорія
 * чи дата). Порядок важливий для зіставлення: категорія лягає першою в обов'язкову колонку.
 */
export function autoSelect(columns) {
  const list = (Array.isArray(columns) ? columns : []).filter(usable);
  const category = list.find(column => column.kind === 'category' && column.distinct >= 2);
  const date = list.find(column => column.kind === 'date');
  const number = list.find(column => column.kind === 'number' && !column.counter);
  const selected = [];
  if (category) selected.push(category.index);
  if (date) selected.push(date.index);
  if (number) selected.push(number.index);
  else if (category || date) selected.push(COUNT);
  return selected;
}

/** Аркуш за замовчуванням: той, де найбільше рядків; при рівності — перший у книзі. */
export function defaultSheet(workbook) {
  const sheets = Array.isArray(workbook?.sheets) ? workbook.sheets : [];
  let best = null;
  for (const sheet of sheets) if (!best || (sheet.rowCount ?? 0) > (best.rowCount ?? 0)) best = sheet;
  return best?.name ?? '';
}

/**
 * Назва модуля: назва шаблону й головний стовпець — той, що ліг у показник, а без нього — категорія
 * чи ряд. «Кільцева діаграма: Результат». Без жодного стовпця — назва шаблону як є.
 */
export function quickTitle(template, picks, columns) {
  const base = String(template?.title ?? '').trim();
  const fields = Array.isArray(template?.fields) ? template.fields : [];
  const byIndex = new Map((Array.isArray(columns) ? columns : []).map(column => [column.index, column]));
  const labelFor = roles => {
    for (const field of fields) {
      if (!roles.includes(field.role)) continue;
      const pick = picks?.[field.key];
      if (pick === undefined || pick === COUNT) continue;
      const label = byIndex.get(pick)?.header;
      if (label) return label;
    }
    return '';
  };
  const main = labelFor(['metric']) || labelFor(['category', 'series', 'status']);
  const title = main && base ? `${base}: ${main}` : base || main;
  return title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title;
}

/**
 * Пропозиції для обраних стовпців: шаблон, зіставлення, план імпорту, записи для картки й чи можна
 * створити модуль одним натисканням (`ready`: імпорт повний і чистий — як умова, за якої у вікні
 * створення сама вмикається галочка «Підтягнути…»). Шаблони без жодного запису відкидаються:
 * порожня картка нічого не підказує. Повертає не більше `limit` пропозицій.
 */
export function quickSuggestions(templates, sheet, { headerIndex, columns, selected, limit = QUICK_SUGGESTIONS } = {}) {
  const ranked = rankTemplates(templates, columns, selected);
  const result = [];
  for (const entry of ranked) {
    const plan = planImport(entry.template.fields, sheet, { binding: { headerIndex, picks: entry.picks } });
    const rows = importRows(plan);
    if (!rows.length) continue;
    const gaps = importGaps(plan);
    result.push({
      template: entry.template,
      picks: entry.picks,
      line: entry.line,
      unused: entry.unused,
      plan,
      rows,
      gaps,
      ready: gaps.complete,
      title: quickTitle(entry.template, entry.picks, columns),
    });
    if (result.length >= limit) break;
  }
  return result;
}

/** Запит `create_dashboard_module` для створення одним натисканням (стиль — як за замовчуванням у формі). */
export function quickCreateRequest(branch, suggestion) {
  return {
    branch,
    templateId: suggestion.template.id,
    title: suggestion.title || suggestion.template.title,
    style: 'standard',
    rows: suggestion.rows,
  };
}

export const dashboardModuleQuickCore = {
  QUICK_SUGGESTIONS,
  TITLE_MAX,
  autoSelect,
  defaultSheet,
  quickTitle,
  quickSuggestions,
  quickCreateRequest,
};
