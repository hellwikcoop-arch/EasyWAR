// Поведінка фокуса й модальності стартового екрана (launcher-focus-core.js) на простих підробках DOM:
// панель захоплення з тлом, Tab по колу, повернення фокуса на колонку після закриття й виходу з модуля.
import assert from 'node:assert/strict';
import test from 'node:test';
import { FOCUSABLE, canFocus, createModal, focusLost, trapTab } from '../src/launcher-focus-core.js';

// Мінімальний документ: дерево вузлів, hidden / inert успадковуються, focus() на схованому нічого не робить,
// а фокус на вузлі, який сховали, як у браузері, переходить на body.
function fakeDocument() {
  let focused = null;
  const doc = {
    get activeElement() {
      return focused && visible(focused) ? focused : doc.body;
    },
  };
  const chain = node => { const out = []; for (let x = node; x; x = x.parent) out.push(x); return out; };
  const visible = node => chain(node).every(x => !x.hidden && x.isConnected !== false);
  const make = (tagName, parent = null, extra = {}) => {
    const node = {
      tagName, parent, children: [], hidden: false, inert: false, isConnected: true, disabled: false, focusable: tagName === 'BUTTON',
      ...extra,
      focus() { if (visible(node) && !chain(node).some(x => x.inert)) focused = node; },
      contains(other) { return chain(other).includes(node); },
      closest(selector) {
        assert.equal(selector, '[hidden], [inert]');
        return chain(node).find(x => x.hidden || x.inert) || null;
      },
      getClientRects() { return visible(node) && !node.noBox ? [{}] : []; },
      querySelectorAll(selector) {
        assert.equal(selector, FOCUSABLE);
        const out = [];
        const walk = x => { for (const child of x.children) { if (child.focusable && !child.disabled) out.push(child); walk(child); } };
        walk(node);
        return out;
      },
    };
    parent?.children.push(node);
    return node;
  };
  doc.body = make('BODY');
  doc.make = make;
  return doc;
}

function startScreen() {
  const doc = fakeDocument();
  const view = doc.make('MAIN', doc.body);
  const strip = doc.make('DIV', view);
  const air = doc.make('BUTTON', strip, { name: 'air' });
  const rocket = doc.make('BUTTON', strip, { name: 'rocket' });
  const back = doc.make('DIV', view, { hidden: true });
  const panel = doc.make('SECTION', view, { hidden: true });
  const close = doc.make('BUTTON', panel, { name: '×' });
  const open = doc.make('BUTTON', panel, { name: 'open' });
  const bind = doc.make('BUTTON', panel, { name: 'bind', hidden: true });
  const embed = doc.make('INPUT', panel, { name: 'embed', focusable: true });
  return { doc, view, strip, air, rocket, back, panel, close, open, bind, embed };
}

const tab = (shiftKey = false) => ({ key: 'Tab', shiftKey, prevented: false, preventDefault() { this.prevented = true; } });

test('панель: show ховає й показує її разом із тлом, hide повертає фокус на колонку (×, Esc, тло)', () => {
  for (const how of ['×', 'Esc', 'тло']) {
    const s = startScreen();
    const modal = createModal({ panel: s.panel, back: s.back, doc: s.doc });
    s.air.focus();
    modal.show(s.air);
    s.open.focus();
    assert.equal(s.panel.hidden, false, how);
    assert.equal(s.back.hidden, false, `${how}: тло під панеллю`);
    assert.equal(modal.isOpen(), true);
    assert.equal(modal.hide(), true, how);
    // Невидиме тло, що лишилося б після закриття, перехоплювало б усі кліки стартового екрана.
    assert.equal(s.back.hidden, true, `${how}: тло сховане`);
    assert.equal(s.panel.hidden, true, how);
    assert.equal(s.doc.activeElement, s.air, `${how}: фокус на колонці, з якої відкрили`);
    assert.equal(modal.isOpen(), false);
    assert.equal(modal.hide(), false, 'повторне закриття нічого не робить');
  }
});

test('панель: без opener ціль повернення — активний вузол поза панеллю; перемикання картки її не губить', () => {
  const s = startScreen();
  const modal = createModal({ panel: s.panel, back: s.back, doc: s.doc });
  s.rocket.focus();
  modal.show();
  assert.equal(modal.returnTarget(), s.rocket);
  s.open.focus();
  // openPanel(іншої картки) без opener, поки панель відкрита: фокус у самій панелі ціллю не стає.
  modal.show();
  assert.equal(modal.returnTarget(), s.rocket);
  modal.hide();
  assert.equal(s.doc.activeElement, s.rocket);
  // Відкрито з body (миша, нічого не мало фокуса): повертати нікуди, фокус лишається на body.
  const t = startScreen();
  const other = createModal({ panel: t.panel, back: t.back, doc: t.doc });
  other.show();
  assert.equal(other.returnTarget(), null);
  other.hide();
  assert.equal(t.doc.activeElement, t.doc.body);
});

