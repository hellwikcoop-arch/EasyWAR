// Смуга «Таблиці Excel» на «Мій дашборд»: плитки з тих самих форм теки, що й дашборд вкладки
// «Таблиці» (src/workspace/tables-dashboard.js). Нічого не записує й нічого не надсилає: лише
// читає теки репозиторію наявними командами (table_repo_*, excel_form_inspect/read/history).
// Клік по плитці просить головний екран відкрити «Робоче середовище» → «Таблиці» → «Дашборд».
// Прочитане тримається CACHE_MINUTES хвилин, щоб перемальовування «Мого дашборда» не читало файли знову.
import { sortRepoFiles, tablesApi } from './tables-core.js';
import { dashboardModel, loadDashboardBooks, updatedText } from './tables-dashboard-core.js';
import { cacheFresh, folderSummary, mineTiles, openTablesMessage } from './tables-mine-core.js';

let cache = null;   // { at, updated, folders: [{ folder, model, error }] }
let loading = null; // проміс поточного читання

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat()) if (child != null) node.append(child.nodeType ? child : document.createTextNode(String(child)));
  return node;
}

async function readAll(api) {
  const folders = await api.folders();
  const out = [];
  for (const folder of folders ?? []) {
    try {
      const files = sortRepoFiles(await api.scan(folder.id));
      out.push({ folder, model: dashboardModel(await loadDashboardBooks(api, folder.id, files)), error: '' });
    } catch (error) {
      out.push({ folder, model: null, error: String(error?.message ?? error ?? 'Теку не прочитано') });
    }
  }
  return { at: Date.now(), updated: updatedText(), folders: out };
}

function load(api, force) {
  if (!force && cacheFresh(cache)) return Promise.resolve(cache);
  if (!loading) {
    loading = readAll(api)
      .then(result => { cache = result; return result; })
      .finally(() => { loading = null; });
  }
  return loading;
}

function openFolder(folderId, focus, target) {
  const message = openTablesMessage({ folderId, focus });
  // Сторінка модуля живе в рамці головного екрана; без нього (окреме вікно) переходу немає.
  if (target && target !== window) target.postMessage(message, location.origin);
}

function folderBlock({ folder, model, error }, target) {
  const head = el('header', { class: 'ewmc-tables-head' },
    el('h3', { text: `Тека «${folder.label}»` }),
    el('small', { text: error ? 'Не прочитано' : folderSummary(model) }));
  if (error) return el('div', { class: 'ewmc-tables-folder' }, head, el('p', { class: 'ewmc-tables-note is-alert', text: error }));
  const tiles = mineTiles(model);
  if (!tiles.length) {
    return el('div', { class: 'ewmc-tables-folder' }, head,
      el('p', { class: 'ewmc-tables-note', text: 'У таблицях теки немає форм із записами.' }));
  }
  return el('div', { class: 'ewmc-tables-folder' }, head,
    el('div', { class: 'ewmc-tables-tiles' }, tiles.map(tile => el('button', {
      type: 'button',
      class: `ewmc-tables-tile tone-${tile.tone}${tile.alert ? ' is-alert' : ''}`,
      'data-tile': tile.id,
      title: `${tile.label}: відкрити дашборд таблиць`,
      onclick: () => openFolder(folder.id, tile.id, target),
    }, el('span', { class: 'ewmc-tables-label', text: tile.label }),
    el('strong', { class: 'ewmc-tables-value', text: tile.value }),
    el('span', { class: 'ewmc-tables-tnote', text: tile.note })))));
}

/**
 * Малює смугу в `root`. Без тек репозиторію або без доступу до команд (браузер, інше вікно,
 * профіль не відкрито) смуга лишається порожньою й прихованою.
 */
export function mountTablesStrip(root, { invoke, target = window.parent } = {}) {
  const api = tablesApi(invoke);
  root.hidden = true;

  function render(result, busy = false) {
    const folders = result?.folders ?? [];
    if (!folders.length) {
      root.hidden = true;
      root.replaceChildren();
      return;
    }
    root.hidden = false;
    const refresh = el('button', {
      type: 'button', class: 'btn quiet', text: busy ? 'Читаю…' : 'Оновити', disabled: busy,
      onclick: () => run(true),
    });
    root.replaceChildren(
      el('header', { class: 'ewmc-tables-bar' },
        el('div', {},
          el('p', { class: 'ewmc-eyebrow', text: 'Таблиці Excel' }),
          el('p', { class: 'ewmc-sub', text: `Робоче середовище → Таблиці · ${result.updated}` })),
        refresh),
      ...folders.map(entry => folderBlock(entry, target)));
  }

  function run(force) {
    if (cache) render(cache, true);
    return load(api, force)
      .then(result => render(result))
      .catch(() => render(null));
  }

  if (cacheFresh(cache)) render(cache);
  else run(false);
  return { refresh: () => run(true) };
}

/** Лише для тестів: скинути прочитане між перевірками. */
export function resetTablesStripCache() {
  cache = null;
  loading = null;
}
