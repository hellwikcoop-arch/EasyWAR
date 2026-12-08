// Особа в таблицях теки: «прізвище та ініціали» (personKey) уточнюється повним ПІБ і датою
// народження. Чиста логіка без DOM і без мережі. Ключ особи ніколи не змінюється: personKeyOf
// завжди дорівнює personKey запису, тож EasyFLY (знімок клітинок, позначки «внесено», зіставлення
// з оновленнями) і easyBASE не розходяться в тому, хто є хто. Уточнення лише розрізняє тезок.
// EasyFLY зараз викликає personIdentity і sameName; personKeyOf, identityId і sameIdentity —
// інтерфейс easyBASE (з P2 ним користується набір даних buildDataset), поведінково доведений тестом
// (personKeyOf = personKey).
// Перевірка — tests/person-identity-core.test.mjs (лише синтетичні дані).
import { personKey } from './tables-dashboard-core.js';

const text = value => String(value ?? '').replace(/\s+/g, ' ').trim();

// Слова ПІБ без крапок: «КАПУСТЯНИЙ Р.Г.» → ['капустяний', 'р', 'г'].
const nameTokens = value => text(value).toLocaleLowerCase('uk').split(/[\s.]+/u).filter(Boolean);

/**
 * Два записи можуть бути однією людиною: ініціал збігається з першою літерою повного слова,
 * а два повні слова мають збігтися («Іван» і «Ігор» — різні люди, хоч ключ однаковий).
 */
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

/**
 * Двозначний рік народження: до 10 включно — 20xx, далі — 19xx («87» → 1987, «05» → 2005,
 * «11» → 1911). Те саме правило бере easybase-text-core.js (`parseDate(…, { birth: true })`):
 * дата народження читається однаково скрізь.
 */
export const BIRTH_PIVOT = 10;
const BIRTH = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/;

/**
 * Дата народження клітинки «дд.мм.рррр» чи «дд.мм.рр» → 'рррр-мм-дд' або null. Неможлива дата
 * («31.02.1990») чи не дата («невідомо») — null: порівнювати нема з чим, тож вона не розрізняє людей.
 */
export function parseBirth(value) {
  const match = BIRTH.exec(text(value));
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const raw = Number(match[3]);
  const year = match[3].length === 2 ? (raw <= BIRTH_PIVOT ? 2000 + raw : 1900 + raw) : raw;
  if (year < 1900) return null;
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Особа за записом форми `{ key, values }` і графами за роллю `roles` ({ birth: id графи }, див.
 * roleColumns у tables-people-core.js; без графи дати народження birth = null).
 * → { key: personKey(record.key), birth: 'рррр-мм-дд' | null, full: ПІБ як записано }.
 */
export function personIdentity(record, roles = null) {
  const column = roles?.birth;
  return {
    key: personKey(record?.key),
    birth: column ? parseBirth(record?.values?.[column]) : null,
    full: text(record?.key),
  };
}

/** Ключ особи: той самий personKey, яким користується EasyFLY. */
export const personKeyOf = identity => identity?.key ?? '';

/** Ідентифікатор особи для групування: ключ, а коли дата народження відома — «ключ|дата». */
export const identityId = identity => (identity?.birth ? `${identity.key}|${identity.birth}` : identity?.key ?? '');

/**
 * Чи це можуть бути одна людина: ключ той самий, повні ПІБ не суперечать (ініціал сумісний з повним
 * словом, два повні слова — однакові), а дати народження збігаються або відома не в обох.
 */
export function sameIdentity(a, b) {
  if (!a?.key || a.key !== b?.key) return false;
  if (!sameName(a.full, b.full)) return false;
  return !(a.birth && b.birth && a.birth !== b.birth);
}
