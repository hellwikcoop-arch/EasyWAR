// Картки льотного складу теки (вкладка «Таблиці» → «Льотний склад»): сітка карток з прізвищем, званням і посадою,
// пошук, розділи, алфавіт; натиск на картку — усі записи цієї людини в таблицях теки, з яких
// можна відкрити потрібний. Дані дає tables-people-core.js; тут лише DOM через createElement і
// textContent. Монтує дашборд теки (tables-dashboard.js), який уже прочитав таблиці.
import { aircraftName } from './tables-aircraft-core.js';
import { hoursText } from './tables-dashboard-core.js';
import { filterPeople, groupLeader, letterOf, personModules, staffGroups, staffTree, personSubunit, personTabs, groupBySubunit, groupByRole, orderItems, ageText, PERSON_TABS, personTitle, rankFull, rankInsignia } from './tables-people-core.js';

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

/** Підпис над ім'ям: ескадрилья чи інший підрозділ людини; невідомий — назва знака. */
export function unitLabel(person, emblem) {
  return personSubunit(person) || emblem?.label || '';
}

/** Звання дрібніше й прізвище, ім'я, по батькові в одному рядку. */
export function personHeading(tag, person, className = '') {
  const rank = rankFull(person.rank);
  return el(tag, { class: `ws-person-title${className ? ` ${className}` : ''}`, title: personTitle(person) },
    rank ? el('small', { class: 'ws-person-rank', text: rank }) : null,
    el('span', { class: 'ws-person-name', text: [person.surname, person.rest].filter(Boolean).join(' ') }));
}

const tablesText = count => (count === 1 ? 'в 1 таблиці' : `у ${count} таблицях`);

/**
 * Вигляд «Льотний склад». `view` — стан, що живе в дашборді: { query, section, letter, attention, linked, person }.
 * `rerender()` — перебудувати вигляд після зміни стану; `onOpenRecord(entry)` — відкрити запис у формі.
 * `filters` — фільтри дашборда easyBASE: { chips: вузол смужки фільтрів, only: Set записів (entryRef), що лишилися
 * після них, або null, note: «На цій вкладці не діють фільтри: …» або null }.
 */
