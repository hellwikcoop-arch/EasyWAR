// Чиста логіка заставки easyWAR: таймінги, склад модулів, прогрес завантаження.
// Без DOM, щоб її можна було перевірити в node --test. Інтерфейс — у startup-splash.js.
import { HUD_CARDS, START_CARDS } from './launcher-hud-core.js';
import { columnNumber, readStartView } from './launcher-columns-core.js';

// Мілісекунди від старту заставки, вигляд «Радар». Інтро збирає той самий кадр, що й стартовий екран:
// кільця радара → монограма EW → напис easyWAR → «Обери свій рід військ» → модулі стартового
// екрана по своїх колонках → слоган. Далі смужка завантаження і плавний перехід на стартовий екран.
export const SPLASH = Object.freeze({
  introMs: 4600,
  ringInMs: 150,
  markInMs: 700,
  wordInMs: 1350,
  subtitleInMs: 1750,
  sweepInMs: 1500,
  tilesStartMs: 2150,
  tileStaggerMs: 170,
  sloganInMs: 3750,
  progressMinMs: 1300,
  holdMs: 250,
  fadeOutMs: 550,
});

// Назви модулів — ті самі, що на картках стартового екрана (index.html, <h3>).
const LABELS = Object.freeze({
  pvk: 'Повітряне командування',
  air: 'Повітряні Сили',
  army: 'Армійська Авіація',
  artillery: 'Артилерія',
  dshv: 'Командування ДШВ',
  rocket: 'Ракетні Війська',
  custom: 'Власний модуль',
  sso: 'Сили спеціальних операцій',
});

// Модулі стартового екрана (START_CARDS: без схованих ССО й ВЛАСН) з тим самим кодом, кольором і
// колонкою, що в лаунчері. У «Радарі» поява йде рядками навхрест (лівий, правий, лівий…), щоб кадр
// наповнювався рівно. Лише підписи, без посилань: заставка не є навігацією.
const tileOf = card => Object.freeze({
  id: card.id,
  code: card.code,
  side: card.side,
  accent: card.accent,
  soon: Boolean(card.soon),
  label: LABELS[card.id] || card.code,
  number: columnNumber(HUD_CARDS, card.id),
});

export const SPLASH_TILES = Object.freeze((() => {
  const left = START_CARDS.filter(card => card.side === 'left');
  const right = START_CARDS.filter(card => card.side === 'right');
  const order = [];
  for (let row = 0; row < Math.max(left.length, right.length); row += 1) {
    if (left[row]) order.push(left[row]);
    if (right[row]) order.push(right[row]);
  }
  return order.map(tileOf);
})());

// «Колонки»: ті самі модулі зліва направо в порядку лаунчера, з номером колонки (01…06).
export const SPLASH_COLUMN_TILES = Object.freeze(START_CARDS.map(tileOf));

/**
 * Вигляд стартового екрана, під який грає інтро: той, що збережено в лаунчері («Радар» за замовчуванням).
 * Лише читає вибір лаунчера; заставка нічого не зберігає.
 */
export function splashView(storage = defaultStorage()) {
  return readStartView(storage);
}

function defaultStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

// Таймінги інтро для «Колонок»: логотип по центру → панель → колонки по черзі зліва направо
// (фото проявляється знизу вгору) → слоган. Смужка завантаження — з того самого моменту, що й у «Радарі».
export const SPLASH_COLUMNS = Object.freeze({
  introMs: 4600,
  ringInMs: 0,
  markInMs: 300,
  wordInMs: 850,
  subtitleInMs: 1200,
  sweepInMs: 0,
  brandOutMs: 1950,
  panelInMs: 1850,
  tilesStartMs: 2100,
  tileStaggerMs: 170,
  sloganInMs: 3500,
  progressMinMs: 1300,
  holdMs: 250,
  fadeOutMs: 550,
});

// Слоган під логотипом. Змінити текст можна тут, більше ніде.
export const SPLASH_SLOGAN = 'Аналітика, Контроль, Ефективність';

export function tileDelayMs(index, plan = SPLASH) {
  return plan.tilesStartMs + Math.max(0, index) * plan.tileStaggerMs;
}

