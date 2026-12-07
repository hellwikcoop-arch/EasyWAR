// Ізоляція редакторів «Офісу» (F-01, T-Office-06): конфігурація дозволів Tauri.
// Перевіряє на рівні файлів, що
// 1) кожна власна команда з generate_handler! є в AppManifest::commands (build.rs), інакше Tauri
//    дозволяє її будь-якому вікну;
// 2) вікно редактора має лише дозволи office_* і нічого з core чи плагінів;
// 3) жодна інша capability не застосовується до вікна редактора (об'єднання дозволів);
// 4) головне вікно не має файлових команд редактора, але має всі інші власні команди;
// 5) Rust перевіряє мітку вікна в кожній команді office_*;
// 6) команди захищеної бібліотеки (library_*, видалення профілю з бібліотекою) дозволені
//    лише головному вікну: редактор отримує документ бібліотеки тільки через office_open_file.
// 7) команди «Таблиць» (excel_forms/commands.rs) дозволені лише головному вікну, і кожна першою
//    дією перевіряє мітку вікна.
// Поведінку справжнього webview цей тест не доводить: див. docs/WORKSPACE.md, «Ізоляція».
import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import { WORKSPACE_APPS, opensInEditorWindow } from '../src/workspace/workspace-core.js';

const root = new URL('../', import.meta.url);
const read = path => readFile(new URL(path, root), 'utf8');
const EDITOR_LABEL = 'office-editor';
const EDITOR_COMMANDS = ['office_open_file', 'office_save_file', 'office_save_file_as', 'office_close_file', 'office_editor_close',
  'collective_status', 'collective_create_identity', 'collective_create',
  'collective_detail', 'collective_table_set', 'collective_invite_create', 'collective_join_request',
  'collective_invite_admit', 'collective_join_accept', 'collective_report_prepare', 'collective_report_confirm',
  'collective_table_read', 'collective_sync_export', 'collective_sync_import',
  'collective_relay_probe', 'collective_relay_connect', 'collective_relay_share', 'collective_relay_join',
  'collective_relay_disable', 'collective_relay_status', 'collective_lan_status', 'collective_lan_ranges',
  'collective_lan_ranges_save', 'collective_pair_start', 'collective_pair_status', 'collective_pair_decide', 'collective_pair_cancel',
  'collective_pair_join', 'collective_relay_sync',
  'collective_relay_enable_builtin', 'collective_share_state', 'collective_share_consent_set',
  'collective_share_recipients_set', 'collective_share_recipients_refresh', 'collective_share_push',
  'collective_workspace_call'];
// Команди, що ходять на сервер: дозволені лише картці «Колективи (WAN)».
const WAN_ONLY = ['collective_workspace_call', 'collective_relay_probe', 'collective_relay_connect', 'collective_relay_share',
  'collective_relay_join', 'collective_relay_sync', 'collective_relay_enable_builtin'];
// Команди, які, крім «Колективів», відкриває й вікно EasyFLY (згода й автоматична передача даних пілота).
const SHARED_WITH_EASYFLY = ['collective_share_state', 'collective_share_push'];
// Дані профілю: вікно редактора бачить лише простір імен свого застосунку (Rust: profile_data_window_allows).
const PROFILE_EDITOR_COMMANDS = ['profile_data_get', 'profile_data_set', 'profile_data_remove', 'profile_data_list'];
const EDITOR_GRANTED = [...EDITOR_COMMANDS, ...PROFILE_EDITOR_COMMANDS];
const LIBRARY_COMMANDS = [
  'library_status', 'library_create', 'library_unlock', 'library_lock', 'library_list',
  'library_versions', 'library_import', 'library_rename', 'library_set_hidden', 'library_set_current',
  'library_export_copy', 'library_export_archive', 'library_open_in_editor', 'library_read_version',
  'library_search', 'library_source_data', 'library_save_generated', 'library_link_statuses',
  'library_unlink', 'library_recover', 'library_reissue_recovery', 'delete_local_profile_with_library',
];
const permission = command => `allow-${command.replaceAll('_', '-')}`;

async function handlerCommands() {
  const lib = await read('src-tauri/src/lib.rs');
  const block = lib.match(/generate_handler!\[([\s\S]*?)\]\)/);
  assert.ok(block, 'generate_handler! у lib.rs');
  return block[1].split(',').map(name => name.trim()).filter(Boolean);
}

async function manifestCommands() {
  const build = await read('src-tauri/build.rs');
  assert.match(build, /AppManifest::new\(\)\.commands\(COMMANDS\)/);
  const block = build.match(/const COMMANDS: &\[&str\] = &\[([\s\S]*?)\];/);
  assert.ok(block, 'COMMANDS у build.rs');
  return [...block[1].matchAll(/"([a-z0-9_]+)"/g)].map(match => match[1]);
}

