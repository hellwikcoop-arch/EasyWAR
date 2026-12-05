import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isRelayShareText, relaySummary, relaySyncText, relayTransport,
} from '../src/workspace/collectives/secure-core.js';

test('relaySummary: без налаштування — вимкнено', () => {
  assert.equal(relaySummary(null).state, 'off');
  assert.equal(relaySummary(undefined).state, 'off');
  assert.deepEqual(relaySummary(null).lines, []);
});

test('relaySummary: адреса, останній обмін, черга', () => {
  const summary = relaySummary({ url: 'https://r.example.workers.dev', lastSyncAt: '2026-12-05T10:15:00Z', outbox: 2 });
  assert.equal(summary.state, 'on');
  const text = summary.lines.join('\n');
  assert.ok(text.includes('https://r.example.workers.dev'));
  assert.ok(text.includes('Останній обмін: 05.12.2026'));
  assert.ok(text.includes('У черзі: 2'));
  assert.match(text, /Останній обмін: 05\.12\.2026 \d\d:\d\d/);
});

test('relaySummary: обміну ще не було', () => {
  const summary = relaySummary({ url: 'https://r.example.workers.dev', lastSyncAt: null, outbox: 0 });
  assert.ok(summary.lines.join('\n').includes('Останній обмін: ще не було'));
  assert.ok(summary.lines.join('\n').includes('У черзі: 0'));
});

test('relaySyncText: надіслано й отримано', () => {
  assert.equal(relaySyncText({ allowed: true, sent: 1, received: 2, rejected: 0 }), 'Надіслано 1, отримано 2');
  assert.equal(relaySyncText({ allowed: true, sent: 1, received: 2, rejected: 1 }), 'Надіслано 1, отримано 2, відхилено 1');
});

test('relaySyncText: відкладені й пропущені не є відмовою', () => {
  const text = relaySyncText({ allowed: true, sent: 0, received: 3, rejected: 0, pending: 2, skipped: 1 });
  assert.equal(text, 'Надіслано 0, отримано 3, очікують перевірки 2, пропущено 1 (прийдуть із пакетом оновлення)');
  assert.ok(!text.includes('відхилено'));
  assert.equal(relaySyncText({ allowed: true, sent: 0, received: 0, rejected: 0, pending: 0, skipped: 0 }), 'Надіслано 0, отримано 0');
  assert.equal(relaySyncText({ allowed: true, sent: 1, received: 0, pending: 4 }), 'Надіслано 1, отримано 0, очікують перевірки 4');
});

test('relaySyncText: відмова — повідомлення вузла', () => {
  assert.equal(relaySyncText({ allowed: false, code: 'unreachable', message: 'вузол недоступний' }), 'вузол недоступний');
  assert.equal(relaySyncText({ allowed: false, code: 'x' }), 'Обмін не відбувся (x).');
});

test('isRelayShareText', () => {
  assert.equal(isRelayShareText('EWRELAY1.abc'), true);
  assert.equal(isRelayShareText('  EWRELAY1.\nabc'), true);
  assert.equal(isRelayShareText('EWSYNC1.abc'), false);
  assert.equal(isRelayShareText(null), false);
});

test('relayTransport: ретранслятор лише коли увімкнено', () => {
  assert.equal(relayTransport({ url: 'https://r.example.workers.dev' }), 'relay');
  assert.equal(relayTransport(null), 'lan');
});

test('«Оновити таблицю»: помилка ретранслятора не зупиняє імпорт пакета й збирання таблиці', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/workspace/collectives/app.js', import.meta.url), 'utf8');
  const start = source.indexOf('function refreshForm(fp)');
  const end = source.indexOf('// Ретранслятор колективу:', start);
  assert.ok(start > 0 && end > start);
  const form = source.slice(start, end);
  const relayAt = form.indexOf('relaySync(');
  const importAt = form.indexOf("syncImport(password, pack.value)");
  const loadAt = form.indexOf('await loadTable(password, fp, !withPack)');
  assert.ok(relayAt > 0 && importAt > relayAt && loadAt > importAt);
  // Автоперевірка вбудованого сервера — один раз на дію: без пакета через `tableRead(refresh)`,
  // з пакетом її вже зробив `syncImport`. Інші перезбирання таблиці її не просять.
  assert.match(source, /async function loadTable\(password, fp, refresh = false\)/);
  assert.equal((source.match(/loadTable\([^)]*, (?:true|!withPack)\)/g) || []).length, 1);
  // Виклик ретранслятора обгорнуто в try/catch, що показує текст помилки й іде далі.
  const guarded = form.slice(0, importAt);
  assert.match(guarded, /try\s*\{[^}]*relaySync\([^}]*\}\s*catch\s*\(/);
  assert.match(guarded, /catch \(error\) \{[^}]*relayResult = `Ретранслятор:/);
});
