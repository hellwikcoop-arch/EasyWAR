// EasyFLY → колектив, частина 2а (рішення власника 05.12.2026, AGENTS.md): що саме йде з EasyFLY
// і що змінилось з минулої передачі. Чиста логіка без DOM і без мережі.
// Йдуть лише дані «я» (unit.settings.mePersonId): ВЛК і ПМО (пройдено, строк), чергові строки
// (Стаття 205, ОВП, стрибки, перевірки) і наліт. Ніколи не йдуть: відпустки, позначки календаря,
// польотні записи поштучно, дані інших пілотів. Надсилає Rust (`collective_share_push`) і лише в
// колективи, де учасник дав згоду.
import { airtimeTotals, formatDate, formatDuration, lastMedicalDates, medicalState, personItems } from './fly-core.js';
import { mePerson } from './calendar-core.js';
import { coreCtx, effectiveSettings } from './fly-state.js';

/** Ключ профілю: ПІБ і звання «я» (лише для зіставлення в одержувача, у файл .easyfly не йдуть). */
export const SHARE_ME_KEY = 'easyfly.share.me';
/** Ключ профілю: останній переданий знімок і час передачі. */
export const SHARE_SENT_KEY = 'easyfly.share.sent';
/** Пауза після останньої зміни, після якої зміни йдуть самі. */
export const SHARE_DELAY_MS = 60_000;
/** Повтор, якщо Rust відповів «зарано» (не частіше разу на 30 с). */
export const SHARE_RETRY_MS = 31_000;
/** Повтори після невдалого заходу (немає зв'язку, пароль, не всі колективи): 1, 2, 4… хв, до 30 хв. */
export const SHARE_BACKOFF_MS = 60_000;
export const SHARE_BACKOFF_MAX_MS = 30 * 60_000;

/** Пауза перед повтором номер attempt (від 0). */
export function shareBackoff(attempt) {
  const step = Math.max(0, Math.min(Number(attempt) || 0, 10));
  return Math.min(SHARE_BACKOFF_MS * 2 ** step, SHARE_BACKOFF_MAX_MS);
}

const MAX_TEXT = 200;
// Рядки з керуючими символами Rust відкидає; прибираємо їх ще тут.
const clean = value => String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);

/** ПІБ і звання «я» з профілю: { name, rank } без зайвих пробілів. */
export function normalizeShareMe(raw) {
  return { name: clean(raw?.name), rank: clean(raw?.rank) };
}

/**
 * Знімок даних «я» на дату today: { [що]: значення } (дати — ДД.ММ.РРРР, наліт — Г:ХХ).
 * Немає «я» — null: нічого не йде.
 */
export function shareSnapshot(data, today) {
  const me = mePerson(data);
  if (!me) return null;
  const settings = effectiveSettings(data);
  const out = {};
  const put = (what, value) => { if (value) out[what] = clean(value); };
  const { vlk, pmo } = lastMedicalDates(me);
  const medical = medicalState(me, today, settings.soonDays);
  if (vlk) put('ВЛК: пройдено', formatDate(vlk));
  if (pmo) put('ПМО: пройдено', formatDate(pmo));
  if (medical) {
    put('ВЛК: строк', formatDate(medical.vlkDue));
    put('ПМО: строк', formatDate(medical.pmoDue));
  }
  for (const item of personItems(me, today, coreCtx(data))) {
    if (item.key === 'medical' || !item.dueDate) continue;
    put(`${item.label}: строк`, formatDate(item.dueDate));
  }
  const totals = airtimeTotals(me, data.flights, today);
  if (totals.totalMin) {
    put(`Наліт за ${today.slice(0, 4)} рік`, formatDuration(totals.yearMin));
    put('Наліт загальний', formatDuration(totals.totalMin));
  }
  return out;
}

/** Зміни між знімками: [{ what, before, after }] у порядку назв; зникле — after ''. */
export function shareChanges(prev, next) {
  const before = prev && typeof prev === 'object' ? prev : {};
  const after = next && typeof next === 'object' ? next : {};
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort((a, b) => a.localeCompare(b, 'uk'));
  return keys
    .filter(key => (before[key] ?? '') !== (after[key] ?? ''))
    .map(key => ({ what: key, before: before[key] ?? '', after: after[key] ?? '' }));
}

