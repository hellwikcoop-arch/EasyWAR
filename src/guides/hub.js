// Хаб easyWIKI: картки ангара й гаража, довідник БпАК (його в ангарі немає) і довідник бригад.
// Сторінка працює без мережі. Старі 3D-довідники техніки звідси більше не відкриваються.
import { HUB_LINKS, hangarHref } from '../hangar-catalog-core.js';
import { canOpenHangar, easywikiStatus, hangarBaseFor, renderPackagePanel } from '../easywiki-runtime.js';
import { BRIGADES } from './brigades/brigades-data.js';

const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};
const plural = (n, one, few, many) => {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
};

// Мініатюри карток: банери власника (banner-*, 640×360 webp, 06.12.2026) для всіх карток техніки
// й БпАК, банер «Підрозділи Сил оборони» для бригад. Біля назв карток ангара й гаража — їхні значки
// (icon-hangar, icon-garage, 96×96 webp).
const THUMB_BY_MODE = { hangar: 'banner-aviation', enemy: 'banner-enemy', 'enemy-air': 'banner-enemy-air' };
const BANNER_BY_CAT = { tank: 'banner-ground', ifv: 'banner-ifv', art: 'banner-artillery', ad: 'banner-ppo', eng: 'banner-eng' };
const thumbFor = link => THUMB_BY_MODE[link.mode]
  || (link.mode === 'garage' && link.cat ? BANNER_BY_CAT[link.cat] || null : null);
const thumb = name => {
  const img = el('img', 'thumb');
  img.src = new URL(`./hub-thumbs/${name}.webp`, import.meta.url).href;
  img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.draggable = false;
  return img;
};

const TITLE_ICON = { hangar: 'icon-hangar', garage: 'icon-garage' };
const titleIcon = name => {
  const img = thumb(name);
  img.className = 'title-ico';
  img.width = 28; img.height = 28;
  img.setAttribute('aria-hidden', 'true');
  return img;
};

const cards = document.getElementById('cards');
const hangarCards = [];
for (const link of HUB_LINKS) {
  const card = el('a', 'card');
  card.href = hangarHref(link, '../');
  const t = thumbFor(link);
  if (t) card.append(thumb(t));
  const title = el('h2', '', link.title);
  const icon = TITLE_ICON[link.mode];
  if (icon) title.prepend(titleIcon(icon));
  card.append(title, el('p', 'count', link.count), el('p', 'note', link.note));
  cards.append(card);
  hangarCards.push([card, link]);
}

// У застосунку ангар і гараж — окремий пакет: без нього картки ведуть на панель встановлення.
const packagePanel = document.getElementById('package');
function applyPackageStatus(status) {
  const openable = canOpenHangar(status);
  for (const [card, link] of hangarCards) {
    if (openable) {
      card.href = hangarHref(link, hangarBaseFor(status, '../'));
      card.removeAttribute('aria-disabled');
    } else {
      card.href = '#package';
      card.setAttribute('aria-disabled', 'true');
    }
  }
  if (!packagePanel) return;
  renderPackagePanel(packagePanel, status, { onChange: applyPackageStatus });
  packagePanel.hidden = !packagePanel.firstChild;
}
easywikiStatus().then(applyPackageStatus).catch((error) => {
  console.warn('easyWIKI: стан пакета недоступний', error);
});

const uav = el('a', 'card');
uav.href = './uav/index.html';
// Банер БПЛА від власника (06.12.2026) замість знімка довідника, що стилістично відрізнявся.
uav.append(thumb('banner-uav'));
uav.append(el('h2', '', 'БпАК'), el('p', 'count', 'Окремий довідник'), el('p', 'note', 'Bayraktar TB2, tailsitter-дрони й SH-60B. У ангарі цих моделей немає.'));
cards.append(uav);

const brigades = el('a', 'card');
brigades.href = './brigades/index.html';
brigades.append(thumb('banner-brigades'));
brigades.append(el('h2', '', 'Довідник бригад'), el('p', 'count', `${BRIGADES.length} ${plural(BRIGADES.length, 'частина', 'частини', 'частин')}`), el('p', 'note', 'Емблеми, назви, тип частини, рід військ і призначення. Пошук за номером чи назвою.'));
cards.append(brigades);

if (window.top === window.self) document.getElementById('back').hidden = false;
