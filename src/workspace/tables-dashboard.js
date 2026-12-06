// Дашборд репозиторію таблиць (вкладка «Таблиці» → «Дашборд»): вигляд у дусі модуля ПС —
// смуга «Основні показники», картки з іконкою, великим числом і кільцем частки, діаграми тим
// самим ядром, що й «Мій дашборд» (dashboard-module-charts*.js), стан таблиць, журнал записів і
// «База даних» з пошуком. Числа рахує tables-dashboard-core.js з форм, які повернули наявні
// команди вкладки; тут лише DOM через createElement і textContent.
import { mountChart } from '../dashboard-module-charts.js';
import { chartModel } from '../dashboard-module-charts-core.js';
import '../dashboard-module-catalog.css';
import { aircraftModel } from './tables-aircraft-core.js';
import { filterConflicts, LINK_CONFLICT_LIMIT, linksCard, linksModel } from './tables-links-core.js';
import { peopleView, personHeading, unitLabel } from './tables-people.js';
import { peopleModel, personTitle } from './tables-people-core.js';
import { BANNER_TITLE_MAX, BANNER_TITLE_SUGGESTIONS, bannerTitle, aircraftFacet, aircraftSummary, chartFacet, sectionShare, dashboardModel, personKey, facetCountText, filterDashboardRecords, formCellText, formTableModel, updatedText } from './tables-dashboard-core.js';

const SVG = 'http://www.w3.org/2000/svg';

// Силуети типів від власника (src/brand-art/aircraft/); тип без силуету — загальна іконка.
// Силуети за `art` типу (Vite бере лише статичні URL).
const AIRCRAFT_ART = {
  'mi-8': new URL('../brand-art/aircraft/mi-8.png', import.meta.url).href,
  'mi-24': new URL('../brand-art/aircraft/mi-24.png', import.meta.url).href,
  'mi-2': new URL('../brand-art/aircraft/mi-2.png', import.meta.url).href,
  'an-26': new URL('../brand-art/aircraft/an-26.png', import.meta.url).href,
  'an-24': new URL('../brand-art/aircraft/an-24.png', import.meta.url).href,
  'an-28': new URL('../brand-art/aircraft/an-28.png', import.meta.url).href,
  'an-30': new URL('../brand-art/aircraft/an-30.png', import.meta.url).href,
  'saab-340': new URL('../brand-art/aircraft/saab-340.png', import.meta.url).href,
  'l-39': new URL('../brand-art/aircraft/l-39.png', import.meta.url).href,
  'yak-52': new URL('../brand-art/aircraft/yak-52.png', import.meta.url).href,
};
const RECORD_LIMIT = 200;
// Емблема easyBASE у рамці банера, коли знак підрозділу не вибрано.
// Великий заголовок банера easyBASE; від чийого імені — дрібним підписом над ним.
const CABINET_TITLE = 'Кабінет';
// Значення `tables.emblems` для власного знака (картинка — окремо, `tables.emblemImages`).
const CUSTOM_EMBLEM = 'custom';
const EMBLEM_SIZE = 256;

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
const BASE_MARK = new URL('../brand-art/easybase-mark.webp', import.meta.url).href;
// Знаки підрозділів для шапки дашборда теки (вибір на кожну теку зберігає tables.js у даних профілю).
const EMBLEMS = [
  { id: '35-zmae', label: '35 ЗМАЕ ССО', src: new URL('../brand-art/emblems/35-zmae.webp', import.meta.url).href, hero: new URL('../brand-art/emblems/35-zmae-hero.webp', import.meta.url).href },
  { id: '456-brtra', label: '456 бр ТрА', src: new URL('../brand-art/emblems/456-brtra.webp', import.meta.url).href, hero: new URL('../brand-art/emblems/456-brtra-hero.webp', import.meta.url).href },
];
// Іконки карток: контури 24×24 (stroke), як на картках ПС.
const ICONS = {
  table: ['M4 5h16v14H4z', 'M4 10h16', 'M4 15h16', 'M10 10v9'],
  people: ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M3 20c.6-3.4 3-5 6-5s5.4 1.6 6 5', 'M16 4.5a3 3 0 0 1 0 6', 'M18 15c1.8.6 2.8 2.2 3 5'],
  vacant: ['M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M5 20c.6-3.4 3.3-5 7-5s6.4 1.6 7 5', 'M4 4l16 16'],
  check: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M8 12.5l2.6 2.6L16 9.5'],
  heli: ['M3 6h14', 'M10 6v3', 'M5 13a5 4 0 0 1 5-4h3a4 4 0 0 1 4 4v1H5z', 'M17 12h4l1-3', 'M8 17v2', 'M14 17v2', 'M6 19h10'],
  plane: ['M21 15.5l-8-4.5V5.5a1.5 1.5 0 0 0-3 0V11l-8 4.5v2l8-2.5V19l-2.5 1.5V22l4-1 4 1v-1.5L13 19v-4l8 2.5z'],
  medical: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 8v8', 'M8 12h8'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12 6.3', 'M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7L12 17.7'],
  fuel: ['M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16', 'M3 21h14', 'M7 8h6', 'M15 9l3 2v7a1.5 1.5 0 0 0 3 0V8l-3-3'],
};

function el(tag, props = {}, ...children) {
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

function icon(name) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'ws-dash-ic');
  for (const d of ICONS[name] ?? ICONS.table) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

/** Кільце частки на картці показника (макет easyBASE 06.12.2026: кільце праворуч від числа). */
function ring(share) {
  const value = Math.max(0, Math.min(100, share));
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('aria-hidden', 'true');
  const length = 2 * Math.PI * 19;
  for (const [cls, part] of [['ws-dash-track', null], ['ws-dash-arc', value]]) {
    if (part === 0) continue;
    const node = document.createElementNS(SVG, 'circle');
    for (const [key, attr] of Object.entries({ cx: 24, cy: 24, r: 19, class: cls, transform: 'rotate(-90 24 24)' })) node.setAttribute(key, attr);
    if (part != null) node.setAttribute('stroke-dasharray', `${(length * part) / 100} ${length}`);
    svg.append(node);
  }
  return el('span', { class: 'ws-dash-ring', role: 'img', 'aria-label': `${value}%` }, svg);
}

