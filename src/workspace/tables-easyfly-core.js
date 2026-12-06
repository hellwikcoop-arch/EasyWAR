// EasyFLY → колектив, частини 2б і 2в (рішення власника 05.12.2026, AGENTS.md): що з оновлень пілотів
// і куди вносять «Таблиці» одержувача; які клітинки таблиць засновника змінилися (шлються вгору). Чиста логіка без DOM і без мережі: вхід — рядки
// `collective_share_inbox` і книги теки (loadDashboardBooks), вихід — батчі `excel_form_write`
// з expectedDigest, рядки `Журнал оновлень.xlsx` і нова позначка «вже внесено» для профілю.
// Нових граф не додаємо: немає графи — рядок журналу «не внесено». Перевірка —
// tests/workspace-tables-easyfly.test.mjs (лише синтетичні ПІБ).
import { roleColumns } from './tables-people-core.js';
import { personKey } from './tables-dashboard-core.js';

/** Ключ профілю: що вже внесено (пара «людина + що» → час рядка) і коли людина оновлювалась. */
export const APPLIED_KEY = 'tables.easyfly.applied';
/** Повтор опитування, поки вкладка відкрита й вікно видиме. */
export const POLL_MS = 5 * 60_000;

export const RESULT_WRITTEN = 'внесено';
export const RESULT_NO_PERSON = 'не внесено — людини немає в таблицях';
export const RESULT_AMBIGUOUS = 'не внесено — кілька збігів';
export const RESULT_NO_COLUMN = 'не внесено — немає графи';
export const RESULT_READ_ONLY = 'не внесено — файл лише для перегляду';
export const RESULT_EMPTY = 'не внесено — порожнє значення';

const DATE = /\d{1,2}\.\d{1,2}\.\d{2,4}/;
const CLOCK = /^\d{1,6}:[0-5]\d$/;
const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const pad = value => String(value).padStart(2, '0');

/** Графа таблиці для показника EasyFLY: 'medical' | 'total' | null (графи немає — не вносимо). */
export function updateTargets(what) {
  const label = text(what).toLocaleLowerCase('uk');
  if (label === 'влк: пройдено') return 'medical';
  if (label === 'наліт загальний') return 'total';
  return null;
}

/** Префікс «що» для зміни клітинки з таблиць ескадрильї (2в): «Графа: Посада». */
export const CELL_PREFIX = 'Графа: ';
/** Ключ профілю: знімок клітинок теки { [id теки]: { [людина|графа]: значення } }. */
export const CELL_BASELINE_KEY = 'tables.easyfly.cell-baseline';
/** Не більше змін клітинок за одне опитування (як MAX_SHARE_CHANGES у Rust); решта — наступного разу. */
export const MAX_CELL_CHANGES = 200;
const MAX_CELL_CHARS = 200;
const labelKey = label => text(label).toLocaleLowerCase('uk');
const cellKey = (person, label) => `${person}|${labelKey(label)}`;

/** Назва графи зі «що» зміни клітинки (у нижньому регістрі) або '' для показників EasyFLY. */
export function cellLabel(what) {
  const value = text(what);
  return value.startsWith(CELL_PREFIX) ? labelKey(value.slice(CELL_PREFIX.length)) : '';
}

/**
 * Знімок клітинок теки: кожна графа кожної людини (крім ключової й вакантних рядків).
 * → { [людина|графа]: { person, who, rank, label, value } }; перший запис людини перемагає.
 */
export function tableCellSnapshot(books) {
  const out = {};
  for (const book of books ?? []) {
    for (const view of book?.views ?? []) {
      const layout = view?.layout;
      if (!layout?.records?.length || layout.kind === 'fuel') continue;
      const fields = (layout.fields ?? []).filter(field => !field.key && labelKey(field.label));
      const rankId = roleColumns(layout.fields ?? []).rank;
      for (const record of layout.records) {
        if (record.vacant) continue;
        const person = personKey(record.key);
        if (!person) continue;
        const rank = rankId ? text(record.values?.[rankId]) : '';
        for (const field of fields) {
          const key = cellKey(person, field.label);
          if (key in out) continue;
          out[key] = {
            person, who: text(record.key), rank, label: text(field.label),
            value: text(record.values?.[field.id]).slice(0, MAX_CELL_CHARS),
          };
        }
      }
    }
  }
  return out;
}

