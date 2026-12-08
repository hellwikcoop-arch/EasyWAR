// easyBASE: зв'язки таблиць — чиста логіка (план easyBASE, P6 ч. 3; §1.4, §1.6, §1.8). Тут:
// - модель відповідності «підрозділ → номер військової частини» для зв'язку «Підрозділ ↔ Військова частина»
//   (LINK_UNIT): що easyBASE вивів сам (та сама назва, «в/ч …» у заголовку аркуша, номер у посаді чи
//   підрозділі запису), чи можна зв'язати без питань (`derivable`), рядки діалогу відповідності з
//   попереднім вибором (збережена карта лишається й після «Розірвати», інакше — виведений номер) і карта з
//   вибору користувача — її пише лише `setLinkMap` у `decisions.links` документа теки;
// - модель шторки «Зв’язки таблиць»: пари таблиць і розбіжності сьогоднішнього tables-links-core (не більше
//   300 рядків і чесне «Показано 300 з N»), неточні збіги осіб (не той самий запис імені, лише дата
//   народження, різні дати, кілька посад чи записів Ф-21, неоднозначні збіги й позначки EasyFLY) і рішення
//   про зв'язки з діями «Розірвати» / «Номери частин…» / «Повернути пропозицію».
// Нічого не зв'язується мовчки: модель лише каже, що питати. Файли користувача тут не змінюються, особистих
// граф у моделі немає (tables-links-core порівнює лише дату народження, звання й наліт). Без DOM, без «зараз»,
// без мережі. Перевірка — tests/easybase-links-core.test.mjs.
import { LINK_CONFLICT_LIMIT, filterConflicts } from '../tables-links-core.js';
import { LINKS } from './easybase-catalog-core.js';
import { LINK_UNIT } from './easybase-data-core.js';
import { count, date, num, quote } from './easybase-format-core.js';
import { cleanLinkMap, mapCodesOf } from './easybase-state-core.js';

const arr = value => (Array.isArray(value) ? value : []);
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const unique = list => [...new Set(list)];

/** Скільки рядків показує кожен список шторки (як «Зв’язки між таблицями» сьогодні). */
export const LINKS_LIMIT = LINK_CONFLICT_LIMIT;
/** Скільки назв підрозділів без номера назвати в підсумку; решта — «і ще N». */
const NAMES_SHOWN = 3;
const UNIT_LINK = LINKS.find(link => link.id === LINK_UNIT);
const SUBUNITS = Object.freeze(['підрозділу', 'підрозділів', 'підрозділів']);

/* ------------------------------------------------------------------ тексти */

