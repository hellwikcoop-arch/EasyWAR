// «Календар» — мій рік: сітка 12 місяців (тиждень з понеділка), події обраного дня й мої позначки
// (відрядження, лікарняний…) та відпустки з «Відпусток». Дані — yearView / dayItems (calendar-core.js); тут лише розмітка й форма.
// Текст користувача — тільки textContent.
import { dayItems, yearView } from '../calendar-core.js';
import { MARK_KINDS, formatDate } from '../fly-core.js';
import { addMark, deleteMark, pluralEvents, updateMark } from '../fly-state.js';
import { icon } from '../icons.js';
import { openLeaveForm } from './leaves-form.js';
import {
  button, confirmDialog, dateInput, el, errorBox, field, openModal, readDate, select, textArea, toast,
} from '../ui.js';

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];
const CATEGORY_WORDS = { mark: 'позначка', flight: 'польоти', shift: 'зміна', done: 'пройдено', due: 'строк' };

/** Та сама дата в іншому році (29 лютого → 28). */
function shiftYear(iso, year) {
  const md = iso.slice(5) === '02-29' ? '02-28' : iso.slice(5);
  return `${year}-${md}`;
}

/** Форма позначки: без mark — «Нова позначка» на дату date; з mark — зміна й видалення. */
function openMarkForm(ctx, { date, mark = null }) {
  const errors = errorBox();
  const kind = select(MARK_KINDS.map(k => ({ value: k.id, label: k.label })), mark?.kind || MARK_KINDS[0].id);
  const from = dateInput(mark?.from || date);
  const to = dateInput(mark?.to || date);
  const note = textArea(mark?.note || '', { rows: 2, maxLength: 500 });
  const form = el('form', { class: 'ef-form', novalidate: true },
    errors,
    el('div', { class: 'ef-form-grid' },
      field('Тип', kind).root,
      field('З', from).root,
      field('По', to, { hint: 'Для одного дня — та сама дата.' }).root,
      field('Примітка', note, { wide: true }).root));
  form.addEventListener('submit', event => { event.preventDefault(); });
  const save = () => {
    const input = { kind: kind.value, from: readDate(from) || '', to: readDate(to) || '', note: note.value };
    const result = ctx.mutate(data => (mark ? updateMark(data, mark.id, input) : addMark(data, input)));
    if (!result.ok) { errors.show(result.result.errors); return false; }
    toast(mark ? 'Позначку змінено.' : 'Позначку додано.');
    ctx.go('calendar', { date: input.from });
    return true;
  };
  const remove = async () => {
    const yes = await confirmDialog({
      title: 'Видалити позначку?',
      message: `${MARK_KINDS.find(k => k.id === mark.kind)?.label ?? 'Позначка'} ${formatDate(mark.from)} — ${formatDate(mark.to)} буде видалено.`,
      confirmLabel: 'Видалити', danger: true,
    });
    if (!yes) return;
    const result = ctx.mutate(data => deleteMark(data, mark.id, { confirmed: true }));
    if (result.ok) toast('Позначку видалено.');
  };
  const actions = [{ label: 'Скасувати' }];
  if (mark) actions.push({ label: 'Видалити', variant: 'danger', onClick: () => { remove(); return true; } });
  actions.push({ label: mark ? 'Зберегти' : 'Додати', variant: 'primary', onClick: save });
  openModal({ title: mark ? 'Змінити позначку' : 'Нова позначка', content: form, actions });
}

function dayCell(ctx, day, selected) {
  const count = day.categories.length;
  const cls = ['ef-cal-day'];
  if (day.markKind) cls.push(`ef-cal-mark-${day.markKind}`);
  if (day.today) cls.push('ef-cal-today');
  const label = `${formatDate(day.date)}${day.today ? ', сьогодні' : ''}: ${count ? day.categories.map(c => CATEGORY_WORDS[c]).join(', ') : 'без подій'}`;
  return el('button', {
    type: 'button', class: cls.join(' '), 'aria-label': label, 'aria-pressed': String(day.date === selected), 'data-date': day.date,
    onClick: () => ctx.go('calendar', { date: day.date }, { keepScroll: true, focus: `[data-date="${day.date}"]` }),
  },
  el('span', { class: 'ef-cal-num', text: String(Number(day.date.slice(8))) }),
  el('span', { class: 'ef-cal-dots', 'aria-hidden': 'true' },
    day.categories.filter(c => c !== 'mark').map(c => el('span', { class: `ef-cal-dot ef-cal-dot-${c}${c === 'due' && day.dueTone ? ` ef-cal-tone-${day.dueTone}` : ''}` }))));
}

