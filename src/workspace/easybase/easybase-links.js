// easyBASE: зв'язки таблиць — смуга пропозиції на картках пального («Зв’язати» / «Не зв’язувати»), діалог
// відповідності «підрозділ → номер військової частини» і шторка «Зв’язки таблиць» з картки «Зв’язки» (DOM;
// план easyBASE, P6 ч. 3; §1.4; прототип app.js — смуга зв’язку й шторка з рішеннями про зв’язки). Моделі — easybase-links-core.js;
// стан, перемальовування, шари (Tab по колу, Escape, повернення фокуса) і голос (aria-live) дає дашборд теки через
// `ctx`. Нічого не зв'язується мовчки: рішення й карта номерів лягають лише в `decisions.links` документа теки,
// файли користувача не змінюються. DOM лише через createElement і textContent. Перевірка — tests/easybase-links.test.mjs.
import { el } from './easybase-emblem.js';
import { LINK_UNIT } from './easybase-data-core.js';
import { LINKS_TEXT, actionText, linkMapFrom, linkedText, linksDrawer, unitLinkModel } from './easybase-links-core.js';

function action(cls, text, fk, onClick, more = {}) {
  return el('button', { type: 'button', class: cls, text, 'data-fk': fk, onclick: onClick, ...more });
}
const TITLE_ID = 'eb-links-title';

/**
 * Зв'язки таблиць на дашборді теки. `ctx`:
 * - `get()` → { core, state, dataset, ui } — поточне ядро теки й стан;
 * - `apply(next, { focus, say })` — записати рішення теки, перемалювати, сказати (див. easybase-dashboard.js);
 * - `dialog({ title, text, back, build(box, done), actions })` — діалог дашборда (`back` — куди повернути фокус);
 * - `layers` — { push(layer), drop(layer, keepFocus), node }: шари дашборда (Escape і Tab по колу — там);
 * - `focus(box)` — фокус на першому елементі шару; `toast(text, bad)`;
 * - `people()` → { links, marksAmbiguous, people } — дані «Льотного складу» (linksModel, позначки EasyFLY);
 * - `onOpenRecord(запис)` — відкрити запис у «Файлах» (або null).
 * → { strip(inst, link), askMap(options), open(back), close(keepFocus), sync(), isOpen() }.
 */
