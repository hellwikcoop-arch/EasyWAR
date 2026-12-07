import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { MAX_HOSTS, canOpen, hostsToText, normalizeSettings, parseHostsText, settingsFromForm, statusLabel } from '../src/workspace/delta/delta-core.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Delta: розбір поля доменів без порожніх і дублікатів', () => {
  assert.deepEqual(parseHostsText(' Portal.Example.org\n\nportal.example.org.\n*.files.example.org, a.example.org;b.example.org '), ['portal.example.org', '*.files.example.org', 'a.example.org', 'b.example.org']);
  assert.equal(hostsToText(['a.example.org', 'b.example.org']), 'a.example.org\nb.example.org');
  assert.equal(hostsToText(null), '');
  assert.equal(MAX_HOSTS, 16);
});

test('Delta: налаштування з форми й нормалізація, типово вимкнено', () => {
  assert.deepEqual(settingsFromForm({ enabled: 1, hostsText: 'a.example.org', startUrl: ' https://a.example.org/ ' }), { enabled: true, hosts: ['a.example.org'], startUrl: 'https://a.example.org/' });
  assert.deepEqual(normalizeSettings(null), { enabled: false, hosts: [], startUrl: '' });
  assert.deepEqual(normalizeSettings({ enabled: 'yes', hosts: ['a.example.org', 5], startUrl: 7 }), { enabled: false, hosts: ['a.example.org'], startUrl: '' });
});

test('Delta: «Відкрити» лише коли ввімкнено, є домени й сторінка, і є Tauri', () => {
  const on = { enabled: true, hosts: ['a.example.org'], startUrl: 'https://a.example.org/' };
  assert.equal(canOpen(on, true), true);
  assert.equal(canOpen(on, false), false);
  assert.equal(canOpen({ ...on, enabled: false }, true), false);
  assert.equal(canOpen({ ...on, hosts: [] }, true), false);
  assert.equal(statusLabel(on, true), 'Увімкнено: 1 домен');
  assert.equal(statusLabel({ ...on, hosts: ['a.example.org', 'b.example.org'] }, true), 'Увімкнено: 2 доменів');
  assert.equal(statusLabel(on, false), 'Лише в настільному застосунку EasyWAR');
  assert.equal(statusLabel({}, true), 'Вимкнено');
});

test('Delta: вікно браузера ізольоване — жодна capability, incognito, лише дозволені переходи, без завантажень', async () => {
  const rust = await read('src-tauri/src/delta_browser.rs');
  assert.match(rust, /pub const WINDOW_LABEL: &str = "delta-browser";/);
  assert.match(rust, /\.incognito\(true\)/);
  assert.match(rust, /\.devtools\(cfg!\(debug_assertions\)\)/);
  assert.match(rust, /\.on_navigation\(move \|url\| is_allowed\(url, &nav_hosts\)\)/);
  assert.match(rust, /NewWindowResponse::Deny/);
  assert.match(rust, /\.on_download\(\|_webview, _event\| false\)/);
  assert.doesNotMatch(rust, /initialization_script/);
  for (const file of ['default.json', 'office-editor.json']) {
    const cap = JSON.parse(await read(`src-tauri/capabilities/${file}`));
    assert.ok(!(cap.windows ?? []).includes('delta-browser'), `${file}: не для вікна браузера`);
    assert.equal(cap.remote, undefined, `${file}: без віддалених адрес`);
  }
  const conf = JSON.parse(await read('src-tauri/tauri.conf.json'));
  assert.doesNotMatch(conf.app.security.csp, /delta/i, 'CSP головного вікна не розширено');
  const app = await read('src/workspace/delta/app.js');
  assert.doesNotMatch(app, /localStorage|clipboard/, 'жодного програмного містка даних');
});
