// Окремий пакет easyWIKI: ім'я й адреса файла, маніфест, стан для панелі й контракти збірки.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  HANGAR_PAGE, MANIFEST_FILE, PACKAGE_FILES, allowedPackagePath, buildManifest, compatible, describeStatus,
  downloadUrl, hangarBase, isCardFile, isGlbFile, isModelFile, packageFileName,
} from '../src/easywiki-core.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const sha = 'a'.repeat(64);

test('ім’я пакета й адреса завантаження складаються з версії застосунку', () => {
  assert.equal(packageFileName('2.3.2'), 'EasyWAR-easyWIKI-2.3.2.zip');
  assert.equal(downloadUrl('2.3.2'), 'https://github.com/hellwikcoop-arch/easywar-releases/releases/download/v2.3.2/EasyWAR-easyWIKI-2.3.2.zip');
  assert.throws(() => packageFileName('2.3'), /X\.Y\.Z/);
  assert.throws(() => downloadUrl('../x'), /X\.Y\.Z/);
  assert.ok(compatible('2.3.5', '2.3.1'));
  assert.ok(!compatible('2.4.0', '2.3.1'));
  assert.ok(!compatible(undefined, '2.3.1'));
});

test('у пакет входять лише відомі файли без виходу за межі папки', () => {
  assert.ok(allowedPackagePath(HANGAR_PAGE));
  assert.ok(allowedPackagePath(PACKAGE_FILES.credits));
  assert.ok(allowedPackagePath(PACKAGE_FILES.onboarding));
  assert.ok(allowedPackagePath(MANIFEST_FILE));
  assert.ok(isModelFile('hangar/models/g_t-72b3.js'));
  assert.ok(isCardFile('hangar/cards/a-ka52.webp') && allowedPackagePath('hangar/cards/a-ka52.webp'));
  assert.ok(isGlbFile('hangar/aircraft-3d/ka52.glb') && allowedPackagePath('hangar/aircraft-3d/ka52.glb'));
  for (const bad of ['hangar/models/evil.js', '../onboarding-hangar.js', '/hangar/EasyWAR_hangar.html', 'hangar\\models\\g_x.js', 'hangar/models/g_.js', 'hangar/PROGRESS.md', 'hangar/tools/x.js', 'hangar/cards/evil.js', 'hangar/aircraft-3d/x.bin', '', null]) {
    assert.ok(!allowedPackagePath(bad), String(bad));
  }
});

test('маніфест упорядковує файли, рахує обсяг і вимагає сторінку й тур', () => {
  const files = [
    { path: 'hangar/models/g_test.js', size: 10, sha256: sha },
    { path: PACKAGE_FILES.onboarding, size: 5, sha256: sha },
    { path: HANGAR_PAGE, size: 20, sha256: sha },
  ];
  const manifest = buildManifest({ version: '2.3.2', files, builtAt: '2026-12-04T00:00:00.000Z' });
  assert.equal(manifest.name, 'easyWIKI');
  assert.equal(manifest.totalBytes, 35);
  assert.deepEqual(manifest.files.map((f) => f.path), [HANGAR_PAGE, 'hangar/models/g_test.js', PACKAGE_FILES.onboarding]);
  assert.throws(() => buildManifest({ version: '2.3.2', files: files.slice(0, 2) }), /бракує hangar\/EasyWAR_hangar\.html/);
  assert.throws(() => buildManifest({ version: '2.3.2', files: [...files, { path: 'hangar/tools/x.js', size: 1, sha256: sha }] }), /не належить пакету/);
  assert.throws(() => buildManifest({ version: '2.3.2', files: [...files.slice(0, 2), { path: HANGAR_PAGE, size: 1, sha256: 'xyz' }] }), /sha256/);
  assert.throws(() => buildManifest({ version: '2.3.2', files: [...files, { path: MANIFEST_FILE, size: 1, sha256: sha }] }), /не належить пакету/);
});

