import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  HD_SOURCES,
  lonLatToTile,
  pickHdZoom,
  tileToBbox,
  visibleTileSpecs,
} from '../src/map-hd-tiles-core.js';

test('lonLatToTile та tileToBbox: Київ потрапляє всередину свого тайлу Web Mercator на z12…z18', () => {
  const lon = 30.5234, lat = 50.4501;
  for (const z of [12, 14, 16, 18]) {
    const { x, y } = lonLatToTile(lon, lat, z);
    const [lon0, lon1, lat0, lat1] = tileToBbox(x, y, z);
    assert.ok(lon >= lon0 && lon <= lon1, `z${z}: lon у межах [${lon0}, ${lon1}]`);
    assert.ok(lat >= lat0 && lat <= lat1, `z${z}: lat у межах [${lat0}, ${lat1}]`);
  }
});

test('pickHdZoom: повертає 0 на висоті огляду й плавно піднімає зум при наближенні', () => {
  assert.equal(pickHdZoom(12), 0);
  assert.equal(pickHdZoom(5), 0);
  assert.equal(pickHdZoom(1.5), 12);
  assert.equal(pickHdZoom(0.35), 14);
  assert.equal(pickHdZoom(0.08), 16);
  assert.equal(pickHdZoom(0.02, 18), 18);
  assert.equal(pickHdZoom(0.01, 17), 17);
  assert.equal(pickHdZoom(0.01, 19), 19);
});

test('visibleTileSpecs: формує кільце тайлів від центру назовні й відсікає поза межами України', () => {
  const bounds = { lon0: 21.9, lon1: 40.5, lat0: 44.05, lat1: 52.5 };
  const kyiv = visibleTileSpecs(30.52, 50.45, 15, 1, bounds);
  assert.equal(kyiv.length, 9);
  assert.equal(kyiv[0].dist2, 0);
  assert.ok(kyiv[kyiv.length - 1].dist2 >= kyiv[1].dist2);

  const outside = visibleTileSpecs(0, 0, 15, 1, bounds);
  assert.equal(outside.length, 0);
});

test('HD_SOURCES: лише Esri-джерела без API-ключа; Google Map Tiles API (ключ у localStorage) прибрано', () => {
  assert.deepEqual(Object.keys(HD_SOURCES).sort(), ['esri', 'esri_clarity']);
  assert.equal(HD_SOURCES.esri.needsKey, false);
  assert.match(HD_SOURCES.esri.tileUrl(15, 19160, 10984), /^https:\/\/server\.arcgisonline\.com\/.*\/15\/10984\/19160$/);
  assert.equal(HD_SOURCES.esri_clarity.needsKey, false);
  assert.match(HD_SOURCES.esri_clarity.tileUrl(15, 19160, 10984), /^https:\/\/clarity\.maptiles\.arcgis\.com\/.*\/15\/10984\/19160$/);
  for (const src of Object.values(HD_SOURCES)) {
    assert.equal(src.needsKey, false, `${src.id}: джерела з ключем заборонені (секрети не зберігаються у localStorage)`);
    assert.doesNotMatch(src.tileUrl(12, 1, 1), /googleapis|key=/);
  }
});

test('у коді 3D-мапи немає Google-плиток і ключа API: лише очищення застарілого запису localStorage', () => {
  const core = readFileSync(new URL('../src/map-hd-tiles-core.js', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../src/map.html', import.meta.url), 'utf8');
  assert.doesNotMatch(core, /google/i);
  assert.doesNotMatch(html, /google|hd-key/i);
  assert.doesNotMatch(js, /googleapis|setItem\('ukr3d\.googleKey'/);
  assert.match(js, /localStorage\.removeItem\('ukr3d\.googleKey'\)/);
});

test('local-first: онлайн HD-знімки вимкнені за замовчуванням у map.html та map-app.js', () => {
  const html = readFileSync(new URL('../src/map.html', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(html, /<button class="tog" id="t-hd" aria-pressed="false"/);
  assert.match(html, /<input id="hd-on" type="checkbox">/);
  assert.doesNotMatch(html, /<input id="hd-on"[^>]*checked/);
  assert.match(js, /const HdTiles = \(\(\) => \{[\s\S]*?let enabled = false;/);
});

test('HD-тайли вирізають базову поверхню й грубіші тайли під собою і вантажаться трьома кільцями', () => {
  const js = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  // кожна грубіша поверхня відсікається під тоншою: база — всі дірки, внутрішнє кільце HD — жодної
  assert.match(js, /uniform vec4 uHoles\[96\]; uniform vec4 uHoleZ4\[24\]; uniform int uHoleN; uniform int uHdN; uniform float uMyZ;/);
  // поза «Супутником» HD-тайли сховано, тож і дірок у рельєфі вони не ріжуть
  assert.match(js, /holesShown = enabled && uniforms\.uMode\.value === MODE\.sat;/);
  assert.match(js, /int lim = uHoleMode == 0 \? uHoleN : uHoleMode == 1 \? uFineN : uHoleMode == 2 \? uCityN : uHdN; for \(int i = 0; i < 96; i\+\+\)\{ if \(i >= lim\) break; if \(uHoleMode == 4\)\{ vec4 zq = uHoleZ4\[i\/4\];/);
  assert.match(js, /const all = hdHoles\.concat\(cityHoles, fineHoles, coarseHoles\)\.slice\(0, 96\);/);
  assert.match(js, /patchMaterial\(tex, 4, lift, spec\.bbox\)\);[^\n]*\n\s*mesh\.material\.uniforms\.uMyZ = \{value:spec\.z\};/);
  assert.match(js, /entry\.hole = rectUv\(\{tl:toPlate\(lon0, lat1\), br:toPlate\(lon1, lat0\)\}, 0\);/);
  // тайли впорядковано від найтоншого зуму; кільця поточного зуму, на два й на чотири рівні грубіші
  assert.match(js, /\.filter\(t => t\.hole\)\.sort\(\(a, b\) => b\.z - a\.z\)/);
  assert.match(js, /for \(const zc of \[z - 2, z - 4\]\) if \(zc >= src\.minZoom\) want\.push\(\.\.\.visibleTileSpecs\(_q\[0\], _q\[1\], zc, r, META\)\);/);
  // вибір користувача запам'ятовується лише на цьому пристрої й лише після явного ввімкнення
  assert.match(js, /localStorage\.setItem\('ukr3d\.hdOn', '1'\)/);
  assert.match(js, /localStorage\.getItem\('ukr3d\.hdOn'\) === '1'\) setEnabled\(true, false\)/);
});

test('HD-тайли вантажаться картинкою (img-src), а не fetch: connect-src застосунку не пускає хости тайлів', () => {
  const js = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  const hd = js.slice(js.indexOf('const HdTiles = (() => {'), js.indexOf('const HdTiles = (() => {') + 12000);
  assert.match(hd, /await corsImage\(url,/);
  assert.doesNotMatch(hd, /\bfetch\(url/);
  const conf = readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8');
  for (const id of Object.keys(HD_SOURCES)){
    const host = new URL(HD_SOURCES[id].tileUrl(10, 600, 340)).origin;
    assert.ok(conf.includes(host), `img-src має дозволяти ${host}`);
  }
});
