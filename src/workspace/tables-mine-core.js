// Плитки таблиць Excel на «Мій дашборд» (ПС, РВ, ПВК, УДШВ, «Власний модуль»): чиста логіка без DOM.
// Цифри беруться з того самого dashboardModel, що й дашборд вкладки «Таблиці»; клік по плитці
// просить головний екран відкрити «Робоче середовище» → «Таблиці» → «Дашборд» цієї теки.
// Перевірка — tests/workspace-tables-mine.test.mjs.

/** Повідомлення сторінки модуля головному екрану (src/workspace-launcher.js). */
export const OPEN_TABLES_MESSAGE = 'easywar-workspace-open-tables';

/** Які картки дашборда таблиць стають плитками, у цьому порядку. */
export const MINE_KPIS = ['records', 'vacant', 'medical', 'flight', 'fuel', 'marks'];

/** Скільки хвилин плитки показують прочитане без повторного читання файлів. */
export const CACHE_MINUTES = 5;

/** Плитки однієї теки з моделі дашборда таблиць; порожня тека — без плиток. */
export function mineTiles(model) {
  if (!model || model.empty) return [];
  const cards = new Map((model.kpis ?? []).map(card => [card.id, card]));
  return MINE_KPIS.filter(id => cards.has(id)).map(id => {
    const card = cards.get(id);
    return {
      id,
      label: String(card.label ?? ''),
      value: String(card.value ?? ''),
      note: String(card.note ?? ''),
      tone: ['blue', 'green', 'amber', 'red'].includes(card.tone) ? card.tone : 'blue',
      alert: Boolean(card.alert),
    };
  });
}

/** Підпис під назвою теки: скільки таблиць і форм прочитано. */
export function folderSummary(model) {
  const totals = model?.totals;
  if (!totals) return '';
  const failed = (model.files ?? []).filter(file => file.state === 'failed').length;
  const parts = [`таблиць ${totals.files}`, `форм ${totals.forms}`];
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
