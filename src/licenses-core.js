// «Ліцензії» у меню «⋯» стартового екрана: чиста логіка (без DOM).
// Дані — src/licenses-data.json, їх збирає `node script/licenses.mjs` з файлів CREDITS.md
// (автори моделей, джерела карти) і з ліцензій бібліотек (npm, Rust).

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = text => String(text ?? '').replace(/[&<>"']/g, ch => ESC[ch]);

// посилання відкриваються в системному браузері лише після кліку користувача; у тексті — тільки http(s)
const SAFE_URL = /^https?:\/\/[^\s<>"']+$/i;

function inline(text) {
  const parts = [];
  // `код`, <https://…>, голі https://…, **жирний**
  const re = /`([^`]+)`|<(https?:\/\/[^>\s]+)>|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?»”])|\*\*([^*]+)\*\*/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    parts.push(escapeHtml(text.slice(last, m.index)));
    if (m[1] != null) parts.push('<code>' + escapeHtml(m[1]) + '</code>');
    else if (m[2] != null || m[3] != null) {
      const url = m[2] ?? m[3];
      parts.push(SAFE_URL.test(url) ? '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(url) + '</a>' : escapeHtml(url));
    } else parts.push('<strong>' + escapeHtml(m[4]) + '</strong>');
    last = re.lastIndex;
  }
  parts.push(escapeHtml(text.slice(last)));
  return parts.join('');
}

/** Простий безпечний Markdown → HTML: заголовки ###…######, списки «- », абзаци, `код`, посилання, **жирний**. */
export function markdownToHtml(md) {
  const out = [];
  let para = [], list = null;
  const flushPara = () => { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } };
  const flushList = () => { if (list) { out.push('<ul>' + list.map(li => '<li>' + inline(li) + '</li>').join('') + '</ul>'); list = null; } };
  for (const raw of String(md ?? '').split(/\r?\n/)) {
    const line = raw.trimEnd();
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { flushPara(); flushList(); const lvl = Math.min(6, h[1].length + 2); out.push('<h' + lvl + '>' + inline(h[2]) + '</h' + lvl + '>'); continue; }
    const li = /^\s*[-*]\s+(.*)$/.exec(line);
    if (li) { flushPara(); (list ||= []).push(li[1]); continue; }
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if (list && /^\s{2,}\S/.test(raw)) { list[list.length - 1] += ' ' + line.trim(); continue; }
    flushList(); para.push(line.trim());
  }
  flushPara(); flushList();
  return out.join('\n');
}

/** Пошук: лишає розділи, де трапився запит (без урахування регістру); бібліотеки — лише рядки зі збігом. */
export function filterLicenses(data, query) {
  const q = String(query || '').trim().toLowerCase();
  const sections = (data && data.sections) || [];
  const libs = (data && data.libraries) || [];
  if (!q) return { sections, libraries: libs };
  return {
    sections: sections.filter(s => (s.title + '\n' + s.markdown).toLowerCase().includes(q)),
    libraries: libs.map(g => ({ ...g, items: g.items.filter(it => (it.name + ' ' + it.license).toLowerCase().includes(q)) })).filter(g => g.items.length),
  };
}

/** Короткий підсумок для шапки вікна. */
export function licensesSummary(data) {
  const sections = (data && data.sections) || [];
  const libs = ((data && data.libraries) || []).reduce((n, g) => n + g.items.length, 0);
  return sections.length + ' розділів авторів і джерел · ' + libs + ' бібліотек';
}
