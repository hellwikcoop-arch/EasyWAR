// EasyFLY → колектив (2а): зміни даних «я» йдуть самі через ≈ 1 хв після останньої зміни, при
// закритті застосунку й за «Оновити зараз». Надсилає Rust і лише в колективи зі згодою учасника;
// без згоди Rust нічого не запечатує. Останній переданий знімок і ПІБ/звання — у профілі
// (простір імен easyfly), не у файлі .easyfly. Демо-дані не передаються ніколи.
import { formatDate } from './fly-core.js';
import {
  SHARE_DELAY_MS, SHARE_ME_KEY, SHARE_RETRY_MS, SHARE_SENT_KEY, normalizeShareMe, pendingShareChanges, sharePayload,
  shareBackoff, shareDelivered, shareSnapshot, shareStatus, shareWaiting,
} from './share-core.js';

const MAX_CHANGES = 200;
// «РРРР-ММ-ДД» за місцевим часом (toISOString — UTC: після місцевої півночі дав би вчорашній день).
const localDay = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

// Дані профілю — текст (`profile_data_*`); тут JSON-об'єкт або null.
function parseRecord(record) {
  if (typeof record?.value !== 'string') return null;
  try {
    const value = JSON.parse(record.value);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/**
 * Керування передачею для вікна EasyFLY.
 * @param {{ host, getDoc: () => ({data, today, demo, stored}|null), now?: () => Date,
 *   setTimer?: Function, clearTimer?: Function }} options
 */
export function createShareSync({ host, getDoc, now = () => new Date(), setTimer = setTimeout, clearTimer = clearTimeout }) {
  const listeners = new Set();
  const onChange = () => { for (const fn of [...listeners]) fn(); };
  const push = host?.easyflyShare?.push;
  const profile = host?.profile;
  let timer = null;
  let running = null;
  let me = { name: '', rank: '' };
  let sent = null; // { snapshot, at, who, rank }
  let failures = 0; // невдалих заходів поспіль: від них пауза до повтору
  let result = null;
  let error = '';
  let loaded = false;

  const active = () => {
    const doc = getDoc();
    return Boolean(push && profile && doc && doc.stored && !doc.demo) ? doc : null;
  };

  async function load() {
    if (!profile) return;
    try {
      const [meRecord, sentRecord] = await Promise.all([profile.read(SHARE_ME_KEY), profile.read(SHARE_SENT_KEY)]);
      me = normalizeShareMe(parseRecord(meRecord));
      const stored = parseRecord(sentRecord);
      sent = stored?.snapshot && typeof stored.snapshot === 'object' ? stored : null;
    } catch { /* без профілю передача просто чекає */ }
    loaded = true;
    onChange();
  }

  function pendingChanges() {
    const doc = active();
    if (!doc) return [];
    return pendingShareChanges(sent, shareSnapshot(doc.data, doc.today), me).slice(0, MAX_CHANGES);
  }

  function schedule(delay = SHARE_DELAY_MS) {
    if (!active()) return;
    clearTimer(timer);
    timer = setTimer(() => { timer = null; run(false); }, delay);
    onChange();
  }

  async function run(force) {
    if (running) return running;
    const doc = active();
    if (!doc || !loaded) return null;
    const snapshot = shareSnapshot(doc.data, doc.today);
    const changes = pendingShareChanges(sent, snapshot, me).slice(0, MAX_CHANGES);
    const stamp = now();
    // ПІБ і звання на момент відправки: зміна під час заходу піде наступним.
    const author = { ...me };
    const text = sharePayload(author, changes, formatDate(localDay(stamp)));
    if (!text) { onChange(); return null; }
    running = (async () => {
      let retry = false;
      try {
        result = await push(text, force === true);
        error = '';
        if (shareDelivered(result) && !shareWaiting(result)) {
          failures = 0;
          sent = { snapshot, at: stamp.toISOString(), who: author.name, rank: author.rank };
          // Дані вже пішли; невдалий запис знімка лише означає, що наступного разу ті самі
          // значення Rust відсіє сам (`unsent_rows`), тож це не помилка передачі.
          try { await profile.write(SHARE_SENT_KEY, JSON.stringify(sent)); } catch { /* див. вище */ }
        } else if (result?.code === 'too-soon') {
          schedule(SHARE_RETRY_MS);
        } else {
          // Немає згоди, пароля, зв'язку або не всі колективи прийняли: знімок «надіслано» не
          // просуваємо, наступний захід повторить (запечатане в черзі Rust не дублює).
          retry = true;
        }
      } catch (failure) {
        error = String(failure?.message || failure || 'помилка');
        retry = true;
      } finally {
        if (retry) schedule(shareBackoff(failures++));
        running = null;
        onChange();
      }
      return result;
    })();
    return running;
  }

  async function setMe(next) {
    me = normalizeShareMe(next);
    await profile?.write(SHARE_ME_KEY, JSON.stringify(me));
    schedule();
  }

  function status() {
    const doc = active();
    const hasMe = Boolean(doc && shareSnapshot(doc.data, doc.today));
    const at = sent?.at ? new Date(sent.at) : null;
    const sentAt = at && !Number.isNaN(at.getTime())
      ? `${formatDate(localDay(at))} о ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
      : '';
    return shareStatus({
      desktop: Boolean(push), demo: Boolean(getDoc()?.demo), hasMe, hasName: Boolean(me.name), pending: pendingChanges().length > 0, result, sentAt, error,
    });
  }

  return {
    load,
    /** Після кожної зміни даних: таймер ≈ 1 хв. */
    changed: () => schedule(),
    /** «Оновити зараз». */
    pushNow: () => { clearTimer(timer); timer = null; return run(true); },
    /** Закриття вікна: є зміни, що чекають, — надіслати одразу. */
    flush: () => { if (timer) { clearTimer(timer); timer = null; return run(true); } return null; },
    stop: () => { clearTimer(timer); timer = null; },
    get me() { return { ...me }; },
    setMe,
    status,
    get available() { return Boolean(push); },
    /** Підписка екрана на зміну стану; повертає відписку. */
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
