// Картки осіб (вкладка «Таблиці» → «Льотний склад»): одна картка на людину з усіх форм теки, без дублів
// (прізвище + ініціали, як personKey дашборда). Натиск на картку показує всі її записи в таблицях,
// і з них можна відкрити потрібний. Чиста логіка без DOM: вхід — `records` і `forms` моделі
// dashboardModel (tables-dashboard-core.js). Нічого не записує. Перевірка —
// tests/workspace-tables-people.test.mjs (лише синтетичні дані).
import { medicalExam, parseQuantity } from './tables-dashboard-core.js';
import { fieldBlocks } from './tables-core.js';

const collator = new Intl.Collator('uk', { sensitivity: 'base', numeric: true });
const lower = text => String(text ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('uk');
const cellText = value => String(value ?? '').replace(/\s*\n\s*/g, ' ').trim();
const SECOND_ROW = / \(2-й рядок\)$/;
const NO_SECTION = 'Без розділу';
const dayText = date => `${String(date.getUTCDate()).padStart(2, '0')}.${String(date.getUTCMonth() + 1).padStart(2, '0')}.${date.getUTCFullYear()}`;

// Підрозділ особи за назвою аркуша й розділу: «35змае (2)», «35 ЗАЕ», «Управління 35 змае» — 35 ЗМАЕ ССО;
// «Управління бригади», «ТрАЕ», «ТрВЕ», «456 …» — 456 бр ТрА. Id збігаються зі знаками в tables-dashboard.js.
const UNITS = [
  ['35-zmae', /(^|[^\d])35\s*(з\s*м?\s*а\s*е|ае)|змае/],
  ['456-brtra', /456|бригад|(^|[^а-яіїєґ])тр[ав]е($|[^а-яіїєґ])|(^|[^а-яіїєґ])тра($|[^а-яіїєґ])/],
];

/** Підрозділ за текстом аркуша чи розділу: '35-zmae' | '456-brtra' | ''. */
export function unitOfText(text) {
  const source = lower(text);
  return UNITS.find(([, pattern]) => pattern.test(source))?.[0] ?? '';
}

/** Скільки граф запису показувати в картці людини (решта — у формі). */
export const PERSON_FACT_LIMIT = 8;
const SOON_DAYS = 30;

const ROLE = [
  ['position', /^посада/],
  ['rank', /звання/],
  ['birth', /народж/],
  ['medical', /^(ллк|влк)(\s|$)/],
  ['total', /^загальн\S*\s+наліт$/],
];

/** Графи форми за роллю: { position, rank, birth, medical, total } → id графи. */
export function roleColumns(columns = []) {
  const out = {};
  for (const column of columns) {
    if (column.key) continue;
    const label = lower(column.label);
    if (label.includes('/') || SECOND_ROW.test(String(column.label ?? ''))) continue;
    for (const [role, pattern] of ROLE) {
      if (!out[role] && pattern.test(label)) out[role] = column.id;
    }
  }
  return out;
}

/** «Капустяний Роман Григорович» → { surname: 'Капустяний', rest: 'Роман Григорович', initials: 'КР' }. */
export function splitName(text) {
  const words = cellText(text).split(/\s+/).filter(Boolean);
  if (!words.length) return { surname: '—', rest: '', initials: '?' };
  const proper = word => (word === word.toLocaleUpperCase('uk') && word.length > 2 && !word.includes('.')
    ? word.charAt(0) + word.slice(1).toLocaleLowerCase('uk')
    : word);
  const surname = proper(words[0]);
  const rest = words.slice(1).map(proper).join(' ');
  const initials = (surname.charAt(0) + (words[1]?.charAt(0) ?? '')).toLocaleUpperCase('uk');
  return { surname, rest, initials };
}

/**
 * Стан медогляду за medicalExam (ВЛК — 12 міс., ПМО «амбул.» — 6 міс.); чинний огляд — просто «ВЛК» / «ПМО» зеленим:
 * { kind, text, due, days, status, tone }. Без огляду → null.
 */
export function medicalState(exam, now = new Date()) {
  if (!exam) return null;
  const days = Math.floor((exam.due.getTime() - now.getTime()) / 86400000);
  const status = days < 0 ? `${exam.kind} прострочено` : days <= SOON_DAYS ? `${exam.kind} скоро` : exam.kind;
  return { kind: exam.kind, text: dayText(exam.date), due: dayText(exam.due), days, status, tone: days < 0 ? 'bad' : days <= SOON_DAYS ? 'warn' : 'good' };
}

/**
 * Особи теки з плоского списку записів дашборда. Повертає масив, упорядкований за прізвищем:
 * { id, name, surname, rest, initials, unit, rank, klass, position, sections, birth, hours, medical,
 *   aircraft, marks, forms, entries: [{ key, fileName, sheet, row, writable, formId, form, kindLabel, section, facts }] }.
 */
export function peopleModel(records = [], forms = [], { now = new Date() } = {}) {
  const formById = new Map((forms ?? []).map(form => [form.id, form]));
  const roles = new Map();
  const rolesOf = formId => {
    if (!roles.has(formId)) roles.set(formId, roleColumns(formById.get(formId)?.columns ?? []));
    return roles.get(formId);
  };
  const people = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    if (!record?.person || record.vacant || record.fuel) continue;
    const form = formById.get(record.formId);
    const role = rolesOf(record.formId);
    const value = id => (id ? cellText(record.values?.[id]) : '');
    let person = people.get(record.person);
    if (!person) {
      person = { id: record.person, name: '', rank: '', klass: '', position: '', sections: [], birth: '', hours: null, medicalExam: null, aircraft: new Set(), marks: new Set(), entries: [] };
      people.set(record.person, person);
    }
    if (String(record.key).length > person.name.length) person.name = String(record.key);
    person.rank ||= record.rank || value(role.rank).replace(/\s+/g, '');
    person.klass ||= record.klass ?? '';
    person.position ||= value(role.position);
    person.birth ||= value(role.birth);
    if (record.section && !person.sections.includes(record.section)) person.sections.push(record.section);
    const hours = parseQuantity(value(role.total));
    if (hours != null && (person.hours == null || hours > person.hours)) person.hours = hours;
    const exam = medicalExam(value(role.medical));
    if (exam && (!person.medicalExam || exam.due > person.medicalExam.due)) person.medicalExam = exam;
    for (const id of record.aircraft ?? []) person.aircraft.add(id);
    for (const mark of record.marks ?? []) person.marks.add(mark);
    const facts = [];
    for (const column of form?.columns ?? []) {
      if (column.key || SECOND_ROW.test(column.label)) continue;
      const text = value(column.id);
      if (text) facts.push({ label: String(column.label).replace(/ \/ /g, ' · '), value: text });
    }
    person.entries.push({
      key: record.key, fileName: record.fileName, sheet: record.sheet, row: record.row, writable: Boolean(record.writable),
      formId: record.formId, form: form?.label ?? `${record.fileName} · ${record.sheet}`, kindLabel: record.kindLabel ?? '',
      section: record.section ?? '', facts, modules: entryModules(form?.columns ?? [], record.values),
    });
  }
  // Підрозділ форми: аркуш, де хоч один розділ або назва аркуша його називає (аркуш «БР» з
  // «Управлінням бригади» — увесь бригадний). Запис бере свій власний, інакше — форми.
  const formUnit = new Map();
  for (const person of people.values()) {
    for (const entry of person.entries) {
      const unit = unitOfText(`${entry.sheet} ${entry.section}`);
      if (unit && !formUnit.has(entry.formId)) formUnit.set(entry.formId, unit);
    }
  }
  return [...people.values()].map(person => {
    const { medicalExam: exam, aircraft, marks, ...rest } = person;
    const counts = new Map();
    for (const entry of person.entries) {
      entry.unit = unitOfText(`${entry.sheet} ${entry.section}`) || formUnit.get(entry.formId) || '';
      if (entry.unit) counts.set(entry.unit, (counts.get(entry.unit) ?? 0) + 1);
    }
    const unit = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    const name = splitName(person.name);
    const named = rest.sections.filter(section => section !== NO_SECTION);
    return {
      ...rest,
      ...name,
      unit,
      sections: named.length ? named : rest.sections,
      medical: medicalState(exam, now),
      aircraft: [...aircraft],
      marks: [...marks],
      forms: new Set(person.entries.map(entry => entry.formId)).size,
    };
  }).sort((a, b) => collator.compare(a.surname, b.surname) || collator.compare(a.rest, b.rest));
}

