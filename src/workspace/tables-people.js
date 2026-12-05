// Картки льотного складу теки (вкладка «Таблиці» → «Льотний склад»): сітка карток з прізвищем, званням і посадою,
// пошук, розділи, алфавіт; натиск на картку — усі записи цієї людини в таблицях теки, з яких
// можна відкрити потрібний. Дані дає tables-people-core.js; тут лише DOM через createElement і
// textContent. Монтує дашборд теки (tables-dashboard.js), який уже прочитав таблиці.
import { aircraftName } from './tables-aircraft-core.js';
import { hoursText } from './tables-dashboard-core.js';
import { filterPeople, letterOf, PERSON_FACT_LIMIT, peopleSections, personSubunit, personTitle, rankFull } from './tables-people-core.js';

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
 */
export function peopleView({ people = [], links = null, view, emblem = null, emblems = [], art = {}, rerender, onOpenRecord }) {
  // Знак — підрозділу самої особи (з назви аркуша чи розділу); невідомий — обраний у шапці.
  const emblemOf = item => emblems.find(entry => entry.id === item.unit) ?? emblem;
  const person = view.person && people.find(item => item.id === view.person);
  if (person) return personSheet(person, { links, view, emblem: emblemOf(person), art, rerender, onOpenRecord });

  const filtered = filterPeople(people, view);
  const letters = [...new Set(filtered.map(letterOf))];
  const shown = view.letter ? filtered.filter(item => letterOf(item) === view.letter) : filtered;
  const set = patch => { Object.assign(view, patch); rerender(); };
  const sections = peopleSections(people);
  const toggle = (key, text) => el('button', {
    type: 'button', class: view[key] ? 'ws-btn ws-primary' : 'ws-btn', text, 'aria-pressed': String(Boolean(view[key])),
    onclick: () => set({ [key]: !view[key], letter: '' }),
  });
  const search = el('input', {
    type: 'search', class: 'ws-input ws-people-search', placeholder: 'Прізвище, звання, посада…', value: view.query, 'aria-label': 'Пошук особи',
    oninput: event => set({ query: event.target.value, letter: '' }),
  });

  return el('section', { class: 'ws-dash-card ws-people', id: 'ws-dash-people', 'data-person': '' },
    el('header', {}, el('h3', { text: 'Льотний склад' }),
      el('small', { text: `Картка на кожну людину з усіх таблиць теки (без дублів між формами). Натисніть картку — побачите всі її записи й відкриєте потрібний. Показано ${shown.length} з ${people.length}.` })),
    el('div', { class: 'ws-lib-searchbar ws-people-bar' },
      search,
      sections.length > 1
        ? el('select', {
          class: 'ws-input ws-dash-form', 'aria-label': 'Підрозділ',
          onchange: event => set({ section: event.target.value, letter: '' }),
        }, el('option', { value: '', text: `Усі підрозділи — ${people.length}` }),
        sections.map(item => el('option', { value: item.value, text: `${item.value} — ${item.count}`, selected: item.value === view.section })))
        : null,
      toggle('attention', 'ВЛК / ПМО потребує уваги'),
      toggle('linked', 'У кількох таблицях')),
    letters.length > 1
      ? el('nav', { class: 'ws-people-letters', 'aria-label': 'Перша літера прізвища' },
        el('button', { type: 'button', class: view.letter ? 'ws-people-letter' : 'ws-people-letter is-on', text: 'Усі', onclick: () => set({ letter: '' }) }),
        letters.map(letter => el('button', {
          type: 'button', class: letter === view.letter ? 'ws-people-letter is-on' : 'ws-people-letter', text: letter,
          'aria-pressed': String(letter === view.letter), onclick: () => set({ letter: letter === view.letter ? '' : letter }),
        })))
      : null,
    shown.length
      ? el('div', { class: 'ws-people-grid' }, shown.map(item => personCard(item, emblemOf(item), art, () => {
        view.person = item.id;
        rerender();
        window.scrollTo?.({ top: 0, behavior: 'smooth' });
      })))
      : el('p', { class: 'ws-dash-empty', text: people.length ? 'За цим пошуком нікого немає.' : 'У формах теки немає записів осіб.' }));
}

