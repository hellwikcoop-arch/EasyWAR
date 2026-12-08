// Збереження документа теки easyBASE (src/workspace/easybase/easybase-store.js): відкладений запис у
// дані профілю `tables.easybase.<id теки>`, уподобання `tables.easybase-ui`, закриті дані профілю —
// розклад у пам'яті документа з приміткою. Несправжні профіль і таймери; дані — вигадані.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { SAVE_DELAY, createEasybaseStore, createMemory, forgetFolderDocument } from '../src/workspace/easybase/easybase-store.js';
import { DOC_MSG, UI_KEY, docKey, serialize } from '../src/workspace/easybase/easybase-doc-core.js';
import { defaultState } from '../src/workspace/easybase/easybase-state-core.js';

const TODAY = '2026-12-07';
const FOLDER = 'folder-00aa';
const KEY = docKey(FOLDER);
const LOCKED = 'дані профілю заблоковані: увійдіть у профіль';

function fakeProfile({ available = true, locked = false, failWrites = false, data = {} } = {}) {
  const store = new Map(Object.entries(data));
  const calls = [];
  return {
    calls,
    store,
    get available() { return available; },
    async read(key) {
      calls.push(['read', key]);
      if (locked) throw new Error(LOCKED);
      return store.has(key) ? { key, value: store.get(key), modified: '' } : null;
    },
    async write(key, value) {
      calls.push(['write', key]);
      if (locked || failWrites) throw new Error(LOCKED);
      if (typeof value !== 'string' || !value) throw new Error('Порожнє значення не записується.');
      store.set(key, value);
      return '2026-12-07T10:00:00Z';
    },
    async remove(key) {
      calls.push(['remove', key]);
      if (locked) throw new Error(LOCKED);
      return store.delete(key);
    },
  };
}

function fakeTimers() {
  let next = 1;
  const pending = new Map();
  return {
    pending,
    setTimeout(fn, ms) { const id = next++; pending.set(id, { fn, ms }); return id; },
    clearTimeout(id) { pending.delete(id); },
    run() { const all = [...pending.values()]; pending.clear(); for (const { fn } of all) fn(); },
  };
}

const withHeading = (state, heading) => ({ ...state, layout: { ...state.layout, heading } });
const writes = profile => profile.calls.filter(call => call[0] === 'write');

test('load: запису немає — типовий розклад без примітки; є — стан і ревізія з документа', async () => {
  const empty = createEasybaseStore({ profile: fakeProfile(), folderId: FOLDER, today: TODAY, memory: createMemory() });
  const first = await empty.load();
  assert.deepEqual([first.status, first.note, first.locked, first.revision], ['empty', null, false, 0]);
  assert.deepEqual(first.state.layout, defaultState(TODAY).layout);

  const saved = JSON.stringify(serialize(defaultState(TODAY), { folderId: FOLDER, revision: 7 }));
  const store = createEasybaseStore({ profile: fakeProfile({ data: { [KEY]: saved } }), folderId: FOLDER, today: TODAY, memory: createMemory() });
  const loaded = await store.load();
  assert.deepEqual([loaded.status, loaded.revision, store.revision, store.locked], ['ok', 7, 7, false]);

  const broken = createEasybaseStore({ profile: fakeProfile({ data: { [KEY]: '{не json' } }), folderId: FOLDER, today: TODAY, memory: createMemory() });
  const bad = await broken.load();
  assert.deepEqual([bad.status, bad.note, broken.note], ['corrupted', DOC_MSG.corrupted, DOC_MSG.corrupted]);
});

test('save: кілька змін поспіль — один запис після паузи, ревізія зростає з кожним записом', async () => {
  const profile = fakeProfile();
  const timers = fakeTimers();
  const store = createEasybaseStore({ profile, folderId: FOLDER, today: TODAY, timers, memory: createMemory() });
  const { state } = await store.load();
  store.save(withHeading(state, 1));
  store.save(withHeading(state, 2));
  store.save(state);
  assert.equal(timers.pending.size, 1, 'один таймер');
  assert.equal([...timers.pending.values()][0].ms, SAVE_DELAY);
  assert.equal(writes(profile).length, 0, 'до паузи нічого не записано');
  timers.run();
  await store.flush();
  assert.deepEqual(writes(profile), [['write', KEY]]);
  const doc = JSON.parse(profile.store.get(KEY));
  assert.deepEqual([doc.format, doc.folderId, doc.revision], ['easywar.easybase-folder', FOLDER, 1]);
  await store.saveNow(state);
  assert.equal(JSON.parse(profile.store.get(KEY)).revision, 2);
  assert.equal(store.revision, 2);
  await store.flush();
  assert.equal(writes(profile).length, 2, 'без відкладеного flush нічого не пише');
});

test('saveNow (рішення вкладки «Файли»): записує без паузи й знімає відкладений таймер — запис не чекає на нього', async () => {
  const profile = fakeProfile();
  const timers = fakeTimers();
  const store = createEasybaseStore({ profile, folderId: FOLDER, today: TODAY, timers, memory: createMemory() });
  const { state } = await store.load();
  store.save(withHeading(state, 1));
  assert.equal(timers.pending.size, 1);
  const decided = { ...state, decisions: { ...state.decisions, roles: { 'навчальний розрахунок.xlsx|бр|звання': 'confirmed' } } };
  const done = store.saveNow(decided);
  assert.equal(timers.pending.size, 0, 'відкладений запис не лишився чекати');
  await done;
  assert.deepEqual(writes(profile), [['write', KEY]], 'один запис, без таймера');
  assert.deepEqual(JSON.parse(profile.store.get(KEY)).decisions.roles, { 'навчальний розрахунок.xlsx|бр|звання': 'confirmed' });
  timers.run();
  await store.flush();
  assert.equal(writes(profile).length, 1, 'нічого не дописано пізніше');
});

