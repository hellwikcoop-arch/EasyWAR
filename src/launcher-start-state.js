// Стан карток стартового екрана — одне джерело для «Колонок» (launcher-columns.js) і панелі
// захоплення (launcher-hud.js). Профіль (EWProfiles.cardShown / tableState) і лічильник «Власного
// модуля» (list_dashboard_modules для активного профілю) складаються в startCardModel. Колонки не
// читають DOM радара й старих карток: лише cards() і subscribe().
import { startCardModel } from './launcher-hud-core.js';

/**
 * Фабрика без побічних ефектів (тести в Node підставляють підробки).
 * profiles() — window.EWProfiles або null; invoke(cmd, args) — виклик ядра або null (браузер).
 */
export function createStartState({ profiles = () => null, invoke = null } = {}) {
  let custom = { known: false, count: 0 };
  let profileId; // активний профіль з останньої ew-profiles-changed: для іншого лічильник ще невідомий
  let seq = 0; // відповідь застарілого читання не перезаписує новішу
  const listeners = new Set();

  function table(slot) {
    const api = profiles();
    if (!api || !slot) return { profileApi: Boolean(api), profileOpen: false, fileName: '' };
    if (typeof api.tableState === 'function') {
      const state = api.tableState(slot);
      return { profileApi: true, profileOpen: Boolean(state?.profileOpen), fileName: state?.fileName || '' };
    }
    const fileName = typeof api.boundName === 'function' ? api.boundName(slot) : '';
    return { profileApi: true, profileOpen: Boolean(fileName), fileName: fileName || '' };
  }

  function shown(id) {
    const api = profiles();
    return typeof api?.cardShown === 'function' ? api.cardShown(id) !== false : true;
  }

  function cards() {
    return startCardModel({ shown, table, custom });
  }

  function notify() {
    for (const listener of [...listeners]) listener();
  }

  /** Інший профіль: лічильник попереднього не показуємо, доки не прочитано свій (ВЛАСН ховається). */
  function profileChanged(nextId = null) {
    if (profileId !== undefined && nextId !== profileId) custom = { known: false, count: 0 };
    profileId = nextId;
    notify();
    return reloadCustom();
  }

  async function reloadCustom() {
    const mine = ++seq;
    if (typeof invoke !== 'function') {
      custom = { known: false, count: 0 };
      notify();
      return;
    }
    let next;
    try {
      const list = await invoke('list_dashboard_modules', { branch: 'custom' });
      next = { known: true, count: Array.isArray(list) ? list.length : 0 };
    } catch {
      next = { known: false, count: 0 };
    }
    if (mine !== seq) return; // поки чекали, профіль змінився: діє новіше читання
    custom = next;
    notify();
  }

  return {
    cards,
    card: id => cards().find(card => card.id === id) || null,
    table,
    custom: () => ({ ...custom }),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    profileChanged,
    reloadCustom,
  };
}

let shared = null;

/**
 * Спільний екземпляр для сторінки: створюється з першим викликом, слухає зміну профілю й
 * повернення на стартовий екран і один раз читає лічильник ВЛАСН.
 */
export function startState() {
  if (shared) return shared;
  const tauri = typeof window.__TAURI_INTERNALS__?.invoke === 'function';
  shared = createStartState({
    profiles: () => window.EWProfiles || null,
    invoke: tauri ? async (cmd, args) => (await import('@tauri-apps/api/core')).invoke(cmd, args) : null,
  });
  window.addEventListener('ew-profiles-changed', (event) => {
    void shared.profileChanged(event?.detail?.activeProfileId ?? null);
  });
  // Таблиці «Власного модуля» створюють і видаляють у самому модулі, а ew-profiles-changed тоді не
  // надходить: лічильник перечитуємо, щойно користувач повертається на стартовий екран
  // (showBranches в index.html знімає data-active-branch з body).
  let shownBranch = document.body.dataset.activeBranch || '';
  new MutationObserver(() => {
    const branch = document.body.dataset.activeBranch || '';
    if (shownBranch && !branch) void shared.reloadCustom();
    shownBranch = branch;
  }).observe(document.body, { attributes: true, attributeFilter: ['data-active-branch'] });
  void shared.reloadCustom();
  return shared;
}
