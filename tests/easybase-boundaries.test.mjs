// Межі коду easyBASE (src/workspace/easybase/**): без мережі й сховищ браузера, без розмітки рядком,
// чисті ядра (*-core.js) без «зараз» і випадковості, без пунктирних ліній, без текстів лише для прототипу
// і без вигаданих прізвищ тестових наборів (SPEC прототипу, правило 2). Записи осіб із тестових наборів
// (прізвище, ім'я, по батькові) не потрапляють і в решту src/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SYNTHETIC_SURNAMES } from './fixtures/easybase-synthetic.mjs';
import { NOW, personPattern } from './helpers/easybase-boundaries.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EASYBASE = join(ROOT, 'src', 'workspace', 'easybase');
/** Прізвища зі списку правила 2 SPEC прототипу. */
const SPEC_SURNAMES = ['Тестенко', 'Пробний', 'Зразковий', 'Прикладенко', 'Умовний', 'Макетенко', 'Шаблонний', 'Вигаданко',
  'Навчальний', 'Ескізний', 'Чернетко', 'Модельний', 'Взірцевий', 'Схемний', 'Пробенко', 'Тренувальний'];
const PROTOTYPE_ONLY = ['ПРОТОТИП', 'Про прототип', 'Скинути прототип', 'Заповнити прикладом', 'Показати, як буде', 'є сьогодні', 'пропозиція:'];

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  }).sort();
}
const read = path => readFileSync(path, 'utf8');
const name = path => relative(ROOT, path);
const files = walk(EASYBASE).filter(path => /\.(?:js|mjs|css|html)$/u.test(path));
const cores = files.filter(path => /-core\.js$/u.test(path));

test('межі easyBASE: файли на місці, список прізвищ тестових наборів — той самий, що в SPEC', () => {
  assert.ok(cores.length >= 8, `ядер: ${cores.map(name).join(', ')}`);
  for (const core of ['catalog', 'data', 'doc', 'format', 'roles', 'state', 'text', 'views']) {
    assert.ok(cores.some(path => path.endsWith(`easybase-${core}-core.js`)), core);
  }
  assert.deepEqual([...SYNTHETIC_SURNAMES], SPEC_SURNAMES);
});

test('межі easyBASE: без мережі, сховищ браузера й розмітки рядком', () => {
  const banned = [
    [/\blocalStorage\b/u, 'localStorage'], [/\bsessionStorage\b/u, 'sessionStorage'], [/\bindexedDB\b/u, 'indexedDB'],
    [/\bfetch\s*\(/u, 'fetch('], [/https?:\/\//u, 'https://'], [/\bXMLHttpRequest\b/u, 'XMLHttpRequest'], [/\bWebSocket\b/u, 'WebSocket'],
    [/\binnerHTML\b/u, 'innerHTML'], [/\binsertAdjacentHTML\b/u, 'insertAdjacentHTML'], [/\bouterHTML\b/u, 'outerHTML'],
  ];
  for (const path of files) {
    const source = read(path);
    for (const [pattern, label] of banned) assert.doesNotMatch(source, pattern, `${name(path)}: ${label}`);
  }
});

test('межі easyBASE: чисті ядра без «зараз», випадковості й DOM; сьогоднішня дата приходить ззовні', () => {
  for (const path of cores) {
    const source = read(path);
    assert.doesNotMatch(source, /\bDate\.now\s*\(/u, `${name(path)}: Date.now()`);
    for (const [pattern, label] of NOW) assert.doesNotMatch(source, pattern, `${name(path)}: ${label}`);
    assert.doesNotMatch(source, /\bMath\.random\s*\(/u, `${name(path)}: Math.random()`);
    assert.doesNotMatch(source, /\b(?:document|window)\s*\./u, `${name(path)}: DOM`);
  }
});

test('межі easyBASE: перевірки «зараз» і записів осіб ловлять усі написання', () => {
  const now = source => NOW.some(([pattern]) => pattern.test(source));
  for (const bad of ['new Date()', 'new  Date ( )', 'const d = new Date;', 'const d = new Date\n', 'String(Date())', 'x = Date ()']) assert.ok(now(bad), bad);
  for (const fine of ['new Date(Date.UTC(2026, 0, 1))', 'new Date(ms)', 'Date.UTC(2026, 0, 1)', 'isDate(value)', 'toDate(x)', 'lastDate (x)', 'obj.Date()']) {
    assert.equal(now(fine), false, fine);
  }
  const person = personPattern(['Тестенко']);
  for (const bad of ['Тестенко Іван Іванович', 'ТЕСТЕНКО Іван Петрович', 'ТЕСТЕНКО ІВАН ІВАНОВИЧ', 'ТЕСТЕНКО І.І.', '«ТЕСТЕНКО І. П.»']) {
    assert.match(bad, person, bad);
  }
  for (const fine of ['Тестенко', 'ТЕСТЕНКО', 'Тестенко — прізвище', '«Тестенко І. П.» → «ТІ»', 'ТЕСТЕНКО І.']) assert.doesNotMatch(fine, person, fine);
});

test('межі easyBASE: без пунктирних ліній і текстів лише для прототипу', () => {
  for (const path of files) {
    const source = read(path);
    assert.equal(source.includes('stroke-dasharray'), false, `${name(path)}: stroke-dasharray`);
    for (const text of PROTOTYPE_ONLY) assert.equal(source.includes(text), false, `${name(path)}: «${text}»`);
  }
});

test('межі easyBASE: вигаданих прізвищ тестових наборів у коді немає, записів осіб із них — і в решті src/', () => {
  for (const path of files) {
    const source = read(path);
    for (const surname of SPEC_SURNAMES) {
      for (const form of [surname, surname.toLocaleUpperCase('uk')]) assert.equal(source.includes(form), false, `${name(path)}: ${form}`);
    }
  }
  // Повне ім'я чи прізвище з ініціалами з тестового набору (як у Д-02 і як у Ф-21, великими літерами) — це вже
  // запис особи, а не приклад у коментарі.
  const person = personPattern(SPEC_SURNAMES);
  for (const path of walk(join(ROOT, 'src')).filter(item => /\.(?:js|mjs|html|css)$/u.test(item))) {
    assert.doesNotMatch(read(path), person, name(path));
  }
});

test('межі easyBASE: макет команд для браузера (.claude/skills/run-easywar) не потрапляє в src/', () => {
  // Макет живе лише в скілі run-easywar і в /tmp; застосунок про нього не знає й не вмикає його сам.
  const MOCK = [/easybase-mock/u, /easybase-smoke/u, /__EASYBASE_MOCK__/u, /easywar-easybase-mock/u, /\bebmock\b/u, /run-easywar/u];
  const sources = walk(join(ROOT, 'src')).filter(item => /\.(?:js|mjs|html|css|json)$/u.test(item));
  assert.ok(sources.length > 100, `файлів у src/: ${sources.length}`);
  for (const path of sources) {
    const source = read(path);
    for (const pattern of MOCK) assert.doesNotMatch(source, pattern, `${name(path)}: ${pattern}`);
  }
  // А сам макет справді є там, де його описує SKILL.md, і ставить те, що шукає застосунок.
  const mock = read(join(ROOT, '.claude', 'skills', 'run-easywar', 'easybase-mock.mjs'));
  assert.match(mock, /window\.__TAURI_INTERNALS__ = \{ invoke \}/u);
  assert.match(mock, /window\.__EASYBASE_MOCK__ = /u);
  assert.match(read(join(ROOT, '.claude', 'skills', 'run-easywar', 'SKILL.md')), /easybase-smoke\.mjs/u);
});