function monthBlock(ctx, month, selected) {
  return el('section', { class: 'ef-cal-month', 'aria-label': month.label },
    el('h3', { class: 'ef-cal-month-title', text: month.label }),
    el('div', { class: 'ef-cal-grid', role: 'group' },
      WEEKDAYS.map(w => el('span', { class: 'ef-cal-wd', 'aria-hidden': 'true', text: w })),
      month.weeks.flat().map(day => (day ? dayCell(ctx, day, selected) : el('span', { class: 'ef-cal-pad', 'aria-hidden': 'true' })))));
}

function dayList(ctx, date) {
  const items = dayItems(ctx.data, date, ctx.today);
  const list = el('ul', { class: 'ef-cal-items' }, items.map(i => {
    const mark = i.markId ? ctx.data.marks.find(m => m.id === i.markId) : null;
    const leave = i.leaveId ? (ctx.data.leaves || []).find(l => l.id === i.leaveId) : null;
    const onClick = mark ? () => openMarkForm(ctx, { date, mark }) : leave ? () => openLeaveForm(ctx, { leave }) : i.link ? () => ctx.go(i.link.route, i.link.params) : null;
    const body = [
      el('span', { class: `ef-cal-dot ef-cal-dot-${i.category}${i.tone ? ` ef-cal-tone-${i.tone}` : ''}`, 'aria-hidden': 'true' }),
      el('span', { class: 'ef-cal-item-text' },
        el('span', { class: 'ef-cal-item-label', text: i.label }),
        i.detail ? el('span', { class: 'ef-cal-item-detail', text: i.detail }) : null),
    ];
    return el('li', {}, onClick ? el('button', { type: 'button', class: 'ef-cal-item', onClick }, ...body) : el('div', { class: 'ef-cal-item' }, ...body));
  }));
  return el('section', { class: 'ef-dash-card ef-cal-day-card', 'aria-labelledby': 'ef-cal-day-title' },
    el('div', { class: 'ef-dash-card-head' },
      el('span', { class: 'ef-dash-card-icon', 'aria-hidden': 'true' }, icon('kalendar', 14)),
      el('h2', { id: 'ef-cal-day-title', class: 'ef-dash-card-title', text: `${formatDate(date)}${date === ctx.today ? ' · сьогодні' : ''} · ${pluralEvents(items.length)}` })),
    items.length ? list : el('p', { class: 'ef-dash-empty', text: 'На цей день нічого не внесено.' }),
    el('div', { class: 'ef-cal-actions' },
      button('Додати позначку', { variant: 'primary', onClick: () => openMarkForm(ctx, { date }) }),
      button('Додати відпустку', { onClick: () => openLeaveForm(ctx, { personId: ctx.data.unit?.settings?.mePersonId, lockPilot: true, from: date }) })));
}

export function render(ctx) {
  const root = el('div', { class: 'ef-view ef-cal' });
  const selected = ctx.route?.params?.date || ctx.today;
  const year = Number(selected.slice(0, 4));
  const view = yearView(ctx.data, year, ctx.today);
  root.append(el('header', { class: 'ef-dash-head' },
    el('h1', { class: 'ef-dash-title', 'data-ef-focus': '', tabindex: '-1', text: 'КАЛЕНДАР' }),
    view.state === 'ok' ? el('div', { class: 'ef-cal-year' },
      el('button', { type: 'button', class: 'ef-cal-year-btn', 'data-dir': 'prev', 'aria-label': 'Попередній рік', onClick: () => ctx.go('calendar', { date: shiftYear(selected, year - 1) }, { focus: '.ef-cal-year-btn[data-dir="prev"]' }) }, '‹'),
      el('span', { class: 'ef-cal-year-num', 'aria-live': 'polite', text: String(year) }),
      el('button', { type: 'button', class: 'ef-cal-year-btn', 'data-dir': 'next', 'aria-label': 'Наступний рік', onClick: () => ctx.go('calendar', { date: shiftYear(selected, year + 1) }, { focus: '.ef-cal-year-btn[data-dir="next"]' }) }, '›')) : null));

  if (view.state === 'no-me') {
    root.append(el('section', { class: 'ef-dash-card ef-dash-pick' },
      el('p', { text: 'Оберіть себе у списку пілотів, щоб бачити свій рік і ставити позначки.' }),
      button('Обрати в налаштуваннях', { variant: 'primary', onClick: () => ctx.go('settings') })));
    return root;
  }

  root.append(
    dayList(ctx, selected),
    el('div', { class: 'ef-cal-legend', 'aria-hidden': 'true' },
      [['flight', 'польоти'], ['shift', 'зміна'], ['done', 'пройдено'], ['due', 'строк']].map(([c, t]) => el('span', {}, el('span', { class: `ef-cal-dot ef-cal-dot-${c}` }), t)),
      [{ id: 'vacation', label: 'Відпустка' }, ...MARK_KINDS].map(k => el('span', {}, el('span', { class: `ef-cal-swatch ef-cal-mark-${k.id}` }), k.label.toLowerCase()))),
    el('div', { class: 'ef-cal-months' }, view.months.map(m => monthBlock(ctx, m, selected))));
  return root;
}
