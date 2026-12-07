// Шаблони меж коду easyBASE, спільні для tests/easybase-boundaries.test.mjs і тесту видів.

/** «Зараз» без аргументу: `new Date()`, `new  Date ( )`, `new Date;` (без дужок) і `Date()` без `new` (рядок «зараз»). */
export const NOW = [
  [/\bnew\s+Date\s*\(\s*\)/u, 'new Date() без аргументу'],
  [/\bnew\s+Date\b(?!\s*\()/u, 'new Date без дужок'],
  [/(?<![\p{L}\p{N}_$.]|\bnew\s+)Date\s*\(/u, 'Date() без new'],
];
/**
 * Запис особи з тестового набору так, як його пише синтетична тека: повне ім'я в Д-02 («Тестенко Іван Іванович»,
 * «ТЕСТЕНКО Іван Іванович», «ТЕСТЕНКО ІВАН ІВАНОВИЧ») і коротке в Ф-21 великими літерами («ТЕСТЕНКО І.І.»).
 * Саме прізвище чи приклад ініціалів у коментарі («Тестенко І. П.» → «ТІ») записом особи не є.
 */
export function personPattern(surnames) {
  const title = surnames.join('|');
  const caps = surnames.map(item => item.toLocaleUpperCase('uk')).join('|');
  return new RegExp([
    `(?<!\\p{L})(?:${title}|${caps})\\s+\\p{Lu}[\\p{Ll}’']+\\s+\\p{Lu}[\\p{Ll}’']+(?:ович|евич|івна|ївна|овна)(?!\\p{L})`,
    `(?<!\\p{L})(?:${caps})\\s+\\p{Lu}[\\p{Lu}’']+\\s+\\p{Lu}[\\p{Lu}’']+(?:ОВИЧ|ЕВИЧ|ІВНА|ЇВНА|ОВНА)(?!\\p{L})`,
    `(?<!\\p{L})(?:${caps})\\s+\\p{Lu}\\.\\s?\\p{Lu}\\.`,
  ].join('|'), 'u');
}
