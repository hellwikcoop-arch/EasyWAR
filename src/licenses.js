// Пункт «Ліцензії» в меню «⋯» стартового екрана: вікно з авторами моделей, джерелами карти
// й ліцензіями бібліотек. Дані (src/licenses-data.json) вантажаться лише при першому відкритті.
import './licenses.css';
import { escapeHtml, filterLicenses, licensesSummary, markdownToHtml } from './licenses-core.js';

function initializeLicenses() {
  if (typeof window.__TAURI_INTERNALS__?.invoke !== 'function') return;
  const toolbar = document.querySelector('.appbar-right');
  if (!toolbar) return;
  const mount = window.__EW_TOOLS_MOUNT__ || toolbar;
  if (mount.querySelector('.ew-licenses-open')) return;

  const openButton = document.createElement('button');
  openButton.type = 'button';
  openButton.className = 'btn quiet ew-licenses-open';
  openButton.textContent = 'Ліцензії';
  openButton.setAttribute('role', 'menuitem');
  mount.append(openButton);

  const dialog = document.createElement('dialog');
  dialog.className = 'ew-licenses-dialog';
  dialog.setAttribute('aria-labelledby', 'ew-licenses-title');
  dialog.innerHTML = `
    <div class="ew-licenses-head">
      <h2 id="ew-licenses-title">Ліцензії</h2>
      <button type="button" class="btn quiet" data-close aria-label="Закрити">Закрити</button>
    </div>
    <p class="ew-licenses-note">Автори 3D-моделей, джерела даних карти й бібліотеки, з яких зібрано EasyWAR.</p>
    <input type="search" class="ew-licenses-search" placeholder="Пошук: автор, модель, ліцензія…" aria-label="Пошук у ліцензіях">
    <p class="ew-licenses-summary" role="status" aria-live="polite">Завантаження…</p>
    <div class="ew-licenses-body"></div>`;
  document.body.append(dialog);
  const body = dialog.querySelector('.ew-licenses-body');
  const summary = dialog.querySelector('.ew-licenses-summary');
  const search = dialog.querySelector('.ew-licenses-search');
  let data = null;

  function render() {
    if (!data) return;
    const view = filterLicenses(data, search.value);
    const parts = view.sections.map(s => `<details class="ew-licenses-sec"${search.value.trim() ? ' open' : ''}><summary>${escapeHtml(s.title)}</summary><div class="ew-licenses-md">${markdownToHtml(s.markdown)}</div></details>`);
    for (const g of view.libraries) {
      parts.push(`<details class="ew-licenses-sec"${search.value.trim() ? ' open' : ''}><summary>${escapeHtml(g.title)} · ${g.items.length}</summary><ul class="ew-licenses-libs">${g.items.map(it => `<li><span>${escapeHtml(it.name)}${it.version ? ' <small>' + escapeHtml(it.version) + '</small>' : ''}</span><span>${escapeHtml(it.license)}</span></li>`).join('')}</ul></details>`);
    }
    body.innerHTML = parts.join('') || '<p class="ew-licenses-note">Нічого не знайдено.</p>';
    summary.textContent = licensesSummary(data);
  }

  async function open() {
    if (!dialog.open) dialog.showModal();
    if (data) return;
    try {
      data = (await import('./licenses-data.json')).default;
      render();
    } catch (error) {
      summary.textContent = 'Не вдалося відкрити список ліцензій: ' + (error && error.message ? error.message : error);
    }
  }

  openButton.addEventListener('click', open);
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  search.addEventListener('input', render);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializeLicenses, { once: true });
  else initializeLicenses();
}
