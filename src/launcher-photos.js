// Фото родів військ для стартового екрана «Колонки» і заставки: один перелік на обидва шари,
// щоб інтро збирало рівно ті кадри, які потім стоять у смугах. Без DOM.
// Лише через new URL(..., import.meta.url): так Vite кладе файли у dist/assets; рядок './brand-art/…'
// працює тільки в dev-сервері, у зібраному застосунку дає 404.

/** Фото власника на весь екран: розгорнута колонка (сцена). */
export const PHOTO_SRC = Object.freeze({
  pvk: new URL('./brand-art/columns/pvk.webp', import.meta.url).href,
  air: new URL('./brand-art/columns/air.webp', import.meta.url).href,
  army: new URL('./brand-art/columns/army.webp', import.meta.url).href,
  artillery: new URL('./brand-art/columns/artillery.webp', import.meta.url).href,
  dshv: new URL('./brand-art/columns/dshv.webp', import.meta.url).href,
  rocket: new URL('./brand-art/columns/rocket.webp', import.meta.url).href,
  custom: new URL('./brand-art/columns/custom.webp', import.meta.url).href,
  sso: new URL('./brand-art/columns/sso.webp', import.meta.url).href,
});

// Лише для смуг: той самий кадр, у якому предмет віддалено до розміру парашутиста УДШВ, а небо, землю й
// боки добудовано (script/column_photos.py). Розгорнутий вигляд показує фото власника з PHOTO_SRC.
export const COLUMN_PHOTO_SRC = Object.freeze({
  pvk: new URL('./brand-art/columns/pvk-column.webp', import.meta.url).href,
  air: new URL('./brand-art/columns/air-column.webp', import.meta.url).href,
  army: new URL('./brand-art/columns/army-column.webp', import.meta.url).href,
  artillery: new URL('./brand-art/columns/artillery-column.webp', import.meta.url).href,
  rocket: new URL('./brand-art/columns/rocket-column.webp', import.meta.url).href,
});

/** Кадр смуги для id: окремий кадр смуги, якщо є, інакше фото власника; невідомий id — ''. */
export function stripPhoto(id) {
  return COLUMN_PHOTO_SRC[id] || PHOTO_SRC[id] || '';
}
