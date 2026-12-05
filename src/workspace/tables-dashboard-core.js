// Дашборд репозиторію таблиць (вкладка «Таблиці» → «Дашборд»): чиста логіка без DOM і Tauri.
// Вхід — те, що вже повертають команди репозиторію (`excel_form_inspect`, `excel_form_read`,
// `excel_form_history`): розпізнані форми з записами. Вихід — модель у дусі модуля ПС: картки
// основних показників, описи діаграм для того самого `chartModel` (dashboard-module-charts-core.js),
// стан таблиць, журнал записів і плоский список записів для «Бази даних». Нічого не записує й
// не перераховує підсумки у файлах: усі числа — лише з клітинок записів.
// Перевірка — tests/workspace-tables-dashboard.test.mjs (лише синтетичні дані).

const collator = new Intl.Collator('uk', { sensitivity: 'base', numeric: true });

const NO_SECTION = 'Без розділу';
const BAR_LIMIT = 10;

const lower = text => String(text ?? '').toLocaleLowerCase('uk');

/**
 * Кількість з тексту клітинки: «12,5» → 12.5, «55т» → 55, «384:50» → 384.83 (години:хвилини),
 * «1 250» → 1250. Порожньо, дата чи слово → null.
 */
export function parseQuantity(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const clock = /^(\d{1,5}):([0-5]\d)$/.exec(raw);
  if (clock) return Number(clock[1]) + Number(clock[2]) / 60;
  if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(raw)) return null;
  const match = /^[-+]?\d[\d\s ]*(?:[.,]\d+)?/.exec(raw);
  if (!match) return null;
  const rest = raw.slice(match[0].length).trim();
  // «55т», «20 т», «12 год» — так; «12/3», «3а» з довгим хвостом — ні.
  if (rest && !/^[a-zа-яіїєґ.%]{1,5}$/iu.test(rest)) return null;
  const value = Number(match[0].replace(/[\s ]/g, '').replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/** Позначка заповнена: «+», «X», «так» тощо — будь-який непорожній текст, крім «-» і «0». */
export function isMarked(text) {
  const value = String(text ?? '').trim();
  return value !== '' && value !== '-' && value !== '–' && value !== '0';
}

/** Години в підпис «384:50». */
export function hoursText(hours) {
  if (hours == null || !Number.isFinite(hours)) return '—';
  const total = Math.round(hours * 60);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Число з пробілами тисяч і комою: 1250.5 → «1 250,5». */
export function numberText(value, digits = 1) {
  if (value == null || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(digits));
  return rounded.toLocaleString('uk-UA', { maximumFractionDigits: digits }).replace(/ /g, ' ');
}

const FLIGHT = /наліт/;
const FLIGHT_TOTAL = /загальн\S*\s+наліт/;
const FLIGHT_YEAR = /наліт\D*(20\d\d)/;

/**
 * Графи нальоту однієї форми без подвійного рахунку: спершу «Загальний наліт»; якщо його нема —
 * графи за найпізніший рік; інакше решта граф «Наліт», крім «по типах», «ВНЗ», «середній».
 * У формах ПММ наліт — текстова довідка, його не рахуємо.
 */
export function flightFieldsOf(layout) {
  if (layout?.kind === 'fuel') return [];
  const all = fieldsMatching(layout, FLIGHT);
  const total = all.filter(field => FLIGHT_TOTAL.test(String(field.label ?? '').toLocaleLowerCase('uk')));
  if (total.length) return total;
  const year = field => Number(String(field.label ?? '').toLocaleLowerCase('uk').match(FLIGHT_YEAR)?.[1] ?? 0);
  const latest = Math.max(0, ...all.map(year));
  if (latest) return all.filter(field => year(field) === latest);
  return all.filter(field => !/тип|внз|середн/.test(String(field.label ?? '').toLocaleLowerCase('uk')));
}
const FUEL_LEFT = /залишок|наявн/;
const FUEL_IN = /отриман|надійшл|прибул/;
const FUEL_OUT = /використ|витрач|видан/;

function fieldsMatching(layout, pattern, kinds = ['number', 'text']) {
  return (layout?.fields ?? []).filter(field => !field.key && kinds.includes(field.kind) && pattern.test(lower(field.label)));
}

const sectionOf = record => (record.section ?? []).filter(Boolean).join(' · ') || NO_SECTION;

function sumField(records, field) {
  let total = 0;
  let cells = 0;
  for (const record of records) {
    const value = parseQuantity(record.values?.[field.id]);
    if (value == null) continue;
    total += value;
    cells += 1;
  }
  return { total, cells };
}

const horizontal = (category, value) => ({
  visualKind: 'horizontal-bar',
  fields: [
    { key: 'category', label: category, dataType: 'text', role: 'dimension', aggregation: 'none' },
    { key: 'value', label: value, dataType: 'number', role: 'metric', aggregation: 'sum' },
  ],
});

const donut = (category, value) => ({ ...horizontal(category, value), visualKind: 'donut' });

/** Топ-N категорій за спаданням, решта — «Інші». */
function topRows(map, limit = BAR_LIMIT) {
  const entries = [...map.entries()].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]));
  const head = entries.slice(0, limit).map(([category, value]) => ({ category, value: Number(value.toFixed(2)) }));
  const tail = entries.slice(limit).reduce((sum, [, value]) => sum + value, 0);
  if (tail > 0) head.push({ category: 'Інші', value: Number(tail.toFixed(2)) });
  return head;
}

