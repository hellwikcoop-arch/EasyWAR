// easyBASE: чиста логіка дашборда з модулів (easybase-dashboard.js — лише DOM). Тут: тексти шапки,
// періоду (і перелік дат, не врахованих у «Весь доступний період»), станів і приміток; карта показників «Мого дашборда» на модулі (MINE_TO_MODULE) і куди
// веде посилання `focus`; рядки сітки на 12 колонок; значки картки; модель меню «⋯» (усі пункти по
// порядку); пошук у каталозі «Модулі» за основами слів (апостроф будь-якого написання — один) і
// лічильники фільтрів; відлік каруселі; які модулі застаріли після зміни файлів теки; поля персоналізації
// на картці в конструкторі й редактор слайдів каруселі (тексти, порядок, що можна додати).
// Без DOM, без «зараз» і випадковості. Перевірка — tests/easybase-dashboard.test.mjs.
import { MINE_TO_MODULE } from '../tables-mine-core.js';
import { ART_KINDS, COPY_LIMIT, LABELS, MSG, PERIOD_MODES, contextOf, instancesOf, moduleOf, sourceTables } from './easybase-catalog-core.js';
import { TEXT_LIMITS } from './easybase-state-core.js';
import { count as countWords, date as dayText, isIso } from './easybase-format-core.js';

export { MINE_TO_MODULE };

/** Карусель гортає раз на хвилину; інтервал не налаштовується (рішення власника). */
export const TURN = 60;
export const TITLE = 'Основні показники';
export const PERIOD_CAPTION = 'Спільний період';
export const PERIOD_HINT = `Діє на модулі, у таблиці яких є дата. Решту позначено «${MSG.notPeriod}».`;
export const CONSTRUCTOR_SOON = 'З’явиться в наступному кроці';
export const EMPTY_DASHBOARD = 'На дашборді ще немає модулів. Відкрийте каталог і поставте перший.';
export const NO_FILTERS = 'Фільтрів немає. Натисніть на значення в модулі — смугу, сегмент, рядок чи плитку.';
/** «Льотний склад»: фільтри не додаються тут, лише показуються й прибираються (прототип, `buildChips('p')`). */
export const PEOPLE_NO_FILTERS = 'Фільтрів немає. Їх додають на дашборді — натисканням на значення в модулі.';
/** Примітка внизу дашборда (план §1.9): що easyBASE не показує і де воно лишається. */
export const PHONES_NOTE = 'Телефони й особисті графи на дашборді, у прев’ю та перевірках не показуються. У редакторі запису вони лишаються: це ваш файл.';
export const MOTION_TEXT = Object.freeze({
  on: 'Анімація: увімк.', off: 'Анімація: вимк.', system: 'Анімація: вимк. (налаштування системи)',
});
export const CAROUSEL_EVERY = 'Карусель гортає раз на хвилину. Інтервал не налаштовується.';
export const CAT_FILTERS = Object.freeze([
  ['all', 'Усі'], ['available', 'Доступні'], ['unavailable', 'Недоступні'], ['simple', 'Прості'], ['composite', 'Складніші'],
  ['complex', 'Складні'], ['personal', 'Персоналізація'],
]);
/** Види, у яких немає двійника «Таблицею» (крім KPI зі стовпчиками за місяцями). */
const PLAIN = new Set(['kpi', 'banner', 'image', 'smart', 'carousel']);
const DOT = ' · ';
const arr = value => (Array.isArray(value) ? value : []);
const quote = text => `«${text}»`;

/** Чотири кнопки «Спільного періоду» з точними назвами. */
export function periodOptions(current) {
  return PERIOD_MODES.map(mode => ({ id: mode, label: LABELS.periodModes[mode], current: mode === current }));
}

/* --- «Весь доступний період»: не враховані дати (рішення власника «Обріж», range.outliers) --- */

export const OUTLIERS_SHOW = 'Показати';
export const OUTLIERS_HIDE = 'Сховати';
export const OUTLIERS_LABEL = 'Не враховані дати';
/** Що це за дата: поле дати особи або джерело (журнал, ПММ, журнал польотів, перевірки). */
export const OUTLIER_WHAT = Object.freeze({
  leave: 'Початок відпустки', leaveEnd: 'Кінець відпустки', parachute: 'Останній стрибок',
  fuel: 'Дата звіту ПММ', journal: 'Журнал змін', flights: 'Дата польоту', checks: 'Дата перевірки',
});
/** Чому дату не враховано. */
export const OUTLIER_REASONS = Object.freeze({ isolated: 'далеко від решти дат', window: 'поза межами −15 років … +3 роки' });

