// easyBASE: стан дашборда теки — чисті переходи, перенесені з прототипу (core.js, розділ «стан») майже
// дослівно, у формі фабрики `createStateCore(dataset, { today })`: доступність модуля, роки в назвах,
// підрозділи для «Картки підрозділу» й межі «Весь доступний період» беруться з набору даних теки, а
// «сьогодні» передають ззовні (рядок «рррр-мм-дд»). Кожен перехід повертає новий стан і вхідного не змінює.
//
// Стан — те саме, що документ теки без службових полів (docs/WORKSPACE.md, «Документ теки easyBASE»):
//   { layout: { period: { mode: 'week' | 'month' | 'all' | 'range', from?, to? },
//               instances: [{ id: 'iN', moduleId, w, style, accent, background, variant, ownPeriod,
//                             hiddenParts, settings }],
//               seq, carousel: { [instanceId]: { slides: [instanceId | moduleId], auto } },
//               filters: [{ role, value, label }], tables: { [instanceId]: true } },
//     decisions: { links: { accepted: [linkId], declined: [linkId], maps: { [linkId]: { [підрозділ]: [номер] } } },
//                  roles: { [columnKey]: 'confirmed' | 'rejected' },
//                  addedColumns: [{ id, tableKey, label, role, addedBy, place: 'main' | 'own' }],
//                  hiddenColumns: [columnKey] },
//     notice: null | { tone: 'warn', text }, lastId: null | 'iN' }
// `notice` — відмова останньої дії (`refuse`), `lastId` — щойно поставлений модуль; обидва скидає кожен
// наступний перехід. Відмінності від прототипу (план easyBASE, P3): немає вкладки й режиму (стан
// інтерфейсу), «прикладу», «перетворення» файла й демонстраційних станів; видалена графа файла лише
// ховається в easyBASE (`hiddenColumns`), бо EasyWAR файл не змінює; рішення про роль зберігається явно.
// Без DOM, без «зараз», без мережі. Перевірка — tests/easybase-state-core.test.mjs.
import {
  ACCENTS, ADD_SPEC, ART_KINDS, BACKGROUNDS, CATALOG, COPY_LIMIT, DEFAULT_SETTINGS, LABELS, LINKS, MSG, PERIOD_MODES,
  SIZES, STYLES, addedColumnsOf, addedStateOf, availability, bannerHeading, contextOf, copiesOf, defaultSettingsFor,
  instancesOf, mainBlockedText, mainWritable, moduleOf, modulesFor, sourceTables,
} from './easybase-catalog-core.js';
import { FILTER_ROLES, ROLE_DECISIONS } from './easybase-roles-core.js';
import { addDays, addMonths, count, isIso, monthEnd, quote, rangeText } from './easybase-format-core.js';

/* ------------------------------------------------------------------ сталі й тексти */

/** Найбільше модулів на дашборді: 45 модулів × 4 копії. */
export const INSTANCE_LIMIT = 180;
/** Найбільший номер екземпляра («i999999»); далі номери беруться з тих, що звільнилися. */
export const SEQ_LIMIT = 999999;
/** Ідентифікатор екземпляра модуля: «i1» … «i999999». */
export const INSTANCE_ID = /^i[1-9]\d{0,5}$/u;
/** Межі текстів налаштувань і фільтрів (символів). */
export const TEXT_LIMITS = Object.freeze({ heading: 80, text: 280, caption: 80, filterLabel: 80, unit: 200 });
/** Межі карти зв'язку «підрозділ → номери військових частин». */
export const MAP_LIMITS = Object.freeze({ keys: 200, keyLength: 200, codes: 20, codeLength: 40 });
/** Найбільше прихованих граф і ключ графи найбільшої довжини. */
export const HIDDEN_LIMIT = 2000;
export const COLUMN_KEY_LIMIT = 400;
/** Типова карусель типового дашборда (SPEC 6.6 прототипу). */
export const DEFAULT_SLIDES = Object.freeze(['age', 'service', 'hours-unit']);

export const STATE_MSG = Object.freeze({
  columnsInFile: 'У таблицях теки вже є стовпці для цього модуля.',
  noColumn: 'Такого стовпця в таблицях немає.',
  noDependents: 'Жоден модуль і жоден зв’язок не залежить від цього стовпця.',
  addedColumn: 'Цей стовпець додано в easyBASE: у файлі його немає, тож файл не зміниться.',
});
/** Останнє речення попередження «Видалити стовпець…» для графи файла (план easyBASE, §1.9). */
export const fileKeptText = fileName => `У файлі ${quote(fileName)} стовпець лишається: EasyWAR ваш файл не змінює.`;

const MODULES = ['модуль', 'модулі', 'модулів'];

/* ------------------------------------------------------------------ допоміжне */

