#!/usr/bin/env node
// Макет команд настільного застосунку для easyBASE у браузері (лише синтетичні дані).
// Збирає синтетичну теку (tests/fixtures/easybase-synthetic.mjs), читає її справжнім читачем Rust
// (tests/helpers/easybase-reader.mjs → cargo run --example excel_form_contract_runner) і пише
// скрипт ініціалізації, який ставить `window.__TAURI_INTERNALS__ = { invoke }` у кожен фрейм.
// Драйвер і смоук підключають його через `context.addInitScript({ path })` (`--init <файл>`).
//
//   CARGO_TARGET_DIR=… node .claude/skills/run-easywar/easybase-mock.mjs [--out /tmp/easywar-easybase-mock.js]
//
// Нічого з src/ на цей файл і на згенерований скрипт не посилається (tests/easybase-boundaries.test.mjs).
// Згенерований скрипт не комітиться: він лежить у /tmp.
//
// Перемикачі в сторінці: `window.__EASYBASE_MOCK__.set({ locked, readError, stale, delay, stray })`,
// `.reset()`, `.calls`, `.unknown`, `.dump()`, `.stray`. Перемикачі й «профіль» живуть у sessionStorage
// вкладки, тож переживають перезавантаження. Те саме з адреси: `&ebmock=locked,error,stale,slow,stray`.
//  - locked: true — profile_data_* відмовляють так, як Rust без входу в профіль;
//  - readError: '<файл>' (true — книга ПММ) — excel_form_inspect/read для цього файла падають
//    (читання теки не кешує файл із помилкою, але кешує решту: вмикайте до завантаження сторінки);
//  - stale: '<файл>' (true — книга ПММ) — table_repo_scan віддає для файла новіший час і розмір
//    (вмикайте після першого читання й подайте подію focus вікна: дашборд позначить «застарілі»);
//  - delay: мс — затримка відповідей команд, крім profile_data_* (видно стан «завантажуються»);
//  - stray: true — лише для смоуку: excel_form_read віддає одну дату відпустки з 2016 року замість
//    синтетичної (запис посеред інших відпусток), тож «Весь доступний період» має одну не враховану
//    дату («Обріж»). Яку саме і що має показати перелік — у `.stray` (обчислено тут ядром easyBASE).
//    Вмикайте до завантаження сторінки: прочитані аркуші дашборд не перечитує.
import { writeFileSync } from 'node:fs';

const ROOT = new URL('../../../', import.meta.url);
const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : fallback; };
const OUT = opt('--out', '/tmp/easywar-easybase-mock.js');

const fixture = await import(new URL('tests/fixtures/easybase-synthetic.mjs', ROOT).href);
const reader = await import(new URL('tests/helpers/easybase-reader.mjs', ROOT).href);

const cases = await fixture.syntheticWorkbooks();
const output = reader.readBooks(cases);
if (output.errors?.length) {
  console.error('Читач повідомив про помилки синтетичних книг:', JSON.stringify(output.errors).slice(0, 400));
  process.exit(1);
}

// Справжня форма id теки в застосунку: folder-<24 hex>.
const FOLDER = {
  id: 'folder-0e5b000000000000000a5e01',
  path: '/synthetic/easybase-sample',
  label: fixture.SYNTHETIC_FOLDER,
  createdAt: `${fixture.SYNTHETIC_TODAY}T08:00:00Z`,
};

