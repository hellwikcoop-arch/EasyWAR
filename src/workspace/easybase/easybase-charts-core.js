// easyBASE — чисте ядро графіків модулів (без DOM, без «зараз»). Перенесено 1:1 з прототипу
// (proto/src/charts.js, builder B): константи й підписи, формат чисел і дат, таблиця «Таблицею»
// (tableOf) для кожного виду, геометрія кілець дугами (без пунктирного штриха), розклад календаря
// й часової шкали, вибір підписів осі, що вміщаються, і мініатюри каталогу preview(kind, variant)
// як набір фігур. DOM-частина — easybase-charts.js; вхід обох — `view` з easybase-views-core.js
// (`viewFor(ref, state).view`, SPEC прототипу, розділ 7).

/** Ширина ряду серій, далі — «Решта — у таблиці». */
export const SERIES_MAX = 6;
/** Найбільше рядків часової шкали; решта — у «Таблицею». */
export const TIMELINE_LIMIT = 12;
export const DAY = 86400000;
/** Нерозривний пробіл між тисячами (той самий, що в easybase-format-core.js). */
export const THIN = ' ';

export const TONES = Object.freeze(['accent', 'good', 'warn', 'bad', 'neutral']);
/** Названі кольори картки; 'auto' («За змістом») кольору не ставить — картка лишає свій тон. */
export const ACCENTS = Object.freeze(['lime', 'blue', 'teal', 'violet', 'silver']);
/** 18 видів графіків модулів. */
export const CHART_KINDS = Object.freeze(['kpi', 'bars', 'columns', 'stacked', 'share', 'meters', 'line', 'histogram',
  'calendar', 'pivot', 'timeline', 'list', 'tiles', 'table', 'stats', 'banner', 'image', 'smart']);
/** Види, які знає render(): 18 графіків і карусель (її малює дашборд, render() дає «Немає даних»). */
export const KINDS = Object.freeze([...CHART_KINDS, 'carousel']);
export const VARIANTS = Object.freeze({
  share: Object.freeze(['ring', 'segmented', 'bars']),
  line: Object.freeze(['line', 'area', 'columns']),
});
/**
 * Кольори графіків. Серії й порядкові відтінки — з прототипу; стани «увага» й «критично» — з токенів
 * стандарту (DESIGN_TOKENS.json, тема dark: status-warning, status-critical).
 */
export const PALETTE = Object.freeze({
  series: Object.freeze(['#5a8ff3', '#0aac23', '#d863a0', '#d28e05', '#00a888', '#d57703']),
  accents: Object.freeze({ lime: '#c6dc3a', blue: '#4aa8ff', teal: '#3fd0bf', violet: '#a993ff', silver: '#d3dce6' }),
  tones: Object.freeze({ good: '#4fd18b', warn: '#E9B65E', bad: '#FF7474', neutral: '#8fa2b7' }),
  // Впорядковані категорії (напр. «Класність»): один тон, світлота падає з рангом.
  ordinal: Object.freeze(['#dbe8ff', '#a9c8fb', '#7aa8f2', '#5287e6', '#3a68c4']),
});
export const STATE_TEXT = Object.freeze({
  empty: 'Немає даних',
  loading: 'Дані завантажуються…',
  error: 'Не вдалося прочитати таблицю',
  stale: 'Дані застаріли: таблицю змінено після читання',
});
export const STATE_ICON = Object.freeze({ empty: 'empty', loading: 'loading', error: 'warn', stale: 'clock' });
export const MONTHS = Object.freeze(['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень',
  'Вересень', 'Жовтень', 'Листопад', 'Грудень']);
export const MONTHS_GEN = Object.freeze(['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня',
  'вересня', 'жовтня', 'листопада', 'грудня']);
export const MONTHS_SHORT = Object.freeze(['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру']);
export const WEEKDAYS = Object.freeze(['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд']);
/** Підписи графіків і таблиці-двійника. */
export const LABELS = Object.freeze({
  total: 'Разом', name: 'Назва', value: 'Значення', share: 'Частка', details: 'Подробиці', date: 'Дата',
  state: 'Стан', metric: 'Показник', period: 'Період', limit: 'Максимум', range: 'Проміжок', count: 'Кількість',
  records: 'Записи', note: 'Примітка', change: 'Зміна', reason: 'Пояснення', image: 'Зображення',
  mean: 'Середнє', median: 'Медіана', today: 'сьогодні', less: 'менше', more: 'більше', of: 'з',
  noValue: '—', other: 'Інше', table: 'Таблиця',
});
const T = LABELS;