const BASE = new Map(CATALOG.map(module => [module.id, module]));
const arr = value => (Array.isArray(value) ? value : []);
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const unique = list => [...new Set(list)];
const clone = value => structuredClone(value);
const own = (object, key) => isObject(object) && typeof key === 'string' && Object.hasOwn(object, key);
const addSpecOf = key => (own(ADD_SPEC, key) ? ADD_SPEC[key] : null);
const knownLink = id => LINKS.some(link => link.id === id);
const isKpi = id => typeof id === 'string' && BASE.get(id)?.kind === 'kpi';
const clampIndex = (index, length) => (typeof index === 'number' && Number.isFinite(index)
  ? Math.max(0, Math.min(length, Math.round(index))) : length);
const idNumber = id => (typeof id === 'string' && INSTANCE_ID.test(id) ? Number(id.slice(1)) : 0);

/** Рядок не довший за `limit` (половинку сурогатної пари на краю відкидаємо); не рядок — null. */
export function clipText(value, limit) {
  if (typeof value !== 'string') return null;
  if (value.length <= limit) return value;
  const cut = value.slice(0, limit);
  return /[\uD800-\uDBFF]$/u.test(cut) ? cut.slice(0, -1) : cut;
}

function requireToday(today, where) {
  if (!isIso(today)) throw new TypeError(`${where}: потрібна дата «сьогодні» у вигляді «рррр-мм-дд»`);
}

/* ------------------------------------------------------------------ порожній і типовий стан */

/** Порожні рішення документа теки. */
export const emptyDecisions = () => ({ links: { accepted: [], declined: [], maps: {} }, roles: {}, addedColumns: [], hiddenColumns: [] });

/** Порожній розклад: без модулів, спільний період «Весь доступний період». */
export const emptyLayout = () => ({ period: { mode: 'all' }, instances: [], seq: 0, carousel: {}, filters: [], tables: {} });

/** Порожній стан теки. */
export const emptyState = () => ({ layout: emptyLayout(), decisions: emptyDecisions(), notice: null, lastId: null });

/** Свій період «Строків ЛЛК і ПМО» на типовому дашборді: від 1-го числа минулого місяця до кінця другого наступного. */
export function medicalWindow(today) {
  requireToday(today, 'medicalWindow');
  const first = `${today.slice(0, 7)}-01`;
  return { mode: 'range', from: addMonths(first, -1), to: monthEnd(addMonths(first, 2).slice(0, 7)) };
}

function nextId(layout) {
  if (layout.seq < SEQ_LIMIT) {
    layout.seq += 1;
    return `i${layout.seq}`;
  }
  const used = new Set(layout.instances.map(inst => inst.id));
  for (let n = 1; n <= SEQ_LIMIT; n += 1) if (!used.has(`i${n}`)) return `i${n}`;
  return null;
}

function newInstance(layout, module, patch, settings) {
  const id = nextId(layout);
  const inst = {
    id, moduleId: module.id, w: module.size.w, style: 'standard', accent: 'auto', background: 'none',
    variant: module.views[0], ownPeriod: null, hiddenParts: [], settings: clone(settings ?? DEFAULT_SETTINGS[module.id] ?? {}),
  };
  Object.assign(inst, patch ?? {});
  if (module.id === 'p-carousel') layout.carousel[id] = { slides: [], auto: true };
  return inst;
}

const DEFAULT_ORDER = Object.freeze([
  ['kpi-people', 2], ['kpi-staffing', 2], ['kpi-marks', 2], ['kpi-hours', 2], ['kpi-fuel', 2], ['kpi-medical', 2],
  ['sections', 8], ['staffing', 4],
  ['medical-timeline', 8], ['attention', 4],
  ['fuel-dynamics', 8], ['fuel-left', 4],
  ['klass', 4], ['ranks', 4], ['meteo', 4],
  ['leave-calendar', 6], ['plan-fact', 6],
  ['p-carousel', 6], ['crew-ready', 6],
  ['records', 12],
].map(Object.freeze));

/**
 * Типовий розклад (SPEC 6.6 прототипу): шість показників, далі модулі з даних, карусель із трьома
 * слайдами і «База даних»; спільний період — весь доступний; «Строки ЛЛК і ПМО» мають свій період
 * `medicalWindow(today)`. Модуль стоїть і тоді, коли для нього немає таблиці: він показує, чого бракує.
 */
export function defaultLayout(today) {
  requireToday(today, 'defaultLayout');
  const layout = emptyLayout();
  for (const [moduleId, w] of DEFAULT_ORDER) {
    const patch = { w };
    if (moduleId === 'medical-timeline') patch.ownPeriod = medicalWindow(today);
    const inst = newInstance(layout, BASE.get(moduleId), patch);
    layout.instances.push(inst);
    if (moduleId === 'p-carousel') layout.carousel[inst.id].slides = [...DEFAULT_SLIDES];
  }
  return layout;
}

/** Типовий стан теки: типовий розклад і порожні рішення. */
export const defaultState = today => ({ layout: defaultLayout(today), decisions: emptyDecisions(), notice: null, lastId: null });

/**
 * Копія стану з усіма полями на місці (відсутні — порожні): переходи працюють і з неповним станом.
 * Перевірку значень робить читач документа теки (`easybase-doc-core.js`), тут лише форма.
 */
