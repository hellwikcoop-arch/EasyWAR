import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  NOTE_LIMIT, TIMER_MAX_MINUTES, WIDGETS, WIDGET_SOURCE, addWidget, calendarMonth, clockView, formatSeconds, isAudioFile,
  matchesWidget, newTimer, noteText, pauseTimer, resetTimer, setNoteText, shiftMonth, startTimer, stepTrack, tickTimer,
  timerLeft, timerMinutes, timerRunning, trackTitle, widgetCards, widgetCount, widgetDefinitionId, widgetKind,
} from '../src/dashboard-widgets-core.js';
import { MAX_COPIES, addInstance, emptyLayout, moveInstance, parseLayout, removeInstance, serializeLayout } from '../src/module-instance-core.js';
import { orderedCards } from '../src/dashboard-layout-view-core.js';
import { ensureModuleInstances, forgetModuleInstances } from '../src/module-instance-modules-core.js';

// Лише синтетичні дані: вигаданий профіль і модуль.
const layoutWith = (...kinds) => kinds.reduce((layout, kind) => addWidget(layout, kind).layout, emptyLayout('p'));

test('каталог: п’ять віджетів з унікальними видами, назвами й описами; серед них годинник, календар і плеєр', () => {
  assert.deepEqual(WIDGETS.map(widget => widget.kind), ['clock', 'calendar', 'player', 'timer', 'note']);
  assert.equal(new Set(WIDGETS.map(widget => widget.title)).size, WIDGETS.length);
  for (const widget of WIDGETS) assert.ok(widget.title && widget.summary && widget.size.w >= 1 && widget.size.w <= 12);
});

test('пошук у каталозі: за назвою й описом, без урахування регістру; порожній запит показує все', () => {
  const find = query => WIDGETS.filter(widget => matchesWidget(widget, query)).map(widget => widget.kind);
  assert.deepEqual(find(''), WIDGETS.map(widget => widget.kind));
  assert.deepEqual(find('  КАЛЕНДАР '), ['calendar']);
  assert.deepEqual(find('utc'), ['clock']);
  assert.deepEqual(find('немає такого'), []);
});

test('віджет стає карткою розкладки з джерелом widget і переживає запис та читання', () => {
  const added = addWidget(emptyLayout('p'), 'clock');
  assert.equal(added.ok, true);
  const [instance] = added.layout.instances;
  assert.deepEqual([instance.id, instance.definitionId, instance.sourceId], ['widget:clock#1', widgetDefinitionId('clock'), WIDGET_SOURCE]);
  assert.equal(widgetKind(instance), 'clock');
  const parsed = parseLayout(serializeLayout(added.layout));
  assert.equal(parsed.ok, true);
  assert.deepEqual(widgetCards(parsed.layout).map(card => card.widget.kind), ['clock']);
});

test('невідомий вид не додається; копій одного віджета не більше, ніж у модулів', () => {
  assert.equal(addWidget(emptyLayout('p'), 'weather-online').code, 'unknown_widget');
  let layout = emptyLayout('p');
  for (let n = 0; n < MAX_COPIES; n += 1) layout = addWidget(layout, 'timer').layout;
  const extra = addWidget(layout, 'timer');
  assert.equal(extra.ok, false);
  assert.match(extra.message, /«Таймер»/u);
  assert.equal(widgetCount(layout, 'timer'), MAX_COPIES);
  assert.equal(widgetCount(layout, 'clock'), 0);
});

