// Картки осіб (вкладка «Таблиці» → «Льотний склад»): одна картка на людину з усіх форм теки, без дублів
// (прізвище + ініціали, як personKey дашборда). Натиск на картку показує всі її записи в таблицях,
// і з них можна відкрити потрібний. Чиста логіка без DOM: вхід — `records` і `forms` моделі
// dashboardModel (tables-dashboard-core.js). Нічого не записує. Перевірка —
// tests/workspace-tables-people.test.mjs і tests/workspace-tables-people-identity.test.mjs (лише синтетичні дані).
// З опцією `identity` (identityId з person-identity-core.js) особи групуються так само, як у наборі
// даних easyBASE (kpi-people): тезки з різними датами народження — різні люди.
import { medicalExam, parseQuantity } from './tables-dashboard-core.js';
import { personIdentity, personKeyOf, sameIdentity, sameName } from './person-identity-core.js';
import { fieldBlocks } from './tables-core.js';
import { cleanLabel, tableKey } from './tables-label-core.js';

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
 * Стан медогляду за medicalExam. Огляди чергуються кожні 6 місяців: ЛЛК (дата в графі) → через 6 місяців ПМО →
 * ще через 6 місяців наступна ЛЛК. Показується лише наступна подія (next). Тон і статус — за нею
 * (дійсна — просто «ЛЛК» зеленим, «ПМО скоро» / «ЛЛК скоро» жовтим, «ЛЛК прострочено» червоним):
 * { kind, text, due, next: { kind, due }, days, status, tone }. Без огляду → null.
 */
export function medicalState(exam, now = new Date()) {
  if (!exam) return null;
  const pmoAhead = exam.pmoDue && exam.pmoDue.getTime() > now.getTime();
  const next = pmoAhead ? { kind: 'ПМО', date: exam.pmoDue } : { kind: exam.kind, date: exam.due };
  const days = Math.floor((next.date.getTime() - now.getTime()) / 86400000);
  const status = days < 0 ? `${exam.kind} прострочено` : days <= SOON_DAYS ? `${next.kind} скоро` : exam.kind;
  return {
    kind: exam.kind, text: dayText(exam.date), due: dayText(exam.due), next: { kind: next.kind, due: dayText(next.date) },
    days, status, tone: days < 0 ? 'bad' : days <= SOON_DAYS ? 'warn' : 'good',
  };
}

const initialsOfKey = key => String(key ?? '').split(' ').slice(1).join(' ');

/**
 * Групи осіб за уточненою особою (як люди набору даних easyBASE, easybase-data-core.js): спершу записи
 * бойового розрахунку (форма `kind: 'roster'`) — запис приєднується до єдиної групи, з якою
 * sameIdentity (той самий ключ, ПІБ не суперечать, дати народження не різні); потім інші записи —
 * до єдиної особи розрахунку з тим самим ключем і сумісним ПІБ (кілька — уточнює дата народження),
 * а без такої — за ініціалами й датою народження; без пари в розрахунку — до єдиної іншої такої
 * самої групи або власною групою. Id групи — `identity(особа)`, при збігу — з «#2», «#3».
 * → Map(запис → id групи).
 */
function identityGroups(list, formById, rolesOf, identity) {
  const out = new Map();
  const groups = [];
  const used = new Set();
  const isRoster = record => formById.get(record.formId)?.kind === 'roster';
  const whoOf = record => personIdentity(record, rolesOf(record.formId));
  const create = (record, who, roster) => {
    const base = String(identity(who) || record.person);
    let id = base;
    for (let n = 2; used.has(id); n += 1) id = `${base}#${n}`;
    used.add(id);
    const group = { id, identity: who, roster };
    groups.push(group);
    return group;
  };
  const join = (group, who) => {
    if (!group.identity.birth && who.birth) group.identity = { ...group.identity, birth: who.birth };
    return group;
  };
  for (const record of list.filter(isRoster)) {
    const who = whoOf(record);
    const candidates = groups.filter(group => sameIdentity(group.identity, who));
    out.set(record, (candidates.length === 1 ? join(candidates[0], who) : create(record, who, true)).id);
  }
  const roster = groups.filter(group => group.roster);
  for (const record of list.filter(item => !isRoster(item))) {
    const who = whoOf(record);
    let candidates = roster.filter(group => group.identity.key === who.key && sameName(group.identity.full, who.full));
    if (candidates.length > 1 && who.birth) {
      const sameBirth = candidates.filter(group => group.identity.birth === who.birth);
      if (sameBirth.length) candidates = sameBirth;
    }
    if (!candidates.length && who.birth) {
      candidates = roster.filter(group => group.identity.birth === who.birth && initialsOfKey(group.identity.key) === initialsOfKey(who.key));
    }
    if (candidates.length === 1) {
      out.set(record, candidates[0].id);
      continue;
    }
    // Кілька осіб розрахунку — запис нічиїй картці не приписується (як «неоднозначні» у наборі даних).
    const others = candidates.length ? [] : groups.filter(group => !group.roster && sameIdentity(group.identity, who));
    out.set(record, (others.length === 1 ? join(others[0], who) : create(record, who, false)).id);
  }
  return out;
}

