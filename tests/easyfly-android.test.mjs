// Android-проєкт EasyFLY (android/): оболонка WebView навколо спільної офлайн-сторінки
// ios/EasyFLY/Web/EasyFLY.html. Текстові контракти: без дозволів, без мережі, без резервних копій.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const exists = p => existsSync(new URL(`../${p}`, import.meta.url));
const ACTIVITY = 'android/app/src/main/java/ua/easywar/easyfly/MainActivity.java';

test('android: проєкт Gradle на місці, сторінка спільна з iOS', () => {
  for (const p of ['android/settings.gradle', 'android/build.gradle', 'android/app/build.gradle', 'android/gradlew',
    'android/gradle/wrapper/gradle-wrapper.properties', 'android/app/src/main/AndroidManifest.xml', ACTIVITY,
    'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png', 'android/README.md', 'ios/EasyFLY/Web/EasyFLY.html']) {
    assert.ok(exists(p), p);
  }
  assert.match(read('android/app/build.gradle'), /assets\.srcDirs \+= \["\.\.\/\.\.\/ios\/EasyFLY\/Web"\]/);
  assert.match(read('android/.gitignore'), /local\.properties/);
  assert.match(read('android/.gitignore'), /\*\.keystore/);
});

test('android: маніфест без дозволів і без резервних копій', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.doesNotMatch(manifest, /<uses-permission/);
  assert.match(manifest, /android:allowBackup="false"/);
  assert.match(read('android/app/src/main/res/xml/data_extraction_rules.xml'), /<cloud-backup>[\s\S]*<exclude domain="root" \/>/);
});

test('android: WebView відкриває лише вбудований файл і блокує мережу', () => {
  const src = read(ACTIVITY);
  assert.match(src, /PAGE = "file:\/\/\/android_asset\/EasyFLY\.html"/);
  assert.match(src, /setBlockNetworkLoads\(true\)/);
  assert.match(src, /setAllowUniversalAccessFromFileURLs\(false\)/);
  assert.match(src, /setSafeBrowsingEnabled\(false\)/);
  assert.match(src, /return !isAllowed\(request\.getUrl\(\)\.toString\(\)\)/);
  assert.match(src, /new WebResourceResponse\("text\/plain", "utf-8", 403/);
  assert.doesNotMatch(src, /https?:\/\/(?!schemas\.android\.com)/);
  // Збереження копії: перехоплення <a download href="blob:"> з src/mobile/easyfly/main.js.
  assert.match(read('src/mobile/easyfly/main.js'), /el\('a', \{ href: url, download: name, hidden: true \}\)/);
  assert.match(src, /HTMLAnchorElement\.prototype\.click/);
  assert.match(src, /ACTION_CREATE_DOCUMENT/);
  assert.match(src, /ACTION_OPEN_DOCUMENT/);
});

test('android: CI збирає APK, проганяє емулятор і оновлює лише тестовий пре-реліз', () => {
  const wf = read('.github/workflows/easyfly-android.yml');
  assert.match(wf, /branches: \[claude\/easyfly-ios\]/);
  assert.match(wf, /permissions:\n  contents: read/);
  // Публікує лише пре-реліз easyfly-android-test, не Latest, тільки після зеленого прогону.
  const releases = wf.match(/gh release (create|delete|upload|edit) "?\$?\w+"?/g) || [];
  assert.deepEqual(releases, ['gh release delete "$TAG"', 'gh release create "$TAG"']);
  assert.match(wf, /TAG: easyfly-android-test/);
  assert.match(wf, /--prerelease --latest=false/);
  assert.match(wf, /if: success\(\) && github\.event_name == 'push' && github\.ref == 'refs\/heads\/claude\/easyfly-ios'/);
  assert.match(wf, /npm run build:easyfly-ios[\s\S]*git diff --quiet -- ios\/EasyFLY\/Web/);
  assert.match(wf, /\.\/gradlew --no-daemon -PeasyflyVersionCode=\$\{\{ github\.run_number \}\} lint assembleDebug/);
  assert.match(wf, /android\/ci\/smoke\.sh/);
  const smoke = read('android/ci/smoke.sh');
  for (const s of ['Створити сховище', 'FATAL EXCEPTION', 'android.permission.INTERNET', 'report.md', 'font_scale', 'webview-probe.mjs']) assert.ok(smoke.includes(s), s);
});

test('android: після перестворення активності сторінка вантажиться наново, а не з restoreState', () => {
  const src = read(ACTIVITY);
  assert.doesNotMatch(src, /webView\.(restoreState|saveState)\(/);
  assert.match(src, /webView\.loadUrl\(PAGE\);/);
});