/** Кільце укомплектованості: зайняті й вакантні посади, у центрі — частка зайнятих. */
function staffingDonut(staffing) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 120 120');
  svg.setAttribute('aria-hidden', 'true');
  const length = 2 * Math.PI * 48;
  const circle = (cls, part, offset) => {
    const node = document.createElementNS(SVG, 'circle');
    for (const [key, value] of Object.entries({ cx: 60, cy: 60, r: 48, class: cls, transform: 'rotate(-90 60 60)' })) node.setAttribute(key, value);
    if (part != null) {
      node.setAttribute('stroke-dasharray', `${(length * part) / 100} ${length}`);
      node.setAttribute('stroke-dashoffset', String(-(length * offset) / 100));
    }
    return node;
  };
  const occupied = staffing.total ? (staffing.occupied / staffing.total) * 100 : 0;
  svg.append(circle('ws-dash-donut-track'));
  if (occupied > 0) svg.append(circle('ws-dash-donut-ok', occupied, 0));
  if (staffing.vacant > 0) svg.append(circle('ws-dash-donut-vacant', 100 - occupied, occupied));
  return el('div', { class: 'ws-dash-donut' }, svg,
    el('div', { class: 'ws-dash-donut-center' }, el('strong', { text: String(staffing.total) }), el('small', { text: 'посад' })));
}