export const LINKS_TEXT = Object.freeze({
  drawer: 'Зв’язки таблиць',
  open: 'Відкрити «Зв’язки таблиць»',
  close: 'Закрити',
  closeDrawer: 'Закрити «Зв’язки таблиць»',
  ask: 'Зв’язати таблиці?',
  link: 'Зв’язати',
  noLink: 'Не зв’язувати',
  later: 'Пізніше',
  cancel: 'Скасувати',
  accepted: 'Зв’язано. Фільтр за підрозділом тепер діє й на таблицю ПММ.',
  declined: 'Не зв’язано. Таблиця ПММ на цей фільтр не реагує.',
  mapTitle: 'Номери військових частин',
  mapText: 'З таблиць не видно, до якої військової частини належить кожен підрозділ. Оберіть номер із графи «Військова частина» '
    + 'таблиці ПММ. Підрозділ без номера фільтр у модулях пального не зачепить. Вибір зберігається в документі теки: файли не змінюються.',
  none: '— не вказано —',
  pickOne: 'Оберіть номер частини хоча б для одного підрозділу.',
  noCodes: 'У таблиці ПММ немає номерів у графі «Військова частина»: зв’язати нема з чим.',
  save: 'Зберегти номери',
  codes: 'Номери частин…',
  breakLink: 'Розірвати',
  restore: 'Повернути пропозицію',
  broken: 'Зв’язок розірвано.',
  restored: 'Пропозицію зв’язку повернуто.',
  codesSaved: 'Номери частин збережено.',
  loading: 'Зв’язки між таблицями ще читаються…',
  conflicts: 'Розбіжності між таблицями',
  pairs: 'Пари таблиць',
  noPairs: 'Жодна особа не трапляється у двох таблицях.',
  noConflicts: 'Спільні графи (дата народження, звання, наліт) у таблицях збігаються.',
  field: 'Графа розбіжностей',
  allFields: 'Усі графи',
  columns: Object.freeze(['Особа', 'Графа', 'Що в таблицях']),
  inexact: 'Неточні збіги осіб',
  noInexact: 'Усі особи зіставлено точно: те саме прізвище з ініціалами, без суперечностей.',
  inexactNote: 'easyBASE зіставив цих осіб сам, але не за точним записом імені, або не зміг зіставити зовсім. Перевірте їх у таблицях.',
  decisions: 'Рішення про зв’язки',
  decisionsNote: 'Нічого не зв’язується мовчки: зв’язок діє лише після вашого «Зв’язати».',
  openRecord: 'Відкрити запис',
  /** Чому числа шторки й картки «Зв’язки» різні: шторка порівнює файли інакше й без фільтрів дашборда. */
  compareNote: 'Розбіжності нижче — окреме порівняння, як у «Зв’язках між таблицями»: усі книги теки за прізвищем з ініціалами, '
    + 'усі спільні графи й без фільтрів дашборда. Тому їхні числа можуть відрізнятися від картки.',
});

/**
 * Що каже картка «Зв’язки» (`core.linksSummary`): ті самі числа, що на дашборді, разом із фільтром, якщо він діє.
 * → { text, filters, note } або null.
 */
export function cardSummaryPart(summary) {
  if (!isObject(summary)) return null;
  const filters = arr(summary.filters);
  const text = `Картка «Зв’язки»: у кількох таблицях ${num(summary.linked)} з ${count(summary.people, ['особи', 'осіб', 'осіб'])}, `
    + `розбіжностей між бойовим розрахунком і Ф-21 — ${num(summary.conflicts)}.`;
  return {
    text,
    filters: filters.length ? `${filters.length === 1 ? 'Діє фільтр' : 'Діють фільтри'} дашборда: ${filters.join('; ')}.` : null,
    note: LINKS_TEXT.compareNote,
  };
}

/** Звідки easyBASE узяв номер частини підрозділу (data-core, `unitCodeSource`). */
export const SOURCE_TEXT = Object.freeze({
  name: 'та сама назва в таблиці ПММ',
  title: 'номер у заголовку аркуша',
  text: 'номер у графі «Посада» чи «Підрозділ»',
  decision: 'вказано вами',
  found: 'знайдено в таблицях',
});

/** Підрозділ без номера частини (у таблицях немає або знято рішенням). */
const NO_CODE = 'номера немає';

const STATUS_TONES = Object.freeze({ accepted: 'good', declined: 'neutral', open: 'warn' });
const STATUS_LABELS = Object.freeze({ accepted: 'зв’язано', declined: 'не зв’язано', open: 'не вирішено' });

/* ------------------------------------------------------------------ відповідність «підрозділ → номер» */

function statusOf(state, id) {
  const links = isObject(state?.decisions?.links) ? state.decisions.links : {};
  if (arr(links.accepted).includes(id)) return 'accepted';
  if (arr(links.declined).includes(id)) return 'declined';
  return 'open';
}
/** Збережена карта зв'язку (і тоді, коли зв'язок розірвано чи відхилено): { назва або id підрозділу: [номери] }. */
const savedMap = state => cleanLinkMap(state?.decisions?.links?.maps?.[LINK_UNIT]) ?? {};
const codesLabel = codes => codes.join(', ');

