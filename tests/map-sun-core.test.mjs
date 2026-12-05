import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { solarPosition, lightElevation, sunLabel, MIN_LIGHT_ELEVATION } from '../src/map-sun-core.js';

const KYIV = [50.45, 30.52];

test('сонце в Києві в літнє сонцестояння опівдні: на півдні, ≈63° над обрієм', () => {
  const p = solarPosition(new Date('2026-06-21T09:58:00Z'), ...KYIV);
  assert.ok(Math.abs(p.elevation - 63) < 0.8, `висота ${p.elevation}`);
  assert.ok(Math.abs(p.azimuth - 180) < 4, `азимут ${p.azimuth}`);
});

test('зимове сонцестояння: опівдні ≈16°, о 21:00 за Києвом — за обрієм', () => {
  const noon = solarPosition(new Date('2026-12-21T09:58:00Z'), ...KYIV);
  assert.ok(Math.abs(noon.elevation - 16.1) < 0.8, `висота ${noon.elevation}`);
  assert.ok(solarPosition(new Date('2026-12-21T19:00:00Z'), ...KYIV).elevation < -20);
});

test('рівнодення: зранку сонце на сході, увечері на заході', () => {
  const am = solarPosition(new Date('2026-03-20T05:00:00Z'), ...KYIV), pm = solarPosition(new Date('2026-03-20T15:00:00Z'), ...KYIV);
  assert.ok(am.azimuth > 70 && am.azimuth < 120, `ранок ${am.azimuth}`);
  assert.ok(pm.azimuth > 240 && pm.azimuth < 290, `вечір ${pm.azimuth}`);
  assert.ok(am.elevation > 0 && pm.elevation > 0);
});

test('світло не опускається нижче мінімуму, підпис каже «за обрієм»', () => {
  assert.equal(lightElevation(-30), MIN_LIGHT_ELEVATION); assert.equal(lightElevation(40), 40); assert.equal(lightElevation(NaN), MIN_LIGHT_ELEVATION);
  assert.equal(sunLabel({ azimuth: 245.4, elevation: 12.6 }), '245° · ↑13°');
  assert.equal(sunLabel({ azimuth: 300, elevation: -10 }), '300° · за обрієм');
});

test('карта бере сонце з часу й центру огляду, режим «Зараз» запам’ятовується', () => {
  const app = readFileSync(new URL('../src/map-app.js', import.meta.url), 'utf8');
  assert.match(app, /from '\.\/map-sun-core\.js'/);
  assert.match(app, /solarPosition\(new Date\(\)/);
  assert.match(app, /'ukr3d\.sunNow'/);
  const html = readFileSync(new URL('../src/map.html', import.meta.url), 'utf8');
  assert.match(html, /id="sun-now"/);
});