async function capabilities() {
  const dir = new URL('src-tauri/capabilities/', root);
  const files = (await readdir(dir)).filter(name => name.endsWith('.json'));
  return Promise.all(files.map(async name => ({ name, ...JSON.parse(await readFile(new URL(name, dir), 'utf8')) })));
}

// Збіг мітки з шаблоном вікна Tauri (`*` — будь-які символи).
const matches = (pattern, label) => new RegExp(`^${pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`).test(label);

test('усі власні команди зареєстровано в дозволах Tauri (AppManifest::commands)', async () => {
  const handler = await handlerCommands();
  const manifest = await manifestCommands();
  assert.equal(new Set(handler).size, handler.length, 'команди без повторів');
  assert.deepEqual([...manifest].sort(), [...handler].sort());
  for (const command of EDITOR_GRANTED) assert.ok(handler.includes(command), command);
  assert.ok(handler.includes('profile_data_status'));
});

test('вікно редактора має лише дозволи office_*, без core і плагінів', async () => {
  const caps = await capabilities();
  const editor = caps.filter(cap => (cap.windows ?? []).some(pattern => matches(pattern, EDITOR_LABEL))
    || (cap.webviews ?? []).some(pattern => matches(pattern, EDITOR_LABEL)));
  assert.deepEqual(editor.map(cap => cap.name), ['office-editor.json'], 'до вікна редактора застосовується лише одна capability');
  const [cap] = editor;
  assert.deepEqual(cap.windows, [EDITOR_LABEL]);
  assert.equal(cap.webviews, undefined);
  assert.equal(cap.remote, undefined, 'жодних віддалених адрес');
  assert.deepEqual([...cap.permissions].sort(), EDITOR_GRANTED.map(permission).sort());
});

test('головне вікно має всі власні команди, крім файлових команд редактора', async () => {
  const handler = await handlerCommands();
  const caps = await capabilities();
  const main = caps.filter(cap => (cap.windows ?? []).some(pattern => matches(pattern, 'main')) || cap.webviews);
  assert.deepEqual(main.map(cap => cap.name), ['default.json']);
  const granted = new Set(main[0].permissions.filter(item => typeof item === 'string'));
  for (const command of handler) {
    assert.equal(granted.has(permission(command)), !EDITOR_COMMANDS.includes(command), command);
    // profile_data_* потрібні і головному вікну, і редактору; решта office_* — лише редактору.
  }
  const plugins = [...granted].filter(item => item.includes(':') && !item.startsWith('core:'));
  assert.deepEqual(plugins, [], 'дозволів плагінів (dialog, sql, updater) з JavaScript немає, як і раніше');
});

test('жодна capability не застосовується до всіх вікон і не дає віддаленим адресам доступу', async () => {
  for (const cap of await capabilities()) {
    for (const pattern of [...(cap.windows ?? []), ...(cap.webviews ?? [])]) {
      assert.ok(!pattern.includes('*'), `${cap.name}: шаблон «${pattern}»`);
    }
    assert.equal(cap.remote, undefined, cap.name);
    assert.equal(cap.platforms, undefined, `${cap.name}: однаково на всіх платформах`);
  }
});

