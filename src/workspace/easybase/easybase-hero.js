// easyBASE: «Льотний склад» — сьогоднішній вигляд осіб (tables-people.js: дерево штату, картка особи,
// позначки EasyFLY) з банером-шапкою. Перенесено без змін з tables-dashboard.js: hero() (звання й повне
// ім'я відкритої особи, знак її підрозділу), силуети типів ПС (AIRCRAFT_ART) і модель зв'язків між
// таблицями (linksModel і блок «Зв’язки між таблицями», який у P6 стане шторкою «Зв’язки таблиць»).
// Особи групуються за уточненою особою (identityId), тож їх стільки ж, скільки на картці «Льотний склад»
// дашборда (kpi-people); рядок шапки бере таблиці, осіб і типи ПС з того самого ядра, що й шапка
// «Основні показники» (heroLine). Лише DOM через createElement і textContent; нічого не записує й не надсилає.
// Перевірка — tests/easybase-dashboard.test.mjs (текстові контракти).
import { dashboardModel, updatedText } from '../tables-dashboard-core.js';
import { filterConflicts, LINK_CONFLICT_LIMIT, linksModel } from '../tables-links-core.js';
import { peopleView, personHeading, unitLabel } from '../tables-people.js';
import { attachSelfUpdates, peopleModel, personTitle } from '../tables-people-core.js';
import { identityId } from '../person-identity-core.js';
import { EMBLEMS, el } from './easybase-emblem.js';
import { num } from './easybase-format-core.js';

// Силуети типів від власника (src/brand-art/aircraft/); тип без силуету — загальна іконка.
// Силуети за `art` типу (Vite бере лише статичні URL).
export const AIRCRAFT_ART = {
  'mi-8': new URL('../../brand-art/aircraft/mi-8.png', import.meta.url).href,
  'mi-24': new URL('../../brand-art/aircraft/mi-24.png', import.meta.url).href,
  'mi-2': new URL('../../brand-art/aircraft/mi-2.png', import.meta.url).href,
  'an-26': new URL('../../brand-art/aircraft/an-26.png', import.meta.url).href,
  'an-24': new URL('../../brand-art/aircraft/an-24.png', import.meta.url).href,
  'an-28': new URL('../../brand-art/aircraft/an-28.png', import.meta.url).href,
  'an-30': new URL('../../brand-art/aircraft/an-30.png', import.meta.url).href,
  'saab-340': new URL('../../brand-art/aircraft/saab-340.png', import.meta.url).href,
  'l-39': new URL('../../brand-art/aircraft/l-39.png', import.meta.url).href,
  'yak-52': new URL('../../brand-art/aircraft/yak-52.png', import.meta.url).href,
};

/**
 * Дані «Льотного складу» з книг теки (readFolderBooks): модель форм, особи за уточненою особою з
 * позначками «Оновлює дані сама» (`marks` — { ключ особи: позначка }) і зв'язки. `marksAmbiguous` — позначки,
 * не прикріплені ні до кого, бо ключ особи мають кілька осіб ([{ key, ids }]): їх називає шторка «Зв’язки таблиць».
 */
export function peopleData(books, marks = {}) {
  const model = dashboardModel(books);
  const attached = attachSelfUpdates(peopleModel(model.records, model.forms, { identity: identityId }), marks);
  return { model, people: attached.people, marksAmbiguous: attached.ambiguous, links: linksModel(books), updated: updatedText() };
}

/**
 * Рядок шапки «Льотного складу»: «Тека «…» · таблиць N · осіб N · типів ПС K · оновлено …». `counts` —
 * `head(state).counts` ядра easyBASE ({ files, persons, types }), тож числа ті самі, що в шапці «Основні
 * показники» і на картці kpi-people. Без ядра (`counts` = null) — лише кількість карток осіб `people`.
 */
export function heroLine({ folderLabel = '', counts = null, people = 0, updated = '' } = {}) {
  const parts = [`Тека «${folderLabel}»`];
  if (counts) {
    parts.push(`таблиць ${num(counts.files)}`, `осіб ${num(counts.persons)}`);
    if (counts.types) parts.push(`типів ПС ${num(counts.types)}`);
  } else if (people) parts.push(`осіб ${num(people)}`);
  if (updated) parts.push(updated);
  return parts.join(' · ');
}

/**
 * «Льотний склад» однієї теки. `emblem` — createEmblem(…); `folderLabel` — назва теки; `refresh()` і
 * `loading()` — кнопка «Оновити»; `rerender()` — перемалювати вигляд; `onOpenRecord(запис)` — запис у «Файлах»;
 * `counts()` — числа шапки з ядра easyBASE (`head(state).counts`) або null; `filters()` — фільтри дашборда для
 * карток (`peopleView`, опція `filters`) або null.
 * → { state, setData(data), hero(), node(), linksBlock(links) }.
 */
