import assert from 'node:assert/strict';
import test from 'node:test';
import { introductionKey, mountOnboarding, shouldOfferIntroduction } from '../src/onboarding-shell.js';

test('native introductions wait for a profile and isolate answers per profile', () => {
  assert.equal(introductionKey(null, true), null);
  assert.notEqual(introductionKey('qa-1', true), introductionKey('qa-2', true));
  assert.equal(introductionKey(null, false), 'easywar.help.intro.v1:browser');
});
test('the offer is launcher-only and must not ignore gating, prior answers or opt-out', () => {
  const base = { moduleId: 'launcher', key: introductionKey('qa', true) };
  assert.equal(shouldOfferIntroduction(base), true);
  for (const extra of [{ moduleId: 'custom' }, { blocked: true }, { seen: true }, { legacyDismissed: true }, { key: null }]) {
    assert.equal(shouldOfferIntroduction({ ...base, ...extra }), false);
  }
});

class Element extends EventTarget {
  constructor(tag) { super(); this.tag = tag; this.nodeType = 1; this.children = []; this.attrs = {}; this.dataset = {}; }
  append(...children) { this.children.push(...children); }
  prepend(...children) { this.children.unshift(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute(k, v) { this.attrs[k] = v; }
  focus() { globalThis.document.focused = this; }
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent(new Event('close')); }
  all() { return [this, ...this.children.flatMap(n => n.all())]; }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
}
function fixture({ native = true, active = null, legacy = null, storage = new Map(), gate = false } = {}) {
  if (legacy) storage.set('easywar.onboarding.v1', legacy);
  const w = new EventTarget();
  w.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const body = new Element('body'), head = new Element('head'), slot = new Element('header');
  body.append(slot);
  const d = { body, head, documentElement: new Element('html'), createElement: t => new Element(t),
    getElementById: name => name === 'ew-splash' && gate ? slot : null,
    querySelector: query => query === '.appbar' ? slot : null };
  globalThis.window = w; globalThis.document = d;
  globalThis.location = { pathname: '/', search: '', hostname: native ? 'localhost' : 'demo.test', protocol: native ? 'tauri:' : 'https:' };
  globalThis.MutationObserver = class { observe() {} };
  const profile = value => w.dispatchEvent(new CustomEvent('ew-profiles-changed', { detail: { activeProfileId: value } }));
  if (active) profile(active);
  return { w, body, slot, storage, profile, clearGate: () => { gate = false; w.dispatchEvent(new Event('ew:splash-end')); } };
}
const select = (f, predicate) => f.body.all().find(predicate);
const text = (f, s) => select(f, n => n.textContent === s);

test('a new native profile sees one offer; Not now and reload leave manual help available', () => {
  const f = fixture();
  mountOnboarding({ module: 'launcher' });
  assert.equal(select(f, x => x.tag === 'dialog').open, undefined);
  f.profile('qa');
  assert.ok(text(f, 'Пройти коротке знайомство з EasyWAR?'));
  text(f, 'Не зараз').click();
  assert.equal(f.storage.get(introductionKey('qa', true)), '1');
  const second = fixture({ storage: f.storage });
  mountOnboarding({ module: 'launcher' });
  second.profile('qa');
  assert.equal(select(second, x => x.tag === 'dialog').open, undefined);
  text(second, '?').click();
  assert.ok(text(second, 'Розділи'));
  text(second, 'Далі').click();
  assert.ok(text(second, 'Робоче середовище'));
  text(second, 'Закрити').click();
  assert.equal(document.focused, text(second, '?'));
  second.profile('different');
  assert.ok(text(second, 'Пройти коротке знайомство з EasyWAR?'));
});
test('gated launcher waits until it is visible; start records the answer before showing steps', () => {
  const f = fixture({ gate: true });
  mountOnboarding({ module: 'launcher' });
  f.profile('qa');
  assert.equal(text(f, '?').hidden, true);
  assert.equal(select(f, x => x.tag === 'dialog').open, undefined);
  f.clearGate();
  text(f, 'Почати').click();
  assert.equal(f.storage.get(introductionKey('qa', true)), '1');
  assert.ok(text(f, 'Розділи'));
  assert.equal(text(f, 'Пройти коротке знайомство з EasyWAR?'), undefined);
});
test('legacy opt-out suppresses on startup but not manual module help', () => {
  const f = fixture({ native: false, legacy: '{"dismissed":true}' });
  mountOnboarding({ module: 'launcher' });
  assert.equal(select(f, x => x.tag === 'dialog').open, undefined);
  text(f, '?').click();
  assert.ok(text(f, 'Розділи'));
  const module = fixture({ native: false });
  mountOnboarding({ module: 'custom' });
  assert.equal(select(module, x => x.tag === 'dialog').open, undefined);
  text(module, '?').click();
  assert.ok(text(module, 'Мій дашборд'));
});