/**
 * Змінені клітинки відносно знімка baseline ({ [людина|графа]: значення }). Без знімка (перший раз)
 * — лише запам'ятовуємо, нічого не шлемо, щоб не засипати бригаду всією таблицею. Нові люди й графи
 * теж лише запам'ятовуються; очищена клітинка не шлеться.
 * → { changes: [{ key, person, who, rank, label, before, after }], next: { [ключ]: значення } }.
 */
export function tableCellChanges(books, baseline) {
  const snapshot = tableCellSnapshot(books);
  const next = Object.fromEntries(Object.entries(snapshot).map(([key, cell]) => [key, cell.value]));
  const known = baseline && typeof baseline === 'object' && !Array.isArray(baseline) ? baseline : null;
  if (!known) return { changes: [], next };
  const changes = [];
  for (const [key, cell] of Object.entries(snapshot)) {
    if (!(key in known) || !cell.value || String(known[key]) === cell.value) continue;
    changes.push({ key, person: cell.person, who: cell.who, rank: cell.rank, label: cell.label, before: String(known[key]), after: cell.value });
  }
  return { changes, next };
}

/** Аргумент `cells` для collective_share_inbox: перші MAX_CELL_CHANGES змін без службового ключа. */
export function cellsForInbox(changes) {
  return (changes ?? []).slice(0, MAX_CELL_CHANGES).map(({ person, who, rank, label, before, after }) => ({ person, who, rank, label, before, after }));
}

/** Новий знімок: прийняті (перші taken) зміни запам'ятовуються, решта лишається старою — підуть наступного разу. */
export function advanceCellBaseline(baseline, next, changes, taken) {
  const out = { ...next };
  const accepted = Math.max(0, Math.min(Number(taken) || 0, MAX_CELL_CHANGES));
  (changes ?? []).forEach((change, index) => {
    if (index >= accepted) out[change.key] = baseline?.[change.key];
  });
  return out;
}

/** Клітинка медогляду з новою датою: міняється лише дата, решта тексту («амбул.») лишається. */
export function patchMedicalCell(old, date) {
  const value = text(date);
  const cell = text(old);
  return DATE.test(cell) ? cell.replace(DATE, value) : value;
}

/** Загальний наліт у вигляді клітинки: «Г:ХХ», як в EasyFLY, або десяткові години, якщо так у таблиці. */
export function formatTotal(old, after) {
  const value = text(after);
  const cell = text(old);
  if (!cell || CLOCK.test(cell) || !CLOCK.test(value)) return value;
  const decimal = /^\d[\d\s ]*([.,])\d+$/.exec(cell);
  const [hours, minutes] = value.split(':').map(Number);
  const number = Math.round((hours + minutes / 60) * 10) / 10;
  const out = Number.isInteger(number) && !decimal ? String(number) : number.toFixed(1);
  return decimal?.[1] === '.' ? out : out.replace('.', ',');
}

/** «06.12.2026 10:15» — дата внесення в журналі (місцевий час). */
export function journalDate(date = new Date()) {
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Слова ПІБ без крапок: «КАПУСТЯНИЙ Р.Г.» → ['капустяний', 'р', 'г'].
const nameTokens = value => text(value).toLocaleLowerCase('uk').split(/[\s.]+/u).filter(Boolean);

/** Два записи можуть бути однією людиною: ініціал збігається з першою літерою повного слова. */
export function sameName(a, b) {
  const left = nameTokens(a);
  const right = nameTokens(b);
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
    const x = left[index];
    const y = right[index];
    if (x.length === 1 || y.length === 1 ? x[0] !== y[0] : x !== y) return false;
  }
  return true;
}