export function peopleView({ people = [], links = null, view, emblem = null, emblems = [], art = {}, rerender, onOpenRecord, filters = null }) {
  // Знак — підрозділу самої особи (з назви аркуша чи розділу); невідомий — обраний у шапці.
  const emblemOf = item => emblems.find(entry => entry.id === item.unit) ?? emblem;
  const person = view.person && people.find(item => item.id === view.person);
  if (person) return personSheet(person, { links, view, emblem: emblemOf(person), art, rerender, onOpenRecord });

  const filtered = filterPeople(people, { ...view, section: '', only: filters?.only ?? null });
  const set = patch => { Object.assign(view, patch); rerender(); };
  const toggle = (key, text) => el('button', {
    type: 'button', class: view[key] ? 'ws-btn ws-primary' : 'ws-btn', text, 'aria-pressed': String(Boolean(view[key])),
    onclick: () => set({ [key]: !view[key], letter: '' }),
  });
  const search = el('input', {
    type: 'search', class: 'ws-input ws-people-search', placeholder: 'Прізвище, звання, посада…', value: view.query, 'aria-label': 'Пошук особи', 'data-fk': 'people-search',
    oninput: event => set({ query: event.target.value, letter: '' }),
  });
  const openPerson = item => () => {
    view.person = item.id;
    rerender();
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };

  // Штат будується з усіх осіб (загони визначаються за порядком рядків), а показуються лише відфільтровані.
  const groups = staffGroups(people);
  const shownIds = new Set(filtered.map(item => item.id));
  const tree = staffTree(people, groups).map(squadron => ({
    ...squadron,
    people: squadron.people.filter(item => shownIds.has(item.id)),
    groups: squadron.groups.map(group => ({ ...group, people: group.people.filter(item => shownIds.has(item.id)) })),
  }));
  const squadron = tree.find(item => item.title === view.squadron) ?? null;
  const unit = squadron?.groups.find(item => item.title === view.unit) ?? null;
  const searching = Boolean(String(view.query ?? '').trim());

  const crumbs = el('nav', { class: 'ws-people-crumbs', 'aria-label': 'Штат' },
    el('button', { type: 'button', class: 'ws-people-crumb', text: 'Льотний склад', onclick: () => set({ squadron: '', unit: '', letter: '' }) }),
    squadron ? el('span', { class: 'ws-people-crumb-sep', text: '›' }) : null,
    squadron ? el('button', { type: 'button', class: 'ws-people-crumb', text: squadron.title, onclick: () => set({ unit: '', letter: '' }) }) : null,
    unit ? el('span', { class: 'ws-people-crumb-sep', text: '›' }) : null,
    unit ? el('strong', { class: 'ws-people-crumb', text: unit.title }) : null);

  const tile = (title, members, sub, onclick, emblemOf2 = null) => {
    const warn = members.filter(item => item.medical && item.medical.tone !== 'good').length;
    const mark = emblemOf2 ? emblemOf(members[0] ?? {}) : null;
    return el('button', { type: 'button', class: `ws-people-tile${members.length ? '' : ' is-empty'}`, onclick, disabled: members.length ? null : 'disabled' },
      mark?.src ? el('img', { class: 'ws-people-tile-mark', src: mark.src, alt: '' }) : null,
      el('strong', { class: 'ws-people-tile-title', text: title }),
      el('span', { class: 'ws-people-tile-count', text: String(members.length) }),
      sub ? el('small', { class: 'ws-people-tile-sub', text: sub }) : null,
      warn ? el('small', { class: 'ws-people-tile-warn', text: `ЛЛК/ПМО: уваги потребує ${warn}` }) : null);
  };

  const leaf = members => {
    const letters = [...new Set(members.map(letterOf))];
    const shown = view.letter ? members.filter(item => letterOf(item) === view.letter) : members;
    return [
      letters.length > 1
        ? el('nav', { class: 'ws-people-letters', 'aria-label': 'Перша літера прізвища' },
          el('button', { type: 'button', class: view.letter ? 'ws-people-letter' : 'ws-people-letter is-on', text: 'Усі', onclick: () => set({ letter: '' }) }),
          letters.map(letter => el('button', {
            type: 'button', class: letter === view.letter ? 'ws-people-letter is-on' : 'ws-people-letter', text: letter,
            'aria-pressed': String(letter === view.letter), onclick: () => set({ letter: letter === view.letter ? '' : letter }),
          })))
        : null,
      shown.length
        ? el('div', { class: 'ws-people-groups' }, groupByRole(shown).map(role => el('div', { class: 'ws-people-role' },
          el('h5', { class: 'ws-people-role-title', text: `${role.title} · ${role.people.length}` }),
          el('div', { class: 'ws-people-grid' }, role.people.map(item => personCard(item, emblemOf(item), art, openPerson(item)))))))
        : el('p', { class: 'ws-dash-empty', text: 'За цим пошуком нікого немає.' }),
    ];
  };

  let content;
  if (!people.length) {
    content = [el('p', { class: 'ws-dash-empty', text: 'У формах теки немає записів осіб.' })];
  } else if (searching && !unit) {
    // Пошук — по всьому льотному складу (або по ескадрильї), з ескадрильєю й загоном над групою.
    const scope = squadron ? [squadron] : tree;
    const blocks = scope.flatMap(item => item.groups.filter(group => group.people.length).map(group => ({ title: `${item.title} · ${group.title}`, people: group.people })));
    content = blocks.length
      ? [el('div', { class: 'ws-people-groups' }, blocks.map(block => el('section', { class: 'ws-people-group' },
        el('h4', { class: 'ws-people-group-title' }, el('span', { text: block.title }), el('small', { text: String(block.people.length) })),
        el('div', { class: 'ws-people-grid' }, block.people.map(item => personCard(item, emblemOf(item), art, openPerson(item)))))))]
      : [el('p', { class: 'ws-dash-empty', text: 'За цим пошуком нікого немає.' })];
  } else if (unit) {
    content = leaf(unit.people);
  } else if (squadron && squadron.groups.length === 1) {
    // Одна група (наприклад, «Управління бригади») — одразу люди, без проміжної плитки.
    content = leaf(squadron.groups[0].people);
  } else if (squadron) {
    content = [el('div', { class: 'ws-people-tiles' }, squadron.groups.map(group => tile(group.title, group.people,
      leaderLine(group.people),
      () => set({ unit: group.title, letter: '' }))))];
  } else {
    content = [el('div', { class: 'ws-people-tiles is-top' }, tree.map(item => tile(item.title, item.people,
      item.groups.length === 1 ? leaderLine(item.groups[0].people) : item.groups.map(group => group.title).join(' · '), () => set({ squadron: item.title, unit: '', letter: '' }), true)))];
  }

  return el('section', { class: 'ws-dash-card ws-people', id: 'ws-dash-people', 'data-person': '' },
    el('header', {}, el('h3', { text: 'Льотний склад' }),
      el('small', { text: `За штатом: ескадрилья → командування, загони й ланки → льотні посади. Натисніть картку людини — побачите всі її записи. Показано ${filtered.length} з ${people.length}.` })),
    el('div', { class: 'ws-lib-searchbar ws-people-bar' },
      search,
      toggle('attention', 'ЛЛК потребує уваги'),
      toggle('linked', 'У кількох таблицях')),
    filters?.chips ?? null,
    filters?.note ? el('p', { class: 'ws-lib-note ws-people-ignored', role: 'note', text: filters.note }) : null,
    crumbs,
    ...content);
}