export function createPeople({ emblem, folderLabel = '', refresh = () => {}, loading = () => false, rerender = () => {}, onOpenRecord = null, counts = () => null, filters = () => null } = {}) {
  const state = { model: null, links: null, people: [], marksAmbiguous: [], updated: '', linkField: '', view: 'people',
    peopleView: { query: '', section: '', squadron: '', unit: '', letter: '', attention: false, linked: false, person: '' } };
  const emblemStore = emblem?.enabled ? { save: id => emblem.save(id) } : null;

  function setData(data) {
    Object.assign(state, { model: data.model, links: data.links, people: data.people, marksAmbiguous: data.marksAmbiguous ?? [], updated: data.updated });
  }

  function hero() {
    const sub = state.model
      ? heroLine({ folderLabel, counts: counts(), people: state.people.length, updated: state.updated })
      : heroLine({ folderLabel });
    const chosen = EMBLEMS.find(item => item.id === emblem?.state.emblem);
    // Відкрита картка льотного складу: у шапці звання й повне ім'я цієї людини і знак її підрозділу.
    const person = state.view === 'people' && state.peopleView.person ? state.people.find(item => item.id === state.peopleView.person) : null;
    const unit = (person && EMBLEMS.find(item => item.id === person.unit)) || chosen;
    const title = person ? personTitle(person) : 'Льотний склад';
    const line = person ? person.position || sub : sub;
    const label = person ? unitLabel(person, unit) : unit?.label;
    const emblemPick = emblemStore && el('select', {
      class: 'ws-input ws-dash-emblem-pick', 'aria-label': 'Знак підрозділу в шапці',
      onchange: event => {
        emblem.state.emblem = event.target.value;
        rerender();
        Promise.resolve(emblemStore.save(emblem.state.emblem)).catch(() => {});
      },
    }, el('option', { value: '', text: 'Без знака' }),
    EMBLEMS.map(item => el('option', { value: item.id, text: item.label, selected: item.id === chosen?.id })));
    const refreshButton = el('button', { type: 'button', class: 'ws-btn ws-primary', text: loading() ? 'Читаю таблиці…' : 'Оновити', disabled: loading(), onclick: refresh });
    return el('header', { class: `ws-dash-hero has-art${unit ? ` is-unit is-${unit.id}` : ''}`, style: unit ? `--unit-art:url("${unit.hero}")` : null },
      el('div', { class: 'ws-dash-hero-main' },
        unit ? el('img', { class: 'ws-dash-emblem', src: unit.src, alt: `Знак: ${unit.label}` }) : null,
        el('div', { class: 'ws-dash-hero-text' }, label ? el('span', { class: 'ws-dash-unit', text: label }) : null, person ? personHeading('h2', person, 'is-person') : el('h2', { text: title }), el('p', { text: line }))),
      el('div', { class: 'ws-dash-hero-side' },
        emblemPick,
        el('span', { class: 'ws-dash-motto', text: 'Дані — з ваших таблиць' }),
        refreshButton));
  }

  function node() {
    const chosen = EMBLEMS.find(item => item.id === emblem?.state.emblem) ?? null;
    return peopleView({ people: state.people, links: state.links, view: state.peopleView, emblem: chosen, emblems: EMBLEMS, art: AIRCRAFT_ART, rerender: renderPeople, onOpenRecord, filters: filters() });
  }

  /** Перебудувати картки осіб, не гублячи курсор у пошуку; відкрили чи закрили картку — і шапку. */
  function renderPeople() {
    const old = document.querySelector('#ws-dash-people');
    if (!old || (old.dataset.person ?? '') !== (state.peopleView.person ?? '')) {
      rerender();
      return;
    }
    const hadFocus = document.activeElement?.type === 'search' && old.contains(document.activeElement);
    const next = node();
    old.replaceWith(next);
    const input = hadFocus && next.querySelector('input[type="search"]');
    if (input) {
      input.focus();
      input.setSelectionRange(state.peopleView.query.length, state.peopleView.query.length);
    }
  }

  /** Кнопка-чип запису в іншій таблиці: «значення — файл · аркуш», клік відкриває запис. */
  function entryChip(entry, text, tone = 'neutral') {
    const label = `${text ? `${text} — ` : ''}${entry.fileName} · ${entry.sheet}`;
    return onOpenRecord
      ? el('button', { type: 'button', class: `ws-dash-chip tone-${tone} ws-dash-chip-btn ws-dash-link`, text: label, title: `Відкрити запис «${entry.key}»`, onclick: () => onOpenRecord(entry) })
      : el('span', { class: `ws-dash-chip tone-${tone} ws-dash-link`, text: label });
  }

  /** «Зв’язки між таблицями» (P6: вміст шторки «Зв’язки таблиць», що відкривається з картки «Зв’язки»). */
  function linksBlock(links) {
    const shown = filterConflicts(links.conflicts, state.linkField);
    const rows = shown.slice(0, LINK_CONFLICT_LIMIT);
    const picker = el('select', {
      class: 'ws-input ws-dash-form', 'aria-label': 'Графа розбіжностей',
      onchange: event => { state.linkField = event.target.value; renderLinks(); },
    }, el('option', { value: '', text: `Усі графи — ${links.conflicts.length}` }),
    links.fields.map(item => el('option', { value: item.id, text: `${item.label} — ${item.count}`, selected: item.id === state.linkField })));
    return el('section', { class: 'ws-dash-card ws-dash-base', id: 'ws-dash-links' },
      el('header', {}, el('h3', { text: 'Зв’язки між таблицями' }),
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
        ? el('details', { class: 'ws-dash-linkall' }, el('summary', { text: `Усі зв’язки — осіб ${links.linked.length}` }),
          el('ul', { class: 'ws-dash-linklist' }, links.linked.map(item => el('li', {}, el('b', { text: item.key }),
            el('div', { class: 'ws-dash-linkvals' }, item.entries.map(entry => entryChip(entry, '')))))))
        : null);
  }

  function renderLinks() {
    const old = document.querySelector('#ws-dash-links');
    if (old && state.links) old.replaceWith(linksBlock(state.links));
  }

  return { state, setData, hero, node, linksBlock };
}