/**
 * Примітка під «Весь доступний період»: «Не враховано 1 дату — вона далеко від решти даних.», «… 2 дати — вони …»,
 * «… 21 дату — вони …» (займенник відсилає до всіх дат, тож «вона» — лише для однієї).
 */
export const outlierNote = n => `Не враховано ${countWords(n, ['дату', 'дати', 'дат'])} — ${n === 1 ? 'вона' : 'вони'} далеко від решти даних.`;

/**
 * Рядки переліку не врахованих дат з `dataset.range.outliers` (у тому самому порядку): дата «дд.мм.рррр»,
 * що це за дата, де вона (скорочене ім'я особи; для решти — таблиця й рядок) і чому її не враховано.
 * → [{ key, date, dateText, what, where, reason, reasonText }].
 */
export function outlierRows(dataset) {
  const people = new Map(arr(dataset?.people).map(person => [person.id, person]));
  const tables = new Map(arr(dataset?.tables).map(table => [table.id, table]));
  const sources = {
    fuel: arr(dataset?.fuel), journal: arr(dataset?.journal),
    flights: arr(dataset?.moduleRows?.flights), checks: arr(dataset?.moduleRows?.checks),
  };
  const whereOf = stamp => {
    if (stamp.source === 'person') {
      const person = people.get(stamp.id);
      return person ? person.short || person.name || '' : '';
    }
    const row = arr(sources[stamp.source]).find(item => item.id === stamp.id);
    if (!row) return '';
    const file = String(row.fileName ?? '').replace(/\.[^.]+$/u, '');
    const label = tables.get(row.table)?.label ?? [file, row.sheet].filter(Boolean).join(DOT);
    return Number.isInteger(row.row) ? `${label}, рядок ${row.row}` : label;
  };
  return arr(dataset?.range?.outliers).filter(stamp => isIso(stamp?.date)).map(stamp => {
    const reason = stamp.reason === 'window' ? 'window' : 'isolated';
    return {
      key: `${stamp.source}:${stamp.id}:${stamp.field}`, date: stamp.date, dateText: dayText(stamp.date),
      what: OUTLIER_WHAT[stamp.source === 'person' ? stamp.field : stamp.source] ?? 'Дата',
      where: whereOf(stamp), reason, reasonText: OUTLIER_REASONS[reason],
    };
  });
}

/** Текст стану картки: 'empty' | 'loading' | 'error' | 'stale' (невідомий — «Немає даних»). */
export const stateText = status => LABELS.statuses[status] ?? LABELS.statuses.empty;

/**
 * Куди веде посилання `focus` з плитки «Мого дашборда»: перший екземпляр модуля на дашборді
 * ({ kind: 'instance', id }), інакше вкладка модуля ({ kind: 'tab', tab }), інакше { kind: 'none', title }.
 * Невідомий показник — null.
 */
export function focusTarget(state, modules, focus) {
  const moduleId = MINE_TO_MODULE[focus];
  if (!moduleId) return null;
  const inst = instancesOf(state).find(item => item.moduleId === moduleId);
  if (inst) return { kind: 'instance', id: inst.id, moduleId };
  const module = arr(modules).find(item => item.id === moduleId);
  if (module?.opensTab) return { kind: 'tab', tab: module.opensTab, moduleId };
  return { kind: 'none', moduleId, title: module?.title ?? '' };
}

/**
 * Рядки сітки: модулі по порядку, ширина кожного — `w` з 12 (на вужчій сітці не більше `cols`).
 * → [{ ids: [id екземплярів], used: зайнято колонок }].
 */
export function gridRows(instances, cols = 12) {
  const width = Math.max(1, Math.floor(Number(cols)) || 12);
  const rows = [];
  let row = null;
  for (const inst of arr(instances)) {
    const w = Math.min(width, Math.max(1, Math.floor(Number(inst?.w)) || width));
    if (!row || row.used + w > width) {
      row = { ids: [], used: 0 };
      rows.push(row);
    }
    row.ids.push(inst.id);
    row.used += w;
  }
  return rows;
}

