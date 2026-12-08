import { invoke } from '@tauri-apps/api/core';

export function activeProfileLabel(state) {
  const active = state?.profiles?.find(profile => profile.id === state.activeProfileId);
  return active ? `Профіль: ${active.displayName}` : 'Профілі';
}

export function getLocalProfiles(invokeCommand = invoke) {
  return invokeCommand('get_local_profiles');
}

/**
 * Реєстрація: профіль, обов'язковий пароль, посада, фото й обрані модулі створюються
 * одним кроком, а користувач одразу входить у свій профіль. Профілю без пароля
 * застосунок не створює.
 */
export function registerLocalProfile({ displayName, password, position, avatarDataUrl, modules }, invokeCommand = invoke) {
  return invokeCommand('register_local_profile', {
    displayName,
    password,
    position: position || null,
    avatarDataUrl: avatarDataUrl || null,
    modules,
  });
}

export function setLocalProfileModules(profileId, modules, invokeCommand = invoke) {
  return invokeCommand('set_local_profile_modules', { profileId, modules });
}

export function renameLocalProfile(profileId, displayName, invokeCommand = invoke) {
  return invokeCommand('rename_local_profile', { profileId, displayName });
}

export function activateLocalProfile(profileId, invokeCommand = invoke) {
  return invokeCommand('activate_local_profile', { profileId });
}

export function deleteLocalProfile(profileId, invokeCommand = invoke) {
  return invokeCommand('delete_local_profile', { profileId });
}

/**
 * Початок помилки delete_local_profile, коли в профілю є захищена бібліотека «Робочого
 * середовища»: звичайне видалення відмовляє, потрібна окрема дія з криптознищенням бібліотеки.
 */
export const LIBRARY_DELETE_BLOCKED_PREFIX = 'у профілю є захищена бібліотека';

export function isLibraryDeleteBlocked(error) {
  const text = typeof error === 'string' ? error : typeof error?.message === 'string' ? error.message : '';
  return text.trim().toLowerCase().startsWith(LIBRARY_DELETE_BLOCKED_PREFIX);
}

/** Видаляє профіль разом з бібліотекою: ключі знищуються, вміст стирається (не відновити). */
export function deleteLocalProfileWithLibrary(profileId, invokeCommand = invoke) {
  return invokeCommand('delete_local_profile_with_library', { profileId });
}

/** Друге підтвердження видалення з бібліотекою: користувач має вписати назву профілю. */
export function purgeConfirmationMatches(typed, displayName) {
  const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
  return clean(typed) !== '' && clean(typed) === clean(displayName);
}

/**
 * Видалення профілю: спершу звичайне; якщо в профілю є захищена бібліотека — питає
 * `confirmPurge()` (друге підтвердження) і лише тоді видаляє разом з бібліотекою.
 * → стан профілів або null (користувач відмовився від видалення з бібліотекою).
 */
export async function deleteProfileWithLibraryFallback(profileId, { confirmPurge, invokeCommand = invoke }) {
  try {
    return await deleteLocalProfile(profileId, invokeCommand);
  } catch (error) {
    if (!isLibraryDeleteBlocked(error)) throw error;
    if (!(await confirmPurge())) return null;
    return deleteLocalProfileWithLibrary(profileId, invokeCommand);
  }
}

export function getWorkspaceTemplates(invokeCommand = invoke) {
  return invokeCommand('get_workspace_templates');
}

export function setProfileWorkspaceTemplate(profileId, templateKey, invokeCommand = invoke) {
  return invokeCommand('set_profile_workspace_template', { profileId, templateKey });
}

export function createPositionDatabaseTemplate(templateKey, invokeCommand = invoke) {
  return invokeCommand('create_position_database_template', { templateKey });
}

export function workspaceTemplateForProfile(state, profileId) {
  if (!profileId || !Array.isArray(state?.templates)) return null;
  const assignedKey = state?.assignments?.find(
    assignment => assignment.profileId === profileId,
  )?.templateKey;
  const templateKey = assignedKey || state.defaultTemplateKey;
  return state.templates.find(template => template.key === templateKey) || null;
}

export function workspaceTemplateLabel(template) {
  if (!template) return 'Шаблон не вибрано';
  return `${template.roleLabel} — ${template.title}`;
}

export function signInLocalProfile(profileId, password, invokeCommand = invoke) {
  return invokeCommand('activate_local_profile', { profileId, password });
}

/**
 * «Забули пароль?» на екрані входу: код відновлення бібліотеки «Робочого середовища» задає новий
 * пароль профілю `profileId`, розблоковує бібліотеку й входить у профіль (Rust: library_recover;
 * профіль без захищеної бібліотеки — «у профілю немає захищеної бібліотеки»).
 * → { recoveryCode, status }: новий код показується людині один раз.
 */
export function recoverProfileWithCode(profileId, code, newPassword, invokeCommand = invoke) {
  return invokeCommand('library_recover', { code, newPassword, profileId });
}

/** Стан бібліотеки профілю сесії: чи є код відновлення (екран входу пропонує його створити). */
export function getLibraryStatus(invokeCommand = invoke) {
  return invokeCommand('library_status');
}

