// easyBASE: каталог модулів дашборда і те, які з них можна поставити на цю теку. 45 модулів
// (20 + 14 + 4 + 2 + 5) перенесено з прототипу easyBASE (core.js, «каталог модулів») майже дослівно,
// з трьома змінами за планом:
// - модуль бере таблиці за видом форми з читача (`kinds`: roster — «Бойовий розрахунок», training —
//   «Рівень підготовки», fuel — ПММ), а не за сталими назвами таблиць; модулі ГКП — з будь-якого аркуша,
//   що має графи ГКП;
// - позначок етапу немає (кожен модуль після побудови існує), рівні й типи лишаються;
// - прев'ю в каталозі — лише `{ kind, variant }` для `charts.preview`, без значень із таблиць.
// Роки в підписах («Наліт за 2026») — з набору даних (`dataset.years`, з підписів «Наліт за <рік>»),
// «сьогодні» — з набору (`dataset.today`). Стан теки (`state`) — те, що читає ядро дашборда:
//   { decisions: { roles: { [columnKey]: 'confirmed' | 'rejected' }, addedColumns: [{ id, tableKey,
//     label, role, addedBy, place: 'main' | 'own' }], hiddenColumns: [columnKey], links: { accepted,
//     declined } }, instances: [{ moduleId, … }] }
// (документ теки — docs/WORKSPACE.md; `instances` можна передати й як `state.layout.instances`).
// Без `decisions.roles` ролі граф беруться такими, як їх дав набір даних.
// Чиста логіка без DOM, без «зараз» і без мережі. Перевірка — tests/easybase-catalog-core.test.mjs.
import { cleanLabel } from '../tables-label-core.js';
import { carries, normalizeRoleDecisions, roleLabel, structureRoles } from './easybase-roles-core.js';
import { GKP_MISSING_REASON, LINK_UNIT } from './easybase-data-core.js';
import { TABLES, count, joinAnd, quote } from './easybase-format-core.js';

/* ------------------------------------------------------------------ сталі */

export const SIZES = Object.freeze([2, 4, 6, 8, 12]);
export const STYLES = Object.freeze(['standard', 'branch', 'command']);
/** «За змістом» (auto) — типовий; бурштинового й рожевого немає: вони збігалися з тонами «увага» і «погано». */
export const ACCENTS = Object.freeze(['auto', 'lime', 'blue', 'teal', 'violet', 'silver']);
export const BACKGROUNDS = Object.freeze(['none', 'grid', 'glow']);
export const PERIOD_MODES = Object.freeze(['week', 'month', 'all', 'range']);
export const TABS = Object.freeze(['dashboard', 'people', 'files']);
export const COPY_LIMIT = 4;
export const LIST_LIMIT = 8;
export const TABLE_LIMIT = 12;
export const SOON_DAYS = 30;
export const ART_KINDS = Object.freeze(['contour', 'grid', 'bars']);
/** Ролі, яких у таблицях не шукають: їх дає сам EasyWAR (час запису — з журналу записів). */
export const SYSTEM_ROLES = Object.freeze(['writeTime']);
/** Графи таблиці ГКП (ERRATA E1/E2 прототипу): аркуш із будь-якою з них — таблиця ГКП. */
export const GKP_ROLES = Object.freeze(['gkpDuty', 'gkpControls', 'gkpCheckDate', 'gkpLastControl']);
/** Модулі персоналізації, яким таблиця не потрібна. */
export const STATIC_PERSONAL = Object.freeze(['p-text', 'p-image', 'p-carousel']);
/** Назви видів форм так, як їх дає читач. */
export const KIND_LABELS = Object.freeze({ roster: 'Бойовий розрахунок', training: 'Рівень підготовки', fuel: 'Забезпечення пальним (ПММ)' });

/** Прогалини даних, з якими модуль стоїть, але лишається порожнім (картка каталогу каже це заздалегідь). */
const DATA_NOTE_GAPS = Object.freeze(['leave-calendar', 'fuel-dynamics']);

/* ------------------------------------------------------------------ тексти */

export const MSG = Object.freeze({
  copyLimit: 'Один модуль на одній таблиці можна поставити не більш як 4 рази.',
  unfilled: 'Стовпці додано в easyBASE. Додайте у файл стовпці з такими назвами (кнопка «Відкрити в EasyGreen») — і модуль оживе.',
  linkUnit: 'У таблиці ПММ немає «Підрозділу», але є «Військова частина». Зв’язати, щоб фільтр за підрозділом діяв і тут?',
  linkAccept: 'Зв’язати',
  linkDecline: 'Не зв’язувати',
  linkBreak: 'Розірвати',
  personal: 'Особисті дані: модулі з цього стовпця не пропонуються',
  noTab: 'Цей модуль нікуди не веде: його стовпців немає на вкладках',
  noTabPersonal: 'Модуль персоналізації нікуди не веде',
  removeNote: 'Стовпці й дані в таблиці залишаються',
  removeNotePersonal: 'Дані в таблицях не зміняться',
  periodNoDate: 'Не залежить від періоду: у таблиці цього модуля немає дати.',
  periodPersonal: 'Не залежить від періоду.',
  periodCarousel: 'Слайди беруть період зі своїх модулів.',
  periodSmart: 'Не залежить від періоду: модуль сам порівнює рік із попереднім, а місяць — із попереднім місяцем.',
  bannerNumber: 'Число береться з даних. Вписати його вручну не можна.',
  notPeriod: 'Не залежить від періоду',
  notPeriodShort: 'Без періоду',
  ownPeriod: 'Свій період',
  sharedPeriod: 'Як у спільній панелі',
  filterIgnored: 'Фільтр не діє: немає стовпця',
  lastPart: 'У модулі має лишитися хоча б одна частина.',
  notAvailable: 'Цей модуль поки недоступний: спершу додайте потрібні стовпці.',
  alreadyAdded: 'Стовпці для цього модуля вже додано.',
  notAdded: 'Спершу додайте стовпці для цього модуля.',
  noMainTable: 'У теці немає таблиці, до якої можна дописати ці стовпці. Створіть окрему таблицю.',
  carouselEmpty: 'У каруселі ще немає модулів. Додайте їх через меню модуля: «Додати до каруселі».',
  carouselSelf: 'Карусель не можна покласти в карусель.',
  carouselHas: 'Цей модуль уже є в каруселі.',
  noVacancies: 'Вакантних посад немає.',
  noSuchRows: 'У таблицях немає записів для цього модуля.',
  noAttention: 'Прострочених і близьких строків ЛЛК немає.',
  noJournal: 'Записів через EasyWAR ще не було.',
  noJournalPeriod: 'За цей період записів через EasyWAR не було.',
  noFuelPeriod: 'За цей період у ПММ немає жодного звіту.',
  noEvents: 'За цей період подій немає.',
  noSource: 'Оберіть показник у налаштуваннях банера.',
  unknownModule: 'Модуль не знайдено',
  breakExample: 'Пороги 30 і 60 днів узято для прикладу.',
  fuelMonthly: 'Бракує: помісячних аркушів ПММ — у книзі лише підсумок за рік, тож динаміки за місяцями немає.',
  leaveDays: 'Бракує: тривалості відпусток — у графі «Відпустка» лише одна дата (за приміткою форми — дата виходу з основної частини відпустки), без кількості днів, тож календар не побудувати.',
});

