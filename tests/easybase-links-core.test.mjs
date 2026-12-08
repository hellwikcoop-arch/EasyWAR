// easyBASE, зв'язки таблиць (src/workspace/easybase/easybase-links-core.js): модель відповідності «підрозділ →
// номер військової частини» (що виведено, чи питати, попередній вибір, карта з вибору), тексти після «Зв’язати»,
// неточні збіги осіб і модель шторки «Зв’язки таблиць» (межа 300 і «Показано 300 з N», рішення з діями).
// Лише вигадані дані (без cargo); файлів ніхто не пише, телефонів немає.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LINKS_TODAY, linksFolder } from './helpers/easybase-links-folder.mjs';
import { createEasybaseCore } from '../src/workspace/easybase/easybase-views-core.js';
import { LINK_UNIT } from '../src/workspace/easybase/easybase-data-core.js';
import {
  LINKS_LIMIT, LINKS_TEXT, SOURCE_TEXT, actionText, cardSummaryPart, inexactRows, linkMapFrom, linkedText, linksDrawer, unitCodesList, unitLinkModel,
} from '../src/workspace/easybase/easybase-links-core.js';
import { columnsFolder } from './helpers/easybase-columns-folder.mjs';

const unitFilter = value => ({ role: 'unit', value, label: value });
const rowsOf = model => model.rows.map(row => [row.name, row.derived, row.source, row.note, row.options[row.selected].label]);

test('відповідність: виведений номер і звідки він, підрозділ без номера, варіанти лише з ПММ', () => {
  const { dataset, state } = linksFolder();
  const model = unitLinkModel(dataset, state);
  assert.deepEqual([model.id, model.title, model.status, model.codes, model.derivable, model.saved],
    [LINK_UNIT, 'Підрозділ ↔ Військова частина', 'open', ['А0001', 'А0002'], false, false]);
  assert.deepEqual(rowsOf(model), [
    ['Навчальна ланка', [], null, 'у таблицях номера немає', LINKS_TEXT.none],
    ['Управління', ['А0002'], 'text', SOURCE_TEXT.text, 'А0002'],
  ]);
  assert.deepEqual(model.rows[0].options.map(option => option.label), [LINKS_TEXT.none, 'А0001', 'А0002']);
  // Номер у заголовку аркуша для єдиного підрозділу — карту виведено, «Зв’язати» не питає.
  const titled = unitLinkModel(linksFolder({ titled: true }).dataset, linksFolder({ titled: true }).state);
  assert.equal(titled.derivable, true);
  assert.deepEqual(rowsOf(titled), [['Навчальна ланка', ['А0001'], 'title', SOURCE_TEXT.title, 'А0001']]);
  // Без номерів у ПММ зв’язати нема з чим.
  assert.equal(unitLinkModel({ ...dataset, unitCodes: [] }, state).derivable, false);
});

test('карта з вибору: лише підрозділи з номером; жодного — не можна; тексти після «Зв’язати»', () => {
  const { dataset, state } = linksFolder();
  const model = unitLinkModel(dataset, state);
  const both = linkMapFrom(model, ['1', '2']);
  assert.deepEqual(both, { map: { 'Навчальна ланка': ['А0001'], Управління: ['А0002'] }, chosen: 2, total: 2, missing: [], ok: true });
  assert.equal(linkedText(both), 'Зв’язано. Номери частин вказано для всіх підрозділів (2): фільтр за підрозділом діє й на таблицю ПММ.');
  const one = linkMapFrom(model, [0, 2]);
  assert.deepEqual(one, { map: { Управління: ['А0002'] }, chosen: 1, total: 2, missing: ['Навчальна ланка'], ok: true });
  assert.equal(linkedText(one), 'Зв’язано. Номери частин вказано для 1 з 2 підрозділів. Без номера лишився «Навчальна ланка»: '
    + 'для нього модулі пального за фільтром нічого не покажуть.');
  assert.equal(linkedText(one, { saved: true }).startsWith('Номери частин збережено. '), true);
  const none = linkMapFrom(model, ['0', '0']);
  assert.deepEqual([none.map, none.ok, none.missing], [null, false, ['Навчальна ланка', 'Управління']]);
  assert.deepEqual(linkMapFrom(model, ['9', 'x']).ok, false, 'невідомий варіант — як «не вказано»');
  const many = linkMapFrom({ rows: ['А', 'Б', 'В', 'Г', 'Ґ'].map(name => ({ key: name, name, options: [{ codes: [] }] })) }, []);
  assert.equal(linkedText({ ...many, chosen: 0 }).includes('Без номера «А», «Б», «В» і ще 2: для них'), true);
});