test('віджети й картки модулів не заважають одне одному', () => {
  const module = { id: 'm1', templateId: 'launch-journal', title: 'Синтетичний журнал', defaultSpan: 1 };
  let layout = ensureModuleInstances(layoutWith('clock', 'player'), [module]).layout;
  assert.deepEqual(orderedCards(layout, [module]).map(card => card.module.id), ['m1']);
  assert.deepEqual(widgetCards(layout).map(card => card.widget.kind), ['clock', 'player']);
  // Повторна синхронізація модулів нічого не додає й не прибирає віджетів.
  assert.equal(ensureModuleInstances(layout, [module]).layout, layout);
  layout = forgetModuleInstances(layout, 'm1').layout;
  assert.deepEqual(widgetCards(layout).map(card => card.widget.kind), ['clock', 'player']);
  // Картка модуля й чужа картка з джерелом widget, але невідомим видом, віджетами не вважаються.
  const foreign = addInstance(layout, { definitionId: 'widget:hologram', sourceId: WIDGET_SOURCE }).layout;
  assert.equal(widgetCards(foreign).length, 2);
  assert.equal(widgetKind({ definitionId: 'widget:clock', sourceId: 'module:m1' }), '');
  assert.deepEqual(widgetCards(null), []);
});

test('порядок віджетів іде за розміщенням; прибраний віджет зникає', () => {
  const layout = layoutWith('clock', 'calendar', 'note');
  const moved = moveInstance(layout, 'widget:note#1', 'widget:clock#1').layout;
  assert.deepEqual(widgetCards(moved).map(card => card.widget.kind), ['note', 'clock', 'calendar']);
  assert.deepEqual(widgetCards(removeInstance(moved, 'widget:clock#1').layout).map(card => card.widget.kind), ['note', 'calendar']);
});

test('нотатка зберігається в розкладці й обрізається до ліміту', () => {
  const layout = layoutWith('note');
  const saved = setNoteText(layout, 'widget:note#1', 'Синтетичний запис');
  assert.equal(saved.ok, true);
  assert.equal(noteText(saved.layout.instances[0]), 'Синтетичний запис');
  assert.equal(noteText(setNoteText(layout, 'widget:note#1', 'я'.repeat(NOTE_LIMIT + 30)).layout.instances[0]).length, NOTE_LIMIT);
  assert.equal(setNoteText(layout, 'widget:note#9', 'текст').ok, false);
  assert.equal(noteText(null), '');
});

test('годинник: місцевий час, дата словами й UTC', () => {
  const date = new Date(2026, 11, 5, 9, 4, 7);
  const view = clockView(date);
  assert.equal(view.time, '09:04');
  assert.equal(view.seconds, '07');
  assert.equal(view.date, 'субота, 5 грудня 2026');
  assert.equal(view.utc, `UTC ${String(date.getUTCHours()).padStart(2, '0')}:${String(date.getUTCMinutes()).padStart(2, '0')}`);
});

test('календар: тиждень із понеділка, сьогодні позначено, вихідні відомі', () => {
  const december = calendarMonth(2026, 11, '2026-12-05');
  assert.equal(december.title, 'Грудень 2026');
  assert.ok(december.weeks.every(week => week.length === 7));
  // 1 грудня 2026 — вівторок: одна порожня клітинка попереду.
  assert.equal(december.weeks[0][0], null);
  assert.equal(december.weeks[0][1].day, 1);
  const days = december.weeks.flat().filter(Boolean);
  assert.equal(days.length, 31);
  assert.deepEqual(days.filter(cell => cell.today).map(cell => cell.iso), ['2026-12-05']);
  assert.deepEqual(days.filter(cell => cell.weekend).slice(0, 2).map(cell => cell.day), [5, 6]);
  // Лютий 2027 починається з понеділка й має рівно чотири тижні.
  const february = calendarMonth(2027, 1);
  assert.equal(february.weeks.length, 4);
  assert.equal(february.weeks[0][0].day, 1);
  assert.equal(calendarMonth(2028, 1).weeks.flat().filter(Boolean).length, 29);
});

test('гортання місяців переходить через рік в обидва боки', () => {
  assert.deepEqual(shiftMonth({ year: 2026, month: 11 }, 1), { year: 2027, month: 0 });
  assert.deepEqual(shiftMonth({ year: 2027, month: 0 }, -1), { year: 2026, month: 11 });
  assert.deepEqual(shiftMonth({ year: 2026, month: 5 }, -18), { year: 2024, month: 11 });
});

