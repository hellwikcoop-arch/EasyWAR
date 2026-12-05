// Ангар не входить у граф HTML Vite: сторінка підключає цей файл як є.
import { detectHangarModule } from './onboarding-core.js';
import { mountOnboarding } from './onboarding-shell.js';

const hash = () => {
  const raw = (location.hash || '').replace(/^#/, '').split('/')[0];
  return raw ? `#${raw}` : '#hangar';
};

// Лише смуга навігації й підпис: полотно, ресурси та інструменти перегляду не змінюються.
export function mountGalleryChrome(doc) {
  if (!doc.querySelector('.hx-mode') || doc.getElementById('ew-gallery-layout')) return;
  const style = doc.createElement('style');
  style.id = 'ew-gallery-layout';
  style.textContent = `
    .hx-mode{flex-wrap:wrap;gap:6px 10px}
    .hx-mode .seg{flex-wrap:wrap;max-width:100%;min-width:0}
    .hx-mode .seg button{box-sizing:border-box;padding:6px 10px;min-height:34px}
    .hx-mode .seg button:focus-visible{outline-offset:-2px}
    .hx-mode .en-sub{margin-left:0}
    .hx-mode #mHint{overflow-wrap:anywhere}
    .hx-mode .ew-help-trigger{margin-inline-start:auto}
    .ew-gallery-caption.hx-band{position:relative;inset:auto;height:auto;min-height:34px;padding:6px 10px;margin:6px 0 0;grid-auto-flow:row;background:#121b20;border:1px solid #36424c}
    .ew-gallery-caption.hx-band::before,.ew-gallery-caption.hx-band::after{content:none}
    .ew-gallery-caption.hx-band .nm{color:#edf2fa;max-width:100%;overflow-wrap:anywhere;white-space:normal;text-align:center;line-height:1.2;font-size:15px}
    .ew-gallery-caption.hx-band .nm small{display:inline-block;margin-left:6px;font-size:10px;color:#b5c5d6}
  `;
  doc.head.append(style);
  for (const stage of doc.querySelectorAll('.fig > .stage')) {
    const caption = stage.querySelector(':scope > .hx-band');
    if (!caption) continue;
    caption.classList.add('ew-gallery-caption');
    stage.after(caption);
  }
}

if (typeof document !== 'undefined') {
  mountGalleryChrome(document);
  mountOnboarding({ module: detectHangarModule(hash()) });
}
