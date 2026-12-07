// Каталог «Віджети» для «Мого дашборда»: службові плитки (годинник, календар, плеєр, таймер, нотатка).
// Чиста логіка без DOM і Tauri; показ — dashboard-widgets.js. Віджети не читають таблиць і нічого не
// надсилають у мережу. У розкладці профілю це звичайні картки з джерелом `widget`, тож окремої
// міграції й нових команд не потрібно; картки модулів їх не бачать (у них джерело `module:<id>`).

import { addInstance, updateInstance } from './module-instance-core.js';

export const WIDGET_SOURCE = 'widget';
const PREFIX = 'widget:';
/** Нотатка лежить у назві картки розкладки, тому не довша за її ліміт. */
export const NOTE_LIMIT = 120;

export const WIDGETS = [
  { kind: 'clock', title: 'Годинник', summary: 'Місцевий час, дата й час за UTC.', size: { w: 3, h: 2 }, wide: false },
  { kind: 'calendar', title: 'Календар', summary: 'Місяць із сьогоднішнім днем; можна гортати місяці.', size: { w: 3, h: 3 }, wide: false },
  { kind: 'player', title: 'Музичний плеєр', summary: 'Грає аудіофайли з вашого комп’ютера. Без мережі; список не зберігається.', size: { w: 6, h: 3 }, wide: true },
  { kind: 'timer', title: 'Таймер', summary: 'Зворотний відлік на вибрану кількість хвилин із сигналом наприкінці.', size: { w: 3, h: 2 }, wide: false },
  { kind: 'note', title: 'Нотатка', summary: `Короткий запис до ${NOTE_LIMIT} знаків; зберігається у вашому профілі.`, size: { w: 3, h: 2 }, wide: false },
];

const BY_KIND = new Map(WIDGETS.map(widget => [widget.kind, widget]));

export const widgetDefinitionId = kind => `${PREFIX}${kind}`;

/** Вид віджета для картки розкладки; порожній рядок — це не віджет (або невідомий вид із новішої версії). */
export function widgetKind(instance) {
  if (instance?.sourceId !== WIDGET_SOURCE || typeof instance.definitionId !== 'string') return '';
  const kind = instance.definitionId.startsWith(PREFIX) ? instance.definitionId.slice(PREFIX.length) : '';
  return BY_KIND.has(kind) ? kind : '';
}

/** Віджети розкладки в порядку розміщення (рядок, колонка, порядок додавання). */
export function widgetCards(layout) {
  if (!layout) return [];
  const place = new Map(layout.placements.map(item => [item.instanceId, item]));
  return layout.instances
    .map((instance, index) => ({ instance, index, widget: BY_KIND.get(widgetKind(instance)), at: place.get(instance.id) || { x: 0, y: 0 } }))
    .filter(card => card.widget)
    .sort((a, b) => a.at.y - b.at.y || a.at.x - b.at.x || a.index - b.index)
    .map(({ instance, widget }) => ({ instance, widget }));
}

export const widgetCount = (layout, kind) => widgetCards(layout).filter(card => card.widget.kind === kind).length;

/** Ставить віджет на дашборд; ліміти копій і карток — ті самі, що в модулів. */
export function addWidget(layout, kind) {
  const widget = BY_KIND.get(kind);
  if (!widget) return { ok: false, code: 'unknown_widget', message: 'Такого віджета немає в каталозі.' };
  const added = addInstance(layout, { definitionId: widgetDefinitionId(kind), sourceId: WIDGET_SOURCE, size: widget.size });
  if (!added.ok && added.code === 'too_many_copies') return { ...added, message: `Віджет «${widget.title}» уже стоїть стільки разів, скільки можна.` };
  return added;
}

/** Текст нотатки зберігається в розкладці профілю. */
export const noteText = instance => (typeof instance?.title === 'string' ? instance.title : '');
export const setNoteText = (layout, instanceId, value) => updateInstance(layout, instanceId, { title: String(value ?? '').slice(0, NOTE_LIMIT) });

export function matchesWidget(widget, query) {
  const needle = String(query ?? '').trim().toLocaleLowerCase('uk');
  return !needle || `${widget.title} ${widget.summary}`.toLocaleLowerCase('uk').includes(needle);
}

