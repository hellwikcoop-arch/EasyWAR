// Чиста частина графіків easyBASE (easybase-charts-core.js): таблиця «Таблицею» для кожного виду,
// дуги кілець замість пунктиру, календар за шириною, складання підписів осі, мініатюри каталогу.
// Лише синтетичні дані.
import test from 'node:test';
import assert from 'node:assert/strict';

import * as C from '../src/workspace/easybase/easybase-charts-core.js';
import { buildDataset } from '../src/workspace/easybase/easybase-data-core.js';
import { VIEW_MODULES, createEasybaseCore } from '../src/workspace/easybase/easybase-views-core.js';
import { moduleSheetViews } from './helpers/easybase-module-sheets.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';
import { SYNTHETIC_FOLDER, SYNTHETIC_TODAY, syntheticJournal, syntheticWorkbooks } from './fixtures/easybase-synthetic.mjs';

const N = C.THIN;

/* ------------------------------------------------------------------ види */

test('18 видів графіків, карусель окремо; варіанти частки й лінії', () => {
  assert.deepEqual([...C.CHART_KINDS], ['kpi', 'bars', 'columns', 'stacked', 'share', 'meters', 'line', 'histogram',
    'calendar', 'pivot', 'timeline', 'list', 'tiles', 'table', 'stats', 'banner', 'image', 'smart']);
  assert.deepEqual([...C.KINDS], [...C.CHART_KINDS, 'carousel']);
  assert.deepEqual(C.VARIANTS.share, ['ring', 'segmented', 'bars']);
  assert.deepEqual(C.VARIANTS.line, ['line', 'area', 'columns']);
  assert.equal(C.variantOf('share', 'segmented'), 'segmented');
  assert.equal(C.variantOf('share', 'зигзаг'), 'ring');
  assert.equal(C.variantOf('line', undefined), 'line');
  assert.equal(C.variantOf('bars', 'ring'), '');
  assert.ok(Object.isFrozen(C.CHART_KINDS) && Object.isFrozen(C.VARIANTS.share) && Object.isFrozen(C.PALETTE.tones));
});

test('стани «увага» й «критично» — з токенів дизайн-системи', () => {
  assert.equal(C.PALETTE.tones.warn, '#E9B65E');
  assert.equal(C.PALETTE.tones.bad, '#FF7474');
  assert.equal(C.PALETTE.series.length, C.SERIES_MAX);
  assert.equal(C.seriesVar(0), 'var(--eb-s1)');
  assert.equal(C.seriesVar(C.SERIES_MAX), 'var(--eb-s1)');
});

/* ------------------------------------------------------------------ «Таблицею» */