export const LABELS = Object.freeze({
  filterRoles: Object.freeze({
    unit: 'Підрозділ', crewRole: 'Категорія', rank: 'Звання', klass: 'Клас', acType: 'Тип ПС', vacant: 'Посади', medicalStatus: 'ЛЛК',
  }),
  filterColumns: Object.freeze({
    unit: 'Підрозділ', crewRole: 'Категорія', rank: 'Військове звання', klass: 'Клас', acType: 'Тип ПС', vacant: 'П.І.Б.', medicalStatus: 'ЛЛК',
  }),
  levels: Object.freeze({ simple: 'Простий', composite: 'Складніший', complex: 'Складний' }),
  groups: Object.freeze({ data: 'Модулі з даних', personal: 'Персоналізація' }),
  sizes: Object.freeze({ 2: 'Мала', 4: 'Третина', 6: 'Половина', 8: 'Дві третини', 12: 'Вся ширина' }),
  styles: Object.freeze({ standard: 'Звичайний', branch: 'Кольори роду військ', command: 'Пункт керування' }),
  accents: Object.freeze({ auto: 'За змістом', lime: 'Лаймовий', blue: 'Синій', teal: 'Бірюзовий', violet: 'Фіолетовий', silver: 'Сріблястий' }),
  backgrounds: Object.freeze({ none: 'Без фону', grid: 'Сітка', glow: 'Світіння' }),
  periodModes: Object.freeze({ week: 'Тиждень', month: 'Місяць', all: 'Весь доступний період', range: 'Обраний період' }),
  statuses: Object.freeze({
    ok: 'Дані є', empty: 'Немає даних', loading: 'Дані завантажуються…', error: 'Не вдалося прочитати таблицю',
    stale: 'Дані застаріли: таблицю змінено після читання',
  }),
  roleStates: Object.freeze({ confirmed: 'підтверджено', proposed: 'пропозиція', ambiguous: 'кілька ролей', unknown: 'не визначено' }),
  roleActions: Object.freeze({ confirm: 'Підтвердити', reject: 'Це не вона' }),
  views: Object.freeze({
    kpi: 'Показник', bars: 'Горизонтальні смуги', columns: 'Вертикальні стовпчики', stacked: 'Складені смуги',
    share: 'Частки', ring: 'Кільце', segmented: 'Смуга з частин', meters: 'Шкали', line: 'Лінії', area: 'Області',
    histogram: 'Гістограма', calendar: 'Календар', pivot: 'Зведена таблиця', timeline: 'Стрічка часу', list: 'Список',
    tiles: 'Плитки', table: 'Таблиця', stats: 'Показники', banner: 'Банер', image: 'Зображення',
    smart: 'Розумний показник', carousel: 'Карусель',
  }),
  parts: Object.freeze({ number: 'число', change: 'зміна', ring: 'кільце частки', bars: 'стовпчики за місяцями' }),
  columnTypes: Object.freeze({ text: 'текст', number: 'число', date: 'дата', mark: 'позначка' }),
  places: Object.freeze({ main: 'Додати до основної таблиці', own: 'Створити окрему таблицю для цього модуля' }),
  tabs: Object.freeze({ dashboard: 'Дашборд', people: 'Льотний склад', files: 'Файли' }),
  /** Шторки, які відкриває картка модуля без вкладки (`opensPanel`). */
  panels: Object.freeze({ links: 'Зв’язки таблиць' }),
  modes: Object.freeze({ view: 'Перегляд', edit: 'Конструктор' }),
  medicalStatuses: Object.freeze({ expired: 'прострочено', soon: 'спливає за 30 днів', pmo: 'ПМО скоро', ok: 'дійсна' }),
  vacancy: Object.freeze({ vacant: 'вакантні', occupied: 'зайняті' }),
  arts: Object.freeze({ contour: 'Горизонталі', grid: 'Сітка', bars: 'Навскісні смуги' }),
  typeBadges: Object.freeze({
    live: 'живий', fixed: 'статичний', big: 'великий', mid: 'середній', small: 'малий', smart: '«розумний»', manual: 'з ручним розміром',
  }),
});

/* ------------------------------------------------------------------ каталог */

const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

function mod(id, title, spec) {
  const record = Object.assign({
    id, title, group: 'data', level: 'simple', kind: 'kpi', views: null, size: { w: 4, minW: 4 }, kinds: [], gkp: false,
    needs: [], dateRole: null, pickRoles: [], opensTab: null, opensPanel: null, parts: [], about: '', adds: [], place: null, mainKind: null,
    ownTable: null, placeLabel: null, noFilters: false, several: false, setting: null, typeBadges: [],
  }, spec);
  if (!record.views) record.views = [record.kind];
  return record;
}
const D02 = ['roster'];
const PEOPLE = ['roster', 'training'];
const F21 = ['training'];
const PMM = ['fuel'];
const KPI = { w: 2, minW: 2 };

/**
 * Каталог у порядку прототипу. Тексти з роками тут загальні («за рік»); `modulesFor(dataset)` вписує
 * роки з набору даних і переписує модулі пального для книги ПММ лише з річним підсумком.
 */
