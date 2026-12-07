import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  PING_SPAN_DEG,
  SWEEP_PERIOD_MS,
  azimuthDeg,
  echoForTone,
  beamAngle,
  contourSegments,
  heightField,
  makeRng,
  pingLevel,
  sinceBeam,
} from '../src/launcher-radar-core.js';
import { HUD_CARDS, cardStatus } from '../src/launcher-hud-core.js';

const read = (name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('промінь робить повний оберт за період і йде за годинниковою стрілкою', () => {
  assert.equal(beamAngle(0), 0);
  assert.equal(beamAngle(SWEEP_PERIOD_MS / 4), 90);
  assert.equal(beamAngle(SWEEP_PERIOD_MS), 0);
  assert.equal(beamAngle(SWEEP_PERIOD_MS * 1.5), 180);
  assert.equal(azimuthDeg({ x: 0, y: 0 }, { x: 1, y: 0 }), 90);
  assert.equal(azimuthDeg({ x: 0, y: 0 }, { x: 0, y: 1 }), 180);
  assert.equal(azimuthDeg({ x: 0, y: 0 }, { x: -1, y: 0 }), 270);
});

test('спалах картки максимальний одразу після проходу променя і гасне за PING_SPAN_DEG', () => {
  assert.equal(sinceBeam(100, 90), 10);
  assert.equal(sinceBeam(10, 350), 20);
  assert.equal(sinceBeam(80, 90), 350);
  assert.equal(pingLevel(0), 1);
  assert.ok(pingLevel(PING_SPAN_DEG / 2) < 0.5 && pingLevel(PING_SPAN_DEG / 2) > 0);
  assert.equal(pingLevel(PING_SPAN_DEG), 0);
  assert.equal(pingLevel(300), 0);
});

test('рельєф детермінований, у межах 0…1, а ізолінії лежать усередині сітки', () => {
  const a = makeRng(7);
  const b = makeRng(7);
  assert.deepEqual([a(), a(), a()], [b(), b(), b()]);
  const field = heightField(32, 32, 35);
  assert.equal(field.length, 32 * 32);
  assert.deepEqual(heightField(32, 32, 35), field);
  assert.ok(field.every(v => v >= 0 && v <= 1));
  const segments = contourSegments(field, 32, 32, [0.5]);
  assert.ok(segments.length > 20);
  for (const [x1, y1, x2, y2] of segments) {
    for (const v of [x1, x2]) assert.ok(v >= 0 && v <= 31);
    for (const v of [y1, y2]) assert.ok(v >= 0 && v <= 31);
  }
  assert.equal(contourSegments(new Array(16).fill(0.2), 4, 4, [0.5]).length, 0);
});

test('фосфорний радар: локальний canvas, вимикається з «Анімацією» і не лишає спалахів', async () => {
  const radar = await read('launcher-radar.js');
  const hud = await read('launcher-hud.js');
  const css = await read('launcher-hud.css');
  assert.doesNotMatch(radar, /https?:\/\/|fetch\(|import\(['"]http/);
  assert.match(radar, /if \(!moving\) \{/);
  assert.match(radar, /removeProperty\('--ping'\)/);
  assert.match(hud, /import \{ createRadarScope \} from '\.\/launcher-radar\.js';/);
  assert.match(hud, /radarScope\.frame\(time, moving, radarTargets\(\)\)/);
  assert.match(hud, /activeBranch\) \{ radarScope\.quiet\(\); return; \}/);
  assert.match(css, /\.hud-radar\.is-driven \.ring-sweep \{ animation: none !important; \}/);
  assert.match(css, /var\(--ping, 0\)/);
});

test('живі цілі: сила відлуння береться з реального стану картки, без вигаданого сигналу', () => {
  assert.deepEqual(echoForTone('bound'), { strength: 1, hollow: false });
  assert.equal(echoForTone('wait').hollow, true);
  assert.ok(echoForTone('wait').strength < echoForTone('module').strength);
  assert.ok(echoForTone('locked').strength < echoForTone('wait').strength);
  assert.ok(echoForTone(undefined).strength < 1, 'невідомий стан не дає повного спалаху');
  // Повне відлуння лише в картки з прив'язаною таблицею.
  const none = { profileApi: true, profileOpen: true, fileName: '' };
  const bound = { profileApi: true, profileOpen: true, fileName: 'synthetic.xlsx' };
  for (const card of HUD_CARDS) {
    const strong = echoForTone(cardStatus(card, none).tone).strength === 1;
    assert.equal(strong, false, `${card.id} без таблиці не світиться на повну`);
  }
  assert.equal(echoForTone(cardStatus(HUD_CARDS.find(c => c.id === 'air'), bound).tone).strength, 1);
});

test('живі цілі: лаунчер передає стан у радар, радар множить спалах картки на силу', async () => {
  const hud = await read('launcher-hud.js');
  assert.match(hud, /tones\.set\(card\.id, /);
  assert.match(hud, /\.\.\.echoForTone\(tones\.get\(card\.id\)\)/);
  const radar = await read('launcher-radar.js');
  assert.match(radar, /pingLevel\(sinceBeam\(beam, t\.az\)\) \* t\.strength/);
  assert.match(radar, /if \(t\.hollow\)/);
});

test('чекліст лаунчера переміряється після 3D-нахилу і зміни розміру колонки', async () => {
  const hud = await read('launcher-hud.js');
  assert.match(hud, /leftCol\.addEventListener\('transitionend'/);
  assert.match(hud, /new ResizeObserver\(\(\) => placeChecklist\(\)\)\.observe\(leftCol\)/);
});

test('рев’ю: невідомий список власних модулів — тьмяна ціль; без руху радар перемальовується після refresh', async () => {
  const hud = await read('launcher-hud.js');
  assert.match(hud, /card\.id === 'custom' && !startCards\.custom\(\)\.known \? 'unknown' : status\.tone/);
  assert.ok(echoForTone('unknown').hollow);
  assert.match(hud, /if \(lockedId\) fillPanel\(lockedId\);\n    schedule\(\);/);
  assert.match(hud, /if \(check\.hidden \|\| check\.offsetHeight === 0\) return;/);
});