test('dispose: відкладене записується одразу, таймер знято', async () => {
  const profile = fakeProfile();
  const timers = fakeTimers();
  const store = createEasybaseStore({ profile, folderId: FOLDER, today: TODAY, timers, memory: createMemory() });
  const { state } = await store.load();
  store.save(state);
  await store.dispose();
  assert.equal(timers.pending.size, 0);
  assert.deepEqual(writes(profile), [['write', KEY]]);
});

test('закриті дані профілю: розклад у пам’яті документа й примітка', async () => {
  const memory = createMemory();
  const profile = fakeProfile({ locked: true });
  const store = createEasybaseStore({ profile, folderId: FOLDER, today: TODAY, memory });
  const loaded = await store.load();
  assert.equal(DOC_MSG.locked, 'Розклад дашборда не збережеться: дані профілю закриті. Увійдіть у профіль із паролем.');
  assert.deepEqual([loaded.locked, loaded.note, store.locked, store.note], [true, DOC_MSG.locked, true, DOC_MSG.locked]);
  await store.saveNow(withHeading(loaded.state, 1));
  assert.equal(writes(profile).length, 0, 'у закритий профіль не пишемо');
  const again = createEasybaseStore({ profile, folderId: FOLDER, today: TODAY, memory });
  const back = await again.load();
  assert.equal(back.revision, 1, 'той самий документ (вікно) бачить збережене в пам’яті');
  assert.equal(back.note, DOC_MSG.locked);

  const none = createEasybaseStore({ profile: fakeProfile({ available: false }), folderId: FOLDER, today: TODAY, memory: createMemory() });
  assert.equal(none.locked, true);
  assert.equal((await none.load()).note, DOC_MSG.locked);
});

test('запис відмовив — сховище переходить на пам’ять і раз повідомляє примітку', async () => {
  const notes = [];
  const memory = createMemory();
  const profile = fakeProfile({ failWrites: true });
  const store = createEasybaseStore({ profile, folderId: FOLDER, today: TODAY, memory, onNote: text => notes.push(text) });
  const { state } = await store.load();
  assert.equal(store.locked, false);
  await store.saveNow(state);
  assert.deepEqual([store.locked, store.note], [true, DOC_MSG.locked]);
  await store.saveNow(state);
  assert.deepEqual(notes, [DOC_MSG.locked], 'примітка — один раз');
  assert.equal(writes(profile).length, 1, 'після відмови в профіль більше не пишемо');
  assert.ok(memory.docs.has(FOLDER));
});

test('уподобання інтерфейсу: { motion } у tables.easybase-ui, закритий профіль — у пам’яті', async () => {
  const profile = fakeProfile();
  const store = createEasybaseStore({ profile, folderId: FOLDER, today: TODAY, memory: createMemory() });
  assert.deepEqual(await store.loadUi(), { motion: 'auto' });
  assert.deepEqual(await store.saveUi({ motion: 'off', extra: 'x' }), { motion: 'off' });
  assert.equal(profile.store.get(UI_KEY), '{"motion":"off"}');
  assert.deepEqual(await store.loadUi(), { motion: 'off' });
  const memory = createMemory();
  const closed = createEasybaseStore({ profile: fakeProfile({ locked: true }), folderId: FOLDER, today: TODAY, memory });
  await closed.saveUi({ motion: 'off' });
  assert.deepEqual(await closed.loadUi(), { motion: 'off' });
  assert.equal(UI_KEY, 'tables.easybase-ui');
});

test('forgetFolderDocument: прибирає документ теки з профілю й пам’яті, тихо без профілю', async () => {
  const memory = createMemory();
  memory.docs.set(FOLDER, serialize(defaultState(TODAY), { folderId: FOLDER, revision: 1 }));
  const profile = fakeProfile({ data: { [KEY]: '{}', 'tables.easybase.folder-00bb': '{}' } });
  assert.equal(await forgetFolderDocument(profile, FOLDER, { memory }), true);
  assert.deepEqual([...profile.store.keys()], ['tables.easybase.folder-00bb']);
  assert.equal(memory.docs.has(FOLDER), false);
  assert.equal(await forgetFolderDocument(fakeProfile({ locked: true }), FOLDER, { memory }), false);
  assert.equal(await forgetFolderDocument(fakeProfile({ available: false }), FOLDER, { memory }), false);
  assert.equal(await forgetFolderDocument(profile, 'НЕ ТАК', { memory }), false);
});

test('текст: без мережі й сховищ браузера', async () => {
  const source = await readFile(new URL('../src/workspace/easybase/easybase-store.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|WebSocket|https:\/\//);
  assert.match(source, /import \{ DOC_MSG, UI_KEY, cleanUi, deserialize, docKey, serialize \} from '\.\/easybase-doc-core\.js';/);
});