const VIEWS = {
  kpi: {
    view: { kind: 'kpi', label: 'Укомплектованість', valueText: '87 %', ring: 0.874, chip: { text: 'Норма' },
      delta: { text: '+2', label: 'За місяць' }, bars: [{ label: 'Жов', valueText: '85' }], note: 'Без вакантів' },
    table: { columns: ['Показник', 'Значення'], rows: [['Укомплектованість', '87 %'], ['Частка', '87 %'], ['Стан', 'Норма'],
      ['За місяць', '+2'], ['Жов', '85'], ['Примітка', 'Без вакантів']] },
  },
  bars: {
    view: { kind: 'bars', dimLabel: 'Посада', measureLabel: 'Осіб', rows: [{ label: 'Пілот', valueText: '4' }, { label: 'Штурман', valueText: '2' }] },
    table: { columns: ['Посада', 'Осіб'], rows: [['Пілот', '4'], ['Штурман', '2']] },
  },
  columns: {
    view: { kind: 'columns', dimLabel: 'Місяць', categories: [{ label: 'Січ' }, { label: 'Лют' }],
      series: [{ label: '2025', valueTexts: ['10', '12'] }, { label: '2026', valueTexts: ['14'] }] },
    table: { columns: ['Місяць', '2025', '2026'], rows: [['Січ', '10', '14'], ['Лют', '12', '—']] },
  },
  stacked: {
    view: { kind: 'stacked', dimLabel: 'Підрозділ', parts: [{ label: 'Є' }, { label: 'Бракує' }],
      rows: [{ label: '1 АЕ', values: [5, 1234], totalText: '1 239', extraText: 'увага' }, { label: '2 АЕ', values: [3], totalText: '3' }] },
    table: { columns: ['Підрозділ', 'Є', 'Бракує', 'Разом', 'Примітка'],
      rows: [['1 АЕ', '5', `1${N}234`, '1 239', 'увага'], ['2 АЕ', '3', '0', '3', '']] },
  },
  share: {
    view: { kind: 'share', items: [{ label: 'Норма', valueText: '6', shareText: '60 %' }, { label: 'Увага', valueText: '4', shareText: '40 %' }],
      totalText: '10', totalLabel: 'осіб' },
    table: { columns: ['Назва', 'Значення', 'Частка'], rows: [['Норма', '6', '60 %'], ['Увага', '4', '40 %'], ['Разом', '10 осіб', '']] },
  },
  meters: {
    view: { kind: 'meters', measureLabel: 'Год', rows: [{ label: 'Особа 1', valueText: '80', maxText: '100', shareText: '80 %' }] },
    table: { columns: ['Назва', 'Год', 'Максимум', 'Частка'], rows: [['Особа 1', '80', '100', '80 %']] },
  },
  line: {
    view: { kind: 'line', measureLabel: 'Наліт', points: [{ label: 'Січ', longLabel: 'Січень 2026' }, { label: 'Лют' }], series: [{ valueTexts: ['3', '5'] }] },
    table: { columns: ['Період', 'Наліт'], rows: [['Січень 2026', '3'], ['Лют', '5']] },
  },
  histogram: {
    view: { kind: 'histogram', measureLabel: 'Вік', unit: 'років', bins: [{ label: '20–29', count: 3 }, { label: '30–39', count: 0 }],
      meanText: '31', medianText: '30' },
    table: { columns: ['Вік, років', 'Кількість'], rows: [['20–29', '3'], ['30–39', '0'], ['Середнє', '31'], ['Медіана', '30']] },
  },
  calendar: {
    view: { kind: 'calendar', countLabel: 'Перевірок', from: '2026-11-01', to: '2026-12-31',
      days: [{ date: '2026-11-03', count: 2, items: ['А', 'Б'] }, { date: '2026-11-04', count: 0, items: [] }, { date: '2026-12-01', count: 1, items: ['В'] }] },
    table: { columns: ['Дата', 'Перевірок', 'Записи'], rows: [['03.11.2026', '2', 'А; Б'], ['01.12.2026', '1', 'В']] },
  },
  pivot: {
    view: { kind: 'pivot', rowLabel: 'Підрозділ', cols: [{ group: 'Клас', label: '1' }, { label: '2' }],
      rows: [{ label: '1 АЕ', valueTexts: ['2', '1'], totalText: '3' }], colTotals: ['2', '1', '3'] },
    table: { columns: ['Підрозділ', 'Клас · 1', '2', 'Разом'], rows: [['1 АЕ', '2', '1', '3'], ['Разом', '2', '1', '3']] },
  },
  timeline: {
    view: { kind: 'timeline', today: '2026-12-07', items: [{ label: 'ВЛК', sub: '', date: '2026-12-20', statusLabel: 'Скоро' },
      { label: 'ПМО', date: '2027-01-05', statusLabel: '' }] },
    table: { columns: ['Назва', 'Дата', 'Стан'], rows: [['ВЛК', '20.12.2026', 'Скоро'], ['ПМО', '05.01.2027', '']] },
  },
  list: {
    view: { kind: 'list', rows: [{ primary: 'Документ', secondary: 'наказ', dateText: '01.12.2026', chip: { text: 'Новий' } }, { primary: 'Інший' }] },
    table: { columns: ['Назва', 'Подробиці', 'Дата', 'Стан'], rows: [['Документ', 'наказ', '01.12.2026', 'Новий'], ['Інший', '', '', '']] },
  },
  tiles: {
    view: { kind: 'tiles', tiles: [{ label: 'Пілоти', valueText: '12' }], total: { valueText: '12' } },
    table: { columns: ['Назва', 'Значення'], rows: [['Пілоти', '12'], ['Разом', '12']] },
  },
  table: {
    view: { kind: 'table', columns: [{ key: 'name', label: 'П.І.Б.' }, { key: 'rank', label: 'Звання' }],
      rows: [{ name: 'Особа А', rank: 'капітан' }, { name: 'Особа Б' }] },
    table: { columns: ['П.І.Б.', 'Звання'], rows: [['Особа А', 'капітан'], ['Особа Б', '']] },
  },
  stats: {
    view: { kind: 'stats', items: [{ label: 'Середній вік', valueText: '31', sub: 'років' }],
      rows: [{ primary: 'Найстарший', secondary: '1 АЕ', chip: { text: '45' } }] },
    table: { columns: ['Показник', 'Значення', 'Подробиці'], rows: [['Середній вік', '31', 'років'], ['Найстарший', '45', '1 АЕ']] },
  },
  banner: {
    view: { kind: 'banner', heading: 'Увага', text: 'Перевірте ВЛК', valueText: '3', valueLabel: 'Осіб' },
    table: { columns: ['Показник', 'Значення'], rows: [['Увага', 'Перевірте ВЛК'], ['Осіб', '3']] },
  },
  image: {
    view: { kind: 'image', caption: 'Схема' },
    table: { columns: ['Зображення'], rows: [['Схема']] },
  },
  smart: {
    view: { kind: 'smart', heading: 'Наліт', valueText: '120 год', delta: { text: '+5', label: 'за тиждень' }, reason: '' },
    table: { columns: ['Показник', 'Значення', 'Зміна'], rows: [['Наліт', '120 год', '+5 за тиждень']] },
  },
};

