// Заставка easyWAR після запуску: відео (5,3 с, без звуку) → плитки родів військ →
// смужка завантаження «канал зв'язку» → плавний перехід на стартовий екран.
// Усе локально: жодних запитів назовні, відео лежить поруч із застосунком.
// Логіка таймінгів — у startup-splash-core.js (є тести), тут лише DOM.
import {
  SPLASH,
  SPLASH_SLOGAN,
  SPLASH_TILES,
  consumeSplashSkip,
  litTicks,
  progressValue,
  shouldRunSplash,
  splashClockMs,
  splashFinished,
  uplinkPercent,
  uplinkPhase,
  videoZoom,
  visibleTileCount,
} from './startup-splash-core.js';

const VIDEO_URL = new URL('./splash/easywar-intro.mp4', import.meta.url).href;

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
  let endedAt = 0;
  let blobUrl = '';

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Заставка easyWAR');

  const video = el('video', 'ew-splash__video');
  video.muted = true;
  video.defaultMuted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.disablePictureInPicture = true;
  video.tabIndex = -1;
  video.setAttribute('aria-hidden', 'true');

  // Сцена збігається з видимою частиною відео (cover/contain) і масштабується разом із ним.
  // Табличка накриває слоган, вшитий у відео, і несе новий текст.
  const slogan = el('span', 'ew-splash__slogan', SPLASH_SLOGAN);
  const plate = el('div', 'ew-splash__plate');
  plate.append(slogan);
  const stage = el('div', 'ew-splash__stage');
  stage.append(plate);

  const tileEls = SPLASH_TILES.map(tile => el('div', 'ew-splash__tile', tile.label));
  const tiles = el('div', 'ew-splash__tiles');
  tiles.setAttribute('aria-hidden', 'true');
  tiles.append(...tileEls);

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
  hud.append(tiles, loader);

  const skip = el('button', 'ew-splash__skip');
  skip.type = 'button';
  skip.append('Пропустити ', el('kbd', '', 'Esc'));

  const logo = el('img', 'ew-splash__logo');
  logo.src = new URL('./brand-art/easywar-logo.webp', import.meta.url).href;
  logo.alt = 'easyWAR — Обери свій рід військ';
  logo.draggable = false;
  root.append(logo, video, stage, hud, skip);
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
    clearTimeout(startTimer);
    document.removeEventListener('keydown', onKey, true);
    try { video.pause(); } catch (e) { /* відео вже зупинене */ }
    // Поки стоїть екран входу, його власний код тримає сторінку недоступною.
    if (launcher && !document.documentElement.classList.contains('ew-locked')) launcher.inert = false;
    const done = () => {
      root.remove();
      video.removeAttribute('src');
      try { video.load(); } catch (e) { /* елемент уже знято */ }
      if (blobUrl) URL.revokeObjectURL(blobUrl);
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

  function tick(now) {
    if (finished) return;
    if (!endedAt && video.ended) endedAt = now;
    const clock = splashClockMs({
      videoTimeSec: video.currentTime,
      videoEnded: Boolean(endedAt),
      msSinceEnd: endedAt ? now - endedAt : 0,
    });
    stage.style.transform = `scale(${videoZoom(clock).toFixed(4)})`;
    plate.classList.toggle('is-in', clock >= SPLASH.plateInMs);
    slogan.classList.toggle('is-in', clock >= SPLASH.sloganInMs);
    const shown = visibleTileCount(clock, tileEls.length);
    tileEls.forEach((tile, index) => tile.classList.toggle('is-in', index < shown));
    const loadingElapsed = clock - SPLASH.videoMs;
    if (loadingElapsed > -400) loader.classList.add('is-in');
    // Страховка: якщо подія load чомусь не прийшла, смужка не висить вічно.
    if (loadingElapsed > SPLASH.progressMinMs + 4000) ready = true;
    const progress = progressValue(loadingElapsed, ready);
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
    if (splashFinished(loadingElapsed, ready)) {
      finish();
      return;
    }
    rafId = requestAnimationFrame(tick);
  }

  // Якщо відео не можна показати, заставка зникає одразу й не затримує запуск.
  const startTimer = setTimeout(() => finish(true), SPLASH.startTimeoutMs);
  video.addEventListener('playing', () => {
    clearTimeout(startTimer);
    root.classList.add('is-playing');
    rafId = requestAnimationFrame(tick);
  }, { once: true });
  video.addEventListener('error', () => finish(true));

  // Відео береться як blob: WKWebView на macOS може не грати медіа зі схеми tauri://
  // без підтримки Range-запитів. Файл невеликий (≈0,5 МБ), читається локально.
  async function attachVideo() {
    try {
      const response = await fetch(VIDEO_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      blobUrl = URL.createObjectURL(await response.blob());
      video.src = blobUrl;
    } catch (e) {
      video.src = VIDEO_URL;
    }
    await video.play();
  }
  attachVideo().catch(() => finish(true));
})();
