// Локальна довідка за запитом. Не читає і не змінює дані модуля.
import { assertExportClean, detectModule, loadState, STORAGE_KEY, withoutDemo } from './onboarding-core.js';

const PREFIX = 'easywar.help.intro.v1:';
const LABELS = {
  launcher: 'Початок роботи', workspace: 'Робоче середовище', custom: 'Мій дашборд',
  guides: 'Довідники', hangar: 'Ангар', garage: 'Гараж', viewer: 'Перегляд',
};
const STEPS = {
  launcher: [
    ['Розділи', 'Виберіть смугу роду військ: клік розгортає її, а «Відкрити дашборд» запускає модуль. Кнопка повернення відкриває цей екран знову.'],
    ['Робоче середовище', 'Тут відкриваються редактори й бібліотека локальних документів.'],
    ['Довідка', 'Кругла кнопка «?» відкриває пояснення поточного екрана.'],
  ],
  workspace: [
    ['Розділи', 'Виберіть потрібний інструмент у списку.'],
    ['Бібліотека й файли', 'Вкладки розділяють бібліотеку застосунку та файли пристрою.'],
    ['Назад', 'Кнопка «На стартову» повертає на головний екран.'],
  ],
  custom: [
    ['Каталог', 'Відкрийте каталог, щоб переглянути шаблони й вибрати модуль.', '.ewmc-open'],
    ['Плитки', 'Плитка показує кількість записів за всі дати. Натисніть її, щоб відкрити таблицю.', '.cm-tile'],
    ['Детальний вигляд', 'Тут можна побачити діаграми та налаштувати період і розкладку.', '[data-action=toggle-custom-view]'],
  ],
  gallery: [
    ['Вкладки', 'Перемикайте розділи галереї кнопками у верхньому ряду.'],
    ['Закрити', 'Кнопка «Закрити» закриває галерею й повертає до попереднього екрана.'],
  ],
  general: [
    ['Навігація', 'Назва екрана та вкладки вказують, у якому розділі ви перебуваєте.'],
    ['Повернення', 'Кнопка зі стрілкою повертає до вибору розділу.'],
  ],
};

const CSS = `
.ew-help-rail{display:flex;justify-content:flex-end;padding:4px 12px}
.appbar>.ew-help-trigger{margin-inline-start:auto}.hx-mode .ew-help-trigger{flex:0 0 36px;width:36px;height:36px;padding:0;border-radius:50%}
.ew-help-trigger{display:inline-grid;place-items:center;box-sizing:border-box;flex:0 0 36px;width:36px;height:36px;min-width:36px;min-height:36px;padding:0;border:1px solid #b69c54;border-radius:50%;background:#14202a;color:#fff5d9;font:700 19px/1 system-ui;cursor:pointer;align-self:center}
.ew-help-trigger[hidden]{display:none}
.ew-help-highlight{outline:3px solid #f2c230!important;outline-offset:3px}
.ew-help-trigger:focus-visible,.ew-help-dialog button:focus-visible{outline:2px solid #f2c230;outline-offset:3px}
.ew-help-dialog{box-sizing:border-box;position:fixed;inset:0 0 0 auto;margin:0;width:min(390px,100%);max-width:100%;height:100%;max-height:100%;padding:24px;overflow:auto;border:1px solid #403d33;border-radius:16px 0 0 16px;background:#14202a;color:#edf2fa;font:15px/1.55 system-ui}
.ew-help-dialog::backdrop{background:#080e1680}
.ew-help-dialog h2{font:700 22px/1.3 system-ui}
.ew-help-dialog h3{font:650 18px/1.3 system-ui}
.ew-help-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.ew-help-dialog button{border:1px solid #8293a8;border-radius:8px;padding:8px 12px;background:#263747;color:#f6f9ff;font:inherit;cursor:pointer}
.ew-help-dialog button:disabled{opacity:.5;cursor:default}
`;

export function introductionKey(profileId, native) {
  if (typeof profileId === 'string' && profileId.length) return PREFIX + encodeURIComponent(profileId);
  return native ? null : PREFIX + 'browser';
}

export function shouldOfferIntroduction({ moduleId, key, seen, blocked, legacyDismissed }) {
  return moduleId === 'launcher' && Boolean(key) && !seen && !blocked && !legacyDismissed;
}

function el(tag, text, attrs = {}) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  for (const [name, value] of Object.entries(attrs)) n.setAttribute(name, value);
  return n;
}