test('«Таблицею» є для кожного з 18 видів: ті самі числа, що й на графіку', () => {
  assert.deepEqual(Object.keys(VIEWS), [...C.CHART_KINDS]);
  for (const [kind, { view, table }] of Object.entries(VIEWS)) {
    assert.deepEqual(C.tableOf(view), table, kind);
    assert.equal(C.isEmpty(view), false, `${kind}: є що малювати`);
  }
});

test('«Таблицею»: невідомий вид, карусель і порожнеча — порожня таблиця; isEmpty їх відсіює', () => {
  for (const v of [null, undefined, {}, { kind: 'зигзаг' }, { kind: 'carousel', slides: [1] }]) {
    assert.deepEqual(C.tableOf(v), { columns: [], rows: [] });
  }
  assert.equal(C.isEmpty(null), true);
  assert.equal(C.isEmpty({ kind: 'зигзаг' }), true);
  assert.equal(C.isEmpty({ kind: 'bars', rows: [] }), true);
  assert.equal(C.isEmpty({ kind: 'table', columns: [], rows: [{}] }), true);
  assert.equal(C.isEmpty({ kind: 'tiles', tiles: [], total: { valueText: '0' } }), false);
  assert.equal(C.isEmpty({ kind: 'calendar', from: '2026-01-01' }), false);
  assert.equal(C.isEmpty({ kind: 'banner' }), false);
});

test('числові стовпці й порожні стовпці таблиці-двійника', () => {
  const rows = [['А', '12', '01.12.2026', ''], ['Б', '−3', '', '']];
  assert.deepEqual(C.numericColumns(['Назва', 'Значення', 'Дата', 'X'], rows), [false, true, false, false]);
  assert.deepEqual(C.dropEmptyColumns(['Назва', 'Значення', 'Дата', 'X'], rows, 1),
    { columns: ['Назва', 'Значення', 'Дата'], rows: [['А', '12', '01.12.2026'], ['Б', '−3', '']] });
});