/**
 * Особи теки з плоского списку записів дашборда. Повертає масив, упорядкований за прізвищем:
 * { id, key, name, surname, rest, initials, unit, rank, klass, position, sections, birth, hours, medical,
 *   aircraft, marks, forms, entries: [{ key, fileName, sheet, row, writable, formId, form, kindLabel, section, facts }] }.
 * `key` — personKey особи (ним EasyFLY шукає людину). Типово id = key (прізвище + ініціали, як
 * сьогодні); з `identity` (identityId з person-identity-core.js) id — уточнена особа (identityGroups).
 */
export function peopleModel(records = [], forms = [], { now = new Date(), identity = null } = {}) {
  const formById = new Map((forms ?? []).map(form => [form.id, form]));
  const roles = new Map();
  const rolesOf = formId => {
    if (!roles.has(formId)) roles.set(formId, roleColumns(formById.get(formId)?.columns ?? []));
    return roles.get(formId);
  };
  const people = new Map();
  const list = (Array.isArray(records) ? records : []).filter(record => record?.person && !record.vacant && !record.fuel);
  const groupOf = typeof identity === 'function' ? identityGroups(list, formById, rolesOf, identity) : null;
  for (const record of list) {
    const form = formById.get(record.formId);
    const role = rolesOf(record.formId);
    const value = id => (id ? cellText(record.values?.[id]) : '');
    const id = groupOf ? groupOf.get(record) : record.person;
    let person = people.get(id);
    if (!person) {
      person = { id, key: record.person, name: '', rank: '', klass: '', position: '', sections: [], birth: '', hours: null, medicalExam: null, aircraft: new Set(), marks: new Set(), entries: [] };
      people.set(id, person);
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

/**
 * Помітки «Оновлює дані сама» (EasyFLY → колектив, 2б) на картки осіб: `marks` — { personKey: текст }
 * (selfUpdateMark за ключем з person-identity-core.js, personKeyOf). Помітка стає на картку лише тоді,
 * коли цей ключ має рівно одна особа; дві особи з одним ключем (тезки з різними датами народження) —
 * помітки немає, а пара йде в `ambiguous` для «Зв’язків таблиць».
 * → { people (нові об'єкти лише для позначених), ambiguous: [{ key, ids }] }.
 */
export function attachSelfUpdates(people = [], marks = {}) {
  const list = Array.isArray(people) ? people : [];
  const byKey = new Map();
  for (const person of list) {
    const key = personKeyOf({ key: person?.key ?? person?.id });
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), person.id]);
  }
  const ambiguous = [];
  for (const [key, ids] of byKey) if (ids.length > 1 && marks?.[key]) ambiguous.push({ key, ids: [...ids].sort() });
  const out = list.map(person => {
    const key = personKeyOf({ key: person?.key ?? person?.id });
    const mark = key ? marks?.[key] : null;
    return mark && byKey.get(key)?.length === 1 ? { ...person, selfUpdate: mark } : person;
  });
  return { people: out, ambiguous };
}