test('«Зв’язати» з картою: карта лягає в decisions.links, фільтр за підрозділом бере ПММ частини; «Розірвати» карту лишає', () => {
  const { core, dataset, state, rebuild } = linksFolder();
  const filtered = core.addFilter(state, unitFilter('Навчальна ланка'));
  assert.deepEqual(core.viewFor('fuel-left', filtered).meta.linkSuggestion, { id: LINK_UNIT, text: core.viewFor('fuel-left', filtered).meta.linkSuggestion.text });
  const pick = linkMapFrom(unitLinkModel(dataset, filtered), ['1', '2']);
  const linked = core.acceptLink(core.setLinkMap(filtered, LINK_UNIT, pick.map), LINK_UNIT);
  assert.deepEqual(linked.decisions.links, { accepted: [LINK_UNIT], declined: [], maps: { [LINK_UNIT]: { 'Навчальна ланка': ['А0001'], Управління: ['А0002'] } } });
  const left = core.viewFor('fuel-left', linked);
  assert.equal('linkSuggestion' in left.meta, false);
  assert.deepEqual(left.meta.appliedFilters[0].via, 'вся в/ч А0001 (через зв’язок)');
  // Набір даних, перебудований з рішеннями (як робить дашборд), бере номер із карти.
  const next = rebuild(linked.decisions);
  assert.deepEqual(next.subunits.map(sub => [sub.name, sub.unitCode, sub.unitCodeSource]), [['Навчальна ланка', 'А0001', 'decision'], ['Управління', 'А0002', 'decision']]);
  assert.deepEqual(unitCodesList(next, linked), [
    { name: 'Навчальна ланка', codes: ['А0001'], text: 'А0001 · вказано вами' },
    { name: 'Управління', codes: ['А0002'], text: 'А0002 · вказано вами' },
  ]);
  // «Розірвати»: пропозиція повертається, а збережений вибір — попередній у новому діалозі.
  const broken = core.breakLink(linked, LINK_UNIT);
  assert.ok('linkSuggestion' in core.viewFor('fuel-left', broken).meta);
  const again = unitLinkModel(rebuild(broken.decisions), broken);
  assert.deepEqual([again.status, again.saved], ['open', true]);
  assert.deepEqual(rowsOf(again).map(row => [row[0], row[3], row[4]]), [
    ['Навчальна ланка', 'вказано вами: А0001', 'А0001'],
    ['Управління', 'вказано вами: А0002', 'А0002'],
  ]);
  // Кілька номерів одного підрозділу — окремий варіант «А0001, А0002».
  const pair = unitLinkModel(dataset, core.setLinkMap(state, LINK_UNIT, { Управління: ['А0001', 'А0002'] }));
  assert.deepEqual(pair.rows[1].options.at(-1), { label: 'А0001, А0002', codes: ['А0001', 'А0002'] });
  assert.equal(pair.rows[1].selected, pair.rows[1].options.length - 1);
  assert.deepEqual(linkMapFrom(pair, ['0', String(pair.rows[1].selected)]).map, { Управління: ['А0001', 'А0002'] });
});