/* ------------------------------------------------------------------ дуги кілець */

test('дуга кільця: 0 — порожньо, 0,5 — половина, 1 — повне коло з двох половин', () => {
  assert.equal(C.arcPath(24, 24, 19, 0, 0), '');
  assert.equal(C.arcPath(24, 24, 19, 0, 0.5), 'M24 5A19 19 0 0 1 24 43');
  assert.equal(C.arcPath(24, 24, 19, 0, 1), 'M24 5A19 19 0 1 1 24 43A19 19 0 1 1 24 5Z');
  assert.equal(C.arcPath(24, 24, 19, 0, 0.25), 'M24 5A19 19 0 0 1 43 24');
  assert.equal(C.arcPath(24, 24, 19, 0, 0.75), 'M24 5A19 19 0 1 1 5 24', 'більше за половину — великий прапорець');
  assert.equal(C.arcPath(24, 24, 19, 0.25, 0.75), 'M43 24A19 19 0 0 1 5 24');
  assert.equal(C.arcPath(24, 24, 19, 0.6, 0.2), '', 'зворотна дуга порожня');
  assert.equal(C.arcPath(24, 24, 0, 0, 0.5), '', 'нульовий радіус');
  assert.equal(C.arcPath(24, 24, 19, NaN, 0.5), 'M24 5A19 19 0 0 1 24 43', 'нечисловий початок — нуль');
});

test('точка кола: 0 угорі, за годинниковою стрілкою, без −0', () => {
  assert.deepEqual(C.arcPoint(0, 0, 10, 0), [0, -10]);
  assert.deepEqual(C.arcPoint(0, 0, 10, 0.25), [10, 0]);
  assert.deepEqual(C.arcPoint(0, 0, 10, 0.5), [0, 10]);
  assert.deepEqual(C.arcPoint(0, 0, 10, 0.125), [7.071, -7.071]);
  assert.ok(!Object.is(C.arcPoint(0, 0, 10, 0.5)[0], -0));
});

test('частини кільця частки: одна — повне коло, нуль — без дуги, частини й проміжки дають оберт', () => {
  assert.deepEqual(C.shareArcs([5]), [{ start: 0, end: 1 }]);
  assert.deepEqual(C.shareArcs([]), []);
  assert.deepEqual(C.shareArcs([0, 0]), [null, null]);
  const r = 48;
  const gap = 2.2;
  const arcs = C.shareArcs([1, 0, 3], { r, gap });
  assert.equal(arcs[1], null);
  const [a, , b] = arcs;
  assert.ok(a.start > 0 && a.end < b.start && b.end < 1, 'частини йдуть по колу й не накладаються');
  const drawn = (a.end - a.start) + (b.end - b.start);
  assert.ok(Math.abs(drawn + 2 * gap / (2 * Math.PI * r) - 1) < 1e-9);
  assert.ok(Math.abs((b.end - b.start) / (a.end - a.start) - (3 * 2 * Math.PI * r / 4 - gap) / (2 * Math.PI * r / 4 - gap)) < 1e-9);
  for (const arc of arcs.filter(Boolean)) assert.match(C.arcPath(60, 60, r, arc.start, arc.end), /^M[\d.]+ [\d.]+A48 48 0 [01] 1 [\d.]+ [\d.]+$/);
});

/* ------------------------------------------------------------------ календар */

test('календар: місяців за шириною картки (2…12), на телефоні — 3', () => {
  assert.deepEqual([2, 4, 6, 8, 12].map(w => C.calendarMonths(w)), [4, 4, 6, 6, 12]);
  assert.equal(C.calendarMonths(12, true), 3);
  assert.equal(C.calendarMonths(2, true), 3);
});