/** Підпис плитки загону: його командир («Ком. ланки Тестенко»), інакше — посади. */
function leaderLine(members) {
  const leader = groupLeader(members);
  if (leader) return `${String(leader.position).replace(/\s+/g, ' ').trim()} ${leader.surname ?? ''}`.trim();
  return [...new Set(members.map(item => item.position).filter(Boolean))].slice(0, 3).join(', ');
}

/** Маленькі силуети типів, на яких літає особа (до `limit`; тип без силуету пропускається). */
function aircraftBadges(person, art, limit) {
  const types = person.aircraft.filter(id => art[id]).slice(0, limit);
  if (!types.length) return null;
  return el('span', { class: 'ws-people-craft', title: person.aircraft.map(aircraftName).join(', ') },
    types.map(id => el('span', { class: 'ws-people-craft-art', style: `--art:url("${art[id]}")`, role: 'img', 'aria-label': aircraftName(id) })));
}

const SVG_NS = 'http://www.w3.org/2000/svg';
// Ромб («зірка» на погонах офіцерів ЗСУ): квадрат, повернутий на 45°.
const STAR_POINTS = '0,-1 1,0 0,1 -1,0';

/** Знаки звання, як на погонах ЗСУ: ромби в ряд, у старших офіцерів — більші й над золотою смужкою. */
function rankStars(rank) {
  const insignia = rankInsignia(rank);
  if (!insignia) return null;
  const size = insignia.senior ? 6.5 : 5;
  const gap = insignia.senior ? 16 : 12.5;
  const width = gap * insignia.stars;
  const height = insignia.senior ? 20 : 12;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', `ws-people-rank${insignia.senior ? ' is-senior' : ''}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', insignia.title);
  const label = document.createElementNS(SVG_NS, 'title');
  label.textContent = insignia.title;
  svg.append(label);
  for (let index = 0; index < insignia.stars; index += 1) {
    const star = document.createElementNS(SVG_NS, 'polygon');
    star.setAttribute('points', STAR_POINTS);
    star.setAttribute('transform', `translate(${gap * index + gap / 2} ${size + 0.5}) scale(${size})`);
    svg.append(star);
  }
  if (insignia.senior) {
    const bar = document.createElementNS(SVG_NS, 'rect');
    bar.setAttribute('x', '1'); bar.setAttribute('y', String(height - 3.5));
    bar.setAttribute('width', String(width - 2)); bar.setAttribute('height', '2.5'); bar.setAttribute('rx', '1');
    svg.append(bar);
  }
  return svg;
}

function personCard(person, emblem, art, open) {
  const meta = [person.rank, person.position].filter(Boolean).join(' · ');
  const tags = [
    person.hours != null ? el('span', { class: 'ws-people-tag', text: `наліт ${hoursText(person.hours)}` }) : null,
    person.medical ? el('span', { class: `ws-people-tag tone-${person.medical.tone}`, text: person.medical.status }) : null,
    el('span', { class: `ws-people-tag${person.forms > 1 ? ' is-linked' : ''}`, text: tablesText(person.forms) }),
    // Частина 2б: пілот сам оновлює дані через EasyFLY → колектив.
    person.selfUpdate ? el('span', { class: 'ws-people-tag is-self', text: person.selfUpdate }) : null,
  ];
  return el('button', {
    type: 'button', class: `ws-people-card${person.medical && person.medical.tone !== 'good' ? ` tone-${person.medical.tone}` : ''}`,
    title: `Відкрити картку: ${person.name}`, onclick: open,
  },
  emblem
    ? el('img', { class: 'ws-people-emblem is-small', src: emblem.src, alt: '', 'aria-hidden': 'true' })
    : el('span', { class: 'ws-people-avatar', 'aria-hidden': 'true', text: person.initials }),
  el('span', { class: 'ws-people-main' },
    el('span', { class: 'ws-people-head' }, el('strong', { class: 'ws-people-surname', text: person.surname }), aircraftBadges(person, art, 2)),
    person.rest ? el('span', { class: 'ws-people-rest', text: person.rest }) : null,
    meta ? el('span', { class: 'ws-people-meta', text: meta }) : null),
  el('span', { class: 'ws-people-tags' }, tags),
  rankStars(person.rank));
}

