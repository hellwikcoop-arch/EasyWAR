// Тести логіки «ДАШБОРД» EasyFLY (src/workspace/easyfly/dashboard-core.js). Лише синтетичні дані.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DASH_CAPSULES, dashboardView, mePerson } from '../src/workspace/easyfly/dashboard-core.js';
import { addDays, personItems } from '../src/workspace/easyfly/fly-core.js';
import { addLeave, addMark, addPerson, coreCtx, deletePerson, logbookView } from '../src/workspace/easyfly/fly-state.js';
import { createDemo, DEMO_TODAY } from '../src/workspace/easyfly/fly-demo.js';
import { createEmpty } from '../src/workspace/easyfly/fly-store.js';

const demoMe = () => {
  const data = createDemo();
  data.unit.settings = { ...data.unit.settings, mePersonId: 'p01' };
  return data;
};
const withNew = (input, extra = {}) => {
  const out = addPerson(createEmpty(), { callsign: 'Тест-01', role: 'КЕ', ...input });
  const data = out.data;
  Object.assign(data.persons[0], extra);
  data.unit.settings = { mePersonId: out.id };
  return data;
};

test('без «я» — стан no-me', () => {
  assert.equal(dashboardView(createEmpty(), DEMO_TODAY).state, 'no-me');
  const data = createDemo();
  data.unit.settings = { ...data.unit.settings, mePersonId: 'p999' };
  assert.equal(mePerson(data), null);
  const view = dashboardView(data, DEMO_TODAY);
  assert.equal(view.state, 'no-me');
  assert.equal(view.chip, '20.10.2026');
});

test('капсули в порядку макета', () => {
  const view = dashboardView(demoMe(), DEMO_TODAY);
  assert.equal(view.state, 'ok');
  assert.deepEqual(DASH_CAPSULES.map(c => c.label), ['ВЛК', '205', 'ОВП', 'Дублі', 'ГМВ', 'Пар']);
  assert.deepEqual(view.capsules.map(c => c.label), ['ВЛК', '205', 'ОВП', 'Дублі', 'ГМВ', 'Пар']);
  for (const c of view.capsules) assert.ok(['valid', 'soon', 'overdue', null].includes(c.status), c.key);
  assert.equal(view.chip, 'Сокіл-21 · 20.10.2026');
});

test('найближча подія — мінімальний daysLeft', () => {
  const data = demoMe();
  const view = dashboardView(data, DEMO_TODAY);
  const p01 = data.persons.find(p => p.id === 'p01');
  const min = Math.min(...personItems(p01, DEMO_TODAY, coreCtx(data)).map(i => i.daysLeft));
  assert.equal(view.nearest.daysLeft, min);
  assert.equal(view.arc.value, String(Math.abs(min)));
  assert.ok(view.arc.fraction >= 0 && view.arc.fraction <= 1);
});

test('прострочений строк', () => {
  // ВЛК 6 місяців тому + 10 днів: строк минув 10 днів тому.
  const data = withNew({}, { medical: [{ kind: 'ВЛК', date: '2026-04-10' }] });
  const view = dashboardView(data, '2026-10-20');
  assert.equal(view.arc.value, '10');
  assert.equal(view.arc.caption, 'днів прострочено');
  assert.equal(view.arc.tone, 'overdue');
  assert.equal(view.badge.tone, 'overdue');
  assert.equal(view.badge.text, '1 ПРОСТРОЧЕНО');
});

test('найближча подія в майбутньому: підпис і деталь', () => {
  const data = withNew({}, { ovp: { date: addDays('2025-10-20', 22) } });
  const view = dashboardView(data, '2026-10-20');
  assert.equal(view.arc.value, '22');
  assert.equal(view.arc.caption, 'дні до найближчої події');
  assert.equal(view.arc.detail, 'ОВП · 11.11.2026');
  assert.equal(view.arc.tone, 'soon');
  assert.equal(view.badge.text, 'ВСЕ ДОБРЕ', 'рішення власника: «скоро» без прострочених — ВСЕ ДОБРЕ');
  assert.equal(view.badge.tone, 'valid');
});

test('пілот без записів', () => {
  const view = dashboardView(withNew({}), DEMO_TODAY);
  assert.equal(view.state, 'ok');
  for (const c of view.capsules) assert.equal(c.status, null);
  assert.equal(view.badge, null);
  assert.equal(view.arc.caption, 'Строків ще не внесено');
  assert.equal(view.arc.value, '—');
  assert.equal(view.arc.fraction, 0);
  assert.equal(view.stats.yearAirtime, '—');
  assert.equal(view.stats.monthAirtime, '—');
  assert.equal(view.stats.lastFlight, '—');
});