/**
 * Текст для Rust (`collective_share_push`): { who, rank, when, changes }. Без ПІБ чи без змін —
 * null (одержувач не зіставить людину, тож нічого не йде).
 */
export function sharePayload(me, changes, when) {
  const { name, rank } = normalizeShareMe(me);
  if (!name || !Array.isArray(changes) || !changes.length) return null;
  return JSON.stringify({ who: name, rank, when: String(when), changes });
}

/** Чи вся передача вдалася: кожен колектив зі згодою запечатав зміни. */
export function shareDelivered(result) {
  return result?.code === 'ok' && Array.isArray(result.collectives) && result.collectives.length > 0
    && result.collectives.every(item => item.queued);
}

/** Запечатане лежить у черзі: обмін із сервером у цьому заході не вдався. */
export function shareWaiting(result) {
  return Array.isArray(result?.collectives) && result.collectives.some(item => item.queued && item.waiting);
}

/**
 * Зміни для передачі: різниця знімків; якщо змінились лише ПІБ чи звання — усі поточні значення
 * ще раз (з новим ПІБ командир знайде людину у своїх таблицях). Старий запис без ПІБ (до цієї
 * версії) зміною ПІБ не вважається.
 */
export function pendingShareChanges(sent, snapshot, me) {
  if (!snapshot) return [];
  const changes = shareChanges(sent?.snapshot, snapshot);
  if (!sent || typeof sent.who !== 'string') return changes;
  const { name, rank } = normalizeShareMe(me);
  if (name === sent.who && rank === (sent.rank ?? '')) return changes;
  // Новий ПІБ: усе поточне ще раз (змінене — з справжнім «було»), плюс зникле.
  const changed = new Map(changes.map(item => [item.what, item]));
  const all = Object.keys(snapshot).map(key => changed.get(key) ?? { what: key, before: snapshot[key], after: snapshot[key] });
  for (const item of changes) if (!(item.what in snapshot)) all.push(item);
  return all.sort((a, b) => a.what.localeCompare(b.what, 'uk'));
}

const OUTCOME_TEXT = Object.freeze({
  'share-no-table': 'командир ще не підключив EasyFLY у колективі',
  'share-no-recipients': 'немає одержувачів',
  'share-no-consent': 'згоди немає',
});

/**
 * Рядок стану для екрана «Налаштування»: kind ('off' | 'no-me' | 'no-name' | 'waiting' |
 * 'needs-password' | 'queued' | 'sent' | 'partial' | 'error') і текст.
 */
export function shareStatus({ desktop, demo = false, hasMe, hasName, pending, result, sentAt, error }) {
  if (!desktop) return { kind: 'off', text: 'Передача в колектив працює лише в настільному застосунку EasyWAR.' };
  if (demo) return { kind: 'off', text: 'Демо-дані нікуди не передаються.' };
  if (!hasMe) return { kind: 'no-me', text: 'Оберіть «Мій позивний» — тоді ваші строки й наліт зможуть іти в колектив.' };
  if (!hasName) return { kind: 'no-name', text: 'Вкажіть ПІБ: за ним командир знайде вас у своїх таблицях.' };
  if (error) return { kind: 'error', text: `Не надіслано: ${error}. Зміни лишаються й підуть пізніше.` };
  if (result?.code === 'needs-password') {
    return { kind: 'needs-password', text: 'Не надіслано: після входу підтвердьте пароль у «Колективах» → «Дані EasyFLY».' };
  }
  if (result?.code === 'nothing' && pending) {
    return { kind: 'off', text: 'Ви не дали згоди жодному колективу: дані нікуди не йдуть.' };
  }
  if (result && !shareDelivered(result) && Array.isArray(result.collectives) && result.collectives.length) {
    const reasons = [...new Set(result.collectives.filter(item => !item.queued).map(item => OUTCOME_TEXT[item.code] || item.code))];
    return { kind: 'partial', text: `Не всім колективам: ${reasons.join(', ')}. Повторю пізніше.` };
  }
  if (shareWaiting(result)) {
    return { kind: 'queued', text: 'У черзі: немає зв’язку з сервером EasyWAR. Відправлю, щойно з’явиться.' };
  }
  if (pending) return { kind: 'waiting', text: 'Є зміни — підуть самі за хвилину.' };
  if (sentAt) return { kind: 'sent', text: `Надіслано ${sentAt}.` };
  return { kind: 'sent', text: 'Змін для передачі немає.' };
}