/** Рядок під назвою картки: таблиця й період. */
export const subLine = meta => [meta?.table, meta?.periodText].filter(Boolean).join(DOT);

/** Фільтр у підвалі картки: «Підрозділ — 1 АЕ» (зі зв'язком — «→ …»). */
export const filterText = filter => `${filter.label} — ${filter.value}${filter.via ? ` → ${filter.via}` : ''}`;

/** Назва-посилання картки: останнє слово й «›» не розриваються. */
export function titleParts(title) {
  const text = String(title ?? '');
  const cut = text.lastIndexOf(' ');
  return cut > 0 ? { head: text.slice(0, cut + 1), tail: text.slice(cut + 1) } : { head: '', tail: text };
}

/**
 * Значки картки по порядку: рівень, тип (живий / статичний / …), «Не залежить від періоду»,
 * «Свій період», «Фільтр не діє: немає стовпця «…»», «копій N з 4». → [{ kind, text, full?, icon? }].
 * У вузькій картці (ширина 2 з 12) «Не залежить від періоду» коротшає до «Без періоду»; повний текст —
 * у full (підказка й читач екрана), щоб значок не ламався на два рядки.
 */
export function cardBadges(meta, { narrow = false } = {}) {
  const out = [];
  if (meta?.levelLabel) out.push({ kind: 'level', text: meta.levelLabel });
  let fixed = false;
  for (const text of arr(meta?.typeBadges)) {
    if (text === LABELS.typeBadges.fixed) fixed = true;
    out.push({ kind: text === LABELS.typeBadges.live ? 'live' : text === LABELS.typeBadges.fixed ? 'static' : 'type', text });
  }
  if (!meta?.periodBound && !fixed) {
    out.push(narrow ? { kind: 'noperiod', text: MSG.notPeriodShort, full: MSG.notPeriod } : { kind: 'noperiod', text: MSG.notPeriod });
  }
  if (meta?.ownPeriod) out.push({ kind: 'ownperiod', text: MSG.ownPeriod });
  for (const text of arr(meta?.ignoredTexts)) out.push({ kind: 'ignored', text, icon: 'warn' });
  if (meta?.copiesUsed > 1) out.push({ kind: 'copies', text: `копій ${meta.copiesUsed} з ${COPY_LIMIT}` });
  return out;
}

/** Чи має модуль двійник «Таблицею»: усі види, крім простих; KPI — коли має стовпчики за місяцями. */
export function canTable(result) {
  const kind = result?.view?.kind ?? '';
  if (result?.status !== 'ok' || !kind || kind === 'table') return false;
  return !PLAIN.has(kind) || (kind === 'kpi' && arr(result.view.bars).length > 0);
}

/** Відлік каруселі: «наступний через 0:42», «гортання вимкнено» або порожньо (один слайд). */
export function countdownText(left, auto, count) {
  if (!(count > 1)) return '';
  if (!auto) return 'гортання вимкнено';
  const rest = Math.max(0, Math.floor(Number(left)) || 0);
  return `наступний через ${Math.floor(rest / 60)}:${String(rest % 60).padStart(2, '0')}`;
}

/**
 * Модель меню «⋯» з `core.menuFor(state, id)`: розділи по порядку, як у прототипі. `edit` — конструктор
 * (тоді «Відкрити вкладку» не показується), `moduleId`, `style` — поточний стиль модуля.
 * Кожен розділ — { type, … }: open | note | options | art | swatches | period | parts | carousel | sep |
 * copy | carousel-none | carousel-add | remove.
 */
