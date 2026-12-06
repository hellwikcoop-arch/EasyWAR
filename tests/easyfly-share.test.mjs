// EasyFLY → колектив, частина 2а: що йде, коли йде і що бачить «Колективи». Лише синтетичні дані
// (демо-набір EasyFLY); мережі й Tauri немає — host підставний.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createDemo, DEMO_TODAY } from '../src/workspace/easyfly/fly-demo.js';
import {
  SHARE_DELAY_MS, SHARE_ME_KEY, SHARE_RETRY_MS, SHARE_SENT_KEY, normalizeShareMe, sharePayload, shareChanges, shareDelivered,
  shareSnapshot, shareStatus,
} from '../src/workspace/easyfly/share-core.js';
import { createShareSync } from '../src/workspace/easyfly/share.js';
import { shareView } from '../src/workspace/collectives/secure-core.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('знімок — лише дані «я»: строки й медицина, без відпусток, позначок і польотів', () => {
  const data = createDemo();
  const snap = shareSnapshot(data, DEMO_TODAY);
  assert.ok(snap['ПМО: строк'], 'медицина');
  assert.ok(snap['Стаття 205: строк'], 'чергові строки');
  assert.ok(Object.keys(snap).every(key => /: (строк|пройдено)$|^Наліт/.test(key)), Object.keys(snap).join());
  const text = JSON.stringify(snap);
  for (const leave of data.leaves) assert.ok(!text.includes(leave.id));
  assert.ok(!/відпуст|позначк|політ /i.test(text));
  // Відпустки й позначки календаря не впливають на знімок.
  const changed = structuredClone(data);
  changed.leaves = [];
  changed.marks = [];
  assert.deepEqual(shareSnapshot(changed, DEMO_TODAY), snap);
  // Без «я» нічого не йде.
  changed.unit.settings = { ...changed.unit.settings, mePersonId: null };
  assert.equal(shareSnapshot(changed, DEMO_TODAY), null);
});

test('зміни: лише різне, зникле — порожнє «стало»', () => {
  assert.deepEqual(shareChanges(null, { 'ОВП: строк': '01.01.2027' }), [{ what: 'ОВП: строк', before: '', after: '01.01.2027' }]);
  assert.deepEqual(shareChanges({ a: '1', b: '2' }, { a: '1', b: '3' }), [{ what: 'b', before: '2', after: '3' }]);
  assert.deepEqual(shareChanges({ a: '1' }, {}), [{ what: 'a', before: '1', after: '' }]);
  assert.deepEqual(shareChanges({ a: '1' }, { a: '1' }), []);
});

test('текст для Rust: без ПІБ чи без змін — нічого; керуючі символи прибрано', () => {
  const changes = [{ what: 'ОВП: строк', before: '', after: '01.01.2027' }];
  assert.equal(sharePayload({ name: '' }, changes, '20.10.2026'), null);
  assert.equal(sharePayload({ name: 'Тестенко Тест' }, [], '20.10.2026'), null);
  const payload = JSON.parse(sharePayload({ name: ' Тестенко\nТест ', rank: 'капітан' }, changes, '20.10.2026'));
  assert.deepEqual(payload, { who: 'Тестенко Тест', rank: 'капітан', when: '20.10.2026', changes });
  assert.deepEqual(normalizeShareMe({ name: 'x'.repeat(300) }).name.length, 200);
});

test('стан передачі: пароль після входу, частково, надіслано', () => {
  const base = { desktop: true, hasMe: true, hasName: true, pending: true, result: null, sentAt: '', error: '' };
  assert.equal(shareStatus({ ...base, desktop: false }).kind, 'off');
  assert.equal(shareStatus({ ...base, demo: true }).text, 'Демо-дані нікуди не передаються.');
  assert.equal(shareStatus({ ...base, hasName: false }).kind, 'no-name');
  assert.equal(shareStatus({ ...base, result: { code: 'needs-password', collectives: [] } }).kind, 'needs-password');
  const partial = shareStatus({ ...base, result: { code: 'ok', collectives: [{ collective: 'A', queued: false, sent: 0, code: 'share-no-table' }] } });
  assert.equal(partial.kind, 'partial');
  assert.match(partial.text, /командир ще не підключив/);
  assert.equal(shareStatus({ ...base, pending: false, sentAt: '20.10.2026 о 10:00' }).text, 'Надіслано 20.10.2026 о 10:00.');
  assert.equal(shareDelivered({ code: 'ok', collectives: [{ queued: true }] }), true);
  assert.equal(shareDelivered({ code: 'ok', collectives: [] }), false);
});