test('тривалість: хвилини, години й некоректні значення', () => {
  assert.equal(formatSeconds(0), '0:00');
  assert.equal(formatSeconds(65.9), '1:05');
  assert.equal(formatSeconds(3600 + 125), '1:02:05');
  for (const bad of [NaN, -3, Infinity, undefined]) assert.equal(formatSeconds(bad), '0:00');
});

test('таймер: старт, пауза, продовження, завершення й скидання', () => {
  let timer = newTimer(5);
  assert.equal(timerLeft(timer, 0), 300);
  assert.equal(timerRunning(timer), false);
  timer = startTimer(timer, 1_000);
  assert.equal(timerRunning(timer), true);
  assert.equal(timerLeft(timer, 61_000), 240);
  timer = pauseTimer(timer, 61_000);
  assert.equal(timerLeft(timer, 999_000), 240);
  timer = startTimer(timer, 100_000);
  assert.equal(tickTimer(timer, 339_999).done, false);
  const finished = tickTimer(timer, 340_000);
  assert.equal(finished.done, true);
  assert.equal(timerLeft(finished.timer, 400_000), 0);
  // Завершений таймер не завершується вдруге й не стартує з нуля без скидання.
  assert.equal(tickTimer(finished.timer, 400_000).done, false);
  assert.equal(timerRunning(startTimer(finished.timer, 400_000)), false);
  assert.equal(timerLeft(resetTimer(finished.timer), 0), 300);
});

test('хвилини таймера: лише ціле в дозволених межах', () => {
  assert.equal(timerMinutes(' 15 '), 15);
  assert.equal(timerMinutes(TIMER_MAX_MINUTES), TIMER_MAX_MINUTES);
  for (const bad of ['', '0', '-5', '2.5', 'десять', TIMER_MAX_MINUTES + 1, null]) assert.equal(timerMinutes(bad), null);
});

test('плеєр: аудіо впізнається за типом або розширенням, назва береться з імені файла', () => {
  assert.equal(isAudioFile({ type: 'audio/mpeg', name: 'a.bin' }), true);
  assert.equal(isAudioFile({ type: '', name: 'Марш_синтетичний.FLAC' }), true);
  assert.equal(isAudioFile({ type: 'application/pdf', name: 'звіт.pdf' }), false);
  assert.equal(isAudioFile(null), false);
  assert.equal(trackTitle('Марш_синтетичний.mp3'), 'Марш синтетичний');
  assert.equal(trackTitle('.mp3'), 'Без назви');
  assert.equal(stepTrack(2, 3, 1), 0);
  assert.equal(stepTrack(0, 3, -1), 2);
  assert.equal(stepTrack(-1, 3, 1), 0);
  assert.equal(stepTrack(0, 0, 1), -1);
});

test('віджети не ходять у мережу, не чіпають Tauri й не пишуть у localStorage', async () => {
  for (const file of ['dashboard-widgets-core.js', 'dashboard-widgets.js']) {
    const source = await readFile(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /fetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|https?:\/\/|localStorage|sessionStorage|indexedDB|__TAURI__|invoke\(|innerHTML/u, file);
  }
});

test('«Мій дашборд» має кнопку «Віджети», а дошка малюється й без модулів', async () => {
  const source = await readFile(new URL('../src/dashboard-module-catalog.js', import.meta.url), 'utf8');
  assert.match(source, /'data-action': 'show-widgets', text: 'Віджети'/u);
  // replaceChildren не розгортає масив: вузли каталогу мають передаватися поштучно.
  assert.match(source, /\.\.\.panel\.nodes/u);
  assert.ok(source.indexOf('widgetBoard.render(') < source.indexOf("text: 'Модулів ще немає."), 'віджети показуються до повідомлення про порожній дашборд');
  const css = await readFile(new URL('../src/dashboard-module-catalog.css', import.meta.url), 'utf8');
  for (const name of ['.ewmw-board', '.ewmw-tile', '.ewmw-cal-grid', '.ewmw-tracks']) assert.ok(css.includes(name), name);
});