function shape(state) {
  const src = isObject(state) ? clone(state) : {};
  const layout = isObject(src.layout) ? src.layout : {};
  const decisions = isObject(src.decisions) ? src.decisions : {};
  const links = isObject(decisions.links) ? decisions.links : {};
  const instances = arr(layout.instances).filter(isObject);
  const seq = Number.isInteger(layout.seq) && layout.seq >= 0 ? Math.min(layout.seq, SEQ_LIMIT) : 0;
  return {
    ...src,
    layout: {
      ...layout,
      period: isObject(layout.period) ? layout.period : { mode: 'all' },
      instances,
      seq: Math.max(seq, ...instances.map(inst => idNumber(inst.id))),
      carousel: isObject(layout.carousel) ? layout.carousel : {},
      filters: arr(layout.filters).filter(isObject),
      tables: isObject(layout.tables) ? layout.tables : {},
    },
    decisions: {
      ...decisions,
      links: { ...links, accepted: arr(links.accepted), declined: arr(links.declined), maps: isObject(links.maps) ? links.maps : {} },
      roles: isObject(decisions.roles) ? decisions.roles : {},
      addedColumns: arr(decisions.addedColumns),
      hiddenColumns: arr(decisions.hiddenColumns),
    },
    notice: null,
    lastId: null,
  };
}

/** Чистий перехід: копія стану без `notice` і `lastId`, яку змінює `fn`. */
export function update(state, fn) {
  const next = shape(state);
  fn(next);
  return next;
}

/** Відмова: стан той самий, але з поясненням `notice` (`tone: 'warn'`). */
export function refuse(state, text) {
  const next = shape(state);
  next.notice = { tone: 'warn', text };
  return next;
}

/** Прибрати пояснення попередньої дії. */
export const clearNotice = state => update(state, () => {});

/* ------------------------------------------------------------------ періоди, фільтри, налаштування */

/** Період із документа: один із чотирьох режимів; «Обраний період» — лише з двома справжніми датами (по порядку). */
export function cleanPeriod(period) {
  if (!isObject(period) || !PERIOD_MODES.includes(period.mode)) return null;
  if (period.mode !== 'range') return { mode: period.mode };
  if (!isIso(period.from) || !isIso(period.to)) return null;
  return period.from <= period.to ? { mode: 'range', from: period.from, to: period.to } : { mode: 'range', from: period.to, to: period.from };
}

/** Розміри, які можна дати модулю: з `SIZES`, не менші за найменшу ширину модуля. */
export function sizesFor(moduleId) {
  const module = BASE.get(moduleId);
  return module ? SIZES.filter(size => size >= module.size.minW) : [];
}

/** Назва значення фільтра: вакантні/зайняті й стан ЛЛК — сталі; решта — саме значення. */
export function filterValueLabel(role, value) {
  if (role === 'vacant') return own(LABELS.vacancy, value) ? LABELS.vacancy[value] : null;
  if (role === 'medicalStatus') return own(LABELS.medicalStatuses, value) ? LABELS.medicalStatuses[value] : null;
  return typeof value === 'string' && value ? value : null;
}

/** Фільтр за значенням: роль із `FILTER_ROLES`, непорожнє значення, назва до 80 символів. */
export function cleanFilter(filter) {
  if (!isObject(filter) || !FILTER_ROLES.includes(filter.role)) return null;
  if (typeof filter.value !== 'string' || !filter.value) return null;
  const known = filterValueLabel(filter.role, filter.value);
  if (!known) return null;
  const fixed = filter.role === 'vacant' || filter.role === 'medicalStatus';
  const label = fixed ? known : clipText(typeof filter.label === 'string' && filter.label ? filter.label : known, TEXT_LIMITS.filterLabel);
  return { role: filter.role, value: filter.value, label };
}

/** Напис на фішці фільтра: «Підрозділ: 1 авіаційна ескадрилья». */
export const chipText = filter => `${LABELS.filterRoles[filter.role]}: ${filter.label}`;

/**
 * Налаштування модуля після зміни `patch` (нові об'єкт, вхід не змінюється). Невідомі поля не беруться.
 * «Картка підрозділу» — підрозділ із `units` (без списку — будь-який рядок до 200 символів: документ теки
 * читається без набору даних); банер і напис — заголовок до 80, текст до 280 символів; число банера —
 * лише з модуля-показника (`kind: 'kpi'`), заголовок іде за ним, доки користувач не впише свій;
 * зображення — одне з вбудованих, підпис до 80 символів.
 */
