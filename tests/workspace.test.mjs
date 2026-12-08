// Модуль «Робоче середовище» (src/workspace): реєстр застосунків «Офісу», контракт
// підключення mount(container, host), host з відкриттям/збереженням через Tauri або браузер,
// підключення в лаунчері й у збірці. Лише синтетичні байти.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import {
  APP_ICONS,
  CLOSE_MESSAGE,
  CONTRACT_VERSION,
  LOADING_STEPS,
  OFFICE_APPS,
  PERSONAL_APPS,
  COLLECTIVE_APPS,
  EXTERNAL_APPS,
  SITUATION_APPS,
  AVIATION_APPS,
  DATA_APPS,
  WORKSPACE_APPS,
  WORKSPACE_SECTIONS,
  acceptAttribute,
  appById,
  opensInEditorWindow,
  appFromSearch,
  appPageUrl,
  branchFromSearch,
  DEFAULT_BRANCH,
  normalizeBranch,
  bytesForInvoke,
  dialogOptions,
  entryError,
  entryKey,
  findEntry,
  formatsLabel,
  frameMessage,
  frameTitle,
  graphicsProblem,
  isCloseMessage,
  nameWithExtension,
  normalizeExtensions,
  normalizeMounted,
  parseFrameMessage,
  parsePendingFile,
  pendingFileNotice,
  shellMode,
  titleParts,
  toBytes,
} from '../src/workspace/workspace-core.js';
import { createHost, findInvoke, findPendingFile, listenTauriEvent, markPendingTaken } from '../src/workspace/workspace-host.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('розділ «Офіс» має EasyGreen, EasyDoc, EasySlide, «Особисте» — easyPay, «Авіація» — EasyFLY', () => {
  assert.deepEqual(OFFICE_APPS.map(app => app.id), ['easygreen', 'easydoc', 'easyslide']);
  assert.deepEqual(OFFICE_APPS.map(app => app.title), ['EasyGreen', 'EasyDoc', 'EasySlide']);
  assert.deepEqual(WORKSPACE_SECTIONS.map(section => section.title), ['Офіс', 'Дані', 'Обстановка', 'Колективи', 'Особисте', 'Авіація', 'Зовнішні системи']);
  assert.deepEqual(WORKSPACE_SECTIONS[0].apps, ['easygreen', 'easydoc', 'easyslide']);
  assert.deepEqual(WORKSPACE_SECTIONS[1].apps, ['easybase']);
  assert.deepEqual(WORKSPACE_SECTIONS[2].apps, ['weather', 'sun']);
  assert.deepEqual(WORKSPACE_SECTIONS[3].apps, ['collectives', 'collectives-lan']);
  assert.deepEqual(WORKSPACE_SECTIONS[4].apps, ['easypay']);
  assert.deepEqual(WORKSPACE_SECTIONS[5].apps, ['easyfly']);
  assert.deepEqual(WORKSPACE_SECTIONS[6].apps, ['delta']);
  assert.deepEqual(AVIATION_APPS.map(app => app.id), ['easyfly']);
  assert.deepEqual(PERSONAL_APPS.map(app => app.id), ['easypay']);
  assert.deepEqual(COLLECTIVE_APPS.map(app => app.id), ['collectives', 'collectives-lan']);
  assert.deepEqual(COLLECTIVE_APPS.map(app => app.title), ['Колективи (WAN)', 'Колективи (LAN)']);
  assert.deepEqual(WORKSPACE_APPS.map(app => app.id), ['easygreen', 'easydoc', 'easyslide', 'easybase', 'weather', 'sun', 'collectives', 'collectives-lan', 'easypay', 'easyfly', 'delta']);
  assert.equal(appById('easybase').title, 'easyBASE');
  assert.equal(formatsLabel(appById('easybase')), 'XLSX · XLS · DOCX');
  assert.equal(opensInEditorWindow('easybase'), false, 'easyBASE — у головному вікні: йому потрібні команди таблиць');
  assert.equal(appById('easypay').title, 'easyPay');
  assert.deepEqual(dialogOptions(appById('easypay')).extensions, ['easypay']);
  assert.deepEqual(dialogOptions(appById('collectives')).extensions, ['ewcoll']);
  for (const app of WORKSPACE_APPS) {
    assert.ok(Object.isFrozen(app) && Object.isFrozen(app.extensions));
    // Застосунки «Обстановки» і easyBASE (свої теки, без вікна відкриття) працюють без розширень.
    if (app.extensions.length) assert.deepEqual(normalizeExtensions(app.extensions), [...app.extensions], `${app.id}: типові розширення коректні`);
    else assert.ok(SITUATION_APPS.includes(app) || COLLECTIVE_APPS.includes(app) || DATA_APPS.includes(app) || EXTERNAL_APPS.includes(app), `${app.id}: без файлів лише застосунки «Обстановки», «Колективу», «Даних» і «Зовнішніх систем»`);
    assert.match(app.hint, /[а-яіїєґ]/i, `${app.id}: підказка українською`);
  }
});

test('адреса сторінки застосунку й розбір ?app=', () => {
  assert.equal(appPageUrl('easydoc'), 'app.html?app=easydoc&branch=air');
  assert.equal(appPageUrl('easydoc', 'rocket'), 'app.html?app=easydoc&branch=rocket');
  assert.equal(appPageUrl('easydoc', 'x"><'), 'app.html?app=easydoc&branch=air');
  assert.throws(() => appPageUrl('word'), /Невідомий застосунок/);
  assert.equal(appFromSearch('?app=easyslide'), appById('easyslide'));
  assert.equal(appFromSearch('?app=../../index'), null);
  assert.equal(appFromSearch(''), null);
});

test('код застосунку шукається в src/workspace/<id>/app.js; без нього — заглушка', () => {
  const loader = async () => ({});
  assert.equal(entryKey('easygreen'), './easygreen/app.js');
  assert.equal(findEntry({ './easygreen/app.js': loader }, 'easygreen'), loader);
  assert.equal(findEntry({ './easygreen/app.js': loader }, 'easydoc'), null);
  assert.equal(findEntry({}, 'easygreen'), null);
});

test('модуль застосунку перевіряється за контрактом', () => {
  assert.match(entryError(null), /mount/);
  assert.match(entryError({ default: () => {} }), /mount/);
  assert.equal(entryError({ mount() {} }), null);
  assert.equal(entryError({ mount() {}, contract: CONTRACT_VERSION }), null);
  assert.match(entryError({ mount() {}, contract: CONTRACT_VERSION + 1 }), /новішої версії EasyWAR/);
  assert.match(entryError({ mount() {}, contract: '1' }), /недійсну/);
});