export const CATALOG = deepFreeze([
  // Модулі з даних, які були в easyBASE від початку (20)
  mod('kpi-files', 'Таблиці', { size: KPI, opensTab: 'files', parts: ['number'],
    about: 'Скільки таблиць EasyWAR бачить у теці і в які з них можна вносити дані.' }),
  mod('kpi-people', 'Льотний склад', { size: KPI, kinds: PEOPLE, needs: ['person'], opensTab: 'people', parts: ['number'],
    about: 'Скільки осіб льотного складу є в таблицях, без повторів між формами.' }),
  mod('kpi-staffing', 'Укомплектованість', { level: 'composite', size: KPI, kinds: D02, needs: ['position', 'vacant'], pickRoles: ['vacant'],
    opensTab: 'people', parts: ['number', 'ring'], about: 'Частка зайнятих посад і кількість вакантних.' }),
  mod('kpi-marks', 'Готовність', { level: 'composite', size: KPI, kinds: D02, needs: ['combatMarks'], parts: ['number', 'ring'],
    about: 'Яка частка позначок «+» заповнена в графах підготовки до бойових дій.' }),
  mod('kpi-hours', 'Наліт', { size: KPI, kinds: D02, needs: ['hoursTotal'], opensTab: 'people', parts: ['number'],
    about: 'Загальний наліт усіх осіб і середній наліт на одну особу.' }),
  mod('kpi-fuel', 'Пальне', { size: KPI, kinds: PMM, needs: ['fuelLeft', 'reportDate'], dateRole: 'reportDate', opensTab: 'files',
    parts: ['number', 'bars'], about: 'Залишок пального за останнім записом ПММ у вибраному періоді.' }),
  mod('kpi-medical', 'ЛЛК', { level: 'composite', size: KPI, kinds: D02, needs: ['person', 'medicalDate'], pickRoles: ['medicalStatus'],
    opensTab: 'people', parts: ['number'], about: 'Скільки осіб мають прострочену ЛЛК і в кого вона спливає за 30 днів.' }),
  mod('kpi-links', 'Зв’язки', { level: 'complex', size: KPI, kinds: PEOPLE, needs: ['person'], several: true, parts: ['number'], opensPanel: 'links',
    about: 'Скільки осіб є одразу в кількох таблицях і чи збігаються їхні дані.' }),
  mod('ac-types', 'Типи повітряних суден', { level: 'composite', kind: 'tiles', size: { w: 12, minW: 6 }, kinds: D02, needs: ['person', 'acType'],
    pickRoles: ['acType'], opensTab: 'people', about: 'Типи повітряних суден: скільки осіб мають наліт на кожному і який він.' }),
  mod('sections', 'Записи і наліт за розділами', { level: 'composite', kind: 'stacked', size: { w: 8, minW: 4 }, kinds: D02,
    needs: ['unit', 'vacant', 'hoursTotal'], pickRoles: ['unit'], opensTab: 'people',
    about: 'Зайняті й вакантні посади та наліт за кожним підрозділом.' }),
  mod('staffing', 'Укомплектованість за підрозділами', { level: 'composite', kind: 'share', views: ['ring', 'segmented', 'bars'], kinds: D02,
    needs: ['unit', 'vacant'], pickRoles: ['unit'], opensTab: 'people', about: 'Як вакантні посади розподілені між підрозділами.' }),
  mod('klass', 'Класність', { kind: 'share', views: ['bars', 'ring', 'segmented'], kinds: D02, needs: ['klass'], pickRoles: ['klass'],
    opensTab: 'people', about: 'Розподіл льотного складу за класом.' }),
  mod('ranks', 'Військові звання', { kind: 'bars', kinds: D02, needs: ['rank'], pickRoles: ['rank'], opensTab: 'people',
    about: 'Розподіл льотного складу за військовими званнями.' }),
  mod('marks', 'Підготовка за видами', { level: 'composite', kind: 'bars', size: { w: 8, minW: 4 }, kinds: D02, needs: ['combatMarks'],
    about: 'Скільки позначок «+» стоїть у кожній графі підготовки до бойових дій.' }),
  mod('fuel-left', 'Залишок пального', { level: 'composite', kind: 'bars', kinds: PMM, needs: ['unitCode', 'fuelLeft', 'reportDate'],
    dateRole: 'reportDate', opensTab: 'files', about: 'Залишок пального за кожною частиною і місцем дислокації.' }),
  mod('fuel-flow', 'Отримано й використано', { level: 'composite', kind: 'columns', size: { w: 8, minW: 4 }, kinds: PMM,
    needs: ['fuelReceived', 'fuelUsed', 'reportDate'], dateRole: 'reportDate', opensTab: 'files',
    about: 'Скільки пального отримано і використано за кожен місяць.' }),
  mod('attention', 'Потребує уваги', { level: 'composite', kind: 'list', size: { w: 6, minW: 4 }, kinds: D02, needs: ['person', 'medicalDate'],
    opensTab: 'people', about: 'Особи, в яких ЛЛК прострочена або спливає за 30 днів.' }),
  mod('files-state', 'Стан таблиць', { kind: 'list', size: { w: 6, minW: 4 }, opensTab: 'files',
    about: 'Що EasyWAR прочитав у кожній таблиці теки.' }),
  mod('journal', 'Журнал записів', { kind: 'list', size: { w: 6, minW: 4 }, needs: ['writeTime'], dateRole: 'writeTime',
    about: 'Останні записи, внесені в таблиці через EasyWAR.' }),
  mod('records', 'База даних', { level: 'complex', kind: 'table', size: { w: 12, minW: 6 }, kinds: D02, needs: ['person', 'position', 'unit'],
    opensTab: 'people', about: 'Усі записи бойового розрахунку одним списком.' }),
  // Нові модулі з тих самих таблиць (14)
  mod('age', 'Вік льотного складу', { kind: 'histogram', kinds: D02, needs: ['birthDate'],
    about: 'Розподіл льотного складу за віком.' }),
  mod('service', 'Вислуга років', { kind: 'histogram', kinds: D02, needs: ['serviceYears'],
    about: 'Розподіл льотного складу за вислугою років.' }),
  mod('hours-year', 'Наліт за рік', { size: KPI, kinds: D02, needs: ['hoursYear', 'hoursYearPrev'], parts: ['number', 'change'],
    about: 'Наліт за рік і зміна проти попереднього року.' }),
  mod('parachute', 'Стрибки з парашутом', { kind: 'share', views: ['segmented', 'bars'], kinds: D02, needs: ['parachuteDate'],
    dateRole: 'parachuteDate', about: 'Хто стрибав із парашутом у вибраному періоді, а хто звільнений від стрибків.' }),
  mod('meteo', 'Рівень підготовки за метеоумовами', { level: 'composite', kind: 'pivot', size: { w: 6, minW: 4 }, kinds: F21,
    needs: ['person', 'meteoLevel'], about: 'Скільки осіб мають допуск до польотів удень і вночі за різних метеоумов (Ф-21).' }),
  mod('klass-unit', 'Класність за підрозділами', { level: 'composite', kind: 'pivot', size: { w: 6, minW: 4 }, kinds: D02,
    needs: ['unit', 'klass'], pickRoles: ['unit', 'klass'], about: 'Клас льотного складу за підрозділами.' }),
  mod('hours-unit', 'Наліт за підрозділами за два роки', { level: 'composite', kind: 'columns', size: { w: 6, minW: 4 },
    kinds: D02, needs: ['unit', 'hoursYear', 'hoursYearPrev'], pickRoles: ['unit'],
    about: 'Наліт кожного підрозділу за рік і за попередній рік поруч.' }),
  mod('plan-fact', 'План і факт нальоту', { level: 'composite', kind: 'meters', size: { w: 6, minW: 4 }, kinds: F21,
    needs: ['unit', 'hoursYear', 'planHours'], pickRoles: ['unit'], about: 'Наліт за рік проти запланованого на рік за Ф-21.' }),
  mod('medical-timeline', 'Строки ЛЛК і ПМО', { level: 'composite', kind: 'timeline', size: { w: 8, minW: 4 }, kinds: D02,
    needs: ['person', 'medicalDate'], dateRole: 'medicalDate', pickRoles: ['medicalStatus'],
    about: 'Коли в кого спливає ЛЛК і коли час проходити ПМО.' }),
  mod('leave-calendar', 'Відпустки', { level: 'composite', kind: 'calendar', size: { w: 6, minW: 4 }, kinds: D02,
    needs: ['person', 'leaveDate'], dateRole: 'leaveDate', about: 'Скільки осіб у відпустці кожного дня.' }),
  mod('fuel-dynamics', 'Пальне за місяцями', { level: 'composite', kind: 'line', views: ['line', 'area', 'columns'],
    size: { w: 8, minW: 4 }, kinds: PMM, needs: ['reportDate', 'fuelReceived', 'fuelUsed', 'fuelLeft'], dateRole: 'reportDate',
    about: 'Як за місяцями змінюються отримане, використане пальне й залишок.' }),
  mod('instructors', 'Інструктори', { level: 'composite', kind: 'pivot', kinds: D02, needs: ['person', 'instructorMarks'],
    about: 'Скільки осіб мають допуск інструктора вдень і вночі.' }),
  mod('crew-ready', 'Готовність екіпажів сьогодні', { level: 'complex', kind: 'stats', size: { w: 6, minW: 4 },
    kinds: PEOPLE, needs: ['person', 'medicalDate', 'leaveDate', 'meteoLevel'], pickRoles: ['unit'],
    about: 'Хто сьогодні готовий до польотів, а хто ні — і з якої причини.' }),
  mod('unit-card', 'Картка підрозділу', { level: 'complex', kind: 'stats', kinds: D02,
    needs: ['unit', 'vacant', 'hoursTotal', 'medicalDate'], setting: 'unit', about: 'Три головні показники одного вибраного підрозділу.' }),
  // Модулі, для яких потрібні стовпці, яких у формах немає (4)
  mod('hours-monthly', 'Наліт за місяцями', { kind: 'line', size: { w: 8, minW: 4 }, needs: ['flightDate', 'flightHours'],
    dateRole: 'flightDate', noFilters: true, place: 'own', mainKind: 'roster', ownTable: 'Журнал польотів',
    placeLabel: 'окрема таблиця «Журнал польотів»',
    adds: [{ key: 'date', label: 'Дата польоту', role: 'flightDate', type: 'date' }, { key: 'hours', label: 'Наліт за політ, год', role: 'flightHours', type: 'number' }],
    about: 'Наліт за кожен місяць року — потрібен журнал польотів.' }),
  mod('fuel-norm', 'Витрата пального на годину нальоту', { level: 'composite', kind: 'bars', size: { w: 6, minW: 4 }, kinds: PMM,
    needs: ['fuelNorm', 'fuelUsed', 'unitHours', 'reportDate'], dateRole: 'reportDate', place: 'main', mainKind: 'fuel',
    ownTable: 'Норми витрати пального', placeLabel: 'основна таблиця (ПММ)',
    adds: [{ key: 'norm', label: 'Норма витрати, кг/год', role: 'fuelNorm', type: 'number' }],
    about: 'Фактична витрата пального на годину нальоту проти норми.' }),
  mod('fleet', 'Справність техніки', { kind: 'share', views: ['segmented', 'bars', 'ring'],
    needs: ['boardNumber', 'fleetType', 'fleetState', 'fleetResource'], noFilters: true, place: 'own', mainKind: 'fuel', ownTable: 'Техніка',
    placeLabel: 'окрема таблиця «Техніка»',
    adds: [{ key: 'board', label: 'Бортовий номер', role: 'boardNumber', type: 'text' }, { key: 'type', label: 'Тип ПС', role: 'fleetType', type: 'text' },
      { key: 'state', label: 'Стан', role: 'fleetState', type: 'text' }, { key: 'resource', label: 'Залишок ресурсу, год', role: 'fleetResource', type: 'number' }],
    about: 'Скільки бортів справні, на регламентних роботах і в ремонті.' }),
  mod('checks', 'Строки перевірок техніки пілотування', { level: 'composite', kind: 'timeline', size: { w: 8, minW: 4 }, kinds: D02,
    needs: ['person', 'checkDate', 'checkTerm'], dateRole: 'checkDate', place: 'main', mainKind: 'roster',
    ownTable: 'Перевірки техніки пілотування', placeLabel: 'основна таблиця (бойовий розрахунок)',
    adds: [{ key: 'date', label: 'Дата перевірки', role: 'checkDate', type: 'date' }, { key: 'term', label: 'Строк дії, міс.', role: 'checkTerm', type: 'number' }],
    about: 'Коли спливає строк перевірки техніки пілотування.' }),
  // Таблиця ГКП (2): лише з аркуша Excel із графами ГКП
  mod('gkp-controls', 'Керівництва польотами', { kind: 'bars', size: { w: 6, minW: 4 }, gkp: true,
    needs: ['gkpDuty', 'gkpControls'], about: 'Скільки керівництв польотами виконано цього року за обов’язками у складі групи.' }),
  mod('gkp-break', 'Перерва в керівництві', { level: 'composite', kind: 'timeline', size: { w: 8, minW: 4 }, gkp: true,
    needs: ['person', 'gkpLastControl', 'gkpCheckDate'], about: 'Скільки днів минуло від крайнього керівництва польотами.' }),
  // Персоналізація (5)
  mod('p-banner', 'Банер із показником', { group: 'personal', kind: 'banner', size: { w: 8, minW: 4 }, typeBadges: ['живий', 'великий'],
    about: 'Великий заголовок із живим числом з обраного показника.' }),
  mod('p-text', 'Напис', { group: 'personal', kind: 'banner', size: { w: 4, minW: 2 }, typeBadges: ['статичний', 'середній'],
    about: 'Власний заголовок і текст — як нотатка на дашборді.' }),
  mod('p-image', 'Картка із зображенням', { group: 'personal', kind: 'image', size: { w: 2, minW: 2 }, typeBadges: ['статичний', 'малий'],
    about: 'Одне з трьох вбудованих зображень із підписом.' }),
  mod('p-smart', 'Розумний модуль', { group: 'personal', level: 'complex', kind: 'smart', size: { w: 4, minW: 2 },
    kinds: ['roster', 'fuel'], typeBadges: ['живий', '«розумний»'], about: 'Сам показує показник, який змінився найбільше, і пояснює вибір.' }),
  mod('p-carousel', 'Карусель', { group: 'personal', level: 'composite', kind: 'carousel', size: { w: 6, minW: 4 },
    typeBadges: ['живий', 'з ручним розміром'], about: 'Тримає кілька модулів і гортає їх раз на хвилину.' }),
]);

