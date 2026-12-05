import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const asset = (name) => new URL(`../src/public/map-assets/${name}`, import.meta.url);
const readSrc = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)];

test('маски покриву (вода й ліси): файли зареєстровано, це PNG не більші за 2048 px для плиток', () => {
  const base = readFileSync(asset('cover.png'));
  assert.equal(base.subarray(1, 4).toString('ascii'), 'PNG');
  assert.deepEqual(pngSize(base), [4096, 2796], 'маска країни збігається із сіткою sat.jpg');
  let withCover = 0;
  for (const file of ['regions.json', 'regions12_east.json', 'cities3d.json']) {
    for (const e of JSON.parse(readFileSync(asset(file), 'utf8'))) {
      if (!e.cover) continue;
      withCover++;
      assert.equal(e.cover, `${e.slug}_cover.png`);
      assert.ok(existsSync(asset(e.cover)), `${e.cover} має існувати`);
      const buf = readFileSync(asset(e.cover));
      const [w, h] = pngSize(buf);
      assert.ok(Math.max(w, h) <= 2100, `${e.cover}: ${w}×${h}`);
      assert.ok(buf.length < 1_200_000, `${e.cover}: до 1,2 МБ`);
    }
  }
  assert.ok(withCover >= 30, `плиток із маскою: ${withCover}`);
  const canopy = readFileSync(asset('forest_canopy.jpg'));
  assert.ok(canopy.length > 5000 && canopy.length < 400_000);
});

test('шейдер карти малює воду й ліс за маскою покриву, кнопки «Вода» і «Ліси» їх вимикають', () => {
  const js = readSrc('map-app.js');
  assert.match(js, /uniform sampler2D uCoverTex; uniform float uCoverOn; uniform float uWaterVis; uniform float uForestVis;/);
  assert.match(js, /if \(uCoverOn\*uWaterVis > 0\.5\)\{ wm = texture2D\(uCoverTex, vUvImg\)\.r; waterMask = smoothstep\(0\.12, 0\.6, wm\); \}/);
  assert.match(js, /float fm = smoothstep\(0\.25, 0\.75, texture2D\(uCoverTex, vUvImg\)\.g\);/);
  assert.match(js, /vec2 fuv = vWorldPos\.xz \* 861\.25;/);
  // маска — двоканальна текстура без колірного простору; її немає на телефоні, а відсутній файл не ламає плитку
  assert.match(js, /try \{ return imageTexture\(await loadImage\(src\), 'покрив', \{rg:true\}\); \}\s*catch \(e\) \{ console\.warn\(src, e\); return null; \}/);
  assert.match(js, /if \(o\.rg\) tex\.format = THREE\.RGFormat;/);
  assert.match(js, /const wt = isMobile \? null : await coverTexture\('cover\.png'\);/);
  assert.match(js, /isMobile \? null : coverTexture\(rg\.cover\)/);
  assert.match(js, /isMobile \? \[null, null\] : await Promise\.all\(\[coverTexture\(c\.cover\), fieldTexture\(c\.fields\)\]\)/);
  // плитка міста, вивантажена під час завантаження, не лишає ні меша, ні текстур
  assert.match(js, /if \(c\.state !== 'loading'\)\{ dropTex\(tex\); dropTex\(cover\); dropTex\(fields\); return; \}/);
  // текстури маски звільняються разом із плиткою
  assert.match(js, /dropCover\(rg\.mesh\.material\);/);
  assert.match(js, /dropCover\(c\.patch\.material\);/);
  assert.match(js, /uniforms\.uWaterVis\.value = waterOn \? 1 : 0;/);
  assert.match(js, /const on = uniforms\.uForestVis\.value < 0\.5; uniforms\.uForestVis\.value = on \? 1 : 0; setPressed\(btnForest, on\);/);
  const html = readSrc('map.html');
  assert.match(html, /<button class="tog" id="t-forest" aria-pressed="true"/);
  assert.match(readSrc('map.css'), /body\.embed #t-water,body\.embed #t-forest,/);
});

test('покрівлі: текстури дахів із Blender кладуться в плані за позицією, кожна категорія має свій тип', () => {
  for (const f of ['roof_tiles.jpg', 'roof_flat.jpg', 'roof_metal.jpg']) {
    const buf = readFileSync(asset(f));
    assert.ok(buf.length > 2000 && buf.length < 200_000, `${f}: ${buf.length} байт`);
  }
  const js = readSrc('map-app.js');
  assert.match(js, /const ROOF_TEX = \['roof_tiles\.jpg', 'roof_flat\.jpg', 'roof_metal\.jpg', 'roof_flat\.jpg', 'roof_metal\.jpg'\];/);
  assert.match(js, /patchBld\(new THREE\.MeshLambertMaterial\(\{color:h, vertexColors:true, flatShading:true\}\), false, true\)/);
  assert.match(js, /texture2D\( map, vBldPos \* ' \+ \(1\/\(SCALE\*ROOF_TILE\)\)\.toFixed\(2\) \+ ' \)/);
  // дороги без атрибута нормалей: лише пласке затінення, інакше освітлення стає NaN
  assert.match(js, /const roadAsphalt = patchRoad\(new THREE\.MeshLambertMaterial\(\{color:'#ffffff', flatShading:true\}\)\);/);
});

test('рілля: маска з кодом напрямку рядів кожного поля, плитка борозен із Blender, кнопка «Поля»', () => {
  const base = readFileSync(asset('fields.png'));
  assert.deepEqual(pngSize(base), [4096, 2796], 'маска ріллі країни збігається із сіткою sat.jpg');
  let withFields = 0;
  for (const file of ['regions.json', 'regions12_east.json', 'cities3d.json']) {
    for (const e of JSON.parse(readFileSync(asset(file), 'utf8'))) {
      if (!e.fields) continue;
      withFields++;
      assert.equal(e.fields, `${e.slug}_fields.png`);
      const [w, h] = pngSize(readFileSync(asset(e.fields)));
      assert.ok(Math.max(w, h) <= 2100, `${e.fields}: ${w}×${h}`);
    }
  }
  assert.ok(withFields >= 30, `плиток із маскою ріллі: ${withFields}`);
  const rows = readFileSync(asset('field_rows.jpg'));
  assert.ok(rows.length > 5000 && rows.length < 400_000);
  const js = readSrc('map-app.js');
  // код напрямку читається потекселно (сусідні поля не змішуються), а м'який край — фільтрованою вибіркою
  assert.match(js, /float code = texelFetch\(uFieldTex, clamp\(ivec2\(vUvImg\*vec2\(ts\)\), ivec2\(0\), ts - 1\), 0\)\.r;/);
  assert.match(js, /float ang = max\(code\*255\.0 - 128\.0, 0\.0\) \/ 127\.0 \* 3\.14159265;/);
  assert.match(js, /tex\.colorSpace = THREE\.NoColorSpace; return tex; \}/);
  assert.match(js, /isMobile \? null : fieldTexture\(rg\.fields\)/);
  assert.match(js, /const on = uniforms\.uFieldVis\.value < 0\.5; uniforms\.uFieldVis\.value = on \? 1 : 0; setPressed\(btnFields, on\);/);
  assert.match(readSrc('map.html'), /<button class="tog" id="t-fields" aria-pressed="true"/);
});