/** Колектив у журналі; для пересланого (2в) — з ланцюжком: «Бригада — через Ескадрилья 1 (Тестенко)». */
export function collectiveText(update) {
  const name = text(update?.collectiveName);
  const chain = text(update?.chain);
  return chain ? `${name} — через ${chain}` : name;
}

const pairKey = (person, what) => `${person}|${text(what).toLocaleLowerCase('uk')}`;

/** Профільне значення APPLIED_KEY у вигляді { pairs: { [людина|що]: at }, people: { [людина]: at } }. */
export function normalizeApplied(raw) {
  const pick = value => Object.fromEntries(Object.entries(value && typeof value === 'object' ? value : {})
    .filter(([, at]) => Number.isFinite(at)));
  return { pairs: pick(raw?.pairs), people: pick(raw?.people) };
}

/** Об'єднує позначки: більший час перемагає. */
export function mergeApplied(base, extra) {
  const out = normalizeApplied(base);
  const add = normalizeApplied(extra);
  for (const group of ['pairs', 'people']) {
    for (const [key, at] of Object.entries(add[group])) out[group][key] = Math.max(out[group][key] ?? -Infinity, at);
  }
  return out;
}

// Записи осіб з усіх форм теки: людина (personKey) → [{ fileName, sheet, view, record, role, writable }].
function personIndex(books) {
  const index = new Map();
  for (const book of books ?? []) {
    for (const view of book?.views ?? []) {
      const layout = view?.layout;
      if (!layout?.records?.length || layout.kind === 'fuel') continue;
      const role = roleColumns(layout.fields ?? []);
      for (const record of layout.records) {
        if (record.vacant) continue;
        const key = personKey(record.key);
        if (!key) continue;
        if (!index.has(key)) index.set(key, []);
        index.get(key).push({
          fileName: book.file?.name ?? view.fileName ?? '',
          sheet: layout.sheet,
          view,
          record,
          role,
          writable: Boolean(view.writable && book.file?.writable !== false),
        });
      }
    }
  }
  return index;
}

/**
 * План внесення. updates — рядки `collective_share_inbox`; books — книги теки; applied — APPLIED_KEY.
 * Для кожної пари «людина + що» береться найпізніший рядок; той, що вже внесено (той самий чи
 * старіший час), пропускається. Свіже від пілота пишеться, навіть якщо клітинка ≠ «було»: старе
 * значення лягає в журнал і в копію файла.
 * Зміна клітинки (2в, «Графа: X») пишеться як є в графу з назвою X.
 * → { writes: [{ fileName, sheet, request, journal, applied, cells }], journal, applied }:
 *   writes[*].journal/applied/cells — лише після успішного запису цього файла; journal/applied — одразу;
 *   cells — нові значення для знімка клітинок теки.
 */
