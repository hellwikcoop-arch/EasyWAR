// easyBASE: знак бригади в кутиковій рамці перед «Основними показниками». Перенесено без змін з
// tables-dashboard.js (unitBadge, EMBLEMS, shrinkImage): клік по знаку відкриває вибір — відомі знаки,
// свій з файла (зменшений до 256 px, data:-рядок), без знака. Вибір — меню з клавіатурою: стрілки, Home,
// End, Escape і Tab закривають його й повертають фокус на знак (ключ фокуса `emblem`). Вибір на кожну теку зберігає tables.js у
// даних профілю (`tables.emblems`, `tables.emblem-images`); тут лише DOM через createElement і textContent.
// Перевірка — tests/easybase-dashboard.test.mjs (текстові контракти).

// Значення `tables.emblems` для власного знака (картинка — окремо, `tables.emblem-images`).
export const CUSTOM_EMBLEM = 'custom';
const EMBLEM_SIZE = 256;

// Знаки підрозділів для шапки дашборда теки (вибір на кожну теку зберігає tables.js у даних профілю).
export const EMBLEMS = [
  { id: '35-zmae', label: '35 ЗМАЕ ССО', src: new URL('../../brand-art/emblems/35-zmae.webp', import.meta.url).href, hero: new URL('../../brand-art/emblems/35-zmae-hero.webp', import.meta.url).href },
  { id: '456-brtra', label: '456 бр ТрА', src: new URL('../../brand-art/emblems/456-brtra.webp', import.meta.url).href, hero: new URL('../../brand-art/emblems/456-brtra-hero.webp', import.meta.url).href },
];

/** DOM-вузол: `props` — class, text, on*, атрибути; діти — вузли чи масиви вузлів. */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== 'string') node[key] = value;
    else node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter(child => child !== null && child !== undefined && child !== false));
  return node;
}

/** Зменшує картинку знака до EMBLEM_SIZE px (довша сторона) і повертає data:image/png. */
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, EMBLEM_SIZE / Math.max(img.naturalWidth || EMBLEM_SIZE, img.naturalHeight || EMBLEM_SIZE));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || EMBLEM_SIZE) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || EMBLEM_SIZE) * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
    img.src = url;
  });
}

/** Ключ фокуса знака: дашборд повертає фокус на нього після перемальовування. */
export const EMBLEM_FOCUS = 'emblem';

/** Клавіша в меню вибору знака → індекс пункту, на який перейти (-1 — клавіша не для пересування). */
export function menuKeyTarget(key, index, length) {
  if (!length) return -1;
  if (key === 'ArrowDown') return index < 0 ? 0 : (index + 1) % length;
  if (key === 'ArrowUp') return index < 0 ? length - 1 : (index - 1 + length) % length;
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  return -1;
}

/**
 * Знак бригади однієї теки. `emblemStore`/`imageStore` — { load, save } з tables.js (або null: профіль
 * закрито, знак не вибирається); `render(ключ фокуса?)` — перемалювати шапку; `onError(текст)` — картинка
 * не прочиталася.
 * → { state, chosen(), unitBadge(emblem), load() }.
 */
