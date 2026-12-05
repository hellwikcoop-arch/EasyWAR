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
  assert.match(js, /isMobile \? null : await coverTexture\(c\.cover\)/);
  // текстури маски звільняються разом із плиткою
  assert.match(js, /dropCover\(rg\.mesh\.material\);/);
  assert.match(js, /dropCover\(c\.patch\.material\);/);
  assert.match(js, /uniforms\.uWaterVis\.value = waterOn \? 1 : 0;/);
  assert.match(js, /const on = uniforms\.uForestVis\.value < 0\.5; uniforms\.uForestVis\.value = on \? 1 : 0; setPressed\(btnForest, on\);/);
  const html = readSrc('map.html');
  assert.match(html, /<button class="tog" id="t-forest" aria-pressed="true"/);
  assert.match(readSrc('map.css'), /body\.embed #t-water,body\.embed #t-forest,/);
});