/**
 * Модель зв'язку «Підрозділ ↔ Військова частина» з набору даних теки й поточного стану:
 * { id, title, status, codes, derivable, saved, rows: [{ key, name, derived, source, candidates, saved, note,
 *   options: [{ label, codes }], selected }] }.
 * - `codes` — номери з графи «Військова частина» таблиці ПММ; кожен рядок діалогу пропонує лише їх
 *   (і збережений раніше набір із кількох номерів, якщо він є);
 * - `derived` — номер, який easyBASE вивів сам (рівно один доказ у таблицях), `source` — звідки;
 * - `derivable` — номер виведено для кожного підрозділу: «Зв’язати» тоді приймає зв'язок без діалогу;
 * - `selected` — попередній вибір: збережена карта, інакше виведений номер, інакше «— не вказано —»;
 * - `cleared` — користувач зняв виведений номер («— не вказано —»): у карті порожній список, номер не діє.
 */
export function unitLinkModel(dataset, state) {
  const codes = unique(arr(dataset?.unitCodes).filter(code => typeof code === 'string' && code.trim()));
  const saved = savedMap(state);
  const rows = arr(dataset?.subunits).map(sub => {
    const candidates = arr(sub.unitCodeCandidates).slice();
    const derived = candidates.length === 1 ? [candidates[0]] : [];
    const decided = mapCodesOf(saved, [sub.name, sub.id]);
    const kept = arr(decided);
    const cleared = decided !== null && !kept.length;
    const source = !derived.length ? null
      : sub.unitCodeSource && sub.unitCodeSource !== 'decision' ? sub.unitCodeSource : 'found';
    const options = [{ label: LINKS_TEXT.none, codes: [] }, ...codes.map(code => ({ label: code, codes: [code] }))];
    const chosen = kept.length ? kept : cleared ? [] : derived;
    let selected = 0;
    if (chosen.length === 1 && codes.includes(chosen[0])) selected = codes.indexOf(chosen[0]) + 1;
    else if (chosen.length) {
      options.push({ label: codesLabel(chosen), codes: chosen.slice() });
      selected = options.length - 1;
    }
    let note;
    if (kept.length) note = `${SOURCE_TEXT.decision}: ${codesLabel(kept)}`;
    else if (cleared) note = `${SOURCE_TEXT.decision}: ${NO_CODE}`;
    else if (derived.length) note = SOURCE_TEXT[source];
    else if (candidates.length > 1) note = `у таблицях кілька номерів: ${codesLabel(candidates)}`;
    else note = 'у таблицях номера немає';
    return { key: sub.name, name: sub.name, derived, source, candidates, saved: kept, cleared, note, options, selected };
  });
  return {
    id: LINK_UNIT, title: UNIT_LINK?.title ?? '', status: statusOf(state, LINK_UNIT), codes, rows,
    derivable: codes.length > 0 && rows.every(row => row.derived.length === 1),
    saved: Object.keys(saved).length > 0,
  };
}

const namesText = names => {
  const shown = names.slice(0, NAMES_SHOWN).map(quote).join(', ');
  return names.length > NAMES_SHOWN ? `${shown} і ще ${num(names.length - NAMES_SHOWN)}` : shown;
};

/**
 * Карта з вибору в діалозі. `picks` — номер обраного варіанта для кожного рядка моделі (по порядку; рядок
 * чи індекс, як дає <select>). → { map, chosen, total, missing: [назви без номера], ok }: `map` — для
 * `setLinkMap` (підрозділи з номером; підрозділ із виведеним номером, для якого обрано «— не вказано —», —
 * з порожнім списком: інакше виведений номер діяв би далі), `ok` — обрано хоч один номер.
 */