export function applySettings(moduleId, settings, patch, { units = null } = {}) {
  const out = { ...(isObject(settings) ? settings : {}) };
  if (!isObject(patch)) return out;
  const has = key => Object.hasOwn(patch, key);
  if (moduleId === 'unit-card' && has('unit') && typeof patch.unit === 'string') {
    if (Array.isArray(units) ? units.includes(patch.unit) : patch.unit.length <= TEXT_LIMITS.unit) out.unit = patch.unit;
  }
  if (moduleId === 'p-banner' || moduleId === 'p-text') {
    const heading = has('heading') ? clipText(patch.heading, TEXT_LIMITS.heading) : null;
    const text = has('text') ? clipText(patch.text, TEXT_LIMITS.text) : null;
    if (heading != null) out.heading = heading;
    if (text != null) out.text = text;
  }
  if (moduleId === 'p-banner') {
    const fallback = isKpi(out.source) ? out.source : DEFAULT_SETTINGS['p-banner'].source;
    const source = has('source') && isKpi(patch.source) ? patch.source : fallback;
    // Власний заголовок вимикає автоматичний; той самий текст, що й автоматичний, його не вимикає.
    if (has('headingAuto')) out.headingAuto = patch.headingAuto === true;
    else if (has('heading') && typeof patch.heading === 'string') out.headingAuto = out.heading === bannerHeading(source);
    else out.headingAuto = out.headingAuto === true;
    out.source = source;
    if (out.headingAuto) out.heading = bannerHeading(source);
  }
  if (moduleId === 'p-image') {
    if (has('art') && ART_KINDS.includes(patch.art)) out.art = patch.art;
    const caption = has('caption') ? clipText(patch.caption, TEXT_LIMITS.caption) : null;
    if (caption != null) out.caption = caption;
  }
  return out;
}

/**
 * Карта зв'язку «підрозділ → номери військових частин» без сміття: до 200 підрозділів (ключ — id або
 * назва, до 200 символів), до 20 номерів кожному (до 40 символів, без повторів). Порожній список `[]` —
 * рішення «номера немає» (користувач зняв виведений номер): він лишається, щоб виведений номер не
 * повертався сам. Без жодного запису — null.
 */
export function cleanLinkMap(raw) {
  if (!isObject(raw)) return null;
  const out = {};
  let size = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (size >= MAP_LIMITS.keys) break;
    if (!key.trim() || key.length > MAP_LIMITS.keyLength || key === '__proto__') continue;
    const none = Array.isArray(value) && value.length === 0;
    const codes = unique((Array.isArray(value) ? value : [value])
      .filter(code => typeof code === 'string').map(code => code.trim())
      .filter(code => code && code.length <= MAP_LIMITS.codeLength)).slice(0, MAP_LIMITS.codes);
    if (!codes.length && !none) continue;
    out[key] = codes;
    size += 1;
  }
  return size ? out : null;
}

/**
 * Рішення карти зв'язку для підрозділу: номери за назвою чи id. → список номерів (порожній — «номера немає»)
 * або null, коли рішення про підрозділ немає (тоді діє виведений номер). Запис із номерами важить більше за порожній.
 */
export function mapCodesOf(map, keys) {
  if (!isObject(map)) return null;
  const lists = arr(keys).filter(key => typeof key === 'string' && Object.hasOwn(map, key))
    .map(key => unique((Array.isArray(map[key]) ? map[key] : [map[key]])
      .filter(code => typeof code === 'string' && code.trim()).map(code => code.trim())));
  if (!lists.length) return null;
  return lists.find(list => list.length) ?? [];
}

const linkStatus = (state, id) => {
  const links = state?.decisions?.links;
  if (arr(links?.accepted).includes(id)) return 'accepted';
  if (arr(links?.declined).includes(id)) return 'declined';
  return 'open';
};
const LINK_STATUS_LABELS = Object.freeze({ accepted: 'зв’язано', declined: 'не зв’язано', open: 'не вирішено' });

/* ------------------------------------------------------------------ фабрика */

/**
 * Переходи стану для однієї теки. `dataset` — набір даних `buildDataset`, `today` — «рррр-мм-дд»
 * (типово `dataset.today`). Повертає функції з підписами прототипу: `place(state, moduleId, index)` тощо.
 */
