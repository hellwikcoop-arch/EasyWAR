// «Браузер для Delta» у «Робочому середовищі» → «Зовнішні системи» (модель загроз — docs/DELTA_BROWSER.md).
// Картка лише налаштовує й відкриває окреме вікно браузера командами головного вікна
// delta_browser_settings_get / delta_browser_settings_set / delta_browser_open. Саме вікно браузера
// не має жодного доступу до EasyWAR; дані між ними користувач переносить лише сам (копіювати/вставити).
import { findInvoke } from '../workspace-host.js';
import { canOpen, hostsToText, normalizeSettings, settingsFromForm, statusLabel } from './delta-core.js';
import './delta.css';

export const contract = 1;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className = '') {
  const node = el('button', `dl-btn ${className}`.trim(), text);
  node.type = 'button';
  return node;
}

const FACTS = [
  'Окреме вікно без доступу до бази, файлів, ключів профілю й команд EasyWAR.',
  'Одноразова сесія: вхід, cookies, кеш та історія зникають після закриття вікна.',
  'Відкриваються лише HTTPS-сторінки дозволених доменів; інші посилання й нові вікна блокуються.',
  'Завантаження файлів із браузера вимкнені.',
  'Дані з EasyWAR потрапляють у браузер лише тоді, коли ви самі їх скопіюєте й вставите.',
];

export async function mount(container, host) {
  const invoke = findInvoke(window);
  host?.setTitle?.('Браузер для Delta');
  const root = el('div', 'dl-root');
  root.append(
    el('p', 'dl-kicker', 'Зовнішні системи'),
    el('h1', '', 'Браузер для Delta'),
    el('p', 'dl-lead', 'Окреме захищене вікно для роботи з Delta поруч з EasyWAR. За замовчуванням вимкнено; домени вписуєте ви.'),
  );

  const facts = el('section', 'dl-panel');
  const list = el('ul', 'dl-list');
  for (const fact of FACTS) list.append(el('li', '', fact));
  facts.append(el('h2', '', 'Що гарантує вікно'), list);

  const form = el('section', 'dl-panel');
  const toggleWrap = el('label', 'dl-toggle');
  const toggle = el('input');
  toggle.type = 'checkbox';
  toggleWrap.append(toggle, document.createTextNode('Увімкнути браузер на цьому комп’ютері'));

  const hostsField = el('label', 'dl-field');
  const hostsInput = el('textarea');
  hostsInput.spellcheck = false;
  hostsInput.placeholder = 'portal.example.org\n*.files.example.org';
  hostsField.append(el('span', 'dl-label', 'Дозволені домени (по одному на рядок; *.домен — з піддоменами)'), hostsInput);

  const startField = el('label', 'dl-field');
  const startInput = el('input');
  startInput.type = 'url';
  startInput.spellcheck = false;
  startInput.autocomplete = 'off';
  startInput.placeholder = 'https://portal.example.org/';
  startField.append(el('span', 'dl-label', 'Початкова сторінка (HTTPS на дозволеному домені)'), startInput);

  const status = el('p', 'dl-status');
  const error = el('p', 'dl-error');
  error.hidden = true;
  const save = button('Зберегти налаштування');
  const open = button('Відкрити браузер', 'dl-primary');
  const row = el('div', 'dl-row');
  row.append(save, open);
  form.append(el('h2', '', 'Налаштування'), toggleWrap, hostsField, startField, row, status, error);

  root.append(facts, form, el('p', 'dl-note', 'Сторінки Delta можуть самі звертатися до інших адрес (скрипти, API): це обмежує їхній сервер, не EasyWAR. Вебрушій — системний (WebKit на macOS, WebView2 на Windows) і оновлюється разом із системою.'));
  container.append(root);

  let settings = normalizeSettings(null);
  const showError = message => { error.textContent = message || ''; error.hidden = !message; };
  const render = () => {
    toggle.checked = settings.enabled;
    hostsInput.value = hostsToText(settings.hosts);
    startInput.value = settings.startUrl;
    status.textContent = statusLabel(settings, Boolean(invoke));
    open.disabled = !canOpen(settings, Boolean(invoke));
    for (const control of [toggle, hostsInput, startInput, save]) control.disabled = !invoke;
  };

  if (invoke) {
    try { settings = normalizeSettings(await invoke('delta_browser_settings_get')); } catch (problem) { showError(String(problem)); }
  }
  render();

  save.addEventListener('click', async () => {
    showError('');
    try {
      settings = normalizeSettings(await invoke('delta_browser_settings_set', { settings: settingsFromForm({ enabled: toggle.checked, hostsText: hostsInput.value, startUrl: startInput.value }) }));
      render();
    } catch (problem) { showError(String(problem)); }
  });
  open.addEventListener('click', async () => {
    showError('');
    try { await invoke('delta_browser_open'); } catch (problem) { showError(String(problem)); }
  });

  return { unmount() { root.remove(); } };
}