export function planEasyflyWrites(updates, books, applied, { now = new Date() } = {}) {
  const done = normalizeApplied(applied);
  const index = personIndex(books);
  const latest = new Map();
  for (const update of Array.isArray(updates) ? updates : []) {
    const person = personKey(update?.who);
    if (!person || !text(update?.what) || !Number.isFinite(update?.at)) continue;
    const key = pairKey(person, update.what);
    const best = latest.get(key);
    if (!best || update.at > best.update.at || (update.at === best.update.at && String(update.id) > String(best.update.id))) {
      latest.set(key, { key, person, update });
    }
  }
  const date = journalDate(now);
  const writes = new Map();
  const journal = [];
  const appliedNow = { pairs: {}, people: {} };
  const line = (update, extra) => ({
    date, who: text(update.who), rank: text(update.rank), what: text(update.what),
    before: '', after: text(update.after), file: '', collective: collectiveText(update), ...extra,
  });
  const skip = (item, result) => {
    journal.push(line(item.update, { result }));
    appliedNow.pairs[item.key] = item.update.at;
  };
  const ordered = [...latest.values()].sort((a, b) => a.update.at - b.update.at || a.key.localeCompare(b.key));
  for (const item of ordered) {
    const { update, person } = item;
    if ((done.pairs[item.key] ?? -Infinity) >= update.at) continue;
    const matches = index.get(person) ?? [];
    if (!matches.length) { skip(item, RESULT_NO_PERSON); continue; }
    if (matches.some(match => !sameName(match.record.key, matches[0].record.key))) { skip(item, RESULT_AMBIGUOUS); continue; }
    // Графа: для показника EasyFLY — за роллю; для зміни клітинки (2в) — графа з тією ж назвою.
    const column = cellLabel(update.what);
    const role = column ? '' : updateTargets(update.what);
    const fieldOf = match => (column
      ? (match.view.layout.fields ?? []).find(field => !field.key && labelKey(field.label) === column)?.id
      : role && match.role[role]);
    const targets = matches.filter(match => fieldOf(match));
    if (!targets.length) { skip(item, RESULT_NO_COLUMN); continue; }
    if (!text(update.after)) { skip(item, RESULT_EMPTY); continue; }
    let pending = false;
    for (const target of targets) {
      const fieldId = fieldOf(target);
      const old = text(target.record.values?.[fieldId]);
      if (!target.writable) {
        journal.push(line(update, { before: old, file: target.fileName, result: RESULT_READ_ONLY }));
        continue;
      }
      const value = column ? text(update.after)
        : role === 'medical' ? patchMedicalCell(old, update.after) : formatTotal(old, update.after);
      if (value === old) continue;
      const id = `${target.fileName}|${target.sheet}`;
      if (!writes.has(id)) {
        writes.set(id, {
          fileName: target.fileName,
          sheet: target.sheet,
          request: {
            sheet: target.sheet, row: 0, recordKey: '', changes: [],
            expectedDigest: target.view.digest, expectedFingerprint: target.view.layout.fingerprint,
            batch: [],
          },
          journal: [],
          applied: { pairs: {}, people: {} },
          cells: {},
        });
      }
      const write = writes.get(id);
      let entry = write.request.batch.find(row => row.row === target.record.row);
      if (!entry) {
        entry = { row: target.record.row, recordKey: target.record.key, changes: [] };
        write.request.batch.push(entry);
      }
      entry.changes = entry.changes.filter(change => change.fieldId !== fieldId).concat({ fieldId, value });
      write.journal.push(line(update, { before: old, after: value, file: target.fileName, result: RESULT_WRITTEN }));
      write.applied.pairs[item.key] = update.at;
      if (!column) write.applied.people[person] = update.at;
      // Те, що внесли самі, не має повернутися як «зміна клітинки» в знімку цієї теки.
      const label = (target.view.layout.fields ?? []).find(field => field.id === fieldId)?.label;
      if (labelKey(label)) write.cells[cellKey(personKey(target.record.key), label)] = value;
      pending = true;
    }
    // Уже в таблиці (або лише файли для перегляду) — повторно не перевіряємо.
    if (!pending) appliedNow.pairs[item.key] = update.at;
  }
  return { writes: [...writes.values()], journal, applied: appliedNow };
}

/** Рядок стану на вкладці «Таблиці». */
export function statusText(state) {
  if (!state) return '';
  if (state.code === 'needs-password') return 'Оновлення EasyFLY: підтвердіть пароль у «Колективах» → «Дані EasyFLY»';
  if (state.code === 'none' || state.code === 'off') return '';
  const time = state.at ? ` · ${pad(state.at.getHours())}:${pad(state.at.getMinutes())}` : '';
  const parts = [`внесено ${state.written ?? 0}`, `не внесено ${state.skipped ?? 0}`];
  if (state.failed) parts.push(`не записано файлів ${state.failed} (повторимо)`);
  if (state.forwarded) parts.push(`переслано вгору ${state.forwarded}`);
  if (state.offline) parts.push('сервер недоступний');
  return `Оновлення EasyFLY: ${parts.join(', ')}${time}`;
}

/** Помітка на картці людини: «Оновлює дані сама · 06.12.2026» або ''. */
export function selfUpdateMark(applied, person) {
  const at = normalizeApplied(applied).people[person];
  if (!Number.isFinite(at)) return '';
  const date = new Date(at * 1000);
  return `Оновлює дані сама · ${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}