export function linkMapFrom(model, picks) {
  const rows = arr(model?.rows);
  const list = arr(picks);
  const map = {};
  const missing = [];
  rows.forEach((row, index) => {
    const at = Number.parseInt(list[index], 10);
    const codes = Number.isInteger(at) ? arr(row.options[at]?.codes) : [];
    if (codes.length) map[row.key] = codes.slice();
    else {
      if (arr(row.derived).length) map[row.key] = [];
      missing.push(row.name);
    }
  });
  const clean = cleanLinkMap(map);
  const chosen = clean ? Object.values(clean).filter(codes => codes.length).length : 0;
  return { map: chosen ? clean : null, chosen, total: rows.length, missing, ok: chosen > 0 };
}

/** Що сказати після «Зв’язати» з номерами: скільки підрозділів отримали номер і хто лишився без нього. */
export function linkedText(result, { saved = false } = {}) {
  const head = saved ? LINKS_TEXT.codesSaved : 'Зв’язано.';
  if (!result?.missing?.length) {
    return `${head} Номери частин вказано для всіх підрозділів (${num(result?.total ?? 0)}): фільтр за підрозділом діє й на таблицю ПММ.`;
  }
  const many = result.missing.length > 1;
  return `${head} Номери частин вказано для ${num(result.chosen)} з ${count(result.total, SUBUNITS)}. `
    + `${many ? 'Без номера' : 'Без номера лишився'} ${namesText(result.missing)}: для ${many ? 'них' : 'нього'} модулі пального за фільтром нічого не покажуть.`;
}

/**
 * Номери частин підрозділів, з якими зараз працює прийнятий зв'язок: збережена карта, інакше виведений номер.
 * → [{ name, codes, text }] (`text` — «А0001 · номер у заголовку аркуша» або «номера немає»).
 */
export function unitCodesList(dataset, state) {
  const model = unitLinkModel(dataset, state);
  return model.rows.map(row => {
    if (row.cleared) return { name: row.name, codes: [], text: `${NO_CODE} · ${SOURCE_TEXT.decision}` };
    const codes = row.saved.length ? row.saved : row.derived;
    if (!codes.length) return { name: row.name, codes: [], text: NO_CODE };
    return { name: row.name, codes: codes.slice(), text: `${codesLabel(codes)} · ${row.saved.length ? SOURCE_TEXT.decision : SOURCE_TEXT[row.source]}` };
  });
}

/* ------------------------------------------------------------------ шторка «Зв’язки таблиць» */

const cutText = (shown, total, what) => (total > shown ? `Показано ${num(shown)} з ${num(total)} ${what}.` : null);
const where = item => `${item.fileName} · ${item.sheet}, рядок ${num(item.row)}`;
const refOf = (item, key) => ({ key, fileName: item.fileName, sheet: item.sheet, row: item.row });

/** Розбіжності й пари з linksModel (tables-links-core): графа `field` ('' — усі), не більше LINKS_LIMIT рядків. */
function conflictsPart(links, field) {
  const all = arr(links?.conflicts);
  const fields = arr(links?.fields);
  const pick = fields.some(item => item.id === field) ? field : '';
  const shown = filterConflicts(all, pick);
  const rows = shown.slice(0, LINKS_LIMIT).map(item => ({
    person: item.person, key: item.key, field: item.field, label: item.label,
    variants: arr(item.variants).map(variant => ({
      text: variant.text, suspect: Boolean(variant.suspect),
      entries: arr(variant.entries).map(entry => ({
        ref: { key: entry.key, fileName: entry.fileName, sheet: entry.sheet, row: entry.row },
        text: `${variant.text} — ${entry.fileName} · ${entry.sheet}`,
      })),
    })),
  }));
  return {
    summary: `Та сама особа (прізвище + ініціали) у кількох таблицях: ${num(arr(links?.linked).length)} з ${num(links?.people ?? 0)}. `
      + 'Розбіжності — графи, де таблиці кажуть різне; клік по значенню відкриває запис.',
    pairs: arr(links?.pairs).map(pair => `${pair.a} ↔ ${pair.b} · осіб ${num(pair.people)}`),
    field: pick,
    fields: [{ value: '', label: `${LINKS_TEXT.allFields} — ${num(all.length)}` }, ...fields.map(item => ({ value: item.id, label: `${item.label} — ${num(item.count)}` }))],
    rows,
    total: shown.length,
    all: all.length,
    cut: cutText(rows.length, shown.length, 'розбіжностей'),
  };
}