export function mountOnboarding(options = {}) {
  if (window.__EW_ONBOARDING_MOUNTED) return window.EW_ONBOARDING;
  const moduleId = options.module || detectModule(location.pathname, location.search, document.documentElement.dataset.ewModule || '');
  if (!moduleId) return null;

  const storage = (() => { try { return window.localStorage; } catch { return null; } })();
  const legacy = () => loadState(storage);
  // 2.3.1 не повертає прапорець із пізнішого #277 у normalizeState.
  const legacyDismissed = () => {
    try { return JSON.parse(storage?.getItem(STORAGE_KEY) || 'null')?.dismissed === true; }
    catch { return false; }
  };
  const native = location.protocol === 'tauri:' || Boolean(window.__TAURI_INTERNALS__) ||
    location.hostname === 'tauri.localhost';
  const answered = new Set();
  let profileId = null;
  let profileRevision = 0;
  let focusTarget = null;
  let mode = null;
  let step = 0;

  const style = el('style', CSS);
  document.head.append(style);
  const trigger = el('button', '?', { type: 'button', class: 'ew-help-trigger',
    'aria-label': 'Довідка', title: 'Довідка', 'aria-haspopup': 'dialog',
    'aria-controls': 'ew-help-dialog', 'aria-expanded': 'false' });
  const slot = document.querySelector('.ew-start-tools') || document.querySelector('.appbar-right') ||
    document.querySelector('.appbar, .ws-topbar-home, .hx-mode, header');
  if (slot) slot.append(trigger);
  else {
    const rail = el('div', '', { class: 'ew-help-rail' });
    rail.append(trigger);
    document.body.prepend(rail);
  }

  const dialog = el('dialog', '', { id: 'ew-help-dialog', class: 'ew-help-dialog', 'aria-labelledby': 'ew-help-title' });
  document.body.append(dialog);
  function button(text, handler, disabled = false) {
    const control = el('button', text, { type: 'button' });
    control.disabled = disabled;
    control.addEventListener('click', handler);
    return control;
  }
  const keyOf = () => introductionKey(profileId, native);
  function remember(key) {
    if (!key) return;
    answered.add(key);
    try { storage?.setItem(key, '1'); } catch { /* Працює до перезапуску, якщо сховище недоступне. */ }
  }
  function seen(key) {
    try { return answered.has(key) || storage?.getItem(key) === '1'; }
    catch { return answered.has(key); }
  }
  function blocked() {
    const gated = document.getElementById('ew-splash') || document.querySelector('.ew-gate:not([hidden])');
    if (gated) return true;
    if (moduleId !== 'launcher') return false;
    return Boolean(document.body.dataset.activeBranch ||
      document.querySelector('.ew-guides-overlay:not([hidden]), .ew-workspace-overlay:not([hidden])'));
  }
  function render() {
    const isOffer = mode === 'offer';
    const gallery = ['hangar', 'garage', 'enemy', 'enemy-air'].includes(moduleId);
    const steps = STEPS[moduleId] || STEPS[gallery ? 'gallery' : 'general'];
    const title = el('h2', isOffer ? 'Пройти коротке знайомство з EasyWAR?' : LABELS[moduleId] || 'Довідка екрана',
      { id: 'ew-help-title', tabindex: '-1' });
    const actions = el('div', '', { class: 'ew-help-actions' });
    if (isOffer) {
      const currentKey = keyOf();
      actions.append(button('Почати', () => { remember(currentKey); open('steps'); }),
        button('Не зараз', () => { remember(currentKey); dialog.close(); }));
      dialog.replaceChildren(title, el('p', 'Короткий вступ можна відкрити пізніше кнопкою «?».'), actions);
    } else {
      const [name, explanation, selector] = steps[step];
      actions.append(button('Назад', () => { step -= 1; render().focus(); }, step === 0));
      if (step < steps.length - 1) actions.append(button('Далі', () => { step += 1; render().focus(); }));
      const target = selector && document.querySelector(selector);
      if (target?.getClientRects().length) actions.append(button('Показати на екрані', () => {
        focusTarget = target;
        dialog.close();
      }));
      actions.append(button('Закрити', () => dialog.close()));
      dialog.replaceChildren(title, el('p', (step + 1) + ' / ' + steps.length),
        el('h3', name), el('p', explanation), actions);
    }
    return title;
  }
  function open(next) {
    mode = next;
    step = 0;
    const title = render();
    if (!dialog.open) dialog.showModal();
    trigger.setAttribute('aria-expanded', 'true');
    title.focus();
  }
  trigger.addEventListener('click', () => open('steps'));
  dialog.addEventListener('cancel', () => { if (mode === 'offer') remember(keyOf()); });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    mode = null;
    trigger.setAttribute('aria-expanded', 'false');
    const target = focusTarget;
    focusTarget = null;
    if (target?.isConnected) {
      target.scrollIntoView({ block: 'nearest' });
      target.focus();
      target.classList.add('ew-help-highlight');
      window.setTimeout(() => target.classList.remove('ew-help-highlight'), 2200);
    } else if (!trigger.hidden) trigger.focus();
  });

  const sync = () => {
    trigger.hidden = blocked();
    if (trigger.hidden) {
      if (dialog.open) dialog.close();
      return;
    }
    const key = keyOf();
    if (!dialog.open && shouldOfferIntroduction({
      moduleId, key, seen: seen(key), blocked: false, legacyDismissed: legacyDismissed(),
    })) open('offer');
  };
  window.addEventListener('ew-profiles-changed', event => {
    profileRevision += 1;
    const next = event.detail?.activeProfileId || null;
    if (next === profileId) return;
    if (dialog.open) dialog.close();
    profileId = next;
    sync();
  });
  window.addEventListener('ew:splash-end', sync);
  // Watch shell gating only; rendering help never changes the shell’s visibility.
  new MutationObserver(records => {
    const shell = '.ew-gate, .ew-guides-overlay, .ew-workspace-overlay, #ew-splash';
    if (records.some(record => record.type === 'attributes'
      ? record.target === document.body || record.target.matches(shell)
      : [...record.addedNodes, ...record.removedNodes].some(node =>
        node.nodeType === 1 && (node.matches(shell) || node.querySelector(shell))))) sync();
  }).observe(document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-active-branch'],
  });

  const api = { get state() { return legacy(); }, showWelcome: () => open('steps'),
    startTour: () => open('steps'), withoutDemo, assertExportClean };
  window.EW_ONBOARDING = api;
  window.__EW_ONBOARDING_MOUNTED = true;
  sync();
  // Якщо лаунчер змонтував довідку після входу, синхронізуємо вже активний профіль.
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (moduleId === 'launcher' && typeof invoke === 'function') {
    const revision = profileRevision;
    Promise.resolve().then(() => invoke('get_profile_session')).then(id => {
      if (revision !== profileRevision || typeof id !== 'string' || !id) return;
      profileId = id;
      sync();
    }).catch(() => { /* Подія профілю повторно синхронізує стан після входу. */ });
  }
  return api;
}

export function mountPageOnboarding() {
  return mountOnboarding();
}
