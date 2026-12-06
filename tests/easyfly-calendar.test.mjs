// Тести логіки «Календаря» EasyFLY (src/workspace/easyfly/calendar-core.js). Лише синтетичні дані.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, collectEvents, dayItems, upcomingLeaves, yearView } from '../src/workspace/easyfly/calendar-core.js';
import { addLeave, addMark, addPerson } from '../src/workspace/easyfly/fly-state.js';
import { createDemo, DEMO_TODAY } from '../src/workspace/easyfly/fly-demo.js';
import { createEmpty } from '../src/workspace/easyfly/fly-store.js';

const meData = () => {
  const data = createDemo();
  data.unit.settings = { ...data.unit.settings, mePersonId: 'p01' };
  data.marks = []; // демо-позначки й відпустки не заважають перевіркам
  data.leaves = [];
  return data;
};
const withMark = input => addMark(meData(), input).data;
const withLeave = input => addLeave(meData(), { personId: 'p01', ...input }).data;
const withNewMe = (input, extra = {}) => {
  const out = addPerson(createEmpty(), { callsign: 'Тест-01', role: 'КЕ', ...input });
  Object.assign(out.data.persons[0], extra);
  out.data.unit.settings = { mePersonId: out.id };
  return out.data;
};
const otherPersonId = data => data.persons.find(p => p.id !== data.unit.settings.mePersonId).id;

test('категорії в порядку специфікації', () => {
  assert.deepEqual(CATEGORIES, ['mark', 'flight', 'shift', 'done', 'due']);
});

test('рік: 12 місяців, тиждень з понеділка, високосний лютий', () => {
  const y = yearView(meData(), 2028, '2028-01-10');
  assert.equal(y.state, 'ok');
  assert.equal(y.months.length, 12);
  const feb = y.months[1].weeks.flat().filter(Boolean);
  assert.equal(feb.length, 29);
  const firstWeek = y.months[0].weeks[0];
  assert.equal(firstWeek.length, 7);
  assert.equal(firstWeek.findIndex(Boolean), 5); // 01.01.2028 — субота
  assert.equal(y.months.flatMap(m => m.weeks.flat()).filter(d => d?.today).map(d => d.date)[0], '2028-01-10');
});

test('позначка через Новий рік — у кожному році лише свої дні', () => {
  const d = withMark({ kind: 'trip', from: '2026-12-28', to: '2027-01-03' });
  const days = yr => yearView(d, yr, '2026-12-01').months.flatMap(m => m.weeks.flat()).filter(x => x?.markKind === 'trip').length;
  assert.equal(days(2026), 4);
  assert.equal(days(2027), 3);
});

test('відпустка з «Відпусток» — у календарі: подія дня, колір дня, перевага над позначкою', () => {
  let d = withLeave({ kind: 'ubd', from: '2026-11-02', to: '2026-11-05', note: 'після — ВЛК' });
  d = addMark(d, { kind: 'trip', from: '2026-11-05', to: '2026-11-06' }).data;
  const item = dayItems(d, '2026-11-03', '2026-10-20').find(i => i.category === 'mark');
  assert.equal(item.label, 'Відпустка · УБД');
  assert.equal(item.detail, 'Заплановано · після — ВЛК');
  assert.ok(item.leaveId); assert.equal(item.markId, null);
  assert.deepEqual(item.link, { route: 'leaves', params: {} });
  const nov = yearView(d, 2026, '2026-10-20').months[10].weeks.flat().filter(Boolean);
  const kind = iso => nov.find(x => x.date === iso).markKind;
  assert.deepEqual([kind('2026-11-02'), kind('2026-11-05'), kind('2026-11-06'), kind('2026-11-07')], ['vacation', 'vacation', 'trip', null]);
});