/** Контурні іконки 24×24: [тег, …параметри] (path: d; circle: cx, cy, r; rect: x, y, w, h, rx). */
export const ICONS = Object.freeze({
  table: [['rect', 3, 4, 18, 16, 2], ['path', 'M3 10h18M3 15h18M9 4v16']],
  people: [['circle', 9, 8, 3.2], ['path', 'M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6'], ['circle', 17.2, 9.2, 2.4],
    ['path', 'M17 14.3c2.3.4 4 2.5 4 5']],
  vacant: [['circle', 10, 8, 3.2], ['path', 'M4 20c0-3.3 2.7-6 6-6 1 0 1.9.2 2.7.6M18 14v6M15 17h6']],
  check: [['circle', 12, 12, 9], ['path', 'M8 12.4l2.8 2.8L16 9.8']],
  plane: [['path', 'M12 2.5c.9 0 1.5 1.2 1.5 2.8V9l7 4.2v2l-7-2v4.3l2.2 1.7v1.6L12 19.9l-3.7.9v-1.6l2.2-1.7v-4.3l-7 2v-2l7-4.2V5.3c0-1.6.6-2.8 1.5-2.8z']],
  fuel: [['rect', 4, 3, 10, 18, 1.5], ['path', 'M3 21h12M7 7h4v3H7zM14 9h2a1.5 1.5 0 0 1 1.5 1.5V16a1.5 1.5 0 0 0 3 0V8.5L18 6']],
  medical: [['rect', 3, 3, 18, 18, 4], ['path', 'M12 8v8M8 12h8']],
  link: [['path', 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1'],
    ['path', 'M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1']],
  calendar: [['rect', 3, 5, 18, 16, 2], ['path', 'M3 10h18M8 3v4M16 3v4']],
  ok: [['circle', 12, 12, 9], ['path', 'M8 12.4l2.8 2.8L16 9.8']],
  warn: [['path', 'M12 3.6l9.3 16.2H2.7z'], ['path', 'M12 10v4.4M12 17.1v.2']],
  bad: [['circle', 12, 12, 9], ['path', 'M9 9l6 6M15 9l-6 6']],
  info: [['circle', 12, 12, 9], ['path', 'M12 11v5.4M12 7.7v.2']],
  neutral: [['circle', 12, 12, 9], ['path', 'M8 12h8']],
  clock: [['circle', 12, 12, 9], ['path', 'M12 7v5l3.2 2']],
  up: [['path', 'M12 19V5M6 11l6-6 6 6']],
  down: [['path', 'M12 5v14M6 13l6 6 6-6']],
  flat: [['path', 'M5 12h14']],
  empty: [['path', 'M3 13l3-8h12l3 8v6H3z'], ['path', 'M3 13h5l1.5 3h5l1.5-3h5']],
  refresh: [['path', 'M20 11a8 8 0 1 0-2.3 6.3'], ['path', 'M20 5v6h-6']],
  loading: [['path', 'M12 3a9 9 0 1 0 9 9']],
  file: [['path', 'M6 3h8l4 4v14H6z'], ['path', 'M14 3v4h4']],
  image: [['rect', 3, 5, 18, 14, 2], ['path', 'M3 16l5-5 4 4 3-3 6 6'], ['circle', 15.5, 9.5, 1.4]],
  spark: [['path', 'M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9z'],
    ['path', 'M18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z']],
  search: [['circle', 11, 11, 6.5], ['path', 'M16 16l4.5 4.5']],
  close: [['path', 'M6 6l12 12M18 6L6 18']],
  dots: [['circle', 5.5, 12, 1.1], ['circle', 12, 12, 1.1], ['circle', 18.5, 12, 1.1]],
  chart: [['path', 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6']],
  layers: [['path', 'M12 3l9 5-9 5-9-5z'], ['path', 'M3 13l9 5 9-5']],
  plus: [['path', 'M12 5v14M5 12h14']],
});
/** Стан передається формою й словом, не лише кольором (DS-005): тон → іконка. */
export const TONE_ICON = Object.freeze({ accent: 'info', good: 'ok', warn: 'warn', bad: 'bad', neutral: 'neutral' });

/* ---------------------------------------------------------------- дрібні помічники */

export function str(v) { return v == null ? '' : String(v); }
export function num(v) { return typeof v === 'number' && Number.isFinite(v) ? v : 0; }
export function arr(v) { return Array.isArray(v) ? v : []; }
export function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
export function pct(v) { return `${Math.round(v * 100) / 100}%`; }
export function tone(v) { return TONES.includes(v) ? v : 'neutral'; }
export function toneVar(v) {
  const k = tone(v);
  return k === 'accent' ? 'var(--eb-accent)' : `var(--eb-${k})`;
}
export function seriesVar(i) { return `var(--eb-s${(i % SERIES_MAX) + 1})`; }
/** Множина українською: forms = [1, 2–4, 5+] («особа», «особи», «осіб»). */
export function plural(n, forms) {
  const a = Math.abs(Math.round(n)) % 100;
  const b = a % 10;
  return forms[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b >= 2 && b <= 4 ? 1 : 2];
}
export function join(list, sep) {
  return arr(list).filter(item => item != null && str(item) !== '').map(str).join(sep);
}
export function maxLen(list) {
  return arr(list).reduce((n, item) => Math.max(n, str(item).length), 0);
}
export function two(n) { return n < 10 ? `0${n}` : String(n); }

/** Число так, як його пишуть графіки: «12 345,6», «−3». Нечислове — «—». */
export function fmtNum(v, digits) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return T.noValue;
  const neg = v < 0;
  const abs = Math.abs(v);
  const d = digits == null ? (Math.abs(abs - Math.round(abs)) < 1e-9 ? 0 : 1) : digits;
  const parts = abs.toFixed(d).split('.');
  const int = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, THIN);
  return (neg ? '−' : '') + int + (parts[1] ? `,${parts[1]}` : '');
}
/** Круглі поділки осі: 1, 2, 2,5, 5, 10 × 10ⁿ; для цілих даних крок не менший за 1 і не 2,5. */
export function niceScale(max, integer, want) {
  const n = want || 4;
  if (!(max > 0)) return { max: 1, step: 1, ticks: [0, 1], digits: 0 };
  const raw = max / n;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  let step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
  if (integer && step < 1) step = 1;
  if (integer && step === 2.5) step = 5;
  const top = Math.ceil(max / step - 1e-9) * step;
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  const digits = step >= 1 && step === Math.round(step) ? 0 : (step * 10 === Math.round(step * 10) ? 1 : 2);
  return { max: top, step, ticks, digits };
}
export function allIntegers(list) {
  return arr(list).every(v => !(typeof v === 'number' && Number.isFinite(v) && Math.abs(v - Math.round(v)) > 1e-9));
}

/* ---------------------------------------------------------------- дати (UTC, з рядка «YYYY-MM-DD») */

export function parseDay(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(str(text));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : NaN;
}
export function dayParts(ms) {
  const d = new Date(ms);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), wd: (d.getUTCDay() + 6) % 7 };
}
export function isoDay(ms) { const p = dayParts(ms); return `${p.y}-${two(p.m + 1)}-${two(p.d)}`; }
export function daysInMonth(y, m) { return dayParts(Date.UTC(y, m + 1, 0)).d; }
/** «2026-03-07» → «07.03.2026». */
export function fmtDay(text) {
  const ms = parseDay(text);
  if (Number.isNaN(ms)) return str(text);
  const p = dayParts(ms);
  return `${two(p.d)}.${two(p.m + 1)}.${p.y}`;
}
/** «2026-03-07» → «7 березня 2026». */
export function fmtDayLong(text) {
  const ms = parseDay(text);
  if (Number.isNaN(ms)) return str(text);
  const p = dayParts(ms);
  return `${p.d} ${MONTHS_GEN[p.m]} ${p.y}`;
}

