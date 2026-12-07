// Об'єкт `host`, який оболонка передає застосунку в mount(container, host): мова інтерфейсу,
// відкриття й збереження файлів через EasyWAR, заголовок і позначка незбережених змін.
// У настільному застосунку файли йдуть через Tauri-команди office_* (шляхи лишаються в Rust);
// у браузері без Tauri (vite preview) — через <input type="file"> і завантаження файлу.
// `pendingFile` — документ з бібліотеки, який чекає у вікні редактора (його першим віддає
// office_open_file, без вікна вибору); віддавши його, host ставить позначку в history.state кадру,
// тож після перезавантаження вікна документ уже не вважається очікуваним. Нічого не надсилається
// в мережу. У сховища браузера пише лише `host.profile` без Tauri (перегляд у браузері); у
// настільному застосунку дані профілю зашифровані й лежать у прихованій теці (profile-store.js).
import {
  CONTRACT_VERSION,
  UI_LANGUAGE,
  UI_LOCALE,
  acceptAttribute,
  bytesForInvoke,
  dialogOptions,
  nameWithExtension,
  parsePendingFile,
  toBytes,
} from './workspace-core.js';
import { createProfileStore } from './profile-store.js';

/** Tauri invoke цієї сторінки або батьківських (сторінка застосунку лежить у двох iframe). */
export function findInvoke(win = globalThis.window) {
  for (let current = win, depth = 0; current && depth < 4; depth += 1) {
    try {
      const invoke = current.__TAURI_INTERNALS__?.invoke;
      if (typeof invoke === 'function') return invoke.bind(current.__TAURI_INTERNALS__);
    } catch {
      return null;
    }
    if (current.parent === current) break;
    current = current.parent;
  }
  return null;
}

// Вікно (цей кадр або батьківський), де є Tauri: там і invoke, і реєстр зворотних викликів подій.
function tauriFrame(win) {
  for (let current = win, depth = 0; current && depth < 4; depth += 1) {
    try {
      if (current.__TAURI__?.event?.listen || typeof current.__TAURI_INTERNALS__?.invoke === 'function') return current;
    } catch {
      return null;
    }
    if (current.parent === current) break;
    current = current.parent;
  }
  return null;
}

/**
 * Підписка на подію, яку Rust надсилає вікну (`library-state`, `office-editor-closed`): через
 * `__TAURI__.event.listen`, якщо глобальний API є, інакше напряму командою plugin:event|listen
 * з `transformCallback` того самого кадру, що й findInvoke (подія приходить у верхній кадр).
 * `handler(payload)`. → проміс функції відписки; без Tauri — null.
 */
export async function listenTauriEvent(event, handler, win = globalThis.window) {
  const frame = tauriFrame(win);
  if (!frame) return null;
  const deliver = message => handler(message?.payload);
  const global = frame.__TAURI__?.event?.listen;
  if (typeof global === 'function') return global(event, deliver);
  const internals = frame.__TAURI_INTERNALS__;
  if (typeof internals?.transformCallback !== 'function') return null;
  const eventId = await internals.invoke('plugin:event|listen', {
    event,
    target: { kind: 'Any' },
    handler: internals.transformCallback(deliver),
  });
  return async () => {
    try {
      frame.__TAURI_EVENT_PLUGIN_INTERNALS__?.unregisterListener?.(event, eventId);
    } catch { /* кадр уже закривається */ }
    await internals.invoke('plugin:event|unlisten', { event, eventId });
  };
}

// Кадр (цей або батьківський), де Rust поставив `__EW_PENDING_FILE`; чужого походження не читається.
function pendingFrame(win) {
  for (let current = win, depth = 0; current && depth < 4; depth += 1) {
    try {
      if (current.__EW_PENDING_FILE !== undefined) return current;
    } catch {
      return null;
    }
    if (current.parent === current) break;
    current = current.parent;
  }
  return null;
}