function personSheet(person, { links, view, emblem, art = {}, rerender, onOpenRecord }) {
  const back = el('button', { type: 'button', class: 'ws-btn', text: '← Весь льотний склад', onclick: () => { view.person = ''; rerender(); } });
  // Ім'я, звання, знак і підрозділ уже в шапці дашборда; тут — головні показники й модулі з таблиць.
  const conflicts = (links?.conflicts ?? []).filter(item => item.person === person.id);
  const stat = (label, value, extra = {}) => el('div', { class: `ws-people-stat${extra.tone ? ` tone-${extra.tone}` : ''}` },
    el('span', { class: 'ws-people-stat-label', text: label }),
    el('strong', { class: 'ws-people-stat-value', text: value }),
    extra.note ? el('small', { text: extra.note }) : null);
  const types = person.aircraft.length
    ? el('div', { class: 'ws-people-stat is-types' },
      el('span', { class: 'ws-people-stat-label', text: person.aircraft.length === 1 ? 'Тип ПС' : 'Типи ПС' }),
      el('div', { class: 'ws-people-types' }, person.aircraft.slice(0, 4).map(id => el('figure', {},
        art[id] ? el('span', { class: 'ws-people-craft-art', style: `--art:url("${art[id]}")`, 'aria-hidden': 'true' }) : null,
        el('figcaption', { text: aircraftName(id) })))))
    : null;
  return el('section', { class: 'ws-dash-card ws-people ws-people-sheet', id: 'ws-dash-people', 'data-person': person.id },
    el('div', { class: 'ws-people-sheet-bar' }, back),
    el('div', { class: 'ws-people-stats' },
      stat('Загальний наліт', person.hours != null ? hoursText(person.hours) : '—', { note: person.hours != null ? 'годин' : 'не вказано' }),
      person.medical
        ? stat(person.medical.kind, person.medical.tone === 'good' ? 'дійсна' : person.medical.tone === 'bad' ? 'прострочено' : `${person.medical.next.kind} скоро`, {
          tone: person.medical.tone,
          note: `пройдено ${person.medical.text} · наступне: ${person.medical.next.kind} до ${person.medical.next.due}`,
        })
        : stat('ЛЛК', '—', { note: 'дати в таблицях немає' }),
      stat('Класність', person.klass || '—'),
      types,
      stat('Записів у таблицях', String(person.entries.length), { note: tablesText(person.forms) })),
    conflicts.length
      ? el('div', { class: 'ws-people-conflicts', role: 'note' },
        el('h4', { text: 'Таблиці кажуть різне — виправте вручну в потрібному записі' }),
        el('ul', {}, conflicts.map(item => el('li', {}, el('b', { text: `${item.label}: ` }),
          item.variants.map(variant => `${variant.text} (${variant.entries.map(entry => entry.fileName).join(', ')})`).join(' / ')))))
      : null,
    personTabsNode(person, view, rerender),
    el('div', { class: 'ws-people-sources' },
      el('span', { class: 'ws-people-stat-label', text: 'Звідки дані' }),
      person.entries.map(entry => el('span', { class: 'ws-people-source' },
        el('span', { text: `${entry.form} · рядок ${entry.row}` }),
        onOpenRecord ? el('button', { type: 'button', class: 'ws-btn', text: entry.writable ? 'Відкрити й змінити' : 'Відкрити', onclick: () => onOpenRecord(entry) }) : null))));
}

const MARK_YES = /^[+✓vV]$/;

