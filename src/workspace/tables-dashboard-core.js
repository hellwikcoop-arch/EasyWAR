// Дашборд репозиторію таблиць (вкладка «Таблиці» → «Дашборд»): чиста логіка без DOM і Tauri.
// Вхід — те, що вже повертають команди репозиторію (`excel_form_inspect`, `excel_form_read`,
// `excel_form_history`): розпізнані форми з записами. Вихід — модель у дусі модуля ПС: картки
// основних показників, описи діаграм для того самого `chartModel` (dashboard-module-charts-core.js),
// стан таблиць, журнал записів і плоский список записів для «Бази даних». Нічого не записує й
// не перераховує підсумки у файлах: усі числа — лише з клітинок записів.
// Перевірка — tests/workspace-tables-dashboard.test.mjs (лише синтетичні дані).
import { aircraftFieldsOf, aircraftName, recordAircraft } from './tables-aircraft-core.js';
import { markFieldIds } from './tables-core.js';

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

const RANK = /звання/;
const CLASS = /^клас$|класність$/;
const MEDICAL = /ллк|влк/;
const MEDICAL_MONTHS = 12;
const PMO_MONTHS = 6;

/**
 * Медичний огляд з графи «ЛЛК» (правило власника, 2026-12-05): дата в графі — день, коли ЛЛК
 * пройдено (і «18.12.2025», і «амбул. 06.01.26» — амбулаторно). Наступна ЛЛК — через 12 місяців,
 * ПМО — через 6 місяців після ЛЛК (як в EasyFLY). Дата може стояти всередині тексту.
 * Повертає { date, kind: 'ЛЛК', ambulatory, months, due, pmoDue } або null.
 */
export function medicalExam(text) {
  const raw = String(text ?? '');
  const date = parseDay(raw.match(/\d{1,2}\.\d{1,2}\.\d{2,4}/)?.[0]);
  if (!date) return null;
  return {
    date, kind: 'ЛЛК', ambulatory: /амбул/i.test(raw), months: MEDICAL_MONTHS,
    due: addMonths(date, MEDICAL_MONTHS), pmoDue: addMonths(date, PMO_MONTHS),
  };
}
const SOON_DAYS = 30;

/**
 * Ключ особи для підрахунку без дублів між формами: прізвище + ініціали в нижньому регістрі.
 * «Капустяний Роман Григорович» і «КАПУСТЯНИЙ Р.Г.» → «капустяний р г». Порожньо → ''.
 */
export function personKey(text) {
  const tokens = lower(text).replace(/[^a-zа-яіїєґ'’\s.-]/giu, ' ').split(/[\s.]+/u).filter(Boolean);
  if (!tokens.length) return '';
  return [tokens[0], ...tokens.slice(1, 3).map(token => token[0])].join(' ');
}

/** Дата клітинки «дд.мм.рррр» / «дд.мм.рр» → Date (UTC-полудень) або null. */
export function parseDay(text) {
  const match = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})\s*$/.exec(String(text ?? ''));
  if (!match) return null;
  const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
  const date = new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[1]), 12));
  return date.getUTCDate() === Number(match[1]) ? date : null;
}

const dayText = date => `${String(date.getUTCDate()).padStart(2, '0')}.${String(date.getUTCMonth() + 1).padStart(2, '0')}.${date.getUTCFullYear()}`;