/** Розділи каталогу (як у SPEC прототипу): ідентифікатори модулів кожного. */
export const CATALOG_SECTIONS = deepFreeze({
  base: CATALOG.slice(0, 20).map(m => m.id),
  more: CATALOG.slice(20, 34).map(m => m.id),
  addColumns: CATALOG.slice(34, 38).map(m => m.id),
  gkp: CATALOG.slice(38, 40).map(m => m.id),
  personal: CATALOG.slice(40).map(m => m.id),
});
export const MODULE_IDS = Object.freeze(CATALOG.map(m => m.id));
const BASE = new Map(CATALOG.map(m => [m.id, m]));

/** Стовпці, які модуль може додати: `add.<модуль>.<ключ>` → { module, add }. */
export const ADD_SPEC = deepFreeze(Object.fromEntries(CATALOG.flatMap(module =>
  module.adds.map(add => [`add.${module.id}.${add.key}`, { module, add }]))));

/** Книга ПММ лише з річним підсумком: модулі пального читають період із заголовка, а не дату звіту. */
const SNAPSHOT_ABOUT = Object.freeze({
  'kpi-fuel': 'Залишок пального за підсумком ПММ за рік: дат звітів у книзі немає.',
  'fuel-left': 'Залишок пального за кожною частиною і місцем дислокації — за підсумком ПММ за рік.',
  'fuel-flow': 'Скільки пального отримано і використано кожною частиною — за підсумком ПММ за рік.',
  'fuel-norm': 'Фактична витрата пального на годину нальоту проти норми — за підсумком ПММ за рік; норми в книзі немає.',
});

