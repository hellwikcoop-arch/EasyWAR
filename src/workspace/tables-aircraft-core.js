// Типи повітряних суден у таблицях теки (дашборд вкладки «Таблиці» → блок «Типи повітряних суден»):
// з граф «Наліт по типах» / «Тип літака» / «Тип вертольоту» дістає типи й наліт на кожному
// («Мі-2-15, Мі-8-599» → Мі-2 15 год, Мі-8 599 год). Чиста логіка без DOM; силуети — файли
// src/brand-art/aircraft/*.png від власника. Перевірка — tests/workspace-tables-aircraft.test.mjs.

const L = '[\\s‐-―-]*';
// Наліт одразу після типу, лише через пробіли й тире: «Мі-8-599», «Ан-26 – 161», «SAAB 340 -78».
const HOURS = '(?:[\\s\u2010-\u2015-]{1,4}(\\d+(?:[.,]\\d+)?)(?![\\d]))?';

/** Відомі типи в порядку пошуку; `art` — силует у src/brand-art/aircraft/, якщо він є. */
export const AIRCRAFT = [
  { id: 'mi-8', name: 'Мі-8', kind: 'heli', art: 'mi-8', pattern: `(?:м[іи]|mi)${L}8(?![\\d])(?:мсб|мт|amtsh|мтв)?` },
  { id: 'mi-24', name: 'Мі-24', kind: 'heli', art: 'mi-24', pattern: `(?:м[іи]|mi)${L}24(?![\\d])` },
  { id: 'mi-2', name: 'Мі-2', kind: 'heli', art: 'mi-2', pattern: `(?:м[іи]|mi)${L}2(?![\\d])(?:мсб)?` },
  { id: 'mi-9', name: 'Мі-9', kind: 'heli', art: 'mi-8', pattern: `(?:м[іи]|mi)${L}9(?![\\d])` },
  { id: 'an-26', name: 'Ан-26', kind: 'plane', art: 'an-26', pattern: `(?:ан|an)${L}26(?![\\d])` },
  { id: 'an-24', name: 'Ан-24', kind: 'plane', art: 'an-24', pattern: `(?:ан|an)${L}24(?![\\d])` },
  { id: 'an-30', name: 'Ан-30', kind: 'plane', art: 'an-30', pattern: `(?:ан|an)${L}30(?![\\d])` },
  { id: 'an-28', name: 'Ан-28', kind: 'plane', art: 'an-28', pattern: `(?:ан|an)${L}28(?![\\d])` },
  { id: 'saab-340', name: 'SAAB 340', kind: 'plane', art: 'saab-340', pattern: `saab${L}340` },
  { id: 'l-39', name: 'Л-39', kind: 'plane', art: 'l-39', pattern: `(?:л|l)${L}39(?![\\d])` },
  { id: 'yak-52', name: 'Як-52', kind: 'plane', art: 'yak-52', pattern: `(?:як|yak)${L}52(?![\\d])` },
].map(item => ({ ...item, re: new RegExp(`(?<![a-zа-яіїєґ])${item.pattern}${HOURS}`, 'giu') }));

const lower = text => String(text ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('uk');

/** «Мі-2-15, Мі-8-599 + Ан-26 – 161» → [{ id, hours }]; той самий тип двічі — більший наліт. */
export function aircraftHours(text) {
  const source = String(text ?? '');
  const found = new Map();
  for (const type of AIRCRAFT) {
    type.re.lastIndex = 0;
    for (const match of source.matchAll(type.re)) {
      const hours = match[1] != null ? Number(match[1].replace(',', '.')) : null;
      const prev = found.get(type.id);
      if (!found.has(type.id) || (hours != null && (prev == null || hours > prev))) found.set(type.id, hours);
    }
  }
  return [...found].map(([id, hours]) => ({ id, hours }));
}

/** Графи форми з типами: «Наліт по типах», «Тип літака», «Тип вертольоту» (і їхній 2-й рядок). */
export function aircraftFieldsOf(layout) {
  if (layout?.kind === 'fuel') return [];
  return (layout?.fields ?? []).filter(field => !field.key && /тип/.test(lower(field.label)));
}

/** Типи одного запису: усі графи з типами разом. */
export function recordAircraft(layout, record, fields = aircraftFieldsOf(layout)) {
  if (!record || record.vacant) return [];
  const text = fields.map(field => record.values?.[field.id] ?? '').join(', ');
  return aircraftHours(text);
}

const typeOf = id => AIRCRAFT.find(item => item.id === id);

/**
 * Підсумок за типами з книг дашборда: [{ id, name, kind, art, people, hours, withHours }] за
 * кількістю осіб. `personOf(record)` — ключ особи без дублів між формами (personKey дашборда);
 * наліт особи на типі — найбільший з її записів.
 */
export function aircraftModel(books = [], personOf = record => record.key) {
  const byType = new Map();
  for (const book of Array.isArray(books) ? books : []) {
    for (const view of book.views ?? []) {
      const layout = view?.layout;
      if (!layout?.records?.length) continue;
      const fields = aircraftFieldsOf(layout);
      if (!fields.length) continue;
      for (const record of layout.records) {
        const person = !record.vacant && personOf(record);
        if (!person) continue;
        for (const { id, hours } of recordAircraft(layout, record, fields)) {
          if (!byType.has(id)) byType.set(id, new Map());
          const people = byType.get(id);
          const prev = people.get(person);
          if (!people.has(person) || (hours != null && (prev == null || hours > prev))) people.set(person, hours);
        }
      }
    }
  }
  return [...byType].map(([id, people]) => {
    const type = typeOf(id);
    const values = [...people.values()].filter(value => value != null);
    return {
      id, name: type.name, kind: type.kind, art: type.art,
      people: people.size,
      hours: Math.round(values.reduce((sum, value) => sum + value, 0)),
      withHours: values.length,
    };
  }).sort((a, b) => b.people - a.people || a.name.localeCompare(b.name, 'uk'));
}

/** Назва типу за id (для підпису фільтра). */
export function aircraftName(id) {
  return typeOf(id)?.name ?? String(id ?? '');
}