const two = value => String(value).padStart(2, '0');
const WEEKDAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', 'п’ятниця', 'субота'];
const MONTHS_GENITIVE = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
export const WEEKDAY_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

export const isoDay = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** Що показує годинник у цю мить: місцевий час, дата словами й час за UTC. */
export function clockView(date) {
  return {
    time: `${two(date.getHours())}:${two(date.getMinutes())}`,
    seconds: two(date.getSeconds()),
    date: `${WEEKDAYS[date.getDay()]}, ${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]} ${date.getFullYear()}`,
    utc: `UTC ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`,
  };
}

/** Сусідній місяць: `month` 0–11, рік переходить сам. */
export function shiftMonth({ year, month }, delta) {
  const index = year * 12 + month + delta;
  return { year: Math.floor(index / 12), month: ((index % 12) + 12) % 12 };
}

/** Сітка місяця з понеділка: тижні по сім клітинок, `null` — порожня клітинка поза місяцем. */
export function calendarMonth(year, month, today = '') {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const cells = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= days; day += 1) {
    const iso = `${year}-${two(month + 1)}-${two(day)}`;
    cells.push({ day, iso, today: iso === today, weekend: (lead + day - 1) % 7 >= 5 });
  }
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let at = 0; at < cells.length; at += 7) weeks.push(cells.slice(at, at + 7));
  return { title: `${MONTHS[month]} ${year}`, weeks };
}

/** Тривалість для таймера й плеєра: «м:сс» або «г:мм:сс»; некоректне значення — «0:00». */
export function formatSeconds(value) {
  const total = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = two(total % 60);
  return hours ? `${hours}:${two(minutes)}:${seconds}` : `${minutes}:${seconds}`;
}

export const TIMER_PRESETS = [5, 10, 15, 30];
export const TIMER_MAX_MINUTES = 600;

/** Хвилини таймера з поля вводу: ціле від 1 до TIMER_MAX_MINUTES, інакше `null`. */
export function timerMinutes(value) {
  const minutes = Number(String(value ?? '').trim().replace(',', '.'));
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= TIMER_MAX_MINUTES ? minutes : null;
}

// Таймер: { total, left, endsAt }. Іде, поки `endsAt` — число (мітка часу завершення в мс); на паузі лишок у `left`.
export const newTimer = minutes => ({ total: minutes * 60, left: minutes * 60, endsAt: null });
export const timerLeft = (timer, now) => (timer.endsAt == null ? timer.left : Math.max(0, Math.ceil((timer.endsAt - now) / 1000)));
export const timerRunning = timer => timer.endsAt != null;
export const startTimer = (timer, now) => (timer.endsAt != null || timer.left <= 0 ? timer : { ...timer, endsAt: now + timer.left * 1000 });
export const pauseTimer = (timer, now) => (timer.endsAt == null ? timer : { ...timer, left: timerLeft(timer, now), endsAt: null });
export const resetTimer = timer => ({ ...timer, left: timer.total, endsAt: null });
/** Після завершення таймер зупиняється на нулі; `done` — саме цей крок його завершив. */
export function tickTimer(timer, now) {
  if (timer.endsAt == null || timerLeft(timer, now) > 0) return { timer, done: false };
  return { timer: { ...timer, left: 0, endsAt: null }, done: true };
}

const AUDIO_EXTENSIONS = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba)$/iu;

/** Чи схожий файл на аудіо: за типом, а якщо система його не назвала — за розширенням. */
export const isAudioFile = file => Boolean(file) && (String(file.type || '').startsWith('audio/') || AUDIO_EXTENSIONS.test(String(file.name || '')));

/** Назва доріжки з імені файла: без розширення й без підкреслень. */
export function trackTitle(fileName) {
  const base = String(fileName ?? '').replace(/\.[^./\\]+$/u, '').replace(/_+/gu, ' ').trim();
  return base || 'Без назви';
}

/** Сусідня доріжка по колу; порожній список — `-1`. */
export const stepTrack = (index, count, delta) => (count > 0 ? (((index + delta) % count) + count) % count : -1);