/**
 * Неточні збіги осіб з набору даних (data-core `links`) і позначок EasyFLY (`marks` — `attachSelfUpdates(...).ambiguous`,
 * [{ key, ids }]; `names` — { id особи «Льотного складу»: ім'я }). Кожен рядок — { kind, chip, tone, person, text,
 * where, ref }; `ref` відкриває запис у «Файлах».
 */
export function inexactRows(dataset, { marks = [], names = {} } = {}) {
  const people = new Map(arr(dataset?.people).map(person => [person.id, person]));
  const records = new Map(arr(dataset?.f21).map(record => [record.id, record]));
  const positions = new Map(arr(dataset?.positions).map(position => [position.id, position]));
  const links = isObject(dataset?.links) ? dataset.links : {};
  const nameOf = id => people.get(id)?.name ?? '';
  const out = [];
  for (const record of arr(dataset?.f21)) {
    const person = record.personId ? people.get(record.personId) : null;
    if (!person) continue;
    if (record.match === 'birth') {
      out.push({ kind: 'birth', chip: 'за датою народження', tone: 'warn', person: person.name,
        text: `Запис Ф-21 ${quote(record.name)} зіставлено з особою лише за ініціалами й датою народження ${date(record.birthDate)}.`,
        where: where(record), ref: refOf(record, record.name) });
    } else if (record.key && person.key && record.key !== person.key) {
      out.push({ kind: 'spelling', chip: 'ім’я записано інакше', tone: 'warn', person: person.name,
        text: `У Ф-21 — ${quote(record.name)}, у бойовому розрахунку — ${quote(person.name)}: easyBASE вважає їх однією особою.`,
        where: where(record), ref: refOf(record, record.name) });
    }
  }
  for (const item of arr(links.birthMismatch)) {
    const record = records.get(item.recordId);
    if (!record) continue;
    out.push({ kind: 'birthDiff', chip: 'різні дати народження', tone: 'bad', person: nameOf(item.personId),
      text: `Бойовий розрахунок: ${date(item.left)}, Ф-21: ${date(item.right)}.`, where: where(record), ref: refOf(record, record.name) });
  }
  for (const item of arr(links.multiPosition)) {
    const held = arr(item.positionIds).map(id => positions.get(id)).filter(Boolean);
    if (!held.length) continue;
    const titles = held.map(position => [position.title, position.subunit].filter(Boolean).join(', ') || 'посада');
    out.push({ kind: 'positions', chip: 'кілька посад', tone: 'neutral', person: nameOf(item.personId),
      text: `Обіймає ${count(held.length, ['посаду', 'посади', 'посад'])}: ${titles.join('; ')}.`, where: where(held[0]), ref: refOf(held[0], nameOf(item.personId)) });
  }
  for (const item of arr(links.multiRecord)) {
    const own = arr(item.recordIds).map(id => records.get(id)).filter(Boolean);
    if (!own.length) continue;
    out.push({ kind: 'records', chip: 'кілька записів Ф-21', tone: 'neutral', person: nameOf(item.personId),
      text: `Має ${count(own.length, ['запис', 'записи', 'записів'])} Ф-21: ${own.map(record => `${record.sheet}, рядок ${num(record.row)}`).join('; ')}.`,
      where: where(own[0]), ref: refOf(own[0], own[0].name) });
  }
  for (const item of arr(links.ambiguous)) {
    const record = records.get(item.recordId);
    if (!record) continue;
    const many = arr(item.candidates).map(nameOf).filter(Boolean);
    out.push({ kind: 'ambiguous', chip: 'не зіставлено', tone: 'bad', person: record.name,
      text: `Запис Ф-21 підходить ${count(many.length, ['особі', 'особам', 'особам'])}: ${many.map(quote).join(', ')}. Його не зв’язано ні з ким.`,
      where: where(record), ref: refOf(record, record.name) });
  }
  for (const item of arr(links.ambiguousPeople)) {
    const position = positions.get(item.positionId);
    if (!position) continue;
    const many = arr(item.candidates).map(nameOf).filter(Boolean);
    out.push({ kind: 'ambiguousPeople', chip: 'не об’єднано', tone: 'bad', person: position.person,
      text: `Запис бойового розрахунку збігається з ${count(many.length, ['особою', 'особами', 'особами'])}: ${many.map(quote).join(', ')}. Його показано окремою особою.`,
      where: where(position), ref: refOf(position, position.person) });
  }
  for (const item of arr(marks)) {
    const ids = arr(item.ids);
    if (ids.length < 2) continue;
    const many = unique(ids.map(id => (isObject(names) ? names[id] : '') || '').filter(Boolean));
    out.push({ kind: 'marks', chip: 'позначка EasyFLY', tone: 'warn', person: many[0] ?? String(item.key ?? ''),
      text: `Позначку «Оновлює дані сама» не прикріплено: так записано ${count(ids.length, ['особу', 'особи', 'осіб'])}${many.length > 1 ? ` (${many.map(quote).join(', ')})` : ''}.`,
      where: null, ref: null });
  }
  return out;
}