test('панель: «Відкрити дашборд» закриває без повернення фокуса, але тло все одно ховає', () => {
  const s = startScreen();
  const modal = createModal({ panel: s.panel, back: s.back, doc: s.doc });
  modal.show(s.air);
  s.open.focus();
  modal.hide({ restoreFocus: false });
  assert.equal(s.back.hidden, true);
  assert.notEqual(s.doc.activeElement, s.air);
});

test('панель: колонку сховано — фокус із панелі йде на першу видиму колонку, чужий фокус не чіпаємо', () => {
  const s = startScreen();
  const modal = createModal({ panel: s.panel, back: s.back, doc: s.doc });
  modal.show(s.air);
  s.open.focus();
  s.air.hidden = true; // профіль вимкнув модуль
  modal.hide({ restoreFocus: false, fallback: () => s.rocket });
  assert.equal(s.doc.activeElement, s.rocket);
  // Ціль повернення схована, повертати просять: теж запасна колонка.
  const t = startScreen();
  const second = createModal({ panel: t.panel, back: t.back, doc: t.doc });
  second.show(t.air);
  t.open.focus();
  t.air.hidden = true;
  second.hide({ fallback: () => t.rocket });
  assert.equal(t.doc.activeElement, t.rocket);
  // Фокус узяв інший діалог (вікно профілю): панель закривається, фокус лишається там.
  const u = startScreen();
  const dialog = u.doc.make('BUTTON', u.doc.body, { name: 'profile' });
  const third = createModal({ panel: u.panel, back: u.back, doc: u.doc });
  third.show(u.air);
  dialog.focus();
  third.hide({ restoreFocus: false, fallback: () => u.rocket });
  assert.equal(u.doc.activeElement, dialog);
  assert.equal(u.back.hidden, true);
});

test('Tab по колу: з останньої видимої кнопки на першу, Shift+Tab з першої на останню, зовні — всередину', () => {
  const s = startScreen();
  s.panel.hidden = false;
  s.embed.focus();
  let event = tab();
  assert.equal(trapTab(event, s.panel, s.doc), true);
  assert.equal(event.prevented, true);
  assert.equal(s.doc.activeElement, s.close, 'з останнього (прапорець) — на ×');
  event = tab(true);
  trapTab(event, s.panel, s.doc);
  assert.equal(s.doc.activeElement, s.embed, 'Shift+Tab з × — на останній; схована «Прив’язати» пропущена');
  s.open.focus();
  event = tab();
  assert.equal(trapTab(event, s.panel, s.doc), false, 'посередині браузер іде сам');
  assert.equal(event.prevented, false);
  s.air.focus();
  trapTab(tab(), s.panel, s.doc);
  assert.equal(s.doc.activeElement, s.close, 'фокус поза діалогом — на першу кнопку');
  s.air.focus();
  trapTab(tab(true), s.panel, s.doc);
  assert.equal(s.doc.activeElement, s.embed, 'Shift+Tab зовні — на останню');
  assert.equal(trapTab({ key: 'Enter', preventDefault() {} }, s.panel, s.doc), false);
  s.embed.disabled = true;
  s.open.focus();
  trapTab(tab(), s.panel, s.doc);
  assert.equal(s.doc.activeElement, s.close, 'вимкнений прапорець не рахується: з «Відкрити» (тепер остання) — на ×');
});

test('focusLost: body, iframe модуля, схована кнопка «додому» — загублено; видима кнопка діалогу — ні', () => {
  const s = startScreen();
  assert.equal(focusLost(null, s.doc.body), true);
  assert.equal(focusLost(s.doc.body, s.doc.body), true);
  assert.equal(focusLost({ tagName: 'IFRAME', getClientRects: () => [{}] }, s.doc.body), true);
  assert.equal(focusLost({ tagName: 'iframe' }, s.doc.body), true);
  const home = s.doc.make('BUTTON', s.doc.make('DIV', s.doc.body, { hidden: true }));
  assert.equal(focusLost(home, s.doc.body), true, 'вузол без жодного прямокутника');
  assert.equal(focusLost(s.air, s.doc.body), false, 'видимий вузол уже має фокус');
});

test('canFocus: сховані, під inert (тло розгорнутої колонки) і від’єднані вузли фокус не беруть', () => {
  const s = startScreen();
  assert.equal(canFocus(s.air), true);
  assert.equal(canFocus(null), false);
  assert.equal(canFocus({}), false, 'не вузол із focus()');
  s.strip.inert = true;
  assert.equal(canFocus(s.air), false, 'колонка під inert-рядом');
  s.strip.inert = false;
  s.view.hidden = true;
  assert.equal(canFocus(s.rocket), false, 'схований предок');
  s.view.hidden = false;
  s.rocket.isConnected = false;
  assert.equal(canFocus(s.rocket), false);
});
