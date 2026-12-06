// «Пілоти» (макет «світіння», плата 20): «N з M готові до польотів», чипи Усі · Заборона · Скоро,
// рядок на пілота — позивний, стан (заборона польотів / роль · останній політ) і сім капсул
// строків ВЛК · 205 · ОВП · Пер · Прил · ГМВ · Пар. Без підлеглих маршрут веде в мій профіль.
import { CLASS_LABELS, STATUS, formatDate, hasSubordinates } from '../fly-core.js';
import { filterPilots, pilotOverview } from '../fly-state.js';
import { icon } from '../icons.js';
import { button, el, emptyState, pageHeader } from '../ui.js';
import { openPilotForm } from './card.js';

/** Стан екрана між перемальовуваннями: чип фільтра й пошук. */
const filter = { mode: 'all', query: '' };

const COLUMNS = [
  ['medical', 'ВЛК'], ['article205', '205'], ['ovp', 'ОВП'], ['technique', 'Пер'],
  ['instruments', 'Прил'], ['gmv', 'ГМВ'], ['jumps', 'Пар'],
];
const CAP_CLASS = { valid: 'cap-ok', soon: 'cap-soon', overdue: 'cap-bad' };
const CAP_WORD = { valid: 'чинний', soon: 'скоро', overdue: 'прострочено' };