export function createEmblem({ emblemStore = null, imageStore = null, render = () => {}, onError = () => {} } = {}) {
  const state = { emblem: '', emblemImage: '', pickingEmblem: false, error: '' };

  /** Знак бригади перед «Основними показниками»: клік відкриває вибір — відомі знаки, свій з файла, без знака. */
  function unitBadge(emblem) {
    const custom = state.emblem === CUSTOM_EMBLEM && state.emblemImage;
    const src = emblem ? emblem.src : custom ? state.emblemImage : '';
    const badge = el('button', { type: 'button', class: `ws-dash-frame ws-dash-badge${src ? '' : ' is-empty'}`, 'aria-haspopup': 'menu', 'aria-expanded': String(state.pickingEmblem),
      'data-fk': EMBLEM_FOCUS, title: 'Змінити знак бригади', 'aria-label': src ? 'Знак бригади: змінити' : 'Додати знак бригади',
      onclick: () => { state.pickingEmblem = !state.pickingEmblem; render(EMBLEM_FOCUS); } },
    src ? el('img', { class: 'ws-dash-emblem', src, alt: emblem ? `Знак: ${emblem.label}` : 'Знак бригади' }) : el('span', { class: 'ws-dash-badge-add', text: '+ знак', 'aria-hidden': 'true' }));
    if (!state.pickingEmblem) return el('div', { class: 'ws-dash-badge-wrap' }, badge);
    const choose = id => {
      state.emblem = id;
      state.pickingEmblem = false;
      render(EMBLEM_FOCUS);
      Promise.resolve(emblemStore.save(id)).catch(() => {});
    };
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/svg+xml', hidden: true,
      onchange: async event => {
        const picked = event.target.files?.[0];
        if (!picked) return;
        try {
          state.emblemImage = await shrinkImage(picked);
          if (imageStore) Promise.resolve(imageStore.save(state.emblemImage)).catch(() => {});
          choose(CUSTOM_EMBLEM);
        } catch {
          state.pickingEmblem = false;
          state.error = 'Не вдалося прочитати картинку знака.';
          onError(state.error);
          render();
        }
      } });
    // Пункти меню: вибір знака — menuitemradio з aria-checked; «Завантажити свій…» — дія (menuitem).
    const option = (text, img, onclick, current) => el('button', { type: 'button', class: `ws-dash-badge-option${current ? ' is-current' : ''}`, onclick,
      role: current == null ? 'menuitem' : 'menuitemradio', 'aria-checked': current == null ? null : String(current), tabindex: '-1' },
      img ? el('img', { src: img, alt: '' }) : el('span', { class: 'ws-dash-badge-none', 'aria-hidden': 'true' }), el('span', { text }));
    const closeMenu = () => {
      if (!state.pickingEmblem) return;
      state.pickingEmblem = false;
      render(EMBLEM_FOCUS);
    };
    const menu = el('div', { class: 'ws-dash-badge-menu', role: 'menu', 'aria-label': 'Знак бригади',
      onkeydown: event => {
        const items = [...menu.querySelectorAll('[role^="menuitem"]')];
        if (event.key === 'Escape' || event.key === 'Tab') {
          event.preventDefault();
          event.stopPropagation();
          closeMenu();
          return;
        }
        const next = menuKeyTarget(event.key, items.indexOf(document.activeElement), items.length);
        if (next < 0) return;
        event.preventDefault();
        items[next].focus();
      } },
      EMBLEMS.map(item => option(item.label, item.src, () => choose(item.id), item.id === state.emblem)),
      state.emblemImage ? option('Свій знак', state.emblemImage, () => choose(CUSTOM_EMBLEM), state.emblem === CUSTOM_EMBLEM) : null,
      option('Завантажити свій…', '', () => file.click(), null),
      option('Без знака', '', () => choose(''), !state.emblem),
      file);
    // Меню поза обрізанням банера: fixed під знаком; прокрутка чи клік поза меню його закривають.
    // Фокус — на вибраний знак (або перший пункт), щоб далі працювали стрілки.
    requestAnimationFrame(() => {
      const box = badge.getBoundingClientRect();
      menu.style.top = `${Math.round(box.bottom + 8)}px`;
      menu.style.left = `${Math.round(box.left)}px`;
      if (menu.isConnected) (menu.querySelector('[aria-checked="true"]') ?? menu.querySelector('[role^="menuitem"]'))?.focus({ preventScroll: true });
      const close = event => {
        if (event.type === 'pointerdown' && (menu.contains(event.target) || badge.contains(event.target))) return;
        window.removeEventListener('pointerdown', close, true);
        window.removeEventListener('scroll', close, true);
        if (state.pickingEmblem) { state.pickingEmblem = false; render(); }
      };
      window.addEventListener('pointerdown', close, true);
      window.addEventListener('scroll', close, true);
    });
    return el('div', { class: 'ws-dash-badge-wrap' }, badge, menu);
  }

  /** Вибраний відомий знак (не свій) або null. */
  const chosen = () => EMBLEMS.find(item => item.id === state.emblem) ?? null;

  /** Прочитати вибір теки з даних профілю; змінилося — перемалювати. */
  function load() {
    if (imageStore) {
      Promise.resolve(imageStore.load()).then(data => {
        if (typeof data === 'string' && data.startsWith('data:image/') && data !== state.emblemImage) { state.emblemImage = data; render(); }
      }).catch(() => {});
    }
    if (emblemStore) {
      Promise.resolve(emblemStore.load()).then(id => {
        if (id && id !== state.emblem) { state.emblem = id; render(); }
      }).catch(() => {});
    }
  }

  const save = id => (emblemStore ? Promise.resolve(emblemStore.save(id)) : Promise.resolve());

  return { state, chosen, unitBadge, load, save, enabled: Boolean(emblemStore) };
}