test('ЛШ: групи без перевірок — null', () => {
  const view = dashboardView(withNew({ role: 'ЛШ' }), DEMO_TODAY);
  assert.equal(view.capsules.find(c => c.key === 'instruments').status, null);
});

test('статистика', () => {
  const data = demoMe();
  const view = dashboardView(data, DEMO_TODAY);
  const lb = logbookView(data.persons.find(p => p.id === 'p01'), data, DEMO_TODAY);
  assert.equal(view.stats.yearLabel, 'наліт за 2026 рік');
  assert.equal(view.stats.monthLabel, 'наліт за жовтень');
  assert.equal(view.stats.monthAirtime, lb.monthAirtime ?? '—');
  assert.equal(view.stats.lastFlight, '20.10');
});

test('зміна сьогодні', () => {
  const view = dashboardView(demoMe(), DEMO_TODAY);
  assert.equal(view.shift.title, 'Льотна зміна сьогодні');
  assert.equal(view.shift.sub, '23 польоти · 11:40');
  const none = dashboardView(withNew({}), DEMO_TODAY);
  assert.equal(none.shift.title, 'Льотних змін не заплановано');
});

test('рецензія: видалив себе, додав нового пілота з тим самим id — «я» не переходить', () => {
  const data = createDemo();
  const last = data.persons[data.persons.length - 1].id;
  data.unit.settings = { ...data.unit.settings, mePersonId: last };
  const gone = deletePerson(data, last, { confirmed: true }).data;
  assert.equal('mePersonId' in gone.unit.settings, false);
  const added = addPerson(gone, { callsign: 'Новий-99', role: 'КЕ' });
  assert.equal(added.id, last);
  assert.equal(dashboardView(added.data, DEMO_TODAY).state, 'no-me');
});

test('рецензія: прострочені стрибки — бейдж не суперечить дузі', () => {
  const data = withNew({}, { jumps: [{ date: '2024-01-10' }], ovp: { date: '2026-01-01' } });
  const view = dashboardView(data, '2026-10-20');
  assert.equal(view.arc.tone, 'overdue');
  assert.equal(view.badge.tone, 'overdue');
});

test('рецензія: відмінювання днів у підписі дуги', () => {
  const at = days => dashboardView(withNew({}, { ovp: { date: addDays('2025-10-20', days) } }), '2026-10-20').arc.caption;
  assert.equal(at(22), 'дні до найближчої події');
  assert.equal(at(1), 'день до найближчої події');
  assert.equal(at(9), 'днів до найближчої події');
  assert.equal(at(12), 'днів до найближчої події');
  const over = days => dashboardView(withNew({}, { ovp: { date: addDays('2025-10-20', -days) } }), '2026-10-20').arc.caption;
  assert.equal(over(3), 'дні прострочено');
  assert.equal(over(1), 'день прострочено');
  assert.equal(over(10), 'днів прострочено');
});

test('відпустки на дашборді — з «Відпусток» «я», позначки календаря не рахуються', () => {
  const data = demoMe();
  data.marks = [];
  data.leaves = [];
  const withLeave = addLeave(addMark(data, { kind: 'trip', from: '2026-11-20', to: '2026-11-21' }).data,
    { personId: data.unit.settings.mePersonId, kind: 'ubd', from: '2026-11-02', to: '2026-11-15' }).data;
  assert.deepEqual(dashboardView(withLeave, DEMO_TODAY).leaves.map(l => [l.from, l.to, l.days, l.kind]), [['2026-11-02', '2026-11-15', 14, 'ubd']]);
  assert.deepEqual(dashboardView(data, DEMO_TODAY).leaves, []);
  assert.equal(dashboardView(createEmpty(), DEMO_TODAY).leaves, null);
});

test('заборони й комісування «я» на дашборді (колишній «Сьогодні»)', () => {
  const data = demoMe();
  const view = dashboardView(data, DEMO_TODAY);
  assert.ok(Array.isArray(view.blockers) && Array.isArray(view.board));
  const blocked = dashboardView(withNew({}, { medical: [{ kind: 'ВЛК', date: '2025-01-10' }] }), '2026-10-20');
  assert.ok(blocked.blockers.length >= 1, JSON.stringify(blocked.blockers));
  assert.deepEqual([dashboardView(createEmpty(), DEMO_TODAY).blockers, dashboardView(createEmpty(), DEMO_TODAY).board], [[], []]);
});
