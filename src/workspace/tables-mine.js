// Смуга «Таблиці Excel» на «Мій дашборд»: шість плиток з показників (kpi-*) того самого ядра easyBASE,
// що й картки дашборда теки (easybase-views-core.js), за сталим правилом (плани §1.1, tables-mine-core.js):
// рішення теки з документа `tables.easybase.<id теки>` (easybase-doc-core.js) діють, фільтри розкладу —
// ні, період — «Весь доступний період», рядок теки каже «станом на дд.мм.рррр». Дані профілю закриті —
// рахує без рішень і каже про це. Нічого не записує й нічого не надсилає: лише читає теки репозиторію
// наявними командами (table_repo_*, excel_form_inspect/read/check_extras/folder_journal) через спільне
// читання теки (tables-folder-read.js; сторінка модуля — окремий документ, тож і кеш свій) і читає
// запис профілю. Клік по плитці просить головний екран відкрити «Робоче середовище» → easyBASE →
// «Дашборд». Прочитане тримається CACHE_MINUTES хвилин, щоб перемальовування «Мого дашборда» не читало
// файли знову.
import { tablesApi } from './tables-core.js';
import { updatedText } from './tables-dashboard-core.js';
import { createProfileStore } from './profile-store.js';
import { loadFolder } from './easybase/easybase-load.js';
import { buildDataset } from './easybase/easybase-data-core.js';
import { createEasybaseCore } from './easybase/easybase-views-core.js';
import { deserialize, docKey } from './easybase/easybase-doc-core.js';
import { emptyDecisions, emptyLayout } from './easybase/easybase-state-core.js';
import { DECISIONS_LOCKED, asOfText, cacheFresh, folderSummary, mineTiles, openTablesMessage } from './tables-mine-core.js';

let cache = null;   // { at, updated, locked, folders: [{ folder, raw, tiles, summary, asOf, error }] }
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

/** Сьогодні за місцевим часом: «рррр-мм-дд». */
function localToday() {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Стан смуги: рішення теки й порожній розклад («Весь доступний період», без фільтрів). */
export function stripState(decisions) {
  return { layout: emptyLayout(), decisions: decisions ?? emptyDecisions(), notice: null, lastId: null };
}

/**
 * Плитки однієї теки (чиста частина, її перевіряє тест): `raw` — loadFolder(…), `saved` — текст
 * документа теки з даних профілю або null; `locked` — дані профілю закриті (рішень немає).
 * → { tiles, summary, asOf }.
 */
export function folderStrip(raw, saved, { today, locked = false, folder = null } = {}) {
  const decisions = locked ? emptyDecisions() : deserialize(saved ?? null, { today }).state.decisions;
  const dataset = buildDataset(raw, { today, decisions, folder });
  const core = createEasybaseCore(dataset, { today });
  return { tiles: mineTiles(core, stripState(decisions)), summary: folderSummary(dataset), asOf: asOfText(dataset, today) };
}

async function readAll(api, profile, previous) {
  const folders = await api.folders();
  const today = localToday();
  let locked = !profile.available;
  const out = [];
  for (const folder of folders ?? []) {
    try {
      const prev = previous?.folders?.find(entry => entry.folder?.id === folder.id)?.raw ?? null;
      const raw = await loadFolder(api, folder.id, prev);
      let saved = null;
      const key = docKey(folder.id);
      if (!locked && key) {
        try {
          saved = (await profile.read(key))?.value ?? null;
        } catch {
          locked = true; // Профіль без пароля чи закритий: рішень не читаємо в жодній теці.
        }
      }
      out.push({ folder, raw, ...folderStrip(raw, saved, { today, locked, folder: folder.label }), error: '' });
    } catch (error) {
      out.push({ folder, raw: null, tiles: [], summary: '', asOf: '', error: String(error?.message ?? error ?? 'Теку не прочитано') });
    }
  }
  return { at: Date.now(), updated: updatedText(), locked, folders: out };
}

function load(api, profile, force) {
  if (!force && cacheFresh(cache)) return Promise.resolve(cache);
  if (!loading) {
    loading = readAll(api, profile, cache)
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

function folderBlock({ folder, tiles, summary, asOf, error }, target) {
  const head = el('header', { class: 'ewmc-tables-head' },
    el('h3', { text: `Тека «${folder.label}»` }),
    el('small', { text: error ? 'Не прочитано' : [summary, asOf].filter(Boolean).join(' · ') }));
  if (error) return el('div', { class: 'ewmc-tables-folder' }, head, el('p', { class: 'ewmc-tables-note is-alert', text: error }));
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
  const profile = createProfileStore({ invoke });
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
    const parts = [
      el('header', { class: 'ewmc-tables-bar' },
        el('div', {},
          el('p', { class: 'ewmc-eyebrow', text: 'Таблиці Excel' }),
          el('p', { class: 'ewmc-sub', text: `Робоче середовище → easyBASE · весь доступний період, без фільтрів · ${result.updated}` })),
        refresh),
    ];
    if (result.locked) parts.push(el('p', { class: 'ewmc-tables-note', role: 'status', text: DECISIONS_LOCKED }));
    root.replaceChildren(...parts, ...folders.map(entry => folderBlock(entry, target)));
  }

  function run(force) {
    if (cache) render(cache, true);
    return load(api, profile, force)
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
