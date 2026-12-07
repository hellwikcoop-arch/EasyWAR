import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { rand01, formationOffsets, steerHeading, flapRate } from '../src/map-birds-core.js';

test('клин: ватажок попереду, птахи симетрично на двох крилах і позаду', () => {
  const v = formationOffsets('v', 7, 2);
  assert.equal(v.length, 7);
  assert.equal(v[0].right, 0);
  for (let k = 1; k < 7; k++) { assert.ok(v[k].forward < v[0].forward); assert.ok(Math.abs(v[k].right) > 1); }
  assert.equal(v.filter(o => o.right > 0).length, 3); assert.equal(v.filter(o => o.right < 0).length, 3);
});

test('вільна зграя детермінована й тримається купи', () => {
  const a = formationOffsets('flock', 14, 5), b = formationOffsets('flock', 14, 5);
  assert.deepEqual(a, b);
  for (const o of a) assert.ok(Math.hypot(o.forward, o.right, o.up) < Math.cbrt(14)*1.8 + 1e-9);
  for (let k = 0; k < 100; k++) { const x = rand01(k); assert.ok(x >= 0 && x < 1); }
});

test('зграя повертає до центру огляду, коли відлітає далеко, і вільно блукає поблизу', () => {
  // far to the east, flying further east → turns toward the west
  let h = 0; for (let t = 0; t < 60; t++) h = steerHeading(h, 10, 0, 5, 0.1, 0);
  assert.ok(Math.abs(Math.abs(h) - Math.PI) < Math.abs(0 - Math.PI), `курс ${h}`);
  assert.ok(Math.cos(h) < 0, 'тепер летить на захід');
  assert.equal(steerHeading(1, 0.1, 0, 5, 0.1, 0), 1, 'поблизу без шуму курс не змінюється');
  assert.ok(flapRate('flock') > flapRate('v'), 'дрібні птахи махають частіше');
});

test('карта малює птахів з кнопкою «Птахи», без них при зменшеному русі', () => {
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /from '\.\/map-birds-core\.js'/);
  assert.match(app, /'ukr3d\.birds'/);
  assert.match(app, /if \(!reduced\) Birds\.update\(dt\)/);
  assert.match(readFileSync(new URL('../src/map.html', import.meta.url), 'utf8'), /id="t-birds"/);
});