/** Модуль особистої картки: графи, матриця «день/ніч × ПМУ/СМУ» або група з підмодулями. */
/** Клітинка «рівня»: «+» — ✓; місяць чи інша позначка — ✓ і позначка під ним; «-» чи порожньо — риска. */
function levelCell(value) {
  if (MARK_YES.test(value)) return el('td', { class: 'is-yes', title: value }, el('b', { text: '✓' }));
  if (!value || /^[-–—]$/.test(value)) return el('td', { class: 'is-empty', text: '—' });
  return el('td', { class: 'is-yes', title: value }, el('b', { text: '✓' }), el('small', { text: value }));
}

function pivotTable(module) {
  const header = module.header.map((row, level) => el('tr', {},
    level === 0 ? el('th', { class: 'is-corner', rowspan: String(module.header.length) }) : null,
    row.map(cell => el('th', {
      scope: cell.leaf ? 'col' : 'colgroup', colspan: cell.span > 1 ? String(cell.span) : null, rowspan: cell.rowspan > 1 ? String(cell.rowspan) : null,
      class: cell.leaf ? 'is-leaf' : 'is-group',
    }, el('span', { text: cell.text })))));
  return el('div', { class: 'ws-people-pivot-wrap' }, el('table', { class: 'ws-people-pivot' },
    el('thead', {}, header),
    el('tbody', {}, module.rows.map((row, r) => el('tr', {}, el('th', { scope: 'row', text: row }), module.cells[r].map(levelCell))))));
}

// Під показниками — вкладки «Особисті дані», «Підготовка», «Служба»; за замовчуванням «Підготовка».
function personTabsNode(person, view, rerender) {
  const tabs = personTabs(personModules(person));
  const names = PERSON_TABS.filter(name => tabs[name].length);
  if (!names.length) return null;
  const active = names.includes(view.personTab) ? view.personTab : (names.includes('Підготовка') ? 'Підготовка' : names[0]);
  return el('div', { class: 'ws-people-tabs-wrap' },
    el('div', { class: 'ws-people-tabs', role: 'tablist', 'aria-label': 'Розділи картки' },
      names.map(name => el('button', {
        type: 'button', role: 'tab', class: name === active ? 'ws-people-tab is-on' : 'ws-people-tab',
        'aria-selected': String(name === active), text: `${name} · ${tabs[name].length}`,
        onclick: () => { view.personTab = name; rerender(); },
      }))),
    el('div', { class: 'ws-people-modules', role: 'tabpanel', 'aria-label': active }, tabs[active].map(module => moduleCard(module))));
}

function moduleCard(module, nested = false) {
  const body = module.kind === 'pivot'
    ? pivotTable(module)
    : module.kind === 'matrix'
    ? el('table', { class: 'ws-people-matrix' },
      el('thead', {}, el('tr', {}, el('th', {}), module.cols.map(col => el('th', { scope: 'col', text: col.toLocaleUpperCase('uk') })))),
      el('tbody', {}, module.rows.map((row, r) => el('tr', {}, el('th', { scope: 'row', text: row }),
        module.cols.map((col, c) => {
          const value = module.cells[r][c];
          return el('td', { class: MARK_YES.test(value) ? 'is-yes' : value ? '' : 'is-empty', text: MARK_YES.test(value) ? '✓' : value || '—' });
        })))))
    : module.kind === 'group'
      ? el('div', { class: 'ws-people-module-parts' }, module.parts.map(part => moduleCard(part, true)))
      : el('dl', { class: 'ws-people-module-items' }, orderItems(module.title, module.items).map(item => {
        const age = /народж/i.test(item.label) ? ageText(item.value) : '';
        return el('div', {}, el('dt', { text: item.label }), el('dd', {}, item.value, age ? el('small', { text: ` · ${age}` }) : null));
      }));
  const wide = module.wide || (module.kind === 'pivot' && module.cols.length > 4);
  return el(nested ? 'div' : 'article', { class: `ws-people-module is-${module.kind}${nested ? ' is-nested' : ''}${wide ? ' is-wide' : ''}` },
    el('header', {}, el(nested ? 'h5' : 'h4', { text: module.title }),
      // Звідки дані — не підписом, а знаком «?»: наведіть, щоб побачити таблиці.
      !nested && module.sources?.length
        ? el('span', { class: 'ws-people-src', tabindex: '0', role: 'img', title: `З таблиць: ${module.sources.join('; ')}`, 'aria-label': `З таблиць: ${module.sources.join('; ')}`, text: '?' })
        : null),
    body);
}