const add = (map, key, value = 1) => map.set(key, (map.get(key) ?? 0) + value);

/**
 * Модель дашборда. `books` — [{ file: RepoFile, summary?: BookSummary, views: FormView[],
 * history?: { journal }, error?: текст }] у тому порядку, у якому їх прочитано.
 */
export function dashboardModel(books = []) {
  const list = Array.isArray(books) ? books : [];
  const forms = [];
  for (const book of list) {
    for (const view of book.views ?? []) {
      if (!view?.layout?.records?.length) continue;
      forms.push({ book, view, layout: view.layout });
    }
  }

  const records = [];
  const bySection = new Map();
  const byKind = new Map();
  const flight = new Map();
  const fuelLeft = new Map();
  const fuelRows = [];
  const marks = new Map();
  let vacant = 0;
  let markCells = 0;
  let markedCells = 0;
  let flightHours = 0;
  let flightCells = 0;
  const flightPeople = new Set();
  let fuelTotal = 0;
  let fuelCells = 0;

  for (const { book, view, layout } of forms) {
    const flightFields = flightFieldsOf(layout);
    const markFields = (layout.fields ?? []).filter(field => !field.key && field.kind === 'mark');
    const isFuel = layout.kind === 'fuel';
    const leftFields = isFuel ? fieldsMatching(layout, FUEL_LEFT) : [];
    const inFields = isFuel ? fieldsMatching(layout, FUEL_IN) : [];
    const outFields = isFuel ? fieldsMatching(layout, FUEL_OUT) : [];
    for (const record of layout.records) {
      const section = sectionOf(record);
      records.push({
        key: record.key || (record.vacant ? 'Вакантна посада' : '—'),
        vacant: Boolean(record.vacant),
        section,
        kindLabel: layout.kindLabel,
        fileName: book.file?.name ?? view.fileName ?? '',
        sheet: layout.sheet,
        row: record.row,
        writable: Boolean(view.writable),
      });
      if (record.vacant) {
        vacant += 1;
        add(bySection, section, 0);
        continue;
      }
      add(bySection, section);
      add(byKind, layout.kindLabel || 'Інша форма');
      for (const field of flightFields) {
        const value = parseQuantity(record.values?.[field.id]);
        if (value == null) continue;
        flightHours += value;
        flightCells += 1;
        flightPeople.add(`${book.file?.name}|${layout.sheet}|${record.row}`);
        add(flight, section, value);
      }
      for (const field of markFields) {
        markCells += 1;
        if (!isMarked(record.values?.[field.id])) continue;
        markedCells += 1;
        add(marks, field.label.replace(/ \(2-й рядок\)$/, ''));
      }
      if (isFuel) {
        const pick = fields => {
          const sums = fields.map(field => parseQuantity(record.values?.[field.id])).filter(value => value != null);
          return sums.length ? sums.reduce((sum, value) => sum + value, 0) : null;
        };
        const left = pick(leftFields);
        const income = pick(inFields);
        const spent = pick(outFields);
        const label = record.key || section;
        if (left != null) {
          fuelTotal += left;
          fuelCells += 1;
          add(fuelLeft, label, left);
        }
        if (income != null || spent != null) fuelRows.push({ category: label, value: income ?? 0, reference_value: spent ?? 0 });
      }
    }
  }

  const people = records.length - vacant;
  const sections = [...bySection.keys()].filter(key => key !== NO_SECTION).length;
  const filesTotal = list.length;
  const writableFiles = list.filter(book => book.file?.writable).length;
  const failed = list.filter(book => book.error).length;
  const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

  const kpis = [
    {
      id: 'files', label: 'Таблиці', sub: 'У теці репозиторію', icon: 'table', tone: 'blue',
      value: String(filesTotal),
      note: failed ? `Не прочитано: ${failed}` : `Для внесення даних: ${writableFiles}`,
      alert: failed > 0,
    },
    {
      id: 'records', label: 'Записи', sub: 'Особи й рядки форм', icon: 'people', tone: 'blue',
      value: String(people), note: `Форм: ${forms.length} · розділів: ${sections}`,
    },
    {
      id: 'vacant', label: 'Вакантні', sub: 'Посади без особи', icon: 'vacant', tone: vacant ? 'amber' : 'green',
      value: String(vacant), share: share(vacant, records.length), note: `${share(vacant, records.length)}% від усіх посад`,
    },
  ];
  if (markCells) {
    kpis.push({
      id: 'marks', label: 'Готовність', sub: 'Заповнені позначки «+»', icon: 'check', tone: 'green',
      value: `${share(markedCells, markCells)}%`, share: share(markedCells, markCells), note: `${markedCells} з ${markCells} клітинок`,
    });
  }
  if (flightCells) {
    kpis.push({
      id: 'flight', label: 'Наліт', sub: 'Загальний наліт осіб, год', icon: 'plane', tone: 'blue',
      value: flightHours >= 10000 ? `${numberText(flightHours, 0)} год` : hoursText(flightHours), note: `Осіб: ${flightPeople.size} · у середньому ${hoursText(flightHours / flightPeople.size)}`,
    });
  }
  if (fuelCells) {
    kpis.push({
      id: 'fuel', label: 'Пальне', sub: 'Залишок за ПММ', icon: 'fuel', tone: 'amber',
      value: numberText(fuelTotal), note: `Записів з залишком: ${fuelCells}`,
    });
  }

  const charts = [];
  if (people || vacant) {
    charts.push({
      id: 'sections', title: 'Записи за розділами', sub: 'Скільки осіб у кожному розділі форм', wide: true,
      module: horizontal('Розділ', 'Записи'), rows: topRows(bySection),
    });
    charts.push({
      id: 'staffing', title: 'Укомплектованість', sub: 'Зайняті й вакантні посади',
      module: donut('Стан', 'Посади'), rows: [{ category: 'Зайнято', value: people }, { category: 'Вакантно', value: vacant }].filter(row => row.value > 0),
    });
  }
  if (byKind.size > 1) {
    charts.push({ id: 'kinds', title: 'Записи за формами', sub: 'Вид розпізнаної форми', module: donut('Форма', 'Записи'), rows: topRows(byKind) });
  }
  if (flight.size) {
    charts.push({
      id: 'flight', title: 'Наліт за розділами', sub: 'Загальний наліт осіб розділу, год', wide: true,
      module: horizontal('Розділ', 'Години'), rows: topRows(flight),
    });
  }
  if (marks.size) {
    charts.push({
      id: 'marks', title: 'Підготовка за видами', sub: 'Кількість позначок «+» у графі', wide: true,
      module: horizontal('Графа', 'Позначки'), rows: topRows(marks),
    });
  }
  if (fuelLeft.size) {
    charts.push({ id: 'fuel-left', title: 'Залишок пального', sub: 'За записом ПММ', module: horizontal('Частина', 'Залишок'), rows: topRows(fuelLeft) });
  }
  if (fuelRows.length) {
    charts.push({
      id: 'fuel-flow', title: 'Отримано й використано', sub: 'Пальне за записом ПММ', wide: true,
      module: {
        visualKind: 'grouped-columns',
        fields: [
          { key: 'category', label: 'Частина', dataType: 'text', role: 'dimension', aggregation: 'none' },
          { key: 'value', label: 'Отримано', dataType: 'number', role: 'metric', aggregation: 'sum' },
          { key: 'reference_value', label: 'Використано', dataType: 'number', role: 'metric', aggregation: 'sum' },
        ],
      },
      rows: fuelRows.slice(0, BAR_LIMIT),
    });
  }

  const files = list.map(book => {
    const sheets = book.summary?.sheets ?? [];
    const recognised = sheets.filter(sheet => sheet.kind !== 'unknown' && sheet.records > 0);
    let state = { label: 'Внесення даних', tone: 'good' };
    if (book.error) state = { label: 'Не прочитано', tone: 'bad' };
    else if (book.file?.format === 'docx') state = { label: 'Документ Word', tone: 'neutral' };
    else if (!book.file?.writable) state = { label: 'Лише перегляд', tone: 'warn' };
    else if (!recognised.length) state = { label: 'Форму не розпізнано', tone: 'warn' };
    return {
      name: book.file?.name ?? '',
      kinds: [...new Set(recognised.map(sheet => sheet.kindLabel))].join(', ') || '—',
      records: recognised.reduce((sum, sheet) => sum + sheet.records - (sheet.vacant ?? 0), 0),
      vacant: recognised.reduce((sum, sheet) => sum + (sheet.vacant ?? 0), 0),
      modified: book.file?.modified ?? '',
      state,
      error: book.error ?? '',
    };
  });

  const journal = list
    .flatMap(book => (book.history?.journal ?? []).map(entry => ({ ...entry, fileName: entry.fileName || book.file?.name || '' })))
    .sort((a, b) => String(b.writtenAt ?? '').localeCompare(String(a.writtenAt ?? '')))
    .slice(0, 12)
    .map(entry => {
      let cells = [];
      try {
        cells = JSON.parse(entry.cells ?? '[]');
      } catch {
        cells = [];
      }
      return {
        when: String(entry.writtenAt ?? '').replace('T', ' ').slice(0, 16),
        key: entry.recordKey ?? '',
        fileName: entry.fileName,
        sheet: entry.sheet ?? '',
        cells: Array.isArray(cells) ? cells.length : 0,
      };
    });

  return {
    empty: !forms.length,
    kpis,
    charts,
    files,
    journal,
    records,
    totals: { files: filesTotal, forms: forms.length, people, vacant, sections },
  };
}