// Назва модуля: без грифів, ВЕЛИКІ літери — звичайним реченням.
function moduleTitle(text) {
  const clean = String(text ?? '').replace(/для службового користування|\bдск\b/giu, '').replace(/\s+/g, ' ').trim();
  const letters = clean.replace(/[^a-zа-яіїєґ]/giu, '');
  const sentence = letters && letters === letters.toLocaleUpperCase('uk') && letters.length > 6
    ? clean.charAt(0) + clean.slice(1).toLocaleLowerCase('uk')
    : clean;
  return sentence.charAt(0).toLocaleUpperCase('uk') + sentence.slice(1);
}

/**
 * Модулі запису для особистої картки: графи форми згруповано за шапкою (fieldBlocks), порожні
 * пропущено. → [{ kind: 'grid', title, items: [{ label, value }] } |
 *   { kind: 'matrix', title, rows, cols, cells: [[value]] } | { kind: 'group', title, parts: [модуль] }].
 * Прості графи без групи зведено в один модуль «Загальні дані».
 */
export function entryModules(columns = [], values = {}) {
  const text = entry => [entry.field, ...(entry.extras ?? [])].map(field => cellText(values?.[field.id])).filter(Boolean).join(' · ');
  const convert = block => {
    if (block.type === 'matrix') {
      const cells = block.rows.map(row => block.cols.map(col => (block.cells[row]?.[col] ? text(block.cells[row][col]) : '')));
      return cells.some(line => line.some(Boolean)) ? { kind: 'matrix', title: moduleTitle(block.title), rows: block.rows, cols: block.cols, cells } : null;
    }
    if (block.type === 'group') {
      const parts = block.blocks.map(convert).filter(Boolean);
      return parts.length ? { kind: 'group', title: moduleTitle(block.title), parts } : null;
    }
    const items = block.entries.map(entry => ({ label: entry.label, value: text(entry) })).filter(item => item.value);
    return items.length ? { kind: 'grid', title: moduleTitle(block.title), items } : null;
  };
  const modules = [];
  let general = null;
  for (const block of fieldBlocks((columns ?? []).filter(column => !column.key))) {
    const module = convert(block);
    if (!module) continue;
    if (module.kind === 'grid' && !module.title) {
      if (!general) modules.push(general = { kind: 'grid', title: 'Загальні дані', items: [] });
      general.items.push(...module.items);
    } else modules.push(module);
  }
  return modules;
}