test('день: польоти «я» групою, зміна, позначка', () => {
  const d = withMark({ kind: 'trip', from: DEMO_TODAY, to: DEMO_TODAY, note: 'склад' });
  const items = dayItems(d, DEMO_TODAY, DEMO_TODAY);
  assert.ok(items.some(i => i.category === 'flight' && /\d+ (політ|польоти|польотів)/.test(i.label)), JSON.stringify(items));
  assert.ok(items.some(i => i.category === 'shift' && i.label === 'Льотна зміна'));
  const mark = items.find(i => i.category === 'mark');
  assert.equal(mark.label, 'Відрядження'); assert.equal(mark.detail, 'склад'); assert.ok(mark.markId);
  assert.deepEqual(items.map(i => CATEGORIES.indexOf(i.category)), [...items.map(i => CATEGORIES.indexOf(i.category))].sort((a, b) => a - b));
});

test('пройдене: ВЛК і перевірка «я» в день проходження', () => {
  const d = withNewMe({}, { medical: [{ kind: 'ВЛК', date: '2026-04-10' }] });
  const done = collectEvents(d, '2026-04-10', '2026-04-10', '2026-10-20');
  assert.deepEqual(done.map(i => [i.category, i.label]), [['done', 'ВЛК']]);
});

test('прострочений строк — у день dueDate червоним', () => {
  const d = withNewMe({}, { medical: [{ kind: 'ВЛК', date: '2026-04-10' }] });
  const due = collectEvents(d, '2026-01-01', '2026-12-31', '2026-10-20').find(i => i.category === 'due');
  assert.equal(due.tone, 'overdue');
  assert.equal(due.date, '2026-10-10');
});

test('інше «я» — чужі позначки не видно', () => {
  const d = addMark(withLeave({ from: '2026-11-02', to: '2026-11-05' }), { kind: 'trip', from: '2026-11-02', to: '2026-11-05' }).data;
  d.unit.settings.mePersonId = otherPersonId(d);
  assert.equal(collectEvents(d, '2026-11-01', '2026-11-30', '2026-10-20').some(i => i.category === 'mark'), false);
  assert.deepEqual(upcomingLeaves(d, '2026-10-20'), []);
});

test('відпустки: майбутні й поточні, до трьох, за датою, дні включно', () => {
  let d = meData();
  for (const [from, to] of [['2027-03-01', '2027-03-02'], ['2026-11-02', '2026-11-15'], ['2026-10-15', '2026-10-25'], ['2026-09-01', '2026-09-05'], ['2027-05-01', '2027-05-01']]) {
    d = addLeave(d, { personId: 'p01', from, to }).data;
  }
  d = addMark(d, { kind: 'trip', from: '2026-12-01' }).data;
  const l = upcomingLeaves(d, '2026-10-20');
  assert.deepEqual(l.map(x => [x.from, x.days]), [['2026-10-15', 11], ['2026-11-02', 14], ['2027-03-01', 2]]);
});

test('без «я» — no-me і порожньо', () => {
  assert.equal(yearView(createEmpty(), 2026, '2026-10-20').state, 'no-me');
  assert.deepEqual(dayItems(createEmpty(), '2026-10-20', '2026-10-20'), []);
  assert.deepEqual(upcomingLeaves(createEmpty(), '2026-10-20'), []);
});

test('демо: дві позначки Сокола-21 після DEMO_TODAY, його відпустки з «Відпусток» на дашборді', () => {
  const d = createDemo();
  assert.deepEqual(d.marks.map(m => [m.kind, m.personId]), [['trip', 'p01'], ['study', 'p01']]);
  assert.deepEqual(upcomingLeaves(d, DEMO_TODAY).map(l => l.from), ['2027-02-01', '2027-06-14', '2027-10-04']);
});

test('рецензія: прострочений строк червоний і в сітці року', () => {
  const d = withNewMe({}, { medical: [{ kind: 'ВЛК', date: '2026-04-10' }] });
  const cell = yearView(d, 2026, '2026-10-20').months[9].weeks.flat().find(x => x?.date === '2026-10-10');
  assert.equal(cell.dueTone, 'overdue');
  const plain = yearView(d, 2026, '2026-10-20').months[9].weeks.flat().find(x => x?.date === '2026-10-11');
  assert.equal(plain.dueTone, null);
});
