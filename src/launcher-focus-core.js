// Фокус і модальність стартового екрана без власного DOM: панель захоплення (launcher-hud.js) і
// розгорнута колонка (launcher-columns.js). Вузли й document передаються ззовні, тож поведінку
// перевіряють тести в Node на простих підробках (tests/launcher-focus-core.test.mjs).

/** Кнопки й поля, по яких ходить Tab у модальному діалозі (сховані відсіюються за getClientRects). */
export const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/** Чи можна поставити фокус на вузол: він у документі, не схований і не лежить під hidden чи inert. */
export function canFocus(node) {
  if (!node || typeof node.focus !== 'function') return false;
  if (node.isConnected === false || node.hidden || node.inert) return false;
  return !(typeof node.closest === 'function' && node.closest('[hidden], [inert]'));
}

/**
 * Чи загубився фокус: його немає, він на body, на iframe модуля (після повернення iframe схований)
 * або на вузлі, якого вже не видно (кнопка «додому» схованої шапки модуля). Тоді його можна
 * переставити на колонку, не забираючи в діалогу чи поля, що вже його взяли.
 */
export function focusLost(active, body = null) {
  if (!active || active === body) return true;
  if (String(active.tagName || '').toUpperCase() === 'IFRAME') return true;
  return typeof active.getClientRects === 'function' && active.getClientRects().length === 0;
}

/**
 * Tab по колу в модальному контейнері: з останньої видимої кнопки — на першу, Shift+Tab з першої — на
 * останню, фокус поза контейнером — усередину. Повертає true, якщо крок перехоплено.
 */
export function trapTab(event, container, doc) {
  if (event?.key !== 'Tab' || !container) return false;
  const items = [...container.querySelectorAll(FOCUSABLE)].filter(node => node.getClientRects().length > 0);
  if (!items.length) return false;
  const first = items[0];
  const last = items[items.length - 1];
  const active = doc?.activeElement || null;
  let target = null;
  if (!active || !container.contains(active)) target = event.shiftKey ? last : first;
  else if (event.shiftKey && active === first) target = last;
  else if (!event.shiftKey && active === last) target = first;
  if (!target) return false;
  event.preventDefault();
  target.focus();
  return true;
}

/**
 * Модальна панель із тлом. show(opener) показує обидва вузли й запам'ятовує, куди повернути фокус;
 * hide() ховає обидва й повертає фокус. panel і back — вузли з hidden і contains; doc — document.
 */
export function createModal({ panel, back = null, doc = null }) {
  let open = false;
  let returnFocus = null;
  const active = () => doc?.activeElement || null;
  return {
    isOpen: () => open,
    returnTarget: () => returnFocus,
    /**
     * opener — що відкрило панель (колонка). Без нього — активний вузол, але не з самої панелі:
     * перемикання на іншу картку при відкритій панелі лишає попередню ціль повернення.
     */
    show(opener = null) {
      const now = active();
      if (opener) returnFocus = opener;
      else if (now && now !== doc?.body && !panel.contains(now)) returnFocus = now;
      else if (!open) returnFocus = null;
      open = true;
      panel.hidden = false;
      if (back) back.hidden = false;
    },
    /**
     * restoreFocus — повернути фокус на opener, якщо його ще видно. Інакше (повернення не просили або
     * колонку сховав профіль) фокус, що був у панелі чи загубився, іде на fallback() — першу колонку.
     */
    hide({ restoreFocus = true, fallback = null } = {}) {
      if (!open) return false;
      const now = active();
      const hadFocus = !now || now === doc?.body || panel.contains(now);
      open = false;
      panel.hidden = true;
      if (back) back.hidden = true;
      const target = returnFocus;
      returnFocus = null;
      if (restoreFocus && canFocus(target)) target.focus({ preventScroll: true });
      else if (hadFocus && typeof fallback === 'function') {
        const next = fallback();
        if (canFocus(next)) next.focus({ preventScroll: true });
      }
      return true;
    },
  };
}