/** Записи «Бази даних»: пошук за ПІБ / розділом / файлом, лише зайняті або всі. */
export function filterDashboardRecords(records, { query = '', vacantOnly = false } = {}) {
  const needle = lower(query).trim();
  return (records ?? []).filter(record => {
    if (vacantOnly && !record.vacant) return false;
    if (!needle) return true;
    return [record.key, record.section, record.fileName, record.sheet].some(value => lower(value).includes(needle));
  });
}

/** Підпис часу оновлення: «оновлено 05.12.2026 14:20». */
export function updatedText(date = new Date()) {
  const pad = value => String(value).padStart(2, '0');
  return `оновлено ${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Читає теку для дашборда тими самими командами, що й вкладка: кожна книга .xlsx/.xls —
 * огляд і всі аркуші з записами; .xlsx, у які можна писати, — ще й журнал записів. Помилка
 * одного файла не зупиняє решту: вона потрапляє в `error` цієї книги.
 */
export async function loadDashboardBooks(api, folderId, files) {
  const books = [];
  for (const file of files ?? []) {
    if (file.format !== 'xlsx' && file.format !== 'xls') {
      books.push({ file, views: [] });
      continue;
    }
    try {
      const summary = await api.inspect(folderId, file.name);
      const views = [];
      for (const sheet of summary.sheets ?? []) {
        if (!sheet.records) continue;
        views.push(await api.read(folderId, file.name, sheet.name));
      }
      const history = file.writable ? await api.history(folderId, file.name).catch(() => null) : null;
      books.push({ file, summary, views, history });
    } catch (error) {
      books.push({ file, views: [], error: String(error?.message ?? error ?? 'Помилка читання') });
    }
  }
  return books;
}