export function createStateCore(dataset, { today = dataset?.today } = {}) {
  requireToday(today, 'createStateCore');
  const moduleById = id => (typeof id === 'string' ? moduleOf(dataset, id) : null);
  const units = arr(dataset?.subunits).map(item => item?.name).filter(name => typeof name === 'string' && name);
  const findInstance = (state, id) => instancesOf(state).find(inst => inst.id === id) ?? null;

  /* --- періоди --- */
  const allRange = () => {
    const range = dataset?.range;
    return isIso(range?.from) && isIso(range?.to) ? { from: range.from, to: range.to } : { from: today, to: today };
  };
  /** «Обраний період» без справжніх дат бере попередній обраний період або 30 днів до сьогодні. */
  function rangeOrDefault(period, previous) {
    const clean = cleanPeriod(period);
    if (clean) return clean;
    if (!isObject(period) || period.mode !== 'range') return null;
    const prev = cleanPeriod(previous);
    if (prev?.mode === 'range') return prev;
    return { mode: 'range', from: addDays(today, -29), to: today };
  }
  /** Межі періоду: тиждень — 7 днів до сьогодні включно, місяць — 30, «весь» — від найранішої до найпізнішої дати теки. */
  function periodRange(state, period) {
    const chosen = cleanPeriod(period) ?? cleanPeriod(state?.layout?.period) ?? { mode: 'all' };
    let { from, to } = allRange();
    if (chosen.mode === 'week') { to = today; from = addDays(today, -6); }
    else if (chosen.mode === 'month') { to = today; from = addDays(today, -29); }
    else if (chosen.mode === 'range') { from = chosen.from; to = chosen.to; }
    return { from, to, text: rangeText(from, to), mode: chosen.mode, label: LABELS.periodModes[chosen.mode] };
  }

  /* --- модулі на дашборді --- */
  function place(state, moduleId, index) {
    const module = moduleById(moduleId);
    if (!module) return refuse(state, MSG.unknownModule);
    const avail = availability(contextOf(dataset, state), module);
    if (!avail.available) return refuse(state, avail.reasonKind === 'file' ? avail.reason : MSG.notAvailable);
    if (copiesOf(state, moduleId) >= COPY_LIMIT) return refuse(state, MSG.copyLimit);
    return update(state, next => {
      const inst = newInstance(next.layout, module, null, defaultSettingsFor(dataset, module.id));
      next.layout.instances.splice(clampIndex(index, next.layout.instances.length), 0, inst);
      next.lastId = inst.id;
    });
  }
  function copy(state, id) {
    const source = findInstance(state, id);
    const module = source ? moduleById(source.moduleId) : null;
    if (!module) return refuse(state, MSG.unknownModule);
    if (copiesOf(state, source.moduleId) >= COPY_LIMIT) return refuse(state, MSG.copyLimit);
    return update(state, next => {
      const at = next.layout.instances.findIndex(inst => inst.id === id);
      const inst = newInstance(next.layout, module, {
        w: source.w, style: source.style, accent: source.accent, background: source.background, variant: source.variant,
        ownPeriod: clone(source.ownPeriod ?? null), hiddenParts: arr(source.hiddenParts).slice(), settings: clone(source.settings ?? {}),
      });
      if (module.id === 'p-carousel' && isObject(next.layout.carousel[id])) next.layout.carousel[inst.id] = clone(next.layout.carousel[id]);
      if (next.layout.tables[id] === true) next.layout.tables[inst.id] = true;
      next.layout.instances.splice(at + 1, 0, inst);
      next.lastId = inst.id;
    });
  }
  /** Прибирає лише місце на дашборді: стовпці й дані в таблиці залишаються; слайд-екземпляр стає слайдом модуля. */
  function remove(state, id) {
    const source = findInstance(state, id);
    return update(state, next => {
      if (!source) return;
      next.layout.instances = next.layout.instances.filter(inst => inst.id !== id);
      delete next.layout.carousel[id];
      delete next.layout.tables[id];
      for (const entry of Object.values(next.layout.carousel)) {
        if (!isObject(entry)) continue;
        entry.slides = unique(arr(entry.slides).map(ref => (ref === id ? source.moduleId : ref)));
      }
    });
  }
  /** `toIndex` — місце модуля в порядку ПІСЛЯ перенесення (0 — перший). */
  function move(state, id, toIndex) {
    return update(state, next => {
      const at = next.layout.instances.findIndex(inst => inst.id === id);
      if (at < 0) return;
      const [inst] = next.layout.instances.splice(at, 1);
      next.layout.instances.splice(clampIndex(toIndex, next.layout.instances.length), 0, inst);
    });
  }
  function nudge(state, id, delta) {
    const at = instancesOf(state).findIndex(inst => inst.id === id);
    if (at < 0) return update(state, () => {});
    return move(state, id, at + Math.sign(Number(delta) || 0));
  }
  function edit(state, id, fn) {
    return update(state, next => {
      const inst = next.layout.instances.find(item => item.id === id);
      const module = inst ? moduleById(inst.moduleId) : null;
      if (inst && module) fn(inst, module, next);
    });
  }
  /** Ширина — найближчий дозволений розмір; за рівної відстані — більший. */
  function resize(state, id, w) {
    return edit(state, id, inst => {
      const allowed = sizesFor(inst.moduleId);
      const wanted = typeof w === 'number' ? w : typeof w === 'string' && w.trim() ? Number(w) : Number.NaN;
      if (!Number.isFinite(wanted) || !allowed.length) return;
      inst.w = allowed.reduce((best, size) => {
        const gap = Math.abs(size - wanted);
        const bestGap = Math.abs(best - wanted);
        return gap < bestGap || (gap === bestGap && size > best) ? size : best;
      }, allowed[0]);
    });
  }
  const setStyle = (state, id, style) => edit(state, id, inst => { if (STYLES.includes(style)) inst.style = style; });
  const setAccent = (state, id, accent) => edit(state, id, inst => { if (ACCENTS.includes(accent)) inst.accent = accent; });
  const setBackground = (state, id, background) => edit(state, id, inst => { if (BACKGROUNDS.includes(background)) inst.background = background; });
  const setVariant = (state, id, variant) => edit(state, id, (inst, module) => { if (module.views.includes(variant)) inst.variant = variant; });
  /** `period` = null повертає модуль до спільного періоду. */
  function setOwnPeriod(state, id, period) {
    return edit(state, id, inst => { inst.ownPeriod = period == null ? null : rangeOrDefault(period, inst.ownPeriod) ?? inst.ownPeriod ?? null; });
  }
  function togglePart(state, id, part) {
    const source = findInstance(state, id);
    const module = source ? moduleById(source.moduleId) : null;
    if (!module || !module.parts.includes(part)) return update(state, () => {});
    const hiddenParts = arr(source.hiddenParts);
    const hidden = hiddenParts.includes(part);
    const visible = module.parts.filter(item => !hiddenParts.includes(item)).length;
    if (!hidden && visible <= 1) return refuse(state, MSG.lastPart);
    return edit(state, id, inst => {
      const list = arr(inst.hiddenParts);
      inst.hiddenParts = hidden ? list.filter(item => item !== part) : [...list, part];
    });
  }
  const setSettings = (state, id, patch) => edit(state, id, inst => { inst.settings = applySettings(inst.moduleId, inst.settings, patch, { units }); });
  /** Перемикач «Таблицею»: модуль показує таблицю замість графіка. */
  const setTableView = (state, id, on) => edit(state, id, (inst, module, next) => {
    if (on) next.layout.tables[inst.id] = true;
    else delete next.layout.tables[inst.id];
  });
  /** Типовий розклад замість поточного; рішення про стовпці й зв'язки лишаються. */
  const resetLayout = state => update(state, next => { next.layout = defaultLayout(today); });

  /* --- спільний період і фільтри --- */
  function setPeriod(state, period) {
    const clean = rangeOrDefault(period, state?.layout?.period);
    return update(state, next => { if (clean) next.layout.period = clean; });
  }
  /** Фільтр за тією самою роллю замінює попередній. */
  function addFilter(state, filter) {
    const clean = cleanFilter(filter);
    return update(state, next => {
      if (!clean) return;
      const at = next.layout.filters.findIndex(item => item.role === clean.role);
      if (at >= 0) next.layout.filters[at] = clean;
      else next.layout.filters.push(clean);
    });
  }
  const removeFilter = (state, role) => update(state, next => { next.layout.filters = next.layout.filters.filter(item => item.role !== role); });
  const clearFilters = state => update(state, next => { next.layout.filters = []; });

  /* --- зв'язки між таблицями: нічого не зв'язується мовчки --- */
  function acceptLink(state, id) {
    return update(state, next => {
      if (!knownLink(id)) return;
      const links = next.decisions.links;
      links.accepted = unique([...links.accepted, id]);
      links.declined = links.declined.filter(item => item !== id);
    });
  }
  function declineLink(state, id) {
    return update(state, next => {
      if (!knownLink(id)) return;
      const links = next.decisions.links;
      links.declined = unique([...links.declined, id]);
      links.accepted = links.accepted.filter(item => item !== id);
    });
  }
  /** «Розірвати»: зв'язок знову не вирішено; карта номерів лишається на випадок нового «Зв’язати». */
  function breakLink(state, id) {
    return update(state, next => {
      const links = next.decisions.links;
      links.accepted = links.accepted.filter(item => item !== id);
      links.declined = links.declined.filter(item => item !== id);
    });
  }
  /** Карта «підрозділ → номери» (ручне вирішення); діє лише разом із прийнятим зв'язком. null — прибрати. */
  function setLinkMap(state, id, map) {
    const clean = map == null ? null : cleanLinkMap(map);
    return update(state, next => {
      if (!knownLink(id)) return;
      if (clean) next.decisions.links.maps[id] = clean;
      else delete next.decisions.links.maps[id];
    });
  }
  function linksReport(state) {
    return LINKS.map(link => {
      const status = linkStatus(state, link.id);
      return { id: link.id, title: link.title, text: link.text, status, note: link.notes[status], statusLabel: LINK_STATUS_LABELS[status] };
    });
  }

  /* --- графи: рішення про роль, додані й приховані стовпці --- */
  const fileColumn = key => arr(dataset?.columns).find(column => column?.id === key) ?? null;
  /** Рішення про роль графи файла: 'confirmed', 'rejected' або null (зняти рішення). */
  function setRoleState(state, key, decision) {
    return update(state, next => {
      const column = fileColumn(key);
      if (!column || !column.role || column.personal || column.excluded) return;
      if (decision == null) delete next.decisions.roles[key];
      else if (ROLE_DECISIONS.includes(decision)) next.decisions.roles[key] = decision;
    });
  }
  /** Стовпці модуля — у документ теки (у файлі вони не з'являються); `place` 'main' | 'own' або типове місце модуля. */
  function addColumns(state, moduleId, wherePlace) {
    const module = moduleById(moduleId);
    if (!module || !module.adds.length) return refuse(state, MSG.unknownModule);
    const ctx = contextOf(dataset, state);
    if (addedStateOf(ctx, module).added) return refuse(state, MSG.alreadyAdded);
    const sources = sourceTables(ctx, module);
    if (module.adds.every(add => sources.some(id => ctx.has(id, add.role)))) return refuse(state, STATE_MSG.columnsInFile);
    const fallback = module.place === 'main' && !mainWritable(dataset, module) ? 'own' : module.place;
    const chosen = wherePlace === 'own' || wherePlace === 'main' ? wherePlace : fallback;
    if (chosen === 'main' && !mainWritable(dataset, module)) return refuse(state, mainBlockedText(dataset, module) ?? MSG.noMainTable);
    const columns = addedColumnsOf(dataset, module, chosen);
    const ids = new Set(columns.map(column => column.id));
    return update(state, next => {
      next.decisions.addedColumns = next.decisions.addedColumns
        .filter(column => !(isObject(column) && (column.addedBy === module.id || addSpecOf(column.id)?.module.id === module.id)))
        .concat(columns);
      next.decisions.hiddenColumns = next.decisions.hiddenColumns.filter(key => !ids.has(key));
    });
  }
  /**
   * «Видалити стовпець…»: доданий в easyBASE стовпець зникає з документа теки, графа файла лише ховається
   * в easyBASE (`hiddenColumns`). Не забороняється ніколи: про наслідки заздалегідь каже `dependents`.
   */
  function hideColumn(state, key) {
    return update(state, next => {
      if (addSpecOf(key)) {
        next.decisions.addedColumns = next.decisions.addedColumns.filter(column => !(isObject(column) && column.id === key));
        return;
      }
      if (!fileColumn(key) || next.decisions.hiddenColumns.includes(key)) return;
      if (next.decisions.hiddenColumns.length >= HIDDEN_LIMIT) return;
      next.decisions.hiddenColumns = [...next.decisions.hiddenColumns, key];
    });
  }
  /** «Забути» додані в easyBASE стовпці, що вже є у файлі: їхні записи зникають з документа теки. */
  const forgetAdded = (state, keys) => update(state, next => {
    const ids = new Set(arr(keys).filter(key => typeof key === 'string' && addSpecOf(key)));
    next.decisions.addedColumns = next.decisions.addedColumns.filter(column => !(isObject(column) && ids.has(column.id)));
    next.decisions.hiddenColumns = next.decisions.hiddenColumns.filter(key => !ids.has(key));
  });
  /** «Повернути»: прихована графа файла знову діє. */
  const restoreColumn = (state, key) => update(state, next => {
    next.decisions.hiddenColumns = next.decisions.hiddenColumns.filter(item => item !== key);
  });
  /** Повернути кілька граф: приховані — назад, рішення про роль — зняти (роль знову така, як знайшов реєстр). */
  const restoreColumns = (state, keys) => update(state, next => {
    const ids = new Set(arr(keys).filter(key => typeof key === 'string'));
    next.decisions.hiddenColumns = next.decisions.hiddenColumns.filter(key => !ids.has(key));
    for (const key of ids) if (own(next.decisions.roles, key)) delete next.decisions.roles[key];
  });
  /**
   * Що втратить дані, якщо прибрати графу: модулі (без даних / частину даних), екземпляри на дашборді
   * (і банери з таким числом), зв'язки, фільтри — і текст попередження з чесним останнім реченням.
   */
  function dependents(state, key) {
    const ctx = contextOf(dataset, state);
    const column = ctx.columns.find(item => item.id === key);
    if (!column) return { column: null, modules: [], instances: [], links: [], filters: [], text: STATE_MSG.noColumn };
    const table = ctx.tableById.get(column.table);
    const tableLabel = table?.label ?? column.table;
    const fileName = column.fileName ?? table?.fileName ?? null;
    const roles = [column.role, ...arr(column.provides)].filter(Boolean);
    const modules = modulesFor(dataset);
    const before = modules.map(module => availability(ctx, module).available);
    const usedBy = modules.map(module => sourceTables(ctx, module).includes(column.table));
    const had = roles.filter(role => ctx.has(column.table, role));
    const after = contextOf(dataset, hideColumn(state, key));
    const lost = had.filter(role => !after.has(column.table, role));
    const affected = [];
    modules.forEach((module, i) => {
      if (!before[i] || !usedBy[i] || !module.needs.some(role => lost.includes(role))) return;
      const full = !availability(after, module).available;
      affected.push({ id: module.id, title: module.title, full, effect: full ? 'залишиться без даних' : 'втратить частину даних' });
    });
    const ids = new Set(affected.map(item => item.id));
    const placedInstances = instancesOf(state);
    const bannerSource = inst => (inst.moduleId === 'p-banner' && isObject(inst.settings) ? inst.settings.source : null);
    const instances = placedInstances
      .filter(inst => ids.has(inst.moduleId) || ids.has(bannerSource(inst)))
      .map(inst => ({ id: inst.id, moduleId: inst.moduleId, title: moduleById(inst.moduleId)?.title ?? inst.moduleId }));
    const links = LINKS.filter(link => table?.kind === link.kind && lost.includes(link.role))
      .map(link => ({ id: link.id, title: link.title, accepted: ctx.accepted.has(link.id) }));
    // Прийнятий зв'язок «Підрозділ ↔ Військова частина» без графи ПММ: фільтр за підрозділом перестає діяти лише в
    // модулях пального (`scope: 'fuel'`); графа «Підрозділ» бойового розрахунку лишається, і решта модулів фільтрує далі.
    const viaLink = links.some(link => link.accepted);
    const filters = arr(state?.layout?.filters)
      .filter(filter => isObject(filter) && (lost.includes(filter.role) || (viaLink && filter.role === 'unit')) && own(LABELS.filterRoles, filter.role))
      .map(filter => (lost.includes(filter.role) ? { role: filter.role, label: chipText(filter) } : { role: filter.role, label: chipText(filter), scope: 'fuel' }));
    const placed = new Set([...instances.map(inst => inst.moduleId), ...placedInstances.map(bannerSource).filter(Boolean)]);
    for (const item of affected) item.onDashboard = placed.has(item.id);
    // Назви модулів — лише в списку під попередженням; тут тільки скільки їх.
    const lines = [];
    const fullCount = affected.filter(item => item.full).length;
    const partCount = affected.length - fullCount;
    const said = [];
    if (fullCount) said.push(`без даних ${fullCount === 1 ? 'залишиться' : 'залишаться'} ${count(fullCount, MODULES)}`);
    if (partCount) said.push(`${said.length ? 'частину' : 'Частину'} даних ${partCount === 1 ? 'втратить' : 'втратять'} ${count(partCount, MODULES)}`);
    if (said.length) {
      said[0] = said[0].charAt(0).toUpperCase() + said[0].slice(1);
      lines.push(`${said.join(', ')} — список нижче.`);
    }
    if (links.length) lines.push(`Перестане діяти зв’язок: ${links.map(link => quote(link.title)).join(', ')}.`);
    if (!lines.length) lines.push(STATE_MSG.noDependents);
    lines.push(column.added || !fileName ? STATE_MSG.addedColumn : fileKeptText(fileName));
    return {
      column: { id: column.id, label: column.label, table: column.table, tableLabel, fileName, added: Boolean(column.added) },
      modules: affected, instances, links, filters,
      text: `Стовпець ${quote(column.label)} у таблиці ${quote(tableLabel)}. ${lines.join(' ')}`,
    };
  }

  /* --- карусель --- */
  const isCarousel = (state, id) => findInstance(state, id)?.moduleId === 'p-carousel';
  function slideModule(state, ref) {
    if (typeof ref !== 'string') return null;
    const inst = findInstance(state, ref);
    return moduleById(inst ? inst.moduleId : ref);
  }
  const slidesListOf = (state, carouselId) => arr(state?.layout?.carousel?.[carouselId]?.slides);
  /** Слайд — екземпляр модуля з дашборда або модуль каталогу; карусель у карусель і повтор — ні. */
  function addSlide(state, carouselId, ref) {
    if (!isCarousel(state, carouselId)) return refuse(state, MSG.unknownModule);
    const module = slideModule(state, ref);
    if (!module) return refuse(state, MSG.unknownModule);
    if (module.id === 'p-carousel') return refuse(state, MSG.carouselSelf);
    if (slidesListOf(state, carouselId).includes(ref)) return refuse(state, MSG.carouselHas);
    return update(state, next => {
      const entry = isObject(next.layout.carousel[carouselId]) ? next.layout.carousel[carouselId] : { slides: [], auto: true };
      entry.slides = [...arr(entry.slides), ref];
      next.layout.carousel[carouselId] = entry;
    });
  }
  function removeSlide(state, carouselId, index) {
    return update(state, next => {
      const entry = next.layout.carousel[carouselId];
      if (isObject(entry) && Number.isInteger(index) && index >= 0 && index < arr(entry.slides).length) entry.slides.splice(index, 1);
    });
  }
  function moveSlide(state, carouselId, index, toIndex) {
    return update(state, next => {
      const entry = next.layout.carousel[carouselId];
      if (!isObject(entry) || !Number.isInteger(index) || index < 0 || index >= arr(entry.slides).length) return;
      const [ref] = entry.slides.splice(index, 1);
      entry.slides.splice(clampIndex(toIndex, entry.slides.length), 0, ref);
    });
  }
  function setCarouselAuto(state, carouselId, on) {
    return update(state, next => { if (isObject(next.layout.carousel[carouselId])) next.layout.carousel[carouselId].auto = Boolean(on); });
  }
  function slidesOf(state, carouselId) {
    return slidesListOf(state, carouselId).map(ref => ({ ref, module: slideModule(state, ref) })).filter(item => item.module)
      .map(item => ({ ref: item.ref, moduleId: item.module.id, title: item.module.title }));
  }

  return Object.freeze({
    dataset, today,
    periodRange, rangeOrDefault,
    place, copy, remove, move, nudge, sizesFor, resize, setStyle, setAccent, setBackground, setVariant, setOwnPeriod,
    togglePart, setSettings, setTableView, resetLayout,
    setPeriod, addFilter, removeFilter, clearFilters, chipText,
    acceptLink, declineLink, breakLink, setLinkMap, linksReport,
    setRoleState, addColumns, hideColumn, forgetAdded, restoreColumn, restoreColumns, dependents,
    addSlide, removeSlide, moveSlide, setCarouselAuto, slidesOf,
    refuse, clearNotice,
  });
}