function fakeHost({ reply = { code: 'ok', collectives: [{ collective: 'A', queued: true, sent: 1, code: 'ok' }] }, me = { name: 'Тестенко Тест', rank: 'капітан' } } = {}) {
  // Як profile_data_*: значення — лише текст.
  const store = new Map([[SHARE_ME_KEY, JSON.stringify(me)]]);
  const calls = [];
  return {
    calls,
    store,
    host: {
      profile: {
        read: async key => (store.has(key) ? { key, value: store.get(key) } : null),
        write: async (key, value) => {
          assert.equal(typeof value, 'string', 'профіль приймає лише текст');
          store.set(key, value);
        },
      },
      easyflyShare: { push: async (changes, force) => { calls.push({ changes: JSON.parse(changes), force }); return typeof reply === 'function' ? reply() : reply; } },
    },
  };
}

function fakeTimers() {
  const timers = [];
  return {
    timers,
    setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    clearTimer: t => { if (t) t.live = false; },
    fire: async () => { const t = timers.filter(x => x.live).pop(); t.live = false; await t.fn(); },
  };
}

test('зміни йдуть самі після паузи; передане запам’ятовується, повтор не йде', async () => {
  const { host, calls, store } = fakeHost();
  const doc = { data: createDemo(), today: DEMO_TODAY, demo: false, stored: true };
  const clock = fakeTimers();
  const share = createShareSync({ host, getDoc: () => doc, now: () => new Date('2026-10-20T10:00:00Z'), ...clock });
  await share.load();
  share.changed();
  assert.equal(clock.timers.at(-1).ms, SHARE_DELAY_MS);
  assert.equal(calls.length, 0, 'до паузи нічого не йде');
  await clock.fire();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].force, false);
  assert.equal(calls[0].changes.who, 'Тестенко Тест');
  assert.ok(calls[0].changes.changes.length > 0);
  assert.ok(JSON.parse(store.get(SHARE_SENT_KEY)).snapshot['ПМО: строк']);
  // Без нових змін «Оновити зараз» нічого не шле.
  await share.pushNow();
  assert.equal(calls.length, 1);
  assert.equal(share.status().kind, 'sent');
});

test('демо-дані й дані без ПІБ нікуди не йдуть', async () => {
  for (const [doc, me] of [
    [{ data: createDemo(), today: DEMO_TODAY, demo: true, stored: false }, { name: 'Тестенко Тест' }],
    [{ data: createDemo(), today: DEMO_TODAY, demo: false, stored: true }, { name: '' }],
  ]) {
    const { host, calls } = fakeHost({ me });
    const share = createShareSync({ host, getDoc: () => doc, ...fakeTimers() });
    await share.load();
    await share.pushNow();
    assert.equal(calls.length, 0);
  }
});

test('без пароля цього входу й при «зарано» зміни лишаються ненадісланими', async () => {
  const { host, calls, store } = fakeHost({ reply: { code: 'needs-password', collectives: [] } });
  const doc = { data: createDemo(), today: DEMO_TODAY, demo: false, stored: true };
  const clock = fakeTimers();
  const share = createShareSync({ host, getDoc: () => doc, ...clock });
  await share.load();
  await share.pushNow();
  assert.equal(calls[0].force, true);
  assert.equal(store.has(SHARE_SENT_KEY), false);
  assert.equal(share.status().kind, 'needs-password');

  const late = fakeHost({ reply: { code: 'too-soon', collectives: [] } });
  const clock2 = fakeTimers();
  const again = createShareSync({ host: late.host, getDoc: () => doc, ...clock2 });
  await again.load();
  await again.pushNow();
  assert.equal(late.store.has(SHARE_SENT_KEY), false);
  assert.equal(clock2.timers.at(-1).ms, SHARE_RETRY_MS, 'повтор після обмеження частоти');
});