test('календар: довгий період — лише місяці з записами, вікно тримає сьогодні; приховані враховано', () => {
  const view = { kind: 'calendar', from: '2026-01-01', to: '2026-12-31', days: [
    { date: '2026-03-02', count: 1 }, { date: '2026-06-10', count: 3 }, { date: '2026-09-01', count: 2 },
    { date: '2026-11-20', count: 1 }, { date: '2026-12-05', count: 4 }, { date: '2026-12-06', count: 0 },
  ] };
  const four = C.calendarLayout(view, { maxMonths: 4, today: '2026-12-07' });
  assert.deepEqual(four.months, [{ y: 2026, m: 5 }, { y: 2026, m: 8 }, { y: 2026, m: 10 }, { y: 2026, m: 11 }]);
  assert.equal(four.hidden, 8);
  assert.equal(four.maxC, 4);
  assert.equal(four.todayIso, '2026-12-07');
  assert.deepEqual(Object.keys(four.map).sort(), ['2026-03-02', '2026-06-10', '2026-09-01', '2026-11-20', '2026-12-05']);
  const all = C.calendarLayout(view, { maxMonths: 12, today: '2026-12-07' });
  assert.equal(all.months.length, 12);
  assert.equal(all.hidden, 0);
  const early = C.calendarLayout(view, { maxMonths: 3, today: '2026-04-01' });
  assert.deepEqual(early.months, [{ y: 2026, m: 2 }, { y: 2026, m: 5 }, { y: 2026, m: 8 }], 'вікно на місяць раніше за сьогодні');
  assert.equal(C.calendarLayout({ kind: 'calendar' }, { maxMonths: 4 }), null);
  assert.equal(C.calendarLayout({ kind: 'calendar', from: '2026-05-01', to: '2026-04-01' }, {}), null);
  const bare = C.calendarLayout({ kind: 'calendar', days: [{ date: '2026-02-10', count: 1 }, { date: '2026-04-03', count: 2 }] }, {});
  assert.deepEqual(bare.months, [{ y: 2026, m: 1 }, { y: 2026, m: 2 }, { y: 2026, m: 3 }], 'без періоду — від першого до останнього запису');
  assert.equal(bare.todayIso, '');
});

test('рівень клітинки календаря: 0…4', () => {
  assert.equal(C.calendarLevel(0, 10), 0);
  assert.deepEqual([1, 2, 3, 4].map(n => C.calendarLevel(n, 4)), [1, 2, 3, 4]);
  assert.deepEqual([1, 5, 10].map(n => C.calendarLevel(n, 10)), [1, 2, 4]);
});

/* ------------------------------------------------------------------ часова шкала */

test('часова шкала: період із записів ±7 днів, поділки тижнями, позначка сьогодні', () => {
  const tl = C.timelineLayout({ kind: 'timeline', today: '2026-12-07', items: [{ label: 'а', date: '2026-12-10' }, { label: 'б', date: '2026-12-24' }] });
  assert.equal(C.isoDay(tl.from), '2026-11-30');
  assert.equal(C.isoDay(tl.to), '2026-12-31');
  assert.equal(tl.hasToday, true);
  assert.deepEqual(tl.ticks.map(t => t.label), ['30.11', '07.12', '14.12', '21.12', '28.12']);
  assert.equal(tl.hidden, 0);
  assert.equal(tl.pos(tl.from), 0);
  assert.equal(tl.pos(tl.to), 100);
  const many = C.timelineLayout({ kind: 'timeline', from: '2026-01-01', to: '2026-12-31', today: '2026-06-01',
    items: Array.from({ length: 15 }, (_, i) => ({ label: `р${i}`, date: `2026-06-${String(i + 1).padStart(2, '0')}` })) });
  assert.equal(many.shown.length, C.TIMELINE_LIMIT);
  assert.equal(many.hidden, 3);
  assert.ok(many.to - many.from < 60 * C.DAY, 'на довгому періоді вісь звужується до показаних рядків');
  assert.equal(C.timelineLayout({ kind: 'timeline', items: [] }), null);
});