test('стан пакета для панелі: браузерна збірка, немає, інша версія, встановлено', () => {
  const web = describeStatus(null, '2.3.2');
  assert.equal(web.state, 'web');
  assert.ok(web.canOpen);
  assert.equal(hangarBase(null, '../'), '../');

  const missing = describeStatus({ installed: false }, '2.3.2');
  assert.equal(missing.state, 'missing');
  assert.ok(!missing.canOpen);
  assert.deepEqual(missing.actions, ['choose']);
  assert.match(missing.text, /EasyWAR-easyWIKI-2\.3\.2\.zip/);
  assert.match(missing.text, /сам нічого не завантажує/);
  assert.equal(missing.url, downloadUrl('2.3.2'));

  const outdated = describeStatus({ installed: true, version: '2.2.0', fileCount: 3, sizeBytes: 10, baseUrl: 'easywiki://localhost/' }, '2.3.2');
  assert.equal(outdated.state, 'outdated');
  assert.deepEqual(outdated.actions, ['choose', 'remove']);
  assert.match(outdated.text, /2\.3\.x/);
  assert.equal(hangarBase({ installed: true, baseUrl: 'easywiki://localhost' }, '../'), 'easywiki://localhost/');

  const ready = describeStatus({ installed: true, version: '2.3.2', fileCount: 114, sizeBytes: 347453872 }, '2.3.2');
  assert.equal(ready.state, 'ready');
  assert.deepEqual(ready.actions, ['remove']);
  assert.match(ready.text, /114 файлів, 331 МБ/);
  assert.equal(hangarBase({ installed: true, baseUrl: null }, './'), './');
});

test('скрипт збирання пише маніфест пакета з усіма моделями ангара', { timeout: 120_000 }, async () => {
  const out = await mkdtemp(join(tmpdir(), 'easywiki-test-'));
  try {
    await promisify(execFile)(process.execPath, ['script/build_easywiki.mjs', '--manifest-only', '--out', out], { cwd: new URL('..', import.meta.url) });
    const manifest = JSON.parse(await readFile(join(out, MANIFEST_FILE), 'utf8'));
    const version = JSON.parse(await read('package.json')).version;
    assert.equal(manifest.version, version);
    const paths = manifest.files.map((f) => f.path);
    assert.ok(paths.includes(HANGAR_PAGE) && paths.includes(PACKAGE_FILES.onboarding) && paths.includes(PACKAGE_FILES.credits));
    assert.ok(paths.filter(isModelFile).length >= 100, 'моделі гаража й ангара');
    assert.ok(paths.every(allowedPackagePath));
    assert.ok(manifest.totalBytes > 200 * 1024 * 1024);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test('збірка й застосунок: hangar/ не копіюється в dist, команди пакета зареєстровані', async () => {
  const cfg = await read('vite.config.js');
  assert.match(cfg, /EASYWAR_EMBED_EASYWIKI/);
  assert.match(cfg, /if \(!EMBED_EASYWIKI\) return;/);
  assert.match(await read('package.json'), /"build:easywiki": "node script\/build_easywiki\.mjs"/);
  assert.match(await read('.gitignore'), /^dist-easywiki\/$/m);
  const commands = ['get_easywiki_status', 'install_easywiki_package', 'remove_easywiki_package'];
  const buildRs = await read('src-tauri/build.rs');
  const libRs = await read('src-tauri/src/lib.rs');
  const caps = JSON.parse(await read('src-tauri/capabilities/default.json'));
  for (const command of commands) {
    assert.match(buildRs, new RegExp(`"${command}"`), command);
    assert.match(libRs, new RegExp(`^\\s+${command},?$`, 'm'), command);
    assert.ok(caps.permissions.includes(`allow-${command.replaceAll('_', '-')}`), command);
  }
  assert.match(libRs, /pub mod easywiki;/);
  assert.match(await read('src-tauri/src/easywiki.rs'), /fn install_from_zip/);
  const hub = await read('src/guides/hub.js');
  assert.match(hub, /easywikiStatus\(\)/);
  assert.match(hub, /renderPackagePanel/);
  assert.match(await read('src/guides/index.html'), /id="package"/);
  assert.match(await read('src/ref-wiki.js'), /canOpenHangar\(status\)/);
  // Сторінка пакета відкривається у вікні через власну схему (рішення власника 04.12.2026):
  // кадр дозволений у CSP обох конфігурацій, а Rust віддає файли лише з папки пакета.
  const conf = JSON.parse(await read('src-tauri/tauri.conf.json'));
  for (const key of ['csp', 'devCsp']) {
    assert.match(conf.app.security[key], /frame-src 'self' https:\/\/dimap\.live easywiki: http:\/\/easywiki\.localhost;/, key);
  }
  assert.match(libRs, /register_uri_scheme_protocol\(easywiki::SCHEME/);
  assert.match(await read('src-tauri/src/easywiki.rs'), /pub fn resolve_request/);
  assert.match(await read('src-tauri/src/desktop_shell.rs'), /"easywiki\.localhost"/);
  const workflow = await read('.github/workflows/desktop-build.yml');
  assert.match(workflow, /npm run build:easywiki/);
  assert.match(workflow, /dist-easywiki\/\*\.zip/);
});
