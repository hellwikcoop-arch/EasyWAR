import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { markdownToHtml, filterLicenses, licensesSummary, escapeHtml } from '../src/licenses-core.js';
import { readSections, SOURCES } from '../script/licenses.mjs';

const data = JSON.parse(readFileSync(new URL('../src/licenses-data.json', import.meta.url), 'utf8'));

test('Markdown ліцензій: заголовки, списки, посилання, код і жирний — без чужого HTML', () => {
  const html = markdownToHtml('## Розділ\n\n- `a.glb` — автор (<https://sketchfab.com/x>), **CC BY 4.0**\n- <img src=x onerror=1> javascript:alert(1)\n\nАбзац https://example.org/a.');
  assert.match(html, /<h4>Розділ<\/h4>/);
  assert.match(html, /<li><code>a\.glb<\/code> — автор \(<a href="https:\/\/sketchfab\.com\/x" target="_blank" rel="noopener noreferrer">/);
  assert.match(html, /<strong>CC BY 4\.0<\/strong>/);
  assert.match(html, /&lt;img src=x onerror=1&gt; javascript:alert\(1\)/);
  assert.doesNotMatch(html, /<img|href="javascript/);
  assert.match(html, /<a href="https:\/\/example\.org\/a"[^>]*>https:\/\/example\.org\/a<\/a>\.<\/p>/);
  assert.equal(escapeHtml('<"&\'>'), '&lt;&quot;&amp;&#39;&gt;');
});

test('пошук у ліцензіях лишає розділи й бібліотеки зі збігом', () => {
  const d = { sections: [{ title: 'A', markdown: 'Chenzoss, CC BY 4.0' }, { title: 'B', markdown: 'інше' }], libraries: [{ id: 'npm', title: 'npm', items: [{ name: 'three', license: 'MIT' }, { name: 'jszip', license: '(MIT OR GPL-3.0-or-later)' }] }] };
  assert.deepEqual(filterLicenses(d, 'chenzoss').sections.map(s => s.title), ['A']);
  assert.deepEqual(filterLicenses(d, 'gpl').libraries[0].items.map(i => i.name), ['jszip']);
  assert.equal(filterLicenses(d, '').sections.length, 2);
  assert.equal(licensesSummary(d), '2 розділів авторів і джерел · 2 бібліотек');
});

test('licenses-data.json збігається з файлами CREDITS (інакше: node script/licenses.mjs)', () => {
  assert.deepEqual(data.sections, readSections());
  const ids = data.sections.map(s => s.id);
  for (const s of SOURCES) assert.ok(ids.includes(s.file), s.file);
  // автори моделей цілей карти й джерела карти, прибрані з підпису під картою, — тут
  const all = JSON.stringify(data.sections);
  for (const w of ['Chenzoss', 'Rudy27', 'FLIGHTCLUB', 'Mapzen', 'Esri World Imagery', 'geoBoundaries', 'OpenStreetMap', 'OCHA', 'DeepStateMap', 'Open-Meteo']) assert.ok(all.includes(w), w);
});

test('усі npm-залежності застосунку й Rust-крейти мають рядок ліцензії', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const npm = data.libraries.find(g => g.id === 'npm').items.map(i => i.name);
  assert.deepEqual(npm, Object.keys(pkg.dependencies).sort());
  const rust = data.libraries.find(g => g.id === 'rust').items;
  assert.ok(rust.length > 100, 'крейти з cargo metadata');
  assert.ok(rust.some(i => i.name === 'tauri'));
  for (const g of data.libraries) for (const it of g.items) assert.ok(it.license && it.license !== '—', `${g.id}: ${it.name}`);
});

test('пункт «Ліцензії» в меню «⋯» стартового екрана, дані вантажаться при відкритті', () => {
  const tools = readFileSync(new URL('../src/launcher-tools.js', import.meta.url), 'utf8');
  const ui = readFileSync(new URL('../src/licenses.js', import.meta.url), 'utf8');
  assert.match(tools, /import '\.\/licenses\.js';/);
  assert.match(ui, /openButton\.textContent = 'Ліцензії'/);
  assert.match(ui, /setAttribute\('role', 'menuitem'\)/);
  assert.match(ui, /await import\('\.\/licenses-data\.json'\)/);
  assert.doesNotMatch(ui, /innerHTML = [^;]*\bs\.markdown\b(?!\))/);
});
