// Заставка easyWAR після запуску: інтро збирає кадр стартового екрана «Колонки». Логотип по центру,
// потім панель і колонки родів військ зліва направо з тими самими фото, номерами й скороченнями,
// рівно там, де їх намалює лаунчер. Далі смужка завантаження «канал зв'язку» і плавний перехід на
// стартовий екран, що стоїть під нею в тій самій компоновці.
// Усе локально: жодних запитів назовні, лише зображення поруч із застосунком.
// Логіка таймінгів — у startup-splash-core.js (є тести), тут лише DOM.
import {
  SPLASH,
  SPLASH_COLUMN_TILES,
  SPLASH_SLOGAN,
  consumeSplashSkip,
  introStage,
  litTicks,
  progressValue,
  shouldRunSplash,
  splashClockMs,
  splashFinished,
  uplinkPercent,
  uplinkPhase,
} from './startup-splash-core.js';

// Знак EW — той самий файл, що на стартовому екрані (launcher-hud.js).
const EW_MARK_SRC = new URL('./brand-art/easywar-ew.svg', import.meta.url).href;
// Фото колонок — ті самі, що на стартовому екрані «Колонки» (launcher-columns.js).
const PHOTO_SRC = {
  pvk: new URL('./brand-art/columns/pvk.webp', import.meta.url).href,
  air: new URL('./brand-art/columns/air.webp', import.meta.url).href,
  army: new URL('./brand-art/columns/army.webp', import.meta.url).href,
  artillery: new URL('./brand-art/columns/artillery.webp', import.meta.url).href,
  dshv: new URL('./brand-art/columns/dshv.webp', import.meta.url).href,
  rocket: new URL('./brand-art/columns/rocket.webp', import.meta.url).href,
  custom: new URL('./brand-art/columns/custom.webp', import.meta.url).href,
  sso: new URL('./brand-art/columns/sso.webp', import.meta.url).href,
};

