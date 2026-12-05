import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { SPEED_KMH, COAST_MAX_S, BLEND_S, modelKind, speedKmh, destination, fixTime, coast, turnDeg, blendPose, bankDeg, hash01 } from '../src/map-flight-core.js';
import { FLIGHT_GLB, FLIGHT_MODELS, attachFlightGlb, buildFlightModel } from '../src/map-flight-models.js';
import { loadGlbScene } from './helpers/glb-scene.mjs';
import { Box3, Vector3 } from 'three';

test('тип моделі для кожного типу цілі шару', () => {
  assert.equal(modelKind('shahed'), 'shahed');
  assert.equal(modelKind('reactive_shahed'), 'jetshahed');
  assert.equal(modelKind('cruise_missile'), 'cruise');
  assert.equal(modelKind('missile'), 'ballistic');
  assert.equal(modelKind('kab'), 'kab');
  assert.equal(modelKind('avia'), 'plane');
  assert.equal(modelKind('fpv'), 'fpv');
  assert.equal(modelKind('drone'), 'uav');
  assert.equal(modelKind(''), 'uav');
});

test('швидкість: з повідомлення, якщо правдоподібна, інакше типова', () => {
  assert.equal(speedKmh({ kind: 'shahed', speed: 200 }), 200);
  assert.equal(speedKmh({ kind: 'shahed', speed: 0 }), SPEED_KMH.shahed);
  assert.equal(speedKmh({ kind: 'shahed', speed: 5000 }), SPEED_KMH.shahed);
  assert.equal(speedKmh({ kind: 'cruise_missile' }), SPEED_KMH.cruise_missile);
  assert.ok(SPEED_KMH.missile > SPEED_KMH.cruise_missile && SPEED_KMH.cruise_missile > SPEED_KMH.shahed);
});

test('точка за курсом і відстанню: на північ і на схід', () => {
  const n = destination(30, 50, 0, 111.32);
  assert.ok(Math.abs(n.lat - 51) < 1e-9 && Math.abs(n.lon - 30) < 1e-9);
  const e = destination(30, 50, 90, 10), km = (e.lon - 30) * 111.32 * Math.cos(50 * Math.PI / 180);
  assert.ok(Math.abs(km - 10) < 1e-6 && Math.abs(e.lat - 50) < 1e-9);
});

test('час точки: спостереження, якщо правдоподібне, інакше прийом', () => {
  const now = 1_700_000_000_000;
  assert.equal(fixTime(now - 30000, now), now - 30000);
  assert.equal(fixTime(now - 600000, now), now);
  assert.equal(fixTime(now + 60000, now), now);
  assert.equal(fixTime(null, now), now);
});

test('між оновленнями ціль летить курсом зі своєю швидкістю й не далі COAST_MAX_S', () => {
  const fix = { lon: 30, lat: 50, t: 0, bearing: 0, speed: 180 };
  const p = coast(fix, 10000);
  assert.ok(Math.abs((p.lat - 50) * 111.32 - 0.5) < 1e-9, '180 км/год за 10 с — 0,5 км');
  const far = coast(fix, 3600000), cap = coast(fix, COAST_MAX_S * 1000);
  assert.deepEqual(far, cap);
  assert.deepEqual(coast(fix, -5000), { lon: 30, lat: 50 });
});

test('плавний перехід на нову точку: без стрибка на початку, точно в кінці, поворот найкоротшим шляхом', () => {
  const from = { lon: 30, lat: 50, bearing: 350 }, to = { lon: 30.1, lat: 50.1, bearing: 10 };
  assert.deepEqual(blendPose(from, to, 0), { lon: 30, lat: 50, bearing: 350 });
  const end = blendPose(from, to, 1);
  assert.ok(Math.abs(end.lon - 30.1) < 1e-12 && Math.abs(end.bearing - 10) < 1e-9);
  const mid = blendPose(from, to, 0.5).bearing;
  assert.ok(mid < 1e-9 || mid > 359.999, 'посередині — північ, а не південь');
  assert.equal(turnDeg(350, 10), 20); assert.equal(turnDeg(10, 350), -20); assert.equal(turnDeg(0, 180), 180);
  assert.ok(BLEND_S > 1 && BLEND_S < 5);
});

test('крен у повороті обмежений, у ракет і КАБ його немає', () => {
  assert.ok(bankDeg(5, 'shahed') > 0 && bankDeg(-5, 'shahed') < 0);
  assert.equal(bankDeg(100, 'shahed'), 35);
  assert.equal(bankDeg(10, 'ballistic'), 0);
  assert.equal(hash01('a'), hash01('a')); assert.ok(hash01('a') >= 0 && hash01('a') < 1);
});

test('моделі збираються для кожного типу, мають розмах, довжину й реальний масштаб', () => {
  for (const k of FLIGHT_MODELS) {
    const m = buildFlightModel(k, { glb: false });
    let meshes = 0; m.group.traverse(o => { if (o.isMesh) meshes++; });
    assert.ok(meshes >= 3, k);
    assert.ok(m.span > 0.2 && m.span < 20 && m.length > 0.2 && m.length < 25, k);
  }
  assert.ok(buildFlightModel('shahed').spin, 'у Шахеда крутиться гвинт');
  assert.ok(buildFlightModel('ballistic').trail && buildFlightModel('ballistic').flame, 'за ракетою факел і слід');
  for (const k of new Set(['shahed', 'jetshahed', 'cruise', 'ballistic', 'kab', 'plane', 'uav', 'fpv'].map(modelKind))) assert.ok(k);
});