/* ------------------------------------------------------------------ підписи осі */

test('складання підписів осі: крок, притиснутий перший і останній, підпис за кінцем осі не показано', () => {
  assert.equal(C.axisStep(30, 40), 1);
  assert.equal(C.axisStep(50, 20), 3);
  assert.deepEqual(C.axisFold(0, 100, 10), { k: 1, slot: 0, items: [] });
  const wide = C.axisFold(10, 400, 30);
  assert.equal(wide.k, 1);
  assert.ok(wide.items.every(it => it.on && !it.start && !it.end));
  const tight = C.axisFold(12, 240, 50);
  assert.equal(tight.k, 4, 'широкий перший підпис притиснуто ліворуч: крок росте, щоб він не налазив на наступний');
  assert.deepEqual(tight.items.map((it, i) => (it.on ? i : -1)).filter(i => i >= 0), [0, 4, 8]);
  assert.equal(tight.items[0].start, true);
  const ends = C.axisFold(9, 180, 30);
  assert.equal(ends.k, 2);
  assert.equal(ends.items[0].start, true);
  assert.equal(ends.items[8].end, true, 'останній підпис притиснуто праворуч');
  const over = C.axisFold(7, 70, 32);
  assert.equal(over.k, 5);
  assert.equal(over.items[5].on, false, 'підпис по центру, що вилазить за кінець осі, прибрано');
  assert.deepEqual(over.items.map(it => it.on), [true, false, false, false, false, false, false]);
});

test('короткі слова зі скісною рискою не розриваються', () => {
  const parts = C.slashWords('в/ч А1234 і км/год');
  assert.deepEqual(parts, [{ text: 'в/ч', nb: true }, { text: ' А1234 і ', nb: false }, { text: 'км/год', nb: true }]);
  assert.equal(parts.map(p => p.text).join(''), 'в/ч А1234 і км/год');
  assert.deepEqual(C.slashWords('без риски'), [{ text: 'без риски', nb: false }]);
  assert.deepEqual(C.slashWords('дуже-довге-слово/ще-довше'), [{ text: 'дуже-довге-слово/ще-довше', nb: false }]);
  assert.deepEqual(C.slashWords(null), [{ text: '', nb: false }]);
});

/* ------------------------------------------------------------------ числа */

test('числа графіків: тонкий пробіл між тисячами, кома, справжній мінус', () => {
  assert.equal(C.fmtNum(1234567.5), `1${N}234${N}567,5`);
  assert.equal(C.fmtNum(-3), '−3');
  assert.equal(C.fmtNum(2.5, 2), '2,50');
  assert.equal(C.fmtNum(NaN), '—');
  assert.equal(C.fmtNum('12'), '—');
  assert.deepEqual(C.niceScale(87, true), { max: 100, step: 25, ticks: [0, 25, 50, 75, 100], digits: 0 });
  assert.deepEqual(C.niceScale(9, true), { max: 10, step: 5, ticks: [0, 5, 10], digits: 0 }, 'для цілих — без кроку 2,5');
  assert.deepEqual(C.niceScale(0.9, false), { max: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1], digits: 2 });
  assert.deepEqual(C.niceScale(0, true), { max: 1, step: 1, ticks: [0, 1], digits: 0 });
  const forms = ['день', 'дні', 'днів'];
  assert.deepEqual([1, 3, 5, 11, 21, 22, 25, 111].map(n => C.plural(n, forms)), ['день', 'дні', 'днів', 'днів', 'день', 'дні', 'днів', 'днів']);
});

/* ------------------------------------------------------------------ мініатюри каталогу */

