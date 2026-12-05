// Зв'язки між таблицями теки (вкладка «Таблиці» → «Дашборд» → «Зв'язки між таблицями»): та сама
// особа в кількох формах (прізвище + ініціали, як personKey дашборда) і розбіжності в спільних
// графах — дата народження, звання, загальний наліт, наліт за рік. Чиста логіка без DOM; нічого не
// записує. Перевірка — tests/workspace-tables-links.test.mjs.
import { parseDay, parseQuantity, personKey } from './tables-dashboard-core.js';

const lower = text => String(text ?? '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('uk');
const cellText = value => String(value ?? '').replace(/\s*\n\s*/g, ' ').trim();
const dayText = date => `${String(date.getUTCDate()).padStart(2, '0')}.${String(date.getUTCMonth() + 1).padStart(2, '0')}.${date.getUTCFullYear()}`;

/** Скільки розбіжностей показувати в таблиці (решта — підсумком). */
export const LINK_CONFLICT_LIMIT = 300;

const YEAR = /наліт\D*(20\d\d)/;

/**
 * Спільні графи однієї форми, які порівнюємо між таблицями. Підграфи типу «SAAB / Наліт у 2025»
 * (є «/») не беремо: це наліт на одному типі, а не весь.
 */
export function linkFieldsOf(layout) {
  const out = [];
  for (const field of layout?.fields ?? []) {
    if (field.key) continue;
    const label = lower(field.label);
    if (label.includes('/') || / \(2-й рядок\)$/.test(String(field.label ?? ''))) continue;
    if (/звання/.test(label)) out.push({ id: 'rank', label: 'Військове звання', field });
    else if (/народж/.test(label)) out.push({ id: 'birth', label: 'Дата народження', field });
    else if (/^загальн\S*\s+наліт$/.test(label)) out.push({ id: 'total', label: 'Загальний наліт', field });
    else if (YEAR.test(label) && !/тип|внз|середн/.test(label)) {
      const year = label.match(YEAR)[1];
      out.push({ id: `y${year}`, label: `Наліт за ${year}`, field });
    }
  }
  // Одна графа кожного виду на форму: перша.
  const seen = new Set();
  return out.filter(item => (seen.has(item.id) ? false : seen.add(item.id)));
}

/** Значення для порівняння: дати — дд.мм.рррр, числа — число, звання — без пробілів. */
export function linkValue(id, text) {
  const raw = cellText(text);
  if (!raw) return null;
  if (id === 'birth') {
    const date = parseDay(raw);
    return date ? { norm: dayText(date), text: dayText(date) } : { norm: lower(raw), text: raw };
  }
  if (id === 'rank') return { norm: lower(raw).replace(/[\s.]+/g, ''), text: raw };
  const number = parseQuantity(raw);
  return number == null ? { norm: lower(raw), text: raw } : { norm: String(number), text: raw };
}

/** Дата народження, яка не може бути правдою: у майбутньому або молодше 17 років. */
export function suspectBirth(text, now = new Date()) {
  const date = parseDay(text);
  if (!date) return false;
  const limit = new Date(Date.UTC(now.getUTCFullYear() - 17, now.getUTCMonth(), now.getUTCDate(), 12));
  return date > limit;
}

const FIELD_ORDER = id => (id === 'birth' ? 0 : id === 'rank' ? 1 : id === 'total' ? 2 : 3);

/**
 * Модель зв'язків з тих самих книг, що й dashboardModel. Повертає:
 * { people, linked: [{ person, key, entries }], conflicts: [{ person, key, field, label, variants: [{ text, entries }] }],
 *   duplicates: [{ person, key, form, entries }], pairs: [{ a, b, people }], fields: [{ id, label, count }] }.
 */
export function linksModel(books = [], { now = new Date() } = {}) {
  const persons = new Map();
  for (const book of Array.isArray(books) ? books : []) {
    for (const view of book.views ?? []) {
      const layout = view?.layout;
      if (!layout?.records?.length || layout.kind === 'fuel') continue;
      const fileName = book.file?.name ?? view.fileName ?? '';
      const formId = `${fileName}|${layout.sheet}`;
      const fields = linkFieldsOf(layout);
      for (const record of layout.records) {
        if (record.vacant || !record.key) continue;
        const person = personKey(record.key);
        if (!person) continue;
        const values = {};
        for (const item of fields) {
          const value = linkValue(item.id, record.values?.[item.field.id]);
          if (value) values[item.id] = { ...value, label: item.label };
        }
        const entry = { key: record.key, fileName, sheet: layout.sheet, row: record.row, writable: Boolean(view.writable), formId, values };
        if (!persons.has(person)) persons.set(person, []);
        persons.get(person).push(entry);
      }
    }
  }

  const linked = [];
  const conflicts = [];
  const duplicates = [];
  const pairs = new Map();
  const fieldCount = new Map();
  for (const [person, entries] of persons) {
    const byForm = new Map();
    for (const entry of entries) {
      if (!byForm.has(entry.formId)) byForm.set(entry.formId, []);
      byForm.get(entry.formId).push(entry);
    }
    const key = entries.reduce((best, entry) => (entry.key.length > best.length ? entry.key : best), '');
    for (const list of byForm.values()) {
      if (list.length > 1) duplicates.push({ person, key, form: `${list[0].fileName} · ${list[0].sheet}`, entries: list });
    }
    if (byForm.size < 2) continue;
    linked.push({ person, key, entries });
    const files = [...new Set(entries.map(entry => entry.fileName))].sort((a, b) => a.localeCompare(b, 'uk'));
    for (let i = 0; i < files.length; i += 1) {
      for (let j = i + 1; j < files.length; j += 1) {
        const id = `${files[i]}\u0000${files[j]}`;
        pairs.set(id, (pairs.get(id) ?? 0) + 1);
      }
    }
    const ids = [...new Set(entries.flatMap(entry => Object.keys(entry.values)))];
    for (const id of ids) {
      const variants = new Map();
      for (const entry of entries) {
        const value = entry.values[id];
        if (!value) continue;
        if (!variants.has(value.norm)) variants.set(value.norm, { text: value.text, entries: [], suspect: id === 'birth' && suspectBirth(value.text, now) });
        variants.get(value.norm).entries.push(entry);
      }
      if (variants.size < 2) continue;
      const label = entries.find(entry => entry.values[id])?.values[id].label ?? id;
      conflicts.push({ person, key, field: id, label, variants: [...variants.values()] });
      fieldCount.set(id, { id, label, count: (fieldCount.get(id)?.count ?? 0) + 1 });
    }
  }
  const byName = (a, b) => a.key.localeCompare(b.key, 'uk');
  linked.sort(byName);
  duplicates.sort(byName);
  conflicts.sort((a, b) => FIELD_ORDER(a.field) - FIELD_ORDER(b.field) || a.field.localeCompare(b.field) || byName(a, b));
  return {
    people: persons.size,
    linked,
    conflicts,
    duplicates,
    pairs: [...pairs].map(([id, people]) => {
      const [a, b] = id.split('\u0000');
      return { a, b, people };
    }).sort((x, y) => y.people - x.people),
    fields: [...fieldCount.values()].sort((a, b) => FIELD_ORDER(a.id) - FIELD_ORDER(b.id) || a.id.localeCompare(b.id)),
  };
}

/** Картка «Зв'язки» для смуги показників дашборда. */
export function linksCard(model) {
  const conflicts = model?.conflicts?.length ?? 0;
  const linked = model?.linked?.length ?? 0;
  const people = model?.people ?? 0;
  return {
    id: 'links',
    label: 'Зв’язки',
    sub: 'Особи в кількох таблицях',
    icon: 'link',
    value: String(linked),
    share: people ? Math.round((linked / people) * 100) : 0,
    note: conflicts ? `розбіжностей ${conflicts} · з ${people} осіб` : `розбіжностей нема · з ${people} осіб`,
    tone: conflicts ? 'amber' : 'green',
    alert: conflicts > 0,
  };
}

/** Фільтр таблиці розбіжностей за графою ('' — усі). */
export function filterConflicts(conflicts, field = '') {
  return field ? conflicts.filter(item => item.field === field) : conflicts;
}
