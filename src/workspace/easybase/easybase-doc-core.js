// easyBASE: документ теки — те, що зберігається в даних профілю (зашифрований запис `profile_data`) під
// ключем `tables.easybase.<id теки>` (план easyBASE, §1.3). Читач перенесено з прототипу (core.js,
// `serialize`/`deserialize`): він терпимий — невідомі поля відкидає, зламаний модуль пропускає, кількості
// й тексти обмежує (до 4 копій модуля, до 180 модулів, заголовок до 80 символів, текст до 280), а
// незчитаний запис замінює типовим розкладом з однією приміткою. Документ:
//   { format: 'easywar.easybase-folder', version: 1, folderId, revision,
//     layout: { period, instances, seq, carousel, filters, tables },
//     decisions: { links: { accepted, declined, maps }, roles, addedColumns, hiddenColumns } }
// (поля — як у стані, `easybase-state-core.js`). Ключі граф — `columnKey` з `tables-label-core.js`:
// файл + аркуш + підпис без грифа, повторений підпис — з номером «#2». Перейменований файл чи аркуш дає
// нові ключі, тож його рішення перестають діяти; рішення для таблиць, яких зараз немає в теці, лишаються
// в документі, але не діють, доки користувач не натисне «Забути» (`orphansOf`, `forgetOrphans`).
// Без DOM, без «зараз», без мережі. Перевірка — tests/easybase-doc-core.test.mjs.
import { columnKey, columnKeys, tableKey } from '../tables-label-core.js';
import { ACCENTS, ADD_SPEC, BACKGROUNDS, CATALOG, COPY_LIMIT, DEFAULT_SETTINGS, LINKS, STYLES } from './easybase-catalog-core.js';
import { normalizeRoleDecisions } from './easybase-roles-core.js';
import { count, isIso, plural } from './easybase-format-core.js';
import {
  COLUMN_KEY_LIMIT, HIDDEN_LIMIT, INSTANCE_ID, INSTANCE_LIMIT, SEQ_LIMIT, TEXT_LIMITS, applySettings, cleanFilter, cleanLinkMap,
  cleanPeriod, defaultLayout, defaultState, sizesFor, update,
} from './easybase-state-core.js';

export { columnKey, columnKeys, tableKey };

/* ------------------------------------------------------------------ сталі й тексти */

export const FORMAT = 'easywar.easybase-folder';
export const VERSION = 1;
/** Ключ документа теки в даних профілю: `tables.easybase.<id теки>` (нижній регістр, до 80 символів). */
export const KEY_PREFIX = 'tables.easybase.';
/** Ключ уподобань інтерфейсу easyBASE: `{ motion: 'auto' | 'off' }`. */
export const UI_KEY = 'tables.easybase-ui';
/** Найдовший ключ запису даних профілю (`profile_data`). */
export const KEY_LIMIT = 80;
/** Найдовший текст запису, який читач ще розбирає (символів). */
export const TEXT_LIMIT = 4 * 1024 * 1024;

/** Межі документа теки. */
export const CAPS = Object.freeze({
  instances: INSTANCE_LIMIT, copies: COPY_LIMIT, heading: TEXT_LIMITS.heading, text: TEXT_LIMITS.text,
  caption: TEXT_LIMITS.caption, filterLabel: TEXT_LIMITS.filterLabel, unit: TEXT_LIMITS.unit, roles: 2000,
  hiddenColumns: HIDDEN_LIMIT, columnKey: COLUMN_KEY_LIMIT, seq: SEQ_LIMIT, chars: TEXT_LIMIT,
});

export const DOC_MSG = Object.freeze({
  corrupted: 'Збережений розклад дашборда цієї теки не прочитався: показано типовий розклад. Таблиці й файли не змінено.',
  locked: 'Розклад дашборда не збережеться: дані профілю закриті. Увійдіть у профіль із паролем.',
  reset: 'Повернути типовий розклад? Модулі й налаштування цієї теки зникнуть. Таблиці й ваші рішення про стовпці та зв’язки не зміняться.',
  forget: 'Забути',
});

/** «Рішення для 3 таблиць, яких немає в теці». */
export const orphansText = n => `Рішення для ${count(n, ['таблиці', 'таблиць', 'таблиць'])}, ${plural(n, ['якої', 'яких', 'яких'])} немає в теці`;