test('трава: відкрита суша поза водою, лісом і ріллею стає луком із плиткою дерну з Blender, кнопка «Трава»', () => {
  const tile = readFileSync(asset('grass_meadow.jpg'));
  assert.ok(tile.length > 5000 && tile.length < 400_000);
  const js = readSrc('map-app.js');
  assert.match(js, /float open = \(1\.0 - smoothstep\(0\.2, 0\.6, cv\.r\)\) \* \(1\.0 - smoothstep\(0\.25, 0\.75, cv\.g\)\) \* \(1\.0 - fieldM\);/);
  assert.match(js, /vec2 guv = vec2\(vWorldPos\.x, vWorldPos\.z\) \* 5741\.7;/);
  assert.match(js, /const on = uniforms\.uGrassVis\.value < 0\.5; uniforms\.uGrassVis\.value = on \? 1 : 0; setPressed\(btnGrass, on\);/);
  assert.match(readSrc('map.html'), /<button class="tog" id="t-grass" aria-pressed="true"/);
});

test('об’ємні дерева: інстанси листяних і хвойних на масці лісу навколо точки огляду, лише зблизька й не на телефоні', () => {
  const js = readSrc('map-app.js');
  assert.match(js, /const Trees = \(\(\) => \{\n  if \(isMobile \|\| EMBED\) return \{update\(\)\{\}\};/);
  assert.match(js, /const R_M = 1500, STEP_M = 14, CAP = 30000;/);
  assert.match(js, /new THREE\.InstancedMesh\(g, mats\[k\], CAP\)/);
  // ділянка під деревом береться з каналу лісу (G) маски покриву найдетальнішої завантаженої плитки
  assert.match(js, /g\[i\] = d\[i\*4 \+ 1\];/);
  assert.match(js, /show = camera\.position\.y < 0\.03 && uniforms\.uForestVis\.value > 0\.5 && \(mode === MODE\.sat \|\| mode === MODE\.map\)/);
  assert.match(js, /HdTiles\.update\(\);\n  Trees\.update\(\);/);
});

test('3D-карта: купчасті хмари на куполі неба — у фотовиглядах і «Мапі», кнопка «Хмари» запам’ятовується', () => {
  const js = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../src/map.html', import.meta.url), 'utf8');
  assert.match(js, /uSkyMix:\{value:1\}, uClouds:\{value:1\}/);
  assert.match(js, /float fbm\(vec2 p\)/);
  assert.match(js, /vec2 cp = d\.xz \/ \(d\.y \+ 0\.10\) \* 1\.6 \+ vec2\(uTime\*0\.012, uTime\*0\.004\);/, 'хмари пливуть із часом');
  assert.match(js, /skyMat\.uniforms\.uSkyMix\.value = photo \|\| mapView \? 1 : 0;/);
  assert.match(js, /localStorage\.setItem\('ukr3d\.clouds', on \? '1' : '0'\)/);
  assert.match(html, /<button class="tog" id="t-clouds" aria-pressed="true"[^>]*>Хмари<\/button>/);
});