test('«— не вказано —» для виведеного номера — рішення: номер більше не діє, пальне за фільтром порожнє, діалог пам’ятає вибір', () => {
  const { core, dataset, state, rebuild } = linksFolder();
  const model = unitLinkModel(dataset, state);
  assert.deepEqual(model.rows[1].derived, ['А0002'], 'для «Управління» номер виведено з графи «Посада»');
  const pick = linkMapFrom(model, ['1', '0']);
  assert.deepEqual(pick, { map: { 'Навчальна ланка': ['А0001'], Управління: [] }, chosen: 1, total: 2, missing: ['Управління'], ok: true });
  assert.equal(linkedText(pick).includes('Без номера лишився «Управління»'), true);
  const linked = core.acceptLink(core.setLinkMap(state, LINK_UNIT, pick.map), LINK_UNIT);
  assert.deepEqual(linked.decisions.links.maps[LINK_UNIT], { 'Навчальна ланка': ['А0001'], Управління: [] });
  const next = rebuild(linked.decisions);
  assert.deepEqual(next.subunits.map(sub => [sub.name, sub.unitCode, sub.unitCodeSource, sub.unitCodes]),
    [['Навчальна ланка', 'А0001', 'decision', ['А0001']], ['Управління', null, 'decision', []]]);
  assert.deepEqual(unitCodesList(next, linked)[1], { name: 'Управління', codes: [], text: 'номера немає · вказано вами' });
  // Дашборд перебудовує ядро з рішеннями: модулі пального за фільтром «Управління» вже не беруть А0002.
  const after = createEasybaseCore(next, { today: LINKS_TODAY });
  const left = after.viewFor('fuel-left', after.addFilter(linked, unitFilter('Управління')));
  assert.equal(left.status, 'empty');
  assert.match(left.meta.hint, /У підрозділу «Управління» не вказано номерів частин/u);
  assert.equal(after.viewFor('fuel-left', after.addFilter(linked, unitFilter('Навчальна ланка'))).status, 'ok');
  // Новий діалог «Номери частин…» показує «— не вказано —», а не виведений номер.
  const again = unitLinkModel(next, linked);
  assert.deepEqual([again.rows[1].cleared, again.rows[1].options[again.rows[1].selected].label, again.rows[1].note],
    [true, LINKS_TEXT.none, `${SOURCE_TEXT.decision}: номера немає`]);
  assert.deepEqual(linkMapFrom(again, ['1', '0']).map, pick.map, 'той самий вибір — та сама карта');
  // Без явного вибору (рядок не з виведеним номером) порожнього списку в карті немає.
  assert.deepEqual(linkMapFrom(model, ['0', '2']).map, { Управління: ['А0002'] });
});

test('неточні збіги: інший запис імені, лише дата народження, різні дати, кілька посад і записів, тезки, позначки EasyFLY', () => {
  const { dataset } = linksFolder();
  const rows = inexactRows(dataset, {
    marks: [{ key: 'зразковий о п', ids: ['a', 'b'] }, { key: 'один', ids: ['c'] }],
    names: { a: 'Зразковий Олег Петрович', b: 'Зразковий Остап Павлович' },
  });
  assert.deepEqual(rows.map(row => [row.kind, row.chip, row.person, row.text, row.where]), [
    ['spelling', 'ім’я записано інакше', 'Умовний Андрій Іванович',
      'У Ф-21 — «УМОВНИЙ A.I.», у бойовому розрахунку — «Умовний Андрій Іванович»: easyBASE вважає їх однією особою.', 'Ф-21.xlsx · Навчальна ланка, рядок 7'],
    ['birth', 'за датою народження', 'Умовний Андрій Іванович',
      'Запис Ф-21 «УМОВНИХ A.І.» зіставлено з особою лише за ініціалами й датою народження 05.06.1994.', 'Ф-21.xlsx · Навчальна ланка, рядок 8'],
    ['birthDiff', 'різні дати народження', 'Тестенко Іван Петрович', 'Бойовий розрахунок: 01.02.1990, Ф-21: 01.02.1991.', 'Ф-21.xlsx · Навчальна ланка, рядок 5'],
    ['positions', 'кілька посад', 'Тестенко Іван Петрович', 'Обіймає 2 посади: Командир ланки, Навчальна ланка; Заступник командира, Управління.',
      'Бойовий розрахунок.xlsx · БР, рядок 4'],
    ['records', 'кілька записів Ф-21', 'Умовний Андрій Іванович', 'Має 2 записи Ф-21: Навчальна ланка, рядок 7; Навчальна ланка, рядок 8.',
      'Ф-21.xlsx · Навчальна ланка, рядок 7'],
    ['ambiguous', 'не зіставлено', 'ЗРАЗКОВИЙ О.П.',
      'Запис Ф-21 підходить 2 особам: «Зразковий Олег Петрович», «Зразковий Остап Павлович». Його не зв’язано ні з ким.', 'Ф-21.xlsx · Навчальна ланка, рядок 6'],
    ['marks', 'позначка EasyFLY', 'Зразковий Олег Петрович',
      'Позначку «Оновлює дані сама» не прикріплено: так записано 2 особи («Зразковий Олег Петрович», «Зразковий Остап Павлович»).', null],
  ]);
  assert.deepEqual(rows[0].ref, { key: 'УМОВНИЙ A.I.', fileName: 'Ф-21.xlsx', sheet: 'Навчальна ланка', row: 7 });
  assert.equal(rows.at(-1).ref, null);
  assert.deepEqual(inexactRows(null), []);
});

