// Розкладка верхньої смуги дашбордів (рішення власника 07.12.2026, знімок РВ): розділи модуля, «Презентація»
// і назва таблиці переходять у бічне меню, а дрібні перемикачі (фільтри, анімації, тема, стиль) — у меню
// біля «?». Тут лише чисті правила; DOM переставляє src/appbar-dock.js.

/** Куди йде елемент верхньої смуги: 'nav' — розділи, 'side' — у бічне меню, 'tools' — у меню біля «?», 'keep' — лишити. */
export function placeFor(node) {
  if (!node) return 'keep';
  const id = node.id || '';
  const cls = ` ${node.className || ''} `;
  if (cls.includes(' tabs ')) return 'nav';
  if (id === 'presentBtn' || id === 'fileChip') return 'side';
  if (id === 'motionBtn' || id === 'themeBtn' || id === 'skinBtn' || cls.includes(' ref-filter-toggle ')) return 'tools';
  return 'keep';
}

const TOOL_LABELS = Object.freeze({
  motionBtn: 'Анімації',
  themeBtn: 'Світла / темна тема',
  skinBtn: 'Стиль «Пункт керування»',
});

/** Підпис рядка в меню біля «?»: у смузі ці кнопки бувають лише піктограмами. */
export function toolLabel(node) {
  if (!node) return '';
  if (TOOL_LABELS[node.id]) return TOOL_LABELS[node.id];
  if (` ${node.className || ''} `.includes(' ref-filter-toggle ')) return 'Період і формула ефективності';
  return String(node.title || node.textContent || '').trim();
}

/**
 * Чи розкладати смугу зараз: лише коли видно дашборд і його бічне меню, екран широкий і стандарт 3.0 не вимкнено.
 * В інших розділах («База даних», «Внесення») бічного меню немає, тож розділи лишаються вгорі.
 */
export function shouldDock({ wide, legacy, dashVisible, sideVisible }) {
  return !!(wide && !legacy && dashVisible && sideVisible);
}

/** Збережений стан згортання бічного меню ('1' — згорнуто); той самий ключ, що й у ПС. */
export const SIDE_KEY = 'side.collapsed';
export function readCollapsed(value) {
  return value === '1';
}
