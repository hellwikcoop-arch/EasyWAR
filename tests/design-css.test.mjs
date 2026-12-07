// Статична перевірка CSS за стандартом 3.0 (DS-012): script/design-system/check_css.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanCss, isSaturated, cssOf, listFiles, scanAll, loadBaseline, compare } from '../script/design-system/check_css.mjs';

test('кольорове світіння відрізняється від нейтральної тіні', () => {
  assert.equal(isSaturated('rgba(0,0,0,.4)'), false);
  assert.equal(isSaturated('#888'), false);
  assert.equal(isSaturated('rgba(96,221,232,.35)'), true);
  assert.equal(isSaturated('#e5141b'), true);
});

test('лічильники правил на синтетичному CSS', () => {
  const c = scanCss(`
    .a { backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); }
    .b { box-shadow: 0 8px 24px rgba(0,0,0,.3); }
    .c { box-shadow: 0 0 18px rgba(96,221,232,.4); }
    .d { box-shadow: 0 0 32px color-mix(in srgb, var(--app) 18%, transparent); }
    .e { text-shadow: 0 0 10px #60dde8; text-shadow: none; }
    .f { background: #111 url(./brand-art/poster.webp) center / cover; }
    .g { font-size: 11px; } .h { font-size: 13px; } .i { font-size: .75rem; } .j { font-size: 14px; }
    .k { backdrop-filter: none !important; }
    /* .l { backdrop-filter: blur(4px); } */
  `);
  assert.deepEqual(c, { blur: 2, photoBackground: 1, glow: 2, textShadow: 1, tinyText: 1, smallText: 2 });
  // підпис, позначений /* ds:caption */, дозволено 12–13 px; менше 12 px — ні
  assert.deepEqual(scanCss('.m { /* ds:caption */ font-size: 12px; } .n { /* ds:caption */ font-size: 10px; } .o { font-size: 12px; }'),
    { blur: 0, photoBackground: 0, glow: 0, textShadow: 0, tinyText: 1, smallText: 1 });
});

test('у HTML перевіряються лише <style>, base64 не читається', () => {
  const css = cssOf('x.html', '<p style="x">a</p><style>.a{text-shadow:0 0 4px red}</style><script>"backdrop-filter:blur(1px)"</script>');
  assert.equal(scanCss(css).textShadow, 1);
  assert.equal(scanCss(css).blur, 0);
});

test('«Офіс» і шар стандарту не перевіряються', () => {
  const files = listFiles();
  assert.ok(files.length > 40);
  assert.ok(!files.includes('src/tactical-3.css'));
  assert.ok(!files.some((f) => /\/(easydoc|easygreen|easyslide)\//.test(f)));
});

test('храповик: жоден файл не має більше порушень, ніж у базовій лінії', () => {
  const { regressions } = compare(scanAll(), loadBaseline());
  assert.deepEqual(regressions, [], 'приберіть порушення або обґрунтуйте виняток у docs/design-system/GAP_ANALYSIS.md');
});

test('базова лінія актуальна: зменшені лічильники записано (node script/design-system/check_css.mjs --write)', () => {
  const { improved } = compare(scanAll(), loadBaseline());
  assert.deepEqual(improved, []);
});
