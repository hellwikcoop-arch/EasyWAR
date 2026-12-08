import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseTokens, currentTokensJson } from '../script/design-tokens.mjs';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

test('tokens.css визначає лише --ds-* і не перевизначає наявних назв', async () => {
  const css = await read('src/tokens.css');
  const names = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
  assert.ok(names.length > 50);
  assert.deepEqual(names.filter((n) => !n.startsWith('--ds-')), []);
  assert.equal(new Set(names).size, names.length, 'кожен токен визначено один раз');
});

test('кожне посилання var(--ds-*) у стилях вказує на визначений токен', async () => {
  const defined = new Set(Object.keys(parseTokens(await read('src/tokens.css'))));
  for (const f of ['src/custom.css', 'src/artillery.css', 'src/ui-kit.css']) {
    for (const m of (await read(f)).matchAll(/var\(--ds-([\w-]+)/g)) assert.ok(defined.has(m[1]), `${f}: --ds-${m[1]} не визначено`);
  }
});

test('сторінки підключають tokens.css раніше за стилі, що на нього спираються', async () => {
  for (const [page, consumer] of [
    ['src/custom.html', 'custom.css'],
    ['src/artillery.html', 'artillery.css'],
    ['src/artillery.html', 'ui-kit.css'],
    ['src/air.html', 'ui-kit.css'],
    ['src/rocket.html', 'ui-kit.css'],
  ]) {
    const html = await read(page);
    const t = html.indexOf('href="./tokens.css"');
    const c = html.indexOf(`href="./${consumer}"`);
    assert.ok(t > -1 && c > -1 && t < c, `${page}: tokens.css має йти перед ${consumer}`);
  }
});

test('docs/design/tokens.json згенеровано з поточного tokens.css', async () => {
  assert.equal(await read('docs/design/tokens.json'), currentTokensJson(), 'запусти node script/design-tokens.mjs');
});