const isInt = Number.isInteger;
const prevYearOf = years => (isInt(years?.hoursYearPrev) ? years.hoursYearPrev : isInt(years?.hoursYear) ? years.hoursYear - 1 : null);

/** Підпис ролі; роки нальоту — з набору даних («Наліт за 2026», «Наліт за 2025»). */
export function roleLabelOf(years, role) {
  if (role === 'hoursYear' && isInt(years?.hoursYear)) return `Наліт за ${years.hoursYear}`;
  if (role === 'hoursYearPrev') {
    const prev = prevYearOf(years);
    if (prev != null) return `Наліт за ${prev}`;
  }
  return roleLabel(role);
}

/**
 * Роки керівництв ГКП — із заголовків граф «Кількість керівництв <рік>» (`tables` — лише граф цих
 * таблиць), за зростанням; графа без року нічого не додає.
 */
export function gkpYearsOf(columns, tables = null) {
  const years = (Array.isArray(columns) ? columns : []).filter(col => col && col.role === 'gkpControls' && isInt(col.year)
    && (!tables || tables.includes(col.table))).map(col => col.year);
  return [...new Set(years)].sort((a, b) => a - b);
}
/** «у 2026 році», «у 2025 і 2026 роках». */
export const gkpYearsText = years => (years.length === 1 ? `у ${years[0]} році`
  : `у ${years.slice(0, -1).join(', ')} і ${years[years.length - 1]} роках`);

function yearTexts(dataset) {
  const year = isInt(dataset?.years?.hoursYear) ? dataset.years.hoursYear : null;
  const prev = prevYearOf(dataset?.years);
  const out = {};
  if (year != null) {
    out['hours-year'] = { about: `Наліт за ${year} рік і зміна проти ${prev} року.` };
    out['hours-unit'] = { title: `Наліт за підрозділами: ${prev} і ${year}`, about: `Наліт кожного підрозділу за ${prev} і ${year} роки поруч.` };
    out['plan-fact'] = { about: `Наліт за ${year} рік проти запланованого на рік за Ф-21.` };
  }
  // Рік керівництв — із заголовка графи таблиці ГКП, не з «сьогодні»: торішня таблиця не стає цьогорічною.
  const gkpColumns = (Array.isArray(dataset?.columns) ? dataset.columns : []).filter(col => col?.role === 'gkpControls');
  if (gkpColumns.length) {
    const gkpYears = gkpYearsOf(gkpColumns);
    out['gkp-controls'] = { about: gkpYears.length ? `Скільки керівництв польотами виконано ${gkpYearsText(gkpYears)} за обов’язками у складі групи.`
      : 'Скільки керівництв польотами виконано за обов’язками у складі групи; рік у заголовку графи «Кількість керівництв» не вказано.' };
  }
  return out;
}

const resolved = new WeakMap();

/** Модулі каталогу для цього набору даних: роки в підписах і модулі пального для річного підсумку ПММ. */
export function modulesFor(dataset) {
  if (dataset && typeof dataset === 'object' && resolved.has(dataset)) return resolved.get(dataset);
  const texts = yearTexts(dataset);
  const snapshot = dataset?.fuelMode === 'snapshot';
  const list = deepFreeze(CATALOG.map(base => {
    const module = { ...base, ...(texts[base.id] ?? {}) };
    if (snapshot && base.kinds.length === 1 && base.kinds[0] === 'fuel' && base.needs.includes('reportDate')) {
      module.needs = base.needs.map(role => (role === 'reportDate' ? 'reportPeriod' : role));
      module.dateRole = null;
      if (SNAPSHOT_ABOUT[base.id]) module.about = SNAPSHOT_ABOUT[base.id];
    }
    return module;
  }));
  if (dataset && typeof dataset === 'object') resolved.set(dataset, list);
  return list;
}

/** Модуль за ідентифікатором (з роками цього набору) або null. */
export function moduleOf(dataset, moduleId) {
  return modulesFor(dataset).find(module => module.id === moduleId) ?? null;
}

/* ------------------------------------------------------------------ налаштування й зв'язки */

/** Типові налаштування модулів; `unit-card` і `p-image` доповнює `defaultSettingsFor` з набору даних. */
export const DEFAULT_SETTINGS = deepFreeze({
  'unit-card': { unit: '' },
  'p-banner': { heading: 'Наліт частини', headingAuto: true, text: 'Число оновлюється само, коли змінюються дані в таблицях.', source: 'kpi-hours' },
  'p-text': { heading: 'Напис', text: 'Тут може бути ваш текст: гасло, нагадування або пояснення до дашборда.' },
  'p-image': { art: 'contour', caption: '' },
});

/** Налаштування нового модуля: картка підрозділу — перший підрозділ теки, підпис зображення — назва теки. */
export function defaultSettingsFor(dataset, moduleId) {
  const base = DEFAULT_SETTINGS[moduleId];
  if (!base) return {};
  const settings = { ...base };
  if (moduleId === 'unit-card') settings.unit = (dataset?.subunits ?? []).find(item => item && item.name)?.name ?? '';
  if (moduleId === 'p-image') settings.caption = typeof dataset?.folder === 'string' ? dataset.folder : '';
  return settings;
}

/** Заголовок банера йде за обраним показником, доки користувач не впише свій. */
export const BANNER_HEADINGS = Object.freeze({
  'kpi-files': 'Таблиці теки', 'kpi-people': 'Льотний склад частини', 'kpi-staffing': 'Укомплектованість частини',
  'kpi-marks': 'Готовність частини', 'kpi-hours': 'Наліт частини', 'kpi-fuel': 'Пальне частини', 'kpi-medical': 'Прострочені ЛЛК',
  'kpi-links': 'Особи в кількох таблицях', 'hours-year': 'Наліт частини за рік',
});
export const bannerHeading = sourceId => BANNER_HEADINGS[sourceId] ?? BASE.get(sourceId)?.title ?? 'Показник частини';