test('мініатюра каталогу: без аргументу даних, стала, для кожного виду; кільце — коло й дуга-шлях', () => {
  assert.ok(C.previewShapes.length <= 2, 'previewShapes(kind, variant) — без даних');
  for (const kind of C.KINDS) {
    const variants = C.VARIANTS[kind] || [undefined];
    for (const variant of variants) {
      const one = C.previewShapes(kind, variant);
      assert.ok(one.length > 0, `${kind}/${variant}: є фігури`);
      assert.equal(JSON.stringify(C.previewShapes(kind, variant)), JSON.stringify(one), `${kind}/${variant}: щоразу та сама`);
      for (const [tag, attrs] of one) {
        assert.ok(['rect', 'path', 'circle'].includes(tag), `${kind}: ${tag}`);
        assert.match(attrs.class, /^ebc-pv-[a-z0-9]+$/);
        assert.ok(!Object.keys(attrs).some(key => /dash/i.test(key)), `${kind}: без пунктиру`);
      }
    }
  }
  const json = (k, v) => JSON.stringify(C.previewShapes(k, v));
  assert.equal(new Set(C.VARIANTS.share.map(v => json('share', v))).size, 3, 'три варіанти частки різні');
  assert.equal(new Set(C.VARIANTS.line.map(v => json('line', v))).size, 3, 'три варіанти лінії різні');
  assert.equal(json('share', 'зигзаг'), json('share', 'ring'));
  for (const [kind, variant] of [['share', 'ring'], ['kpi', undefined]]) {
    const shapes = C.previewShapes(kind, variant);
    assert.ok(shapes.some(([tag, a]) => tag === 'circle' && a.class === 'ebc-pv-ring'), `${kind}: доріжка кільця`);
    assert.ok(shapes.some(([tag, a]) => tag === 'path' && a.class === 'ebc-pv-rarc' && /a\d+ \d+ 0 [01] 1/.test(a.d)), `${kind}: дуга — шлях`);
  }
  assert.deepEqual(C.previewShapes('зигзаг'), [['rect', { x: 6, y: 8, width: 52, height: 28, rx: 3, class: 'ebc-pv-t' }]]);
  assert.equal(C.PREVIEW_VIEWBOX, '0 0 64 44');
});

/* ------------------------------------------------------------------ узгодженість із видами ядра */

function checkCoreViews(core, label) {
  const state = core.defaultState();
  let drawn = 0;
  for (const id of VIEW_MODULES) {
    const result = core.viewFor(id, state);
    if (result.status !== 'ok' || !result.view) continue;
    const view = result.view;
    assert.ok(C.KINDS.includes(view.kind), `${label} ${id}: вид ${view.kind} знає render()`);
    if (C.isEmpty(view) || view.kind === 'carousel') continue;
    const table = C.tableOf(view);
    assert.ok(table.columns.length > 0, `${label} ${id}: «Таблицею» має стовпці`);
    for (const row of table.rows) {
      assert.equal(row.length, table.columns.length, `${label} ${id}: рядок як заголовок`);
      assert.ok(row.every(cell => typeof cell === 'string'), `${label} ${id}: клітинки — текст`);
    }
    drawn++;
  }
  return drawn;
}

test('види з синтетичних аркушів модулів: кожен має «Таблицею» з тими самими стовпцями', () => {
  const dataset = buildDataset({ files: [], books: [], views: moduleSheetViews(), extras: [], errors: [] }, { today: '2026-12-07' });
  assert.ok(checkCoreViews(createEasybaseCore(dataset), 'аркуші') > 10);
});

test('види із синтетичної теки через читач: кожен має «Таблицею»', async t => {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return;
  }
  const output = await readBooks(await syntheticWorkbooks());
  const dataset = buildDataset({ ...output, journal: syntheticJournal() }, { today: SYNTHETIC_TODAY, folder: SYNTHETIC_FOLDER });
  assert.ok(checkCoreViews(createEasybaseCore(dataset), 'тека') > 20);
});