test('результат mount: unmount/destroy та isDirty необов\'язкові', () => {
  const empty = normalizeMounted(undefined);
  assert.doesNotThrow(() => empty.unmount());
  assert.equal(empty.isDirty(), false);
  let calls = 0;
  const mounted = { unmount() { calls += this === mounted ? 1 : 100; } };
  normalizeMounted(mounted).unmount();
  assert.equal(calls, 1);
  let destroyed = 0;
  const panel = { destroy() { destroyed += 1; }, isDirty: () => 1 };
  const normalized = normalizeMounted(panel);
  normalized.unmount();
  assert.equal(destroyed, 1, 'destroy() — синонім unmount()');
  assert.equal(normalized.isDirty(), true);
  assert.equal(normalizeMounted({ isDirty() { throw new Error('x'); } }).isDirty(), false);
  // focus(): застосунок бере фокус сам (true) або оболонка фокусує його iframe (false).
  assert.equal(empty.focus(), false);
  let focused = 0;
  const withFocus = { focus() { focused += this === withFocus ? 1 : 100; } };
  assert.equal(normalizeMounted(withFocus).focus(), true);
  assert.equal(focused, 1);
  assert.equal(normalizeMounted({ focus() { throw new Error('x'); } }).focus(), false);
});

test('результат mount: beforeClose — власне питання застосунку перед закриттям (easyBASE: «Прийняти зміни?»)', async () => {
  assert.equal(normalizeMounted(undefined).beforeClose, null, 'без beforeClose питає смуга оболонки');
  assert.equal(normalizeMounted({ beforeClose: 'так' }).beforeClose, null);
  let self = null;
  const app = { beforeClose() { self = this; return Promise.resolve(false); } };
  assert.equal(await normalizeMounted(app).beforeClose(), false, '«Редагувати далі» — лишитися');
  assert.equal(self, app);
  assert.equal(await normalizeMounted({ beforeClose: () => 1 }).beforeClose(), true, 'не проміс — теж відповідь');
  assert.equal(await normalizeMounted({ beforeClose: () => Promise.reject(new Error('x')) }).beforeClose(), null, 'збій — null');
  assert.equal(await normalizeMounted({ beforeClose() { throw new Error('x'); } }).beforeClose(), null);
});