/** Зв'язки таблиць: «Підрозділ ↔ Військова частина» для таблиць ПММ. */
export const LINKS = deepFreeze([{
  id: LINK_UNIT, title: 'Підрозділ ↔ Військова частина', text: MSG.linkUnit, kind: 'fuel', role: 'unitCode',
  notes: {
    open: 'Пропозиція з’явиться в модулях пального, щойно ви оберете фільтр за підрозділом.',
    accepted: 'Фільтр за підрозділом діє в модулях пального через стовпець «Військова частина»: вони показують пальне всієї військової частини, до якої належить підрозділ.',
    declined: 'Модулі пального не зв’язано з підрозділами: фільтр за підрозділом на них не діє, вони показують пальне всіх частин.',
  },
}]);

/* ------------------------------------------------------------------ що читається за поточного стану */

const arr = value => (Array.isArray(value) ? value : []);
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const unique = list => [...new Set(list)];
const FILE_EXT = /\.(xlsx|xlsm|xls|docx|doc)$/iu;
const fileBase = name => cleanLabel(String(name ?? '').replace(FILE_EXT, ''));

const decisionsOf = state => (isObject(state?.decisions) ? state.decisions : {});
/** Екземпляри модулів на дашборді: `state.instances` або `state.layout.instances`. */
export const instancesOf = state => arr(state?.instances ?? state?.layout?.instances).filter(isObject);

/** Стан ролі графи з урахуванням рішень користувача (`decisions.roles`). */
function stateOf(column, roles) {
  if (!roles) return column.roleState;
  const decision = roles[column.id];
  if (decision === 'rejected') return 'rejected';
  if (!column.role) return column.roleState === 'rejected' ? 'unknown' : column.roleState;
  if (decision === 'confirmed') return 'confirmed';
  // Рішення знято: роль лишається такою, як її знайшов реєстр ролей.
  if (column.decided) return 'proposed';
  return column.roleState;
}

/**
 * Графа файла, що вже несе роль доданого стовпця: у тій самій таблиці (основна таблиця) чи в будь-якій
 * таблиці теки (окрема таблиця модуля, бо модуль бере кожен аркуш із графами своїх ролей). Не особиста, не
 * виключена, роль не знята рішенням «Це не вона». Прихованість не важить: прихована графа файла лишається
 * у файлі, тож доданий стовпець не оживає замість неї.
 */
function fileColumnFor(dataset, roles, role, tableKey) {
  return arr(dataset?.columns).find(col => isObject(col) && (tableKey == null || col.table === tableKey) && !col.personal && !col.excluded
    && (col.role === role || arr(col.provides).includes(role)) && roles?.[col.id] !== 'rejected') ?? null;
}

/**
 * Додані в easyBASE стовпці з документа теки: відомі каталогу; «основна таблиця» — лише наявна в теці.
 * `inFile` — у файлі вже є графа з цією роллю (`fileColumn` — її id і таблиця): такий стовпець більше не
 * діє, бо дані беруться з файла; запис у документі лишається, доки користувач не натисне «Забути».
 */
function addedOf(dataset, list, roles = null) {
  const tableIds = new Set(arr(dataset?.tables).map(table => table.id));
  const seen = new Set();
  const out = [];
  for (const raw of arr(list)) {
    if (!isObject(raw) || typeof raw.id !== 'string' || seen.has(raw.id)) continue;
    const spec = Object.hasOwn(ADD_SPEC, raw.id) ? ADD_SPEC[raw.id] : null;
    const place = raw.place === 'own' || raw.place === 'main' ? raw.place : null;
    if (!spec || !place) continue;
    const tableKey = place === 'own' ? `own.${spec.module.id}` : raw.tableKey;
    // Осиротілий запис (таблиці вже немає в теці) лишається в документі теки, але не діє.
    if (place === 'main' && !tableIds.has(tableKey)) continue;
    seen.add(raw.id);
    const file = fileColumnFor(dataset, roles, spec.add.role, place === 'main' ? tableKey : null);
    out.push({
      id: raw.id, tableKey, label: spec.add.label, role: spec.add.role, type: spec.add.type, addedBy: spec.module.id, place,
      inFile: Boolean(file), fileColumn: file ? { id: file.id, table: file.table, label: file.label } : null,
    });
  }
  return out;
}

/**
 * Що читається за поточного стану теки: таблиці (разом з окремими таблицями модулів), графи з
 * урахуванням рішень і прихованих граф, ролі кожної таблиці, прийняті зв'язки. `added` — додані в easyBASE
 * стовпці, що діють; `inFile` — додані, які вже є у файлі (не діють, їх можна забути).
 * → { dataset, tables, tableById, columns, added, inFile, has(tableId, role), rolesOf(tableId), accepted, declined, instances }.
 */
export function contextOf(dataset, state) {
  const decisions = decisionsOf(state);
  const hidden = new Set(arr(decisions.hiddenColumns).filter(id => typeof id === 'string'));
  const roles = isObject(decisions.roles) ? normalizeRoleDecisions(decisions.roles) : null;
  const overlay = addedOf(dataset, decisions.addedColumns, roles).filter(column => !hidden.has(column.id));
  const added = overlay.filter(column => !column.inFile);
  const inFile = overlay.filter(column => column.inFile);
  const tables = arr(dataset?.tables).map(table => ({ ...table, own: false }));
  for (const moduleId of unique(added.filter(column => column.place === 'own').map(column => column.addedBy))) {
    const module = BASE.get(moduleId);
    tables.push({
      id: `own.${moduleId}`, fileId: null, fileName: null, sheet: null, label: module.ownTable, short: module.ownTable,
      kind: 'own', form: null, title: null, structure: [], roles: [], columns: [], records: 0, vacant: 0, writable: true,
      readOnlyReason: null, own: true, ownerModule: moduleId,
    });
  }
  const tableById = new Map(tables.map(table => [table.id, table]));
  const columns = [];
  for (const column of arr(dataset?.columns)) {
    if (!isObject(column) || hidden.has(column.id)) continue;
    columns.push({ ...column, roleState: stateOf(column, roles) });
  }
  for (const column of added) {
    columns.push({
      id: column.id, table: column.tableKey, label: column.label, role: column.role, type: column.type, roleState: 'confirmed',
      candidates: [column.role], provides: [], decided: null, addedBy: column.addedBy, place: column.place, added: true,
    });
  }
  const carried = new Map(tables.map(table => [table.id, new Set(table.own ? []
    : [...structureRoles(table.kind), ...arr(table.structure).map(item => item?.role).filter(Boolean)])]));
  for (const column of columns) {
    const set = carried.get(column.table);
    if (!set || !carries({ role: column.role, personal: column.personal, excluded: column.excluded, state: column.roleState })) continue;
    set.add(column.role);
    for (const role of arr(column.provides)) set.add(role);
  }
  // Наліт за рік без власної графи: набір даних сумує графи «<тип> / Наліт у <рік>» (`yearRole`), тож таблиця дає
  // і «Наліт за рік» — так само, як у наборі даних: лише коли на аркуші немає своєї графи цієї ролі.
  const ownYear = (tableId, role) => arr(dataset?.columns).some(col => isObject(col) && col.table === tableId && col.role === role
    && carries({ role: col.role, personal: col.personal, excluded: col.excluded, state: col.roleState }));
  for (const column of columns) {
    if (column.role !== 'typeHours' || !column.yearRole) continue;
    const set = carried.get(column.table);
    if (!set || set.has(column.yearRole) || ownYear(column.table, column.yearRole)) continue;
    if (carries({ role: column.role, personal: column.personal, excluded: column.excluded, state: column.roleState })) set.add(column.yearRole);
  }
  const links = isObject(decisions.links) ? decisions.links : {};
  const accepted = new Set(arr(links.accepted).filter(id => typeof id === 'string'));
  const declined = new Set(arr(links.declined).filter(id => typeof id === 'string' && !accepted.has(id)));
  if (accepted.has(LINK_UNIT)) {
    for (const table of tables) if (table.kind === 'fuel' && carried.get(table.id).has('unitCode')) carried.get(table.id).add('unit');
  }
  const has = (tableId, role) => Boolean(carried.get(tableId)?.has(role));
  const rolesOf = tableId => [...(carried.get(tableId) ?? [])];
  return { dataset, tables, tableById, columns, added, inFile, has, rolesOf, accepted, declined, instances: instancesOf(state) };
}