(function startSplash() {
  const root = document.getElementById('ew-splash');
  if (!root) return;
  const launcher = document.getElementById('view-start');
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!shouldRunSplash({ reducedMotion: reduced }) || consumeSplashSkip()) {
    root.remove();
    return;
  }

  let finished = false;
  let ready = false;
  let rafId = 0;
  let startedAt = 0;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const picture = (className, src) => {
    const img = el('img', className);
    img.src = src;
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.setAttribute('aria-hidden', 'true');
    return img;
  };

  const plan = SPLASH;

  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Заставка easyWAR');

  // Центр: логотип EW, напис easyWAR і «Обери свій рід військ».
  const mark = picture('ew-intro__mark', EW_MARK_SRC);
  const word = el('b', 'ew-intro__word');
  word.append(el('span', 'ew-intro__word-easy', 'easy'), el('strong', 'ew-intro__word-war', 'WAR'));
  const subtitle = el('span', 'ew-intro__subtitle', 'Обери свій рід військ');
  const core = el('div', 'ew-intro__core');
  core.append(mark, word, subtitle);

  const slogan = el('p', 'ew-intro__slogan', SPLASH_SLOGAN);
  const intro = el('div', 'ew-intro ew-intro--columns');
  root.classList.add('is-columns');

  // Панель і колонки — ті, що лаунчер реально показує під заставкою (вимкнені в профілі не
  // показуються), у тому самому прямокутнику. Якщо лаунчер ще не готовий — шість постійних колонок
  // у типовому місці.
  const shownIds = [...document.querySelectorAll('#view-start .ew-cols .ew-col:not([hidden])')].map(col => col.dataset.col);
  const columnTiles = shownIds.length
    ? shownIds.map(id => SPLASH_COLUMN_TILES.find(tile => tile.id === id) || null).filter(Boolean)
    : SPLASH_COLUMN_TILES;
  const panel = el('div', 'ew-intro__panel');
  panel.setAttribute('aria-hidden', 'true');
  const colEls = columnTiles.map(tile => {
    const col = el('div', 'ew-intro__colx');
    col.dataset.col = tile.id;
    col.style.setProperty('--accent', tile.accent);
    const art = el('span', 'ew-intro__colx-art');
    art.style.backgroundImage = `url("${PHOTO_SRC[tile.id] || ''}")`;
    const head = el('span', 'ew-intro__colx-head');
    head.append(
      el('span', 'ew-intro__colx-index', tile.number),
      el('span', 'ew-intro__colx-code', tile.code),
      el('span', 'ew-intro__colx-name', tile.label),
    );
    col.append(art, head);
    return col;
  });
  panel.append(...colEls);
  const placePanel = () => {
    const strip = document.querySelector('#view-start .ew-cols');
    const rect = strip && !strip.hidden ? strip.getBoundingClientRect() : null;
    if (!rect || rect.width < 200 || rect.height < 200) return;
    Object.assign(panel.style, {
      left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
      right: 'auto', bottom: 'auto',
    });
    panel.style.setProperty('--h', `${rect.height}px`);
    // Слоган — усередині панелі над нижнім краєм, де фото розчиняються в тло: не на рамці й не на смужці.
    Object.assign(slogan.style, { top: `${rect.bottom - 34}px`, bottom: 'auto' });
  };

  const brand = el('div', 'ew-intro__brand');
  brand.append(core);
  intro.append(el('div', 'ew-intro__grid'), panel, brand, slogan);
  placePanel();
  window.addEventListener('resize', placePanel);

  // Смужка завантаження у стилі «каналу зв'язку»: кутові мітки, бокові рейки, ступінчасті
  // поділки, цифрове табло, розгортка й зерно. Кроки й відсоток беруться з реальних подій.
  const fill = el('div', 'ew-splash__fill');
  const bar = el('div', 'ew-splash__bar');
  bar.append(fill);
  const phaseText = el('span', 'ew-splash__loading-text', 'Завантаження інтерфейсу');
  phaseText.setAttribute('aria-live', 'polite');
  const pct = el('span', 'ew-uplink__pct', '000');
  pct.setAttribute('aria-hidden', 'true');
  const head = el('div', 'ew-uplink__head');
  head.append(phaseText, pct);
  const ticks = el('div', 'ew-uplink__ticks');
  ticks.setAttribute('aria-hidden', 'true');
  const tickEls = Array.from({ length: 24 }, () => el('i', 'ew-uplink__tick'));
  ticks.append(...tickEls);
  const body = el('div', 'ew-uplink__body');
  body.append(head, ticks, bar);
  const rail = side => {
    const node = el('div', `ew-uplink__rail ew-uplink__rail--${side}`);
    node.setAttribute('aria-hidden', 'true');
    node.append(el('i'), el('i'), el('i'));
    return node;
  };
  const fx = el('div', 'ew-uplink__fx');
  fx.setAttribute('aria-hidden', 'true');
  const loader = el('div', 'ew-splash__loader ew-uplink');
  loader.append(rail('left'), body, rail('right'), fx);

  const hud = el('div', 'ew-splash__hud');
  hud.append(loader);

  const skip = el('button', 'ew-splash__skip');
  skip.type = 'button';
  skip.append('Пропустити ', el('kbd', '', 'Esc'));

  root.append(intro, hud, skip);
  if (launcher) launcher.inert = true;
  skip.focus({ preventScroll: true });

  // Лаунчер готовий, коли сторінка й шрифти завантажені. Смужка не доходить до кінця раніше.
  let pageLoaded = document.readyState === 'complete';
  let fontsLoaded = false;
  const markReady = () => { ready = true; };
  const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready.catch(() => {}) : Promise.resolve();
  fontsReady.then(() => { fontsLoaded = true; });
  if (pageLoaded) fontsReady.then(markReady);
  else window.addEventListener('load', () => { pageLoaded = true; fontsReady.then(markReady); }, { once: true });
  let shownPhase = '';
  let shownTicks = -1;

  function finish(immediate) {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(rafId);
    document.removeEventListener('keydown', onKey, true);
    // Поки стоїть екран входу, його власний код тримає сторінку недоступною.
    if (launcher && !document.documentElement.classList.contains('ew-locked')) launcher.inert = false;
    const done = () => {
      root.remove();
      window.removeEventListener('resize', placePanel);
      window.dispatchEvent(new CustomEvent('ew:splash-end'));
    };
    if (immediate) {
      done();
      return;
    }
    root.classList.add('is-leaving');
    setTimeout(done, SPLASH.fadeOutMs + 30);
  }

  function onKey(event) {
    if (event.key === 'Tab') {
      event.preventDefault();
      skip.focus({ preventScroll: true });
      return;
    }
    if (event.key === 'Escape' || event.key === ' ' || event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      finish();
    }
  }
  document.addEventListener('keydown', onKey, true);
  root.addEventListener('click', () => finish());

  const parts = [['mark', mark], ['word', word], ['subtitle', subtitle], ['slogan', slogan], ['panel', panel]];
  let placedAt = 0;

  function tick(now) {
    if (finished) return;
    if (!startedAt) startedAt = now;
    const clock = splashClockMs(now - startedAt);
    const stage = introStage(clock, plan, colEls.length);
    for (const [key, node] of parts) node.classList.toggle('is-in', stage[key]);
    brand.classList.toggle('is-out', stage.brandOut);
    // Лаунчер може домалюватися пізніше за заставку: прямокутник панелі уточнюється раз на 300 мс.
    if (now - placedAt > 300) { placedAt = now; placePanel(); }
    colEls.forEach((node, index) => node.classList.toggle('is-in', index < stage.tiles));
    const loadingElapsed = clock - plan.introMs;
    if (loadingElapsed > -400) loader.classList.add('is-in');
    // Страховка: якщо подія load чомусь не прийшла, смужка не висить вічно.
    if (loadingElapsed > plan.progressMinMs + 4000) ready = true;
    const progress = progressValue(loadingElapsed, ready, plan);
    fill.style.transform = `scaleX(${progress})`;
    const phase = uplinkPhase({ pageLoaded, fontsReady: fontsLoaded, done: ready && progress >= 1 });
    if (phase.id !== shownPhase) {
      shownPhase = phase.id;
      phaseText.textContent = phase.label;
      loader.dataset.phase = phase.id;
    }
    const lit = litTicks(progress, tickEls.length);
    if (lit !== shownTicks) {
      shownTicks = lit;
      tickEls.forEach((tick, index) => tick.classList.toggle('is-lit', index < lit));
      pct.textContent = uplinkPercent(lit / tickEls.length);
    }
    if (splashFinished(loadingElapsed, ready, plan)) {
      finish();
      return;
    }
    rafId = requestAnimationFrame(tick);
  }

  root.classList.add('is-playing');
  rafId = requestAnimationFrame(tick);
})();
