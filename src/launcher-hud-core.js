// Чиста логіка радіально-орбітального HUD лаунчера: склад карток, підписи стану
// таблиці і азимут променя. Без DOM і без вигаданих чисел.

export const HUD_CARDS = Object.freeze([
  Object.freeze({
    id: 'pvk', side: 'left', code: 'ПВК', accent: '#38bdf8', phone: true, losses: true, slot: 'pvk',
    description: 'Дашборд ПВК, аркуші АА / ПС / Об’єкти, журнал «Таблиця 1» та експорт для телефона.',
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
    id: 'artillery', side: 'left', code: 'АРТВ', accent: '#f97316', phone: false, losses: false, slot: '',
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
    id: 'custom', side: 'right', code: 'CUSTOM', accent: '#2dd4bf', phone: false, losses: false, slot: '',
    description: 'Конструктор власних таблиць SQLite та «Мій дашборд» без прив’язки до XLSX.',
  }),
  Object.freeze({
    id: 'sso', side: 'right', code: 'ССО', accent: '#94a3b8', phone: false, losses: false, slot: '', soon: true,
    description: 'Контур у розробці.',
  }),
]);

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
        label: n ? 'SQLITE' : 'ПОРОЖНЬО',
        file: n ? uaCount(n, 'модуль SQLite', 'модулі SQLite', 'модулів SQLite') : 'Модулів SQLite ще немає',
        tone: n ? 'bound' : 'wait',
        fill: 'na',
      };
    }
    return { label: 'SQLITE', file: 'Таблиці SQLite в профілі застосунку', tone: 'module', fill: 'na' };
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

export function readoutText(card, azimuth) {
  const az = String(Math.round(azimuth) || 0).padStart(3, '0');
  if (!card) return `СКАНУВАННЯ СЕКТОРІВ · AZM ${az}°`;
  return `ЗАХОПЛЕННЯ: ${card.code} · AZM ${az}°`;
}
