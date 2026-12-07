import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createStartState } from '../src/launcher-start-state.js';

// Підробки EWProfiles і invoke; лише синтетичні назви файлів.
const fakeProfiles = (modules = null, files = {}) => ({
  cardShown: id => !modules || modules.includes(id),
  tableState: slot => ({ profileOpen: true, fileName: files[slot] || '' }),
});
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
};
const customShown = state => state.card('custom').shown;

test('без invoke (браузер) лічильник ВЛАСН невідомий, картка схована, підписка спрацьовує', async () => {
  const state = createStartState({ profiles: () => fakeProfiles() });
  let calls = 0;
  state.subscribe(() => { calls += 1; });
  await state.reloadCustom();
  assert.deepEqual(state.custom(), { known: false, count: 0 });
  assert.equal(customShown(state), false);
  assert.equal(calls, 1);
  assert.deepEqual(state.cards().filter(card => card.shown).map(card => card.number), ['01', '02', '03', '04', '05', '06']);
});

test('профіль і таблиці беруться з EWProfiles; без EWProfiles усе видно, профілі «в застосунку»', async () => {
  const state = createStartState({ profiles: () => fakeProfiles(['air', 'dshv'], { air: 'synthetic-air.xlsx' }) });
  assert.deepEqual(state.cards().filter(card => card.shown).map(card => card.id), ['air', 'dshv']);
  assert.equal(state.card('air').status.label, 'ПІДКЛЮЧЕНО');
  assert.equal(state.card('dshv').status.label, 'ОЧІКУЄ ТАБЛИЦЮ');
  assert.equal(state.card('sso'), null, 'ССО в моделі немає');
  const bare = createStartState();
  assert.equal(bare.cards().filter(card => card.shown).length, 6);
  assert.equal(bare.card('air').status.file, 'Профілі доступні в застосунку');
  assert.deepEqual(bare.table(''), { profileApi: false, profileOpen: false, fileName: '' });
});

test('лічильник ВЛАСН: ≥1 модуль показує картку, помилка читання — ні', async () => {
  let reply = [{ id: 'm1' }, { id: 'm2' }];
  let fail = false;
  const calls = [];
  const invoke = async (cmd, args) => {
    calls.push([cmd, args]);
    if (fail) throw new Error('немає профілю');
    return reply;
  };
  const state = createStartState({ profiles: () => fakeProfiles(), invoke });
  await state.reloadCustom();
  assert.deepEqual(calls[0], ['list_dashboard_modules', { branch: 'custom' }]);
  assert.deepEqual(state.custom(), { known: true, count: 2 });
  assert.equal(customShown(state), true);
  assert.equal(state.card('custom').status.file, '2 модулі SQLite');
  reply = [];
  await state.reloadCustom();
  assert.equal(customShown(state), false);
  fail = true;
  await state.reloadCustom();
  assert.deepEqual(state.custom(), { known: false, count: 0 });
});

test('пізня відповідь старого читання не перезаписує нову', async () => {
  const replies = [];
  const invoke = () => { const d = deferred(); replies.push(d); return d.promise; };
  const state = createStartState({ profiles: () => fakeProfiles(), invoke });
  const first = state.reloadCustom();
  const second = state.reloadCustom();
  replies[1].resolve([]);
  await second;
  assert.deepEqual(state.custom(), { known: true, count: 0 });
  replies[0].resolve([{ id: 'старий' }, { id: 'профіль' }]);
  await first;
  assert.deepEqual(state.custom(), { known: true, count: 0 }, 'відповідь першого читання відкинуто');
});

test('зміна профілю скидає лічильник до відповіді; той самий профіль — ні', async () => {
  const replies = [];
  const invoke = () => { const d = deferred(); replies.push(d); return d.promise; };
  const state = createStartState({ profiles: () => fakeProfiles(), invoke });
  const seen = [];
  state.subscribe(() => seen.push(customShown(state)));
  const a = state.profileChanged('A');
  replies[0].resolve([{ id: 'x' }]);
  await a;
  assert.equal(customShown(state), true);
  const again = state.profileChanged('A');
  assert.equal(customShown(state), true, 'той самий профіль: картка не блимає');
  replies[1].resolve([{ id: 'x' }]);
  await again;
  const b = state.profileChanged('B');
  assert.equal(customShown(state), false, 'інший профіль: старий лічильник не діє');
  replies[2].resolve([{ id: 'y' }, { id: 'z' }]);
  await b;
  assert.deepEqual(state.custom(), { known: true, count: 2 });
  assert.deepEqual(seen, [false, true, true, true, false, true], 'subscribe викликається після кожної зміни');
});

test('subscribe повертає відписку', async () => {
  const state = createStartState();
  let calls = 0;
  const off = state.subscribe(() => { calls += 1; });
  await state.reloadCustom();
  off();
  await state.reloadCustom();
  assert.equal(calls, 1);
});

test('спільний екземпляр слухає зміну профілю й повернення на стартовий екран; у src немає радарних ключів вигляду', async () => {
  const src = await readFile(new URL('../src/launcher-start-state.js', import.meta.url), 'utf8');
  assert.match(src, /export function startState\(\) \{\n  if \(shared\) return shared;/);
  assert.match(src, /typeof window\.__TAURI_INTERNALS__\?\.invoke === 'function'/);
  assert.match(src, /import\('@tauri-apps\/api\/core'\)/);
  assert.match(src, /if \(mine !== seq\) return;/);
  // Перша ew-profiles-changed може прийти до створення стану (local-profiles.js імпортується раніше):
  // спільний екземпляр сам один раз читає лічильник ВЛАСН, інакше в Tauri вона з'явиться лише після
  // наступної зміни профілю чи повернення з модуля.
  assert.match(src, /\n  void shared\.reloadCustom\(\);\n  return shared;\n\}/);
  const columns = await readFile(new URL('../src/launcher-columns.js', import.meta.url), 'utf8');
  assert.match(columns, /const state = startState\(\);/);
  assert.doesNotMatch(columns, /data-start-view|hud-view-seg|createRadarScope/);
});