/**
 * Код відновлення для профілю сесії: без бібліотеки ('create') вона створюється з кодом,
 * бібліотека без коду ('reissue') отримує новий код. Потрібен пароль профілю.
 * → { recoveryCode, status? }: код показується людині один раз.
 */
export function createRecoveryCode(kind, password, invokeCommand = invoke) {
  if (kind === 'create') return invokeCommand('library_create', { password, withRecovery: true });
  if (kind === 'reissue') return invokeCommand('library_reissue_recovery', { password });
  return Promise.reject(new Error(`невідомий вид коду відновлення: ${kind}`));
}

/** «Зберегти у файл»: вікно збереження й текстовий файл із кодом; ім'я файла або `null`, якщо вікно закрили. */
export function saveRecoveryCodeFile(recoveryCode, invokeCommand = invoke) {
  return invokeCommand('save_recovery_code', { recoveryCode });
}

export function getProfileSession(invokeCommand = invoke) {
  return invokeCommand('get_profile_session');
}

export function lockLocalProfile(invokeCommand = invoke) {
  return invokeCommand('lock_local_profile');
}

export function updateLocalProfileDetails(profileId, position, avatarDataUrl, invokeCommand = invoke) {
  return invokeCommand('update_local_profile_details', {
    profileId,
    position,
    avatarDataUrl: avatarDataUrl || null,
  });
}

/** Встановлює або змінює пароль. Зняти пароль не можна: він обов'язковий. */
export function setLocalProfilePassword(profileId, currentPassword, newPassword, invokeCommand = invoke) {
  return invokeCommand('set_local_profile_password', {
    profileId,
    currentPassword: currentPassword || null,
    newPassword: newPassword || null,
  });
}

/**
 * Роди військ і командування, для яких профіль тримає окрему таблицю. ПВК і УДШВ —
 * дашборди командувань: вони відкриваються у власних вікнах над модулями ПС і РВ.
 */
export const PROFILE_BRANCHES = [
  { branch: 'air', short: 'ПС', title: 'Повітряні Сили', table: 'Таблиця Повітряних Сил' },
  { branch: 'army', short: 'АА', title: 'Армійська авіація', table: 'Таблиця армійської авіації' },
  { branch: 'pvk', short: 'ПВК', title: 'Повітряне командування (дашборд ПВК)', table: 'Таблиця ПВК' },
  { branch: 'rocket', short: 'РВ', title: 'Ракетні війська', table: 'Таблиця Ракетних військ' },
  { branch: 'dshv', short: 'УДШВ', title: 'Командування ДШВ (дашборд УДШВ)', table: 'Таблиця УДШВ' },
];

/**
 * Таблиця «НАШІ ВТРАТИ» (журнал власних втрат): окрема для кожної плитки командування.
 * Має власний слот у профілі поряд з основною таблицею плитки й відкривається на вкладці
 * «Наші втрати» дашборда свого командування (`command`) лише для читання.
 */
export const OWN_LOSSES_BRANCHES = [
  { branch: 'pvk_losses', command: 'pvk', ownLosses: true, short: 'ПВК · Наші втрати', title: 'Наші втрати (дашборд ПВК)', table: 'Таблиця «Наші втрати» ПВК' },
  { branch: 'dshv_losses', command: 'dshv', ownLosses: true, short: 'УДШВ · Наші втрати', title: 'Наші втрати (дашборд УДШВ)', table: 'Таблиця «Наші втрати» УДШВ' },
];

/** Усі слоти таблиць профілю: роди військ і «Наші втрати» командувань. */
export const PROFILE_SLOTS = [...PROFILE_BRANCHES, ...OWN_LOSSES_BRANCHES];

/** Слот «Наші втрати» плитки командування `command` (`pvk` | `dshv`). */
export const ownLossesBranch = command => `${command}_losses`;

/** Порожні базові таблиці, з яких можна почати. `branch` — модуль, що їх відкриває. */
export const BASE_TABLES = [
  { key: 'air', branch: 'air', label: 'ПС — базова таблиця' },
  { key: 'army', branch: 'army', label: 'АА — базова таблиця (структура ПС)' },
  { key: 'pvk', branch: 'pvk', label: 'ПС рівня ПВК (ТАБЛ 2-3)' },
  { key: 'rvia', branch: 'rocket', label: 'РВ — базова таблиця' },
];

/** Шлях таблиці профілю для роду військ або null. */
export function profileTablePath(profile, branch) {
  return profile?.tables?.[branch] || null;
}

export function chooseProfileDatabase(profileId, branch, invokeCommand = invoke) {
  return invokeCommand('choose_profile_database', { profileId, branch });
}

export function clearProfileDatabase(profileId, branch, invokeCommand = invoke) {
  return invokeCommand('clear_profile_database', { profileId, branch });
}

/** Зберігає порожню базову таблицю в новий файл і прив'язує її; null — якщо скасовано. */
export function createProfileBaseTable(profileId, table, invokeCommand = invoke) {
  return invokeCommand('create_profile_base_table', { profileId, table });
}