/** Назва модуля картки: без грифа (cleanLabel, tables-label-core.js), ВЕЛИКІ літери — звичайним реченням. */
export function moduleTitle(text) {
  const clean = cleanLabel(text);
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
  const order = new Map((columns ?? []).map((column, index) => [column.id, index]));
  const firstIndex = block => {
    if (block.type === 'grid') return Math.min(...block.entries.map(entry => order.get(entry.field.id) ?? 1e9));
    if (block.type === 'matrix') return Math.min(...Object.values(block.cells).flatMap(row => Object.values(row)).map(entry => order.get(entry.field.id) ?? 1e9));
    return Math.min(...block.blocks.map(firstIndex));
  };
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
  const { pivots, rest } = dayNightPivots(columns ?? [], values);
  const placed = [...pivots];
  for (const block of fieldBlocks(rest)) {
    const module = convert(block);
    if (module) placed.push({ module, at: firstIndex(block) });
  }
  placed.sort((a, b) => a.at - b.at);
  const modules = [];
  let general = null;
  for (const { module } of placed) {
    if (module.kind === 'grid' && !module.title) {
      if (!general) modules.push(general = { kind: 'grid', title: 'Загальні дані', items: [] });
      general.items.push(...module.items);
    } else modules.push(module);
  }
  return modules;
}

// Рядок «день/ніч» у шапці: «ДЕНЬ», «Ніч», а також «ДПМУ» / «НСМУ» (день чи ніч + умови).
const DN_CODE = /^([дн])(пму|сму|вмп|мін)$/;
function dayNightRow(segment) {
  const text = lower(segment).replace(/[.\s]/g, '');
  if (text === 'день') return 'День';
  if (text === 'ніч') return 'Ніч';
  const code = text.match(DN_CODE);
  return code ? `${code[1] === 'д' ? 'День' : 'Ніч'} ${code[2].toLocaleUpperCase('uk')}` : '';
}

/**
 * Графи з «день/ніч» у шапці → наочні таблиці: рядки День/Ніч, стовпці — задачі з багаторівневою
 * шапкою («Техніка пілотування / ДЕНЬ / Одиночно / з грунт. полоси» → рядок «День», стовпець
 * «Одиночно › з грунт. полоси»). Таблиця на кожну групу над «день/ніч»; групи з однією назвою
 * верхнього рівня — частини одного модуля. → { pivots: [{ module, at }], rest: інші графи }.
 */
export function dayNightPivots(columns = [], values = {}) {
  const groups = new Map();
  const rest = [];
  columns.forEach((column, index) => {
    if (column.key) return;
    if (SECOND_ROW.test(String(column.label ?? ''))) { rest.push(column); return; }
    const parts = String(column.label ?? '').split(' / ').map(part => part.trim());
    const at = parts.findIndex((part, i) => i >= 1 && i < parts.length - 1 && dayNightRow(part));
    if (at < 0) { rest.push(column); return; }
    const key = parts.slice(0, at).join(' / ');
    if (!groups.has(key)) groups.set(key, { path: parts.slice(0, at), at: index, rows: [], cols: [], cells: new Map() });
    const group = groups.get(key);
    const row = dayNightRow(parts[at]);
    const col = parts.slice(at + 1);
    const colKey = col.join(' / ');
    if (!group.rows.includes(row)) group.rows.push(row);
    if (!group.cols.some(item => item.join(' / ') === colKey)) group.cols.push(col);
    group.cells.set(`${row}\u0001${colKey}`, cellText(values?.[column.id]));
  });
  // Відділяємо «день/ніч» від ПМУ/СМУ: «День ПМУ» → рядок «День», стовпець «ПМУ» на початку шляху.
  const byTop = new Map();
  for (const group of groups.values()) {
    const cells = group.rows.map(row => group.cols.map(col => group.cells.get(`${row}\u0001${col.join(' / ')}`) ?? ''));
    if (!cells.some(line => line.some(Boolean))) continue;
    const pivot = { kind: 'pivot', title: moduleTitle(group.path.slice(1).join(' · ') || group.path[0]), rows: group.rows, header: pivotHeader(group.cols), cols: group.cols.map(col => col.join(' › ')), cells };
    const top = group.path[0];
    if (!byTop.has(top)) byTop.set(top, { at: group.at, parts: [] });
    byTop.get(top).parts.push(pivot);
  }
  const pivots = [...byTop].map(([top, { at, parts }]) => ({
    at,
    module: parts.length === 1 && parts[0].title === moduleTitle(top)
      ? parts[0]
      : { kind: 'group', title: moduleTitle(top), wide: true, parts },
  }));
  return { pivots, rest };
}

/**
 * Багаторівнева шапка таблиці: [[{ text, span, rowspan }]] за рядками; листок, коротший за
 * найглибший шлях, тягнеться вниз (rowspan), однакові сусідні префікси зливаються (span).
 */
