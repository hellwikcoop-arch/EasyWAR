// Межі областей і кордон на 2D-карті: дані локальні, назви збігаються з центрами DIMAP, перетворення лінійне.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const read = name => readFile(new URL('../src/' + name, import.meta.url), 'utf8');
const ctx = { globalThis: {} };
vm.runInNewContext(await read('public/map-borders.js'), ctx);
const B = ctx.globalThis.EWBorders;
const data = JSON.parse(await read('public/map-assets/oblast-borders.json'));

test('файл меж: 27 одиниць з назвами центрів областей, кільця в межах України', async () => {
  const centers = JSON.parse(await read('public/map-assets/oblasts.json')).map(item => item[0]);
  const names = data.oblasts.map(item => item.name);
  assert.equal(names.length, 27);
  for (const name of centers) assert.ok(names.includes(name), name);
  assert.ok(names.includes('м. Київ') && names.includes('м. Севастополь'));
  for (const item of data.oblasts) for (const ring of item.rings) {
    assert.ok(ring.length >= 8 && ring.length % 2 === 0, item.name);
    for (let i = 0; i < ring.length; i += 2) assert.ok(ring[i] > 22 && ring[i] < 40.5 && ring[i + 1] > 44 && ring[i + 1] < 52.5, item.name);
  }
  assert.ok(data.country.length >= 2);
  assert.match(data.source, /OpenStreetMap/);
});

test('контури збираються один раз і шукаються за назвою з «область» чи без', () => {
  const paths = B._build(data);
  assert.ok(paths.country.startsWith('M') && paths.all.length > 1000);
  assert.equal(B._norm('Харківська область'), B._norm('Харківська'));
  assert.ok(paths.byName[B._norm('Харківська область')].d.endsWith('Z'));
  assert.ok(paths.byName[B._norm('м. Київ')]);
  assert.deepEqual(Object.keys(B._build(null).byName), []);
});

test('матриця «градуси → пікселі» відповідає проєкції карти і відкидає вироджену', () => {
  const project = (lon, lat) => ({ x: 10 + lon * 3, y: 500 - lat * 7 });
  assert.deepEqual([...B._matrix(project)], [3, 0, 0, -7, 10, 500]);
  assert.equal(B._matrix(() => ({ x: 1, y: 1 })), null);
  assert.equal(B._matrix(null), null);
});

test('райони: 139 одиниць з областю, пошук за назвою з «район» і перевіркою області', async () => {
  const raions = JSON.parse(await read('public/map-assets/raion-borders.json'));
  assert.equal(raions.raions.length, 139);
  const oblasts = new Set(data.oblasts.map(item => item.name));
  for (const item of raions.raions) { assert.ok(oblasts.has(item.oblast), item.oblast); assert.ok(item.rings.length && item.rings[0].length >= 8, item.name); }
  assert.match(raions.source, /COD-AB/);
  assert.equal(B._findRaion('Бахмутський район', 'Донецька область'), null, 'до завантаження районів немає');
  B._setRaions(raions);
  assert.equal(B._findRaion('Бахмутський район', 'Донецька область').name, 'Бахмутський');
  assert.equal(B._findRaion('Бахмутський р-н', '').oblast, 'Донецька');
  assert.equal(B._findRaion('Бахмутський район', 'Сумська область'), null);
  assert.equal(B._findRaion('Тестова громада', ''), null);
});

test('обидві сторінки підключають шар меж до карти, а DIMAP бере з нього контури тривог', async () => {
  for (const page of ['air.html', 'rocket.html']) {
    const html = await read(page);
    assert.match(html, /<script src="\.\/map-borders\.js"><\/script>\n<script src="\.\/dimap-layer-core\.js">/);
    assert.match(html, /if \(window\.EWBorders\) EWBorders\.paint\(svg, /);
  }
  const layer = await read('public/dimap-layer.js');
  assert.match(layer, /EWBorders\.paintZones\(svg, project, view\.zones/);
  const script = await read('public/map-borders.js');
  assert.doesNotMatch(script, /https?:\/\/(?!www\.w3\.org)/, 'жодних мережевих адрес');
});

test('базове положення карти — уся Україна: 2D-карта обох сторінок і 3D-карта', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const page of ['air.html', 'rocket.html']) {
    const html = await readFile(new URL(`../src/${page}`, import.meta.url), 'utf8');
    const m = /UA = \{ w: ([\d.]+), e: ([\d.]+), s: ([\d.]+), n: ([\d.]+) \}/.exec(html);
    assert.ok(m, `${page}: рамка України у fitMap`);
    const [w, e, s2, n] = m.slice(1).map(Number);
    assert.ok(w < 22.2 && e > 40.2 && s2 < 44.4 && n > 52.3, `${page}: рамка охоплює країну з Кримом`);
  }
  const app = await readFile(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(focusId == null\)\{ homeIdle = true; flyTo = \{from:camera\.position\.clone\(\), to:HOME\.pos\.clone\(\)/);
  // уся Україна з Кримом влазить у будь-яке вікно: у високому чи вузькому кадрі домашня камера відходить назад
  assert.match(app, /function fitHome\(\)\{/);
  assert.match(app, /fitHome\(\); if \(homeIdle && !flyTo/);
});