/** Порожня базова таблиця одразу в зашифрованому сховищі профілю (без вікна збереження). */
export function createProfileBaseTableInStore(profileId, table, invokeCommand = invoke) {
  return invokeCommand('create_profile_base_table_in_store', { profileId, table });
}

/** «Перенести у сховище»: прив'язана таблиця з диска стає зашифрованою таблицею сховища; файл на диску лишається. */
export function moveProfileDatabaseToStore(profileId, branch, invokeCommand = invoke) {
  return invokeCommand('move_profile_database_to_store', { profileId, branch });
}

/** Префікс прив'язки таблиці, що лежить у зашифрованому сховищі профілю (`workspace_tables.rs`). */
export const STORE_REF_PREFIX = 'ewstore:';

/** Чи прив'язка вказує на таблицю в зашифрованому сховищі, а не на файл на диску. */
export function isStoreTable(path) {
  return typeof path === 'string' && path.startsWith(STORE_REF_PREFIX);
}

/** Підпис місця таблиці для вікна «Профілі»: шлях на диску або «у зашифрованому сховищі профілю». */
export function databaseLocation(path) {
  if (!path) return '';
  return isStoreTable(path) ? 'У зашифрованому сховищі профілю (Робоче середовище → Файли)' : String(path);
}

/**
 * Reads the profile's table for `branch` as bytes owned by `realm`, the window
 * of the module that will parse them (the branch iframe when called from the
 * launcher). WebKit (macOS) rejects a view over another window's ArrayBuffer in
 * DecompressionStream with "Invalid type should be ArrayBuffer", which broke
 * opening the profile's XLSX, so the bytes are copied into that window's buffer.
 */
export async function readProfileDatabase(profileId, branch, invokeCommand = invoke, realm = globalThis) {
  const received = new Uint8Array(await invokeCommand('read_profile_database', { profileId, branch }));
  const bytes = new realm.Uint8Array(received.byteLength);
  bytes.set(received);
  return bytes;
}

export function writeProfileDatabase(profileId, branch, bytes, invokeCommand = invoke) {
  return invokeCommand('write_profile_database', bytes, {
    headers: { 'x-easywar-profile': profileId, 'x-easywar-branch': branch },
  });
}

/**
 * Таблицю профілю не вдалося відкрити. Файл, якого вже немає за збереженим шляхом
 * (переміщений або видалений), — не помилка модуля: під час автоматичного відкриття
 * дашборд лишається порожнім, а в ньому є кнопка «Остання таблиця профілю» та
 * «Відкрити таблицю». Червоне повідомлення в модулі показуємо лише коли користувач
 * просив відкрити таблицю сам.
 */
export function profileTableOpenFailure(name, error, manual) {
  const text = String(error?.message || error || '');
  const missing = /No such file|os error 2\b|не знайдено|ENOENT|not found/i.test(text);
  const message = missing
    ? `Таблицю профілю «${name}» не знайдено за збереженим шляхом: файл перемістили або видалили. Відкрийте її кнопкою «Відкрити таблицю» або прив’яжіть у профілі заново.`
    : `Не вдалося відкрити таблицю профілю «${name}»: ${text}`;
  const short = missing ? `Таблицю профілю «${name}» не знайдено — відкрийте її заново` : message;
  return { message, short, missing, quiet: missing && !manual };
}

/** Профіль заблоковано, доки в нього не увійшли паролем у цьому запуску. */
export function isProfileLocked(profile, sessionProfileId) {
  return Boolean(profile?.hasPassword) && profile.id !== sessionProfileId;
}

export function databaseFileName(path) {
  if (!path) return '';
  if (isStoreTable(path)) {
    // `ewstore:<32 hex>:<назва>` — назва після ідентифікатора (сама може містити «:»).
    const rest = String(path).slice(STORE_REF_PREFIX.length);
    const colon = rest.indexOf(':');
    return colon > 0 ? rest.slice(colon + 1) : '';
  }
  return String(path).split(/[\\/]/).pop();
}

/**
 * Обгортка у форматі FileSystemFileHandle для модуля роду військ: читає й
 * записує таблицю профілю для `branch` через команди застосунку, тож
 * «Оновити» та запис доповідей працюють прямо з її файлом.
 */
export function profileDatabaseHandle(profileId, branch, name, invokeCommand = invoke, realm = globalThis) {
  return {
    kind: 'file',
    name,
    async getFile() {
      const bytes = await readProfileDatabase(profileId, branch, invokeCommand, realm);
      return new realm.File([bytes], name, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    },
    async createWritable() {
      let data = null;
      return {
        async write(chunk) {
          // The module writes from its own frame; keep the IPC body in this window's realm.
          const view = ArrayBuffer.isView(chunk)
            ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
            : new Uint8Array(await new Blob([chunk]).arrayBuffer());
          data = new Uint8Array(view.byteLength);
          data.set(view);
        },
        async close() {
          if (data) await writeProfileDatabase(profileId, branch, data, invokeCommand);
        },
      };
    },
    async queryPermission() { return 'granted'; },
    async requestPermission() { return 'granted'; },
  };
}
