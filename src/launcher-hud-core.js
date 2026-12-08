// Чиста логіка радіально-орбітального HUD лаунчера: склад карток, підписи стану
// таблиці і азимут променя. Без DOM і без вигаданих чисел.

// side — колонка радара: ліворуч авіація (ПВК, ПС, АА), праворуч наземні (АРТВ, УДШВ, РВ), по три.
// Порядок у переліку задає порядок і номери «Колонок» (01–06), тож артилерія лишається четвертою.
// hidden — картки немає на стартовому екрані (рішення власника 07.12.2026); запис, розмітку, фото
// і код картки збережено, hudCard() її знаходить. reveal — схована картка повертається за станом
// профілю (customCardShown нижче).
export const HUD_CARDS = Object.freeze([
  Object.freeze({
    id: 'pvk', side: 'left', code: 'ПВК', accent: '#38bdf8', phone: true, losses: true, slot: 'pvk',
    description: 'Дашборд ПВК, аркуші АА / ПС / Об’єкти, журнал «Таблиця 1» та експорт для телефона.', // нерозривний пробіл: назва аркуша не рветься між рядками
  }),
  Object.freeze({
    id: 'air', side: 'left', code: 'ПС', accent: '#60a5fa', phone: false, losses: false, slot: 'air',
    description: 'База вильотів «Зведена», 3D-карта рельєфу, внесення зі звіту та 3D-довідник авіації.',
  }),
  Object.freeze({
    id: 'army', side: 'left', code: 'АА', accent: '#10b981', phone: false, losses: false, slot: 'army',
    description: 'Окремий контур Мі-8 / Мі-24 у зеленій темі, власна таблиця та 3D-карта.',
  }),
  Object.freeze({
    id: 'artillery', side: 'right', code: 'АРТВ', accent: '#f97316', phone: false, losses: false, slot: '',
    description: 'Облік боєприпасів на 17:00/24:00, заряди, ВгЗ / КББ та матриця калібрів.',
  }),
  Object.freeze({
    id: 'dshv', side: 'right', code: 'УДШВ', accent: '#f43f5e', phone: true, losses: true, slot: 'dshv',
    description: 'Втрати о/с та ОВТ противника, підрозділи, витрата БК та перевірка даних ДШВ.',
  }),
  Object.freeze({
    id: 'rocket', side: 'right', code: 'РВ', accent: '#fbbf24', phone: false, losses: false, slot: 'rocket',
    description: 'Ракетні удари, вогневі бригади (РУК / ГРВ), типи цілей та 3D-рельєф.',
  }),
  Object.freeze({
    id: 'custom', side: 'right', code: 'ВЛАСН', accent: '#2dd4bf', phone: false, losses: false, slot: '', hidden: true, reveal: true,
    description: 'Конструктор власних таблиць SQLite та «Мій дашборд» без прив’язки до XLSX.',
  }),
  Object.freeze({
    id: 'sso', side: 'right', code: 'ССО', accent: '#94a3b8', phone: false, losses: false, slot: '', soon: true, hidden: true,
    description: 'Контур у розробці.',
  }),
]);

/** Картки, які стартовий екран показує завжди (радар, «Колонки», ряд запуску КОМБАТа): без схованих. */
export const START_CARDS = Object.freeze(HUD_CARDS.filter(card => !card.hidden));

/** Сховані картки, які стартовий екран монтує, але показує лише за станом профілю (зараз лише ВЛАСН). */
export const REVEAL_CARDS = Object.freeze(HUD_CARDS.filter(card => card.hidden && card.reveal));

/**
 * Чи показувати ВЛАСН на стартовому екрані. Власник 07.12.2026: окремий «Власний модуль» не потрібен,
 * його замінить easyBASE. Доки таблиці не перенесено, профіль, у якому вони вже є, не має втратити
 * до них доступ; решта картки не бачить.
 * state.customKnown / state.customCount — результат list_dashboard_modules({ branch: 'custom' }) для
 * активного профілю; невідомо (браузер, до входу, помилка читання) — не показуємо.
 * othersShown — скільки інших карток стартового екрана зараз видно: якщо жодної (профіль обрав лише
 * «Власний модуль»), показуємо ВЛАСН, щоб екран не лишився порожнім.
 */
export function customCardShown(state = {}, othersShown = 1) {
  if (Number.isFinite(othersShown) && othersShown <= 0) return true;
  return Boolean(state?.customKnown) && Number(state?.customCount) > 0;
}

const BY_ID = new Map(HUD_CARDS.map(card => [card.id, card]));

export function hudCard(id) {
  return BY_ID.get(id) || null;
}

export function cardIdFromButton(button) {
  const branch = button?.dataset?.branch;
  if (branch) return branch;
  const controls = button?.getAttribute?.('aria-controls') || '';
  if (controls === 'pvk-tile') return 'pvk';
  if (controls === 'dshv-tile') return 'dshv';
  return '';
}

function uaCount(n, one, few, many) {
  const n10 = n % 10;
  const n100 = n % 100;
  const word = n10 === 1 && n100 !== 11 ? one
    : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? few
      : many;
  return `${n} ${word}`;
}

/**
 * Підпис картки лише з реального стану. `profileApi` — чи є EWProfiles у цьому вікні.
 * Артилерія слота не має. Власний модуль рахує модулі SQLite, якщо список вдалося прочитати.
 */