test('команди редактора перевіряють мітку Tauri, а колективів — також активний застосунок', async () => {
  const lib = await read('src-tauri/src/lib.rs');
  for (const command of EDITOR_COMMANDS) {
    const body = lib.slice(lib.indexOf(`fn ${command}(`)).split('\n#[tauri::command]')[0];
    if (SHARED_WITH_EASYFLY.includes(command)) {
      // Згоду бачать і «Колективи», і EasyFLY; надсилає зміни лише EasyFLY (ensure_editor_app).
      assert.match(body, /ensure_editor_app\(\s*webview\.label\(\),\s*&handles,\s*&\[("collectives", "collectives-lan", )?"easyfly"\],?\s*\)/, command);
    } else if (WAN_ONLY.includes(command)) {
      // Команди, що ходять на сервер: лише картка «Колективи (WAN)», з картки LAN — відмова.
      assert.match(body, /office_files::ensure_collectives_wan\(webview\.label\(\), &handles\)/, command);
    } else if (command.startsWith('collective_')) {
      assert.match(body, /office_files::ensure_collectives_editor\(webview\.label\(\), &handles\)/, command);
    } else {
      assert.match(body, /office_files::ensure_editor_window\((webview|window)\.label\(\)\)/, command);
    }
  }
  const open = lib.slice(lib.indexOf('fn workspace_open_editor(')).split('\n#[tauri::command]')[0];
  assert.match(open, /window\.label\(\) != desktop_shell::MAIN_WINDOW_LABEL/);
  assert.match(open, /office_files::editor_app\(&app_id\)/);
  // Команди даних профілю не вимагають вікна редактора, а звужують доступ ключем: головне вікно бачить усе,
  // редактор — лише простір імен застосунку, який у ньому відкрито; профіль береться з сесії, не з аргументів.
  for (const command of PROFILE_EDITOR_COMMANDS) {
    const body = lib.slice(lib.indexOf(`fn ${command}(`)).split('\n#[tauri::command]')[0];
    assert.match(body, /profile_data_keys\(&window, &handles, &session, &data, &(key|prefix)\)/, command);
    assert.doesNotMatch(body, /profile_id: String/, `${command}: профіль не передається з вікна`);
  }
  const status = lib.slice(lib.indexOf('fn profile_data_status(')).split('\n#[tauri::command]')[0];
  assert.match(status, /window\.label\(\) != desktop_shell::MAIN_WINDOW_LABEL/);
  const appGuard = lib.slice(lib.indexOf('fn ensure_editor_app(')).split('\n}\n')[0];
  assert.match(appGuard, /office_files::ensure_editor_window\(label\)/);
  assert.match(appGuard, /Some\(app\) if apps\.contains\(&app\) => Ok\(\(\)\)/);
  const files = await read('src-tauri/src/office_files.rs');
  assert.match(files, /pub const EDITOR_WINDOW_LABEL: &str = "office-editor";/);
  assert.match(files, /pub fn ensure_collectives_editor\(/);
  assert.match(files, /ensure_editor_window\(label\)\?/);
  assert.match(files, /Some\(COLLECTIVES_APP \| COLLECTIVES_LAN_APP\) => Ok\(\(\)\)/);
  assert.match(files, /pub fn ensure_collectives_wan\(/);
  assert.match(files, /Some\(COLLECTIVES_LAN_APP\) => Err\(OfficeFileError::LanOnly\)/);
  // Автоперевірка сервера й «Доповісти» не через LAN з картки LAN не виконуються.
  // Три наявні місця й вступ за кодом (після нього сервер теж не вмикається з картки LAN).
  assert.equal((lib.match(/!office_files::collectives_lan_only\(&handles\)/g) || []).length, 4);
  assert.match(lib, /collectives_lan_only\(&handles\) && transport != "lan"/);
});

test('оболонка відкриває застосунок в окремому вікні, а не в iframe головного вікна', async () => {
  const shell = await read('src/workspace/workspace.js');
  assert.match(shell, /shellMode\(window\.__EW_EDITOR_APP, Boolean\(invoke\)\)/);
  assert.match(shell, /invoke\('workspace_open_editor', \{ appId: id \}\)/);
  assert.match(shell, /invoke\('office_editor_close'\)/);
  const desktop = await read('src-tauri/src/desktop_shell.rs');
  assert.match(desktop, /WebviewUrl::App\("workspace\/index\.html"\.into\(\)\)/);
  assert.match(desktop, /initialization_script\(editor_init_script\(app_id, pending\)\)/);
  const files = await read('src-tauri/src/office_files.rs');
  // Назва документа бібліотеки — JSON-рядок у властивості лише для читання.
  assert.match(files, /serde_json::to_string\(&pending\)/);
  assert.match(files, /'__EW_PENDING_FILE', \{\{ value: \{pending\}, writable: false, configurable: false \}\}/);
});

test('команди захищеної бібліотеки дозволені лише головному вікну', async () => {
  const handler = await handlerCommands();
  const manifest = await manifestCommands();
  assert.deepEqual(
    handler.filter(command => command.startsWith('library_') || command.includes('with_library')).sort(),
    [...LIBRARY_COMMANDS].sort(),
  );
  const caps = await capabilities();
  for (const command of LIBRARY_COMMANDS) {
    assert.ok(manifest.includes(command), `${command} у build.rs`);
    const granting = caps.filter(cap => (cap.permissions ?? []).includes(permission(command))).map(cap => cap.name);
    assert.deepEqual(granting, ['default.json'], command);
  }
  const main = caps.find(cap => cap.name === 'default.json');
  assert.deepEqual(main.windows, ['main']);
  assert.equal(main.webviews, undefined);
  const editor = caps.find(cap => cap.name === 'office-editor.json');
  assert.deepEqual(editor.permissions.filter(item => /library/.test(item)), []);
  for (const command of LIBRARY_COMMANDS) assert.ok(!EDITOR_COMMANDS.includes(command), command);
  // Документ бібліотеки відкривається в редакторі лише з головного вікна.
  const lib = await read('src-tauri/src/lib.rs');
  const open = lib.slice(lib.indexOf('fn library_open_in_editor(')).split('\n#[tauri::command]')[0];
  assert.match(open, /window\.label\(\) != desktop_shell::MAIN_WINDOW_LABEL/);
});

test('команди «Таблиць» (excel_forms) дозволені лише головному вікну й перевіряють мітку в Rust', async () => {
  const source = await read('src-tauri/src/excel_forms/commands.rs');
  assert.match(source, /fn main_window_label\(label: &str\)[\s\S]*?label == desktop_shell::MAIN_WINDOW_LABEL/);
  const commands = source.split('#[tauri::command]').slice(1);
  const names = commands.map(chunk => chunk.match(/pub(?:\(crate\))? async fn ([a-z0-9_]+)\(/)?.[1]);
  assert.ok(names.length >= 15 && names.every(Boolean), 'кожна команда знайдена за назвою');
  for (const name of ['excel_form_folder_journal', 'excel_form_check_extras']) assert.ok(names.includes(name), name);
  for (const [index, chunk] of commands.entries()) {
    const body = chunk.slice(chunk.indexOf('{'));
    const firstStatement = body.slice(1).trim().split('\n')[0];
    assert.equal(firstStatement, 'main_window(&window)?;', `${names[index]}: перша дія — перевірка вікна`);
  }
  const handler = await handlerCommands();
  const manifest = await manifestCommands();
  const caps = await capabilities();
  for (const name of names) {
    assert.ok(handler.includes(name), `${name} у generate_handler!`);
    assert.ok(manifest.includes(name), `${name} у build.rs`);
    assert.ok(!EDITOR_GRANTED.includes(name), `${name} не для редактора`);
    const granting = caps.filter(cap => (cap.permissions ?? []).includes(permission(name))).map(cap => cap.name);
    assert.deepEqual(granting, ['default.json'], name);
  }
});

test('вікно редактора відкриває всі підключені застосунки модуля, і лише їх', async () => {
  const files = await read('src-tauri/src/office_files.rs');
  const list = files.match(/pub const EDITOR_APPS: \[&str; (\d+)\] = \[([^\]]*)\];/);
  assert.ok(list, 'EDITOR_APPS в office_files.rs');
  const allowed = [...list[2].matchAll(/"([a-z0-9-]+)"/g)].map(match => match[1]);
  assert.equal(Number(list[1]), allowed.length, 'довжина масиву збігається зі списком');
  const connected = [];
  // easyBASE (команди таблиць) і застосунки без файлів («Обстановка») лишаються в головному вікні й у вікно
  // редактора не потрапляють — те саме правило, що й в оболонці (opensInEditorWindow).
  // Явний перелік застосунків головного вікна: якщо opensInEditorWindow помилково виключить застосунок
  // «Офісу», тест це помітить (зауваження C3 до PR #196).
  const MAIN_WINDOW_APPS = ['easybase', 'weather', 'sun', 'delta'];
  for (const entry of WORKSPACE_APPS) assert.equal(opensInEditorWindow(entry.id), !MAIN_WINDOW_APPS.includes(entry.id), `${entry.id}: вікно`);
  for (const app of WORKSPACE_APPS.filter(entry => !MAIN_WINDOW_APPS.includes(entry.id))) {
    const present = await access(new URL(`src/workspace/${app.id}/app.js`, root)).then(() => true, () => false);
    if (present) connected.push(app.id);
  }
  // Підключений застосунок, якого немає в списку, у настільному застосунку не відкриється
  // («Не вдалося відкрити»): office_* не працюють поза вікном редактора.
  assert.deepEqual([...allowed].sort(), connected.sort(), 'EDITOR_APPS (Rust) і підключені застосунки WORKSPACE_APPS (JS)');
});

test('SEC-003: «Доповісти» не приймає з вікна ні прапорця «переглянуто», ні операції, ні маршруту', async () => {
  const lib = await read('src-tauri/src/lib.rs');
  const confirm = lib.match(/async fn collective_report_confirm\(([\s\S]*?)\) ->/);
  assert.ok(confirm, 'команда collective_report_confirm');
  for (const name of ['reviewed', 'operation', 'transport', 'table', 'explicit_wan', 'collective:'])
    assert.doesNotMatch(confirm[1], new RegExp(`\\b${name}`), name);
  assert.doesNotMatch(lib, /async fn collective_report\(/, 'однокрокової команди немає');
  const sync = await read('src-tauri/src/collective_sync.rs');
  // Rust виводить прапорець із політики відправки: «Доповісти» (ReviewEachReport) — переглянуто людиною;
  // автоматична передача EasyFLY після згоди (AutoAfterLocalApproval) — ні. Вікно його не передає.
  assert.match(sync, /reviewed_by_human: plan\.policy == OutboundPolicy::ReviewEachReport,/, 'підтвердження ставить Rust');
  assert.doesNotMatch(sync, /reviewed_by_human: reviewed/);
});
