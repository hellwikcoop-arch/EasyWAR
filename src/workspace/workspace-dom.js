// Спільні DOM-помічники оболонки й сторінки застосунку: іконки застосунків (SVG з APP_ICONS
// через createElementNS або кольорова емблема з src/brand-art) і стрілка дії картки.
import { APP_ICONS } from './workspace-core.js';

// Кольорові емблеми застосунків (логотипи власника): векторизовані SVG, а для EasyFLY і easyPay —
// готова плитка-зображення (art: на всю плитку, без власного фону плитки). Решта застосунків
// лишається з контурними іконками APP_ICONS.
const APP_MARKS = {
  easygreen: { src: new URL('../brand-art/easygreen-mark.svg', import.meta.url).href },
  easydoc: { src: new URL('../brand-art/easydoc-mark.svg', import.meta.url).href },
  easyslide: { src: new URL('../brand-art/easyslide-mark.svg', import.meta.url).href },
  easyfly: { src: new URL('../brand-art/easyfly-mark.webp', import.meta.url).href, art: true },
  easypay: { src: new URL('../brand-art/easypay-mark.webp', import.meta.url).href, art: true },
  easybase: { src: new URL('../brand-art/easybase-mark.webp', import.meta.url).href, art: true },
};

/** Чи має застосунок `id` кольорову емблему замість контурної іконки. */
export function hasAppMark(id) {
  return Object.hasOwn(APP_MARKS, id);
}

// Обкладинки карток (банери модулів від власника, 640×360 webp, src/workspace/covers).
const APP_COVERS = {
  easyfly: new URL('./covers/easyfly.webp', import.meta.url).href,
  easypay: new URL('./covers/easypay.webp', import.meta.url).href,
  easybase: new URL('./covers/easybase.webp', import.meta.url).href,
  collectives: new URL('./covers/collectives.webp', import.meta.url).href,
  'collectives-lan': new URL('./covers/collectives-lan.webp', import.meta.url).href,
  sun: new URL('./covers/sun.webp', import.meta.url).href,
  weather: new URL('./covers/weather.webp', import.meta.url).href,
};

/** Обкладинка картки застосунку `id` (декоративне зображення) або null. */
export function appCover(doc, id) {
  if (!Object.hasOwn(APP_COVERS, id)) return null;
  const img = doc.createElement('img');
  img.className = 'ws-card-cover';
  img.src = APP_COVERS[id];
  img.alt = '';
  img.width = 640;
  img.height = 360;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.draggable = false;
  img.setAttribute('aria-hidden', 'true');
  return img;
}

/** Значок файлу за застосунком `appId` (емблема 20 px) або null, якщо емблеми немає. */
export function fileMark(doc, appId) {
  if (!hasAppMark(appId)) return null;
  const mark = doc.createElement('span');
  mark.className = 'ws-file-mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.append(appIcon(doc, appId, 20));
  return mark;
}

/** Адреса емблеми застосунку `id` (для значка вікна) або null. */
export function appMarkUrl(id) {
  return hasAppMark(id) ? APP_MARKS[id].src : null;
}

/** Чи емблема застосунку `id` — готова плитка (займає всю плитку картки). */
export function isAppArt(id) {
  return hasAppMark(id) && APP_MARKS[id].art === true;
}

const SVG = 'http://www.w3.org/2000/svg';
/** Простір імен SVG для createElementNS (easyBASE бере його звідси: у його коді адрес немає). */
export const SVG_NS = SVG;

function svg(doc, size) {
  const node = doc.createElementNS(SVG, 'svg');
  for (const [name, value] of Object.entries({
    width: String(size), height: String(size), viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
  })) node.setAttribute(name, value);
  return node;
}

function shapes(doc, node, list) {
  for (const [tag, attrs] of list) {
    const shape = doc.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
    node.append(shape);
  }
  return node;
}

/** Іконка застосунку `id` розміром `size` px (24 або 48). */
export function appIcon(doc, id, size) {
  if (hasAppMark(id)) {
    const img = doc.createElement('img');
    img.className = 'ws-app-mark';
    img.src = APP_MARKS[id].src;
    img.alt = '';
    img.width = size;
    img.height = size;
    img.decoding = 'async';
    img.setAttribute('aria-hidden', 'true');
    img.draggable = false;
    return img;
  }
  return shapes(doc, svg(doc, size), APP_ICONS[id] || []);
}

/** Стрілка «↗» дії картки. */
export function arrowIcon(doc) {
  const node = svg(doc, 18);
  node.setAttribute('stroke-width', '1.7');
  return shapes(doc, node, [['path', { d: 'M5 19 19 5M8 5h11v11' }]]);
}

export function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