export function menuModel(menu, { edit = false, style = 'standard' } = {}) {
  if (!menu) return [];
  const out = [];
  // Картка пального після рішення про зв'язок веде і на свою вкладку, і до шторки «Зв’язки таблиць».
  if (menu.opensTab && !edit) out.push({ type: 'open', label: `Відкрити вкладку ${quote(menu.opensTabLabel)}`, tab: menu.opensTab });
  if (menu.opensPanel && !edit) out.push({ type: 'open', label: `Відкрити ${quote(menu.opensPanelLabel)}`, panel: menu.opensPanel });
  if (!menu.opensTab && !menu.opensPanel && menu.noTabText) out.push({ type: 'note', text: `${menu.noTabText}.` });
  const options = (id, label, list, keyOf = item => item.id) => ({
    type: 'options', id, label, options: list.map(item => ({ key: keyOf(item), label: item.label, current: Boolean(item.current) })),
  });
  out.push(options('size', 'Розмір', arr(menu.sizes), item => item.w));
  if (arr(menu.views).length) out.push(options('view', 'Вид', menu.views));
  if (menu.moduleId === 'p-image') out.push({ type: 'art', label: 'Зображення' });
  out.push(options('style', 'Стиль', arr(menu.styles)));
  const current = arr(menu.accents).find(item => item.current)?.label ?? '';
  out.push({
    type: 'swatches', id: 'accent', label: 'Колір', options: arr(menu.accents).map(item => ({ key: item.id, label: item.label, current: Boolean(item.current) })),
    name: style === 'standard' ? current : `${current}${DOT}у цьому стилі колір задає стиль`,
  });
  out.push(options('bg', 'Фон', arr(menu.backgrounds)));
  if (!menu.period) out.push({ type: 'period', label: 'Період', note: menu.periodNote || `${MSG.notPeriod}.` });
  else {
    const period = menu.period;
    const range = period.own && arr(period.modes).some(mode => mode.id === 'range' && mode.current);
    out.push({
      type: 'period', label: 'Період', own: period.own,
      shared: [{ key: 'shared', label: period.sharedLabel, current: !period.own }, { key: 'own', label: period.ownLabel, current: period.own }],
      modes: period.own ? arr(period.modes).map(mode => ({ key: mode.id, label: mode.label, current: Boolean(mode.current) })) : [],
      range: range ? { from: period.from, to: period.to } : null,
      text: period.text,
    });
  }
  if (arr(menu.parts).length) out.push({ type: 'parts', label: 'Склад модуля', parts: menu.parts.map(part => ({ id: part.id, label: part.label, on: Boolean(part.on) })) });
  if (menu.moduleId === 'p-carousel') out.push({ type: 'carousel', label: 'Модулі в каруселі', empty: MSG.carouselEmpty, note: CAROUSEL_EVERY });
  out.push({ type: 'sep' });
  out.push({ type: 'copy', label: 'Копія', small: `копій ${menu.copiesText}`, canCopy: Boolean(menu.canCopy) });
  if (menu.moduleId !== 'p-carousel') {
    const list = arr(menu.carousels);
    if (!list.length) out.push({ type: 'carousel-none', label: 'Додати до каруселі', small: 'каруселі ще немає' });
    list.forEach((item, i) => out.push({
      type: 'carousel-add', id: item.id, label: list.length > 1 ? `Додати до каруселі ${i + 1}` : 'Додати до каруселі', small: item.has ? 'уже в каруселі' : null,
    }));
  }
  out.push({ type: 'remove', label: 'Прибрати з дашборда' });
  out.push({ type: 'note', text: `${menu.removeNote}.` });
  return out;
}

/* ------------------------------------------------------------------ каталог «Модулі» */