export function pivotHeader(cols) {
  const depth = Math.max(1, ...cols.map(col => col.length));
  const rows = [];
  for (let level = 0; level < depth; level += 1) {
    const row = [];
    for (let index = 0; index < cols.length;) {
      const col = cols[index];
      if (col.length - 1 < level) { index += 1; continue; }
      if (col.length - 1 === level) {
        row.push({ text: col[level], span: 1, rowspan: depth - level, leaf: true });
        index += 1;
        continue;
      }
      const prefix = col.slice(0, level + 1).join(' / ');
      let span = 0;
      while (index + span < cols.length && cols[index + span].length - 1 > level && cols[index + span].slice(0, level + 1).join(' / ') === prefix) span += 1;
      row.push({ text: col[level], span, rowspan: 1, leaf: false });
      index += span;
    }
    rows.push(row);
  }
  return rows;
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

/** Вкладки особистої картки (порядок власника): особисті дані, підготовка, служба. */
export const PERSON_TABS = ['Особисті дані', 'Підготовка', 'Служба'];
const SERVICE_TAB = /служб|вислуг|нагород|бойова робота|^інше$|контракт/;

/** Модулі картки, розкладені на вкладки: { 'Особисті дані': [...], 'Підготовка': [...], 'Служба': [...] }. */
export function personTabs(modules = []) {
  const tabs = Object.fromEntries(PERSON_TABS.map(name => [name, []]));
  for (const module of modules) {
    const title = lower(module.title);
    const tab = title === 'особисті дані' ? 'Особисті дані' : SERVICE_TAB.test(title) ? 'Служба' : 'Підготовка';
    tabs[tab].push(module);
  }
  return tabs;
}

/** Розділи для фільтра карток: [{ value, count }] за кількістю осіб. */
export function peopleSections(people = []) {
  const counts = new Map();
  for (const person of people) for (const section of person.sections) counts.set(section, (counts.get(section) ?? 0) + 1);
  return [...counts].map(([value, count]) => ({ value, count })).sort((a, b) => collator.compare(a.value, b.value));
}

/**
 * Запис картки як посилання на рядок таблиці: `<tableKey файла й аркуша>|r<рядок>` — так само, як id посад
 * і записів Ф-21 у наборі даних easyBASE (`refs` рядків peopleList), тож фільтри дашборда відбирають картки.
 */
export const entryRef = entry => `${tableKey(entry?.fileName, entry?.sheet)}|r${entry?.row}`;

/**
 * Фільтр карток: пошук за прізвищем, ім'ям, званням (і повним словом: «капітан» знаходить «к-н» і «кап.»),
 * посадою; розділ; лише з ЛЛК, що потребує уваги; лише ті, хто є в кількох таблицях; `only` — Set
 * посилань на записи (entryRef), що лишилися після фільтрів дашборда (null — без них).
 */
export function filterPeople(people = [], { query = '', section = '', attention = false, linked = false, only = null } = {}) {
  const needle = lower(query);
  return people.filter(person => {
    if (section && !person.sections.includes(section)) return false;
    if (attention && !(person.medical && person.medical.tone !== 'good')) return false;
    if (linked && person.forms < 2) return false;
    if (only && !(person.entries ?? []).some(entry => only.has(entryRef(entry)))) return false;
    if (!needle) return true;
    const rank = rankFull(person.rank);
    return lower([person.name, person.rank, rank === person.rank ? '' : rank, person.position, person.klass, ...person.sections].join(' ')).includes(needle);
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

// Зірки на погонах офіцерів: молодші — лише зірки, старші — зірки над поздовжньою смужкою.
const INSIGNIA = {
  'молодший лейтенант': [1, 0], 'лейтенант': [2, 0], 'старший лейтенант': [3, 0], 'капітан': [4, 0],
  'майор': [1, 1], 'підполковник': [2, 1], 'полковник': [3, 1],
};

/** Знак звання для картки: { stars, senior, title }; сержанти, старшини й невідомі звання — null. */
export function rankInsignia(text) {
  const title = rankFull(text);
  const found = INSIGNIA[title];
  return found ? { stars: found[0], senior: Boolean(found[1]), title } : null;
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

/** Сітка льотного складу групами за підрозділом: [{ title, people }]; без підрозділу — у кінці. */
export function groupBySubunit(people = []) {
  const groups = new Map();
  for (const person of people) {
    const title = personSubunit(person) || '';
    if (!groups.has(title)) groups.set(title, []);
    groups.get(title).push(person);
  }
  return [...groups].map(([title, members]) => ({ title: title || 'Підрозділ не вказано', people: members, known: Boolean(title) }))
    .sort((a, b) => Number(b.known) - Number(a.known) || collator.compare(a.title, b.title))
    .map(({ known, ...group }) => group);
}

/** Льотні посади групами, як їх ділять у підрозділі (порядок показу). */
export const CREW_ROLES = ['Командування', 'Командири екіпажів', 'Льотчики', 'Штурмани', 'Бортові авіаційні техніки', 'Бортрадисти', 'Бортові оператори', 'Інші'];

/** Група льотної посади: «ком. корабля» → «Командири екіпажів», «пом. ком. корабля» → «Льотчики». */
export function crewRole(position) {
  const text = lower(position).replace(/\s+/g, ' ').trim();
  if (!text) return 'Інші';
  // «Льотчик-штурман» (правий льотчик вертольота) — льотчик, а не штурман.
  if (/^пом|^(ст\.?\s*)?льотчик/.test(text)) return 'Льотчики';
  // Штурман ланки, загону, ескадрильї, частини — у командуванні разом з командиром.
  // Старший штурман — перший серед штурманів (у списку штурманів його ставить POSITION_RANKS).
  if (/^ст\.?\s*штурман$/.test(text)) return 'Штурмани';
  if (/^(ст\.?\s*)?(штурман|шт\.?)\s*(ав\.?\s*|верт\.?\s*)?(ланк|загон|ае|ве|змае|ескадр|в\/ч)/.test(text)) return 'Командування';
  if (/штурман|^шт\.?(\s|$)/.test(text)) return 'Штурмани';
  if (/^ком\.?\s*(корабл|верт|екіпаж|літак)/.test(text)) return 'Командири екіпажів';
  if (/^(ком|зк|заст|нач|начальник|командир)/.test(text)) return 'Командування';
  if (/льотчик|пілот/.test(text)) return 'Льотчики';
  if (/техн|механ|^бат\b/.test(text)) return 'Бортові авіаційні техніки';
  if (/радист/.test(text)) return 'Бортрадисти';
  if (/оператор/.test(text)) return 'Бортові оператори';
  return 'Інші';
}

/** Особи групами за льотною посадою в порядку CREW_ROLES: [{ title, people }]. */
// Начальник служби, записаний у розділі штурманів (нач. розвідки, нач. ПВТП в управлінні бригади), — штурман.
const inNavigatorSection = person => [...(person.sections ?? []), ...(person.entries ?? []).map(entry => entry.section)]
  .some(section => /(^|·\s*)штурмани\s*$/i.test(String(section ?? '').trim()));
function roleOf(person) {
  const role = crewRole(person.position);
  if (role === 'Командування' && /^(нач|начальник)(?!.*штабу)/.test(lower(person.position).trim()) && inNavigatorSection(person)) return 'Штурмани';
  return role;
}

export function groupByRole(people = []) {
  const groups = new Map(CREW_ROLES.map(role => [role, []]));
  for (const person of people) groups.get(roleOf(person)).push(person);
  // У вертолітників льотчики — це льотчики-штурмани: так і підписуємо групу.
  const titleOf = (title, members) => (title === 'Льотчики' && members.every(person => /льотчик-штурман/.test(lower(person.position))) ? 'Льотчики-штурмани' : title);
  return [...groups].filter(([, members]) => members.length)
    .map(([title, members]) => ({ title: titleOf(title, members), people: [...members].sort(byStaffOrder) }));
}

// Порядок за посадою, як у штаті: командир частини чи ескадрильї, заступники, начальник штабу, старший штурман,
// командир і штурман загону чи ланки, начальники служб, далі решта — за рядком таблиці.
const POSITION_RANKS = [
  /^ком(андир)?\.?\s*((ае|ве|змае|в\/ч)(?![а-яіїєґ'])|ескадр|бригад)/,
  /^(зк|заст)/,
  /^(нш|нач\.?\s*штабу|начальник штабу)/,
  /^(ст\.?\s*штурман|головний штурман)/,
  /^ком\.?\s*(ав\.?\s*|верт\.?\s*)?(загон|ланк)/,
  /^(шт\.?|штурман)\s*(ав\.?\s*|верт\.?\s*)?(загон|ланк)/,
  /^(нач|начальник)/,
];
const positionRank = person => {
  const text = lower(person?.position).replace(/\s+/g, ' ').trim();
  const index = POSITION_RANKS.findIndex(pattern => pattern.test(text));
  return index < 0 ? POSITION_RANKS.length : index;
};
const firstRow = person => Math.min(...(person?.entries ?? []).filter(entry => entry.section && entry.section !== NO_SECTION && Number.isFinite(entry.row)).map(entry => entry.row), Infinity);

/** Порівняння для списку за штатом: спершу посада (POSITION_RANKS), далі рядок таблиці, далі прізвище. */
export function byStaffOrder(a, b) {
  return positionRank(a) - positionRank(b) || firstRow(a) - firstRow(b) || collator.compare(String(a?.surname ?? ''), String(b?.surname ?? ''));
}

// Порядок граф у картці військовослужбовця: спершу головне, далі решта в порядку таблиць.
const ITEM_ORDER = {
  'Особисті дані': [/народж/, /освіт|заклад|випуск/, /сімейн/, /житл/, /телефон/, /адрес/],
  'Служба': [/звання/, /^посада|посада/, /призначен/, /вислуг|календ|пільг/, /контракт/],
  'Льотна підготовка': [/клас/, /загальний наліт/, /наліт/, /тип/, /^(ллк|влк)|медогляд/, /відпустк/, /стрибк|парашут/],
};

/** Графи модуля в порядку картки (стабільно для решти). */
export function orderItems(title, items = []) {
  const order = ITEM_ORDER[title];
  if (!order) return items;
  const rank = item => {
    const label = lower(item.label);
    const index = order.findIndex(pattern => pattern.test(label));
    return index < 0 ? order.length : index;
  };
  return items.map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index).map(entry => entry.item);
}

/** «01.11.1997» → «28 років» на дату `today`; не дата — ''. */
export function ageText(value, today = new Date()) {
  const match = String(value ?? '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (!match) return '';
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  let age = today.getFullYear() - year;
  if (today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)) age -= 1;
  if (age < 0 || age > 100) return '';
  const tail = age % 10 === 1 && age % 100 !== 11 ? 'рік' : [2, 3, 4].includes(age % 10) && ![12, 13, 14].includes(age % 100) ? 'роки' : 'років';
  return `${age} ${tail}`;
}

/** Буква для алфавітного покажчика: перша літера прізвища. */
export const letterOf = person => person.surname.charAt(0).toLocaleUpperCase('uk');

/** Ескадрильї верхнього рівня «Льотного складу» в порядку показу (за штатом). */
export const SQUADRONS = ['Управління бригади', 'Авіаційна ескадрилья', 'Вертолітна ескадрилья', '35 ЗМАЕ', 'Інші'];

/** Ескадрилья особи: 35 ЗМАЕ — за підрозділом, решта — за назвою розділу таблиці. */
export function squadronOf(person) {
  if (person?.unit === '35-zmae') return '35 ЗМАЕ';
  const title = lower(personSubunit(person));
  if (/^вертолітн\S* ескадр/.test(title)) return 'Вертолітна ескадрилья';
  if (/^авіаційн\S* ескадр|^saab/.test(title)) return 'Авіаційна ескадрилья';
  if (/^управління бригади/.test(title)) return 'Управління бригади';
  return 'Інші';
}

const COMMANDER_START = /^ком\.?\s*(ав\.?\s*|верт\.?\s*)?(загон|ланк)/;
const NAVIGATOR_START = /^(шт\.?|штурман)\s*(ав\.?\s*|верт\.?\s*)?(загон|ланк)/;
// Посади управління ескадрильї: командир, заступники, начальник штабу, старший штурман і штурман ескадрильї.
// Після «ае/ве/змае» не може йти літера: «Ком. верт.» (командир вертольота) — не командир ескадрильї.
const SQUADRON_COMMAND = /^(ком\.?\s*((ае|ве|змае|в\/ч)(?![а-яіїєґ'])|ескадр)|зк|заст|нач|начальник|ст\.?\s*штурман|штурман\s*(ае|ве|змае|ескадр|в\/ч)$|штурман$)/;
const SQUADRON_COMMANDER = /^ком\.?\s*((ае|ве|змае|в\/ч)(?![а-яіїєґ'])|ескадр)/;
const kindOf = position => (/ланк/.test(position) ? 'Ланка' : 'Загін');
const positionOf = person => lower(person?.position).replace(/\s+/g, ' ').trim();

/** Група за назвою розділу: «Управління…» — командування, «Авіаційний загін», «SAAB 340», «Вертолітні ланки». */
function sectionGroup(section) {
  const last = String(section ?? '').split(' · ').pop().trim();
  const text = lower(last);
  if (/^управління/.test(text)) return { title: 'Командування' };
  if (/загін|ланк|saab|прз|парашутно/.test(text)) return { title: last, walk: /ланки$/.test(text) };
  return null;
}

/**
 * Загони й ланки за штатом: записи кожної форми (файл · аркуш · розділ) йдуть за рядками, як на папері;
 * «Ком. загону/ланки» відкриває новий загін чи ланку, а в розділі без командирів (наприклад, «Штурмани») —
 * «Штурман загону/ланки». K-й загін розділу штурманів — той самий, що K-й загін розділу командирів ескадрильї.
 * Посади до першого загону (командир ескадрильї, заступники, начальник штабу, штурман ескадрильї) — «Командування».
 * → Map(id особи → назва групи).
 */
export function staffGroups(people = []) {
  const byId = new Map(people.map(person => [person.id, person]));
  const lists = new Map();
  for (const person of people) {
    for (const entry of person.entries ?? []) {
      if (!entry.section || entry.section === NO_SECTION) continue;
      const key = `${entry.formId}\u0000${entry.section}`;
      if (!lists.has(key)) lists.set(key, { section: entry.section, rows: [] });
      lists.get(key).rows.push({ row: entry.row, id: person.id });
    }
  }
  const groups = new Map();
  const assign = (id, title) => { if (title && !groups.has(id)) groups.set(id, title); };
  // Спершу розділи з командирами загонів, потім решта: штурман іде в загін свого командира, якщо той уже відомий.
  const ordered = [...lists.values()].sort((a, b) => {
    const hasCommander = list => list.rows.some(item => COMMANDER_START.test(positionOf(byId.get(item.id))));
    return Number(hasCommander(b)) - Number(hasCommander(a));
  });
  for (const { section, rows } of ordered) {
    rows.sort((a, b) => a.row - b.row);
    const named = sectionGroup(section);
    if (named && !named.walk) {
      for (const item of rows) assign(item.id, named.title);
      continue;
    }
    const positions = rows.map(item => positionOf(byId.get(item.id)));
    const start = positions.some(position => COMMANDER_START.test(position)) ? COMMANDER_START : NAVIGATOR_START;
    // Список за посадами, а не за загонами (кілька командирів чи штурманів загонів підряд): загін знаємо лише
    // в них самих — K-й за порядком іде в K-й загін, решта лишається нерозподіленою.
    const byPosition = positions.some((position, index) => index > 0 && start.test(position) && start.test(positions[index - 1]));
    const counts = new Map();
    let current = null;
    rows.forEach((item, index) => {
      const position = positions[index];
      if (start.test(position)) {
        const kind = kindOf(position);
        counts.set(kind, (counts.get(kind) ?? 0) + 1);
        current = `${kind} ${counts.get(kind)}`;
        assign(item.id, current);
        return;
      }
      if (current && !byPosition) assign(item.id, current);
      else if (!current && SQUADRON_COMMAND.test(position)) assign(item.id, 'Командування');
    });
  }
  return groups;
}

/**
 * Керівник групи: командир загону чи ланки, інакше командир ескадрильї (не «Ком. верт.» — командир вертольота).
 * → запис особи або null.
 */
export function groupLeader(members = []) {
  return members.find(item => COMMANDER_START.test(positionOf(item)))
    ?? members.find(item => SQUADRON_COMMANDER.test(positionOf(item)))
    ?? null;
}

// Тип повітряного судна в посаді командира ланки: «Ком. ланки Мі-8» → «Мі-8».
const AIRCRAFT_IN_POSITION = /(мі|ка|ан|л|су|saab)\s*-?\s*(\d+)/i;
const aircraftOfPosition = position => {
  const match = AIRCRAFT_IN_POSITION.exec(String(position ?? ''));
  if (!match) return '';
  const name = match[1].toLowerCase() === 'saab' ? 'SAAB' : match[1][0].toUpperCase() + match[1].slice(1).toLowerCase();
  return name === 'SAAB' ? `SAAB ${match[2]}` : `${name}-${match[2]}`;
};

/** Назви для показу: «Командування ескадрильї», «Вертолітна ланка Мі-8» (тип — з посади командира ланки). */
function displayTitles(squadron, groups) {
  const types = new Map();
  for (const group of groups) {
    if (!/^Ланка \d+$/.test(group.title)) continue;
    const type = aircraftOfPosition(groupLeader(group.people)?.position);
    if (type) types.set(group.title, type);
  }
  const counts = new Map();
  for (const type of types.values()) counts.set(type, (counts.get(type) ?? 0) + 1);
  return groups.map(group => {
    if (group.title === 'Командування') {
      const title = squadron === 'Управління бригади' ? 'Командування бригади' : squadron === 'Інші' ? group.title : 'Командування ескадрильї';
      return { ...group, title };
    }
    const type = types.get(group.title);
    if (!type) return group;
    const kind = /^(Мі|Ка)-/.test(type) ? 'Вертолітна ланка' : 'Ланка';
    // Дві ланки з однаковим типом у таблиці — лишаємо номер, щоб не злити їх в одну плитку.
    const title = counts.get(type) > 1 ? `${kind} ${group.title.split(' ')[1]} (${type})` : `${kind} ${type}`;
    return { ...group, title };
  });
}

/** Група тих, чий загін чи ланка з таблиць не визначаються. */
export const UNASSIGNED = 'Загін чи ланку не вказано';

/** Порядок груп усередині ескадрильї: командування, загони й ланки за номером, решта за назвою, «Без загону» — в кінці. */
function groupRank(title) {
  if (title === 'Командування') return [0, 0];
  const numbered = /^(Загін|Ланка) (\d+)$/.exec(title);
  if (numbered) return [numbered[1] === 'Загін' ? 1 : 2, Number(numbered[2])];
  if (title === UNASSIGNED) return [9, 0];
  return [3, 0];
}

function mergeNamed(inner) {
  for (const [kind, word] of [['Загін', /загін/i], ['Ланка', /ланк/i]]) {
    const numbered = [...inner.keys()].filter(title => new RegExp(`^${kind} \\d+$`).test(title))
      .sort((a, b) => Number(a.split(' ')[1]) - Number(b.split(' ')[1]));
    const named = [...inner.keys()].filter(title => word.test(title) && !numbered.includes(title));
    if (!numbered.length || numbered.length !== named.length) continue;
    numbered.forEach((title, index) => {
      inner.get(named[index]).push(...inner.get(title));
      inner.delete(title);
    });
  }
}

/**
 * Дерево «Льотного складу» за штатом: [{ title, people, groups: [{ title, people }] }] — ескадрильї в порядку SQUADRONS
 * (порожніх немає), у кожній — «Командування ескадрильї», загони й ланки («Вертолітна ланка Мі-8», якщо тип
 * названо в посаді командира ланки), UNASSIGNED. Якщо в ескадрильї є загін, названий
 * розділом таблиці («Авіаційний загін»), і стільки ж нумерованих загонів, «Загін K» зливається з K-м названим.
 */
export function staffTree(people = [], groups = staffGroups(people)) {
  const tree = new Map(SQUADRONS.map(title => [title, new Map()]));
  for (const person of people) {
    const squadron = tree.get(squadronOf(person));
    const title = groups.get(person.id) ?? UNASSIGNED;
    if (!squadron.has(title)) squadron.set(title, []);
    squadron.get(title).push(person);
  }
  for (const inner of tree.values()) mergeNamed(inner);
  return [...tree].filter(([, inner]) => inner.size).map(([title, inner]) => ({
    title,
    people: [...inner.values()].flat(),
    groups: displayTitles(title, [...inner].map(([name, members]) => ({ title: name, people: members })).sort((a, b) => {
      const [ka, na] = groupRank(a.title);
      const [kb, nb] = groupRank(b.title);
      return ka - kb || na - nb || collator.compare(a.title, b.title);
    })),
  }));
}