/* ------------------------------------------------------------------ допоміжне */

const BASE = new Map(CATALOG.map(module => [module.id, module]));
const LINK_IDS = Object.freeze(LINKS.map(link => link.id));
const arr = value => (Array.isArray(value) ? value : []);
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const unique = list => [...new Set(list)];
const isAddId = key => typeof key === 'string' && Object.hasOwn(ADD_SPEC, key);
const isColumnKey = key => typeof key === 'string' && key.length > 0 && key.length <= COLUMN_KEY_LIMIT;

/**
 * Ключ документа теки: `tables.easybase.<id>` у нижньому регістрі. Id теки — латинські літери, цифри,
 * «-» і «_» (`folder-<24 hex>` дає 47 символів); інакше або задовгий ключ — null.
 */
export function docKey(folderId) {
  if (typeof folderId !== 'string') return null;
  const id = folderId.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]*$/u.test(id)) return null;
  const key = KEY_PREFIX + id;
  return key.length <= KEY_LIMIT ? key : null;
}

/* ------------------------------------------------------------------ читання частин документа */

/** Розклад із документа без сміття; без масиву модулів — null (тоді береться типовий розклад). */
function readLayout(raw) {
  if (!isObject(raw) || !Array.isArray(raw.instances)) return null;
  const layout = { period: cleanPeriod(raw.period) ?? { mode: 'all' }, instances: [], seq: 0, carousel: {}, filters: [], tables: {} };
  const used = new Map();
  const seen = new Set();
  for (const item of raw.instances) {
    if (layout.instances.length >= INSTANCE_LIMIT) break;
    if (!isObject(item) || typeof item.moduleId !== 'string') continue;
    const module = BASE.get(item.moduleId);
    if (!module || typeof item.id !== 'string' || !INSTANCE_ID.test(item.id) || seen.has(item.id)) continue;
    if ((used.get(module.id) ?? 0) >= COPY_LIMIT) continue;
    seen.add(item.id);
    used.set(module.id, (used.get(module.id) ?? 0) + 1);
    const hidden = unique(arr(item.hiddenParts).filter(part => module.parts.includes(part)));
    layout.instances.push({
      id: item.id,
      moduleId: module.id,
      w: sizesFor(module.id).includes(item.w) ? item.w : module.size.w,
      style: STYLES.includes(item.style) ? item.style : 'standard',
      accent: ACCENTS.includes(item.accent) ? item.accent : 'auto',
      background: BACKGROUNDS.includes(item.background) ? item.background : 'none',
      variant: module.views.includes(item.variant) ? item.variant : module.views[0],
      ownPeriod: cleanPeriod(item.ownPeriod),
      hiddenParts: hidden.length < module.parts.length ? hidden : [],
      settings: applySettings(module.id, DEFAULT_SETTINGS[module.id] ?? {}, item.settings),
    });
    layout.seq = Math.max(layout.seq, Number(item.id.slice(1)));
  }
  if (typeof raw.seq === 'number' && Number.isFinite(raw.seq)) layout.seq = Math.max(layout.seq, Math.min(SEQ_LIMIT, Math.floor(raw.seq)));
  const byId = new Map(layout.instances.map(inst => [inst.id, inst]));
  const carousel = isObject(raw.carousel) ? raw.carousel : {};
  for (const inst of layout.instances) {
    if (inst.moduleId !== 'p-carousel') continue;
    const entry = Object.hasOwn(carousel, inst.id) && isObject(carousel[inst.id]) ? carousel[inst.id] : {};
    const slides = unique(arr(entry.slides).filter(ref => {
      if (typeof ref !== 'string') return false;
      const moduleId = byId.get(ref)?.moduleId ?? (BASE.has(ref) ? ref : null);
      return Boolean(moduleId) && moduleId !== 'p-carousel';
    }));
    layout.carousel[inst.id] = { slides, auto: entry.auto !== false };
  }
  for (const item of arr(raw.filters)) {
    const clean = cleanFilter(item);
    if (clean && !layout.filters.some(filter => filter.role === clean.role)) layout.filters.push(clean);
  }
  const tables = isObject(raw.tables) ? raw.tables : {};
  for (const inst of layout.instances) if (Object.hasOwn(tables, inst.id) && tables[inst.id] === true) layout.tables[inst.id] = true;
  return layout;
}

