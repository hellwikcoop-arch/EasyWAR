// Ролик біля кнопки КОМБАТ. Звук вимкнено, доки користувач сам його не ввімкне.
// Автозапуск зі звуком, якщо його блокує вебв’ю, відкочується до німого кадру з підписом.
import { moduleWindow } from '../air-bridge.js';
import {
  AVATAR_CLIPS, SORTIE_EVENT, createAvatarDirector, motionDisabled, personaFor,
} from './kombat-avatar-core.js';

const clipURL = file => new URL(`./assets/avatar/${file}`, import.meta.url).href;

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'text') node.textContent = value;
    else if (value === true) node.setAttribute(key, '');
    else if (value != null && value !== false) node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

function speakerIcon() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.7');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  path.setAttribute('d', 'M4 10v4h3l4 4V6L7 10H4z');
  svg.append(path);
  return svg;
}

export function createKombatAvatar({
  launcher,
  panel,
  director = createAvatarDirector({ now: () => Date.now() }),
  moduleDocument = branch => moduleWindow(branch)?.document ?? null,
} = {}) {
  if (!launcher || !panel) throw new TypeError('Потрібні кнопка й панель помічника');

  let soundOn = false;
  let playback = 0;
  let moduleObserved = null;

  const video = el('video', { playsinline: '', muted: '', 'aria-hidden': 'true' });
  video.muted = true;
  video.playsInline = true;
  video.disablePictureInPicture = true;
  const still = el('img', { class: 'ew-kombat-avatar-still', alt: '', hidden: true, draggable: 'false', decoding: 'async' });
  const caption = el('p', { class: 'ew-kombat-avatar-caption', hidden: true });
  const sound = el('button', { type: 'button', class: 'ew-kombat-avatar-sound', 'aria-pressed': 'false', 'aria-label': 'Увімкнути звук аватара' });
  sound.append(speakerIcon());
  const root = el('div', { class: 'ew-kombat-avatar', hidden: true, 'data-mode': 'off' }, video, still, caption, sound);

  const showBox = el('input', { type: 'checkbox', id: 'ew-kombat-avatar-show', checked: true });
  const soundBox = el('input', { type: 'checkbox', id: 'ew-kombat-avatar-sound' });
  const settings = el('div', { class: 'ew-kombat-avatar-setting' },
    el('label', {}, showBox, el('span', { text: 'Показувати відеоаватар' })),
    el('label', {}, soundBox, el('span', { text: 'Звук аватара' })),
    el('small', { text: 'Ролик над кнопкою КОМБАТ, лише на цьому пристрої. Звук вимкнено, доки ви самі його не ввімкнете: підпис репліки видно й без звуку. «Зменшити рух» і перемикач «Анімації» лишають нерухомий кадр. Показ і звук діють до виходу з профілю.' }));

  function readMotion() {
    let reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { reduced = false; }
    let moduleMotion = '';
    try { moduleMotion = moduleDocument(document.body.dataset.activeBranch)?.documentElement?.dataset?.motion || ''; } catch { moduleMotion = ''; }
    return motionDisabled({ reduced, rootMotion: document.documentElement.dataset.motion || '', moduleMotion });
  }

  function syncSoundButton() {
    sound.setAttribute('aria-pressed', String(soundOn));
    sound.setAttribute('aria-label', soundOn ? 'Вимкнути звук аватара' : 'Увімкнути звук аватара');
    sound.classList.toggle('is-on', soundOn);
  }

  function apply(state) {
    const token = ++playback;
    root.dataset.mode = state.mode;
    root.dataset.persona = state.persona;
    root.dataset.clip = state.clip || '';
    if (!state.visible || !state.clip) {
      root.hidden = true;
      video.pause();
      caption.hidden = true;
      return;
    }
    root.hidden = false;
    const meta = AVATAR_CLIPS[state.clip];
    const poster = clipURL(meta.poster);
    caption.hidden = !state.caption;
    caption.textContent = state.caption || '';
    if (state.still) {
      video.pause();
      video.hidden = true;
      still.hidden = false;
      if (still.getAttribute('src') !== poster) still.src = poster;
      return;
    }
    still.hidden = true;
    video.hidden = false;
    video.poster = poster;
    video.loop = state.loop;
    const url = clipURL(meta.file);
    const same = video.dataset.clip === state.clip && video.getAttribute('src') && !video.paused && state.loop;
    video.dataset.clip = state.clip;
    if (same) return;
    // Німий старт: автозапуск зі звуком вебв’ю часто блокує. Звук — лише після жесту користувача.
    video.muted = true;
    video.src = url;
    const started = video.play();
    if (started && typeof started.then === 'function') {
      started.then(() => {
        if (token !== playback || !soundOn || !state.audio) return;
        video.muted = false;
        const audible = video.play();
        if (audible && typeof audible.catch === 'function') audible.catch(() => { video.muted = true; });
      }).catch(() => { if (token === playback) video.muted = true; });
    }
  }

  function render() { apply(director.snapshot()); }

  video.addEventListener('ended', () => { apply(director.onLineEnded()); });
  video.addEventListener('error', () => { if (director.snapshot().mode === 'line') apply(director.onLineEnded()); });

  function setSound(on) {
    soundOn = Boolean(on);
    soundBox.checked = soundOn;
    syncSoundButton();
    if (!soundOn) { video.muted = true; return; }
    const state = director.snapshot();
    if (!state.audio) return;
    video.muted = false;
    const started = video.play();
    if (started && typeof started.catch === 'function') started.catch(() => { video.muted = true; });
  }

  sound.addEventListener('click', event => { event.stopPropagation(); setSound(!soundOn); });
  soundBox.addEventListener('change', () => setSound(soundBox.checked));
  showBox.addEventListener('change', () => { director.setHidden(!showBox.checked); render(); });

  const moduleObserver = new MutationObserver(() => { director.setMotionOff(readMotion()); render(); });
  function watchModule() {
    let doc = null;
    try { doc = moduleDocument(document.body.dataset.activeBranch); } catch { doc = null; }
    const target = doc?.documentElement || null;
    if (target === moduleObserved) return;
    moduleObserver.disconnect();
    moduleObserved = target;
    if (target) moduleObserver.observe(target, { attributes: true, attributeFilter: ['data-motion'] });
  }

  function syncContext() {
    const branch = document.body.dataset.activeBranch || '';
    let reference = false;
    try {
      const view = branch ? moduleDocument(branch)?.querySelector('#view-ref') : null;
      reference = Boolean(view && !view.hidden && view.getClientRects().length);
    } catch { reference = false; }
    const before = director.snapshot();
    watchModule();
    director.setPersona(personaFor(branch, reference));
    director.setMotionOff(readMotion());
    const after = director.snapshot();
    if (before.mode !== after.mode || before.clip !== after.clip || before.visible !== after.visible || before.persona !== after.persona) render();
  }

  const onLauncher = () => { director.setAssistant(!launcher.hidden); render(); };
  const onPanel = () => { director.setPanelOpen(!panel.hidden); render(); };
  const launcherObserver = new MutationObserver(onLauncher);
  const panelObserver = new MutationObserver(onPanel);
  launcherObserver.observe(launcher, { attributes: true, attributeFilter: ['hidden'] });
  panelObserver.observe(panel, { attributes: true, attributeFilter: ['hidden'] });
  const rootObserver = new MutationObserver(() => { director.setMotionOff(readMotion()); render(); });
  rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });

  let mediaQuery = null;
  const onPreference = () => { director.setMotionOff(readMotion()); render(); };
  try {
    mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    mediaQuery.addEventListener?.('change', onPreference);
  } catch { mediaQuery = null; }

  const onSortie = event => { const next = director.onSortie(event?.detail); if (next) render(); };
  window.addEventListener(SORTIE_EVENT, onSortie);
  const timer = setInterval(() => { const next = director.tick(Date.now()); if (next) render(); }, 1000);

  director.setMotionOff(readMotion());
  director.setPanelOpen(!panel.hidden);
  director.setAssistant(!launcher.hidden);
  render();

  function reset() {
    soundOn = false;
    soundBox.checked = false;
    showBox.checked = true;
    syncSoundButton();
    director.reset();
    director.setMotionOff(readMotion());
    render();
  }

  function dispose() {
    clearInterval(timer);
    launcherObserver.disconnect();
    panelObserver.disconnect();
    rootObserver.disconnect();
    moduleObserver.disconnect();
    mediaQuery?.removeEventListener?.('change', onPreference);
    window.removeEventListener(SORTIE_EVENT, onSortie);
    video.pause();
    root.remove();
  }

  return { root, settings, syncContext, reset, dispose };
}