// Ключ позначки в history.state: назва вже відданого очікуваного файлу. `__EW_PENDING_FILE`
// лишається тим самим після перезавантаження вікна, а Rust віддає документ лише раз; запис історії
// переживає перезавантаження, тож підказка й автовідкриття EasyGreen після нього вже не з'являються.
const PENDING_TAKEN_KEY = 'ewPendingTaken';

/**
 * Очікуваний файл з бібліотеки (`window.__EW_PENDING_FILE`, його ставить Rust лише у верхньому
 * кадрі вікна редактора) на цій сторінці або в батьківських — як findInvoke; чужого походження
 * кадр не читається. Уже відданий файл (позначка markPendingTaken) не повертається. → { name } або null.
 */
export function findPendingFile(win = globalThis.window) {
  const frame = pendingFrame(win);
  const pending = frame ? parsePendingFile(frame.__EW_PENDING_FILE) : null;
  if (!pending) return null;
  try {
    if (frame.history?.state?.[PENDING_TAKEN_KEY] === pending.name) return null;
  } catch { /* історія недоступна — файл вважається очікуваним */ }
  return pending;
}

/** Позначає очікуваний файл `name` відданим (history.state кадру з `__EW_PENDING_FILE`). → true, якщо вдалося. */
export function markPendingTaken(name, win = globalThis.window) {
  const frame = pendingFrame(win);
  if (!frame || typeof name !== 'string' || !name) return false;
  try {
    const state = frame.history.state;
    const base = state && typeof state === 'object' && !Array.isArray(state) ? state : {};
    frame.history.replaceState({ ...base, [PENDING_TAKEN_KEY]: name }, '');
    return true;
  } catch {
    return false;
  }
}

/**
 * Створює host для застосунку. `invoke` — Tauri invoke або null; `browser` — запасні
 * функції без Tauri ({ pickFile(accept) → File|null, download(name, bytes) }); `onState` —
 * виклик при зміні заголовка чи позначки змін ({ title, dirty }); `rootUrl` — адреса кореня
 * збірки (там лежать і статичні файли з src/public), від неї рахує `host.resolve(path)`;
 * `pendingFile` — файл з бібліотеки, який віддасть перший openFile (типово шукається від
 * поточного вікна, як invoke; лише в настільному застосунку, без Tauri його немає);
 * `onPendingTaken(name)` — виклик, коли office_open_file віддав саме його (типово markPendingTaken);
 * `profileStorage` — сховище-подібний (Storage) об'єкт для `host.profile` лише без Tauri (перегляд у
 * браузері): у настільному застосунку дані профілю ходять командами profile_data_* і зашифровані.
 */