/** Маленькі силуети типів, на яких літає особа (до `limit`; тип без силуету пропускається). */
function aircraftBadges(person, art, limit) {
  const types = person.aircraft.filter(id => art[id]).slice(0, limit);
  if (!types.length) return null;
  return el('span', { class: 'ws-people-craft', title: person.aircraft.map(aircraftName).join(', ') },
    types.map(id => el('span', { class: 'ws-people-craft-art', style: `--art:url("${art[id]}")`, role: 'img', 'aria-label': aircraftName(id) })));
}

function personCard(person, emblem, art, open) {
  const meta = [person.rank, person.position].filter(Boolean).join(' · ');
  const tags = [
    person.hours != null ? el('span', { class: 'ws-people-tag', text: `наліт ${hoursText(person.hours)}` }) : null,
    person.medical ? el('span', { class: `ws-people-tag tone-${person.medical.tone}`, text: person.medical.status }) : null,
    el('span', { class: `ws-people-tag${person.forms > 1 ? ' is-linked' : ''}`, text: tablesText(person.forms) }),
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
  el('span', { class: 'ws-people-tags' }, tags));
}

function personSheet(person, { links, view, emblem, art = {}, rerender, onOpenRecord }) {
  const back = el('button', { type: 'button', class: 'ws-btn', text: '← Весь льотний склад', onclick: () => { view.person = ''; rerender(); } });
  // Ім'я, звання, знак і підрозділ уже в шапці дашборда; тут — головні показники людини.
  const facts = [
    person.position && ['Посада', person.position],
    person.birth && ['Дата народження', person.birth],
    person.sections.length && ['Підрозділ', person.sections.join('; ')],
  ].filter(Boolean);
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
        ? stat(person.medical.kind, person.medical.status === person.medical.kind ? 'чинна' : person.medical.status.replace(`${person.medical.kind} `, ''), { tone: person.medical.tone, note: `до ${person.medical.due}` })
        : stat('ВЛК / ПМО', '—', { note: 'дати в таблицях немає' }),
      stat('Класність', person.klass || '—'),
      types,
      stat('Записів у таблицях', String(person.entries.length), { note: tablesText(person.forms) })),
    facts.length ? el('dl', { class: 'ws-people-facts' }, facts.map(([label, value]) => el('div', {}, el('dt', { text: label }), el('dd', { text: value })))) : null,
    conflicts.length
      ? el('div', { class: 'ws-people-conflicts', role: 'note' },
        el('h4', { text: 'Таблиці кажуть різне — виправте вручну в потрібному записі' }),
        el('ul', {}, conflicts.map(item => el('li', {}, el('b', { text: `${item.label}: ` }),
          item.variants.map(variant => `${variant.text} (${variant.entries.map(entry => entry.fileName).join(', ')})`).join(' / ')))))
      : null,
    el('h4', { class: 'ws-people-entries-title', text: `Записи в таблицях — ${person.entries.length}` }),
    el('div', { class: 'ws-people-entries' }, person.entries.map(entry => entryCard(entry, onOpenRecord))));
}

function entryCard(entry, onOpenRecord) {
  const head = entry.facts.slice(0, PERSON_FACT_LIMIT);
  const more = entry.facts.slice(PERSON_FACT_LIMIT);
  const list = items => el('dl', { class: 'ws-people-entry-facts' }, items.map(fact => el('div', {}, el('dt', { text: fact.label }), el('dd', { text: fact.value }))));
  return el('article', { class: 'ws-people-entry' },
    el('header', {},
      el('div', {}, el('strong', { text: entry.form }), el('small', { text: [entry.kindLabel, entry.section, `рядок ${entry.row}`].filter(Boolean).join(' · ') })),
      onOpenRecord
        ? el('button', { type: 'button', class: 'ws-btn ws-primary', text: entry.writable ? 'Відкрити й змінити' : 'Відкрити', onclick: () => onOpenRecord(entry) })
        : null),
    head.length ? list(head) : el('p', { class: 'ws-dash-empty', text: 'Графи цього запису порожні.' }),
    more.length ? el('details', {}, el('summary', { text: `Усі графи — ще ${more.length}` }), list(more)) : null);
}