test('карта малює цілі шару 3D-моделями, що летять між оновленнями', () => {
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /from '\.\/map-flight-core\.js'/);
  assert.match(app, /from '\.\/map-flight-models\.js'/);
  assert.match(app, /syncFleet\(targets\)/);
  assert.match(app, /if \(fleet\.size \|\| trailGeo\.drawRange\.count\) fly\(\)/);
  assert.match(app, /n\.className = 'mk'/);
  // здалеку й у 2D (камера згори) — значок; 3D-модель лише ближче ~15 км, назад у значок далі ~20 км (без мерехтіння на межі)
  assert.match(app, /const MODEL_NEAR = 15\/KM_PER_UNIT, MODEL_FAR = 20\/KM_PER_UNIT/);
  assert.match(app, /flat = controls\.maxPolarAngle < 0\.01/);
  assert.match(app, /e\.near = !flat && dist < \(e\.near \? MODEL_FAR : MODEL_NEAR\)/);
  assert.match(app, /g\.visible = e\.near/);
  assert.match(app, /classList\.toggle\('m3d', !!\(f && f\.near\)\)/);
  assert.match(app, /fidOf\.set\(item, id\)/, 'значок шукає модель за тим самим id, що й syncFleet (з запасним t+індекс)');
  assert.doesNotMatch(app, /DIMAP'/);
});

test('Шахед, реактивний Шахед і БпЛА — справжні моделі з ангара: файл на місці, ніс у +Z, довжина як у процедурної', async () => {
  const { existsSync, statSync } = await import('node:fs');
  const dir = new URL('../src/public/map-assets/flight/', import.meta.url);
  const credits = readFileSync(new URL('../src/models/CREDITS.md', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../src/map.html', import.meta.url), 'utf8');
  assert.deepEqual(Object.keys(FLIGHT_GLB).sort(), ['jetshahed', 'shahed', 'uav']);
  for (const [kind, cfg] of Object.entries(FLIGHT_GLB)) {
    const file = new URL(cfg.file, dir);
    assert.ok(existsSync(file), cfg.file);
    assert.ok(statSync(file).size < 1024 * 1024, `${cfg.file} менший за 1 МБ`);
    const head = readFileSync(file);
    assert.equal(head.subarray(0, 4).toString(), 'glTF');
    const json = JSON.parse(head.subarray(20, 20 + head.readUInt32LE(12)).toString());
    assert.match(json.asset.copyright || JSON.stringify(json.asset.extras || {}), /CC-BY-4\.0/, `${cfg.file}: ліцензія CC BY 4.0`);
    assert.ok(credits.includes(cfg.file), `${cfg.file} у CREDITS.md`);
    const { scene } = await loadGlbScene(cfg.file.replace(/\.glb$/, ''), { base: dir });
    const out = buildFlightModel(kind, { glb: false });
    assert.ok(attachFlightGlb(out, kind, scene), kind);
    assert.equal(attachFlightGlb(out, kind, scene), false, 'вдруге не ставиться');
    out.group.updateMatrixWorld(true);
    const box = new Box3().setFromObject(out.glb), size = box.getSize(new Vector3());
    assert.ok(Math.abs(size.z - out.length) < 0.01, `${kind}: довжина ${size.z.toFixed(2)} ≈ ${out.length}`);
    assert.ok(size.x > size.z * 0.4, `${kind}: розмах поперек курсу`);
    // ніс — у +Z: у Шахедів широка частина (крило й кілі) позаду, у «Орлана» гвинт попереду, крило посередині
    let shared = 0, hiddenBody = 0;
    out.glb.traverse(o => { if (o.isMesh && o.userData.shared) shared++; });
    for (const o of out.group.children) if (o !== out.glb && o !== out.flame && o !== out.spin && !o.visible) hiddenBody++;
    assert.ok(shared > 0 && hiddenBody > 0, `${kind}: процедурний корпус схований, копія ділить геометрію`);
  }
  assert.doesNotMatch(page, /моделі цілей:/, 'під картою без авторів моделей (рішення власника); автори — у CREDITS.md і в GLB');
  assert.match(readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8'), /o\.isMesh && !o\.userData\.shared\)\{ o\.geometry\.dispose\(\)/, 'карта не звільняє спільну геометрію');
});

test('ніс справжнього Шахеда дивиться в +Z: широке крило з кілями — у хвості', async () => {
  const dir = new URL('../src/public/map-assets/flight/', import.meta.url);
  const { scene } = await loadGlbScene('geran-2', { base: dir });
  const out = buildFlightModel('shahed', { glb: false });
  attachFlightGlb(out, 'shahed', scene); out.group.updateMatrixWorld(true);
  const box = new Box3().setFromObject(out.glb);
  let front = 0, back = 0; const v = new Vector3();
  out.glb.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 3) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      const f = (v.z - box.min.z) / (box.max.z - box.min.z);
      if (f > 0.9) front = Math.max(front, Math.abs(v.x)); if (f < 0.1) back = Math.max(back, Math.abs(v.x)); } });
  assert.ok(back > front * 3, `хвіст ширший за ніс (${back.toFixed(2)} vs ${front.toFixed(2)})`);
});
