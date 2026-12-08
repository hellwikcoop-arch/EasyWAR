#!/usr/bin/env node
// Збирає src/licenses-data.json для вікна «Ліцензії» (меню «⋯» стартового екрана):
// розділи з файлів CREDITS.md / LICENSES.txt і ліцензії бібліотек (npm-залежності застосунку, Rust-крейти).
// Запуск: node script/licenses.mjs   (Rust-крейти — з `cargo metadata`; без cargo лишаються попередні).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src/licenses-data.json');

export const SOURCES = [
  { file: 'src/public/map-assets/CREDITS.md', title: '3D-карта: висоти, знімки, кордони, лінія зіткнення' },
  { file: 'src/models/CREDITS.md', title: '3D-моделі довідників, переглядача літаків і цілей карти' },
  { file: 'hangar/CREDITS.md', title: 'easyWIKI: ангар і гараж' },
  { file: 'src/ref-art/CREDITS.md', title: 'Силуети й контури' },
  { file: 'src/workspace/easyfly/art/CREDITS.md', title: 'EasyFLY: силует вертольота і шолом' },
  { file: 'src/public/aircraft-3d/LICENSES.txt', title: 'Бібліотеки переглядача літаків', pre: true },
  { file: 'src/public/workspace/easydoc/licenses/NOTICE', title: 'Офіс: EasyDoc (на основі WordCraft, MIT або Apache-2.0)', pre: true },
  { file: 'src/public/workspace/easyslide/licenses/DeckCraft-NOTICE', title: 'Офіс: EasySlide (на основі DeckCraft, MIT або Apache-2.0)', pre: true },
];

// служби, з якими застосунок працює лише на явну дію користувача (своїх файлів CREDITS не мають)
export const SERVICES = { id: 'services', title: 'Онлайн-служби (лише коли ви їх увімкнули)', markdown: [
  '- Погода — Open-Meteo (<https://open-meteo.com/>), дані CC BY 4.0; модуль «Погода» і хмари 3D-карти, лише з дозволеним онлайн-оновленням.',
  '- Онлайн-рельєф і HD-знімки 3D-карти — Mapzen Terrain Tiles (AWS Open Data, SRTM — NASA/USGS, громадське надбання; <https://github.com/tilezen/joerd/blob/master/docs/attribution.md>) і Esri World Imagery (© Esri, Maxar, Earthstar Geographics, дані користувачів GIS), лише з перемикачем «Онлайн HD».',
].join('\n') };

export function readSections(root = ROOT) {
  return [...readFiles(root), SERVICES];
}

function readFiles(root) {
  return SOURCES.filter(s => existsSync(path.join(root, s.file))).map(s => {
    let text = readFileSync(path.join(root, s.file), 'utf8').replace(/\r\n/g, '\n');
    text = text.replace(/^# .*\n+/, '');   // власний заголовок файла замінює назва розділу
    if (s.pre) text = text.split('\n').map(l => l.trim() ? l : '').join('\n');
    return { id: s.file, title: s.title, markdown: text.trim() };
  });
}

function npmLibraries() {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  return Object.keys(pkg.dependencies || {}).sort().map(name => {
    let license = '—', version = '';
    try { const p = JSON.parse(readFileSync(path.join(ROOT, 'node_modules', name, 'package.json'), 'utf8')); license = typeof p.license === 'string' ? p.license : (p.license && p.license.type) || '—'; version = p.version || ''; } catch { /* немає в node_modules */ }
    return { name, version, license };
  });
}

function rustLibraries(prev) {
  try {
    const raw = execFileSync('cargo', ['metadata', '--locked', '--format-version', '1', '--manifest-path', path.join(ROOT, 'src-tauri/Cargo.toml')], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] });
    const meta = JSON.parse(raw);
    const own = new Set(meta.workspace_members);
    const seen = new Map();
    for (const p of meta.packages) if (!own.has(p.id)) seen.set(p.name + '@' + p.version, { name: p.name, version: p.version, license: p.license || (p.license_file ? 'файл ліцензії в пакеті' : '—') });
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  } catch {
    return prev;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  let prev = null;
  try { prev = JSON.parse(readFileSync(OUT, 'utf8')); } catch { /* перший запуск */ }
  const prevRust = prev && prev.libraries ? (prev.libraries.find(g => g.id === 'rust') || {}).items || [] : [];
  const data = {
    sections: readSections(),
    libraries: [
      { id: 'npm', title: 'Бібліотеки інтерфейсу (npm)', items: npmLibraries() },
      { id: 'rust', title: 'Бібліотеки ядра (Rust)', items: rustLibraries(prevRust) },
    ],
  };
  writeFileSync(OUT, JSON.stringify(data, null, 1) + '\n');
  console.log('licenses-data.json:', data.sections.length, 'розділів,', data.libraries.map(g => g.items.length).join(' + '), 'бібліотек');
}