/* ---------------------------------------------------------------- підписи, що вміщаються */

/**
 * Короткі слова зі скісною рискою («в/ч», «км/год») не розриваються після риски: шматки з nb=true
 * DOM-частина загортає в span.ebc-nb. Текст разом той самий.
 */
export function slashWords(text) {
  const s = str(text);
  if (!s.includes('/')) return [{ text: s, nb: false }];
  const out = [];
  const re = /[^\s/]+\/[^\s]+/g;
  let last = 0;
  let m;
  while ((m = re.exec(s))) {
    if (m[0].length > 14) continue;
    if (m.index > last) out.push({ text: s.slice(last, m.index), nb: false });
    out.push({ text: m[0], nb: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last), nb: false });
  return out;
}
/** Кожен k-й підпис осі, щоб сусіди не торкались: need — найширший підпис, slot — ширина одного стовпця. */
export function axisStep(need, slot) {
  return Math.max(1, Math.ceil((need + 6) / slot));
}
/**
 * Підписи осі X: які видно (on), а які притиснуті до лівого (start) чи правого (end) краю.
 * n — кількість підписів, width — ширина осі, need — найширший підпис (у тих самих одиницях).
 */
export function axisFold(n, width, need) {
  if (!(n > 0) || !(width > 0)) return { k: 1, slot: 0, items: [] };
  const slot = width / n;
  let k = axisStep(need, slot);
  // перший підпис, ширший за стовпець, притиснуто до лівого краю: він не має налізти на наступний
  if (need > slot && k * slot + slot / 2 - need / 2 < need + 4) k = Math.max(k, Math.ceil((1.5 * need + 4 - slot / 2) / slot));
  const items = [];
  for (let i = 0; i < n; i++) {
    let on = i % k === 0;
    // підпис по центру, що вилазить за кінець осі, не показуємо
    if (on && i > 0 && i < n - 1 && (i + 0.5) * slot + need / 2 > width + 0.5) on = false;
    items.push({ on, start: on && need > slot && i === 0, end: on && need > slot && i === n - 1 });
  }
  return { k, slot, items };
}

/* ---------------------------------------------------------------- кільця дугами */

function round3(v) {
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? 0 : r;
}
/** Точка кола на частці оберту f (0 — угорі, далі за годинниковою стрілкою). */
export function arcPoint(cx, cy, r, f) {
  const a = f * 2 * Math.PI;
  return [round3(cx + r * Math.sin(a)), round3(cy - r * Math.cos(a))];
}
/**
 * Дуга кола як шлях SVG від частки start до частки end (частки оберту, 0 — угорі, за годинниковою стрілкою).
 * Порожня дуга — ''. Повне коло — дві половини й Z. Кільця малюються так, а не пунктирним штрихом.
 */
export function arcPath(cx, cy, r, start, end) {
  const a = Number(start) || 0;
  const b = Number(end) || 0;
  const span = b - a;
  if (!(span > 1e-6) || !(r > 0)) return '';
  const [x0, y0] = arcPoint(cx, cy, r, a);
  if (span >= 1 - 1e-6) {
    const [xh, yh] = arcPoint(cx, cy, r, a + 0.5);
    return `M${x0} ${y0}A${r} ${r} 0 1 1 ${xh} ${yh}A${r} ${r} 0 1 1 ${x0} ${y0}Z`;
  }
  const [x1, y1] = arcPoint(cx, cy, r, b);
  return `M${x0} ${y0}A${r} ${r} 0 ${span > 0.5 ? 1 : 0} 1 ${x1} ${y1}`;
}
/**
 * Частини кільця частки: для кожного значення {start, end} у частках оберту або null (нуль чи від'ємне).
 * Між сусідніми частинами — проміжок gap (у тих самих одиницях, що й довжина кола 2πr), як у прототипі.
 */