/** Ролі, з якими модуль упізнає свою таблицю поза видом форми (ГКП, додані стовпці). */
const signatureOf = module => (module.gkp ? GKP_ROLES : module.adds.map(add => add.role));

/**
 * Таблиці, з яких модуль бере дані: таблиці його видів форм; для модулів ГКП і модулів із доданими
 * стовпцями — ще й будь-який аркуш, що має їхні графи; окрема таблиця модуля.
 */
export function sourceTables(ctx, module) {
  const ids = [];
  const push = id => { if (!ids.includes(id)) ids.push(id); };
  for (const table of ctx.tables) if (!table.own && module.kinds.includes(table.kind)) push(table.id);
  const signature = signatureOf(module);
  if (signature.length) {
    for (const table of ctx.tables) if (!table.own && signature.some(role => ctx.has(table.id, role))) push(table.id);
  }
  for (const column of ctx.added) if (column.addedBy === module.id) push(column.tableKey);
  return ids;
}

/** Чи додано в easyBASE усі стовпці модуля. */
export function addedStateOf(ctx, module) {
  if (!module.adds.length) return { needed: false, added: true };
  const ids = new Set(ctx.added.filter(column => column.addedBy === module.id).map(column => column.id));
  return { needed: true, added: module.adds.every(add => ids.has(`add.${module.id}.${add.key}`)) };
}

/**
 * Ролі, яких модулю бракує. `kpi-links` (`several`) — ще й щонайменше дві таблиці з графою «П.І.Б.»;
 * таблиця тут — файл (аркуші однієї книги — одна таблиця), бо зв'язки шукаються між формами.
 */
export function missingRoles(ctx, module) {
  const sources = sourceTables(ctx, module);
  const missing = module.needs.filter(role => !SYSTEM_ROLES.includes(role) && !sources.some(id => ctx.has(id, role)));
  if (module.several && !missing.length) {
    const files = new Set(sources.filter(id => ctx.has(id, 'person')).map(id => ctx.tableById.get(id)?.fileId ?? id));
    if (files.size < 2) missing.push('person');
  }
  return missing;
}

/** Причина недоступності модулів ГКП: E1 з назвою справжнього .doc або «Потрібна таблиця ГКП…». */
const gkpReasonOf = dataset => arr(dataset?.gaps).find(gap => gap?.id === 'gkp')?.text ?? GKP_MISSING_REASON;

/**
 * Чи можна поставити модуль: { available, reasonKind: null | 'file' | 'columns', reason, missing }.
 * 'file' — модулі ГКП без аркуша Excel із графами ГКП; 'columns' — бракує граф («Бракує стовпців: …»).
 */
export function availability(ctx, module) {
  if (module.gkp && !sourceTables(ctx, module).length) {
    return { available: false, reasonKind: 'file', reason: gkpReasonOf(ctx.dataset), missing: module.needs.slice() };
  }
  const missing = missingRoles(ctx, module);
  if (!missing.length) return { available: true, reasonKind: null, reason: null, missing: [] };
  const labels = missing.map(role => quote(roleLabelOf(ctx.dataset?.years, role))).join(', ');
  return { available: false, reasonKind: 'columns', reason: `Бракує стовпців: ${labels}.`, missing };
}

/** Скільки разів модуль уже стоїть на дашборді. */
export const copiesOf = (state, moduleId) => instancesOf(state).filter(inst => inst.moduleId === moduleId).length;

/* ------------------------------------------------------------------ додані стовпці */

const fileOf = (dataset, table) => arr(dataset?.files).find(file => file.id === table?.fileId) ?? null;

/** Основна таблиця модуля з доданими стовпцями: перша таблиця його виду, в яку можна вносити дані. */
export function mainTableOf(dataset, module) {
  if (!module?.mainKind) return null;
  const tables = arr(dataset?.tables).filter(table => table.kind === module.mainKind);
  const writable = table => { const file = fileOf(dataset, table); return Boolean(file) && file.kind === 'xlsx' && file.writable !== false; };
  return tables.find(writable) ?? tables[0] ?? null;
}
/** Основна таблиця «Техніки» — книга ПММ: вона про пальне, і стовпці техніки до неї не дописуємо. */
const fuelBookMain = module => module.id === 'fleet';
/** Чи можна дописати стовпці до основної таблиці (книга .xlsx, у яку можна вносити дані). */
export function mainWritable(dataset, module) {
  const file = fileOf(dataset, mainTableOf(dataset, module));
  return Boolean(file) && file.kind === 'xlsx' && file.writable !== false && !fuelBookMain(module);
}
/** Чому до основної таблиці не можна дописати стовпці (або null, якщо можна). */
export function mainBlockedText(dataset, module) {
  if (!module?.adds?.length) return null;
  const table = mainTableOf(dataset, module);
  const file = fileOf(dataset, table);
  if (!table || !file) return MSG.noMainTable;
  if (fuelBookMain(module)) return `Книга ${quote(file.name)} — про пальне: стовпці техніки до неї не дописуємо. Створіть окрему таблицю.`;
  return mainWritable(dataset, module) ? null : `Таблиця ${quote(file.name)} відкривається лише для перегляду: дописати в неї стовпці не можна. `
    + 'Збережіть її як книгу Excel (.xlsx) або створіть окрему таблицю.';
}
/**
 * Записи документа теки для стовпців модуля: { id, tableKey, label, role, addedBy, place }.
 * `place` 'own' — окрема таблиця модуля (`own.<модуль>`), 'main' — основна таблиця (null, якщо її немає).
 */