/** linksModel у мініатюрі: `n` розбіжностей (половина — звання, половина — наліт). */
function fakeLinks(n) {
  const entry = (file, row) => ({ key: 'Тестенко Іван Петрович', fileName: file, sheet: 'БР', row, writable: true, formId: `${file}|БР`, values: {} });
  const conflicts = Array.from({ length: n }, (_, i) => ({
    person: `особа ${i}`, key: `Особа ${i}`, field: i % 2 ? 'total' : 'rank', label: i % 2 ? 'Загальний наліт' : 'Військове звання',
    variants: [{ text: 'м-р', suspect: false, entries: [entry('А.xlsx', 4 + i)] }, { text: 'к-н', suspect: false, entries: [entry('Б.xlsx', 4 + i)] }],
  }));
  return {
    people: n + 2, linked: conflicts.map(item => ({ person: item.person, key: item.key, entries: [] })), conflicts, duplicates: [],
    pairs: [{ a: 'А.xlsx', b: 'Б.xlsx', people: n }],
    fields: [{ id: 'rank', label: 'Військове звання', count: Math.ceil(n / 2) }, { id: 'total', label: 'Загальний наліт', count: Math.floor(n / 2) }],
  };
}

test('шторка: пари й розбіжності не більше 300 з чесним «Показано 300 з N», вибір графи; поки читається — loading', () => {
  const { core, dataset, state } = linksFolder();
  const waiting = linksDrawer({ core, dataset, state });
  assert.deepEqual([waiting.title, waiting.loading, waiting.conflicts], [LINKS_TEXT.drawer, true, null]);
  const drawer = linksDrawer({ core, dataset, state, links: fakeLinks(305) });
  const part = drawer.conflicts;
  assert.equal(LINKS_LIMIT, 300);
  assert.deepEqual([part.rows.length, part.total, part.all, part.cut], [300, 305, 305, 'Показано 300 з 305 розбіжностей.']);
  assert.deepEqual(part.pairs, ['А.xlsx ↔ Б.xlsx · осіб 305']);
  assert.deepEqual(part.fields.map(item => item.label), ['Усі графи — 305', 'Військове звання — 153', 'Загальний наліт — 152']);
  assert.equal(part.summary, 'Та сама особа (прізвище + ініціали) у кількох таблицях: 305 з 307. Розбіжності — графи, де таблиці кажуть різне; клік по значенню відкриває запис.');
  assert.deepEqual(part.rows[0].variants[0].entries[0], { ref: { key: 'Тестенко Іван Петрович', fileName: 'А.xlsx', sheet: 'БР', row: 4 }, text: 'м-р — А.xlsx · БР' });
  const rank = linksDrawer({ core, dataset, state, links: fakeLinks(305), field: 'rank' }).conflicts;
  assert.deepEqual([rank.field, rank.rows.length, rank.cut], ['rank', 153, null]);
  assert.equal(linksDrawer({ core, dataset, state, links: fakeLinks(4), field: 'невідома' }).conflicts.field, '', 'невідома графа — усі');
  // Неточних збігів теж не більше 300.
  const many = { ...dataset, links: { ...dataset.links, multiRecord: Array.from({ length: 310 }, () => dataset.links.multiRecord[0]) } };
  const inexact = linksDrawer({ core, dataset: many, state, links: fakeLinks(1) }).inexact;
  assert.deepEqual([inexact.rows.length, inexact.total, inexact.cut], [300, 315, 'Показано 300 з 315 неточних збігів.']);
});