export function cardStatus(card, state = {}) {
  if (!card || card.soon) {
    return { label: 'У РОЗРОБЦІ', file: 'Модуль ще не відкривається', tone: 'locked', fill: 'na' };
  }
  if (card.id === 'artillery') {
    return { label: 'У МОДУЛІ', file: 'Окремого слота профілю немає', tone: 'module', fill: 'na' };
  }
  if (card.id === 'custom') {
    if (state.customKnown) {
      const n = Number(state.customCount) || 0;
      return {
        label: n ? 'ТАБЛИЦІ' : 'ПОРОЖНЬО',
        file: n ? uaCount(n, 'модуль SQLite', 'модулі SQLite', 'модулів SQLite') : 'Модулів SQLite ще немає',
        tone: n ? 'bound' : 'wait',
        fill: 'na',
      };
    }
    return { label: 'ТАБЛИЦІ', file: 'Таблиці SQLite в профілі застосунку', tone: 'module', fill: 'na' };
  }
  if (!state.profileApi) {
    return { label: 'ПРОФІЛЬ', file: 'Профілі доступні в застосунку', tone: 'wait', fill: 'empty' };
  }
  if (!state.profileOpen) {
    return { label: 'ПРОФІЛЬ', file: 'Профіль не обрано', tone: 'wait', fill: 'empty' };
  }
  if (!state.fileName) {
    return { label: 'ОЧІКУЄ ТАБЛИЦЮ', file: 'Таблицю не прив’язано', tone: 'wait', fill: 'empty' };
  }
  return { label: 'ПІДКЛЮЧЕНО', file: String(state.fileName), tone: 'bound', fill: 'full' };
}

export function bindLabel(fileName) {
  return fileName ? 'Замінити таблицю (.xlsx)' : 'Прив’язати таблицю (.xlsx)';
}

/** Рядки панелі захоплення. Порожній fileName не підміняється вигаданою назвою. */
export function lockLines(card, state = {}, losses = null) {
  if (!card) return [];
  if (card.id === 'artillery') {
    return [{ tone: 'wait', text: 'Основна таблиця: окремого слота профілю немає' }];
  }
  if (card.id === 'custom') {
    return [{ tone: cardStatus(card, state).tone === 'bound' ? 'ok' : 'wait', text: cardStatus(card, state).file }];
  }
  if (!card.slot) return [];
  const lines = [];
  if (!state.profileApi) lines.push({ tone: 'wait', text: 'Основна таблиця: профілі доступні в застосунку' });
  else if (!state.profileOpen) lines.push({ tone: 'wait', text: 'Основна таблиця: профіль не обрано' });
  else if (!state.fileName) lines.push({ tone: 'wait', text: 'Основна таблиця: НЕ ПРИВ’ЯЗАНО' });
  else lines.push({ tone: 'ok', text: `Основна таблиця: ${state.fileName}` });
  if (card.losses) {
    lines.push(losses?.fileName
      ? { tone: 'ok', text: `Наші втрати: ${losses.fileName}` }
      : { tone: 'wait', text: 'Наші втрати: не прив’язано (окремий слот)' });
  }
  return lines;
}

/** Азимут від центру радара до точки, градуси за годинниковою стрілкою від вертикалі вгору. */
export function azimuthDeg(from, to) {
  if (!from || !to) return 0;
  const deg = Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI + 90;
  return Math.round(((deg % 360) + 360) % 360);
}

/** Точка внутрішнього краю картки: правий край лівої колонки, лівий край правої. */
export function cardEdgePoint(rect, side) {
  const y = rect.top + rect.height / 2;
  return side === 'left' ? { x: rect.right, y } : { x: rect.left, y };
}

/** Підпис під радаром: лише що обрано, без декоративних «азимутів». */
export function readoutText(card) {
  if (!card) return 'ОБЕРІТЬ МОДУЛЬ';
  return `ОБРАНО: ${card.code}`;
}

/**
 * Нахил картки за курсором (паралакс) і точка світіння краю.
 * rect — рамка картки, x/y — курсор у тих самих координатах, max — найбільший кут, градуси.
 * Повертає кути rx/ry (бік під курсором піднімається до глядача: так його край не тікає з-під
 * курсора і наведення не мерехтить біля краю), зсув емблеми px/py (−1…1)
 * і положення світіння mx/my у відсотках. Курсор за межами картки обрізається до краю.
 */
export function cardTilt(rect, x, y, max = 5) {
  const w = Number(rect?.width) || 0;
  const h = Number(rect?.height) || 0;
  if (w <= 0 || h <= 0 || !Number.isFinite(x) || !Number.isFinite(y)) {
    return { rx: 0, ry: 0, px: 0, py: 0, mx: 50, my: 50 };
  }
  const clamp = v => Math.min(1, Math.max(0, v));
  const fx = clamp((x - rect.left) / w);
  const fy = clamp((y - rect.top) / h);
  const px = fx * 2 - 1;
  const py = fy * 2 - 1;
  const round = v => Math.round(v * 100) / 100 || 0;
  return {
    rx: round(py * max),
    ry: round(-px * max),
    px: round(px),
    py: round(py),
    mx: Math.round(fx * 100),
    my: Math.round(fy * 100),
  };
}