export function addedColumnsOf(dataset, module, place) {
  const own = place === 'own';
  const tableKey = own ? `own.${module.id}` : mainTableOf(dataset, module)?.id ?? null;
  return module.adds.map(add => ({
    id: `add.${module.id}.${add.key}`, tableKey, label: add.label, role: add.role, addedBy: module.id, place: own ? 'own' : 'main',
  }));
}

/* ------------------------------------------------------------------ картки каталогу */

/**
 * Файли теки з помилкою читання, що могли дати модулю дані: аркуші того самого виду форм або книга,
 * яку не вдалося навіть відкрити (вид невідомий). Таке саме правило, як у стані «Не вдалося прочитати».
 */
export function unreadFilesOf(ctx, module) {
  if (!arr(module?.kinds).length) return [];
  return arr(ctx?.dataset?.files).filter(file => {
    if (!file?.error && !arr(file?.errors).length) return false;
    const kinds = unique(arr(file.sheets).map(sheet => sheet?.kind).filter(kind => typeof kind === 'string' && kind !== 'unknown'));
    return !kinds.length || kinds.some(kind => module.kinds.includes(kind));
  });
}

/** Звідки модуль бере дані — назви файлів теки (дві таблиці одного виду — «обидві таблиці»). */
export function tableLabelOf(ctx, module) {
  if (module.id === 'journal') return 'Журнал записів EasyWAR';
  if (STATIC_PERSONAL.includes(module.id)) return 'не потрібна';
  if (module.id === 'p-banner') return 'та, з якої обрано показник';
  const ids = sourceTables(ctx, module);
  if (!ids.length) {
    if (module.adds.length) return `${module.ownTable} (таблиці ще немає)`;
    if (module.gkp) {
      const gap = arr(ctx.dataset?.gaps).find(item => item?.id === 'gkp');
      const doc = gap?.fileId ? arr(ctx.dataset?.files).find(file => file.id === gap.fileId) : null;
      return doc ? doc.name : 'Таблиця ГКП (у теці немає)';
    }
    if (!module.kinds.length) return 'Усі таблиці теки';
    // Файл у теці є, але не прочитався: так і сказано, а не «у теці немає».
    const unread = unreadFilesOf(ctx, module);
    if (unread.length) return `${joinAnd(unread.map(file => fileBase(file.name)))} (не прочитано)`;
    return `${joinAnd(module.kinds.map(kind => KIND_LABELS[kind] ?? kind))} (у теці немає)`;
  }
  const parts = [];
  const byKind = new Map();
  const loose = [];
  for (const id of ids) {
    const table = ctx.tableById.get(id);
    if (!table) continue;
    if (table.own) { loose.push(table.label); continue; }
    const name = fileBase(table.fileName);
    if (module.kinds.includes(table.kind)) {
      const files = byKind.get(table.kind) ?? [];
      if (!files.includes(name)) files.push(name);
      byKind.set(table.kind, files);
    } else if (!loose.includes(name)) loose.push(name);
  }
  for (const kind of module.kinds) {
    const files = byKind.get(kind);
    if (!files) continue;
    if (files.length === 1) parts.push(files[0]);
    else if (files.length === 2) parts.push(`${KIND_LABELS[kind] ?? kind} (обидві таблиці)`);
    else parts.push(`${KIND_LABELS[kind] ?? kind} (${count(files.length, TABLES)})`);
  }
  for (const name of loose) if (!parts.includes(name)) parts.push(name);
  return parts.join(' і ');
}

/** Модуль стоїть, але буде порожній (у графі «Відпустка» лише дата; ПММ лише за рік) — або null. */
export function dataNoteOf(dataset, moduleId) {
  if (!DATA_NOTE_GAPS.includes(moduleId)) return null;
  return arr(dataset?.gaps).find(gap => gap?.id === moduleId)?.text ?? null;
}

/** Поля картки каталогу, що залежать від теки: доступність, копії, стовпці, звідки дані. */
export const AVAILABILITY_FIELDS = Object.freeze(['available', 'reason', 'reasonKind', 'missing', 'missingLabels', 'copiesUsed',
  'copiesText', 'canPlace', 'canAddColumns', 'columnsAdded', 'suggestedPlace', 'mainBlocked', 'tableLabel', 'dataNote']);

/**
 * Картки каталогу «Модулі» для цієї теки: опис модуля (не залежить від теки, крім років у підписах і
 * річного ПММ), прев'ю `{ kind, variant }` і поля доступності (`AVAILABILITY_FIELDS`).
 */
export function catalogFor(dataset, state) {
  const ctx = contextOf(dataset, state);
  const years = dataset?.years;
  return modulesFor(dataset).map(module => {
    const avail = availability(ctx, module);
    const added = addedStateOf(ctx, module);
    const sources = sourceTables(ctx, module);
    const copiesUsed = ctx.instances.filter(inst => inst.moduleId === module.id).length;
    const carriedAdds = module.adds.length > 0 && module.adds.every(add => sources.some(id => ctx.has(id, add.role)));
    return {
      id: module.id, title: module.title, group: module.group, level: module.level, kind: module.kind,
      views: module.views.slice(), size: { ...module.size }, kinds: module.kinds.slice(), gkp: module.gkp,
      needs: module.needs.slice(), dateRole: module.dateRole, pickRoles: module.pickRoles.slice(), opensTab: module.opensTab,
      opensPanel: module.opensPanel,
      parts: module.parts.slice(), about: module.about, adds: module.adds.map(add => add.label), place: module.place,
      placeLabel: module.placeLabel, ownTable: module.ownTable, mainKind: module.mainKind, noFilters: module.noFilters,
      several: module.several, setting: module.setting, typeBadges: module.typeBadges.slice(),
      preview: { kind: module.kind, variant: module.views[0] },
      levelLabel: LABELS.levels[module.level], groupLabel: LABELS.groups[module.group], sizeLabel: LABELS.sizes[module.size.w],
      kindLabel: LABELS.views[module.kind], viewLabels: module.views.map(view => LABELS.views[view]),
      needsLabels: module.needs.map(role => roleLabelOf(years, role)),
      available: avail.available, reason: avail.reason, reasonKind: avail.reasonKind, missing: avail.missing,
      missingLabels: avail.missing.map(role => roleLabelOf(years, role)),
      copiesUsed, copiesText: `${copiesUsed} з ${COPY_LIMIT}`,
      canPlace: avail.available && copiesUsed < COPY_LIMIT,
      canAddColumns: module.adds.length > 0 && !added.added && !carriedAdds,
      columnsAdded: added.needed && added.added,
      suggestedPlace: module.place === 'main' && module.adds.length && !mainWritable(dataset, module) ? 'own' : module.place,
      mainBlocked: module.adds.length ? mainBlockedText(dataset, module) : null,
      tableLabel: tableLabelOf(ctx, module),
      dataNote: avail.available ? dataNoteOf(dataset, module.id) : null,
    };
  });
}
