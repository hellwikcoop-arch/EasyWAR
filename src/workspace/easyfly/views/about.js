// «Про застосунок»: що це за модуль і ліцензія вбудованого шрифту. Мережі немає.
import { el } from '../ui.js';

export function render() {
  return el('div', { class: 'ef-view ef-about' },
    el('header', { class: 'ef-today-head' }, el('h1', { text: 'Про застосунок' })),
    el('section', { class: 'ef-glow-card ef-about-card' },
      el('p', { class: 'ef-about-name', text: 'EasyFLY' }),
      el('p', { text: 'Облік строків, льотної зміни й штурманських документів. Модуль EasyWAR для телефона і робочого столу.' }),
      el('p', {}, el('strong', { text: 'Працює без мережі. ' }), 'На телефоні дані зашифровано парольною фразою; файл .easyfly — копія для перенесення.'),
      el('p', {}, el('strong', { text: 'Довідкові розрахунки. ' }), 'Калькулятори штурмана не замінюють керівних документів і паперової льотної книжки. Затвердження в застосунку немає.')),
    el('section', { class: 'ef-glow-card ef-about-card' },
      el('h2', { text: 'Ліцензії та автори' }),
      el('p', {}, el('strong', { text: 'Шрифт Manrope' })),
      el('p', { class: 'ef-glow-quiet', text: 'Copyright 2018 The Manrope Project Authors. SIL Open Font License 1.1. Шрифт вбудовано в застосунок (латиниця й кирилиця, накреслення 300–600) і не завантажується з мережі. Повний текст ліцензії — у файлі fonts/OFL.txt поруч зі шрифтом.' }),
      el('p', {}, el('strong', { text: 'Картинки' })),
      el('p', { class: 'ef-glow-quiet', text: 'Силует вертольота на стартовому екрані, замку та в «Польотах» — похідне зображення від 3D-моделі «Mi-8TB (War Thunder)», автор KojfDiscord (sketchfab.com/KojfDiscord), джерело sketchfab.com/3d-models/mi-8tb-war-thunder-war-thunder-9e8deeb240964b2eba81b462041e8967. Ліцензія CC BY 4.0 (creativecommons.org/licenses/by/4.0). Змінено: силует без текстур, кадрування, тонування й розмиття. Автор моделі EasyFLY не схвалював і з ним не пов\'язаний.' }),
      el('p', { class: 'ef-glow-quiet', text: 'Шолом у профілі пілота — власна графіка EasyFLY. Картинки вбудовано в застосунок; з мережі нічого не завантажується. Повне зазначення авторства — у вікні «Ліцензії» EasyWAR.' }),
      el('p', { class: 'ef-glow-quiet', text: 'Погоду з мережі цей модуль не запитує: вітер у калькулятор вводять вручну.' })));
}