function addMonths(date, months) {
  const next = new Date(date.getTime());
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

const classLabel = value => {
  const text = String(value ?? '').trim();
  if (/^[1-3]$/.test(text)) return `${text} клас`;
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
};

const cellText = value => String(value ?? '').replace(/\s*\n\s*/g, ' ').trim();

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
export function dashboardModel(books = [], { now = new Date() } = {}) {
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
  const vacantBySection = new Map();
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

  const persons = new Map();
  let personRecords = 0;
  const formsOut = [];
  for (const { book, view, layout } of forms) {
    const formId = `${book.file?.name ?? view.fileName ?? ''}|${layout.sheet}`;
    const personal = layout.kind !== 'fuel';
    const rankField = personal ? fieldsMatching(layout, RANK, ['text'])[0] : null;
    const classField = personal ? (layout.fields ?? []).find(field => !field.key && CLASS.test(lower(field.label).trim())) : null;
    const medicalFields = personal ? fieldsMatching(layout, MEDICAL, ['date', 'text']) : [];
    const keyFields = (layout.fields ?? []).filter(field => field.key);
    const filled = field => layout.records.some(record => !record.vacant && cellText(record.values?.[field.id]));
    formsOut.push({
      id: formId,
      label: `${book.file?.name ?? ''} · ${layout.sheet}`,
      kindLabel: layout.kindLabel,
      columns: [...keyFields, ...(layout.fields ?? []).filter(field => !field.key && filled(field))]
        .map(field => ({ id: field.id, label: field.label, kind: field.kind, key: Boolean(field.key) })),
    });
    const flightFields = flightFieldsOf(layout);
    const typeFields = personal ? aircraftFieldsOf(layout) : [];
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
        formId,
        values: record.values ?? {},
        rank: rankField ? cellText(record.values?.[rankField.id]).replace(/\s+/g, '') : '',
        klass: classField ? classLabel(cellText(record.values?.[classField.id])) : '',
        marks: record.vacant ? [] : markFields.filter(field => isMarked(record.values?.[field.id])).map(field => field.label.replace(/ \(2-й рядок\)$/, '')),
        fuel: isFuel,
        person: !isFuel && !record.vacant ? personKey(record.key) : '',
        aircraft: typeFields.length ? recordAircraft(layout, record, typeFields).map(item => item.id) : [],
      });
      if (record.vacant) {
        vacant += 1;
        add(bySection, section, 0);
        add(vacantBySection, section);
        continue;
      }
      add(bySection, section);
      add(byKind, layout.kindLabel || 'Інша форма');
      const who = personal ? personKey(record.key) || `${formId}|${record.row}` : '';
      let person = null;
      if (who) {
        person = persons.get(who);
        if (!person) {
          person = { key: record.key, section, forms: new Set(), hours: null, rank: '', klass: '', medical: null, where: null };
          persons.set(who, person);
        }
        person.forms.add(formId);
        personRecords += 1;
        const where = { fileName: book.file?.name ?? view.fileName ?? '', sheet: layout.sheet, row: record.row, writable: Boolean(view.writable), formId };
        person.where ??= where;
        // Графи одного запису (і 2-й рядок графи) складаємо; та сама особа в іншій формі — беремо більше.
        let recordHours = null;
        for (const field of flightFields) {
          const value = parseQuantity(record.values?.[field.id]);
          if (value == null) continue;
          flightCells += 1;
          recordHours = (recordHours ?? 0) + value;
        }
        if (recordHours != null && (person.hours == null || recordHours > person.hours)) person.hours = recordHours;
        if (!person.rank && rankField) person.rank = cellText(record.values?.[rankField.id]).replace(/\s+/g, '');
        if (!person.klass && classField) person.klass = classLabel(cellText(record.values?.[classField.id]));
        for (const field of medicalFields) {
          const exam = medicalExam(record.values?.[field.id]);
          if (exam && (!person.medical || exam.due > person.medical.due)) person.medical = { ...exam, ...where };
        }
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

  const rankCount = new Map();
  const classCount = new Map();
  const attention = [];
  let medicalChecked = 0;
  let medicalExpired = 0;
  let medicalSoon = 0;
  let multiForm = 0;
  for (const person of persons.values()) {
    if (person.forms.size > 1) multiForm += 1;
    if (person.hours != null) {
      flightHours += person.hours;
      flightPeople.add(person);
      add(flight, person.section, person.hours);
    }
    if (person.rank) add(rankCount, person.rank);
    if (person.klass) add(classCount, person.klass);
    if (person.medical) {
      medicalChecked += 1;
      const due = person.medical.due;
      const days = Math.floor((due.getTime() - now.getTime()) / 86400000);
      if (days < 0 || days <= SOON_DAYS) {
        if (days < 0) medicalExpired += 1;
        else medicalSoon += 1;
        attention.push({
          key: person.key, what: person.medical.kind, date: dayText(person.medical.date), due: dayText(due), days,
          status: days < 0 ? 'Прострочено' : 'Скоро', tone: days < 0 ? 'bad' : 'warn',
          fileName: person.medical.fileName, sheet: person.medical.sheet, row: person.medical.row,
          writable: person.medical.writable, formId: person.medical.formId,
        });
      }
    }
  }
  attention.sort((a, b) => a.days - b.days);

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
      id: 'records', label: persons.size ? 'Льотний склад' : 'Записи', sub: persons.size ? 'Без дублів між формами' : 'Рядки форм', icon: 'people', tone: 'blue',
      value: String(persons.size || people),
      note: persons.size
        ? `Записів про осіб: ${personRecords}${multiForm ? ` · у кількох формах: ${multiForm}` : ''} · розділів: ${sections}`
        : `Форм: ${forms.length} · розділів: ${sections}`,
    },
    {
      // Макет «Глибина»: вакантні посади — всередині картки укомплектованості, смуга — частка зайнятих.
      id: 'vacant', label: 'Укомплектованість', sub: 'Зайняті посади', icon: 'vacant', tone: vacant ? 'amber' : 'green',
      value: `${share(people, records.length)}%`, bar: share(people, records.length), vacant,
      note: `Зайнято ${people} з ${records.length} посад`,
    },
  ];
  if (markCells) {
    kpis.push({
      id: 'marks', label: 'Готовність', sub: 'Заповнені позначки «+»', icon: 'check', tone: 'green',
      value: `${share(markedCells, markCells)}%`, bar: share(markedCells, markCells), note: `${markedCells} з ${markCells} клітинок`,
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

  if (medicalChecked) {
    kpis.push({
      id: 'medical', label: 'ЛЛК', sub: `ВЛК — ${MEDICAL_MONTHS} міс., ПМО — ${PMO_MONTHS} міс.`, icon: 'medical',
      tone: medicalExpired ? 'red' : medicalSoon ? 'amber' : 'green',
      value: String(medicalExpired), note: `Спливає за ${SOON_DAYS} днів: ${medicalSoon} · осіб з датою: ${medicalChecked}`,
      alert: medicalExpired > 0,
    });
  }

  // Розділи для блоку «Записи і наліт за розділами» та списку вакансій: записи без розділу йдуть
  // окремою смугою, щоб не забивати стовпчики.
  const sectionRows = [...bySection.keys()].filter(key => key !== NO_SECTION).map(section => ({
    section, records: bySection.get(section) ?? 0, vacant: vacantBySection.get(section) ?? 0, hours: flight.has(section) ? flight.get(section) : null,
  })).sort((a, b) => (b.records + b.vacant) - (a.records + a.vacant) || collator.compare(a.section, b.section));
  const noSection = { records: bySection.get(NO_SECTION) ?? 0, vacant: vacantBySection.get(NO_SECTION) ?? 0, hours: flight.get(NO_SECTION) ?? null };
  const staffing = {
    total: records.length, occupied: people, vacant, share: share(people, records.length),
    bySection: [...sectionRows, ...(noSection.vacant ? [{ section: NO_SECTION, ...noSection }] : [])]
      .filter(row => row.vacant > 0).sort((a, b) => b.vacant - a.vacant || collator.compare(a.section, b.section))
      .map(row => ({ section: row.section, vacant: row.vacant, total: row.records + row.vacant })),
  };

  const charts = [];
  if (byKind.size > 1) {
    charts.push({ id: 'kinds', title: 'Записи за формами', sub: 'Вид розпізнаної форми', module: donut('Форма', 'Записи'), rows: topRows(byKind) });
  }
  if (classCount.size) {
    charts.push({ id: 'class', title: 'Класність', sub: 'Особи за графою «клас»', module: donut('Клас', 'Особи'), rows: topRows(classCount) });
  }
  if (rankCount.size) {
    charts.push({ id: 'rank', title: 'Військові звання', sub: 'Особи за графою «звання»', module: horizontal('Звання', 'Особи'), rows: topRows(rankCount) });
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
    else if (book.file?.format === 'doc') state = { label: 'Word 97–2003 не читається', tone: 'bad' };
    else if (book.file?.format === 'docx') state = { label: 'Документ Word', tone: 'neutral' };
    else if (!book.file?.writable) state = { label: 'Лише перегляд', tone: 'warn' };
    else if (!recognised.length) state = { label: 'Форму не розпізнано', tone: 'warn' };
    return {
      name: book.file?.name ?? '',
      kinds: [...new Set(recognised.map(sheet => sheet.kindLabel))].join(', ') || '—',
      records: recognised.reduce((sum, sheet) => sum + sheet.records - (sheet.vacant ?? 0), 0),
      vacant: recognised.reduce((sum, sheet) => sum + (sheet.vacant ?? 0), 0),
      modified: book.file?.modified ?? '',
      openable: ['xlsx', 'xls', 'docx'].includes(book.file?.format),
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
    forms: formsOut,
    attention,
    sections: sectionRows,
    noSection,
    flightKnown: flight.size > 0,
    staffing,
    totals: { files: filesTotal, forms: forms.length, people, persons: persons.size, vacant, sections },
  };
}

/**
 * Підсумкова картка блоку «Типи повітряних суден»: скільки типів, осіб з хоча б одним типом
 * (без дублів) і сумарний наліт на типах.
 */
export function aircraftSummary(types = [], records = []) {
  const people = new Set(records.filter(record => !record.vacant && record.aircraft?.length).map(record => record.person || `${record.formId}|${record.row}`));
  return { types: types.length, people: people.size, hours: types.reduce((sum, type) => sum + (type.hours ?? 0), 0) };
}

/** Частка для смуги розділу: від найбільшого розділу (записи + вакантні). */
export function sectionShare(row, rows) {
  const max = Math.max(1, ...rows.map(item => item.records + item.vacant));
  return { occupied: Math.round((row.records / max) * 100), vacant: Math.round((row.vacant / max) * 100) };
}

/** Записи «Бази даних»: пошук за ПІБ / розділом / файлом, лише зайняті або всі. */
/**
 * Відповідність запису «фільтру з кліку» (картка чи стовпчик діаграми):
 * { type: 'section' | 'kind' | 'rank' | 'class' | 'mark' | 'key' | 'people' | 'fuel' | 'aircraft', value }.
 */
export function matchesFacet(record, facet) {
  if (!facet?.type) return true;
  const value = String(facet.value ?? '');
  switch (facet.type) {
    case 'section': return record.section === value || record.section.startsWith(`${value} · `);
    case 'kind': return record.kindLabel === value;
    case 'rank': return !record.vacant && record.rank === value;
    case 'class': return !record.vacant && record.klass === value;
    case 'mark': return (record.marks ?? []).includes(value);
    case 'key': return record.key === value;
    case 'people': return !record.vacant && !record.fuel;
    case 'fuel': return Boolean(record.fuel);
    case 'aircraft': return (record.aircraft ?? []).includes(value);
    default: return true;
  }
}

/** Що робить клік по стовпчику / сектору діаграми: фільтр «Бази даних». */
/** Фільтр «Бази даних» за типом повітряного судна (картка блоку «Типи повітряних суден»). */
export function aircraftFacet(id) {
  return { type: 'aircraft', value: id, label: `Тип: ${aircraftName(id)}` };
}

export function chartFacet(chartId, category) {
  if (!category || category === 'Інші (згруповано)') return null;
  switch (chartId) {
    case 'sections':
    case 'flight': return { type: 'section', value: category, label: `Розділ: ${category}` };
    case 'staffing': return category === 'Вакантно' ? { type: 'vacant', value: '', label: 'Лише вакантні' } : { type: 'people', value: '', label: 'Зайняті посади' };
    case 'kinds': return { type: 'kind', value: category, label: `Форма: ${category}` };
    case 'class': return { type: 'class', value: category, label: `Клас: ${category}` };
    case 'rank': return { type: 'rank', value: category, label: `Звання: ${category}` };
    case 'marks': return { type: 'mark', value: category, label: `Позначка «+»: ${category}` };
    case 'fuel-left':
    case 'fuel-flow': return { type: 'key', value: category, label: category };
    default: return null;
  }
}

export function filterDashboardRecords(records, { query = '', vacantOnly = false, formId = '', facet = null } = {}) {
  const needle = lower(query).trim();
  return (records ?? []).filter(record => {
    if ((vacantOnly || facet?.type === 'vacant') && !record.vacant) return false;
    if (formId && record.formId !== formId) return false;
    if (!matchesFacet(record, facet)) return false;
    if (!needle) return true;
    const texts = [record.key, record.section, record.fileName, record.sheet, record.kindLabel, record.rank];
    // Обрано одну форму — шукаємо й у всіх її графах (звання, посада, дата тощо).
    if (formId) texts.push(...Object.values(record.values ?? {}));
    return texts.some(value => lower(value).includes(needle));
  });
}

/** Підсумок відфільтрованих записів: «записів N · осіб M» (особа може бути в кількох формах). */
export function facetCountText(records) {
  const list = records ?? [];
  const persons = new Set(list.map(record => record.person).filter(Boolean)).size;
  return persons && persons !== list.length ? `записів ${list.length} · осіб ${persons}` : `записів ${list.length}`;
}

/** Тексти клітинок запису для колонок обраної форми (перенесення рядка → пробіл). */
export function formColumnsText(columns, record) {
  const keyColumns = (columns ?? []).filter(column => column.key).length;
  return (columns ?? []).map(column => {
    const text = cellText(record?.values?.[column.id]);
    // Ключ (ПІБ) може не лежати у values: тоді показуємо ключ запису, якщо ключова графа одна.
    return text || (column.key && keyColumns === 1 ? cellText(record?.key) : '');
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

const SECOND_ROW_LABEL = /\s*\(2-й рядок\)\s*$/;

/**
 * Таблиця обраної форми для «Бази даних», як на папері: ПІБ першою графою, записи групами за
 * розділом (рядок-заголовок замість графи «Розділ»), «(2-й рядок)» — другим рядком тієї самої
 * клітинки, підпис «Група / графа» — двоповерховою шапкою. Числа вирівнюються праворуч,
 * позначки («+», «VII») — по центру.
 * → { columns: [{ id, ids, label, group, sub, align, key }], groups: [{ title, records }], twoRows }
 */
export function formTableModel(columns, records) {
  const list = columns ?? [];
  const marks = markFieldIds({ fields: list, records: records ?? [] });
  const merged = [];
  for (const column of list) {
    const base = String(column.label ?? '').replace(SECOND_ROW_LABEL, '');
    const parent = SECOND_ROW_LABEL.test(column.label ?? '') && merged.findLast(item => item.label === base);
    if (parent) { parent.ids.push(column.id); continue; }
    const path = base.split(' / ').map(part => part.trim()).filter(Boolean);
    merged.push({
      id: column.id, ids: [column.id], label: base, key: Boolean(column.key),
      group: path.length > 1 ? path[0] : '', sub: path.length > 1 ? path.slice(1).join(' · ') : base,
      align: marks.has(column.id) ? 'mark' : column.kind === 'number' ? 'num' : 'text',
    });
  }
  const ordered = [...merged.filter(column => column.key), ...merged.filter(column => !column.key)];
  const groups = [];
  for (const record of records ?? []) {
    const title = record.section || 'Без розділу';
    let group = groups[groups.length - 1];
    if (!group || group.title !== title) groups.push(group = { title, records: [] });
    group.records.push(record);
  }
  return { columns: ordered, groups, twoRows: ordered.some(column => column.group) };
}

/** Текст клітинки таблиці форми: значення графи й її «2-го рядка» через перенос. */
export function formCellText(column, record, keyColumns = 1) {
  const text = column.ids.map(id => cellText(record?.values?.[id])).filter(Boolean).join('\n');
  return text || (column.key && keyColumns === 1 ? cellText(record?.key) : '');
}

/** Підказки для назви банера easyBASE (поле вільне: можна написати будь-що). */
export const BANNER_TITLE_SUGGESTIONS = Object.freeze([
  'Заступник командира з льотної роботи',
  'Командир ескадрильї',
  'Начальник штабу',
  'Старший штурман',
  'Інспектор-льотчик',
  'Дашборд ескадрильї',
  'Дашборд бригади',
]);
export const BANNER_TITLE_MAX = 80;

/** Назва банера: власний текст (обрізаний, без зайвих пробілів) або назва теки. */
export function bannerTitle(custom, folderLabel) {
  const text = String(custom ?? '').replace(/\s+/g, ' ').trim().slice(0, BANNER_TITLE_MAX);
  return text || String(folderLabel ?? '').trim() || 'Тека';
}