/** Рішення про зв'язки: стан, примітка, номери прийнятого зв'язку й дії. */
export function decisionsPart(core, dataset, state) {
  const report = core?.linksReport ? core.linksReport(state) : [];
  return report.map(link => {
    const actions = link.status === 'accepted' ? [{ id: 'break', label: LINKS_TEXT.breakLink }, { id: 'codes', label: LINKS_TEXT.codes }]
      : link.status === 'declined' ? [{ id: 'restore', label: LINKS_TEXT.restore }] : [];
    return {
      id: link.id, title: link.title, status: link.status, statusLabel: link.statusLabel ?? STATUS_LABELS[link.status],
      tone: STATUS_TONES[link.status] ?? 'neutral', note: link.note,
      codes: link.id === LINK_UNIT && link.status === 'accepted' ? unitCodesList(dataset, state) : [],
      actions,
    };
  });
}

/**
 * Модель шторки «Зв’язки таблиць». `links` — linksModel книг теки (null, поки «Льотний склад» читається);
 * `marks` і `names` — неоднозначні позначки EasyFLY (див. inexactRows); `field` — обрана графа розбіжностей.
 * `card` — числа картки «Зв’язки» з фільтром дашборда (`cardSummaryPart`; null, коли картку не побудувати).
 * → { title, loading, card, conflicts, inexact: { rows, total, cut }, decisions }.
 */
export function linksDrawer({ core = null, dataset = null, state = null, links = null, marks = [], names = {}, field = '' } = {}) {
  const all = inexactRows(dataset, { marks, names });
  const rows = all.slice(0, LINKS_LIMIT);
  return {
    title: LINKS_TEXT.drawer,
    loading: !links,
    card: cardSummaryPart(core?.linksSummary ? core.linksSummary(state) : null),
    conflicts: links ? conflictsPart(links, field) : null,
    inexact: { rows, total: all.length, cut: cutText(rows.length, all.length, 'неточних збігів') },
    decisions: decisionsPart(core, dataset, state),
  };
}

/** Що сказати після дії в шторці: 'break' | 'restore'. */
export const actionText = action => (action === 'break' ? LINKS_TEXT.broken : action === 'restore' ? LINKS_TEXT.restored : '');