// Теми для простих граф без групи в шапці. Особисті дані перевіряються першими («рік випуску» ≠ «пуск»).
const THEMES = [
  ['Служба', /посада|призначен|звання|вислуга|контракт|штат|підрозділ/],
  ['Льотна підготовка', /наліт|клас|тип |тип$|типах|вертоль|літак|стрибк|парашут|^(ллк|влк)|відпустк|допуск|інструктор|рівень|керівник/],
  ['Бойова робота й нагороди', /удар|бойов|виліт|нагород|орден|медал|сбп|пуск/],
  ['Особисті дані', /народж|освіт|заклад|випуск|сімейн|житл|телефон|адрес/],
];
const OTHER = 'Інше';
const ROW_NUMBER = /^№\s*(з|за)\s*\/?\s*(п|сп)(?![а-яіїєґ])/;
// Значення однакові, якщо збігаються без пробілів, крапок і регістру («Ком. ланки» = «Ком.ланки»).
// Ключ графи для зведення між таблицями: «наліт у 2025 році» = «Наліт за 2025».
const LABEL_FILLER = new Set(['у', 'в', 'за', 'році', 'рік', 'р.']);
const labelKey = label => lower(label).replace(/[(),]/g, ' ').split(/\s+/).filter(word => word && !LABEL_FILLER.has(word)).join(' ');
const longWords = label => new Set(lower(label).split(/[^a-zа-яіїєґ]+/u).filter(word => word.length >= 6));
const sameValue = (a, b) => lower(a).replace(/[\s.,]/g, '') === lower(b).replace(/[\s.,]/g, '');

/**
 * Модулі особистої картки з усіх записів людини. Прості графи розкладено за темами (Служба,
 * Льотна підготовка, …) і зведено між таблицями: та сама графа з тим самим значенням — один раз,
 * з іншим — обидва значення через « / » (виправляються вручну). Групи з шапки (матриці рівня
 * підготовки тощо) — окремими модулями. Кожен модуль: `sources` — форми, звідки він.
 */
