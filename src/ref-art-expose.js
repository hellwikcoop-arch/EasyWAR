// Адреси силуетів і контурів (src/ref-art) для легасі-дашборда ПС: блок «Тип ЛА» бере їх для типів без вбудованого фото
// (Mirage 2000, Су-25). Vite хешує webp у збірці, тому шлях відомий лише через import.meta.glob у ref-art-urls.js.
import { ART_URLS } from './ref-art-urls.js';
window.__EW_REF_ART = ART_URLS;
document.dispatchEvent(new Event('ew:ref-art'));