// Документ Word 97–2003 (.doc) лише в скані теки: плитка E1 — «Відкрити в EasyDoc» і підказка, без «Відкрити».
const DOC97 = { name: 'Пам’ятка чергового (синтетична).doc', size: 4096, modified: `${fixture.SYNTHETIC_TODAY}T08:00:00Z`, format: 'doc', writable: false, readOnlyReason: null };
// «Обріж»: одна відокремлена дата відпустки. Беремо перший запис зі справжньою датою відпустки
// посеред інших (не найранішу й не найпізнішу), ставимо 09.02.2016 і ядром easyBASE перевіряємо,
// що межі «Весь доступний період» не змінилися, а в переліку не врахованих — рівно ця дата.
const STRAY_VALUE = '09.02.2016';
const STRAY_DATE = '2016-02-09';
const journal = fixture.syntheticJournal();
const dataCore = await import(new URL('src/workspace/easybase/easybase-data-core.js', ROOT).href);
const dashCore = await import(new URL('src/workspace/easybase/easybase-dashboard-core.js', ROOT).href);
const datasetOf = views => dataCore.buildDataset({ ...output, views, journal }, { today: fixture.SYNTHETIC_TODAY });
const base = datasetOf(output.views);
const leaveDates = base.people.map(person => person.leave?.start).filter(Boolean).sort();
const isoOf = text => { const m = /^(\d\d)\.(\d\d)\.(\d{4})$/u.exec(String(text ?? '').trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const patchView = (view, stray) => (view.fileName === stray.fileName && view.layout?.sheet === stray.sheet
  ? { ...view, layout: { ...view.layout, records: view.layout.records.map(record => (record.row === stray.row
    ? { ...record, values: { ...record.values, [stray.field]: stray.value } } : record)) } }
  : view);
let stray = null;
for (const view of output.views) {
  const field = (view.layout?.fields ?? []).find(item => item.label === 'Відпустка');
  if (!field) continue;
  for (const record of view.layout.records ?? []) {
    const iso = isoOf(record.values?.[field.id]);
    if (record.vacant || !iso || iso <= leaveDates[0] || iso >= leaveDates.at(-1)) continue;
    const candidate = { fileName: view.fileName, sheet: view.layout.sheet, row: record.row, field: field.id, value: STRAY_VALUE };
    const next = datasetOf(output.views.map(item => patchView(item, candidate)));
    const rows = dashCore.outlierRows(next);
    const same = next.range.from === base.range.from && next.range.to === base.range.to;
    if (!same || rows.length !== 1 || rows[0].date !== STRAY_DATE || rows[0].reason !== 'isolated' || !rows[0].where) continue;
    stray = { ...candidate, range: { from: base.range.from, to: base.range.to }, note: dashCore.outlierNote(1), expect: rows[0] };
    break;
  }
  if (stray) break;
}
if (!stray) {
  console.error('Макет: не знайшов запису для перемикача stray (дата відпустки посеред інших, яку «Обріж» відкидає сама).');
  process.exit(1);
}

const data = {
  folder: FOLDER,
  fuelFile: fixture.SYNTHETIC_FILES.pmm,
  docFile: DOC97.name,
  files: [...output.files, DOC97],
  books: output.books,
  views: output.views,
  extras: output.extras,
  journal,
  stray,
};

// Тіло скрипта сторінки: без залежностей, лише вбудовані дані.
function pageScript(DATA) {
  if (window.__EASYBASE_MOCK__) return;
  const STATE_KEY = 'easywar-easybase-mock';
  const LOCKED = 'дані профілю заблоковані: увійдіть у профіль';
  const blank = () => ({ switches: { locked: false, readError: null, stale: null, delay: 0, stray: false }, profile: {} });
  const load = () => {
    try { return Object.assign(blank(), JSON.parse(sessionStorage.getItem(STATE_KEY) || 'null') || {}); } catch { return blank(); }
  };
  const save = state => { try { sessionStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { /* приватне вікно */ } };
  const state = load();
  const query = new URLSearchParams(location.search).get('ebmock');
  if (query) {
    const words = new Set(query.split(','));
    if (words.has('locked')) state.switches.locked = true;
    if (words.has('error')) state.switches.readError = DATA.fuelFile;
    if (words.has('stale')) state.switches.stale = DATA.fuelFile;
    if (words.has('slow')) state.switches.delay = 1500;
    if (words.has('stray')) state.switches.stray = true;
    save(state);
  }
  const fileOf = value => (value === true ? DATA.fuelFile : value || null);
  const calls = [];
  const unknown = [];
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const copy = value => (value == null ? value : JSON.parse(JSON.stringify(value)));
  const bump = file => {
    const time = Date.parse(file.modified || '2026-12-07T08:00:00Z') + 3600 * 1000;
    return { ...file, modified: new Date(time).toISOString().replace('.000Z', 'Z'), size: (file.size || 0) + 1 };
  };

  async function answer(cmd, a) {
    const sw = state.switches;
    switch (cmd) {
      case 'table_repo_list_folders': return [copy(DATA.folder)];
      case 'table_repo_scan': {
        const stale = fileOf(sw.stale);
        return DATA.files.map(file => (file.name === stale ? bump(file) : copy(file)));
      }
      case 'excel_form_inspect': {
        if (a.fileName === fileOf(sw.readError)) throw `Не вдалося прочитати «${a.fileName}»: файл пошкоджено (макет easyBASE).`;
        const book = DATA.books.find(item => item.fileName === a.fileName);
        if (!book) throw `Файл «${a.fileName}» не знайдено в теці.`;
        return copy(book);
      }
      case 'excel_form_read': {
        if (a.fileName === fileOf(sw.readError)) throw `Не вдалося прочитати «${a.fileName}»: файл пошкоджено (макет easyBASE).`;
        const view = DATA.views.find(item => item.fileName === a.fileName && item.layout?.sheet === a.sheet);
        if (!view) throw `Аркуш «${a.sheet}» не знайдено.`;
        const out = copy(view);
        const st = DATA.stray;
        if (sw.stray && out.fileName === st.fileName && out.layout.sheet === st.sheet) {
          for (const record of out.layout.records) if (record.row === st.row) record.values[st.field] = st.value;
        }
        return out;
      }
      case 'excel_form_check_extras': {
        const hit = DATA.extras.find(item => item.fileName === a.fileName && item.sheet === a.sheet);
        if (!hit) throw 'На аркуші немає рядків заголовка.';
        return copy(hit);
      }
      case 'excel_form_folder_journal': return copy(DATA.journal).slice(0, a.limit || DATA.journal.length);
      case 'excel_form_history': return [];
      case 'table_repo_open_in_editor': return null;
      case 'collective_share_inbox': return { code: 'none' };
      case 'profile_data_get':
        if (sw.locked) throw LOCKED;
        return Object.hasOwn(state.profile, a.key) ? { key: a.key, value: state.profile[a.key], modified: '2026-12-07T08:00:00Z' } : null;
      case 'profile_data_set':
        if (sw.locked) throw LOCKED;
        state.profile[a.key] = a.value;
        save(state);
        return null;
      case 'profile_data_remove': {
        if (sw.locked) throw LOCKED;
        const had = Object.hasOwn(state.profile, a.key);
        delete state.profile[a.key];
        save(state);
        return had;
      }
      case 'profile_data_list':
        if (sw.locked) throw LOCKED;
        return Object.keys(state.profile).filter(key => key.startsWith(a.prefix || '')).sort()
          .map(key => ({ key, modified: '2026-12-07T08:00:00Z' }));
      default:
        unknown.push(cmd);
        throw `Макет easyBASE: команда «${cmd}» недоступна.`;
    }
  }

  async function invoke(cmd, a = {}) {
    calls.push({ cmd, fileName: a?.fileName ?? null, key: a?.key ?? null });
    const delay = Number(state.switches.delay) || 0;
    if (delay > 0 && !String(cmd).startsWith('profile_data_')) await sleep(delay);
    return answer(cmd, a || {});
  }

  window.__EASYBASE_MOCK__ = {
    folder: copy(DATA.folder),
    files: DATA.files.map(file => file.name),
    fuelFile: DATA.fuelFile,
    stray: copy(DATA.stray),
    calls,
    unknown,
    get switches() { return { ...state.switches }; },
    set(patch) { Object.assign(state.switches, patch || {}); save(state); return { ...state.switches }; },
    reset() { const fresh = blank(); state.switches = fresh.switches; state.profile = fresh.profile; save(state); },
    dump() { return copy(state.profile); },
  };
  window.__TAURI_INTERNALS__ = { invoke };
}

const script = `// Згенеровано .claude/skills/run-easywar/easybase-mock.mjs — синтетичні дані, не комітити.\n(${pageScript.toString()})(${JSON.stringify(data)});\n`;
writeFileSync(OUT, script);
console.log(`easybase mock -> ${OUT} (${data.files.length} файли, ${data.books.length} книги, ${data.views.length} аркуші, ${Math.round(script.length / 1024)} КБ)`);
console.log(`тека: ${FOLDER.label} (${FOLDER.id}); файли: ${data.files.map(file => file.name).join(' | ')}`);
console.log(`stray: ${stray.fileName} · ${stray.sheet}, рядок ${stray.row}, графа ${stray.field} → ${stray.value} (${stray.expect.where})`);