/**
 * Додані стовпці: лише відомі каталогу; місце й таблицю модуля бере перший його запис («own» —
 * `own.<модуль>`, «main» — потрібен ключ таблиці); назва, роль і модуль — з каталогу, а не з запису.
 */
function readAdded(list) {
  const groups = new Map();
  for (const raw of arr(list)) {
    if (!isObject(raw) || !isAddId(raw.id)) continue;
    const { module } = ADD_SPEC[raw.id];
    let group = groups.get(module.id);
    if (!group) {
      const place = raw.place === 'own' || raw.place === 'main' ? raw.place : null;
      const key = place === 'own' ? `own.${module.id}` : place === 'main' && isColumnKey(raw.tableKey) ? raw.tableKey : null;
      if (!key) continue;
      group = { place, tableKey: key, ids: new Set() };
      groups.set(module.id, group);
    }
    group.ids.add(raw.id);
  }
  const out = [];
  for (const [moduleId, group] of groups) {
    for (const add of BASE.get(moduleId).adds) {
      const id = `add.${moduleId}.${add.key}`;
      if (group.ids.has(id)) out.push({ id, tableKey: group.tableKey, label: add.label, role: add.role, addedBy: moduleId, place: group.place });
    }
  }
  return out;
}

/** Рішення документа без сміття: відомі зв'язки й карти, ролі, додані й приховані стовпці — у своїх межах. */
function readDecisions(raw) {
  const src = isObject(raw) ? raw : {};
  const links = isObject(src.links) ? src.links : {};
  const accepted = unique(arr(links.accepted).filter(id => LINK_IDS.includes(id)));
  const declined = unique(arr(links.declined).filter(id => LINK_IDS.includes(id) && !accepted.includes(id)));
  const rawMaps = isObject(links.maps) ? links.maps : {};
  const maps = {};
  for (const id of LINK_IDS) {
    const map = Object.hasOwn(rawMaps, id) ? cleanLinkMap(rawMaps[id]) : null;
    if (map) maps[id] = map;
  }
  const roles = Object.fromEntries(Object.entries(normalizeRoleDecisions(src.roles))
    .filter(([key]) => !isAddId(key)).slice(0, CAPS.roles));
  const hiddenColumns = unique(arr(src.hiddenColumns).filter(key => isColumnKey(key) && !isAddId(key))).slice(0, HIDDEN_LIMIT);
  return { links: { accepted, declined, maps }, roles, addedColumns: readAdded(src.addedColumns), hiddenColumns };
}

/* ------------------------------------------------------------------ запис і читання */

/**
 * Документ теки зі стану (об'єкт; у дані профілю його кладуть як JSON). `notice` і `lastId` не
 * зберігаються; модулі й рішення проходять ті самі перевірки, що й під час читання.
 */
export function serialize(state, { folderId = null, revision = 0 } = {}) {
  const layoutSource = isObject(state?.layout) ? state.layout : {};
  const layout = readLayout(Array.isArray(layoutSource.instances) ? layoutSource : { ...layoutSource, instances: [] });
  return {
    format: FORMAT,
    version: VERSION,
    folderId: typeof folderId === 'string' && folderId ? folderId : null,
    revision: Number.isSafeInteger(revision) && revision >= 0 ? revision : 0,
    layout,
    decisions: readDecisions(state?.decisions),
  };
}

/**
 * Стан теки з документа (рядок JSON або вже розібраний об'єкт): `{ state, revision, status, note }`.
 * Запису немає — типовий стан, `status: 'empty'`, без примітки. Не JSON, задовгий текст, не той формат
 * або розклад без масиву модулів — типовий розклад і примітка `DOC_MSG.corrupted` (`status: 'corrupted'`);
 * рішення з документа того самого формату при цьому лишаються. Інша версія читається так само терпимо;
 * `folderId` у документі не перевіряється: теку визначає ключ запису.
 */