test('шторка: згори — числа картки «Зв’язки» з фільтром дашборда і чому розбіжності нижче рахуються інакше', () => {
  const { core, dataset, state } = linksFolder();
  const cardOf = next => {
    const placed = core.place(next, 'kpi-links');
    return core.viewFor(placed.lastId, placed).view;
  };
  const plainCard = cardOf(state);
  const plain = linksDrawer({ core, dataset, state, links: fakeLinks(4) }).card;
  assert.equal(plain.text, `Картка «Зв’язки»: у кількох таблицях ${plainCard.valueText} з 6 осіб, розбіжностей між бойовим розрахунком і Ф-21 — 0.`);
  assert.equal(plainCard.note, 'розбіжностей 0 · з 6 осіб', 'ті самі числа, що на картці');
  assert.equal(plain.filters, null, 'без фільтрів — без рядка про фільтр');
  assert.equal(plain.note, LINKS_TEXT.compareNote);
  assert.match(plain.note, /прізвищем з ініціалами.*без фільтрів дашборда/u);
  // Під фільтром «Підрозділ» шторка каже те саме, що картка, і називає фільтр.
  const filtered = core.addFilter(state, unitFilter('Управління'));
  const card = cardOf(filtered);
  const drawer = linksDrawer({ core, dataset, state: filtered, links: fakeLinks(4) });
  assert.equal(drawer.card.text, `Картка «Зв’язки»: у кількох таблицях ${card.valueText} з 1 особи, розбіжностей між бойовим розрахунком і Ф-21 — 0.`);
  assert.equal(card.note, 'розбіжностей 0 · з 1 особи');
  assert.equal(drawer.card.filters, 'Діє фільтр дашборда: Підрозділ — Управління.');
  assert.equal(drawer.conflicts.total, 4, 'розбіжності шторки фільтр не звужує');
  assert.deepEqual(core.linksSummary(filtered), { linked: Number(card.valueText), people: 1, conflicts: 0, filters: ['Підрозділ — Управління'] });
  // Картку «Зв’язки» не побудувати (одна таблиця з П.І.Б.) — рядка немає.
  const one = columnsFolder();
  assert.equal(one.core.linksSummary(one.state), null);
  assert.equal(linksDrawer({ core: one.core, dataset: one.dataset, state: one.state, links: fakeLinks(0) }).card, null);
  assert.equal(cardSummaryPart(null), null);
  assert.equal(cardSummaryPart({ linked: 2, people: 3, conflicts: 1, filters: ['А — Б', 'В — Г'] }).filters, 'Діють фільтри дашборда: А — Б; В — Г.');
});

test('шторка: рішення про зв’язки — стан, примітка, номери прийнятого й дії «Розірвати» / «Номери частин…» / «Повернути пропозицію»', () => {
  const { core, dataset, state } = linksFolder();
  const of = next => linksDrawer({ core, dataset, state: next, links: fakeLinks(0) }).decisions[0];
  const open = of(state);
  assert.deepEqual([open.status, open.statusLabel, open.tone, open.actions, open.codes], ['open', 'не вирішено', 'warn', [], []]);
  const accepted = of(core.acceptLink(state, LINK_UNIT));
  assert.deepEqual([accepted.statusLabel, accepted.tone, accepted.actions.map(item => [item.id, item.label])],
    ['зв’язано', 'good', [['break', 'Розірвати'], ['codes', 'Номери частин…']]]);
  assert.deepEqual(accepted.codes, [{ name: 'Навчальна ланка', codes: [], text: 'номера немає' }, { name: 'Управління', codes: ['А0002'], text: `А0002 · ${SOURCE_TEXT.text}` }]);
  assert.equal(accepted.note.startsWith('Фільтр за підрозділом діє в модулях пального'), true);
  const declined = of(core.declineLink(state, LINK_UNIT));
  assert.deepEqual([declined.statusLabel, declined.tone, declined.actions.map(item => item.label)], ['не зв’язано', 'neutral', ['Повернути пропозицію']]);
  assert.deepEqual([actionText('break'), actionText('restore'), actionText('?')], ['Зв’язок розірвано.', 'Пропозицію зв’язку повернуто.', '']);
  assert.equal(linksDrawer({ dataset, state }).decisions.length, 0, 'без ядра — без рішень');
});

test('чисте ядро зв’язків: без DOM, «зараз», сховищ і мережі; телефонів і грифа немає', () => {
  const source = readFileSync(new URL('../src/workspace/easybase/easybase-links-core.js', import.meta.url), 'utf8');
  for (const banned of ['document.', 'window.', 'Date.now', 'new Date()', 'localStorage', 'sessionStorage', 'indexedDB', 'fetch(', 'XMLHttpRequest', 'WebSocket', 'https:', 'innerHTML']) {
    assert.equal(source.includes(banned), false, banned);
  }
  assert.equal(/телефон|службового користування/iu.test(source), false);
  const { core, dataset, state } = linksFolder();
  const text = JSON.stringify(linksDrawer({ core, dataset, state, links: fakeLinks(3) }));
  assert.equal(/\+380|0000-000/u.test(text), false);
});
