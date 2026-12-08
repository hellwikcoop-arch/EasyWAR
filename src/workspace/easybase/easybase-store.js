// easyBASE: збереження документа теки (`tables.easybase.<id теки>`) і уподобань інтерфейсу
// (`tables.easybase-ui`, { motion }) у даних профілю (profile-store.js). Формат, читання й перевірки —
// easybase-doc-core.js; тут лише ввід-вивід: відкладений запис (кілька змін поспіль — один запис),
// записи по черзі, ревізія документа зростає з кожним записом. Дані профілю закриті (профіль без
// пароля, сховища немає, читання чи запис відмовили) — розклад живе в пам'яті цього документа (вікна)
// до кінця сеансу, а інтерфейс показує примітку DOC_MSG.locked. Нічого не надсилає в мережу.
// Перевірка — tests/easybase-store.test.mjs (несправжній профіль і таймери).
import { DOC_MSG, UI_KEY, cleanUi, deserialize, docKey, serialize } from './easybase-doc-core.js';

/** Типова затримка запису після останньої зміни, мс. */
export const SAVE_DELAY = 400;

// Пам'ять документа на випадок закритих даних профілю: { документи за id теки, уподобання }.
const MEMORY = { docs: new Map(), ui: null };

/** Лише для тестів: окрема пам'ять замість спільної для документа. */
export function createMemory() {
  return { docs: new Map(), ui: null };
}

/**
 * Сховище документа однієї теки. `profile` — createProfileStore(…); `today` — «рррр-мм-дд» (для
 * типового розкладу); `delay` — затримка запису, мс; `timers` — { setTimeout, clearTimeout } (тести);
 * `onNote(текст)` — дані профілю стали недоступні під час запису.
 * → { load, save, saveNow, flush, dispose, loadUi, saveUi, locked, note, revision }.
 */
export function createEasybaseStore({
  profile, folderId, today, delay = SAVE_DELAY, timers = globalThis, memory = MEMORY, onNote = null,
} = {}) {
  const key = docKey(folderId);
  let locked = !profile?.available;
  let note = locked ? DOC_MSG.locked : null;
  let revision = 0;
  let pending = null;
  let timer = null;
  let chain = Promise.resolve();

  const remember = state => {
    memory.docs.set(folderId, serialize(state, { folderId, revision }));
  };
  const lock = () => {
    const first = !locked;
    locked = true;
    note = DOC_MSG.locked;
    if (first && typeof onNote === 'function') onNote(DOC_MSG.locked);
  };
  const fromMemory = () => {
    const result = deserialize(memory.docs.get(folderId) ?? null, { today });
    revision = result.revision;
    return { ...result, note: DOC_MSG.locked, locked: true };
  };

  async function load() {
    if (locked || !key) {
      if (!key) { locked = true; note = DOC_MSG.locked; }
      return fromMemory();
    }
    let saved;
    try {
      saved = (await profile.read(key))?.value ?? null;
    } catch {
      lock();
      return fromMemory();
    }
    const result = deserialize(saved, { today });
    revision = result.revision;
    note = result.note;
    return { ...result, locked: false };
  }

  function write(state) {
    revision += 1;
    remember(state);
    if (locked) return chain;
    const text = JSON.stringify(serialize(state, { folderId, revision }));
    chain = chain.then(() => profile.write(key, text)).catch(() => lock());
    return chain;
  }

  /** Запам'ятати стан і записати після паузи `delay` (кілька змін поспіль — один запис). */
  function save(state) {
    pending = state;
    if (timer !== null) timers.clearTimeout(timer);
    timer = timers.setTimeout(() => {
      timer = null;
      flush();
    }, delay);
  }

  /** Записати відкладене одразу. → проміс завершення запису. */
  function flush() {
    if (timer !== null) {
      timers.clearTimeout(timer);
      timer = null;
    }
    if (pending === null) return chain;
    const state = pending;
    pending = null;
    return write(state);
  }

  /** Записати стан одразу, без паузи. */
  function saveNow(state) {
    pending = state;
    return flush();
  }

  /** Тека закривається: відкладене записати, таймер зняти. */
  function dispose() {
    return flush();
  }

  /** Уподобання інтерфейсу: { motion: 'auto' | 'off' }. */
  async function loadUi() {
    if (locked || !profile?.available) return cleanUi(memory.ui);
    try {
      return cleanUi((await profile.read(UI_KEY))?.value ?? null);
    } catch {
      lock();
      return cleanUi(memory.ui);
    }
  }

  async function saveUi(ui) {
    const clean = cleanUi(ui);
    memory.ui = clean;
    if (locked || !profile?.available) return clean;
    try {
      await profile.write(UI_KEY, JSON.stringify(clean));
    } catch {
      lock();
    }
    return clean;
  }

  return {
    load, save, saveNow, flush, dispose, loadUi, saveUi,
    get locked() { return locked; },
    get note() { return note; },
    get revision() { return revision; },
  };
}

/**
 * «Прибрати теку»: забути документ теки в даних профілю й у пам'яті. Без відкритого профілю чи з
 * помилкою — тихо (сам перелік тек уже змінено). → true, якщо запис у профілі був.
 */
export async function forgetFolderDocument(profile, folderId, { memory = MEMORY } = {}) {
  memory.docs.delete(folderId);
  const key = docKey(folderId);
  if (!key || !profile?.available) return false;
  try {
    return Boolean(await profile.remove(key));
  } catch {
    return false;
  }
}