export function personModules(person) {
  const themed = new Map();
  const grouped = [];
  for (const entry of person.entries ?? []) {
    for (const module of entry.modules ?? []) {
      if (module.kind === 'grid' && module.title === 'Загальні дані') {
        for (const item of module.items) {
          const label = lower(item.label);
          if (ROW_NUMBER.test(label)) continue;
          const theme = [...THEMES.slice(3), ...THEMES.slice(0, 3)].find(([, pattern]) => pattern.test(label))?.[0] ?? OTHER;
          if (!themed.has(theme)) themed.set(theme, { kind: 'grid', title: theme, items: [], byLabel: new Map(), sources: [] });
          const target = themed.get(theme);
          if (!target.sources.includes(entry.form)) target.sources.push(entry.form);
          // Та сама графа під іншою назвою: той самий ключ або те саме значення й спільне довге слово
          // («Освіта, рік випуску» = «Навчальний заклад, рік випуску»).
          const words = longWords(item.label);
          const known = target.byLabel.get(labelKey(item.label))
            ?? target.items.find(other => sameValue(other.value, item.value) && [...longWords(other.label)].some(word => words.has(word)));
          if (!known) {
            const copy = { label: item.label, value: item.value };
            target.byLabel.set(labelKey(item.label), copy);
            target.items.push(copy);
          } else if (!known.value.split(' / ').some(value => sameValue(value, item.value))) {
            known.value = `${known.value} / ${item.value}`;
          }
        }
      } else {
        grouped.push({ ...module, sources: [entry.form] });
      }
    }
  }
  const pick = name => {
    const module = themed.get(name);
    if (!module) return [];
    const { byLabel, ...rest } = module;
    return [rest];
  };
  return [
    ...pick('Служба'), ...pick('Льотна підготовка'), ...grouped,
    ...pick('Бойова робота й нагороди'), ...pick('Особисті дані'), ...pick(OTHER),
  ];
}

/** Розділи для фільтра карток: [{ value, count }] за кількістю осіб. */
export function peopleSections(people = []) {
  const counts = new Map();
  for (const person of people) for (const section of person.sections) counts.set(section, (counts.get(section) ?? 0) + 1);
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => collator.compare(a.value, b.value));
}

/**
 * Фільтр карток: пошук за прізвищем, ім'ям, званням, посадою; розділ; лише з ЛЛК, що потребує
 * уваги; лише ті, хто є в кількох таблицях.
 */
export function filterPeople(people = [], { query = '', section = '', attention = false, linked = false } = {}) {
  const needle = lower(query);
  return people.filter(person => {
    if (section && !person.sections.includes(section)) return false;
    if (attention && !(person.medical && person.medical.tone !== 'good')) return false;
    if (linked && person.forms < 2) return false;
    if (!needle) return true;
    return lower([person.name, person.rank, person.position, person.klass, ...person.sections].join(' ')).includes(needle);
  });
}

const RANKS = [
  [/^мл\.?\s*с-т$/, 'молодший сержант'], [/^ст\.?\s*с-т$/, 'старший сержант'], [/^гол\.?\s*с-т$/, 'головний сержант'],
  [/^ш-с-т$|^шт\.?\s*с-т$/, 'штаб-сержант'], [/^м-с-т$|^майст\.?\s*с-т$/, 'майстер-сержант'], [/^с-т$/, 'сержант'],
  [/^ст-на$/, 'старшина'], [/^пр-к$/, 'прапорщик'], [/^ст\.?\s*пр-к$/, 'старший прапорщик'],
  [/^мл\.?\s*л-т$/, 'молодший лейтенант'], [/^ст\.?\s*л-т$/, 'старший лейтенант'], [/^л-т$/, 'лейтенант'],
  [/^к-н$|^кап\.?$/, 'капітан'], [/^м-р$/, 'майор'], [/^п\/п-к$|^підп-к$/, 'підполковник'], [/^п-к$|^полк\.?$/, 'полковник'],
];

/** Звання повністю: «к-н» → «капітан», «п/п-к» → «підполковник»; невідоме — як у таблиці. */
export function rankFull(text) {
  const raw = String(text ?? '').trim();
  const key = raw.toLocaleLowerCase('uk').replace(/\s+/g, ' ');
  return RANKS.find(([pattern]) => pattern.test(key))?.[1] ?? raw;
}

/** Звання, прізвище, ім'я та по батькові для шапки відкритої картки. */
export function personTitle(person) {
  return [rankFull(person.rank), person.surname, person.rest].filter(Boolean).join(' ');
}

/**
 * Підрозділ особи для підпису над ім'ям: перший названий розділ без уточнення після « · »
 * («Вертолітна ескадрилья · Льотчики-штурмани» → «Вертолітна ескадрилья»); немає — ''.
 */
export function personSubunit(person) {
  const named = (person.sections ?? []).filter(section => section && section !== NO_SECTION);
  return named.length ? String(named[0]).split(' · ')[0].trim() : '';
}

/** Буква для алфавітного покажчика: перша літера прізвища. */
export const letterOf = person => person.surname.charAt(0).toLocaleUpperCase('uk');