test('оболонка: закриття застосунку з незбереженим питає одне — діалог застосунку або власну смугу', async () => {
  const shell = await read('src/workspace/workspace.js');
  const frame = await read('src/workspace/app-frame.js');
  assert.match(frame, /beforeClose: mounted\.beforeClose,/, 'iframe віддає питання застосунку оболонці');
  const ask = shell.slice(shell.indexOf('function appCloseQuestion('), shell.indexOf('/** «← На стартову»'));
  // host.setDirty (current.dirty) — смуга оболонки; інакше — beforeClose застосунку, якщо він є.
  assert.match(ask, /if \(current\.dirty\) return null;/);
  assert.match(ask, /frame\.contentWindow\?\.EW_WORKSPACE_APP\?\.beforeClose/);
  assert.match(ask, /if \(!appIsDirty\(\)\) \{\n\s*closeApp\(\);/, 'без незбереженого — закрити одразу');
  assert.match(ask, /if \(ask\) frame\.focus\(\);/, 'діалог застосунку отримує фокус');
  assert.match(ask, /if \(leave === null\) return askInBar\(\);\n\s*answeredInApp = true;/, 'якщо питання не вдалося — смуга оболонки');
  assert.match(ask, /Promise\.resolve\(ask\(\)\)\.then\(inApp, \(\) => askInBar\(\)\)/);
  // Відповів застосунок («Редагувати далі», Escape) — фокус лишається там, куди його повернула сторінка; після смуги — у застосунок.
  assert.match(ask, /if \(leave\) closeApp\(\);\n\s*else if \(!answeredInApp\) focusApp\(\);/);
  // Запасний фокус iframe: елемент усередині застосунку, що вже має фокус, лишається, а не контейнер.
  const focusFn = frame.slice(frame.indexOf('      focus: () => {'), frame.indexOf('    loading.step(2);'));
  assert.match(focusFn, /if \(active && active !== container && container\.contains\(active\) && active\.tagName !== 'IFRAME'\) \{/);
  assert.ok(focusFn.indexOf('active.focus({ preventScroll: true });') < focusFn.indexOf('(frame ?? container).focus();'));
  const app = await read('src/workspace/easybase/app.js');
  assert.match(app, /beforeClose: \(\) => mounted\.leave\(\)/, 'easyBASE питає «Прийняти зміни?» і при закритті оболонкою');
});

test('без WebGL2 і WebGPU редактор не запускається, а сторінка пояснює це українською', async () => {
  assert.equal(graphicsProblem({ webgl2: true, webgpu: false }), '');
  assert.equal(graphicsProblem({ webgl2: false, webgpu: true }), '');
  assert.match(graphicsProblem({ webgl2: false, webgpu: false }), /WebGL2 або WebGPU/);
  assert.match(graphicsProblem(undefined), /драйвер відеокарти/);
  const frame = await read('src/workspace/app-frame.js');
  assert.match(frame, /graphicsProblem\(graphicsSupport\(\)\)/, 'перевірка перед mount');
  assert.match(frame, /getContext\('webgl2'\)/);
  assert.match(frame, /focus: \(\) =>/, 'оболонка повертає фокус у застосунок');
  assert.match(await read('src/workspace/workspace.js'), /else if \(!answeredInApp\) focusApp\(\);/, '«Залишитися» повертає фокус у застосунок');
});

test('розширення й параметри вікон збігаються з правилами Rust', () => {
  assert.deepEqual(normalizeExtensions(['.XLSX', 'csv', 'xlsx']), ['xlsx', 'csv']);
  assert.throws(() => normalizeExtensions([]), /щонайменше одне/);
  assert.throws(() => normalizeExtensions(['../x']), /Недопустиме/);
  assert.throws(() => normalizeExtensions(Array.from({ length: 9 }, (_, i) => `e${i}`)), /Забагато/);
  assert.equal(acceptAttribute(['docx', 'txt']), '.docx,.txt');
  assert.deepEqual(dialogOptions(appById('easygreen')), { extensions: ['xlsx', 'csv'], title: null, filterName: 'Таблиці', suggestedName: null });
  assert.deepEqual(
    dialogOptions(appById('easydoc'), { extensions: ['odt'], title: 'Відкрити наказ', suggestedName: '/tmp/x/наказ.odt' }),
    { extensions: ['odt'], title: 'Відкрити наказ', filterName: 'Документи', suggestedName: 'наказ.odt' },
  );
  assert.equal(nameWithExtension('звіт', ['pptx']), 'звіт.pptx');
  assert.equal(nameWithExtension('звіт.PPTX', ['pptx']), 'звіт.PPTX');
  assert.equal(nameWithExtension('', ['docx']), 'Документ.docx');
});

test('байти файлу', () => {
  assert.deepEqual(bytesForInvoke(new Uint8Array([1, 2, 3])), [1, 2, 3]);
  assert.deepEqual(bytesForInvoke(new Uint8Array([9, 1, 2]).subarray(1)), [1, 2]);
  assert.deepEqual([...toBytes(new Uint8Array([5, 6]).buffer)], [5, 6]);
  assert.throws(() => bytesForInvoke(new Uint8Array()), /порожній/);
  assert.throws(() => toBytes('текст'), /Очікуються байти/);
});

test('заголовок і повідомлення сторінки застосунку до оболонки', () => {
  const app = appById('easygreen');
  assert.equal(frameTitle(app, '', false), 'EasyGreen');
  assert.equal(frameTitle(app, 'звіт.xlsx', true), 'EasyGreen — звіт.xlsx •');
  const message = frameMessage('easygreen', { title: 'звіт.xlsx', dirty: 1 });
  assert.deepEqual(parseFrameMessage(message, 'easygreen'), { title: 'звіт.xlsx', dirty: true });
  assert.equal(parseFrameMessage(message, 'easydoc'), null, 'чужий застосунок');
  assert.equal(parseFrameMessage({ type: 'other' }, 'easygreen'), null);
  assert.equal(parseFrameMessage(null, 'easygreen'), null);
});

function fakeInvoke(responses) {
  const calls = [];
  const invoke = async (command, args) => {
    calls.push([command, args]);
    return typeof responses[command] === 'function' ? responses[command](args) : responses[command];
  };
  return { invoke, calls };
}

test('host у настільному застосунку: мова, відкриття й збереження через Tauri-команди office_*', async () => {
  const { invoke, calls } = fakeInvoke({
    office_open_file: { handle: 'f1', name: 'зразок.xlsx', bytes: [80, 75, 3, 4] },
    office_save_file: ({ handle }) => ({ handle, name: 'зразок.xlsx' }),
    office_save_file_as: { handle: 'f2', name: 'копія.xlsx' },
    office_close_file: null,
  });
  const states = [];
  const host = createHost({ appEntry: appById('easygreen'), invoke, onState: state => states.push(state) });
  assert.equal(host.contract, CONTRACT_VERSION);
  assert.equal(host.appId, 'easygreen');
  assert.equal(host.language, 'uk');
  assert.equal(host.locale, 'uk-UA');
  assert.equal(host.desktop, true);
  assert.ok(Object.isFrozen(host));

  const opened = await host.openFile();
  assert.equal(opened.handle, 'f1');
  assert.ok(opened.bytes instanceof Uint8Array);
  assert.deepEqual([...opened.bytes], [80, 75, 3, 4]);
  assert.deepEqual(calls[0], ['office_open_file', { options: { extensions: ['xlsx', 'csv'], title: null, filterName: 'Таблиці', suggestedName: null } }]);

  assert.deepEqual(await host.saveFile({ handle: 'f1', bytes: new Uint8Array([1]) }), { handle: 'f1', name: 'зразок.xlsx' });
  assert.deepEqual(calls[1], ['office_save_file', { handle: 'f1', bytes: [1] }]);
  await assert.rejects(host.saveFile({ bytes: new Uint8Array([1]) }), /saveFileAs/);

  assert.deepEqual(await host.saveFileAs({ bytes: new Uint8Array([2]), suggestedName: 'копія' }), { handle: 'f2', name: 'копія.xlsx' });
  assert.deepEqual(calls[2][1].options.suggestedName, 'копія');
  await host.closeFile('f2');
  assert.deepEqual(calls[3], ['office_close_file', { handle: 'f2' }]);

  const rooted = createHost({ appEntry: appById('easygreen'), rootUrl: 'http://localhost/' });
  assert.equal(rooted.resolve('workspace/easygreen/app/index.html'), 'http://localhost/workspace/easygreen/app/index.html');
  host.setTitle('зразок.xlsx');
  host.setDirty(true);
  assert.deepEqual(states.at(-1), { title: 'зразок.xlsx', dirty: true });
});

test('host у браузері без Tauri: вибір файла й завантаження', async () => {
  const downloads = [];
  const browser = {
    pickFile: async accept => {
      assert.equal(accept, '.pptx');
      return { name: 'нарада.pptx', arrayBuffer: async () => new Uint8Array([7, 8]).buffer };
    },
    download: (name, bytes) => downloads.push([name, [...bytes]]),
  };
  const host = createHost({ appEntry: appById('easyslide'), browser });
  assert.equal(host.desktop, false);
  const opened = await host.openFile();
  assert.equal(opened.name, 'нарада.pptx');
  assert.deepEqual([...opened.bytes], [7, 8]);
  await host.saveFile({ handle: opened.handle, bytes: new Uint8Array([9]) });
  const saved = await host.saveFileAs({ bytes: new Uint8Array([1]), suggestedName: 'підсумки' });
  assert.equal(saved.name, 'підсумки.pptx');
  assert.deepEqual(downloads, [['нарада.pptx', [9]], ['підсумки.pptx', [1]]]);
  await host.closeFile(opened.handle);
  await assert.rejects(host.saveFile({ handle: opened.handle, bytes: new Uint8Array([1]) }), /Зберегти як/);
});

test('invoke шукається на сторінці та в батьківських кадрах', () => {
  const invoke = function () { return this; };
  const top = { __TAURI_INTERNALS__: { invoke } };
  top.parent = top;
  const middle = { parent: top };
  const child = { parent: middle };
  assert.equal(findInvoke(child)(), top.__TAURI_INTERNALS__);
  const alone = {};
  alone.parent = alone;
  assert.equal(findInvoke(alone), null);
});

test('події Rust: plugin:event|listen через __TAURI_INTERNALS__ верхнього кадру або глобальний __TAURI__.event', async () => {
  const calls = [];
  const callbacks = new Map();
  const unregistered = [];
  const top = {
    __TAURI_INTERNALS__: {
      invoke: async (command, args) => { calls.push([command, args]); return command === 'plugin:event|listen' ? 7 : null; },
      transformCallback: callback => { callbacks.set(41, callback); return 41; },
    },
    __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: (event, id) => unregistered.push([event, id]) },
  };
  top.parent = top;
  const shell = { parent: top };
  const received = [];
  const stop = await listenTauriEvent('library-state', payload => received.push(payload), { parent: shell });
  assert.deepEqual(calls, [['plugin:event|listen', { event: 'library-state', target: { kind: 'Any' }, handler: 41 }]]);
  // Rust викликає зворотний виклик об'єктом події; обробник отримує payload.
  callbacks.get(41)({ event: 'library-state', id: 7, payload: { state: 'locked', profileId: 'p1' } });
  assert.deepEqual(received, [{ state: 'locked', profileId: 'p1' }]);
  await stop();
  assert.deepEqual(unregistered, [['library-state', 7]]);
  assert.deepEqual(calls[1], ['plugin:event|unlisten', { event: 'library-state', eventId: 7 }]);

  // Глобальний API Tauri, якщо він є, має перевагу.
  const global = { __TAURI__: { event: { listen: async (event, handler) => { handler({ payload: { app: 'easydoc' } }); return () => event; } } } };
  global.parent = global;
  const closed = [];
  const off = await listenTauriEvent('office-editor-closed', payload => closed.push(payload), global);
  assert.deepEqual(closed, [{ app: 'easydoc' }]);
  assert.equal(off(), 'office-editor-closed');
  // Без Tauri (браузер) підписки немає.
  const alone = {};
  alone.parent = alone;
  assert.equal(await listenTauriEvent('library-state', () => {}, alone), null);
});

test('режим оболонки: вікно редактора, головне вікно Tauri чи браузер', () => {
  assert.deepEqual(shellMode(undefined, false), { mode: 'browser', app: null });
  assert.deepEqual(shellMode(undefined, true), { mode: 'desktop', app: null });
  assert.equal(shellMode('easydoc', true).mode, 'editor');
  assert.equal(shellMode('easydoc', true).app.id, 'easydoc');
  assert.deepEqual(shellMode('невідомий', true), { mode: 'editor', app: null });
  assert.deepEqual(shellMode(42, true), { mode: 'editor', app: null });
});

test('модуль підключено в лаунчері, у збірці й без мережі', async () => {
  assert.match(await read('src/launcher-tools.js'), /import '\.\/workspace-launcher\.js';/);
  const launcher = await read('src/workspace-launcher.js');
  assert.match(launcher, /'Робоче середовище'/);
  assert.match(launcher, /const WORKSPACE_URL = 'workspace\/index\.html';/);
  assert.match(launcher, /EW_WORKSPACE\?\.requestClose/);
  const vite = await read('vite.config.js');
  assert.match(vite, /workspace: fileURLToPath\(new URL\("\.\/src\/workspace\/index\.html"/);
  assert.match(vite, /"workspace-app": fileURLToPath\(new URL\("\.\/src\/workspace\/app\.html"/);
  assert.match(vite, /workspace\[-\/\]/, 'робоче середовище не входить в офлайн-кеш телефона');
  // Чанки застосунків і вкладки «Бібліотека» отримують префікс workspace- (офлайн-кеш їх не бере).
  const chunkRule = /chunkFileNames: \(chunk\) =>\s*(\/.+\/)\.test\(/.exec(vite);
  assert.ok(chunkRule, 'правило назв чанків');
  const workspaceChunk = new RegExp(chunkRule[1].slice(1, -1));
  for (const id of ['/x/src/workspace/library.js', '/x/src/workspace/easydoc/app.js', '/x/src/workspace/easyslide/app.js']) assert.ok(workspaceChunk.test(id), id);
  for (const id of ['/x/src/workspace/library-core.js', '/x/src/launcher-tools.js', '/x/src/workspace/easydoc/easydoc-bridge-core.js']) assert.ok(!workspaceChunk.test(id), id);
  assert.match(await read('src/workspace/workspace-registry.js'), /import\.meta\.glob\('\.\/\*\/app\.js'\)/);

  const dir = new URL('src/workspace/', root);
  for (const file of (await readdir(dir)).filter(name => /\.(js|html)$/.test(name))) {
    // profile-store.js — єдине місце, де є запасний режим на localStorage (лише без Tauri, див. docs/WORKSPACE.md).
    if (file === 'profile-store.js') continue;
    // Простір імен SVG (createElementNS) — не мережеве посилання.
    const text = (await read(`src/workspace/${file}`)).replaceAll("'http://www.w3.org/2000/svg'", '');
    assert.doesNotMatch(text, /https?:\/\/|fetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB/, `${file}: без мережі й сховищ браузера`);
    assert.doesNotMatch(text, /innerHTML/, `${file}: лише textContent`);
  }
  const index = await read('src/workspace/index.html');
  assert.match(index, /<html lang="uk">/);
  assert.match(index, /<script type="module" src="\.\/workspace\.js"><\/script>/);
  assert.match(await read('src/workspace/app.html'), /<script type="module" src="\.\/app-frame\.js"><\/script>/);
  const frame = await read('src/workspace/app-frame.js');
  for (const text of ['поки недоступний', 'Підготовка редактора…', 'ПОМИЛКА ЗАПУСКУ', 'Спробувати ще раз']) assert.ok(frame.includes(text), text);
});

test('картки, верхня смуга й стани за макетом: формати, іконки, етапи, назва файлу', () => {
  assert.deepEqual(OFFICE_APPS.map(formatsLabel), ['XLSX · CSV', 'DOCX · TXT', 'PPTX']);
  assert.deepEqual(OFFICE_APPS.map(app => app.hint), [
    'Таблиці для роботи з локальними файлами.',
    'Тексти й документи в одному робочому просторі.',
    'Слайди для нарад і робочих матеріалів.',
  ]);
  for (const app of OFFICE_APPS) {
    const shapes = APP_ICONS[app.id];
    assert.ok(shapes?.length, `${app.id}: є іконка`);
    for (const [tag, attrs] of shapes) {
      assert.ok(['rect', 'path'].includes(tag), `${app.id}: лише контури`);
      assert.ok(Object.keys(attrs).every(name => ['x', 'y', 'width', 'height', 'rx', 'd'].includes(name)), `${app.id}: без стилів і тексту`);
    }
  }
  assert.deepEqual([...LOADING_STEPS], ['Завантаження…', 'Підготовка…', 'Готово']);
  const app = appById('easygreen');
  assert.deepEqual(titleParts(app, '  звіт.xlsx ', true), { name: 'EasyGreen', file: 'звіт.xlsx', dirty: true });
  assert.deepEqual(titleParts(app, '', 0), { name: 'EasyGreen', file: '', dirty: false });
  assert.equal(isCloseMessage({ type: CLOSE_MESSAGE }), true);
  assert.equal(isCloseMessage({ type: 'easywar-workspace-app' }), false);
  assert.equal(isCloseMessage(null), false);
});

test('оболонка: «← На стартову», «Закрити», смуга підтвердження як region, лаунчер без власної смуги', async () => {
  const index = await read('src/workspace/index.html');
  for (const text of ['РОБОЧЕ СЕРЕДОВИЩЕ', '← На стартову', '← Розділи', 'Закрити', 'Є незбережені зміни.', 'Закрити без збереження?', 'Залишитися', 'Закрити без збереження']) {
    assert.ok(index.includes(text), text);
  }
  assert.match(index, /id="ws-confirm" role="region" aria-live="assertive"/);
  assert.match(index, /aria-label="Є незбережені зміни"/);
  const shell = await read('src/workspace/workspace.js');
  assert.match(shell, /card\.disabled = true;/, 'непідключений застосунок — справжній disabled');
  assert.match(shell, /postMessage\(\{ type: CLOSE_MESSAGE \}, location\.origin\)/);
  const launcher = await read('src/workspace-launcher.js');
  assert.ok(launcher.includes(`const CLOSE_MESSAGE = '${CLOSE_MESSAGE}';`), 'лаунчер знає повідомлення закриття');
  assert.match(launcher, /event\.source !== frame\.contentWindow/);
  assert.doesNotMatch(launcher, /ew-workspace-bar/, 'верхню смугу малює модуль');
  const css = await read('src/workspace/workspace.css');
  for (const token of ['--bg:#07111c', '--interactive-line:#5d7690', '--weak:#9fb1c4', '--danger-ground:#2a1a20', 'prefers-reduced-motion']) assert.ok(css.includes(token), token);
});

test('акцент роду військ: відомі ключі проходять, решта — ПС', async () => {
  assert.equal(DEFAULT_BRANCH, 'air');
  for (const id of ['air', 'rocket', 'artillery', 'pvk', 'dshv']) {
    assert.equal(normalizeBranch(id), id);
    assert.equal(branchFromSearch(`?branch=${id}`), id);
  }
  assert.equal(branchFromSearch(''), 'air');
  assert.equal(branchFromSearch('?branch=navy'), 'air');
  assert.equal(normalizeBranch(undefined), 'air');
  const css = await readFile(new URL('../src/workspace/workspace.css', import.meta.url), 'utf8');
  for (const id of ['pvk', 'rocket', 'artillery', 'dshv']) assert.match(css, new RegExp(`:root\\[data-branch="${id}"\\]\\{--accent:`));
  const launcher = await readFile(new URL('../src/workspace-launcher.js', import.meta.url), 'utf8');
  assert.match(launcher, /\?branch=\$\{lastBranch\}/);
  assert.match(launcher, /data-active-branch/);
});

test('очікуваний файл з бібліотеки: розбір значення __EW_PENDING_FILE', () => {
  assert.deepEqual(parsePendingFile('Довідка.docx'), { name: 'Довідка.docx' });
  assert.ok(Object.isFrozen(parsePendingFile('Довідка.docx')));
  assert.deepEqual(parsePendingFile(JSON.stringify('Нарада «жовтень».pptx')), { name: 'Нарада «жовтень».pptx' }, 'назва, ще раз закодована як JSON');
  assert.deepEqual(parsePendingFile({ name: '  Таблиця.xlsx ' }), { name: 'Таблиця.xlsx' });
  assert.deepEqual(parsePendingFile('"Звіт".docx'), { name: '"Звіт".docx' }, 'не JSON — сама назва');
  assert.deepEqual(parsePendingFile('Звіт\u202e.docx\n'), { name: 'Звіт.docx' }, 'без керівних символів і зміни напрямку');
  assert.equal(Array.from(parsePendingFile('я'.repeat(500)).name).length, 200);
  for (const value of [null, undefined, '', '   ', 42, ['a'], {}, { name: 7 }]) assert.equal(parsePendingFile(value), null);
});

test('очікуваний файл шукається вгору кадрами, як invoke; чужий кадр не читається', () => {
  const top = { __EW_PENDING_FILE: 'Довідка.docx' };
  top.parent = top;
  const shell = { parent: top };
  const app = { parent: shell };
  assert.deepEqual(findPendingFile(app), { name: 'Довідка.docx' });
  const empty = { __EW_PENDING_FILE: null };
  empty.parent = empty;
  assert.equal(findPendingFile({ parent: empty }), null, 'у вікні редактора без очікуваного файлу — null');
  const alone = {};
  alone.parent = alone;
  assert.equal(findPendingFile(alone), null);
  const foreign = { get __EW_PENDING_FILE() { throw new Error('SecurityError'); } };
  foreign.parent = foreign;
  assert.equal(findPendingFile({ parent: foreign }), null, 'кадр чужого походження');
  assert.equal(findPendingFile(undefined), null);
  // Глибше за чотири кадри не шукає (як findInvoke).
  let deep = top;
  for (let i = 0; i < 4; i += 1) deep = { parent: deep };
  assert.equal(findPendingFile(deep), null);
});

test('host.pendingFile — лише в настільному застосунку', () => {
  const { invoke } = fakeInvoke({});
  const desktop = createHost({ appEntry: appById('easygreen'), invoke, pendingFile: { name: 'Таблиця.xlsx' } });
  assert.deepEqual(desktop.pendingFile, { name: 'Таблиця.xlsx' });
  assert.ok(Object.isFrozen(desktop.pendingFile));
  assert.equal(createHost({ appEntry: appById('easygreen'), invoke }).pendingFile, null, 'без вікна з __EW_PENDING_FILE');
  assert.equal(createHost({ appEntry: appById('easygreen'), pendingFile: { name: 'Таблиця.xlsx' } }).pendingFile, null, 'у браузері немає');
});

// Вікно з history: replaceState міняє state поточного запису, як у браузері (і зберігає його після перезавантаження).
function fakeFrame(pending, state = null) {
  const frame = { __EW_PENDING_FILE: pending, history: { state, replaceState(next) { this.state = structuredClone(next); } } };
  frame.parent = frame;
  return frame;
}

test('відданий очікуваний файл позначається в history.state і після перезавантаження вже не очікується', async () => {
  const top = fakeFrame('Довідка.docx', { інше: 1 });
  const app = { parent: { parent: top } };
  assert.deepEqual(findPendingFile(app), { name: 'Довідка.docx' });
  const { invoke } = fakeInvoke({ office_open_file: { handle: 'f1', name: 'Довідка.docx', bytes: [1] } });
  const taken = [];
  const host = createHost({ appEntry: appById('easydoc'), invoke, pendingFile: findPendingFile(app), onPendingTaken: name => { taken.push(name); markPendingTaken(name, app); } });
  await host.openFile();
  await host.openFile();
  assert.deepEqual(taken, ['Довідка.docx'], 'позначка ставиться один раз');
  assert.deepEqual(top.history.state, { інше: 1, ewPendingTaken: 'Довідка.docx' }, 'чужі поля state лишаються');
  assert.equal(findPendingFile(app), null, 'після «перезавантаження» (той самий запис історії) файл не очікується');
  // Інший документ з бібліотеки в новому вікні (новий запис історії) знову очікується.
  assert.deepEqual(findPendingFile(fakeFrame('Інша.docx', { ewPendingTaken: 'Довідка.docx' })), { name: 'Інша.docx' });
  // Файл, вибраний у вікні вибору, позначки не ставить.
  const other = [];
  const picked = createHost({
    appEntry: appById('easydoc'),
    invoke: fakeInvoke({ office_open_file: { handle: 'f2', name: 'вибраний.docx', bytes: [1] } }).invoke,
    pendingFile: { name: 'Довідка.docx' },
    onPendingTaken: name => other.push(name),
  });
  await picked.openFile();
  assert.deepEqual(other, []);
  // Без history чи без кадру з __EW_PENDING_FILE позначка не ставиться й нічого не ламає.
  assert.equal(markPendingTaken('Довідка.docx', { parent: null }), false);
  const broken = { __EW_PENDING_FILE: 'Довідка.docx', history: { state: null, replaceState() { throw new Error('SecurityError'); } } };
  broken.parent = broken;
  assert.equal(markPendingTaken('Довідка.docx', broken), false);
  assert.deepEqual(findPendingFile(broken), { name: 'Довідка.docx' });
});

test('підказка про файл з бібліотеки — лише для EasyDoc і EasySlide', () => {
  const pending = { name: 'Довідка.docx' };
  assert.equal(pendingFileNotice('easydoc', pending), '«Довідка.docx» з бібліотеки: натисніть «Відкрити…» у редакторі — файл відкриється без вибору.');
  assert.match(pendingFileNotice('easyslide', pending), /^«Довідка\.docx» з бібліотеки/);
  assert.equal(pendingFileNotice('easygreen', pending), null, 'EasyGreen відкриває файл сам');
  assert.equal(pendingFileNotice('easydoc', null), null);
});

test('байти з іншого realm (invoke головного вікна) стають Uint8Array', () => {
  const context = vm.createContext({});
  const buffer = vm.runInContext('new Uint8Array([1, 2, 3]).buffer', context);
  assert.equal(buffer instanceof ArrayBuffer, false);
  assert.deepEqual([...toBytes(buffer)], [1, 2, 3]);
  const view = vm.runInContext('new Uint8Array([4, 5])', context);
  assert.deepEqual([...toBytes(view)], [4, 5]);
});

test('оболонка: вкладки «Розділи» і «Бібліотека», блокування при закритті, підказка у вікні редактора', async () => {
  const index = await read('src/workspace/index.html');
  assert.match(index, /role="tablist"/);
  assert.match(index, /id="ws-tab-office" role="tab" data-tab="office" aria-controls="ws-sections" aria-selected="true">Розділи</);
  assert.match(index, /id="ws-tab-library" role="tab" data-tab="library" aria-controls="ws-library" aria-selected="false" tabindex="-1">Бібліотека</);
  assert.match(index, /<section class="ws-home-main ws-library" id="ws-library" role="tabpanel" aria-labelledby="ws-tab-library" hidden><\/section>/);
  assert.match(index, /<div class="ws-notice" id="ws-notice" role="status" hidden>/);
  const shell = await read('src/workspace/workspace.js');
  assert.match(shell, /import\('\.\/library\.js'\)/, 'бібліотека — окремий чанк, вантажиться з вкладкою');
  assert.match(shell, /'Бібліотека доступна лише в застосунку EasyWAR\.'/);
  assert.match(shell, /if \(shell\.mode !== 'desktop'\)/, 'бібліотека лише в головному вікні застосунку');
  assert.match(shell, /if \(shell\.mode === 'desktop'\) \{\s*\/\/[^\n]*\n\s*window\.addEventListener\('pagehide', \(\) => \{ invoke\('library_lock'\)\.catch\(\(\) => \{\}\); \}\);/);
  assert.match(shell, /showPendingNotice\(pendingFileNotice\(shell\.app\.id, findPendingFile\(window\)\)\)/);
  const library = await read('src/workspace/library.js');
  assert.match(library, /'Індекс будується — поки що пошук лише за назвами'/);
  assert.match(library, /Пошук за вмістом недоступний \(\$\{failure\}\)/, 'збій індексу (indexError) — окремий текст');
  for (const label of ['Імпортувати…', 'Імпортувати шаблон…', 'Створити з шаблону…', 'Застарілі документи', 'Зберегти архів…', 'Новий код відновлення', 'Заблокувати',
    'Створити бібліотеку', 'Створити код відновлення', 'Розблокувати', 'Забули пароль?', 'Показати приховані', 'Історія версій', 'Перейменувати',
    'Зберегти копію…', 'Оновити з джерела', 'Відв’язати', 'Зробити поточною', 'Оновити всі']) {
    assert.ok(library.includes(`'${label}`) || library.includes(`${label}'`), label);
  }
});

test('host.collectives є лише в застосунку «Колективи» з Tauri і викликає команди collective_*', async () => {
  const calls = [];
  const invoke = async (command, args) => { calls.push([command, args]); return { keyStore: 'absent' }; };
  const host = createHost({ appEntry: appById('collectives'), invoke });
  assert.deepEqual(await host.collectives.status(), { keyStore: 'absent' });
  await host.collectives.createIdentity('пароль-профілю');
  await host.collectives.create('пароль-профілю', 'Група', 'Синтетик');
  assert.deepEqual(calls, [
    ['collective_status', undefined],
    ['collective_create_identity', { password: 'пароль-профілю' }],
    ['collective_create', { password: 'пароль-профілю', name: 'Група', memberName: 'Синтетик' }],
  ]);
  assert.equal(createHost({ appEntry: appById('collectives') }).collectives, null, 'без Tauri');
  // «Колективи (LAN)»: ті самі команди колективів, але без сервера файлового середовища.
  const lan = createHost({ appEntry: appById('collectives-lan'), invoke });
  assert.equal(typeof lan.collectives.lanStatus, 'function');
  assert.equal(lan.workspaceSync, null, 'картка LAN не має сервера файлового середовища');
  assert.equal(typeof createHost({ appEntry: appById('collectives'), invoke }).workspaceSync.call, 'function');
  assert.equal(createHost({ appEntry: appById('easygreen'), invoke }).collectives, null, 'інший застосунок');
});

test('host.collectives: команди обміну передають лише рядки, булеві й число', async () => {
  const calls = [];
  const invoke = async (command, args) => { calls.push([command, args]); return {}; };
  const host = createHost({ appEntry: appById('collectives'), invoke });
  await host.collectives.detail('ABCDEFGHIJ');
  await host.collectives.setTable({ collective: 'ABCDEFGHIJ', title: 'Облік', cls: 'C', purpose: 'after-fact' });
  await host.collectives.setTable({ collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST', title: 'Облік', cls: 'D', purpose: 'planned' });
  await host.collectives.setTable({ collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST', title: 'Облік', cls: 'C', purpose: 'after-fact', columns: ['Стан', 7] });
  await host.collectives.tableRead('пароль-профілю', 'ABCDEFGHIJ', 'KLMNOPQRST');
  await host.collectives.tableRead('пароль-профілю', 'ABCDEFGHIJ', 'KLMNOPQRST', true);
  await host.collectives.tableRead('пароль-профілю', 'ABCDEFGHIJ', 'KLMNOPQRST', 'так');
  await host.collectives.syncExport('пароль-профілю', 'ABCDEFGHIJ');
  await host.collectives.syncImport('пароль-профілю', 'EWSYNC1.x');
  await host.collectives.inviteCreate('пароль-профілю', 'ABCDEFGHIJ', '24');
  await host.collectives.joinRequest('пароль-профілю', 'EWINV1.x', 'Синтетик');
  await host.collectives.inviteAdmit('пароль-профілю', 'ABCDEFGHIJ', 'EWJOIN1.x');
  await host.collectives.joinAccept('пароль-профілю', 'EWKEYS1.x');
  await host.collectives.reportPrepare({ collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST',
    transport: 'lan', explicitWan: 'так', reviewed: true, operation: '{"row":"synthetic"}' });
  await host.collectives.reportConfirm('пароль-профілю', '00112233445566778899aabbccddeeff');
  await host.collectives.relayProbe('https://r.example.workers.dev');
  await host.collectives.relayConnect('ABCDEFGHIJ', 'https://r.example.workers.dev', 'AB CD');
  await host.collectives.relayShare('ABCDEFGHIJ');
  await host.collectives.relayJoin('ABCDEFGHIJ', 'EWRELAY1.x');
  await host.collectives.relayDisable('ABCDEFGHIJ');
  await host.collectives.relayStatus('ABCDEFGHIJ');
  await host.collectives.lanStatus('ABCDEFGHIJ');
  await host.collectives.lanRanges();
  await host.collectives.lanRangesSave('пароль-профілю', ['100.64.0.0/10', 7, null]);
  await host.collectives.pairStart('пароль-профілю', 'ABCDEFGHIJ');
  await host.collectives.pairStatus();
  await host.collectives.pairDecide(true);
  await host.collectives.pairDecide('так');
  await host.collectives.pairCancel();
  await host.collectives.pairJoin('пароль-профілю', '482731', 'Синтетик');
  await host.collectives.relaySync('пароль-профілю', 'ABCDEFGHIJ');
  await host.collectives.relayEnableBuiltin('пароль-профілю', 'ABCDEFGHIJ');
  assert.deepEqual(calls, [
    ['collective_detail', { collective: 'ABCDEFGHIJ' }],
    ['collective_table_set', { collective: 'ABCDEFGHIJ', table: null, title: 'Облік', class: 'C', purpose: 'after-fact', columns: null }],
    ['collective_table_set', { collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST', title: 'Облік', class: 'D', purpose: 'planned', columns: null }],
    ['collective_table_set', { collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST', title: 'Облік', class: 'C', purpose: 'after-fact', columns: ['Стан', '7'] }],
    ['collective_table_read', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST', refresh: false }],
    ['collective_table_read', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST', refresh: true }],
    ['collective_table_read', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST', refresh: false }],
    ['collective_sync_export', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ' }],
    ['collective_sync_import', { password: 'пароль-профілю', text: 'EWSYNC1.x' }],
    ['collective_invite_create', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ', hours: 24 }],
    ['collective_join_request', { password: 'пароль-профілю', invitation: 'EWINV1.x', memberName: 'Синтетик' }],
    ['collective_invite_admit', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ', request: 'EWJOIN1.x' }],
    ['collective_join_accept', { password: 'пароль-профілю', keys: 'EWKEYS1.x' }],
    ['collective_report_prepare', { collective: 'ABCDEFGHIJ', table: 'KLMNOPQRST',
      transport: 'lan', explicitWan: false, operation: '{"row":"synthetic"}' }],
    ['collective_report_confirm', { password: 'пароль-профілю', intent: '00112233445566778899aabbccddeeff' }],
    ['collective_relay_probe', { url: 'https://r.example.workers.dev' }],
    ['collective_relay_connect', { collective: 'ABCDEFGHIJ', url: 'https://r.example.workers.dev', nodeFingerprint: 'AB CD' }],
    ['collective_relay_share', { collective: 'ABCDEFGHIJ' }],
    ['collective_relay_join', { collective: 'ABCDEFGHIJ', text: 'EWRELAY1.x' }],
    ['collective_relay_disable', { collective: 'ABCDEFGHIJ' }],
    ['collective_relay_status', { collective: 'ABCDEFGHIJ' }],
    ['collective_lan_status', { collective: 'ABCDEFGHIJ' }],
    ['collective_lan_ranges', undefined],
    ['collective_lan_ranges_save', { password: 'пароль-профілю', ranges: ['100.64.0.0/10', '7', ''] }],
    ['collective_pair_start', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ' }],
    ['collective_pair_status', undefined],
    ['collective_pair_decide', { allow: true }],
    ['collective_pair_decide', { allow: false }],
    ['collective_pair_cancel', undefined],
    ['collective_pair_join', { password: 'пароль-профілю', code: '482731', memberName: 'Синтетик' }],
    ['collective_relay_sync', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ' }],
    ['collective_relay_enable_builtin', { password: 'пароль-профілю', collective: 'ABCDEFGHIJ' }],
  ], 'явний вибір WAN — лише true; прапорець reviewed з JS не передається (SEC-003)');
  assert.equal(host.collectives.report, undefined, 'однокрокового «Доповісти» більше немає');
});

test('офіс: кольорові емблеми EasyGreen, EasyDoc, EasySlide і двоколірні назви карток', async () => {
  const marks = { easygreen: ['#6f8a3c', '#d9d5c9'], easydoc: ['#2d8cf0', '#cfe4fb'], easyslide: ['#e5141b'] };
  const dom = await read('src/workspace/workspace-dom.js');
  for (const [id, fills] of Object.entries(marks)) {
    const file = await read(`src/brand-art/${id}-mark.svg`);
    assert.match(file, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="/);
    for (const fill of fills) assert.ok(file.includes(`fill="${fill}"`), `${id}: колір ${fill}`);
    assert.doesNotMatch(file, /<image|href|<script|base64|<text/i, `${id}: лише контури`);
    assert.ok(dom.includes(`${id}: { src: new URL('../brand-art/${id}-mark.svg', import.meta.url).href }`), `${id}: емблема через import.meta.url`);
  }
  assert.match(dom, /img\.alt = ''/);
  assert.match(dom, /img\.setAttribute\('aria-hidden', 'true'\)/);
  const shell = await read('src/workspace/workspace.js');
  assert.match(shell, /marked \? 'ws-icon-tile has-mark' : 'ws-icon-tile'/);
  assert.match(shell, /element\('span', 'ws-card-name-easy', 'Easy'\), element\('span', 'ws-card-name-brand', brand\[1\]\)/);
  const depth = await read('src/workspace/workspace-depth.css');
  assert.match(depth, /data-app="easygreen"\] \{ --app: #7f9b46; \}/);
  assert.match(depth, /data-app="easydoc"\] \{ --app: #2d8cf0; \}/);
  assert.match(depth, /data-app="easyslide"\] \{ --app: #e5141b; \}/);
  assert.match(depth, /\.ws-card-name-brand \{ color: var\(--app\); text-transform: uppercase;/);
});

test('EasyFLY, easyPay і easyBASE: плитки-зображення, фон «Середовища»', async () => {
  const dom = await read('src/workspace/workspace-dom.js');
  for (const id of ['easyfly', 'easypay', 'easybase']) {
    assert.ok(dom.includes(`${id}: { src: new URL('../brand-art/${id}-mark.webp', import.meta.url).href, art: true }`), id);
    const art = await readFile(new URL(`../src/brand-art/${id}-mark.webp`, import.meta.url));
    assert.equal(art.subarray(0, 4).toString(), 'RIFF');
    assert.equal(art.subarray(8, 12).toString(), 'WEBP');
    assert.ok(art.length < 40 * 1024, `плитка ${id} легка`);
  }
  const depth = await read('src/workspace/workspace-depth.css');
  assert.match(depth, /data-app="easyfly"\] \{ --app: #f28a1a; \}/);
  assert.match(depth, /data-app="easypay"\] \{ --app: #1fc58a; \}/);
  assert.match(depth, /data-app="easybase"\] \{ --app: #b9c13a; \}/);
  const shell = await read('src/workspace/workspace.js');
  assert.match(shell, /art \? 'ws-icon-tile has-art'/);
  const base = await read('src/workspace/workspace.css');
  assert.match(base, /\.ws-app-page\.ws-easybase-page\{background:[^}]*url\("\.\.\/brand-art\/easybase-bg\.webp"\)/);
  assert.match(await read('src/workspace/easybase/app.js'), /document\.body\.classList\.add\('ws-easybase-page'\)/);
  assert.match(base, /#ws-home\.ws-screen\{background:[^}]*url\("\.\.\/brand-art\/workspace-bg\.webp"\) center\/cover fixed no-repeat/);
  const pattern = await readFile(new URL('../src/brand-art/workspace-bg.webp', import.meta.url));
  assert.equal(pattern.subarray(8, 12).toString(), 'WEBP');
});

test('обкладинки карток: банери модулів Погода, Сонце і Місяць, easyPay, easyBASE, EasyFLY, Колективи (WAN, LAN)', async () => {
  const dom = await read('src/workspace/workspace-dom.js');
  for (const id of ['easyfly', 'easypay', 'easybase', 'sun', 'weather', 'collectives', 'collectives-lan']) {
    const key = id.includes('-') ? `'${id}'` : id;
    assert.ok(dom.includes(`${key}: new URL('./covers/${id}.webp', import.meta.url).href`), `${id}: обкладинка через import.meta.url`);
    const file = await readFile(new URL(`../src/workspace/covers/${id}.webp`, import.meta.url));
    assert.equal(file.subarray(8, 12).toString(), 'WEBP', `${id}: webp`);
    assert.ok(file.length < 60 * 1024, `${id}: легка обкладинка`);
  }
  assert.match(dom, /img\.className = 'ws-card-cover'/);
  const shell = await read('src/workspace/workspace.js');
  assert.match(shell, /\.\.\.\(cover \? \[cover\] : \[spine\]\)/);
});

test('емблеми в редакторах і значках файлів: шапка EasyGreen, завантаження EasySlide/EasyDoc, «Файли» й «Бібліотека», значок вікна', async () => {
  const dom = await read('src/workspace/workspace-dom.js');
  assert.match(dom, /export function fileMark\(doc, appId\)/);
  assert.match(dom, /export function appMarkUrl\(id\)/);
  const files = await read('src/workspace/files.js');
  assert.match(files, /fileMark\(document, file\.app\)/);
  const library = await read('src/workspace/library.js');
  assert.match(library, /fileMark\(document, appForExt\(item\.ext\)\)/);
  const frame = await read('src/workspace/app-frame.js');
  assert.match(frame, /link\.rel = 'icon'/);
  assert.match(frame, /appIcon\(document, app\.id, 72\)/);
  const green = await read('src/workspace/easygreen/easygreen-panel.js');
  assert.match(green, /appIcon\(document, 'easygreen', 22\)/);
  const slide = await read('src/workspace/easyslide/app.js');
  assert.match(slide, /appIcon\(document, 'easyslide', 64\)/);
  const doc = await read('src/public/workspace/easydoc/index.html');
  assert.match(doc, /<img src="\.\/easydoc-mark\.svg" alt=""/);
  assert.equal(await read('src/public/workspace/easydoc/easydoc-mark.svg'), await read('src/brand-art/easydoc-mark.svg'), 'копія емблеми EasyDoc збігається з src/brand-art');
});

test('easyBASE: шапку оболонки сховано, у нього власна чорна шапка з «← Розділи»', async () => {
  const shell = await read('src/workspace/workspace.js');
  const open = shell.slice(shell.indexOf('function openApp('), shell.indexOf('function closeApp('));
  assert.match(open, /view\.dataset\.app = app\.id;/);
  assert.match(open, /if \(app\.id === 'easybase'\) frame\.focus\(\);\n\s*else back\.focus\(\);/);
  const close = shell.slice(shell.indexOf('function closeApp('), shell.indexOf('function hideConfirm('));
  assert.match(close, /delete view\.dataset\.app;/);
  const css = await read('src/workspace/workspace.css');
  assert.match(css, /\.ws-workspace\[data-app="easybase"\] \.ws-appbar\{display:none\}/);
  const app = await read('src/workspace/easybase/app.js');
  assert.match(app, /back\.textContent = '← Розділи';/);
  assert.match(app, /EW_WORKSPACE\?\.requestClose/);
});
