#!/usr/bin/env node
// Збирає окремий пакет easyWIKI (ангар і гараж): hangar/EasyWAR_hangar.html, hangar/models/g_*.js,
// hangar/CREDITS.md і самодостатній onboarding-hangar.js разом із маніфестом easywiki.json
// (розмір і SHA-256 кожного файла). Результат — dist-easywiki/EasyWAR-easyWIKI-<версія>.zip,
// який CI додає до випуску поряд з інсталяторами; застосунок перевіряє маніфест при встановленні.
//
//   node script/build_easywiki.mjs [--out dist-easywiki] [--manifest-only]
//
// --manifest-only лише перевіряє файли й пише маніфест (швидка перевірка в CI без 270 МБ архіву).
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import JSZip from 'jszip';
import { build } from 'vite';
import {
  MANIFEST_FILE, PACKAGE_FILES, PACKAGE_GLB, buildManifest, isCardFile, isModelFile, packageFileName,
} from '../src/easywiki-core.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const { values } = parseArgs({
  options: { out: { type: 'string', default: 'dist-easywiki' }, 'manifest-only': { type: 'boolean', default: false } },
});
const outDir = resolve(root, values.out);
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// Самодостатній тур ангара: головна збірка ділить його на спільні chunk-и assets/, яких у пакеті немає.
async function buildOnboarding(dir) {
  await build({
    configFile: false,
    root: join(root, 'src'),
    logLevel: 'warn',
    build: {
      outDir: dir,
      emptyOutDir: true,
      minify: true,
      lib: { entry: join(root, 'src/onboarding-hangar.js'), formats: ['es'], fileName: () => PACKAGE_FILES.onboarding },
    },
  });
  const file = join(dir, PACKAGE_FILES.onboarding);
  const text = readFileSync(file, 'utf8');
  if (/\bimport\s*["'(]|\bfrom\s*["']/.test(text)) throw new Error('onboarding-hangar.js лишився з зовнішніми import');
  return file;
}

async function main() {
  const hangar = join(root, 'hangar');
  const stage = await mkdtemp(join(tmpdir(), 'easywiki-'));
  try {
    const sources = [
      [PACKAGE_FILES.page, join(hangar, 'EasyWAR_hangar.html')],
      [PACKAGE_FILES.credits, join(hangar, 'CREDITS.md')],
      [PACKAGE_FILES.onboarding, await buildOnboarding(stage)],
    ];
    for (const name of readdirSync(join(hangar, 'models')).sort()) {
      const path = `${PACKAGE_FILES.modelsDir}${name}`;
      if (isModelFile(path)) sources.push([path, join(hangar, 'models', name)]);
    }
    // Контури карток вибору й зовнішні GLB (Ка-52), які сторінка читає поряд із собою.
    if (existsSync(join(hangar, 'cards'))) {
      for (const name of readdirSync(join(hangar, 'cards')).sort()) {
        const path = `${PACKAGE_FILES.cardsDir}${name}`;
        if (isCardFile(path)) sources.push([path, join(hangar, 'cards', name)]);
      }
    }
    for (const name of PACKAGE_GLB) {
      const abs = join(root, 'src', 'public', 'aircraft-3d', name);
      if (!existsSync(abs)) throw new Error(`немає ${abs}`);
      sources.push([`${PACKAGE_FILES.glbDir}${name}`, abs]);
    }
    const files = [];
    for (const [path, abs] of sources) {
      files.push({ path, size: statSync(abs).size, sha256: await digest(abs) });
    }
    const manifest = buildManifest({ version, files });
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(`easyWIKI ${version}: ${files.length} файлів, ${(manifest.totalBytes / 1024 ** 2).toFixed(0)} МБ`);
    if (values['manifest-only']) return;

    const zip = new JSZip();
    zip.file(MANIFEST_FILE, JSON.stringify(manifest, null, 2));
    for (const [path, abs] of sources) zip.file(path, createReadStream(abs), { date: new Date(manifest.builtAt) });
    const target = join(outDir, packageFileName(version));
    await new Promise((done, fail) => {
      zip.generateNodeStream({ type: 'nodebuffer', streamFiles: true, compression: 'DEFLATE', compressionOptions: { level: 6 } })
        .pipe(createWriteStream(target))
        .on('finish', done)
        .on('error', fail);
    });
    writeFileSync(`${target}.sha256`, `${await digest(target)}  ${packageFileName(version)}\n`);
    console.log(`${target}: ${(statSync(target).size / 1024 ** 2).toFixed(0)} МБ`);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