test('«Колективи»: питання згоди, пароль після входу, одержувачі засновника', () => {
  const members = [
    { fingerprint: 'F1', name: 'Командир', me: false, founder: true },
    { fingerprint: 'P1', name: 'Пілот', me: true, founder: false },
  ];
  const ask = shareView({ asked: false, granted: false, unlocked: false, founder: false, tableReady: false, recipients: [] }, members, 'Ескадрилья');
  assert.equal(ask.mode, 'ask');
  assert.match(ask.status, /Ділитися з колективом «Ескадрилья» даними EasyFLY/);
  assert.ok(ask.notes.some(note => /засновник іншого колективу, зміни його пілотів і змінені клітинки таблиць вашої теки теж підуть сюди/.test(note)), '2в видно до згоди');
  const locked = shareView({ asked: true, granted: true, unlocked: false, founder: false, tableReady: false, recipients: ['F1'] }, members);
  assert.equal(locked.mode, 'locked');
  assert.ok(locked.notes.some(note => /ще не підключив EasyFLY/.test(note)));
  assert.ok(locked.notes.some(note => note === 'Отримують: Командир.'));
  assert.deepEqual(locked.candidates, [], 'пілот не позначає одержувачів');
  assert.equal(shareView({ asked: true, granted: false, unlocked: false, founder: false, tableReady: true, recipients: [] }, members).mode, 'off');

  const founderMembers = [
    { fingerprint: 'F1', name: 'Командир', me: true, founder: true },
    { fingerprint: 'Z1', name: 'Заступник', me: false, founder: false },
    { fingerprint: 'P1', name: '', me: false, founder: false },
  ];
  const founder = shareView({ asked: true, granted: true, unlocked: true, founder: true, tableReady: true, recipients: ['F1', 'Z1'] }, founderMembers);
  assert.equal(founder.mode, 'on');
  assert.deepEqual(founder.candidates, [
    { fingerprint: 'Z1', name: 'Заступник', checked: true },
    { fingerprint: 'P1', name: 'Учасник без імені', checked: false },
  ]);
  assert.ok(founder.notes.includes('Отримують: Заступник.'), 'себе засновник у переліку не бачить');
  assert.equal(shareView(null, founderMembers), null);
});

test('обгортки host: EasyFLY лише передає зміни, пароль іде тільки з «Колективів»', async () => {
  const hostSource = await read('src/workspace/workspace-host.js');
  assert.match(hostSource, /const easyflyShare = invoke && appEntry\.id === 'easyfly'/);
  const easyfly = hostSource.slice(hostSource.indexOf('const easyflyShare'), hostSource.indexOf('const workspaceSync'));
  assert.match(easyfly, /invoke\('collective_share_push', \{ changes: String\(changes \?\? ''\), force: force === true \}\)/);
  assert.doesNotMatch(easyfly, /password/);
  for (const command of ['collective_share_state', 'collective_share_consent_set', 'collective_share_recipients_set', 'collective_share_recipients_refresh']) {
    assert.match(hostSource, new RegExp(`invoke\\('${command}'`), command);
  }
  // Знімок і ПІБ — у профілі, не у файлі .easyfly; демо-документ не передається.
  const share = await read('src/workspace/easyfly/share.js');
  assert.match(share, /doc\.stored && !doc\.demo/);
  const app = await read('src/workspace/easyfly/app.js');
  assert.match(app, /share\.changed\(\);/);
  assert.match(app, /const flushAll = \(\) => \{ flush\(\); share\.flush\(\); \};/);
});