// Скільки модулів уже має бути видно в момент clockMs.
export function visibleTileCount(clockMs, count = SPLASH_TILES.length, plan = SPLASH) {
  let shown = 0;
  for (let i = 0; i < count; i += 1) if (clockMs >= tileDelayMs(i, plan)) shown = i + 1;
  return shown;
}

// Які частини сцени вже показано в момент clockMs (класи is-in вмикає startup-splash.js).
export function introStage(clockMs, plan = SPLASH, count = SPLASH_TILES.length) {
  return {
    ring: clockMs >= plan.ringInMs,
    mark: clockMs >= plan.markInMs,
    word: clockMs >= plan.wordInMs,
    subtitle: clockMs >= plan.subtitleInMs,
    sweep: clockMs >= plan.sweepInMs,
    slogan: clockMs >= plan.sloganInMs,
    brandOut: plan.brandOutMs !== undefined && clockMs >= plan.brandOutMs,
    panel: plan.panelInMs !== undefined && clockMs >= plan.panelInMs,
    tiles: visibleTileCount(clockMs, count, plan),
  };
}

// Заставка потрібна, якщо користувач не просив менше руху.
export function shouldRunSplash({ reducedMotion = false } = {}) {
  return !reducedMotion;
}

// Частка заповнення смужки 0..1. До готовності лаунчера не доходить до кінця,
// тож смужка не обіцяє більше, ніж є насправді.
export function progressValue(loadingElapsedMs, ready, plan = SPLASH) {
  const base = Math.min(1, Math.max(0, loadingElapsedMs) / plan.progressMinMs);
  return ready ? base : Math.min(base, 0.9);
}

export function splashFinished(loadingElapsedMs, ready, plan = SPLASH) {
  return Boolean(ready) && loadingElapsedMs >= plan.progressMinMs + plan.holdMs;
}

// Годинник заставки: мілісекунди від першого кадру, не менше нуля.
export function splashClockMs(elapsedMs) {
  return Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
}

// Після виходу з профілю вікно перезавантажується, щоб екран входу відкрився на чистому стані.
// Заставка в цьому випадку вдруге не грає: прапорець живе лише до першого читання.
export const SPLASH_SKIP_KEY = 'ew-skip-splash';

export function requestSplashSkip(storage = globalThis.sessionStorage) {
  try { storage.setItem(SPLASH_SKIP_KEY, '1'); } catch { /* сховища немає: заставка зіграє знову */ }
}

export function consumeSplashSkip(storage = globalThis.sessionStorage) {
  try {
    const skip = storage.getItem(SPLASH_SKIP_KEY) === '1';
    if (skip) storage.removeItem(SPLASH_SKIP_KEY);
    return skip;
  } catch {
    return false;
  }
}

// «Канал зв'язку» (uplink) у смужці завантаження: кроки беруться лише з реальних подій
// сторінки, без вигаданої телеметрії. Порядок: сторінка → шрифти → відкриття стартового
// екрана (усе завантажено, смужка добігає мінімальний час) → готово (смужка на 100%).
export const UPLINK_PHASES = Object.freeze([
  Object.freeze({ id: 'page', label: 'Завантаження інтерфейсу' }),
  Object.freeze({ id: 'fonts', label: 'Підготовка шрифтів' }),
  Object.freeze({ id: 'launch', label: 'Відкриття стартового екрана' }),
  Object.freeze({ id: 'ready', label: 'Готово' }),
]);

export function uplinkPhase({ pageLoaded = false, fontsReady = false, done = false } = {}) {
  if (done) return UPLINK_PHASES[3];
  if (!pageLoaded) return UPLINK_PHASES[0];
  if (!fontsReady) return UPLINK_PHASES[1];
  return UPLINK_PHASES[2];
}

// Ступінчастий прогрес: скільки з `count` поділок уже світиться при частці 0..1.
// Остання поділка загоряється лише на повних 100%.
export function litTicks(progress, count = 24) {
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  if (p >= 1) return count;
  return Math.min(count - 1, Math.floor(p * count));
}

// Відсоток для цифрового табло: три знаки, як на приладі («047»).
export function uplinkPercent(progress) {
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  return String(Math.round(p * 100)).padStart(3, '0');
}
