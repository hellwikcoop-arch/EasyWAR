import assert from 'node:assert/strict';
import test from 'node:test';
import { mountGalleryChrome } from '../src/onboarding-hangar.js';

test('gallery keeps a single layout, and moves captions out of the canvas without replacing them', () => {
  const styleNodes = [];
  const captions = Array.from({ length: 2 }, () => ({ classList: new Set() }));
  const moved = [];
  const stages = captions.map((caption, i) => ({
    querySelector: selector => selector === ':scope > .hx-band' ? caption : null,
    after: node => moved.push([i, node]),
  }));
  const doc = {
    querySelector: sel => sel === '.hx-mode' ? {} : null,
    getElementById: id => styleNodes.find(n => n.id === id),
    createElement: tag => ({ tag }),
    head: { append: n => styleNodes.push(n) },
    querySelectorAll: sel => sel === '.fig > .stage' ? stages : [],
  };
  mountGalleryChrome(doc);
  mountGalleryChrome(doc);
  assert.equal(styleNodes.length, 1);
  assert.equal(styleNodes[0].tag, 'style');
  assert.deepEqual(moved, [[0, captions[0]], [1, captions[1]]]);
  assert.ok(captions.every(n => n.classList.has('ew-gallery-caption')));
});

test('does not change pages without a gallery bar', () => {
  assert.doesNotThrow(() => mountGalleryChrome({ querySelector: () => null }));
});