export function shareArcs(values, { r = 48, gap = 2.2 } = {}) {
  const list = arr(values).map(v => Math.max(0, num(v)));
  const sum = list.reduce((a, v) => a + v, 0);
  const C = 2 * Math.PI * r;
  const some = list.filter(v => v > 0).length;
  const g = some > 1 ? gap : 0;
  let off = 0;
  return list.map(val => {
    if (!(val > 0) || !(sum > 0)) return null;
    const len = val / sum * C;
    const draw = Math.max(1, len - g);
    const start = (off + g / 2) / C;
    off += len;
    return { start, end: start + draw / C };
  });
}

/* ---------------------------------------------------------------- кольори частин */

/** Кольори частин складеної смуги: тони, а коли тони повторюються — серії. */
export function partColors(parts) {
  const seen = new Set();
  let dup = false;
  for (const p of arr(parts)) { const k = tone(p && p.tone); if (seen.has(k)) dup = true; seen.add(k); }
  return arr(parts).map((p, i) => (dup
    ? { color: seriesVar(i), ink: 'var(--eb-s-ink)' }
    : { color: toneVar(p && p.tone), ink: 'var(--eb-accent-ink)' }));
}
/** Кольори частин частки: порядкові відтінки, тони (коли всі різні) або серії. */
export function shareColors(items, ordinal) {
  const list = arr(items);
  if (ordinal) {
    const last = PALETTE.ordinal.length - 1;
    return list.map((it, i) => {
      const k = Math.min(last, Math.max(0, typeof it.step === 'number' ? it.step : i));
      return { color: `var(--eb-o${k + 1})`, ink: k === last ? 'var(--eb-o-ink)' : 'var(--eb-accent-ink)' };
    });
  }
  const toned = list.length > 0 && list.every(it => it.tone && TONES.includes(it.tone));
  const seen = new Set();
  let dup = false;
  if (toned) for (const it of list) { if (seen.has(it.tone)) dup = true; seen.add(it.tone); }
  return list.map((it, i) => (toned && !dup
    ? { color: toneVar(it.tone), ink: 'var(--eb-accent-ink)' }
    : { color: seriesVar(i), ink: 'var(--eb-s-ink)' }));
}

/* ---------------------------------------------------------------- великі числа, плитки, показники, зведена */

/** «312 год» → ['312', 'год']: одиниця пишеться дрібніше; без одиниці — null. */
export function kpiValueParts(text) {
  const m = /^(.*\d)[\s  ]+(\D+)$/.exec(str(text));
  return m ? [m[1], m[2]] : null;
}
/** «51 особа» → ['51', 'особа'] для плитки; без одиниці — null. */
export function tileValueParts(text) {
  const m = /^([−+-]?[\d\s  .,:]*\d)[  ]+(\D.*)$/.exec(str(text));
  return m ? [m[1], m[2]] : null;
}
/** Найвужча колонка показників вміщує найдовше число й найдовше слово підпису (px, 104…240). */
export function statMinWidth(items) {
  let need = 0;
  for (const it of arr(items)) {
    const tn = TONES.includes(it.tone) ? it.tone : 'neutral';
    const iconW = tn === 'good' || tn === 'warn' || tn === 'bad' ? 22 : 0;
    const word = str(it.label).split(/\s+/).reduce((n, w) => Math.max(n, w.length), 0);
    need = Math.max(need, str(it.valueText).length * 14.5 + iconW + 26, word * 7.4 + 26);
  }
  return Math.round(clamp(need, 104, 240));
}
/** Насиченість клітинки зведеної таблиці, % (0 для нуля, 6…42 для решти). */
export function heatOf(val, max) {
  return val > 0 && max > 0 ? Math.round(6 + 36 * clamp(val / max, 0, 1)) : 0;
}
/** Розмір зведеної за кількістю стовпців: від нього залежить, коли таблиця стає списком. */
export function pivotSize(n) {
  return n <= 3 ? 's' : n <= 6 ? 'm' : n <= 9 ? 'l' : 'xl';
}

/* ---------------------------------------------------------------- календар */

/** Скільки місяців показує календар за шириною картки w (стовпців сітки 2…12); на телефоні — 3. */
export function calendarMonths(w, phone) {
  if (phone) return 3;
  if (w >= 12) return 12;
  if (w >= 6) return 6;
  return 4;
}
/** Рівень клітинки календаря 0…4 (чотири кроки кольору картки). */
export function calendarLevel(count, maxC) {
  if (!(count > 0)) return 0;
  return maxC <= 4 ? clamp(count, 1, 4) : clamp(Math.ceil(count / maxC * 4), 1, 4);
}
/**
 * Розклад календаря: місяці від from до to; коли їх більше за maxMonths (1…12) — лише місяці з записами,
 * і вікно тримає місяць today (на один місяць раніше). Без періоду й записів — null.
 * Повертає { from, to, map: {iso: day}, maxC, months: [{y, m}], hidden, todayIso }.
 */
