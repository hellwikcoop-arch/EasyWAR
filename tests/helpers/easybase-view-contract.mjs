// Суворий перевіряч форми виду й метаданих модуля easyBASE (розділ 7 SPEC прототипу) — перенесено з
// прототипу (test/view-contract.mjs) з такими відмінностями:
//  • у метаданих немає «stage», «stageLabel» і «canFillExample»: етапу «пропозиція» і заповнення прикладом
//    у робочому середовищі немає;
//  • «сьогодні» і роль фільтрів передаються ззовні (`today`, `filterRoles`), модуль каталогу — `moduleOf`;
//  • «частина даних» через файл, який не вдалося прочитати, може не мати ні рахунку, ні стовпців:
//    `countText` — рядок (може бути порожнім), `colIds` — список (може бути порожнім);
//  • «via» у фільтрі — будь-яка частина («вся … (через зв’язок)»).
// Лише синтетичні дані; помилка — повідомлення assert із місцем у виді.
import assert from 'node:assert/strict';
import { date, isIso } from '../../src/workspace/easybase/easybase-format-core.js';

export function makeContract({ today, filterRoles, moduleOf }) {
const TODAY = today;
const AS_OF = `станом на ${date(today)}`;
const TONES = ['accent', 'good', 'warn', 'bad', 'neutral'];
const ICONS = ['table', 'people', 'vacant', 'check', 'plane', 'fuel', 'medical', 'link', 'calendar'];
const LINK_TEXT = 'У таблиці ПММ немає «Підрозділу», але є «Військова частина». Зв’язати, щоб фільтр за підрозділом діяв і тут?';
const isText = value => typeof value === 'string' && value.trim().length > 0;
const isNumber = value => typeof value === 'number' && Number.isFinite(value);
const text = (value, where) => assert.ok(isText(value), `${where}: потрібен непорожній текст, а є ${JSON.stringify(value)}`);
const number = (value, where) => assert.ok(isNumber(value), `${where}: потрібне число, а є ${JSON.stringify(value)}`);
const tone = (value, where) => assert.ok(TONES.includes(value), `${where}: невідомий тон ${JSON.stringify(value)}`);
const iso = (value, where) => assert.ok(isIso(value), `${where}: потрібна дата РРРР-ММ-ДД, а є ${JSON.stringify(value)}`);
const list = (value, where, min = 0) => assert.ok(Array.isArray(value) && value.length >= min, `${where}: потрібен список щонайменше з ${min}`);
function shape(obj, required, optional, where) {
  assert.ok(obj && typeof obj === 'object' && !Array.isArray(obj), `${where}: потрібен об’єкт`);
  for (const key of required) assert.ok(Object.prototype.hasOwnProperty.call(obj, key), `${where}: немає поля «${key}»`);
  for (const key of Object.keys(obj)) assert.ok(required.includes(key) || optional.includes(key), `${where}: зайве поле «${key}»`);
}
function pick(value, where) {
  shape(value, ['role', 'value', 'label'], [], `${where}.pick`);
  assert.ok(filterRoles.includes(value.role), `${where}.pick: роль ${value.role}`);
  text(value.value, `${where}.pick.value`);
  text(value.label, `${where}.pick.label`);
}
const maybePick = (obj, where) => { if ('pick' in obj) pick(obj.pick, where); };
function chip(value, where) {
  shape(value, ['text', 'tone'], ['pick'], `${where}.chip`);
  text(value.text, `${where}.chip.text`);
  tone(value.tone, `${where}.chip.tone`);
  maybePick(value, `${where}.chip`);
}
function listRows(rows, where) {
  list(rows, where);
  rows.forEach((row, i) => {
    shape(row, ['primary', 'secondary'], ['dateText', 'chip', 'pick'], `${where}[${i}]`);
    text(row.primary, `${where}[${i}].primary`);
    text(row.secondary, `${where}[${i}].secondary`);
    if ('dateText' in row) text(row.dateText, `${where}[${i}].dateText`);
    if ('chip' in row) chip(row.chip, `${where}[${i}]`);
    maybePick(row, `${where}[${i}]`);
  });
}
function series(items, length, where) {
  list(items, where, 1);
  items.forEach((item, i) => {
    shape(item, ['key', 'label', 'values', 'valueTexts'], [], `${where}[${i}]`);
    text(item.key, `${where}[${i}].key`);
    text(item.label, `${where}[${i}].label`);
    assert.equal(item.values.length, length, `${where}[${i}].values: довжина`);
    assert.equal(item.valueTexts.length, length, `${where}[${i}].valueTexts: довжина`);
    item.values.forEach((value, j) => assert.ok(value === null || isNumber(value), `${where}[${i}].values[${j}]`));
    item.valueTexts.forEach((value, j) => text(value, `${where}[${i}].valueTexts[${j}]`));
  });
  assert.equal(new Set(items.map(item => item.key)).size, items.length, `${where}: ключі серій повторюються`);
}
const uniqueKeys = (rows, where) => assert.equal(new Set(rows.map(row => row.key)).size, rows.length, `${where}: ключі повторюються`);

// Суворий перевіряч форми кожного виду (розділ 7 SPEC).
const VIEW = {
  kpi(view, where) {
    shape(view, ['kind', 'icon', 'label', 'sub', 'valueText', 'tone', 'parts'], ['ring', 'chip', 'note', 'noteTone', 'delta', 'bars', 'pick', 'statusTone'], where);
    if ('statusTone' in view) assert.equal(view.statusTone, true, `${where}.statusTone`);
    assert.ok(ICONS.includes(view.icon), `${where}: значок ${view.icon}`);
    ['label', 'sub', 'valueText'].forEach(key => text(view[key], `${where}.${key}`));
    tone(view.tone, `${where}.tone`);
    list(view.parts, `${where}.parts`, 1);
    view.parts.forEach(part => assert.ok(['number', 'change', 'ring', 'bars'].includes(part), `${where}.parts: ${part}`));
    if ('ring' in view) { number(view.ring, `${where}.ring`); assert.ok(view.ring >= 0 && view.ring <= 1 && view.parts.includes('ring'), `${where}.ring`); }
    if ('chip' in view) chip(view.chip, where);
    if ('note' in view) text(view.note, `${where}.note`);
    if ('noteTone' in view) tone(view.noteTone, `${where}.noteTone`);
    if ('delta' in view) {
      shape(view.delta, ['text', 'dir', 'label'], [], `${where}.delta`);
      text(view.delta.text, `${where}.delta.text`);
      text(view.delta.label, `${where}.delta.label`);
      assert.ok(['up', 'down', 'flat'].includes(view.delta.dir) && view.parts.includes('change'), `${where}.delta.dir`);
    }
    if ('bars' in view) {
      assert.ok(view.parts.includes('bars'), `${where}.bars без частини`);
      list(view.bars, `${where}.bars`, 1);
      view.bars.forEach((bar, i) => {
        shape(bar, ['label', 'value', 'valueText'], [], `${where}.bars[${i}]`);
        text(bar.label, `${where}.bars[${i}].label`); number(bar.value, `${where}.bars[${i}].value`); text(bar.valueText, `${where}.bars[${i}].valueText`);
      });
    }
    maybePick(view, where);
  },
  bars(view, where) {
    shape(view, ['kind', 'dimLabel', 'measureLabel', 'rows'], [], where);
    text(view.dimLabel, `${where}.dimLabel`); text(view.measureLabel, `${where}.measureLabel`);
    list(view.rows, `${where}.rows`, 1);
    assert.ok(view.rows.length <= 11, `${where}.rows: не більш як 10 рядків та «Інші»`);
    view.rows.forEach((row, i) => {
      shape(row, ['key', 'label', 'value', 'valueText'], ['pick'], `${where}.rows[${i}]`);
      text(row.key, `${where}.rows[${i}].key`); text(row.label, `${where}.rows[${i}].label`);
      number(row.value, `${where}.rows[${i}].value`); text(row.valueText, `${where}.rows[${i}].valueText`);
      assert.ok(row.value >= 0, `${where}.rows[${i}].value від’ємне`);
      maybePick(row, `${where}.rows[${i}]`);
    });
    uniqueKeys(view.rows, `${where}.rows`);
  },
  columns(view, where) {
    shape(view, ['kind', 'dimLabel', 'measureLabel', 'categories', 'series'], [], where);
    text(view.dimLabel, `${where}.dimLabel`); text(view.measureLabel, `${where}.measureLabel`);
    list(view.categories, `${where}.categories`, 1);
    view.categories.forEach((item, i) => {
      shape(item, ['key', 'label'], ['pick', 'longLabel', 'shortLabel'], `${where}.categories[${i}]`);
      text(item.key, `${where}.categories[${i}].key`); text(item.label, `${where}.categories[${i}].label`);
      if ('longLabel' in item) text(item.longLabel, `${where}.categories[${i}].longLabel`);
      if ('shortLabel' in item) text(item.shortLabel, `${where}.categories[${i}].shortLabel`);
      maybePick(item, `${where}.categories[${i}]`);
    });
    uniqueKeys(view.categories, `${where}.categories`);
    series(view.series, view.categories.length, `${where}.series`);
    assert.ok(view.series.length <= 2, `${where}.series: одна або дві серії`);
  },
  stacked(view, where) {
    shape(view, ['kind', 'dimLabel', 'parts', 'rows'], [], where);
    text(view.dimLabel, `${where}.dimLabel`);
    list(view.parts, `${where}.parts`, 2);
    view.parts.forEach((part, i) => {
      shape(part, ['key', 'label', 'tone'], [], `${where}.parts[${i}]`);
      text(part.key, `${where}.parts[${i}].key`); text(part.label, `${where}.parts[${i}].label`); tone(part.tone, `${where}.parts[${i}].tone`);
    });
    list(view.rows, `${where}.rows`, 1);
    view.rows.forEach((row, i) => {
      shape(row, ['key', 'label', 'values', 'totalText'], ['extraText', 'pick'], `${where}.rows[${i}]`);
      text(row.key, `${where}.rows[${i}].key`); text(row.label, `${where}.rows[${i}].label`); text(row.totalText, `${where}.rows[${i}].totalText`);
      assert.equal(row.values.length, view.parts.length, `${where}.rows[${i}].values: довжина`);
      row.values.forEach((value, j) => { number(value, `${where}.rows[${i}].values[${j}]`); assert.ok(value >= 0); });
      if ('extraText' in row) text(row.extraText, `${where}.rows[${i}].extraText`);
      maybePick(row, `${where}.rows[${i}]`);
    });
    uniqueKeys(view.rows, `${where}.rows`);
  },
  share(view, where) {
    shape(view, ['kind', 'totalText', 'totalLabel', 'items'], ['ordinal'], where);
    text(view.totalText, `${where}.totalText`); text(view.totalLabel, `${where}.totalLabel`);
    if ('ordinal' in view) assert.equal(view.ordinal, true, `${where}.ordinal`);
    list(view.items, `${where}.items`, 1);
    view.items.forEach((item, i) => {
      shape(item, ['key', 'label', 'value', 'valueText', 'shareText'], ['tone', 'pick', 'step'], `${where}.items[${i}]`);
      if ('step' in item) assert.ok(Number.isInteger(item.step) && item.step >= 0 && view.ordinal, `${where}.items[${i}].step`);
      if (view.ordinal && i) assert.ok(item.step > view.items[i - 1].step, `${where}.items: порядкова шкала не за порядком`);
      ['key', 'label', 'valueText', 'shareText'].forEach(key => text(item[key], `${where}.items[${i}].${key}`));
      number(item.value, `${where}.items[${i}].value`);
      assert.ok(item.value > 0, `${where}.items[${i}].value має бути більшим за нуль`);
      if ('tone' in item) tone(item.tone, `${where}.items[${i}].tone`);
      maybePick(item, `${where}.items[${i}]`);
    });
    uniqueKeys(view.items, `${where}.items`);
  },
  meters(view, where) {
    shape(view, ['kind', 'measureLabel', 'rows'], [], where);
    text(view.measureLabel, `${where}.measureLabel`);
    list(view.rows, `${where}.rows`, 1);
    view.rows.forEach((row, i) => {
      shape(row, ['key', 'label', 'value', 'max', 'valueText', 'maxText', 'shareText', 'tone'], ['pick'], `${where}.rows[${i}]`);
      ['key', 'label', 'valueText', 'maxText', 'shareText'].forEach(key => text(row[key], `${where}.rows[${i}].${key}`));
      number(row.value, `${where}.rows[${i}].value`); number(row.max, `${where}.rows[${i}].max`);
      assert.ok(row.max > 0 && row.value >= 0, `${where}.rows[${i}]: межа й факт`);
      tone(row.tone, `${where}.rows[${i}].tone`);
      maybePick(row, `${where}.rows[${i}]`);
    });
    uniqueKeys(view.rows, `${where}.rows`);
  },
  line(view, where) {
    shape(view, ['kind', 'measureLabel', 'points', 'series'], ['areaKey'], where);
    text(view.measureLabel, `${where}.measureLabel`);
    if ('areaKey' in view) assert.ok(view.series.some(item => item.key === view.areaKey), `${where}.areaKey: немає такої серії`);
    list(view.points, `${where}.points`, 1);
    view.points.forEach((point, i) => {
      shape(point, ['key', 'label', 'longLabel'], [], `${where}.points[${i}]`);
      assert.match(point.key, /^\d{4}-\d{2}$/, `${where}.points[${i}].key`);
      text(point.label, `${where}.points[${i}].label`); text(point.longLabel, `${where}.points[${i}].longLabel`);
      if (i) assert.ok(view.points[i - 1].key < point.key, `${where}.points: не за часом`);
    });
    series(view.series, view.points.length, `${where}.series`);
  },
  histogram(view, where) {
    shape(view, ['kind', 'measureLabel', 'unit', 'bins', 'meanText', 'medianText'], ['unitForms'], where);
    if ('unitForms' in view) { assert.equal(view.unitForms.length, 3, `${where}.unitForms`); view.unitForms.forEach(form => text(form, `${where}.unitForms`)); }
    ['measureLabel', 'unit', 'meanText', 'medianText'].forEach(key => text(view[key], `${where}.${key}`));
    list(view.bins, `${where}.bins`, 1);
    view.bins.forEach((bin, i) => {
      shape(bin, ['label', 'from', 'to', 'count'], [], `${where}.bins[${i}]`);
      text(bin.label, `${where}.bins[${i}].label`);
      ['from', 'to', 'count'].forEach(key => number(bin[key], `${where}.bins[${i}].${key}`));
      assert.ok(bin.from <= bin.to && bin.count >= 0 && Number.isInteger(bin.count), `${where}.bins[${i}]`);
      if (i) assert.equal(bin.from, view.bins[i - 1].to + 1, `${where}.bins: проміжки не суміжні`);
    });
  },
  calendar(view, where) {
    shape(view, ['kind', 'from', 'to', 'countLabel', 'days'], ['countForms'], where);
    iso(view.from, `${where}.from`); iso(view.to, `${where}.to`); text(view.countLabel, `${where}.countLabel`);
    if ('countForms' in view) { list(view.countForms, `${where}.countForms`, 3); view.countForms.forEach((form, i) => text(form, `${where}.countForms[${i}]`)); }
    assert.ok(view.from <= view.to, `${where}: межі`);
    list(view.days, `${where}.days`, 1);
    view.days.forEach((day, i) => {
      shape(day, ['date', 'count', 'items'], [], `${where}.days[${i}]`);
      iso(day.date, `${where}.days[${i}].date`);
      assert.ok(day.date >= view.from && day.date <= view.to, `${where}.days[${i}]: поза межами`);
      assert.ok(Number.isInteger(day.count) && day.count > 0 && day.count === day.items.length, `${where}.days[${i}].count`);
      day.items.forEach((item, j) => text(item, `${where}.days[${i}].items[${j}]`));
      if (i) assert.ok(view.days[i - 1].date < day.date, `${where}.days: не за датою`);
    });
  },
  pivot(view, where) {
    shape(view, ['kind', 'rowLabel', 'colLabel', 'valueLabel', 'cols', 'rows', 'colTotals', 'max'], [], where);
    ['rowLabel', 'colLabel', 'valueLabel'].forEach(key => text(view[key], `${where}.${key}`));
    list(view.cols, `${where}.cols`, 1);
    view.cols.forEach((col, i) => {
      shape(col, ['key', 'label'], ['group', 'pick'], `${where}.cols[${i}]`);
      text(col.key, `${where}.cols[${i}].key`); text(col.label, `${where}.cols[${i}].label`);
      if ('group' in col) text(col.group, `${where}.cols[${i}].group`);
      maybePick(col, `${where}.cols[${i}]`);
    });
    list(view.rows, `${where}.rows`, 1);
    let max = 0;
    view.rows.forEach((row, i) => {
      shape(row, ['key', 'label', 'values', 'valueTexts', 'totalText'], ['pick'], `${where}.rows[${i}]`);
      text(row.key, `${where}.rows[${i}].key`); text(row.label, `${where}.rows[${i}].label`); text(row.totalText, `${where}.rows[${i}].totalText`);
      assert.equal(row.values.length, view.cols.length, `${where}.rows[${i}].values: довжина`);
      assert.equal(row.valueTexts.length, view.cols.length, `${where}.rows[${i}].valueTexts: довжина`);
      row.values.forEach((value, j) => { number(value, `${where}.rows[${i}].values[${j}]`); max = Math.max(max, value); });
      row.valueTexts.forEach((value, j) => text(value, `${where}.rows[${i}].valueTexts[${j}]`));
      maybePick(row, `${where}.rows[${i}]`);
    });
    assert.equal(view.colTotals.length, view.cols.length, `${where}.colTotals: довжина`);
    view.colTotals.forEach((value, i) => text(value, `${where}.colTotals[${i}]`));
    number(view.max, `${where}.max`);
    assert.equal(view.max, max, `${where}.max не дорівнює найбільшій клітинці`);
    uniqueKeys(view.rows, `${where}.rows`);
    uniqueKeys(view.cols, `${where}.cols`);
  },
  timeline(view, where) {
    shape(view, ['kind', 'from', 'to', 'today', 'items'], [], where);
    iso(view.from, `${where}.from`); iso(view.to, `${where}.to`);
    assert.equal(view.today, TODAY, `${where}.today`);
    assert.ok(view.from <= view.to, `${where}: межі`);
    list(view.items, `${where}.items`, 1);
    view.items.forEach((item, i) => {
      shape(item, ['key', 'label', 'sub', 'date', 'tone', 'statusLabel'], ['pick'], `${where}.items[${i}]`);
      ['key', 'label', 'sub', 'statusLabel'].forEach(key => text(item[key], `${where}.items[${i}].${key}`));
      iso(item.date, `${where}.items[${i}].date`); tone(item.tone, `${where}.items[${i}].tone`);
      assert.ok(item.date >= view.from && item.date <= view.to, `${where}.items[${i}]: поза межами осі`);
      if (i) assert.ok(view.items[i - 1].date <= item.date, `${where}.items: не за датою`);
      maybePick(item, `${where}.items[${i}]`);
    });
    uniqueKeys(view.items, `${where}.items`);
  },
  list(view, where) {
    shape(view, ['kind', 'rows'], ['moreText'], where);
    listRows(view.rows, `${where}.rows`);
    assert.ok(view.rows.length >= 1, `${where}.rows порожній`);
    if ('moreText' in view) text(view.moreText, `${where}.moreText`);
  },
  tiles(view, where) {
    shape(view, ['kind', 'total', 'tiles'], [], where);
    shape(view.total, ['valueText', 'label', 'sub'], [], `${where}.total`);
    ['valueText', 'label', 'sub'].forEach(key => text(view.total[key], `${where}.total.${key}`));
    list(view.tiles, `${where}.tiles`, 1);
    view.tiles.forEach((tile, i) => {
      shape(tile, ['key', 'label', 'valueText', 'sub'], ['pick'], `${where}.tiles[${i}]`);
      ['key', 'label', 'valueText', 'sub'].forEach(key => text(tile[key], `${where}.tiles[${i}].${key}`));
      maybePick(tile, `${where}.tiles[${i}]`);
    });
    uniqueKeys(view.tiles, `${where}.tiles`);
  },
  table(view, where) {
    shape(view, ['kind', 'columns', 'rows', 'shownText'], [], where);
    text(view.shownText, `${where}.shownText`);
    list(view.columns, `${where}.columns`, 1);
    view.columns.forEach((col, i) => {
      shape(col, ['key', 'label'], ['align', 'chipTone'], `${where}.columns[${i}]`);
      text(col.key, `${where}.columns[${i}].key`); text(col.label, `${where}.columns[${i}].label`);
      if ('align' in col) assert.ok(['left', 'right', 'center'].includes(col.align), `${where}.columns[${i}].align`);
      if ('chipTone' in col) text(col.chipTone, `${where}.columns[${i}].chipTone`);
    });
    const keys = view.columns.map(col => col.key);
    // Стовпець-позначка (chipTone) бере тон із поля рядка: стан показується значком і словом, не лише кольором.
    const toneKeys = view.columns.filter(col => col.chipTone).map(col => col.chipTone);
    list(view.rows, `${where}.rows`, 1);
    view.rows.forEach((row, i) => {
      shape(row, keys, ['tone'].concat(toneKeys), `${where}.rows[${i}]`);
      keys.forEach(key => text(row[key], `${where}.rows[${i}].${key}`));
      if ('tone' in row) tone(row.tone, `${where}.rows[${i}].tone`);
      toneKeys.forEach(key => { if (row[key] != null) tone(row[key], `${where}.rows[${i}].${key}`); });
    });
  },
  stats(view, where) {
    shape(view, ['kind', 'items'], ['rows', 'moreText'], where);
    list(view.items, `${where}.items`, 1);
    view.items.forEach((item, i) => {
      shape(item, ['label', 'valueText', 'tone'], ['sub'], `${where}.items[${i}]`);
      text(item.label, `${where}.items[${i}].label`); text(item.valueText, `${where}.items[${i}].valueText`); tone(item.tone, `${where}.items[${i}].tone`);
      if ('sub' in item) text(item.sub, `${where}.items[${i}].sub`);
    });
    if ('rows' in view) listRows(view.rows, `${where}.rows`);
    if ('moreText' in view) text(view.moreText, `${where}.moreText`);
  },
  banner(view, where) {
    shape(view, ['kind', 'heading', 'text', 'live', 'size'], ['valueText', 'valueLabel'], where);
    assert.equal(typeof view.heading, 'string'); assert.equal(typeof view.text, 'string'); assert.equal(typeof view.live, 'boolean');
    assert.ok(['big', 'mid', 'small'].includes(view.size), `${where}.size`);
    if (view.live) { text(view.valueText, `${where}.valueText`); text(view.valueLabel, `${where}.valueLabel`); }
    else assert.ok(!('valueText' in view), `${where}: статичний напис не має числа`);
  },
  image(view, where) {
    shape(view, ['kind', 'art', 'caption'], [], where);
    assert.ok(['contour', 'grid', 'bars'].includes(view.art), `${where}.art`);
    assert.equal(typeof view.caption, 'string');
  },
  smart(view, where) {
    shape(view, ['kind', 'heading', 'valueText', 'delta', 'reason'], [], where);
    ['heading', 'valueText', 'reason'].forEach(key => text(view[key], `${where}.${key}`));
    shape(view.delta, ['text', 'dir', 'label'], [], `${where}.delta`);
    text(view.delta.text, `${where}.delta.text`); text(view.delta.label, `${where}.delta.label`);
    assert.ok(['up', 'down', 'flat'].includes(view.delta.dir), `${where}.delta.dir`);
  },
  carousel(view, where) {
    shape(view, ['kind', 'slides', 'auto'], [], where);
    assert.equal(typeof view.auto, 'boolean');
    list(view.slides, `${where}.slides`, 1);
    view.slides.forEach((slide, i) => {
      shape(slide, ['ref', 'moduleId', 'title'], [], `${where}.slides[${i}]`);
      text(slide.ref, `${where}.slides[${i}].ref`); text(slide.title, `${where}.slides[${i}].title`);
      assert.ok(moduleOf(slide.moduleId), `${where}.slides[${i}].moduleId`);
    });
  },
};
const META_REQUIRED = ['title', 'sub', 'level', 'periodBound', 'periodText', 'ownPeriod', 'appliedFilters', 'ignoredFilters', 'opensTab', 'copiesUsed', 'table'];
const META_EXTRA = ['opensPanel', 'linkSuggestion', 'partial', 'instanceId', 'moduleId', 'kind', 'group', 'levelLabel', 'statusText', 'hint', 'variant', 'views', 'typeBadges', 'ignoredTexts', 'gap'];
function checkResult(result, where) {
  shape(result, ['status', 'view', 'meta'], [], where);
  assert.ok(['ok', 'empty', 'loading', 'error', 'stale'].includes(result.status), `${where}: стан ${result.status}`);
  const meta = result.meta;
  shape(meta, META_REQUIRED, META_EXTRA, `${where}.meta`);
  // Напис, зображення й карусель не мають ні таблиці, ні дати: рядка періоду в них немає.
  const noPeriodLine = ['p-text', 'p-image', 'p-carousel'].includes(meta.moduleId);
  ['title', 'sub', 'periodText', 'table', 'statusText', 'levelLabel'].filter(key => !(noPeriodLine && key === 'periodText')).forEach(key => text(meta[key], `${where}.meta.${key}`));
  assert.ok(['simple', 'composite', 'complex'].includes(meta.level), `${where}.meta.level`);
  assert.equal(typeof meta.periodBound, 'boolean'); assert.equal(typeof meta.ownPeriod, 'boolean');
  assert.ok([null, 'people', 'files'].includes(meta.opensTab), `${where}.meta.opensTab`);
  // Шторку відкриває лише картка без вкладки: «Зв’язки» → «Зв’язки таблиць».
  if ('opensPanel' in meta) assert.ok(meta.opensPanel === null || (meta.opensPanel === 'links' && meta.opensTab === null), `${where}.meta.opensPanel`);
  assert.ok(Number.isInteger(meta.copiesUsed) && meta.copiesUsed >= 0 && meta.copiesUsed <= 4, `${where}.meta.copiesUsed`);
  meta.appliedFilters.forEach((item, i) => {
    shape(item, ['role', 'label', 'value'], ['via'], `${where}.meta.appliedFilters[${i}]`);
    text(item.label, `${where}.meta.appliedFilters[${i}].label`); text(item.value, `${where}.meta.appliedFilters[${i}].value`);
    if ('via' in item) assert.match(item.via, /^вся .+ \(через зв’язок\)$/, `${where}.meta.appliedFilters[${i}].via`);
  });
  meta.ignoredFilters.forEach((item, i) => {
    shape(item, ['role', 'label'], [], `${where}.meta.ignoredFilters[${i}]`);
    text(item.label, `${where}.meta.ignoredFilters[${i}].label`);
  });
  assert.equal(meta.ignoredTexts.length, meta.ignoredFilters.length);
  if ('linkSuggestion' in meta) {
    shape(meta.linkSuggestion, ['id', 'text'], [], `${where}.meta.linkSuggestion`);
    assert.equal(meta.linkSuggestion.text, LINK_TEXT);
  }
  if (meta.periodBound) assert.match(meta.periodText, /^\d{2}\.\d{2}\.\d{4}–\d{2}\.\d{2}\.\d{4}$/, `${where}.meta.periodText`);
  // ПММ без дат звітів (річний підсумок) чесно каже «без дати звіту», а не «станом на» сьогодні
  else if (meta.periodText === 'без дати звіту') assert.deepEqual(moduleOf(meta.moduleId)?.kinds, ['fuel'], `${where}.meta.periodText: «без дати звіту» лише в модулях ПММ`);
  else assert.equal(meta.periodText, noPeriodLine ? '' : AS_OF, `${where}.meta.periodText`);
  if (!meta.periodBound) assert.equal(meta.ownPeriod, false, `${where}: свій період без дати`);
  if ('partial' in meta) {
    shape(meta.partial, ['text', 'countText', 'colIds', 'columns'], [], `${where}.meta.partial`);
    text(meta.partial.text, `${where}.meta.partial.text`);
    assert.equal(typeof meta.partial.countText, 'string', `${where}.meta.partial.countText`);
    list(meta.partial.colIds, `${where}.meta.partial.colIds`);
    list(meta.partial.columns, `${where}.meta.partial.columns`);
    assert.ok(meta.partial.colIds.length > 0 || /не вдалося прочитати/u.test(meta.partial.text), `${where}.meta.partial: ні стовпців, ні файла`);
  }
  if ('gap' in meta) {
    shape(meta.gap, ['text'], [], `${where}.meta.gap`);
    text(meta.gap.text, `${where}.meta.gap.text`);
    assert.ok(result.status === 'ok' || result.status === 'stale', `${where}: «бракує» лише при наявному виді`);
  }
  if (result.status === 'ok' || result.status === 'stale') {
    assert.ok(result.view, `${where}: немає виду при стані ${result.status}`);
    assert.ok(VIEW[result.view.kind], `${where}: невідомий вид ${result.view.kind}`);
    assert.equal(result.view.kind, meta.kind, `${where}: вид не збігається з каталогом`);
    VIEW[result.view.kind](result.view, `${where}.view`);
  } else {
    assert.equal(result.view, null, `${where}: вид при стані ${result.status}`);
  }
  if (result.status === 'empty') assert.equal(meta.statusText, 'Немає даних', `${where}: «порожньо» не можна показувати як помилку`);
  if (isText(meta.hint) && /фільтр/.test(meta.hint)) assert.ok(meta.appliedFilters.length > 0, `${where}: підказка згадує фільтр, якого немає — «${meta.hint}»`);
  if (result.status === 'ok' || result.status === 'stale') assert.equal(meta.hint, null, `${where}: підказка при наявних даних`);
}

  return { checkResult, VIEW, isText };
}