export function createLinksUi(ctx) {
  let drawer = null;        // { layer, aside, body, field }

  /* ------------------------------------------------------------ смуга пропозиції й діалог відповідності */

  /**
   * «Зв’язати»: коли номер частини виведено для кожного підрозділу, зв'язок приймається одразу; інакше — діалог
   * відповідності. `back` — куди повернути фокус після діалогу, `focus` — куди після рішення.
   */
  function accept(linkId, { back, focus }) {
    const { core, state, dataset } = ctx.get();
    if (linkId !== LINK_UNIT || unitLinkModel(dataset, state).derivable) {
      ctx.apply(core.acceptLink(state, linkId), { focus, say: LINKS_TEXT.accepted });
      return;
    }
    askMap({ back, focus, accept: true });
  }

  /** Пропозиція зв'язати таблиці на картці пального: нічого не зв'язується мовчки. */
  function strip(inst, link) {
    const id = inst.id;
    const back = `menu:${id}`;
    const yes = () => accept(link.id, { back, focus: back });
    const no = () => {
      const { core, state } = ctx.get();
      ctx.apply(core.declineLink(state, link.id), { focus: back, say: LINKS_TEXT.declined });
    };
    const box = el('div', { class: 'eb-mod-strip', 'data-link': link.id });
    if (inst.w <= 2) {
      // На малій картці питання не вміщується: одна тиха кнопка відкриває його, і до відповіді нічого не змінюється.
      box.append(action('eb-btn eb-btn--sm', LINKS_TEXT.ask, `link-ask:${id}`, () => ctx.dialog({
        title: LINKS_TEXT.ask,
        text: link.text,
        actions: [
          { label: LINKS_TEXT.later, fk: `link-later:${id}` },
          { label: LINKS_TEXT.noLink, fk: `link-no:${id}`, keepFocus: true, run: no },
          { label: LINKS_TEXT.link, cls: 'eb-btn--primary', fk: `link-yes:${id}`, focus: true, keepFocus: true, run: yes },
        ],
      }), { 'aria-haspopup': 'dialog', title: link.text }));
    } else {
      box.append(el('p', { text: link.text }),
        action('eb-btn eb-btn--sm eb-btn--primary', LINKS_TEXT.link, `link-yes:${id}`, yes),
        action('eb-btn eb-btn--sm', LINKS_TEXT.noLink, `link-no:${id}`, no));
    }
    return box;
  }

  /**
   * Діалог відповідності «підрозділ → номер частини»: для кожного підрозділу список номерів із ПММ, попередній
   * вибір — збережена карта або виведений номер. `accept` — це «Зв’язати» (карта + прийнятий зв'язок), інакше
   * «Номери частин…» прийнятого зв'язку (лише карта). Без жодного номера діалог не закривається.
   */
  function askMap({ back = null, focus = null, accept: link = false } = {}) {
    const { dataset, state } = ctx.get();
    const model = unitLinkModel(dataset, state);
    if (!model.codes.length) {
      ctx.toast(LINKS_TEXT.noCodes, true);
      return null;
    }
    return ctx.dialog({
      title: LINKS_TEXT.mapTitle,
      text: LINKS_TEXT.mapText,
      back,
      build(box, done) {
        const selects = [];
        const list = el('div', { class: 'eb-linkmap' });
        model.rows.forEach((row, index) => {
          const noteId = `eb-linkmap-note-${index}`;
          const select = el('select', { class: 'eb-input eb-select', 'data-fk': `linkmap:${index}`, 'aria-describedby': noteId },
            row.options.map((option, at) => el('option', { value: String(at), text: option.label, selected: at === row.selected })));
          select.value = String(row.selected);
          if (index === 0) select.setAttribute('data-autofocus', '');
          selects.push(select);
          list.append(el('label', { class: 'eb-field eb-field--col eb-linkmap-row' },
            el('span', { class: 'eb-linkmap-name', text: row.name }), select, el('small', { class: 'eb-linkmap-note', id: noteId, text: row.note })));
        });
        const status = el('p', { class: 'eb-note eb-note--sm eb-note--error eb-linkmap-status', role: 'status', 'aria-live': 'polite' });
        const save = () => {
          const result = linkMapFrom(model, selects.map(select => select.value));
          if (!result.ok) {
            status.textContent = LINKS_TEXT.pickOne;
            selects[0]?.focus();
            return;
          }
          const { core, state: now } = ctx.get();
          let next = core.setLinkMap(now, model.id, result.map);
          if (link) next = core.acceptLink(next, model.id);
          done(() => ctx.apply(next, { focus, say: linkedText(result, { saved: !link }) }), Boolean(focus));
        };
        box.append(list, status, el('div', { class: 'eb-dialog-actions' },
          action('eb-btn', LINKS_TEXT.cancel, 'linkmap-cancel', () => done()),
          action('eb-btn eb-btn--primary', link ? LINKS_TEXT.link : LINKS_TEXT.save, 'linkmap-ok', save)));
      },
    });
  }

  /* ------------------------------------------------------------ шторка «Зв’язки таблиць» */

  const isOpen = () => Boolean(drawer);

  /** Відкрити шторку. `back` — куди повернути фокус після закриття (ключ data-fk), інакше — те, що мало фокус. */
  function open(back = null) {
    if (drawer) {
      ctx.focus(drawer.aside);
      return;
    }
    const aside = el('aside', { class: 'eb-drawer eb-drawer--wide eb-links', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': TITLE_ID });
    const body = el('div', { class: 'eb-drawer-body' });
    aside.append(
      el('div', { class: 'eb-drawer-head' }, el('h2', { class: 'eb-drawer-title', id: TITLE_ID, text: LINKS_TEXT.drawer }),
        action('eb-iconbtn', '✕', 'links-close', () => close(), { 'aria-label': LINKS_TEXT.closeDrawer, title: LINKS_TEXT.closeDrawer })),
      body,
      el('div', { class: 'eb-drawer-foot' }, action('eb-btn', LINKS_TEXT.close, 'links-done', () => close())));
    const root = el('div', { class: 'eb-links-layer' }, el('div', { class: 'eb-scrim eb-links-scrim', onclick: () => close() }), aside);
    const layer = { el: aside, root, kind: 'drawer', close: () => close() };
    if (back) layer.back = back;
    ctx.layers.push(layer);
    ctx.layers.node.append(root);
    drawer = { layer, aside, body, field: '' };
    fill();
    ctx.focus(aside);
  }

  function close(keepFocus = false) {
    if (!drawer) return;
    const { layer } = drawer;
    drawer = null;
    ctx.layers.drop(layer, keepFocus);
  }

  /** Після перемальовування дашборда: вміст шторки — з нового стану; поза дашбордом шторки немає. */
  function sync() {
    if (!drawer) return;
    const { core, ui } = ctx.get();
    if (!core || (ui && ui.view !== 'stats')) {
      close(true);
      return;
    }
    fill();
  }

  function openRecord(ref) {
    close(true);
    ctx.onOpenRecord?.(ref);
  }
  function recordButton(ref, text, label, fk, tone) {
    if (!ref || !ctx.onOpenRecord) return el('span', { class: `eb-chip eb-chip--${tone}`, text });
    return action(`eb-chip eb-chip--${tone} eb-links-rec`, text, fk, () => openRecord(ref), { title: label, 'aria-label': `${label}: ${text}` });
  }

  function fill() {
    const { core, state, dataset } = ctx.get();
    const people = ctx.people() ?? {};
    const names = Object.fromEntries((people.people ?? []).map(person => [person.id, person.name || person.key || '']));
    const model = linksDrawer({ core, dataset, state, links: people.links ?? null, marks: people.marksAmbiguous ?? [], names, field: drawer.field });
    drawer.field = model.conflicts?.field ?? drawer.field;
    const top = drawer.body.scrollTop;
    drawer.body.textContent = '';
    drawer.body.append(...cardPart(model), conflictsPart(model), inexactPart(model), decisionsPart(model));
    drawer.body.scrollTop = top;
  }

  const part = (id, title) => el('section', { class: 'eb-links-part', 'aria-labelledby': id }, el('h3', { class: 'eb-cat-group', id, text: title }));

  /** Числа картки «Зв’язки» (з фільтром дашборда) і чому розбіжності нижче рахуються інакше. */
  function cardPart(model) {
    if (!model.card) return [];
    return [el('div', { class: 'eb-strip eb-strip--info eb-links-card', role: 'note' },
      el('p', { class: 'eb-links-text', text: model.card.text }),
      model.card.filters ? el('p', { class: 'eb-links-text', text: model.card.filters }) : null,
      el('p', { class: 'eb-links-text', text: model.card.note }))];
  }

  /** Пари таблиць і розбіжності (tables-links-core): не більше 300, графа на вибір, клік по значенню — запис. */
  function conflictsPart(model) {
    const box = part('eb-links-conflicts', LINKS_TEXT.conflicts);
    if (model.loading) {
      box.append(el('p', { class: 'eb-note eb-note--sm', role: 'status', text: LINKS_TEXT.loading }));
      return box;
    }
    const c = model.conflicts;
    box.append(el('p', { class: 'eb-note eb-note--sm', text: c.summary }));
    box.append(el('h4', { class: 'eb-links-sub', text: LINKS_TEXT.pairs }));
    box.append(c.pairs.length
      ? el('ul', { class: 'eb-links-pairs' }, c.pairs.map(text => el('li', { class: 'eb-chip eb-chip--neutral', text })))
      : el('p', { class: 'eb-note eb-note--sm', text: LINKS_TEXT.noPairs }));
    if (!c.all) {
      box.append(el('p', { class: 'eb-note eb-note--sm', text: LINKS_TEXT.noConflicts }));
      return box;
    }
    const select = el('select', { class: 'eb-input eb-select', 'data-fk': 'links-field' },
      c.fields.map(item => el('option', { value: item.value, text: item.label, selected: item.value === c.field })));
    select.value = c.field;
    select.addEventListener('change', () => {
      if (!drawer) return;
      drawer.field = select.value;
      fill();
      drawer.aside.querySelector('[data-fk="links-field"]')?.focus();
    });
    box.append(el('label', { class: 'eb-field eb-field--col' }, el('span', { text: LINKS_TEXT.field }), select));
    if (c.cut) box.append(el('p', { class: 'eb-note eb-note--sm eb-links-cut', role: 'note', text: c.cut }));
    box.append(el('ul', { class: 'eb-links-list' }, c.rows.map((row, i) => el('li', { class: 'eb-links-item' },
      el('div', { class: 'eb-links-head' }, el('b', { text: row.key }), el('span', { class: 'eb-links-field', text: row.label })),
      el('div', { class: 'eb-links-vals' }, row.variants.flatMap((variant, j) => variant.entries.map((entry, k) => recordButton(entry.ref, entry.text,
        `${LINKS_TEXT.openRecord} ${entry.ref.key ? `«${entry.ref.key}»` : ''}`.trim(), `links-rec:${i}:${j}:${k}`, variant.suspect ? 'bad' : 'warn'))))))));
    return box;
  }

  /** Неточні збіги осіб: чому збіг не точний, де запис і як його відкрити. */
  function inexactPart(model) {
    const box = part('eb-links-inexact', LINKS_TEXT.inexact);
    const list = model.inexact;
    if (!list.total) {
      box.append(el('p', { class: 'eb-note eb-note--sm', text: LINKS_TEXT.noInexact }));
      return box;
    }
    box.append(el('p', { class: 'eb-note eb-note--sm', text: LINKS_TEXT.inexactNote }));
    if (list.cut) box.append(el('p', { class: 'eb-note eb-note--sm eb-links-cut', role: 'note', text: list.cut }));
    box.append(el('ul', { class: 'eb-links-list' }, list.rows.map((row, i) => el('li', { class: 'eb-links-item', 'data-kind': row.kind },
      el('div', { class: 'eb-links-head' }, el('b', { text: row.person }), el('span', { class: `eb-chip eb-chip--${row.tone}`, text: row.chip })),
      el('p', { class: 'eb-links-text', text: row.text }),
      row.where ? el('div', { class: 'eb-links-where' }, el('small', { text: row.where }),
        row.ref && ctx.onOpenRecord ? action('eb-btn eb-btn--sm eb-btn--ghost', LINKS_TEXT.openRecord, `links-open:${i}`, () => openRecord(row.ref),
          { 'aria-label': `${LINKS_TEXT.openRecord}: ${row.where}` }) : null) : null))));
    return box;
  }

  /** Рішення про зв'язки: стан, примітка, номери частин і «Розірвати» / «Номери частин…» / «Повернути пропозицію». */
  function decisionsPart(model) {
    const box = part('eb-links-decisions', LINKS_TEXT.decisions);
    box.append(el('p', { class: 'eb-note eb-note--sm', text: LINKS_TEXT.decisionsNote }));
    for (const item of model.decisions) {
      const row = el('div', { class: 'eb-links-decision', 'data-link': item.id, 'data-status': item.status });
      row.append(el('div', { class: 'eb-links-head' },
        el('b', { text: item.title, tabindex: '-1', 'data-fk': `links-row:${item.id}` }),
        el('span', { class: `eb-chip eb-chip--${item.tone}`, text: item.statusLabel })));
      row.append(el('p', { class: 'eb-links-text', text: item.note }));
      if (item.codes.length) {
        row.append(el('ul', { class: 'eb-links-codes', 'aria-label': LINKS_TEXT.codes.replace('…', '') },
          item.codes.map(code => el('li', {}, el('span', { text: code.name }), el('small', { text: code.text })))));
      }
      if (item.actions.length) {
        row.append(el('div', { class: 'eb-links-actions' }, item.actions.map(act => action(
          act.id === 'break' ? 'eb-btn eb-btn--sm' : act.id === 'restore' ? 'eb-btn eb-btn--sm eb-btn--primary' : 'eb-btn eb-btn--sm eb-btn--ghost',
          act.label, `links-${act.id}:${item.id}`, () => run(act.id, item.id),
          { 'aria-label': `${act.label}: ${item.title}`, ...(act.id === 'codes' ? { 'aria-haspopup': 'dialog' } : {}) }))));
      }
      box.append(row);
    }
    return box;
  }

  function run(kind, id) {
    const { core, state } = ctx.get();
    if (kind === 'codes') {
      askMap({ back: `links-codes:${id}`, focus: `links-codes:${id}` });
      return;
    }
    ctx.apply(core.breakLink(state, id), { focus: `links-row:${id}`, say: actionText(kind) });
  }

  return Object.freeze({ strip, askMap, open, close, sync, isOpen, accept });
}