export function calendarLayout(view, { maxMonths, today } = {}) {
  const v = view || {};
  let from = parseDay(v.from);
  let to = parseDay(v.to);
  const map = {};
  let maxC = 0;
  let first = NaN;
  let last = NaN;
  for (const d of arr(v.days)) {
    if (!d || !(num(d.count) > 0)) continue;
    const ms = parseDay(d.date);
    if (Number.isNaN(ms)) continue;
    map[isoDay(ms)] = d;
    maxC = Math.max(maxC, num(d.count));
    if (Number.isNaN(first) || ms < first) first = ms;
    if (Number.isNaN(last) || ms > last) last = ms;
  }
  if (Number.isNaN(from)) from = first;
  if (Number.isNaN(to)) to = last;
  if (Number.isNaN(from) || Number.isNaN(to) || to < from) return null;
  const F = dayParts(from);
  const L = dayParts(to);
  let months = [];
  for (let y = F.y, m = F.m; y < L.y || (y === L.y && m <= L.m);) {
    months.push({ y, m });
    if (++m > 11) { m = 0; y++; }
    if (months.length > 240) break;
  }
  let hidden = 0;
  const limit = clamp(Math.round(num(maxMonths) || 12), 1, 12);
  if (months.length > limit) {
    const total = months.length;
    const keys = Object.keys(map);
    const withData = months.filter(mo => keys.some(key => key.slice(0, 7) === `${mo.y}-${two(mo.m + 1)}`));
    const pool = withData.length ? withData : months;
    let start = Math.max(0, pool.length - limit);
    const at = parseDay(today);
    if (!Number.isNaN(at)) {
      const tp = dayParts(at);
      const idx = pool.findIndex(mo => mo.y > tp.y || (mo.y === tp.y && mo.m >= tp.m));
      if (idx >= 0) start = clamp(idx - 1, 0, Math.max(0, pool.length - limit));
    }
    months = pool.slice(start, start + limit);
    hidden = total - months.length;
  }
  const todayMs = parseDay(today);
  return { from, to, map, maxC, months, hidden, todayIso: Number.isNaN(todayMs) ? '' : isoDay(todayMs) };
}

/* ---------------------------------------------------------------- часова шкала */

/**
 * Розклад часової шкали: одна вісь для всіх рядків, позначка «сьогодні», поділки тижнями (до 62 днів)
 * або місяцями. На довгому періоді вісь звужується до показаних рядків (до TIMELINE_LIMIT). Без дат — null.
 */
export function timelineLayout(view) {
  const v = view || {};
  let from = parseDay(v.from);
  let to = parseDay(v.to);
  const today = parseDay(v.today);
  const items = arr(v.items);
  const widen = (lo, hi, ms) => [Number.isNaN(lo) || ms < lo ? ms : lo, Number.isNaN(hi) || ms > hi ? ms : hi];
  if (Number.isNaN(from) || Number.isNaN(to) || to <= from) {
    let lo = NaN;
    let hi = NaN;
    for (const it of items) { const ms = parseDay(it && it.date); if (!Number.isNaN(ms)) [lo, hi] = widen(lo, hi, ms); }
    if (!Number.isNaN(today)) [lo, hi] = widen(lo, hi, today);
    if (Number.isNaN(lo)) return null;
    from = lo - 7 * DAY;
    to = hi + 7 * DAY;
  }
  const shown = items.slice(0, TIMELINE_LIMIT);
  const hasToday = !Number.isNaN(today) && today >= from && today <= to;
  if (items.length > shown.length && (to - from) / DAY > 130) {
    // показано лише перші рядки, тож на довгому періоді вісь охоплює їх (і сьогодні), а не весь період
    let a = NaN;
    let b = NaN;
    for (const it of shown) { const ms = parseDay(it && it.date); if (!Number.isNaN(ms)) [a, b] = widen(a, b, ms); }
    if (hasToday) [a, b] = widen(a, b, today);
    if (!Number.isNaN(a)) {
      const padMs = Math.ceil(Math.max(4, (b - a) / DAY * 0.08)) * DAY;
      const nf = Math.max(from, a - padMs);
      const nt = Math.min(to, b + padMs);
      if (nt - nf >= DAY) { from = nf; to = nt; }
    }
  }
  const span = to - from;
  const pos = ms => clamp((ms - from) / span * 100, 0, 100);
  const days = span / DAY;
  const ticks = [];
  if (days <= 62) {
    const st = from + ((7 - dayParts(from).wd) % 7) * DAY;
    for (let ms = st; ms <= to; ms += 7 * DAY) { const p = dayParts(ms); ticks.push({ ms, label: `${two(p.d)}.${two(p.m + 1)}` }); }
  } else {
    const F = dayParts(from);
    let y = F.y;
    let m = F.m + (F.d > 1 ? 1 : 0);
    if (m > 11) { m = 0; y++; }
    const every = days > 1100 ? 6 : days > 550 ? 3 : days > 270 ? 2 : 1;
    for (let guard = 0, idx = 0; guard < 120; guard++, idx++) {
      const at = Date.UTC(y, m, 1);
      if (at > to) break;
      if (idx % every === 0) ticks.push({ ms: at, label: MONTHS_SHORT[m] + (m === 0 || idx === 0 ? ` ${y}` : '') });
      if (++m > 11) { m = 0; y++; }
    }
  }
  return { from, to, today, hasToday, span, shown, hidden: items.length - shown.length, ticks, pos };
}

