import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { attachSpotlight, spotlightPoint } from '../src/workspace/cursor-spotlight.js';

const read = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('spotlightPoint: відсотки всередині картки, обмежені краями', () => {
  const rect = { left: 100, top: 50, width: 200, height: 100 };
  assert.deepEqual(spotlightPoint(rect, 200, 100), { x: 50, y: 50 });
  assert.deepEqual(spotlightPoint(rect, 100, 50), { x: 0, y: 0 });
  assert.deepEqual(spotlightPoint(rect, 999, -5), { x: 100, y: 0 });
  assert.deepEqual(spotlightPoint(rect, 133, 50), { x: 16.5, y: 0 });
  assert.deepEqual(spotlightPoint({ left: 0, top: 0, width: 0, height: 0 }, 5, 5), { x: 50, y: 50 });
});

function fakeDom({ motion = null, reduce = false } = {}) {
  const classes = () => { const set = new Set(); return { add: c => set.add(c), remove: c => set.delete(c), contains: c => set.has(c) }; };
  const card = (unavailable = false) => {
    const node = { classList: classes(), props: {}, style: { setProperty(k, v) { node.props[k] = v; } },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }) };
    if (unavailable) node.classList.add('is-unavailable');
    node.closest = sel => (sel === '.ws-card' ? node : null);
    return node;
  };
  const handlers = {};
  const container = { addEventListener: (t, f) => { handlers[t] = f; }, removeEventListener: t => { delete handlers[t]; }, contains: () => true };
  let queued = null;
  const win = {
    document: { documentElement: { getAttribute: () => motion } },
    matchMedia: () => ({ matches: reduce }),
    requestAnimationFrame: f => { queued = f; return 1; },
    cancelAnimationFrame: () => { queued = null; },
  };
  const flush = () => { const f = queued; queued = null; f?.(); };
  return { card, handlers, container, win, flush };
}

test('attachSpotlight: миша підсвічує картку, вихід гасить, дотик і недоступні — ні', () => {
  const dom = fakeDom();
  const a = dom.card(), b = dom.card(), off = dom.card(true);
  const stop = attachSpotlight(dom.container, '.ws-card', dom.win);
  dom.handlers.pointermove({ pointerType: 'mouse', target: a, clientX: 50, clientY: 25 });
  dom.flush();
  assert.equal(a.props['--sl-x'], '25%');
  assert.equal(a.props['--sl-y'], '25%');
  assert.ok(a.classList.contains('is-lit'));
  dom.handlers.pointermove({ pointerType: 'pen', target: b, clientX: 100, clientY: 50 });
  dom.flush();
  assert.ok(!a.classList.contains('is-lit'));
  assert.ok(b.classList.contains('is-lit'));
  dom.handlers.pointermove({ pointerType: 'touch', target: a, clientX: 1, clientY: 1 });
  dom.flush();
  assert.ok(!a.classList.contains('is-lit'));
  dom.handlers.pointermove({ pointerType: 'mouse', target: off, clientX: 1, clientY: 1 });
  dom.flush();
  assert.ok(!off.classList.contains('is-lit'));
  assert.ok(!b.classList.contains('is-lit'));
  dom.handlers.pointermove({ pointerType: 'mouse', target: b, clientX: 1, clientY: 1 });
  dom.flush();
  dom.handlers.pointerleave();
  assert.ok(!b.classList.contains('is-lit'));
  stop();
  assert.deepEqual(Object.keys(dom.handlers), []);
});

test('attachSpotlight: «зменшити рух» і data-motion="off" вимикають світло', () => {
  for (const opts of [{ motion: 'off' }, { reduce: true }]) {
    const dom = fakeDom(opts);
    const a = dom.card();
    attachSpotlight(dom.container, '.ws-card', dom.win);
    dom.handlers.pointermove({ pointerType: 'mouse', target: a, clientX: 5, clientY: 5 });
    dom.flush();
    assert.ok(!a.classList.contains('is-lit'));
  }
});

test('стартовий екран підключає світло, CSS малює його під вмістом картки', async () => {
  const shell = await read('src/workspace/workspace.js');
  assert.match(shell, /import \{ attachSpotlight \} from '\.\/cursor-spotlight\.js';/);
  assert.match(shell, /attachSpotlight\(sections\);/);
  const depth = await read('src/workspace/workspace-depth.css');
  assert.match(depth, /\.ws-card \{ isolation: isolate; \}/);
  assert.match(depth, /\.ws-card::before \{[^}]*z-index: -1;[^}]*pointer-events: none;/);
  assert.match(depth, /radial-gradient\(circle 220px at var\(--sl-x, 50%\) var\(--sl-y, 50%\)/);
  assert.match(depth, /\.ws-card\.is-lit::before \{ opacity: 1; \}/);
  assert.match(depth, /:root\[data-motion="off"\] \.ws-card::before \{ display: none; \}/);
});