export function createHost({
  appEntry, invoke = null, browser = null, onState = () => {}, rootUrl = '', pendingFile = findPendingFile(), onPendingTaken = markPendingTaken,
  profileStorage = null,
}) {
  const state = { title: '', dirty: false };
  const pending = invoke ? parsePendingFile(pendingFile) : null;
  let pendingTaken = false;
  const browserFiles = new Map();
  let nextBrowserHandle = 0;
  const publish = () => onState({ ...state });

  async function openFile(options = {}) {
    const dialog = dialogOptions(appEntry, options);
    if (invoke) {
      const opened = await invoke('office_open_file', { options: dialog });
      if (!opened) return null;
      if (pending && !pendingTaken && parsePendingFile(opened.name)?.name === pending.name) {
        pendingTaken = true;
        try { onPendingTaken(pending.name); } catch { /* позначка необов'язкова */ }
      }
      return { handle: opened.handle, name: opened.name, bytes: Uint8Array.from(opened.bytes) };
    }
    const file = await browser?.pickFile(acceptAttribute(dialog.extensions));
    if (!file) return null;
    const handle = `b${++nextBrowserHandle}`;
    browserFiles.set(handle, { name: file.name, extensions: dialog.extensions });
    return { handle, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  }

  async function saveFile({ handle, bytes } = {}) {
    if (!handle) throw new Error('Немає відкритого файлу: скористайтеся saveFileAs.');
    if (invoke) return invoke('office_save_file', { handle, bytes: bytesForInvoke(bytes) });
    const known = browserFiles.get(handle);
    if (!known) throw new Error('Файл більше не відкритий; збережіть його через «Зберегти як…».');
    bytesForInvoke(bytes);
    browser?.download(known.name, toBytes(bytes));
    return { handle, name: known.name };
  }

  async function saveFileAs({ bytes, ...options } = {}) {
    const dialog = dialogOptions(appEntry, options);
    if (invoke) return invoke('office_save_file_as', { bytes: bytesForInvoke(bytes), options: dialog });
    bytesForInvoke(bytes);
    const name = nameWithExtension(dialog.suggestedName || appEntry.title, dialog.extensions);
    browser?.download(name, toBytes(bytes));
    const handle = `b${++nextBrowserHandle}`;
    browserFiles.set(handle, { name, extensions: dialog.extensions });
    return { handle, name };
  }

  async function closeFile(handle) {
    if (!handle) return;
    if (invoke) await invoke('office_close_file', { handle });
    browserFiles.delete(handle);
  }

  // Захищені колективи (E8, C3b): лише для застосунку «Колективи» й лише в настільному
  // застосунку — команди collective_* дозволені вікну редактора. Пароль профілю йде в Rust
  // і ніде в JS не зберігається; назад приходять відбитки, назви й лічильники.
  // Дані профілю: зашифровані записи в прихованій теці застосунку; вікно редактора бачить лише
  // простір імен свого застосунку (Rust). Див. profile-store.js.
  const profile = createProfileStore({ invoke, storage: invoke ? null : profileStorage });

  // Дві картки одного екрана: «Колективи (WAN)» і «Колективи (LAN)» (лише локальна мережа).
  const collectivesMode = appEntry.id === 'collectives-lan' ? 'lan' : appEntry.id === 'collectives' ? 'wan' : null;
  const collectives = invoke && collectivesMode
    ? Object.freeze({
      status: () => invoke('collective_status'),
      createIdentity: password => invoke('collective_create_identity', { password: String(password ?? '') }),
      // Ім'я в колективі вказує сам учасник; воно йде в журнал складу під його підписом.
      create: (password, name, memberName) => invoke('collective_create', {
        password: String(password ?? ''), name: String(name ?? ''), memberName: String(memberName ?? ''),
      }),
      // Обмін (C3b, другий зріз): тексти запрошень і ключів люди пересилають самі,
      // «Підготувати» лишає намір у Rust, «Доповісти» підтверджує його паролем (SEC-003);
      // прапорця «переглянуто» з JS немає. Конверт іде лише в локальну чергу.
      detail: collective => invoke('collective_detail', { collective: String(collective ?? '') }),
      // `columns: null` залишає стовпці таблиці як є.
      setTable: ({ collective, table = null, title, cls, purpose, columns = null }) => invoke('collective_table_set', {
        collective: String(collective ?? ''), table: table == null ? null : String(table),
        title: String(title ?? ''), class: String(cls ?? ''), purpose: String(purpose ?? ''),
        columns: Array.isArray(columns) ? columns.map(String) : null,
      }),
      // «Оновити таблицю»: Rust відкриває збережені пакети змін паролем і перевіряє кожен.
      // `refresh: true` — лише саме натискання «Оновити таблицю» без пакета: тоді Rust один раз
      // перевіряє вбудований сервер EasyWAR; перезбирання після інших дій — `false`.
      tableRead: (password, collective, table, refresh = false) => invoke('collective_table_read', {
        password: String(password ?? ''), collective: String(collective ?? ''), table: String(table ?? ''),
        refresh: refresh === true,
      }),
      // Пакет оновлення `EWSYNC1.`: текст люди передають самі, мережі немає.
      syncExport: (password, collective) => invoke('collective_sync_export', {
        password: String(password ?? ''), collective: String(collective ?? ''),
      }),
      syncImport: (password, text) => invoke('collective_sync_import', {
        password: String(password ?? ''), text: String(text ?? ''),
      }),
      inviteCreate: (password, collective, hours) => invoke('collective_invite_create', {
        password: String(password ?? ''), collective: String(collective ?? ''), hours: Number(hours),
      }),
      joinRequest: (password, invitation, memberName) => invoke('collective_join_request', {
        password: String(password ?? ''), invitation: String(invitation ?? ''), memberName: String(memberName ?? ''),
      }),
      inviteAdmit: (password, collective, request) => invoke('collective_invite_admit', {
        password: String(password ?? ''), collective: String(collective ?? ''), request: String(request ?? ''),
      }),
      joinAccept: (password, keys) => invoke('collective_join_accept', {
        password: String(password ?? ''), keys: String(keys ?? ''),
      }),
      reportPrepare: ({ collective, table, transport, explicitWan, operation }) => invoke('collective_report_prepare', {
        collective: String(collective ?? ''), table: String(table ?? ''),
        transport: String(transport ?? ''), explicitWan: explicitWan === true,
        operation: String(operation ?? ''),
      }),
      reportConfirm: (password, intent) => invoke('collective_report_confirm', {
        password: String(password ?? ''), intent: String(intent ?? ''),
      }),
      // Ретранслятор колективу (Cloudflare, лише зашифровані конверти). «Перевірити» лише питає
      // вузол про ключ; закріплює його «Підключити» за відбитком, який засновник звірив.
      relayProbe: url => invoke('collective_relay_probe', { url: String(url ?? '') }),
      relayConnect: (collective, url, nodeFingerprint) => invoke('collective_relay_connect', {
        collective: String(collective ?? ''), url: String(url ?? ''), nodeFingerprint: String(nodeFingerprint ?? ''),
      }),
      relayShare: collective => invoke('collective_relay_share', { collective: String(collective ?? '') }),
      relayJoin: (collective, text) => invoke('collective_relay_join', {
        collective: String(collective ?? ''), text: String(text ?? ''),
      }),
      relayDisable: collective => invoke('collective_relay_disable', { collective: String(collective ?? '') }),
      relayStatus: collective => invoke('collective_relay_status', { collective: String(collective ?? '') }),
      // Обмін у локальній мережі: Rust сам знаходить учасників поруч; JS лише показує стан.
      lanStatus: collective => invoke('collective_lan_status', { collective: String(collective ?? '') }),
      // Вступ за 6-значним кодом (поруч, а в картці WAN — і через сервер EasyWAR): код створює
      // й перевіряє Rust, JS його лише показує, передає введене й рішення «Впустити?».
      pairStart: (password, collective) => invoke('collective_pair_start', {
        password: String(password ?? ''), collective: String(collective ?? ''),
      }),
      pairStatus: () => invoke('collective_pair_status'),
      pairDecide: allow => invoke('collective_pair_decide', { allow: allow === true }),
      pairCancel: () => invoke('collective_pair_cancel'),
      pairJoin: (password, code, memberName) => invoke('collective_pair_join', {
        password: String(password ?? ''), code: String(code ?? ''), memberName: String(memberName ?? ''),
      }),
      // Адреси локальної мережі: стандартні межі й перевірку додаткових діапазонів тримає Rust.
      lanRanges: () => invoke('collective_lan_ranges'),
      lanRangesSave: (password, ranges) => invoke('collective_lan_ranges_save', {
        password: String(password ?? ''),
        ranges: (Array.isArray(ranges) ? ranges : []).map(range => String(range ?? '')).slice(0, 64),
      }),
      relaySync: (password, collective) => invoke('collective_relay_sync', {
        password: String(password ?? ''), collective: String(collective ?? ''),
      }),
      // Вбудований сервер EasyWAR: адресу й відбиток вузла задає лише Rust, JS їх не передає.
      // Перемикач «Обмін через сервер EasyWAR» (засновник або учасник, що вмикає знову).
      // Автоперевірку для учасника Rust робить сам: після вступу, у пакеті оновлення й у
      // `tableRead(..., refresh = true)`; результат видно в `relayStatus` (`origin`).
      relayEnableBuiltin: (password, collective) => invoke('collective_relay_enable_builtin', {
        password: String(password ?? ''), collective: String(collective ?? ''),
      }),
      // Дані EasyFLY (2а): згода учасника в цьому колективі. «Так» — з паролем профілю: Rust
      // тримає його лише в пам'яті до виходу з профілю, щоб зміни EasyFLY йшли самі.
      shareState: collective => invoke('collective_share_state', { collective: String(collective ?? '') }),
      shareConsentSet: (collective, granted, password = null) => invoke('collective_share_consent_set', {
        collective: String(collective ?? ''), granted: granted === true,
        password: password == null ? null : String(password),
      }),
      // Засновник: учасники з позначкою «Отримує дані колективу» (повний список, засновник — завжди).
      shareRecipientsSet: (password, collective, members) => invoke('collective_share_recipients_set', {
        collective: String(collective ?? ''), members: Array.isArray(members) ? members.map(String) : [],
        password: String(password ?? ''),
      }),
      shareRecipientsRefresh: (password, collective) => invoke('collective_share_recipients_refresh', {
        collective: String(collective ?? ''), password: String(password ?? ''),
      }),
    })
    : null;

  // EasyFLY → колектив (2а): вікно EasyFLY лише передає зміни даних «я»; кому — вирішує Rust за
  // згодою учасника й одержувачами засновника. Пароль тут не передається ніколи.
  const easyflyShare = invoke && appEntry.id === 'easyfly'
    ? Object.freeze({
      push: (changes, force = false) => invoke('collective_share_push', { changes: String(changes ?? ''), force: force === true }),
    })
    : null;

  // Сервер файлового середовища: лише якщо користувач сам увів адресу. Жетон іде в Rust
  // заголовком, у спільний знімок колективу не потрапляє.
  const workspaceSync = invoke && collectivesMode === 'wan'
    ? Object.freeze({
      call: (url, operation, token, body) => invoke('collective_workspace_call', {
        url: String(url ?? ''),
        operation: String(operation ?? ''),
        token: token ? String(token) : null,
        body: body && typeof body === 'object' ? body : null,
      }),
    })
    : null;

  return Object.freeze({
    contract: CONTRACT_VERSION,
    appId: appEntry.id,
    language: UI_LANGUAGE,
    locale: UI_LOCALE,
    desktop: Boolean(invoke),
    rootUrl,
    pendingFile: pending,
    resolve: path => new URL(String(path).replace(/^\/+/, ''), rootUrl).href,
    openFile,
    saveFile,
    saveFileAs,
    closeFile,
    collectives,
    easyflyShare,
    workspaceSync,
    profile,
    setTitle(title) {
      state.title = String(title ?? '');
      publish();
    },
    setDirty(dirty) {
      state.dirty = Boolean(dirty);
      publish();
    },
  });
}

/** Запасні функції браузера без Tauri для документа `doc`. */
export function browserFallback(doc) {
  return {
    pickFile(accept) {
      return new Promise(resolve => {
        const input = doc.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.hidden = true;
        input.addEventListener('change', () => { resolve(input.files?.[0] || null); input.remove(); }, { once: true });
        input.addEventListener('cancel', () => { resolve(null); input.remove(); }, { once: true });
        doc.body.append(input);
        input.click();
      });
    },
    download(name, bytes) {
      const url = URL.createObjectURL(new Blob([bytes]));
      const link = doc.createElement('a');
      link.href = url;
      link.download = name;
      link.hidden = true;
      doc.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}