/* ---------------------------------------------------------------- таблиця «Таблицею» */

function rowsOfList(rows) {
  return arr(rows).map(r => [str(r && r.primary), str(r && r.secondary), str(r && r.dateText), r && r.chip ? str(r.chip.text) : '']);
}
/** Прибирає порожні стовпці (крім перших keep). */
export function dropEmptyColumns(columns, rows, keep) {
  const use = columns.map((c, i) => i < (keep || 1) || rows.some(r => str(r[i]) !== ''));
  return { columns: columns.filter((c, i) => use[i]), rows: rows.map(r => r.filter((c, i) => use[i])) };
}
/** Стовпець числовий, коли кожна непорожня клітинка починається з цифри чи мінуса (і це не дата). */
export function numericColumns(columns, rows) {
  return columns.map((col, c) => {
    let seen = 0;
    for (const row of rows) {
      const v = str(row[c]);
      if (v === '' || v === T.noValue) continue;
      seen++;
      if (!/^[−+-]?\d/.test(v) || /^\d{1,2}\.\d{1,2}\.\d{2,4}/.test(v)) return false;
    }
    return c > 0 && seen > 0;
  });
}
/** Таблиця-двійник «Таблицею» для будь-якого виду: { columns: [підпис], rows: [[текст]] }. */
export function tableOf(view) {
  const v = view || {};
  let columns = [];
  let rows = [];
  switch (v.kind) {
    case 'kpi':
      columns = [T.metric, T.value];
      rows.push([str(v.label), str(v.valueText)]);
      if (typeof v.ring === 'number') rows.push([T.share, `${Math.round(clamp(v.ring, 0, 1) * 100)} %`]);
      if (v.chip && v.chip.text) rows.push([T.state, str(v.chip.text)]);
      if (v.delta && v.delta.text != null) rows.push([str(v.delta.label || T.change), str(v.delta.text)]);
      for (const b of arr(v.bars)) rows.push([str(b.label), str(b.valueText)]);
      if (v.note) rows.push([T.note, str(v.note)]);
      break;
    case 'bars':
      columns = [str(v.dimLabel || T.name), str(v.measureLabel || T.value)];
      rows = arr(v.rows).map(r => [str(r.label), str(r.valueText)]);
      break;
    case 'columns':
      columns = [str(v.dimLabel || T.name), ...arr(v.series).map(sr => str(sr.label || v.measureLabel || T.value))];
      rows = arr(v.categories).map((c, i) => [str(c.label), ...arr(v.series).map(sr => str(arr(sr.valueTexts)[i] || T.noValue))]);
      break;
    case 'stacked': {
      const extra = arr(v.rows).some(r => r.extraText);
      columns = [str(v.dimLabel || T.name), ...arr(v.parts).map(p => str(p.label)), T.total, ...(extra ? [T.note] : [])];
      rows = arr(v.rows).map(r => [str(r.label), ...arr(v.parts).map((p, i) => fmtNum(num(arr(r.values)[i]))), str(r.totalText),
        ...(extra ? [str(r.extraText)] : [])]);
      break;
    }
    case 'share':
      columns = [T.name, T.value, T.share];
      rows = arr(v.items).map(it => [str(it.label), str(it.valueText), str(it.shareText)]);
      if (v.totalText != null) rows.push([T.total, str(v.totalText) + (v.totalLabel ? ` ${str(v.totalLabel)}` : ''), '']);
      break;
    case 'meters':
      columns = [T.name, str(v.measureLabel || T.value), T.limit, T.share];
      rows = arr(v.rows).map(r => [str(r.label), str(r.valueText), str(r.maxText), str(r.shareText)]);
      break;
    case 'line':
      columns = [T.period, ...arr(v.series).map(sr => str(sr.label || v.measureLabel || T.value))];
      rows = arr(v.points).map((p, i) => [str(p.longLabel || p.label), ...arr(v.series).map(sr => str(arr(sr.valueTexts)[i] || T.noValue))]);
      break;
    case 'histogram':
      columns = [join([v.measureLabel || T.range, v.unit], ', '), T.count];
      rows = arr(v.bins).map(b => [str(b.label), fmtNum(num(b.count))]);
      if (v.meanText) rows.push([T.mean, str(v.meanText)]);
      if (v.medianText) rows.push([T.median, str(v.medianText)]);
      break;
    case 'calendar':
      columns = [T.date, str(v.countLabel || T.count), T.records];
      rows = arr(v.days).filter(d => d && num(d.count) > 0).map(d => [fmtDay(d.date), fmtNum(num(d.count)), arr(d.items).join('; ')]);
      break;
    case 'pivot':
      columns = [str(v.rowLabel || T.name), ...arr(v.cols).map(c => join([c.group, c.label], ' · ')), T.total];
      rows = arr(v.rows).map(r => [str(r.label), ...arr(v.cols).map((c, i) => str(arr(r.valueTexts)[i] || T.noValue)), str(r.totalText)]);
      if (arr(v.colTotals).length) {
        rows.push([T.total, ...arr(v.cols).map((c, i) => str(v.colTotals[i])), str(v.colTotals[arr(v.cols).length])]);
      }
      break;
    case 'timeline':
      ({ columns, rows } = dropEmptyColumns([T.name, T.details, T.date, T.state],
        arr(v.items).map(it => [str(it.label), str(it.sub), fmtDay(it.date), str(it.statusLabel)]), 1));
      break;
    case 'list':
      ({ columns, rows } = dropEmptyColumns([T.name, T.details, T.date, T.state], rowsOfList(v.rows), 1));
      break;
    case 'tiles': {
      const tr = arr(v.tiles).map(tile => [str(tile.label), str(tile.valueText), str(tile.sub)]);
      if (v.total) tr.push([str(v.total.label || T.total), str(v.total.valueText), str(v.total.sub)]);
      ({ columns, rows } = dropEmptyColumns([T.name, T.value, T.details], tr, 2));
      break;
    }
    case 'table':
      columns = arr(v.columns).map(c => str(c.label));
      rows = arr(v.rows).map(r => arr(v.columns).map(c => (r && r[c.key] != null ? str(r[c.key]) : '')));
      break;
    case 'stats': {
      const sr = arr(v.items).map(it => [str(it.label), str(it.valueText), str(it.sub)]);
      for (const r of rowsOfList(v.rows)) sr.push([r[0], join([r[3], r[2]], ', '), r[1]]);
      ({ columns, rows } = dropEmptyColumns([T.metric, T.value, T.details], sr, 2));
      break;
    }
    case 'banner':
      columns = [T.metric, T.value];
      rows.push([str(v.heading), str(v.text)]);
      if (v.valueText != null && str(v.valueText) !== '') rows.push([str(v.valueLabel || T.value), str(v.valueText)]);
      break;
    case 'image':
      columns = [T.image];
      rows.push([str(v.caption)]);
      break;
    case 'smart': {
      const dl = v.delta && typeof v.delta === 'object' ? join([v.delta.text, v.delta.label], ' ') : str(v.delta);
      ({ columns, rows } = dropEmptyColumns([T.metric, T.value, T.change, T.reason], [[str(v.heading), str(v.valueText), dl, str(v.reason)]], 2));
      break;
    }
    default:
      break;
  }
  return { columns, rows };
}
/** Чи нема чого малювати (тоді картка показує «Немає даних»). */
export function isEmpty(v) {
  if (!v || typeof v !== 'object' || !KINDS.includes(v.kind)) return true;
  switch (v.kind) {
    case 'bars': case 'meters': case 'list': case 'stacked': return !arr(v.rows).length;
    case 'table': return !arr(v.rows).length || !arr(v.columns).length;
    case 'columns': return !arr(v.categories).length || !arr(v.series).length;
    case 'line': return !arr(v.points).length || !arr(v.series).length;
    case 'share': return !arr(v.items).length;
    case 'histogram': return !arr(v.bins).length;
    case 'pivot': return !arr(v.rows).length || !arr(v.cols).length;
    case 'timeline': return !arr(v.items).length;
    case 'tiles': return !arr(v.tiles).length && !v.total;
    case 'stats': return !arr(v.items).length && !arr(v.rows).length;
    case 'calendar': return Number.isNaN(parseDay(v.from)) && !arr(v.days).length;
    default: return false;
  }
}
/** Вид графіка: дозволений варіант або перший для виду; для видів без варіантів — ''. */
export function variantOf(kind, variant) {
  const list = VARIANTS[kind];
  if (!list) return '';
  return list.includes(variant) ? variant : list[0];
}

