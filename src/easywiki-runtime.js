// Міст між хабом довідників / вкладкою «Довідник» і командами застосунку для окремого пакета
// easyWIKI (src-tauri/src/easywiki.rs). Поза застосунком (браузерна збірка) пакета немає:
// hangar/ лежить поруч зі сторінкою, і посилання працюють як раніше.
import { describeStatus, hangarBase } from './easywiki-core.js';

const findInvoke = () => {
  for (const win of [window, window.parent, window.top]) {
    try {
      const fn = win?.__TAURI_INTERNALS__?.invoke;
      if (typeof fn === 'function') return fn;
    } catch { /* cross-origin parent */ }
  }
  return null;
};

export const isNativeShell = () => findInvoke() !== null;

// null поза застосунком; у застосунку — відповідь get_easywiki_status (installed, version, baseUrl, appVersion…).
export async function easywikiStatus() {
  const invoke = findInvoke();
  if (!invoke) return null;
  return invoke('get_easywiki_status');
}

export async function installEasywiki() {
  const invoke = findInvoke();
  if (!invoke) throw new Error('Пакет встановлюється лише в застосунку EasyWAR');
  return invoke('install_easywiki_package');
}

export async function removeEasywiki() {
  const invoke = findInvoke();
  if (!invoke) throw new Error('Пакет видаляється лише в застосунку EasyWAR');
  return invoke('remove_easywiki_package');
}

// Сторінку ангара можна відкрити: у браузерній збірці завжди, у застосунку — коли пакет
// встановлено і застосунок віддає його адресу.
export const canOpenHangar = (status) => !status || Boolean(status.installed && status.baseUrl);

export const hangarBaseFor = (status, pageBase) => hangarBase(status, pageBase);

const STYLE_ID = 'ew-pkg-style';
const CSS = `
.ew-pkg{display:grid;gap:10px;padding:16px 18px;border:1px solid rgba(216,196,142,.45);border-radius:14px;background:linear-gradient(180deg,rgba(216,196,142,.08),transparent 60%),#15171c;color:#d9dbdf;font:400 13px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.ew-pkg h3{margin:0;font:600 15px/1.3 inherit;color:#f1ead6}
.ew-pkg p{margin:0;color:#b9bec8}
.ew-pkg code{font:500 12px/1.4 ui-monospace,"Cascadia Mono",Consolas,Menlo,monospace;color:#e8dcb6;overflow-wrap:anywhere}
.ew-pkg .ew-pkg-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ew-pkg button{font:500 13px/1.2 inherit;color:#111214;background:#d8c48e;border:1px solid #d8c48e;border-radius:9px;padding:8px 14px;min-height:34px;cursor:pointer}
.ew-pkg button.quiet{color:#d9dbdf;background:transparent;border-color:#3a3d44}
.ew-pkg button:disabled{opacity:.55;cursor:default}
.ew-pkg .ew-pkg-msg{color:#f0a0a0}
.ew-pkg .ew-pkg-ok{color:#9fd7a8}
`;

function ensureStyle(doc) {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  doc.head.append(style);
}

// Панель стану пакета. `onChange(status)` викликається після встановлення чи видалення.
export function renderPackagePanel(container, status, { onChange } = {}) {
  const doc = container.ownerDocument;
  ensureStyle(doc);
  container.replaceChildren();
  const info = describeStatus(status, status?.appVersion || '0.0.0');
  if (info.state === 'web') return info;
  const box = doc.createElement('section');
  box.className = 'ew-pkg';
  box.setAttribute('aria-live', 'polite');
  const h = doc.createElement('h3');
  h.textContent = info.title;
  const p = doc.createElement('p');
  p.textContent = info.text;
  box.append(h, p);
  if (info.url) {
    const where = doc.createElement('p');
    where.append('Адреса файла: ');
    const code = doc.createElement('code');
    code.textContent = info.url;
    where.append(code);
    box.append(where);
  }
  if (status?.installed && !status.baseUrl) {
    const note = doc.createElement('p');
    note.className = 'ew-pkg-msg';
    note.textContent = 'Застосунок не віддає адресу сторінки пакета: перевстановіть EasyWAR.';
    box.append(note);
  }
  if (status?.message) {
    const msg = doc.createElement('p');
    msg.className = 'ew-pkg-msg';
    msg.textContent = status.message;
    box.append(msg);
  }
  const acts = doc.createElement('div');
  acts.className = 'ew-pkg-acts';
  const feedback = doc.createElement('span');
  const run = async (button, action, busyText) => {
    const label = button.textContent;
    button.disabled = true;
    button.textContent = busyText;
    feedback.className = '';
    feedback.textContent = '';
    try {
      const next = await action();
      if (next === null) {
        feedback.textContent = 'Вибір скасовано.';
      } else if (onChange) {
        onChange(next);
      }
    } catch (error) {
      feedback.className = 'ew-pkg-msg';
      feedback.textContent = String(error?.message || error);
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  };
  for (const action of info.actions) {
    const button = doc.createElement('button');
    button.type = 'button';
    if (action === 'choose') {
      button.textContent = 'Вибрати завантажений пакет…';
      button.addEventListener('click', () => run(button, installEasywiki, 'Перевірка пакета…'));
    } else {
      button.className = 'quiet';
      button.textContent = 'Прибрати пакет';
      button.addEventListener('click', () => run(button, removeEasywiki, 'Видалення…'));
    }
    acts.append(button);
  }
  acts.append(feedback);
  box.append(acts);
  container.append(box);
  return info;
}