/** Робить блок клікабельним: клік і Enter/пробіл; кнопки всередині кліку не передають. */
function clickable(node, action, label) {
  if (!action) return node;
  node.classList.add('is-clickable');
  node.tabIndex = 0;
  node.setAttribute('role', 'button');
  if (label) node.title = label;
  node.addEventListener('click', event => {
    if (event.target.closest('button, a, input, select') && event.target.closest('button, a, input, select') !== node) return;
    action();
  });
  node.addEventListener('keydown', event => {
    if (event.target !== node || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    action();
  });
  return node;
}

/** Категорія під курсором у діаграмі: повний підпис з атрибута title або тексту елемента. */
function chartCategory(target, rows) {
  const names = rows.map(row => String(row.category)).sort((a, b) => b.length - a.length);
  for (let node = target; node && !node.classList?.contains('ws-dash-visual'); node = node.parentNode) {
    const texts = [node.getAttribute?.('title'), node.querySelector?.(':scope > title')?.textContent, node.matches?.('text, .ewmc-slice-label') ? node.textContent : null,
      node.querySelector?.(':scope > .ewmc-slice-label')?.textContent];
    for (const text of texts.filter(Boolean)) {
      const hit = names.find(name => text === name || text.startsWith(`${name} · `) || text.startsWith(`${name}: `));
      if (hit) return hit;
    }
  }
  return null;
}

/** Підпис кнопки запису: вакантну посаду можна заповнити новою особою. */
function openText(record) {
  if (!record.writable) return 'Відкрити';
  return record.vacant ? 'Призначити' : 'Внести дані';
}

function kpiCard(card, action) {
  return clickable(el('article', { class: `ws-dash-kpi tone-${card.tone}`, 'aria-label': `${card.label}: ${card.value}` },
    el('div', { class: 'ws-dash-kpi-head' }, icon(card.icon),
      el('div', {}, el('h3', { text: card.label }), el('small', { text: card.sub }))),
    el('div', { class: 'ws-dash-kpi-body' },
      el('strong', { class: 'ws-dash-value', text: card.value }),
      card.vacant != null ? el('span', { class: `ws-dash-chip ${card.vacant ? 'tone-warn' : 'tone-good'}`, text: `вакант ${card.vacant}` }) : null,
      card.bar != null ? ring(card.bar) : null),
    el('p', { class: card.alert ? 'ws-dash-note is-alert' : 'ws-dash-note', text: card.note })), action?.run, action?.label);
}

function chartCard(chart, onPick) {
  const host = el('div', { class: 'ewmc-visual ws-dash-visual' });
  const facetable = Boolean(chartFacet(chart.id, chart.rows[0]?.category));
  if (facetable && onPick) {
    host.classList.add('is-clickable');
    host.title = 'Клік по стовпчику чи сектору — показати ці записи в «Базі даних»';
    host.addEventListener('click', event => {
      const facet = chartFacet(chart.id, chartCategory(event.target, chart.rows));
      if (facet) onPick(facet);
    });
  }
  const card = el('article', { class: chart.wide ? 'ws-dash-card is-wide' : 'ws-dash-card', 'data-chart': chart.id },
    el('header', {}, el('h3', { text: chart.title }), el('small', { text: chart.sub })), host);
  return { card, mount: () => mountChart(host, chartModel(chart.module, chart.rows), { height: chart.wide ? 210 : 190 }) };
}

/**
 * Монтує дашборд у `root`. `load()` → масив книг для dashboardModel (читає tables.js тими
 * самими командами); `onOpenRecord(record)` — відкрити запис у формі вкладки.
 */
export function mountTablesDashboard(root, { emblem: emblemStore = null, title: titleStore = null, emblemImage: imageStore = null, folderLabel = '', focus = '', view = 'stats', load, selfUpdates = null, onOpenRecord, onOpenFile, onAddRecord, onView } = {}) {
  // Картка, з якої прийшли з «Мого дашборда»: її дія виконується один раз після першого читання.
  let pendingFocus = focus;
  const state = { model: null, aircraft: [], links: null, linkField: '', loading: false, error: '', query: '', vacantOnly: false, formId: '', facet: null, updated: '', emblem: '', title: '', editingTitle: false, emblemImage: '', pickingEmblem: false,
    view: view === 'people' ? 'people' : 'stats', people: [],
    peopleView: { query: '', section: '', squadron: '', unit: '', letter: '', attention: false, linked: false, person: '' } };
  const host = el('div', { class: 'ws-dash' });
  root.replaceChildren(host);

  async function refresh() {
    if (state.loading) return;
    state.loading = true;
    state.error = '';
    render();
    try {
      const books = await load();
      state.model = dashboardModel(books);
      state.links = linksModel(books);
      state.people = peopleModel(state.model.records, state.model.forms);
      // «Оновлює дані сама · дата» (EasyFLY → колектив, 2б): помітки з профілю за ключем особи.
      const marks = selfUpdates ? await Promise.resolve(selfUpdates()).catch(() => ({})) : {};
      state.people = state.people.map(person => (marks?.[person.id] ? { ...person, selfUpdate: marks[person.id] } : person));
      state.aircraft = aircraftModel(books, record => personKey(record.key));
      state.updated = updatedText();
    } catch (error) {
      state.error = String(error?.message ?? error ?? 'Не вдалося прочитати теку.');
    } finally {
      state.loading = false;
      render();
    }
    const card = pendingFocus && allCards().find(item => item.id === pendingFocus);
    pendingFocus = '';
    if (card) kpiAction(card)?.run();
  }

  function hero() {
    const totals = state.model?.totals;
    const sub = totals
      ? `Тека «${folderLabel}» · таблиць ${totals.files} · ${totals.persons ? `осіб ${totals.persons}` : `форм ${totals.forms}`}${state.aircraft.length ? ` · типів ПС ${state.aircraft.length}` : ''} · ${state.updated}`
      : `Тека «${folderLabel}»`;
    const chosen = EMBLEMS.find(item => item.id === state.emblem);
    // Відкрита картка льотного складу: у шапці звання й повне ім'я цієї людини і знак її підрозділу.
    const person = state.view === 'people' && state.peopleView.person ? state.people.find(item => item.id === state.peopleView.person) : null;
    const emblem = (person && EMBLEMS.find(item => item.id === person.unit)) || chosen;
    const title = person ? personTitle(person) : state.view === 'people' ? 'Льотний склад' : 'Основні показники';
    const line = person ? person.position || sub : sub;
    const label = person ? unitLabel(person, emblem) : emblem?.label;
    const emblemPick = emblemStore && el('select', {
      class: 'ws-input ws-dash-emblem-pick', 'aria-label': 'Знак підрозділу в шапці',
      onchange: event => {
        state.emblem = event.target.value;
        render();
        Promise.resolve(emblemStore.save(state.emblem)).catch(() => {});
      },
    }, el('option', { value: '', text: 'Без знака' }),
    EMBLEMS.map(item => el('option', { value: item.id, text: item.label, selected: item.id === chosen?.id })));
    const refreshButton = el('button', { type: 'button', class: 'ws-btn ws-primary', text: state.loading ? 'Читаю таблиці…' : 'Оновити', disabled: state.loading, onclick: refresh });
    if (!person && state.view !== 'people') {
      // Макет easyBASE (06.12.2026): банер теки (емблема в рамці, похила риска, назва теки), під ним —
      // заголовок «Основні показники» з підписом, гаслом і «Оновити».
      const banner = el('header', { class: `ws-dash-hero has-art is-banner${emblem ? ` is-unit is-${emblem.id}` : ''}`, style: emblem ? `--unit-art:url("${emblem.hero}")` : null },
        el('div', { class: 'ws-dash-hero-main' },
          emblemStore ? unitBadge(emblem) : el('span', { class: 'ws-dash-frame' }, el('img', { class: 'ws-dash-emblem', src: emblem ? emblem.src : BASE_MARK, alt: '' })),
          el('span', { class: 'ws-dash-slash', 'aria-hidden': 'true' }),
          el('div', { class: 'ws-dash-hero-text' }, bannerTitleNode(label))));
      const head = el('div', { class: 'ws-dash-head' },
        el('div', { class: 'ws-dash-head-text' }, el('h2', { text: title }), totals ? el('p', { text: line.replace(/^Тека «[^»]*» · /, '') }) : null),
        el('div', { class: 'ws-dash-hero-side' }, el('span', { class: 'ws-dash-motto', text: 'Дані — з ваших таблиць' }), refreshButton));
      return [banner, head];
    }
    return [el('header', { class: `ws-dash-hero has-art${emblem ? ` is-unit is-${emblem.id}` : ''}`, style: emblem ? `--unit-art:url("${emblem.hero}")` : null },
      el('div', { class: 'ws-dash-hero-main' },
        emblem ? el('img', { class: 'ws-dash-emblem', src: emblem.src, alt: `Знак: ${emblem.label}` }) : null,
        el('div', { class: 'ws-dash-hero-text' }, label ? el('span', { class: 'ws-dash-unit', text: label }) : null, person ? personHeading('h2', person, 'is-person') : el('h2', { text: title }), el('p', { text: line }))),
      el('div', { class: 'ws-dash-hero-side' },
        emblemPick,
        el('span', { class: 'ws-dash-motto', text: 'Дані — з ваших таблиць' }),
        refreshButton))];
  }

  /** Знак бригади в рамці банера (замість емблеми easyBASE): клік відкриває вибір — відомі знаки, свій з файла, без знака. */
  function unitBadge(emblem) {
    const custom = state.emblem === CUSTOM_EMBLEM && state.emblemImage;
    const src = emblem ? emblem.src : custom ? state.emblemImage : '';
    const badge = el('button', { type: 'button', class: `ws-dash-frame ws-dash-badge${src ? '' : ' is-empty'}`, 'aria-haspopup': 'true', 'aria-expanded': String(state.pickingEmblem),
      title: 'Змінити знак бригади', 'aria-label': src ? 'Знак бригади: змінити' : 'Додати знак бригади',
      onclick: () => { state.pickingEmblem = !state.pickingEmblem; render(); } },
    src ? el('img', { class: 'ws-dash-emblem', src, alt: emblem ? `Знак: ${emblem.label}` : 'Знак бригади' }) : el('span', { class: 'ws-dash-badge-add', text: '+ знак', 'aria-hidden': 'true' }));
    if (!state.pickingEmblem) return el('div', { class: 'ws-dash-badge-wrap' }, badge);
    const choose = id => {
      state.emblem = id;
      state.pickingEmblem = false;
      render();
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
          render();
        }
      } });
    const option = (text, img, onclick, current) => el('button', { type: 'button', class: `ws-dash-badge-option${current ? ' is-current' : ''}`, onclick },
      img ? el('img', { src: img, alt: '' }) : el('span', { class: 'ws-dash-badge-none', 'aria-hidden': 'true' }), el('span', { text }));
    const menu = el('div', { class: 'ws-dash-badge-menu', role: 'menu' },
      EMBLEMS.map(item => option(item.label, item.src, () => choose(item.id), item.id === state.emblem)),
      state.emblemImage ? option('Свій знак', state.emblemImage, () => choose(CUSTOM_EMBLEM), state.emblem === CUSTOM_EMBLEM) : null,
      option('Завантажити свій…', '', () => file.click(), false),
      option('Без знака', '', () => choose(''), !state.emblem),
      file);
    // Меню поза обрізанням банера: fixed під знаком; прокрутка чи клік поза меню його закривають.
    requestAnimationFrame(() => {
      const box = badge.getBoundingClientRect();
      menu.style.top = `${Math.round(box.bottom + 8)}px`;
      menu.style.left = `${Math.round(box.left)}px`;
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

  /** Банер: великий заголовок «Кабінет», над ним дрібно — від чийого імені працюєте (вільний текст,
   *  кнопка ✎; порожньо — назва теки). */
  function bannerTitleNode(unit = '') {
    // Підпис над «Кабінетом»: від чийого імені, а якщо не задано — назва вибраного знака.
    const role = bannerTitle(state.title) || unit || '';
    const heading = el('h2', { class: 'ws-dash-folder', text: CABINET_TITLE });
    if (!titleStore) return el('div', { class: 'ws-dash-title' }, role ? el('span', { class: 'ws-dash-role', text: role }) : null, heading);
    if (!state.editingTitle) {
      return el('div', { class: 'ws-dash-title' },
        el('div', { class: 'ws-dash-title-row' },
          role ? el('span', { class: 'ws-dash-role', text: role }) : null,
          el('button', { type: 'button', class: 'ws-dash-title-edit', text: '✎', title: 'Змінити: від чийого імені працюєте', 'aria-label': 'Змінити підпис кабінету',
            onclick: () => { state.editingTitle = true; render(); host.querySelector('.ws-dash-title-input')?.focus(); } })),
        heading);
    }
    const listId = 'ws-dash-title-options';
    const input = el('input', { class: 'ws-input ws-dash-title-input', type: 'text', value: state.title, maxlength: String(BANNER_TITLE_MAX), list: listId,
      'aria-label': 'Від чийого імені працюєте',
      onkeydown: event => {
        if (event.key === 'Enter') { event.preventDefault(); save(); }
        if (event.key === 'Escape') { event.preventDefault(); cancel(); }
      } });
    const save = () => {
      const raw = input.value.replace(/\s+/g, ' ').trim();
      state.title = raw.slice(0, BANNER_TITLE_MAX);
      state.editingTitle = false;
      render();
      Promise.resolve(titleStore.save(state.title)).catch(() => {});
    };
    const cancel = () => { state.editingTitle = false; render(); };
    return el('div', { class: 'ws-dash-title' }, el('div', { class: 'ws-dash-title-form' },
      input,
      el('datalist', { id: listId }, BANNER_TITLE_SUGGESTIONS.map(text => el('option', { value: text }))),
      el('button', { type: 'button', class: 'ws-btn ws-primary', text: 'Зберегти', onclick: save }),
      el('button', { type: 'button', class: 'ws-btn', text: 'Скасувати', onclick: cancel }),
      ), heading);
  }

  function filesBlock(model) {
    return el('section', { class: 'ws-dash-card ws-dash-panel', id: 'ws-dash-files' },
      el('header', {}, el('h3', { text: 'Стан таблиць' }), el('small', { text: 'Що EasyWAR прочитав у теці' })),
      el('ul', { class: 'ws-dash-files' }, model.files.map(file => clickable(el('li', {},
        el('span', { class: `ws-dash-dot tone-${file.state.tone}`, 'aria-hidden': 'true' }),
        el('div', {}, el('b', { text: file.name }), el('small', { text: file.error || `${file.kinds} · записів ${file.records}${file.vacant ? ` · вакант ${file.vacant}` : ''}` })),
        el('span', { class: `ws-dash-chip tone-${file.state.tone}`, text: file.state.label })),
      onOpenFile && file.openable && (() => onOpenFile(file.name)), 'Відкрити файл'))));
  }

  function journalBlock(model) {
    return el('section', { class: 'ws-dash-card ws-dash-panel' },
      el('header', {}, el('h3', { text: 'Журнал записів' }), el('small', { text: 'Останні внесення через EasyWAR' })),
      model.journal.length
        ? el('ol', { class: 'ws-dash-journal' }, model.journal.map(entry => clickable(el('li', {},
            el('time', { text: entry.when }),
            el('div', {}, el('b', { text: entry.key || '—' }), el('small', { text: `${entry.fileName} · ${entry.sheet}` })),
            el('span', { class: 'ws-dash-chip tone-neutral', text: `клітинок ${entry.cells}` })),
          onOpenRecord && (() => onOpenRecord({ fileName: entry.fileName, sheet: entry.sheet, key: entry.key })), 'Відкрити запис')))
        : el('p', { class: 'ws-dash-empty', text: 'Записів через EasyWAR ще не було.' }));
  }

  function attentionBlock(model) {
    return el('section', { class: 'ws-dash-card ws-dash-panel', id: 'ws-dash-attention' },
      el('header', {}, el('h3', { text: 'Потребує уваги' }), el('small', { text: 'ЛЛК: понад 12 міс. від дати в графі або спливає за 30 днів' })),
      el('ol', { class: 'ws-dash-journal' }, model.attention.slice(0, 15).map(item => clickable(el('li', {},
        el('time', { text: item.date }),
        el('div', {}, el('b', { text: item.key }), el('small', { text: `${item.what} до ${item.due} · ${item.fileName} · ${item.sheet}` })),
        onOpenRecord
          ? el('button', { type: 'button', class: `ws-dash-chip tone-${item.tone} ws-dash-chip-btn`, text: item.status, title: 'Відкрити запис', onclick: () => onOpenRecord(item) })
          : el('span', { class: `ws-dash-chip tone-${item.tone}`, text: item.status })), onOpenRecord && (() => onOpenRecord(item)), 'Відкрити запис'))),
      model.attention.length > 15 ? el('p', { class: 'ws-dash-empty', text: `І ще ${model.attention.length - 15}.` }) : null);
  }

  /** Кнопка-чип запису в іншій таблиці: «значення — файл · аркуш», клік відкриває запис. */
  function entryChip(entry, text, tone = 'neutral') {
    const label = `${text ? `${text} — ` : ''}${entry.fileName} · ${entry.sheet}`;
    return onOpenRecord
      ? el('button', { type: 'button', class: `ws-dash-chip tone-${tone} ws-dash-chip-btn ws-dash-link`, text: label, title: `Відкрити запис «${entry.key}»`, onclick: () => onOpenRecord(entry) })
      : el('span', { class: `ws-dash-chip tone-${tone} ws-dash-link`, text: label });
  }

  function linksBlock(links) {
    const shown = filterConflicts(links.conflicts, state.linkField);
    const rows = shown.slice(0, LINK_CONFLICT_LIMIT);
    const picker = el('select', {
      class: 'ws-input ws-dash-form', 'aria-label': 'Графа розбіжностей',
      onchange: event => { state.linkField = event.target.value; renderLinks(); },
    }, el('option', { value: '', text: `Усі графи — ${links.conflicts.length}` }),
    links.fields.map(item => el('option', { value: item.id, text: `${item.label} — ${item.count}`, selected: item.id === state.linkField })));
    return el('section', { class: 'ws-dash-card ws-dash-base', id: 'ws-dash-links' },
      el('header', {}, el('h3', { text: 'Зв\u2019язки між таблицями' }),
        el('small', { text: `Та сама особа (прізвище + ініціали) у кількох таблицях: ${links.linked.length} з ${links.people}. Розбіжності — графи, де таблиці кажуть різне; клік по значенню відкриває запис.` })),
      el('div', { class: 'ws-dash-linkpairs' }, links.pairs.map(pair => el('span', { class: 'ws-dash-chip', text: `${pair.a} ↔ ${pair.b} · осіб ${pair.people}` }))),
      links.conflicts.length
        ? [el('div', { class: 'ws-lib-searchbar' }, picker),
          el('div', { class: 'ws-dash-table-wrap' }, el('table', { class: 'ws-dash-table' },
            el('thead', {}, el('tr', {}, ['Особа', 'Графа', 'Що в таблицях'].map(text => el('th', { scope: 'col', text })))),
            el('tbody', {}, rows.map(item => el('tr', {},
              el('td', { text: item.key }),
              el('td', { text: item.label }),
              el('td', {}, el('div', { class: 'ws-dash-linkvals' }, item.variants.flatMap(variant => variant.entries.map(entry =>
                entryChip(entry, variant.text, variant.suspect ? 'bad' : 'warn'))))))))))]
        : el('p', { class: 'ws-dash-empty', text: 'Спільні графи (дата народження, звання, наліт) у таблицях збігаються.' }),
      links.duplicates.length
        ? el('div', { class: 'ws-dash-linkdups' }, el('h4', { text: `Двічі в одній таблиці — ${links.duplicates.length}` }),
          el('ul', { class: 'ws-dash-linklist' }, links.duplicates.map(item => el('li', {}, el('b', { text: item.key }),
            el('div', { class: 'ws-dash-linkvals' }, item.entries.map(entry => entryChip(entry, `рядок ${entry.row}`)))))))
        : null,
      links.linked.length
        ? el('details', { class: 'ws-dash-linkall' }, el('summary', { text: `Усі зв\u2019язки — осіб ${links.linked.length}` }),
          el('ul', { class: 'ws-dash-linklist' }, links.linked.map(item => el('li', {}, el('b', { text: item.key }),
            el('div', { class: 'ws-dash-linkvals' }, item.entries.map(entry => entryChip(entry, '')))))))
        : null);
  }

  function renderLinks() {
    const old = host.querySelector('#ws-dash-links');
    if (old && state.links) old.replaceWith(linksBlock(state.links));
  }

  function aircraftBlock(types) {
    return el('section', { class: 'ws-dash-card ws-dash-base', id: 'ws-dash-aircraft' },
      el('header', {}, el('h3', { text: 'Типи повітряних суден' }),
        el('small', { text: 'З граф «Наліт по типах» і «Тип літака / вертольоту»: скільки осіб літає на типі й їхній наліт на ньому. Клік — ці особи в «Базі даних».' })),
      el('div', { class: 'ws-dash-types' }, summaryCard(aircraftSummary(types, state.model?.records ?? [])), types.map(type => clickable(el('article', { class: `ws-dash-type${AIRCRAFT_ART[type.art] ? '' : ' no-art'}`, 'aria-label': `${type.name}: осіб ${type.people}` },
        AIRCRAFT_ART[type.art]
          ? el('span', { class: 'ws-dash-type-art', style: `--art:url("${AIRCRAFT_ART[type.art]}")`, 'aria-hidden': 'true' })
          : el('span', { class: 'ws-dash-type-art is-icon', 'aria-hidden': 'true' }, icon(type.kind === 'heli' ? 'heli' : 'plane')),
        el('h4', { text: type.name }),
        el('strong', { text: String(type.people) }), el('small', { text: 'осіб' }),
        el('p', { text: type.withHours ? `наліт на типі ${type.hours.toLocaleString('uk-UA')} год` : 'нальоту не вказано' })),
      () => pick(aircraftFacet(type.id)), `Показати осіб, що літають на ${type.name}`))));
  }

  function summaryCard(summary) {
    return el('article', { class: 'ws-dash-type is-summary', 'aria-label': `Разом: типів ${summary.types}, осіб ${summary.people}` },
      el('span', { class: 'ws-dash-type-art is-icon', 'aria-hidden': 'true' }, icon('plane')),
      el('h4', { text: 'Разом' }),
      el('strong', { text: String(summary.types) }), el('small', { text: 'типів' }),
      el('p', { text: `осіб ${summary.people} · ${summary.hours.toLocaleString('uk-UA')} год` }));
  }

  /** «Записи і наліт за розділами»: смуга зайнятих і вакантних посад та наліт розділу праворуч. */
  function sectionsBlock(model) {
    const rows = model.sections;
    const none = model.noSection.records + model.noSection.vacant;
    return el('section', { class: 'ws-dash-card ws-dash-panel ws-dash-sections', id: 'ws-dash-sections' },
      el('header', {}, el('h3', { text: model.flightKnown ? 'Записи і наліт за розділами' : 'Записи за розділами' }),
        el('small', { text: 'Зайняті посади, вакантні (світліше) і загальний наліт осіб розділу. Клік — записи розділу в «Базі даних».' })),
      none
        ? el('div', { class: 'ws-dash-strip' }, el('span', { text: `${none} ${none === 1 ? 'запис' : 'записів'} без розділу` }),
          el('button', { type: 'button', class: 'ws-btn', text: 'Розподілити', title: 'Показати записи без розділу в «Базі даних»',
            onclick: () => pick({ type: 'section', value: 'Без розділу', label: 'Розділ: Без розділу' }) }))
        : null,
      rows.length
        ? el('ol', { class: 'ws-dash-srows' }, rows.map(row => {
          const part = sectionShare(row, rows);
          return clickable(el('li', {},
            el('b', { text: row.section, title: row.section }),
            el('span', { class: 'ws-dash-strack' }, el('i', { class: 'is-ok', style: `width:${part.occupied}%` }), el('i', { class: 'is-vacant', style: `width:${part.vacant}%` })),
            el('span', { class: 'ws-dash-scount', text: row.vacant ? `${row.records} + ${row.vacant}` : String(row.records) }),
            model.flightKnown ? el('span', { class: 'ws-dash-shours', text: row.hours == null ? '—' : `${row.hours.toLocaleString('uk-UA', { maximumFractionDigits: 0 })} год` }) : null),
          () => pick({ type: 'section', value: row.section, label: `Розділ: ${row.section}` }), `Показати записи розділу «${row.section}»`);
        }))
        : el('p', { class: 'ws-dash-empty', text: 'У формах немає розділів.' }));
  }

  /** «Укомплектованість»: кільце й вакансії за розділами. */
  function staffingBlock(model) {
    const staffing = model.staffing;
    return el('section', { class: 'ws-dash-card ws-dash-panel ws-dash-staffing', id: 'ws-dash-staffing' },
      el('header', {}, el('h3', { text: 'Укомплектованість' }), el('small', { text: 'Зайняті й вакантні посади' })),
      el('div', { class: 'ws-dash-staffing-body' }, staffingDonut(staffing),
        el('ul', { class: 'ws-dash-legend' },
          clickable(el('li', {}, el('i', { class: 'is-ok' }), el('span', { text: 'Зайнято' }), el('b', { text: String(staffing.occupied) })),
            () => pick({ type: 'people', value: '', label: 'Зайняті посади' }), 'Показати зайняті посади'),
          clickable(el('li', {}, el('i', { class: 'is-vacant' }), el('span', { text: 'Вакантно' }), el('b', { text: String(staffing.vacant) })),
            staffing.vacant ? () => pick({ type: 'vacant', value: '', label: 'Лише вакантні' }) : null, 'Показати вакантні посади'))),
      staffing.bySection.length
        ? el('ol', { class: 'ws-dash-journal ws-dash-vacancies' }, staffing.bySection.slice(0, 8).map(row => clickable(el('li', {},
          el('span', { class: 'ws-dash-dot tone-warn', 'aria-hidden': 'true' }),
          el('div', {}, el('b', { text: row.section }), el('small', { text: `посад ${row.total}` })),
          el('span', { class: 'ws-dash-chip tone-warn', text: `вакант ${row.vacant}` })),
        () => pick({ type: 'section', value: row.section, label: `Розділ: ${row.section}` }, { vacantOnly: true }), `Показати вакантні посади розділу «${row.section}»`)))
        : el('p', { class: 'ws-dash-empty', text: 'Вакантних посад немає.' }));
  }

  function allCards() {
    const cards = [...(state.model?.kpis ?? [])];
    if (state.links?.linked.length) cards.push(linksCard(state.links));
    return cards;
  }

  function formTable(model, form, rows) {
    const table = formTableModel(form.columns, rows);
    const keyColumns = table.columns.filter(column => column.key).length;
    const span = table.columns.length + 1;
    const headTop = [];
    const headBottom = [];
    for (let index = 0; index < table.columns.length; index += 1) {
      const column = table.columns[index];
      const cls = `is-${column.align}${index === 0 ? ' is-sticky' : ''}`;
      if (!column.group || !table.twoRows) {
        headTop.push(el('th', { scope: 'col', class: cls, rowspan: table.twoRows ? '2' : null, text: column.label, title: column.label }));
        continue;
      }
      let count = 1;
      while (table.columns[index + count]?.group === column.group) count += 1;
      headTop.push(el('th', { scope: 'colgroup', class: 'is-group', colspan: String(count), text: column.group, title: column.group }));
      for (const child of table.columns.slice(index, index + count)) headBottom.push(el('th', { scope: 'col', class: `is-${child.align}`, text: child.sub, title: child.label }));
      index += count - 1;
    }
    const actionHead = el('th', { scope: 'col', rowspan: table.twoRows ? '2' : null, text: '' });
    return el('table', { class: `ws-dash-table is-form${table.twoRows ? ' has-groups' : ''}` },
      el('thead', {}, el('tr', {}, headTop, actionHead), table.twoRows ? el('tr', { class: 'is-sub' }, headBottom) : null),
      table.groups.map(group => el('tbody', {},
        table.groups.length > 1 || group.title !== 'Без розділу'
          ? el('tr', { class: 'ws-dash-section-row' }, el('th', { scope: 'rowgroup', colspan: String(span) },
            el('div', { class: 'ws-dash-section-label' }, el('span', { text: group.title }), el('small', { text: `записів ${group.records.length}` }))))
          : null,
        group.records.map(record => clickable(el('tr', { class: record.vacant ? 'is-vacant' : '' },
          table.columns.map((column, index) => {
            const text = formCellText(column, record, keyColumns);
            return el('td', { class: `is-${column.align}${index === 0 ? ' is-sticky' : ''}${column.align === 'mark' && text ? ' has-mark' : ''}`, title: text.length > 24 ? text : null },
              column.align === 'mark' && text ? el('span', { class: 'ws-dash-mark', text }) : text);
          }),
          el('td', {}, onOpenRecord
            ? el('button', { type: 'button', class: 'ws-btn ws-dash-open', text: openText(record), onclick: event => { event.stopPropagation(); onOpenRecord(record); } })
            : null)), onOpenRecord && (() => onOpenRecord(record)), 'Відкрити запис')))));
  }

  function recordsBlock(model) {
    const form = model.forms.find(item => item.id === state.formId) ?? null;
    const filtered = filterDashboardRecords(model.records, state);
    const rows = filtered.slice(0, RECORD_LIMIT);
    const picker = el('select', {
      class: 'ws-input ws-dash-form', 'aria-label': 'Форма для таблиці',
      onchange: event => { state.formId = event.target.value; renderRecords(); },
    }, el('option', { value: '', text: 'Усі форми (коротко)' }),
    model.forms.map(item => el('option', { value: item.id, text: `${item.label} — граф ${item.columns.length}`, selected: item.id === state.formId })));
    const search = el('input', {
      class: 'ws-input', type: 'search', placeholder: state.formId ? 'Пошук у всіх графах форми' : 'Пошук: ПІБ, розділ, файл', value: state.query, 'aria-label': 'Пошук у базі записів',
      oninput: event => {
        state.query = event.target.value;
        renderRecords();
      },
    });
    const vacant = el('label', { class: 'ws-lib-check' },
      el('input', { type: 'checkbox', checked: state.vacantOnly, onchange: event => { state.vacantOnly = event.target.checked; renderRecords(); } }),
      'Лише вакантні');
    const body = el('tbody', {}, rows.map(record => clickable(el('tr', { class: record.vacant ? 'is-vacant' : '' },
      el('td', { text: record.key }),
      el('td', { text: record.section }),
      el('td', { text: record.kindLabel }),
      el('td', { text: `${record.fileName} · ${record.sheet}` }),
      el('td', {}, onOpenRecord
        ? el('button', { type: 'button', class: 'ws-btn ws-dash-open', text: openText(record), onclick: () => onOpenRecord(record) })
        : null)), onOpenRecord && (() => onOpenRecord(record)), 'Відкрити запис')));
    return el('section', { class: 'ws-dash-card ws-dash-base', id: 'ws-dash-base' },
      el('header', {}, el('h3', { text: 'База даних' }),
        el('small', { text: `Показано ${rows.length} з ${filtered.length}${filtered.length > RECORD_LIMIT ? ' · уточніть пошук' : ''}` })),
      state.facet
        ? el('div', { class: 'ws-dash-facet' }, el('span', { text: `Фільтр: ${state.facet.label} · ${facetCountText(filtered)}` }),
          addButton(filtered),
          el('button', { type: 'button', class: 'ws-btn', text: 'Скинути ✕', onclick: () => { state.facet = null; renderRecords(); } }))
        : null,
      el('div', { class: 'ws-lib-searchbar' }, picker, search, vacant),
      el('div', { class: 'ws-dash-table-wrap' },
        form
          ? formTable(model, form, rows)
          : el('table', { class: 'ws-dash-table' },
            el('thead', {}, el('tr', {}, ['ПІБ / запис', 'Розділ', 'Форма', 'Файл · аркуш', ''].map(text => el('th', { scope: 'col', text })))),
            body)));
  }

  /** Фільтр з кліку: скинути форму й пошук, перебудувати «Базу даних» і прокрутити до неї. */
  function pick(facet, { vacantOnly = false } = {}) {
    state.facet = facet;
    state.formId = '';
    state.query = '';
    state.vacantOnly = vacantOnly;
    renderRecords();
    scrollTo('#ws-dash-base');
  }

  function scrollTo(selector) {
    host.querySelector(selector)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  function kpiAction(card) {
    switch (card.id) {
      case 'files': return { run: () => scrollTo('#ws-dash-files'), label: 'Показати стан таблиць' };
      case 'records': return { run: () => (onView ? onView('people') : setView('people')), label: 'Відкрити льотний склад' };
      case 'vacant': return { run: () => pick({ type: 'vacant', value: '', label: 'Лише вакантні' }), label: 'Показати вакантні посади' };
      case 'fuel': return { run: () => pick({ type: 'fuel', value: '', label: 'Записи ПММ' }), label: 'Показати записи ПММ' };
      case 'medical': return { run: () => scrollTo('#ws-dash-attention'), label: 'Показати, у кого спливає ЛЛК' };
      case 'marks': return { run: () => scrollTo('[data-chart="marks"]'), label: 'Показати позначки за графами' };
      case 'flight': return { run: () => scrollTo('#ws-dash-sections'), label: 'Показати наліт за розділами' };
      case 'links': return { run: () => scrollTo('#ws-dash-links'), label: 'Показати зв\u2019язки й розбіжності між таблицями' };
      default: return null;
    }
  }

  /** Фільтр за розділом: «+ Додати особу» відкриває форму нового запису в цьому розділі. */
  function addButton(filtered) {
    if (!onAddRecord || state.facet?.type !== 'section') return null;
    const template = [...filtered].reverse().find(record => record.writable && !record.fuel && (record.section === state.facet.value || record.section.startsWith(`${state.facet.value} · `)));
    if (!template) return null;
    return el('button', {
      type: 'button', class: 'ws-btn ws-primary', text: '+ Додати особу',
      title: `Нові рядки з'являться у «${template.fileName}» після «${template.key}»`,
      onclick: () => onAddRecord({ fileName: template.fileName, sheet: template.sheet, row: template.row, key: template.key, section: template.section }),
    });
  }

  function renderRecords() {
    const old = host.querySelector('#ws-dash-base');
    if (!old || !state.model) return;
    const hadFocus = document.activeElement?.type === 'search';
    const next = recordsBlock(state.model);
    old.replaceWith(next);
    if (hadFocus) {
      const input = next.querySelector('input[type="search"]');
      input.focus();
      input.setSelectionRange(state.query.length, state.query.length);
    }
  }

  function peopleNode() {
    const emblem = EMBLEMS.find(item => item.id === state.emblem) ?? null;
    return peopleView({ people: state.people, links: state.links, view: state.peopleView, emblem, emblems: EMBLEMS, art: AIRCRAFT_ART, rerender: renderPeople, onOpenRecord });
  }

  /** Перебудувати картки осіб, не гублячи курсор у пошуку. */
  function renderPeople() {
    const old = host.querySelector('#ws-dash-people');
    if (!old) return;
    // Відкрили чи закрили картку: змінюється й шапка.
    if ((old.dataset.person ?? '') !== (state.peopleView.person ?? '')) {
      render();
      return;
    }
    const hadFocus = document.activeElement?.type === 'search' && old.contains(document.activeElement);
    const next = peopleNode();
    old.replaceWith(next);
    const input = hadFocus && next.querySelector('input[type="search"]');
    if (input) {
      input.focus();
      input.setSelectionRange(state.peopleView.query.length, state.peopleView.query.length);
    }
  }

  function setView(next) {
    const value = next === 'people' ? 'people' : 'stats';
    if (value === state.view) return;
    state.view = value;
    render();
  }

  function render() {
    const parts = hero();
    if (state.error) parts.push(el('p', { class: 'ws-lib-message', 'data-tone': 'error', role: 'status', text: state.error }));
    const model = state.model;
    if (!model) {
      parts.push(el('p', { class: 'ws-lib-note', text: state.loading ? 'EasyWAR читає таблиці теки…' : 'Натисніть «Оновити», щоб прочитати таблиці.' }));
      host.replaceChildren(...parts);
      return;
    }
    if (state.view === 'people') {
      parts.push(peopleNode());
      host.replaceChildren(...parts);
      return;
    }
    // Щільна сітка 6 у ряд (макет easyBASE): остання картка неповного ряду розтягується до краю.
    const cards = allCards().map(card => kpiCard(card, kpiAction(card)));
    const rest = cards.length % 6;
    if (rest && cards.length > 6) cards.at(-1).style.gridColumn = `span ${7 - rest}`;
    parts.push(el('div', { class: 'ws-dash-kpis' }, cards));
    if (model.empty) {
      parts.push(el('p', { class: 'ws-lib-note', text: 'У таблицях теки EasyWAR не знайшов форм із записами (особовий список, рівень підготовки, ПММ). Діаграми з’являться, коли такі форми будуть у теці.' }));
    }
    const charts = model.charts.map(chart => chartCard(chart, pick));
    if (state.aircraft.length) parts.push(aircraftBlock(state.aircraft));
    if (model.records.length) parts.push(el('div', { class: 'ws-dash-split' }, sectionsBlock(model), staffingBlock(model)));
    if (charts.length) parts.push(el('div', { class: 'ws-dash-grid' }, charts.map(item => item.card)));
    if (model.attention.length) parts.push(el('div', { class: 'ws-dash-pair' }, attentionBlock(model), journalBlock(model)), filesBlock(model));
    else parts.push(el('div', { class: 'ws-dash-pair' }, filesBlock(model), journalBlock(model)));
    if (state.links?.linked.length) parts.push(linksBlock(state.links));
    if (model.records.length) parts.push(recordsBlock(model));
    host.replaceChildren(...parts);
    for (const item of charts) item.mount();
  }

  render();
  if (titleStore) {
    Promise.resolve(titleStore.load()).then(text => {
      if (text && text !== state.title && !state.editingTitle) { state.title = text; render(); }
    }).catch(() => {});
  }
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
  return { refresh, setView };
}