/* ---------------------------------------------------------------- мініатюри каталогу */

export const PREVIEW_VIEWBOX = '0 0 64 44';
/**
 * Мініатюра 64×44 для картки каталогу: сталі демонстраційні фігури виду, без даних. Повертає
 * [[тег, атрибути]]; класи ebc-pv-* фарбує easybase-modules.css. Кільце — коло-доріжка й дуга-шлях.
 */
export function previewShapes(kind, variant) {
  const out = [];
  const R = (x, y, w, h, cls, rx) => out.push(['rect', { x, y, width: w, height: h, rx: rx == null ? 1.5 : rx, class: `ebc-pv-${cls || 'a'}` }]);
  const P = (d, cls) => out.push(['path', { d, class: `ebc-pv-${cls || 'l'}` }]);
  const C = (cx, cy, r, cls) => out.push(['circle', { cx, cy, r, class: `ebc-pv-${cls || 'a'}` }]);
  let k = kind;
  if (kind === 'share') k = variant === 'segmented' ? 'segmented' : variant === 'bars' ? 'bars' : 'ring';
  if (kind === 'line') k = variant === 'columns' ? 'columns' : variant === 'area' ? 'area' : 'line';
  switch (k) {
    case 'kpi':
      R(6, 8, 18, 4, 'm'); R(6, 18, 26, 12, 'a', 2); R(6, 34, 34, 3, 'm');
      C(48, 24, 9, 'ring'); P('M48 15a9 9 0 0 1 7.8 13.5', 'rarc');
      break;
    case 'bars':
      R(6, 7, 46, 6); R(6, 16, 34, 6); R(6, 25, 24, 6); R(6, 34, 14, 6);
      break;
    case 'columns': case 'histogram':
      P('M6 38h52', 'h');
      if (k === 'histogram') { R(8, 28, 8, 10); R(18, 18, 8, 20); R(28, 8, 8, 30); R(38, 16, 8, 22); R(48, 30, 8, 8); }
      else { R(9, 22, 7, 16); R(17, 14, 7, 24, 'b'); R(29, 12, 7, 26); R(37, 20, 7, 18, 'b'); R(49, 26, 7, 12); }
      break;
    case 'stacked':
      R(6, 8, 26, 7); R(33, 8, 14, 7, 'b'); R(48, 8, 8, 7, 'm');
      R(6, 19, 18, 7); R(25, 19, 12, 7, 'b'); R(38, 19, 6, 7, 'm');
      R(6, 30, 12, 7); R(19, 30, 6, 7, 'b'); R(26, 30, 10, 7, 'm');
      break;
    case 'ring':
      C(22, 22, 13, 'ring'); P('M22 9a13 13 0 1 1-12.4 16.9', 'rarc'); R(42, 12, 16, 3, 'm'); R(42, 20, 12, 3, 'm'); R(42, 28, 14, 3, 'm');
      break;
    case 'segmented':
      R(6, 12, 28, 10, 'a', 2); R(35, 12, 14, 10, 'b', 2); R(50, 12, 8, 10, 'm', 2); R(6, 28, 20, 3, 'm'); R(6, 34, 30, 3, 'm');
      break;
    case 'meters':
      R(6, 9, 52, 5, 't'); R(6, 9, 38, 5); R(6, 20, 52, 5, 't'); R(6, 20, 24, 5); R(6, 31, 52, 5, 't'); R(6, 31, 46, 5);
      break;
    case 'line': case 'area':
      P('M6 38h52', 'h');
      if (k === 'area') P('M6 30l10-8 10 4 10-14 10 6 10-10v30H6z', 'af');
      P('M6 30l10-8 10 4 10-14 10 6 10-10', 'arc');
      break;
    case 'calendar':
      for (let cy = 0; cy < 4; cy++) {
        for (let cx = 0; cx < 7; cx++) R(6 + cx * 7.6, 6 + cy * 8.4, 6, 6.6, (cx * 3 + cy * 5) % 7 === 0 ? 'a' : (cx + cy) % 4 === 1 ? 'b2' : 't', 1.2);
      }
      break;
    case 'pivot':
      for (let py = 0; py < 4; py++) {
        for (let px = 0; px < 5; px++) {
          R(6 + px * 10.6, 6 + py * 8.4, 9, 6.8, px === 0 ? 'm' : (px + py * 2) % 4 === 0 ? 'a' : (px + py) % 3 === 0 ? 'b2' : 't', 1);
        }
      }
      break;
    case 'timeline':
      P('M6 12h52M6 22h52M6 32h52', 'h'); P('M34 5v34', 'l'); C(18, 12, 3.2); C(42, 22, 3.2, 'b'); C(52, 32, 3.2, 'm');
      break;
    case 'list':
      C(9, 11, 2.4); R(15, 9, 30, 4, 'm'); C(9, 22, 2.4, 'b'); R(15, 20, 38, 4, 'm'); C(9, 33, 2.4, 'm'); R(15, 31, 24, 4, 'm');
      break;
    case 'tiles':
      R(6, 7, 24, 14, 't', 3); R(34, 7, 24, 14, 't', 3); R(6, 24, 24, 14, 't', 3); R(34, 24, 24, 14, 't', 3);
      R(10, 12, 10, 5); R(38, 12, 14, 5); R(10, 29, 12, 5); R(38, 29, 8, 5);
      break;
    case 'table':
      R(6, 7, 52, 6, 'm', 1.5); P('M6 19h52M6 26h52M6 33h52M24 13v25M42 13v25', 'h');
      break;
    case 'stats':
      R(6, 10, 14, 10, 'a', 2); R(25, 10, 14, 10, 'b', 2); R(44, 10, 14, 10, 'm', 2); R(6, 26, 14, 3, 'm'); R(25, 26, 14, 3, 'm'); R(44, 26, 14, 3, 'm');
      R(6, 33, 52, 3, 't');
      break;
    case 'banner':
      R(6, 9, 36, 7, 'a', 2); R(6, 21, 46, 3, 'm'); R(6, 28, 30, 3, 'm'); R(46, 8, 12, 9, 't', 2);
      break;
    case 'image':
      R(6, 7, 52, 30, 't', 3); P('M8 33l14-13 10 9 8-7 16 12', 'arc'); C(44, 15, 3);
      break;
    case 'smart':
      P('M16 8l2.4 6.6L25 17l-6.6 2.4L16 26l-2.4-6.6L7 17l6.6-2.4z', 'arc'); R(32, 11, 24, 8, 'a', 2); R(32, 24, 18, 3, 'm'); R(8, 33, 48, 3, 'm');
      break;
    case 'carousel':
      R(12, 8, 40, 24, 't', 3); R(18, 14, 18, 5); R(18, 23, 26, 3, 'm'); P('M6 20l-3 0M61 20l-3 0', 'l');
      C(26, 38, 1.8, 'm'); C(32, 38, 1.8); C(38, 38, 1.8, 'm');
      break;
    default:
      R(6, 8, 52, 28, 't', 3);
  }
  return out;
}