/** Слово для пошуку: малі літери (uk), апостроф будь-якого написання — «'». */
export const normWord = text => String(text ?? '').toLocaleLowerCase('uk').replace(/[’ʼ']/gu, '\'');

/** Основа слова: закінчення змінюються («пальне», «пального»), тож шукаємо за першими літерами. */
export function stemOf(word) {
  if (word.length > 5) return word.slice(0, 5);
  if (word.length === 5) return word.slice(0, 4);
  return word;
}

/** Чи підходить модуль каталогу під запит: кожне слово запиту — за основою в назві, описі, стовпцях, видах. */
export function catMatch(entry, query) {
  const words = normWord(query).trim().split(/\s+/u).filter(Boolean);
  if (!words.length) return true;
  const hay = normWord([entry.title, entry.about, entry.tableLabel, entry.kindLabel, entry.levelLabel,
    ...arr(entry.needsLabels), ...arr(entry.adds), ...arr(entry.viewLabels), ...arr(entry.typeBadges)].join(' '));
  return words.every(word => hay.includes(stemOf(word)));
}

/** Чи проходить модуль фільтр-кнопку каталогу. */
export function catPass(entry, filter) {
  // «Доступні» — модулі з даних, як група «Доступні · N» у списку; персоналізація має свій фільтр і групу
  if (filter === 'available') return Boolean(entry.available) && entry.group !== 'personal';
  if (filter === 'unavailable') return !entry.available;
  if (filter === 'simple' || filter === 'composite' || filter === 'complex') return entry.level === filter;
  if (filter === 'personal') return entry.group === 'personal';
  return true;
}

/**
 * Вигляд каталогу: модулі під фільтр і запит, лічильники кнопок фільтра (з урахуванням запиту) і
 * групи «Доступні» / «Персоналізація» / «Недоступні». → { items, total, counts, groups, countText }.
 */
export function catalogView(entries, { filter = 'all', query = '' } = {}) {
  const all = arr(entries);
  const matched = all.filter(entry => catMatch(entry, query));
  const items = matched.filter(entry => catPass(entry, filter));
  const counts = Object.fromEntries(CAT_FILTERS.map(([id]) => [id, matched.filter(entry => catPass(entry, id)).length]));
  const groups = [
    { id: 'available', title: 'Доступні', note: 'є всі потрібні стовпці', items: items.filter(entry => entry.available && entry.group !== 'personal') },
    { id: 'personal', title: LABELS.groups.personal, note: 'даних із таблиць не потребують або беруть їх самі', items: items.filter(entry => entry.available && entry.group === 'personal') },
    { id: 'unavailable', title: 'Недоступні', note: 'бракує стовпців або файл не читається', items: items.filter(entry => !entry.available) },
  ].filter(group => group.items.length);
  return { items, total: all.length, counts, groups, countText: `Показано модулів: ${items.length} з ${all.length}.` };
}

/** Рядки картки каталогу: «Вид», «Потрібні стовпці», «Типовий розмір», «Таблиця», «Копії». */
export function catalogMeta(entry) {
  const views = arr(entry.viewLabels).map((text, i) => (i ? text.charAt(0).toLocaleLowerCase('uk') + text.slice(1) : text));
  return [
    ['Вид:', views.join(', ')],
    ['Потрібні стовпці:', arr(entry.needsLabels).length ? entry.needsLabels.join(', ') : 'не потрібні'],
    ['Типовий розмір:', entry.sizeLabel],
    ['Таблиця:', entry.tableLabel],
    ['Копії:', entry.copiesText],
  ].map(([label, value]) => [label, value || '—']);
}

/** «додасть: «…», «…» — <куди>» для недоступного модуля, якому бракує стовпців; інакше null. */
export function addsText(entry) {
  if (entry.available || entry.reasonKind !== 'columns' || !arr(entry.adds).length) return null;
  return `додасть: ${entry.adds.map(quote).join(', ')}${entry.placeLabel ? ` — ${entry.placeLabel}` : ''}`;
}

/* ------------------------------------------------------------------ застарілі дані */

/**
 * Екземпляри, дані яких застаріли після змін у теці (`changes` — changedFiles з easybase-load.js:
 * { added, removed, changed } назв файлів). Змінений файл — модулі, що беруть дані з його таблиць;
 * модуль із даних без власних таблиць (стан таблиць, журнал) — будь-яка зміна; новий чи зниклий
 * файл — усі модулі з даних. Персоналізація не застаріває. → Set id екземплярів.
 */
export function staleInstances(dataset, state, changes) {
  const added = arr(changes?.added);
  const removed = arr(changes?.removed);
  const changed = new Set(arr(changes?.changed));
  const out = new Set();
  if (!added.length && !removed.length && !changed.size) return out;
  const ctx = contextOf(dataset, state);
  for (const inst of instancesOf(state)) {
    const module = moduleOf(dataset, inst.moduleId);
    if (!module || module.group === 'personal') continue;
    const files = sourceTables(ctx, module).map(id => ctx.tableById.get(id)?.fileName).filter(Boolean);
    if (added.length || removed.length || files.some(name => changed.has(name)) || (!files.length && changed.size)) out.add(inst.id);
  }
  return out;
}

/** Чи змінилися рішення (ролі, зв'язки, стовпці): тоді набір даних будується заново. */
export const decisionsChanged = (a, b) => JSON.stringify(a?.decisions ?? null) !== JSON.stringify(b?.decisions ?? null);

/* ------------------------------------------------------------------ персоналізація на картці й редактор каруселі */

/** Модулі персоналізації, які в конструкторі редагуються просто на картці (як у прототипі). */
export const PERSONAL_EDIT = Object.freeze(['p-banner', 'p-text', 'p-image']);
/** Підписи полів персоналізації (прототип): «Заголовок», «Текст», «Показник», «Число», «Підпис», «Зображення». */
export const PERSONAL_TEXT = Object.freeze({
  heading: 'Заголовок', text: 'Текст', source: 'Показник', number: 'Число', caption: 'Підпис', art: 'Зображення',
  unavailable: ' — немає на цих таблицях',
  noNumber: 'Зараз числа немає:',
});
/** Назва групи полів на картці: «Налаштування модуля «Банер»». */
export const personalGroupLabel = title => `Налаштування модуля ${quote(title)}`;

/**
 * Поля редактора на картці модуля персоналізації, по порядку: { type, key, label, max }. `type` — 'text'
 * (рядок), 'area' (кілька рядків), 'source' (список «Показник»), 'number' (число банера: лише для читання,
 * з підказкою `MSG.bannerNumber`), 'art' (вибір зображення). Банер — заголовок, текст, «Показник», число;
 * напис — заголовок і текст; зображення — вибір і підпис. Межі довжини — з ядра стану. Інший модуль — [].
 */
export function personalFields(moduleId) {
  const text = (key, type = 'text') => ({ type, key, label: PERSONAL_TEXT[key], max: TEXT_LIMITS[key] });
  if (moduleId === 'p-text') return [text('heading'), text('text', 'area')];
  if (moduleId === 'p-banner') {
    return [text('heading'), text('text', 'area'), { type: 'source', key: 'source', label: PERSONAL_TEXT.source },
      { type: 'number', key: 'number', label: PERSONAL_TEXT.number, hint: MSG.bannerNumber }];
  }
  if (moduleId === 'p-image') return [{ type: 'art', key: 'art', label: PERSONAL_TEXT.art }, text('caption')];
  return [];
}

/**
 * Пункти списку «Показник» банера з `core.bannerSources(state)`: { id, label, disabled, selected }.
 * Показник, якого немає на цих таблицях, видно, але обрати не можна: «… — немає на цих таблицях».
 */
export function bannerSourceOptions(sources, current) {
  return arr(sources).map(source => ({
    id: source.id, label: `${source.title}${source.available ? '' : PERSONAL_TEXT.unavailable}`, disabled: !source.available, selected: source.id === current,
  }));
}

/**
 * Підказка під числом банера. Коли показник є — лише `MSG.bannerNumber`; коли його немає на цих таблицях (чи файл
 * не читається), — ще й причина з виду модуля: поле лишається порожнім, а «Показник» можна змінити тут же.
 */
export function bannerNumberHint(res) {
  const reason = res?.status === 'ok' ? '' : String(res?.meta?.hint || res?.meta?.statusText || '').trim();
  return reason ? `${MSG.bannerNumber} ${PERSONAL_TEXT.noNumber} ${reason}` : MSG.bannerNumber;
}

/** Вибір зображення: три вбудовані малюнки, поточний позначено. */
export const artOptions = current => ART_KINDS.map(art => ({ key: art, label: LABELS.arts[art] ?? art, current: art === current }));

/** Тексти редактора слайдів каруселі на картці (конструктор). */
export const SLIDE_TEXT = Object.freeze({
  list: 'Модулі в каруселі',
  up: 'Вище',
  down: 'Нижче',
  remove: 'Прибрати з каруселі',
  add: 'Додати',
  addLabel: 'Модуль для каруселі',
  pick: 'Оберіть модуль…',
  onDash: 'На дашборді',
  fromCat: 'З каталогу',
  keys: 'Стрілки вгору і вниз на кнопках рядка переставляють модуль.',
  first: 'Модуль уже перший у каруселі.',
  last: 'Модуль уже останній у каруселі.',
  nothing: 'Додати більше нічого: усі доступні модулі вже в каруселі.',
});
export const slideMovedText = (title, to, n) => `Модуль ${quote(title)} тепер ${to + 1}-й з ${n} у каруселі.`;
export const slideRemovedText = title => `Модуль ${quote(title)} прибрано з каруселі.`;
export const slideAddedText = title => `Модуль ${quote(title)} додано до каруселі.`;

/** Стрілка на кнопках рядка слайда: вгору −1, вниз 1, інша клавіша 0. */
export function slideKey(key) {
  if (key === 'ArrowUp') return -1;
  if (key === 'ArrowDown') return 1;
  return 0;
}

/**
 * Крок слайда `index` у карусельці з `count` слайдів у напрямку `dir` (−1 / 1).
 * → { from, to, n, edge } — `edge`: 'first' | 'last', якщо слайд уже на краю (тоді `to` = `from`); null — немає такого слайда.
 */
export function slidePlan(count, index, dir) {
  const n = Number.isInteger(count) && count > 0 ? count : 0;
  if (!Number.isInteger(index) || index < 0 || index >= n) return null;
  const to = index + (dir < 0 ? -1 : 1);
  if (to < 0) return { from: index, to: index, n, edge: 'first' };
  if (to >= n) return { from: index, to: index, n, edge: 'last' };
  return { from: index, to, n, edge: null };
}
export const slideEdgeText = edge => (edge === 'first' ? SLIDE_TEXT.first : SLIDE_TEXT.last);

/**
 * Що можна додати до каруселі: групи { label, options: [{ ref, label }] } — «На дашборді» (екземпляри
 * модулів, крім каруселей; повтор модуля — «· копія 2») і «З каталогу» (доступні модулі каталогу, крім
 * каруселі). Те, що вже в каруселі (`slides` — refs або { ref }), не пропонується; порожні групи не повертаються.
 */
export function slideAddGroups({ instances = [], catalog = [], slides = [] } = {}) {
  const taken = new Set(arr(slides).map(item => (typeof item === 'string' ? item : item?.ref)));
  const titles = new Map(arr(catalog).map(entry => [entry.id, entry.title]));
  const seen = new Map();
  const onDash = [];
  for (const inst of arr(instances)) {
    if (!inst || inst.moduleId === 'p-carousel' || !titles.has(inst.moduleId)) continue;
    const k = (seen.get(inst.moduleId) ?? 0) + 1;
    seen.set(inst.moduleId, k);
    if (taken.has(inst.id)) continue;
    const title = titles.get(inst.moduleId);
    onDash.push({ ref: inst.id, label: k > 1 ? `${title}${DOT}копія ${k}` : title });
  }
  const fromCat = arr(catalog).filter(entry => entry.available && entry.id !== 'p-carousel' && !taken.has(entry.id))
    .map(entry => ({ ref: entry.id, label: entry.title }));
  return [{ label: SLIDE_TEXT.onDash, options: onDash }, { label: SLIDE_TEXT.fromCat, options: fromCat }].filter(group => group.options.length);
}

/* ------------------------------------------------------------------ «Льотний склад»: фільтри дашборда */

/**
 * Посилання на записи таблиць (`<таблиця>|r<рядок>`), що лишилися після фільтрів дашборда, з `peopleList`
 * ядра: картка особи «Льотного складу» показується, коли хоч один її запис серед них (`filterPeople`,
 * опція `only`). Без чинних фільтрів — null: картки не відбираються. Так число карток дорівнює kpi-people.
 */
export function peopleRefs(list) {
  if (!arr(list?.appliedFilters).length) return null;
  return new Set(arr(list?.rows).flatMap(row => arr(row?.refs)));
}

/** «На цій вкладці не діють фільтри: Клас — 1 клас.» (фільтри, яких таблиці осіб не мають) або null. */
export function peopleIgnoredText(list, filters) {
  const ignored = arr(list?.ignoredFilters);
  if (!ignored.length) return null;
  const labelOf = role => arr(filters).find(filter => filter?.role === role)?.label;
  const parts = ignored.map(item => [item.label, labelOf(item.role)].filter(Boolean).join(' — '));
  return `На цій вкладці не діють фільтри: ${parts.join('; ')}.`;
}
