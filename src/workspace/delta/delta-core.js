// Чиста логіка картки «Браузер для Delta» (src/workspace/delta/app.js). Остаточна перевірка доменів
// і адрес — у Rust (src-tauri/src/delta_browser.rs); тут лише розбір форми й підписи стану.

/** Найбільше доменів у списку (той самий ліміт, що MAX_HOSTS у Rust). */
export const MAX_HOSTS = 16;

/** Рядки поля «Дозволені домени» → список без порожніх і дублікатів (регістр не важливий). */
export function parseHostsText(text) {
  const seen = new Set();
  const hosts = [];
  for (const line of String(text || '').split(/[\s,;]+/)) {
    const host = line.trim().replace(/\.$/, '').toLowerCase();
    if (!host || seen.has(host)) continue;
    seen.add(host);
    hosts.push(host);
  }
  return hosts;
}

/** Список доменів → текст поля, по одному на рядок. */
export function hostsToText(hosts) {
  return (Array.isArray(hosts) ? hosts : []).join('\n');
}

/** Налаштування з форми в об'єкт для команди delta_browser_settings_set. */
export function settingsFromForm({ enabled, hostsText, startUrl }) {
  return { enabled: Boolean(enabled), hosts: parseHostsText(hostsText), startUrl: String(startUrl || '').trim() };
}

/** Нормалізує відповідь Rust (або порожнечу) у налаштування. Типово — вимкнено. */
export function normalizeSettings(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    enabled: source.enabled === true,
    hosts: Array.isArray(source.hosts) ? source.hosts.filter(host => typeof host === 'string') : [],
    startUrl: typeof source.startUrl === 'string' ? source.startUrl : '',
  };
}

/** Підпис стану для картки. */
export function statusLabel(settings, available) {
  if (!available) return 'Лише в настільному застосунку EasyWAR';
  const value = normalizeSettings(settings);
  if (!value.enabled) return 'Вимкнено';
  return `Увімкнено: ${value.hosts.length} ${value.hosts.length === 1 ? 'домен' : 'доменів'}`;
}

/** Чи можна натиснути «Відкрити браузер». */
export function canOpen(settings, available) {
  const value = normalizeSettings(settings);
  return Boolean(available) && value.enabled && value.hosts.length > 0 && value.startUrl !== '';
}