/** «20.10» з ISO-дати. */
function shortDay(iso) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[2]}.${m[1]}` : '';
}

/**
 * Модель списку: лічильники чипів (усі / заборона / скоро), готових до польотів, рядки за фільтром.
 * «Скоро» — є хоч один строк у стані soon без заборони.
 */
export function pilotsListModel(rows, { mode = 'all', query = '' } = {}, settings = {}) {
  const withLine = rows.map(row => {
    const soon = Object.values(row.cells).some(v => v === STATUS.SOON);
    const last = shortDay(row.lastFlight);
    const line = row.blocked ? 'заборона польотів' : `${row.person.role || '—'}${last ? ` · політ ${last}` : ''}`;
    return { ...row, soon, line };
  });
  const blocked = withLine.filter(r => r.blocked);
  const soonRows = withLine.filter(r => r.soon && !r.blocked);
  const chips = [
    { id: 'all', label: 'Усі', count: withLine.length },
    { id: 'blocked', label: 'Заборона', count: blocked.length },
    { id: 'soon', label: 'Скоро', count: soonRows.length },
  ];
  let list = mode === 'blocked' ? blocked : mode === 'soon' ? soonRows : withLine;
  list = filterPilots(list, { query });
  // Заборонені зверху, далі за позивним.
  list = list.slice().sort((a, b) => Number(b.blocked) - Number(a.blocked) || a.person.callsign.localeCompare(b.person.callsign, 'uk'));
  return { chips, rows: list, ready: withLine.length - blocked.length, soonDays: settings.soonDays };
}

const FULL_NAMES = {
  medical: 'ВЛК/ПМО', article205: 'Стаття 205', ovp: 'ОВП', technique: 'Техніка пілотування',
  instruments: 'Прилади', gmv: 'БЗ і навігація на ГМВ', jumps: 'Стрибки з парашутом',
};

function classText(person) {
  return person.classQual && person.classQual !== 'none' ? CLASS_LABELS[person.classQual].replace('-й клас', '') : '—';
}

export function render(ctx) {
  const { data, today } = ctx;
  if (!hasSubordinates(data)) {
    const self = data.persons[0];
    const root = el('div', { class: 'ef-view ef-today-personal' });
    if (!self) {
      root.append(pageHeader({
        crumbs: [{ label: 'EasyFLY' }, { label: 'Профіль' }],
        title: 'Профіль',
        subtitle: 'Особистий облік. Список підлеглих увімкнеться в налаштуваннях, коли він знадобиться.',
      }),
      el('p', { class: 'ef-today-empty', text: 'Вкажіть позивний — далі можна позначити рівень підготовки.' }),
      button('Почати', { variant: 'primary', onClick: () => openPilotForm(ctx) }));
      return root;
    }
    ctx.go('pilot', { id: self.id, tab: 'komis' });
    return root;
  }
  const allRows = data.persons.map(p => pilotOverview(p, data, today));
  const model = pilotsListModel(allRows, filter, ctx.settings);
  const root = el('div', { class: 'ef-view ef-pilots' });
  const searchBox = el('input', {
    class: 'ef-pilots-search', type: 'search', placeholder: 'Пошук за позивним', maxlength: '40', 'aria-label': 'Пошук за позивним', value: filter.query, hidden: !filter.query,
  });
  searchBox.addEventListener('input', () => { filter.query = searchBox.value; ctx.rerender(); });
  root.append(el('header', { class: 'ef-today-head ef-pilots-head' },
    el('div', { class: 'ef-pilots-titles' },
      el('h1', { text: 'Пілоти' }),
      el('span', { class: 'ef-pilots-sub', text: data.persons.length ? `${model.ready} з ${data.persons.length} готові до польотів` : 'Особовий склад частини' })),
    el('div', { class: 'ef-pilots-actions' },
      el('button', { type: 'button', class: 'ef-round-btn', 'aria-label': 'Пошук за позивним', 'aria-expanded': String(!searchBox.hidden), onClick: () => { searchBox.hidden = !searchBox.hidden; if (!searchBox.hidden) searchBox.focus(); else { filter.query = ''; ctx.rerender(); } } }, icon('poshuk', 18)),
      el('button', { type: 'button', class: 'ef-round-btn ef-round-btn-light', 'aria-label': 'Додати пілота', onClick: () => openPilotForm(ctx) }, icon('vnesty', 18)))),
  searchBox);

  if (!data.persons.length) {
    root.append(emptyState('Немає даних', 'У файлі ще немає пілотів. Додайте пілота вручну або імпортуйте польоти.',
      button('Додати пілота', { variant: 'primary', iconName: 'vnesty', onClick: () => openPilotForm(ctx) })));
    return root;
  }

  // Фільтри-чипи (макет): Усі N · Заборона N · Скоро N.
  root.append(el('div', { class: 'ef-pilots-chips', role: 'group', 'aria-label': 'Фільтр' }, model.chips.map(chip => el('button', {
    type: 'button', class: 'ef-chip', 'aria-pressed': String(filter.mode === chip.id),
    onClick: () => { filter.mode = chip.id; ctx.rerender(); },
  }, el('span', { text: chip.label }), el('span', { class: 'ef-chip-count', text: String(chip.count) })))));

  const list = el('section', { class: 'ef-glow-card ef-pilots-card', 'aria-label': 'Перелік пілотів і стан строків' },
    el('div', { class: 'ef-pilots-cols', 'aria-hidden': 'true' }, el('span'), COLUMNS.map(([key, label]) => el('span', { title: FULL_NAMES[key], text: label }))),
    model.rows.length ? model.rows.map(row => {
      const p = row.person;
      const caps = COLUMNS.map(([key]) => `${FULL_NAMES[key]} — ${CAP_WORD[row.cells[key]] || 'немає даних'}`).join('; ');
      return el('button', {
        type: 'button', class: 'ef-pilots-row', 'aria-label': `${p.callsign}, ${row.line}. ${caps}. Відкрити профіль`,
        onClick: () => ctx.go('pilot', { id: p.id, tab: 'komis' }),
      },
      el('span', { class: 'ef-pilots-who', 'aria-hidden': 'true' },
        el('strong', { text: p.callsign }),
        el('span', { class: row.blocked ? 'ef-pilots-line ef-pilots-line-bad' : 'ef-pilots-line', text: row.line })),
      el('span', { class: 'ef-pilots-caps', 'aria-hidden': 'true' }, COLUMNS.map(([key]) => el('span', { class: `ef-cap ${CAP_CLASS[row.cells[key]] || 'cap-none'}` }))));
    }) : el('p', { class: 'ef-glow-quiet ef-pad', text: 'За вибраним фільтром пілотів немає.' }));
  root.append(list);
  root.append(el('div', { class: 'ef-dash-legend' },
    [['cap-ok', 'чинний'], ['cap-soon', 'скоро'], ['cap-bad', 'прострочено'], ['cap-none', 'немає']].map(([cls, text]) => el('span', {}, el('span', { class: `ef-cap ef-cap-mini ${cls}`, 'aria-hidden': 'true' }), text))));
  return root;
}