export function deserialize(saved, { today } = {}) {
  if (!isIso(today)) throw new TypeError('deserialize: потрібна дата «сьогодні» у вигляді «рррр-мм-дд»');
  const corrupted = () => ({ state: defaultState(today), revision: 0, status: 'corrupted', note: DOC_MSG.corrupted });
  if (saved == null || saved === '') return { state: defaultState(today), revision: 0, status: 'empty', note: null };
  let raw = saved;
  if (typeof saved === 'string') {
    if (saved.length > TEXT_LIMIT) return corrupted();
    try {
      raw = JSON.parse(saved);
    } catch {
      return corrupted();
    }
  }
  if (!isObject(raw) || raw.format !== FORMAT) return corrupted();
  const layout = readLayout(raw.layout);
  const state = { layout: layout ?? defaultLayout(today), decisions: readDecisions(raw.decisions), notice: null, lastId: null };
  const revision = Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0;
  return layout ? { state, revision, status: 'ok', note: null } : { state, revision, status: 'corrupted', note: DOC_MSG.corrupted };
}

/** Уподобання інтерфейсу easyBASE (`UI_KEY`): лише `motion` — 'off' або типове 'auto'. */
export function cleanUi(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = raw.length <= 4096 ? JSON.parse(raw) : null;
    } catch {
      value = null;
    }
  }
  return { motion: isObject(value) && value.motion === 'off' ? 'off' : 'auto' };
}

/* ------------------------------------------------------------------ рішення для таблиць, яких немає в теці */

/**
 * Чи стосується ключ таблиці, що є в теці зараз: ключ таблиці або графи під нею, а також будь-що з
 * файла, який є в теці, але не прочитався (файл міг бути відкритий деінде — рішення не губимо).
 */
function presenceOf(dataset) {
  const tables = arr(dataset?.tables).map(table => table?.id).filter(id => typeof id === 'string' && id);
  const failed = arr(dataset?.files).filter(file => typeof file?.id === 'string' && file.id && file.error).map(file => `${file.id}|`);
  return key => typeof key !== 'string' || isAddId(key) || key.startsWith('own.')
    || tables.some(id => key === id || key.startsWith(`${id}|`)) || failed.some(prefix => key.startsWith(prefix));
}
/** Таблиця, до якої належить ключ графи, якої в теці немає: перші дві частини «файл|аркуш». */
const tableOfKey = key => key.split('|').slice(0, 2).join('|');

/**
 * Рішення, що не діють, бо їхніх таблиць зараз немає в теці (файл перейменовано, переміщено, відкрито
 * деінде): ролі граф, приховані графи, стовпці, додані до основної таблиці.
 * → { count, tableKeys, roles, hiddenColumns, addedColumns, text } (`text` — null, якщо таких немає).
 */
export function orphansOf(state, dataset) {
  const decisions = isObject(state?.decisions) ? state.decisions : {};
  const present = presenceOf(dataset);
  const roles = Object.keys(isObject(decisions.roles) ? decisions.roles : {}).filter(key => !present(key));
  const hiddenColumns = unique(arr(decisions.hiddenColumns).filter(key => typeof key === 'string' && !present(key)));
  const added = arr(decisions.addedColumns).filter(column => isObject(column) && column.place === 'main'
    && typeof column.tableKey === 'string' && !present(column.tableKey));
  const tableKeys = unique([...roles.map(tableOfKey), ...hiddenColumns.map(tableOfKey), ...added.map(column => column.tableKey)])
    .sort((a, b) => a.localeCompare(b, 'uk'));
  return {
    count: tableKeys.length, tableKeys, roles, hiddenColumns, addedColumns: unique(added.map(column => column.id)),
    text: tableKeys.length ? orphansText(tableKeys.length) : null,
  };
}

/** «Забути»: прибрати з документа рішення для таблиць, яких немає в теці; решта рішень і розклад лишаються. */
export function forgetOrphans(state, dataset) {
  const present = presenceOf(dataset);
  return update(state, next => {
    const { decisions } = next;
    for (const key of Object.keys(decisions.roles)) if (!present(key)) delete decisions.roles[key];
    decisions.hiddenColumns = decisions.hiddenColumns.filter(key => typeof key === 'string' && present(key));
    decisions.addedColumns = decisions.addedColumns.filter(column => !(isObject(column) && column.place === 'main'
      && typeof column.tableKey === 'string' && !present(column.tableKey)));
  });
}
