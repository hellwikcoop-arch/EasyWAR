// Xcode-проєкт EasyFLY для iPhone (ios/): нативна оболонка SwiftUI + WKWebView навколо офлайн-збірки
// EasyFLY.html. Перевіряє, що проєкт посилається на свої файли, сторінка самодостатня, а оболонка
// не виходить у мережу. Збірку в Xcode тут не перевірити (Linux): лише текстові контракти.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { leftoverReferences } from '../script/build_easyfly_html.mjs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const exists = p => existsSync(new URL(`../${p}`, import.meta.url));

test('ios: проєкт Xcode містить код, ресурси, значок і спільну схему', () => {
  for (const p of [
    'ios/EasyFLY.xcodeproj/project.pbxproj',
    'ios/EasyFLY.xcodeproj/xcshareddata/xcschemes/EasyFLY.xcscheme',
    'ios/EasyFLY/EasyFLYApp.swift',
    'ios/EasyFLY/EasyFLYWebView.swift',
    'ios/EasyFLY/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png',
    'ios/EasyFLY/Web/EasyFLY.html',
    'ios/README.md',
  ]) assert.ok(exists(p), p);
  const pbx = read('ios/EasyFLY.xcodeproj/project.pbxproj');
  for (const name of ['EasyFLYApp.swift in Sources', 'EasyFLYWebView.swift in Sources', 'Assets.xcassets in Resources', 'EasyFLY.html in Resources']) {
    assert.ok(pbx.includes(name), name);
  }
  assert.match(pbx, /PRODUCT_BUNDLE_IDENTIFIER = com\.hellwikcoop\.easyfly;/);
  assert.match(pbx, /CODE_SIGN_STYLE = Automatic;/);
  // Команду (Team) обирає власник у Xcode: у репозиторії її немає.
  assert.doesNotMatch(pbx, /DEVELOPMENT_TEAM = [A-Z0-9]{10};/);
  // Кожен ідентифікатор, на який посилається проєкт, оголошено.
  const ids = new Set(pbx.match(/\b[0-9A-F]{24}\b/g));
  const declared = new Set([...pbx.matchAll(/^\t\t([0-9A-F]{24})(?: \/\*.*?\*\/)? = \{/gm)].map(m => m[1]));
  for (const id of ids) assert.ok(declared.has(id), `не оголошено ${id}`);
});

test('ios: EasyFLY.html самодостатній і без мережевих адрес', () => {
  const html = read('ios/EasyFLY/Web/EasyFLY.html');
  assert.match(html, /EasyFLY \(EasyWAR [^)]+\) standalone/);
  assert.deepEqual(leftoverReferences(html), []);
  const urls = (html.match(/https?:\/\/[^\s"'`)<>]+/g) || []).filter(u => !u.startsWith('http://www.w3.org/'));
  assert.deepEqual(urls, []);
  assert.doesNotMatch(html, /rel="(?:manifest|icon|apple-touch-icon)"/);
});

test('ios: оболонка блокує мережу і відкриває лише вбудований файл', () => {
  const swift = read('ios/EasyFLY/EasyFLYWebView.swift');
  assert.match(swift, /url-filter":"\^\(https\?\|wss\?\|ftp\):\/\//);
  assert.match(swift, /\["file", "blob", "data", "about"\]\.contains\(scheme\) \? \.allow : \.cancel/);
  assert.match(swift, /loadFileURL\(page, allowingReadAccessTo:/);
  assert.match(swift, /websiteDataStore = \.default\(\)/);
  assert.match(swift, /UIActivityViewController/);
  assert.doesNotMatch(swift, /URLSession|https?:\/\//);
});

test('ios: npm-скрипт оновлює вбудовану сторінку', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts['build:easyfly-ios'], 'node script/build_easyfly_html.mjs --out ios/EasyFLY/Web');
});

test('ios: CI збирає на macOS, проганяє симулятор і оновлює лише тестовий пре-реліз', () => {
  const wf = read('.github/workflows/easyfly-ios.yml');
  assert.match(wf, /branches: \[claude\/easyfly-ios\]/);
  assert.match(wf, /permissions:\n  contents: read/);
  const releases = wf.match(/gh release (create|delete|upload|edit) "?\$?\w+"?/g) || [];
  assert.deepEqual(releases, ['gh release delete "$TAG"', 'gh release create "$TAG"']);
  assert.match(wf, /TAG: easyfly-ios-test/);
  assert.match(wf, /--prerelease --latest=false/);
  assert.match(wf, /if: success\(\) && github\.event_name == 'push' && github\.ref == 'refs\/heads\/claude\/easyfly-ios'/);
  assert.match(wf, /npm run build:easyfly-ios[\s\S]*git diff --quiet -- ios\/EasyFLY\/Web/);
  assert.match(wf, /CODE_SIGNING_ALLOWED=NO/);
  assert.match(wf, /ios\/ci\/smoke\.sh/);
  const smoke = read('ios/ci/smoke.sh');
  for (const s of ['EasyFLY', 'DiagnosticReports', 'ocr.swift', 'report.md']) assert.ok(smoke.includes(s), s);
});
