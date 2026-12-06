import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  BEAMS,
  MAX_MOTES,
  MIN_MOTES,
  beamAxis,
  beamBreath,
  beamGlow,
  createMotes,
  moteAlpha,
  moteCount,
  motionAllowed,
  shouldAnimateDust,
  stepMotes,
} from '../src/start-dust-core.js';

const read = (name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');

function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

test('пил: кількість порошинок іде за площею вікна в межах', () => {
  assert.equal(moteCount(0, 0), MIN_MOTES);
  assert.equal(moteCount(390, 844), 51);
  assert.equal(moteCount(200, 300), MIN_MOTES);
  assert.equal(moteCount(1440, 900), 199);
  assert.equal(moteCount(5120, 2880), MAX_MOTES);
});

test('пил: порошинки спливають догори, лишаються в межах вікна й не стрибають після паузи', () => {
  const motes = createMotes(60, 800, 600, seeded(3));
  assert.equal(motes.length, 60);
  for (const m of motes) assert.ok(m.vy < 0 && m.r > 0 && m.depth >= 0.3 && m.depth <= 1);
  const before = motes.map((m) => m.y);
  stepMotes(motes, 800, 600, 16, 0);
  assert.ok(motes.some((m, i) => m.y < before[i]), 'рух догори');
  for (let i = 0; i < 500; i += 1) stepMotes(motes, 800, 600, 16, i * 16);
  for (const m of motes) assert.ok(m.x >= 0 && m.x < 800 && m.y >= 0 && m.y < 600, `${m.x} ${m.y}`);
  const one = createMotes(1, 800, 600, seeded(5));
  const y0 = one[0].y;
  stepMotes(one, 800, 600, 60_000, 0);
  assert.ok(Math.abs(one[0].y - y0) <= 64 * Math.abs(one[0].vy) + 1e-9, 'крок обмежено 64 мс');
  assert.doesNotThrow(() => stepMotes(one, 0, 0, 16));
});

test('промені: найяскравіше на осі біля входу, згасають убік і донизу', () => {
  const [w, h] = [1440, 900];
  const a = beamAxis(BEAMS[0], w, h);
  const near = beamGlow(a.x + a.dx * 120, a.y + a.dy * 120, w, h);
  const far = beamGlow(a.x + a.dx * 900, a.y + a.dy * 900, w, h);
  const side = beamGlow(a.x + a.dx * 400 - a.dy * 600, a.y + a.dy * 400 + a.dx * 600, w, h);
  assert.ok(near > 0.8 && near <= 1, `near ${near}`);
  assert.ok(far < near, 'донизу тьмяніше');
  assert.ok(side < 0.05, `убік від променя темно: ${side}`);
  assert.ok(beamGlow(w - 5, 5, w, h) < 0.01, 'правий верхній кут поза променем');
  assert.ok(beamGlow(5, h - 5, w, h) < 0.05, 'лівий нижній кут поза променем');
  assert.equal(beamGlow(10, 10, 0, 0), 0);
});

test('порошинка в промені яскравіша, ніж у тіні; дихання променів без руху стале', () => {
  const mote = { depth: 0.6, phase: 0 };
  assert.ok(moteAlpha(mote, 1) > moteAlpha(mote, 0) * 3);
  assert.ok(moteAlpha(mote, 1) <= 0.95 && moteAlpha(mote, 0) >= 0);
  assert.equal(beamBreath(12345, 1, false), 0.9);
  for (const t of [0, 1000, 5000, 20000]) {
    const v = beamBreath(t, 2, true);
    assert.ok(v >= 0.8 && v <= 1, `${v}`);
  }
});

test('рух: перемикач «Анімація» важить більше за системне «зменшити рух»', () => {
  assert.equal(motionAllowed({ dataMotion: 'off', prefersReduced: false }), false);
  assert.equal(motionAllowed({ dataMotion: 'full', prefersReduced: true }), true);
  assert.equal(motionAllowed({ prefersReduced: true }), false);
  assert.equal(motionAllowed({}), true);
  assert.equal(shouldAnimateDust({ motion: true }), true);
  assert.equal(shouldAnimateDust({ motion: false }), false);
  assert.equal(shouldAnimateDust({ motion: true, documentHidden: true }), false);
  assert.equal(shouldAnimateDust({ motion: true, activeBranch: 'air' }), false);
});

test('шар пилу: локально, без мережі, aria-hidden, нерухомий кадр без руху, підключено в лаунчер', async () => {
  const js = await read('start-dust.js');
  const core = await read('start-dust-core.js');
  const css = await read('start-dust.css');
  const html = await read('index.html');
  for (const src of [js, core, css]) assert.doesNotMatch(src, /https?:\/\/|\.mp4|\.webm|animatedwebs\.com/);
  assert.match(js, /setAttribute\('aria-hidden', 'true'\)/);
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(js, /attributeFilter: \['data-motion'\]/);
  assert.match(js, /attributeFilter: \['data-active-branch'\]/);
  assert.match(js, /resize\(\);\n  draw\(0\);/, 'перший кадр малюється одразу, навіть без руху');
  assert.match(css, /pointer-events: none/);
  assert.match(css, /\.ew-dust-scrim/);
  assert.match(html, /<link href="\.\/start-dust\.css" rel="stylesheet"\/>/);
  assert.match(await read('launcher-tools.js'), /import '\.\/launcher-hud\.js';\nimport '\.\/start-dust\.js';/);
});

test('напис easyWAR у центрі HUD: жирний курсив, «WAR» помаранчевим', async () => {
  const js = await read('launcher-hud.js');
  const css = await read('launcher-hud.css');
  assert.match(js, /el\('span', 'hud-wordmark-easy', 'easy'\), el\('strong', 'hud-wordmark-war', 'WAR'\)/);
  assert.match(css, /\.hud-core \.hud-wordmark \{[^}]*font: italic 900/);
  assert.match(css, /\.hud-core \.hud-wordmark-war \{ font-weight: 900; color: #ff6a13;/);
  assert.match(css, /\.hud-core \.hud-wordmark-easy \{ font-weight: 800; color: #e7eaee; \}/);
});

test('монограма EW у центрі HUD: локальний векторний файл без мережі й без растру', async () => {
  const svg = await readFile(new URL('../src/brand-art/easywar-ew.svg', import.meta.url), 'utf8');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[\d ]+"/);
  assert.match(svg, /fill="#e7eaee"/, '«E» світлим');
  assert.match(svg, /fill="#ff6a13"/, '«W» помаранчевим, як «WAR» у написі');
  assert.doesNotMatch(svg, /<image|href=|<script|base64/);
  const js = await read('launcher-hud.js');
  assert.match(js, /mark\.className = 'hud-mark hud-mark-ew';\n  mark\.src = EW_MARK_SRC;/);
});
