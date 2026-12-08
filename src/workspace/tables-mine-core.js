// Плитки таблиць Excel на «Мій дашборд» (ПС, РВ, ПВК, УДШВ, «Власний модуль»): чиста логіка без DOM.
// Цифри — показники (kpi-*) того самого ядра easyBASE (easybase-views-core.js), що й картки дашборда
// теки, за сталим правилом (плани §1.1): рішення теки (ролі граф, зв'язки, додані й приховані графи)
// діють, фільтри розкладу — ні, період — «Весь доступний період». Тож смуга збігається з картками
// easyBASE, коли там «Весь доступний період» і немає фільтрів. Клік по плитці просить головний екран
// відкрити «Робоче середовище» → easyBASE → «Дашборд» цієї теки (ids і посилання — як раніше).
// Модуль легкий: ядра easyBASE сюди не імпортуються (ним користуються головний екран і оболонка),
// ядро приходить аргументом. Перевірка — tests/workspace-tables-mine.test.mjs.

/** Повідомлення сторінки модуля головному екрану (src/workspace-launcher.js). */
export const OPEN_TABLES_MESSAGE = 'easywar-workspace-open-tables';

/** Які картки дашборда таблиць стають плитками, у цьому порядку (ids фокуса й посилання не змінюються). */
export const MINE_KPIS = ['records', 'vacant', 'medical', 'flight', 'fuel', 'marks'];

/** Плитка → модуль-показник easyBASE. */
export const MINE_TO_MODULE = Object.freeze({
  records: 'kpi-people', vacant: 'kpi-staffing', medical: 'kpi-medical', flight: 'kpi-hours', fuel: 'kpi-fuel', marks: 'kpi-marks',
});

/** Дані профілю закриті: рішення easyBASE для теки не прочитати, смуга рахує без них. */
export const DECISIONS_LOCKED = 'Рішення easyBASE недоступні: дані профілю закриті.';

const TONES = Object.freeze({ accent: 'blue', neutral: 'blue', good: 'green', warn: 'amber', bad: 'red' });

/** Скільки хвилин плитки показують прочитане без повторного читання файлів. */
export const CACHE_MINUTES = 5;

/**
 * Плитки однієї теки з ядра easyBASE: `core` — createEasybaseCore(…), `state` — стан смуги (рішення теки,
 * порожній розклад: «Весь доступний період», без фільтрів). Модуль без даних — «—» і причина; помилка
 * читання — червона плитка. Жоден показник не прочитався (теці нема з чого рахувати) — без плиток.
 * → [{ id, moduleId, label, value, note, tone, alert, status }].
 */
export function mineTiles(core, state) {
  if (typeof core?.viewFor !== 'function') return [];
  const tiles = MINE_KPIS.map(id => {
    const moduleId = MINE_TO_MODULE[id];
    const { status = 'empty', view = null, meta = {} } = core.viewFor(moduleId, state) ?? {};
    const ok = status === 'ok' && view;
    return {
      id,
      moduleId,
      label: String((ok && view.label) || meta.title || ''),
      value: ok ? String(view.valueText ?? '') : '—',
      note: String((ok ? view.note ?? view.sub : meta.hint) ?? ''),
      tone: status === 'error' ? 'red' : TONES[ok ? view.tone : 'neutral'] ?? 'blue',
      alert: status === 'error' || Boolean(ok && view.tone === 'bad'),
      status,
    };
  });
  return tiles.some(tile => tile.status === 'ok') ? tiles : [];
}

const isIso = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const dayText = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

/**
 * «станом на дд.мм.рррр»: остання дата даних теки — кінець «Весь доступний період» набору даних, тобто
 * найпізніша дата подій (ПММ, журнал змін, стрибок, відпустка, політ, перевірка; строки ЛЛК і ПМО — не дані
 * й кінця періоду не задають, рішення власника «Обріж»), але не пізніше за сьогодні (кінець відпустки може
 * бути в майбутньому). Тека без нових даних так і показує давню дату. → '' без дати.
 */
export function asOfText(dataset, today) {
  const to = dataset?.range?.to;
  const last = isIso(to) && isIso(today) ? (to < today ? to : today) : isIso(to) ? to : isIso(today) ? today : '';
  return last ? `станом на ${dayText(last)}` : '';
}

/** Підпис під назвою теки з набору даних easyBASE: скільки таблиць і форм прочитано. */
export function folderSummary(dataset) {
  const files = Array.isArray(dataset?.files) ? dataset.files : null;
  if (!files) return '';
  const tables = Array.isArray(dataset.tables) ? dataset.tables.length : 0;
  const failed = files.filter(file => file?.error).length;
  const parts = [`таблиць ${files.length}`, `форм ${tables}`];
  if (failed) parts.push(`не прочитано ${failed}`);
  return parts.join(' · ');
}

const ID = /^[A-Za-z0-9_-]{1,80}$/;

/** Повідомлення «відкрити дашборд теки» з плитки; невідомий фокус відкидається. */
export function openTablesMessage({ folderId = '', focus = '' } = {}) {
  return {
    type: OPEN_TABLES_MESSAGE,
    folderId: ID.test(String(folderId)) ? String(folderId) : '',
    focus: MINE_KPIS.includes(focus) ? focus : '',
  };
}

/** Адреса «Робочого середовища» з відкритим дашбордом таблиць. */
export function workspaceTablesUrl(base, branch, message = {}) {
  const { folderId, focus } = openTablesMessage(message);
  const params = new URLSearchParams({ branch: String(branch || 'air'), tab: 'tables', mode: 'dash' });
  if (folderId) params.set('folder', folderId);
  if (focus) params.set('focus', focus);
  return `${base}?${params}`;
}

/** Розбір адреси «Робочого середовища»: null, якщо вкладку «Таблиці» не просили. */
export function tablesDeepLink(search) {
  const params = new URLSearchParams(String(search || ''));
  if (params.get('tab') !== 'tables') return null;
  const { folderId, focus } = openTablesMessage({ folderId: params.get('folder') ?? '', focus: params.get('focus') ?? '' });
  return { mode: ['files', 'dash', 'people'].includes(params.get('mode')) ? params.get('mode') : 'people', folderId, focus };
}

/** Параметри адреси easyBASE (app.html?app=easybase…) з розібраного посилання: «&tab=tables&mode=…». */
export function easybaseQuery(link) {
  if (!link) return '';
  const params = new URLSearchParams({ tab: 'tables', mode: link.mode });
  if (link.folderId) params.set('folder', link.folderId);
  if (link.focus) params.set('focus', link.focus);
  return `&${params}`;
}

/** Чи ще свіжі прочитані плитки. */
export function cacheFresh(entry, now = Date.now()) {
  return Boolean(entry?.at) && now - entry.at < CACHE_MINUTES * 60 * 1000;
}
