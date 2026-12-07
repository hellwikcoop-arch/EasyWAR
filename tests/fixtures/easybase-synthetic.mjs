// Повна синтетична тека easyBASE для тестів шару даних: порт генератора прототипу (`data.js`,
// зерно 20261207) у книги .xlsx. Книги збираються під час тесту (файлів у репозиторії немає), дані
// вигадані: прізвища лише з умовного списку прототипу та з `easybase-books.mjs`, частини «А0001»…,
// місця «Аеродром Північний/Східний». Розпізнає книги лише Rust-читач
// (`tests/helpers/easybase-reader.mjs`): JS-порту читача тут немає.
//
// Тека: два «Бойові розрахунки» (командирів і штурманів; одна особа обіймає посаду в обох, двоє
// різних людей мають той самий ключ «прізвище й ініціали», один номер «N/M», гриф «ДСК» у шапці),
// «Рівень підготовки (Ф-21)» з аркушами за підрозділами (особа на двох аркушах, прізвище з іншим
// написанням, запис без особи в Д-02, вакантний рядок), «Додаток по ПММ» з аркушами за місяцями.
// Варіанти: 0/1/2 книги Ф-21, 0/1/2 книги ПММ (друга — річний підсумок без місяців).
import { buildWorkbook, cell } from './easybase-books.mjs';

export const SYNTHETIC_TODAY = '2026-12-07';
export const SYNTHETIC_FOLDER = 'Навчальна тека (приклад)';
export const SYNTHETIC_SEED = 20261207;
export const SYNTHETIC_YEARS = Object.freeze({ year: 2026, prev: 2025 });

/** Імена файлів синтетичної теки (усі — .xlsx: читач у тестах читає лише справжні книги). */
export const SYNTHETIC_FILES = Object.freeze({
  cmd: 'Д-02 Бойовий розрахунок командирів.xlsx',
  nav: 'Д-02 Бойовий розрахунок штурманів і помічників.xlsx',
  f21: 'Д-03 Рівень підготовки (Ф-21).xlsx',
  f21Second: 'Д-03 Рівень підготовки вертолітників (Ф-21).xlsx',
  pmm: 'Додаток по ПММ.xlsx',
  pmmYear: 'Додаток по ПММ за рік.xlsx',
});

/** Вигадані прізвища (правило 2 прототипу) і ті, що вже є в `easybase-books.mjs`. */
export const SYNTHETIC_SURNAMES = Object.freeze(['Тестенко', 'Пробний', 'Зразковий', 'Прикладенко', 'Умовний',
  'Макетенко', 'Шаблонний', 'Вигаданко', 'Навчальний', 'Ескізний', 'Чернетко', 'Модельний', 'Взірцевий', 'Схемний',
  'Пробенко', 'Тренувальний']);
export const BOOK_SURNAMES = Object.freeze(['Вигаданий', 'Умовна', 'Залишковий']);

/** Значення особистих граф і телефонів у книгах: у наборі даних їх не має бути ніде. */
export const PERSONAL_VALUES = Object.freeze(['одружений', 'неодружений', 'забезпечений житлом', 'потребує житла']);
export const PHONE_PREFIX = '0000-000-';

// ───────────────────────── дати (рядки рррр-мм-дд, без «зараз») ─────────────────────────
const DAY_MS = 86400000;
const pad2 = n => String(n).padStart(2, '0');
const partsOf = iso => [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
const isoOf = (y, m, d) => `${String(y).padStart(4, '0')}-${pad2(m)}-${pad2(d)}`;
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function dayNumber(iso) {
  const [y, m, d] = partsOf(iso);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}
function isoOfDay(n) {
  const t = new Date(n * DAY_MS);
  return isoOf(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
const addDays = (iso, n) => isoOfDay(dayNumber(iso) + n);
const diffDays = (a, b) => dayNumber(a) - dayNumber(b);
const monthEnd = month => {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return isoOf(y, m, daysInMonth(y, m));
};
function ageOn(birth, on) {
  const [by, bm, bd] = partsOf(birth);
  const [y, m, d] = partsOf(on);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
/** Серійне число Excel для дати (від 30.12.1899). */
const serialOf = iso => dayNumber(iso) - dayNumber('1899-12-30');
const dmy = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
const dmyShort = iso => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}`;

// ───────────────────────── генератор із зерном (як у прототипі) ─────────────────────────
function prng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = list => list[Math.floor(next() * list.length)];
  const chance = p => next() < p;
  const shuffle = list => {
    const out = list.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const t = out[i]; out[i] = out[j]; out[j] = t;
    }
    return out;
  };
  const dateBetween = (from, to) => addDays(from, int(0, diffDays(to, from)));
  return { next, int, pick, chance, shuffle, dateBetween };
}

// ───────────────────────── словники ─────────────────────────
const SURNAMES = SYNTHETIC_SURNAMES;
const FIRST_NAMES = ['Іван', 'Петро', 'Олег', 'Андрій', 'Сергій', 'Микола', 'Василь', 'Дмитро', 'Тарас', 'Юрій',
  'Роман', 'Богдан', 'Віктор', 'Григорій', 'Максим', 'Степан', 'Назар', 'Павло', 'Олексій', 'Євген'];
const PATRONYMICS = ['Іванович', 'Петрович', 'Олегович', 'Андрійович', 'Сергійович', 'Миколайович', 'Васильович',
  'Дмитрович', 'Тарасович', 'Юрійович', 'Романович', 'Богданович', 'Вікторович', 'Григорович', 'Максимович',
  'Степанович', 'Назарович', 'Павлович', 'Олексійович', 'Євгенович'];
// «Командири екіпажів» прототипу тут «Екіпажі»: рядок-розділ, що починається з «Командир…», читач
// вважає підписом під таблицею і далі не читає (так само в справжніх формах).
const CREW_ROLES = ['Командування', 'Екіпажі', 'Штурмани', 'Помічники командирів'];
const MARK_KEYS = ['dayPmu', 'daySmu', 'dayMin', 'nightPmu', 'nightSmu', 'nightMin'];
const MARK_LADDER = ['dayPmu', 'daySmu', 'nightPmu', 'dayMin', 'nightSmu', 'nightMin'];
export const SYNTHETIC_MARK_KEYS = Object.freeze(MARK_KEYS.slice());
export const SYNTHETIC_UNIT_CODES = Object.freeze(['А0001', 'А0002', 'А0003']);
export const SYNTHETIC_LOCATIONS = Object.freeze(['Аеродром Північний', 'Аеродром Східний']);

const SUBUNITS = [
  { id: 'hq', name: 'Управління', sheet: 'Управління' },
  { id: 'ae1', name: '1 авіаційна ескадрилья', sheet: '1 ае' },
  { id: 'ae2', name: '2 авіаційна ескадрилья', sheet: '2 ае' },
  { id: 'hl', name: 'Вертолітна ланка', sheet: 'Верт. ланка' },
];
export const SYNTHETIC_SUBUNITS = Object.freeze(SUBUNITS.map(s => s.name));

// Штат: таблиця, підрозділ, категорія, посада, щабель досвіду, кількість, вакантних, скільки є ще й у Ф-21.
const POSITION_PLAN = [
  ['cmd', 'hq', 0, 'Командир частини', 5, 1, 0, 1],
  ['cmd', 'hq', 0, 'Заст. командира з льотної підготовки', 4, 1, 0, 1],
  ['cmd', 'hq', 0, 'Нач. служби безпеки польотів', 4, 1, 0, 0],
  ['cmd', 'hq', 0, 'Ст. інспектор-льотчик', 3, 1, 0, 0],
  ['cmd', 'ae1', 0, 'Командир ескадрильї', 4, 1, 0, 1],
  ['cmd', 'ae1', 0, 'Заст. ком. ескадрильї', 3, 1, 0, 0],
  ['cmd', 'ae1', 0, 'Ком. загону', 3, 1, 0, 0],
  ['cmd', 'ae1', 1, 'Ком. ланки', 2, 2, 0, 1],
  ['cmd', 'ae1', 1, 'Командир корабля', 2, 6, 1, 2],
  ['cmd', 'ae2', 0, 'Командир ескадрильї', 4, 1, 0, 1],
  ['cmd', 'ae2', 0, 'Заст. ком. ескадрильї', 3, 1, 0, 0],
  ['cmd', 'ae2', 0, 'Ком. загону', 3, 1, 0, 0],
  ['cmd', 'ae2', 1, 'Ком. ланки', 2, 2, 1, 1],
  ['cmd', 'ae2', 1, 'Командир корабля', 2, 5, 0, 1],
  ['cmd', 'hl', 0, 'Ком. ланки', 3, 1, 0, 1],
  ['cmd', 'hl', 1, 'Командир вертольота', 2, 4, 1, 1],
  ['nav', 'hq', 2, 'Ст. штурман частини', 4, 1, 0, 0],
  ['nav', 'hq', 2, 'Штурман-інспектор', 3, 1, 1, 0],
  ['nav', 'ae1', 2, 'Штурман ескадрильї', 3, 1, 0, 0],
  ['nav', 'ae1', 2, 'Штурман загону', 2, 1, 0, 0],
  ['nav', 'ae1', 2, 'Штурман корабля', 1, 4, 0, 0],
  ['nav', 'ae1', 3, 'Пом. ком. корабля', 0, 7, 1, 1],
  ['nav', 'ae2', 2, 'Штурман ескадрильї', 3, 1, 0, 0],
  ['nav', 'ae2', 2, 'Штурман загону', 2, 1, 0, 0],
  ['nav', 'ae2', 2, 'Штурман корабля', 1, 3, 1, 0],
  ['nav', 'ae2', 3, 'Пом. ком. корабля', 0, 6, 1, 1],
  ['nav', 'hl', 2, 'Штурман ланки', 2, 1, 0, 0],
  ['nav', 'hl', 2, 'Штурман вертольота', 1, 1, 0, 0],
  ['nav', 'hl', 3, 'Льотчик-штурман', 0, 4, 1, 1],
];

const TIERS = [
  { ranks: [['л-т', 0.55], ['ст. л-т', 1]], age: [24, 29], hours: [150, 600] },
  { ranks: [['ст. л-т', 0.5], ['к-н', 1]], age: [26, 34], hours: [400, 1400] },
  { ranks: [['к-н', 0.55], ['м-р', 1]], age: [29, 39], hours: [900, 2600] },
  { ranks: [['м-р', 0.6], ['п/п-к', 1]], age: [35, 44], hours: [1800, 4000] },
  { ranks: [['п/п-к', 1]], age: [41, 49], hours: [2800, 5200] },
  { ranks: [['п-к', 1]], age: [47, 52], hours: [4200, 6000] },
];
const YEAR_FACTOR = { hq: 1.02, ae1: 1.06, ae2: 1.19, hl: 0.9 };
const quarter = value => Math.round(value * 4) / 4;
const TODAY = SYNTHETIC_TODAY;

// ───────────────────────── штат і люди (порт buildStaff) ─────────────────────────
function buildStaff(rnd) {
  const positions = [];
  const people = [];
  const usedKeys = new Set();
  const subunitById = Object.fromEntries(SUBUNITS.map(s => [s.id, s]));
  const makeName = index => {
    const surname = SURNAMES[index % SURNAMES.length];
    for (let attempt = 0; attempt < 400; attempt++) {
      const first = rnd.pick(FIRST_NAMES);
      const patronymic = rnd.pick(PATRONYMICS);
      const key = `${surname} ${first[0]} ${patronymic[0]}`.toLocaleLowerCase('uk');
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      return { key, surname, first, patronymic, name: `${surname} ${first} ${patronymic}` };
    }
    throw new Error('Не вдалося підібрати унікальне ім’я');
  };

  let personIndex = 0;
  for (const [table, sub, roleIndex, title, tier, count, vacant, inF21] of POSITION_PLAN) {
    const subunit = subunitById[sub];
    for (let n = 0; n < count; n++) {
      const id = `pos${pad2(positions.length + 1)}`;
      const isVacant = n >= count - vacant;
      const position = {
        id, table, sub, subunit: subunit.name, crewRole: CREW_ROLES[roleIndex], title,
        appointedAt: null, personId: null, person: 'вакант', vacant: isVacant, numberText: null,
      };
      positions.push(position);
      if (isVacant) continue;

      const spec = TIERS[tier];
      const who = makeName(personIndex);
      const roll = rnd.next();
      const rank = spec.ranks.find(([, limit]) => roll < limit)[0];
      const age = rnd.int(spec.age[0], spec.age[1]);
      const [ty, tm, td] = partsOf(TODAY);
      const birthDate = addDays(isoOf(ty - age, tm, td), -rnd.int(1, 330));
      const navigator = roleIndex === 2;
      const hours2025 = quarter(tier === 0 ? rnd.int(50, 120) + rnd.int(0, 3) / 4 : rnd.int(70, 170) + rnd.int(0, 3) / 4);
      const hours2026 = quarter(Math.min(190, Math.max(30, hours2025 * YEAR_FACTOR[sub] * (0.92 + rnd.next() * 0.16))));
      let hoursTotal = quarter(rnd.int(spec.hours[0] * 4, spec.hours[1] * 4) / 4);
      hoursTotal = Math.max(hoursTotal, quarter(hours2025 + hours2026 + 20));

      let klass;
      if (tier === 0) klass = hoursTotal < 320 ? 'без класу' : '3 клас';
      else if (tier === 1) klass = hoursTotal < 800 ? '3 клас' : '2 клас';
      else if (tier === 2) klass = hoursTotal < 1700 ? '2 клас' : '1 клас';
      else if (tier === 3) klass = hoursTotal < 3300 ? '1 клас' : 'снайпер';
      else if (tier === 4) klass = hoursTotal < 3800 ? '1 клас' : 'снайпер';
      else klass = 'снайпер';

      const main = sub === 'hl' ? 'Мі-8' : sub === 'ae2' ? 'Ан-24' : 'Ан-26';
      const extras = [];
      if (sub === 'hl') extras.push(['Мі-2', rnd.int(60, 200)]);
      else if (!navigator) extras.push(['Л-39', rnd.int(80, 160)]);
      if (sub === 'ae1' && rnd.chance(0.3)) extras.push(['Ан-24', Math.round(hoursTotal * (0.2 + rnd.next() * 0.15))]);
      if (sub === 'ae2' && rnd.chance(0.3)) extras.push(['Ан-26', Math.round(hoursTotal * (0.2 + rnd.next() * 0.15))]);
      if (sub === 'hq' && rnd.chance(0.4)) extras.push(['Мі-8', Math.round(hoursTotal * (0.1 + rnd.next() * 0.1))]);
      let rest = hoursTotal;
      const hoursByType = [];
      for (const [type, wanted] of extras) {
        const hours = quarter(Math.min(wanted, rest - 30));
        if (hours <= 0) continue;
        hoursByType.push({ type, hours });
        rest -= hours;
      }
      hoursByType.unshift({ type: main, hours: rest });

      const level = klass === 'снайпер' ? 6 : klass === '1 клас' ? rnd.int(5, 6) : klass === '2 клас' ? rnd.int(3, 5)
        : klass === '3 клас' ? rnd.int(2, 3) : rnd.int(0, 2);
      const marksOf = depth => Object.fromEntries(MARK_KEYS.map(key => [key, MARK_LADDER.indexOf(key) < depth]));
      const combat = marksOf(level);
      const instructor = tier >= 3 ? marksOf(Math.max(1, level - rnd.int(1, 2))) : null;

      const person = {
        id: `p${pad2(people.length + 1)}`, key: who.key, name: who.name, surname: who.surname,
        first: who.first, patronymic: who.patronymic,
        rank, birthDate, age: ageOn(birthDate, TODAY),
        education: {
          text: tier >= 4 ? 'Вища, командно-штабний факультет' : navigator ? 'Вища, штурманський факультет' : 'Вища, льотний факультет',
          year: Number(birthDate.slice(0, 4)) + 22 + rnd.int(0, 1),
        },
        klass, hoursTotal, hours2025, hours2026, plan: null, hoursByType,
        combat, instructor, meteo: null,
        parachute: null, llk: null, leave: null,
        serviceYears: Math.max(2, age - 18 - rnd.int(0, 3)),
        language: rnd.chance(0.4) ? `СМР ${rnd.int(1, 3)}` : null,
        positionIds: [id], table, sub, subunit: subunit.name, crewRole: CREW_ROLES[roleIndex], title, tier,
        inF21: n < inF21,
      };
      people.push(person);
      position.personId = person.id;
      position.person = who.name;
      position.appointedAt = rnd.dateBetween('2020-02-01', '2026-08-31');
      personIndex += 1;
    }
  }

  let extraInstructors = 0;
  for (const person of people) {
    if (person.instructor || person.tier !== 2 || person.klass !== '1 клас' || extraInstructors >= 4) continue;
    const depth = MARK_KEYS.filter(key => person.combat[key]).length;
    person.instructor = Object.fromEntries(MARK_KEYS.map(key => [key, MARK_LADDER.indexOf(key) < Math.max(1, depth - 2)]));
    extraInstructors += 1;
  }
  return { positions, people, usedKeys };
}

// ───────────────────────── ЛЛК, відпустки, стрибки (порт assignDates) ─────────────────────────
function assignDates(rnd, people) {
  const order = rnd.shuffle(people.map((_, i) => i));
  const taken = new Set();
  const take = (count, test) => {
    const out = [];
    for (const index of order) {
      if (out.length >= count) break;
      if (taken.has(index) || (test && !test(people[index]))) continue;
      taken.add(index);
      out.push(people[index]);
    }
    return out;
  };
  const noClearance = people.filter(p => p.inF21 && p.tier === 0 && p.subunit !== 'Вертолітна ланка');
  noClearance.forEach(p => { taken.add(people.indexOf(p)); p.combat = Object.fromEntries(MARK_KEYS.map(k => [k, false])); p.klass = 'без класу'; });

  const expired = [
    ...take(1, p => p.subunit === '1 авіаційна ескадрилья'),
    ...take(1, p => p.subunit === '2 авіаційна ескадрилья'),
    ...take(1, p => p.subunit === 'Вертолітна ланка'),
  ];
  ['2025-11-03', '2025-11-19', '2025-11-30'].forEach((date, i) => { expired[i].llk = date; });
  const soon = take(5);
  ['2025-12-10', '2025-12-15', '2025-12-22', '2025-12-29', '2026-01-05'].forEach((date, i) => { soon[i].llk = date; });
  const pmoSoon = take(4);
  ['2026-06-12', '2026-06-20', '2026-06-27', '2026-07-02'].forEach((date, i) => { pmoSoon[i].llk = date; });
  take(3).forEach(p => { p.llk = rnd.dateBetween('2026-01-12', '2026-02-26'); });
  take(3).forEach(p => { p.llk = rnd.dateBetween('2026-07-10', '2026-08-26'); });
  for (const person of people) {
    if (person.llk) continue;
    person.llk = rnd.chance(0.5) ? rnd.dateBetween('2026-03-02', '2026-06-05') : rnd.dateBetween('2026-09-01', '2026-11-28');
  }

  const busy = new Set([...expired, ...noClearance].map(p => p.id));
  const leaveOrder = rnd.shuffle(people.filter(p => !busy.has(p.id)));
  const fixedLeaves = [
    ['2026-11-20', 30], ['2026-11-28', 15], ['2026-12-01', 14], ['2026-12-05', 10],
    ['2026-11-02', 14], ['2026-11-09', 10], ['2026-11-16', 15],
    ['2026-12-14', 14], ['2026-12-21', 15], ['2026-12-28', 10],
    ['2027-01-04', 14], ['2027-01-11', 15], ['2027-01-18', 10], ['2027-01-25', 20],
  ];
  fixedLeaves.forEach(([start, days], i) => { leaveOrder[i].leave = { start, days }; });
  for (const person of people) {
    if (person.leave) continue;
    person.leave = { start: rnd.dateBetween('2026-01-12', '2026-10-25'), days: rnd.pick([10, 14, 15, 20, 24, 30]) };
  }

  const exemptExtra = people.filter(p => p.tier === 3).slice(0, 2).map(p => p.id);
  const jumpers = [];
  for (const person of people) {
    if (person.tier >= 4 || exemptExtra.includes(person.id)) person.parachute = 'звільн';
    else jumpers.push(person);
  }
  const jumpOrder = rnd.shuffle(jumpers);
  const recent = ['2026-12-03', '2026-11-12', '2026-11-19', '2026-11-26'];
  jumpOrder.forEach((person, i) => {
    if (i < recent.length) person.parachute = recent[i];
    else if (i < recent.length + 16) person.parachute = rnd.dateBetween('2025-04-01', '2025-10-31');
    else person.parachute = rnd.dateBetween('2026-03-15', '2026-10-31');
  });
  return { noClearance };
}

// ───────────────────────── Ф-21 і розбіжності (порт buildF21) ─────────────────────────
function buildF21(rnd, people, noClearance) {
  const records = [];
  const conflicts = [];
  for (const person of people.filter(p => p.inF21)) {
    const blocked = noClearance.includes(person);
    const meteo = Object.fromEntries(MARK_KEYS.map(key => [key, blocked ? false : person.combat[key]]));
    if (!blocked) meteo.dayPmu = true;
    const planHours = quarter(Math.round(person.hours2026 * (1.05 + rnd.next() * 0.25) / 5) * 5);
    const record = {
      personId: person.id, sub: person.sub, rank: person.rank, birthDate: person.birthDate,
      acType: person.hoursByType[0].type, klass: person.klass,
      hoursTotal: person.hoursTotal, hours2026: person.hours2026, meteo,
      planFlights: Math.round(planHours / 1.6), planHours, surname: person.surname, first: person.first,
      patronymic: person.patronymic, match: 'name',
    };
    person.meteo = meteo;
    person.plan = { hours: record.planHours, flights: record.planFlights };
    records.push(record);
  }
  const personOf = record => people.find(p => p.id === record.personId);
  const pickRecord = (subunit, title) => records.find(r => {
    const p = personOf(r);
    return p.subunit === subunit && p.title === title;
  });
  const a = pickRecord('1 авіаційна ескадрилья', 'Командир корабля');
  const b = pickRecord('2 авіаційна ескадрилья', 'Командир корабля');
  const c = pickRecord('Вертолітна ланка', 'Командир вертольота');
  personOf(a).rank = 'м-р';
  a.rank = 'к-н';
  conflicts.push({ personId: a.personId, kind: 'rank', left: personOf(a).rank, right: a.rank });
  b.hours2026 = quarter(b.hours2026 - 8.5);
  conflicts.push({ personId: b.personId, kind: 'hoursYear', left: personOf(b).hours2026, right: b.hours2026 });
  c.hoursTotal = quarter(c.hoursTotal - 24);
  conflicts.push({ personId: c.personId, kind: 'hoursTotal', left: personOf(c).hoursTotal, right: c.hoursTotal });
  return { records, conflicts };
}

// ───────────────────────── пальне (порт buildFuel) ─────────────────────────
const MONTH_NAMES = { '06': 'Червень', '07': 'Липень', '08': 'Серпень', '09': 'Вересень', '10': 'Жовтень', '11': 'Листопад' };
function buildFuel(rnd) {
  const pairs = [
    { unitCode: 'А0001', location: 'Аеродром Північний', crew: 27, opening: 325 },
    { unitCode: 'А0002', location: 'Аеродром Східний', crew: 27, opening: 280 },
    { unitCode: 'А0003', location: 'Аеродром Північний', crew: 14, opening: 145 },
    { unitCode: 'А0003', location: 'Аеродром Східний', crew: 10, opening: 90 },
  ];
  const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
  const season = [1, 1.1, 1.15, 1, 0.9, 0.8];
  const rows = [];
  for (const pair of pairs) {
    let left = pair.opening;
    months.forEach((month, i) => {
      const avgHours = quarter((6.5 + rnd.next() * 2.5) * season[i]);
      const totalHours = quarter(avgHours * pair.crew);
      const used = Math.max(10, Math.round(totalHours / 3.8 * 0.85 * (0.92 + rnd.next() * 0.16) * 10));
      const target = Math.round(pair.opening * (0.7 + rnd.next() * 0.6));
      const received = Math.max(0, Math.ceil((used + target - left) / 50) * 50);
      left = left + received - used;
      rows.push({
        month, date: monthEnd(month), sheet: `${MONTH_NAMES[month.slice(5, 7)]} ${month.slice(0, 4)}`,
        unitCode: pair.unitCode, location: pair.location,
        received: received / 10, used: used / 10, left: left / 10, avgHours, totalHours,
      });
    });
  }
  rows.sort((x, y) => x.month.localeCompare(y.month) || x.unitCode.localeCompare(y.unitCode, 'uk') || x.location.localeCompare(y.location, 'uk'));
  return rows;
}

// ГКП (.doc) у книги не потрапляє, але генератор прототипу витрачає на нього випадкові числа —
// без цього кроку журнал вийшов би іншим.
function consumeGkp(rnd, usedKeys) {
  for (let i = 0; i < 7; i++) {
    const surname = SURNAMES[(i * 5 + 3) % SURNAMES.length];
    for (;;) {
      const first = rnd.pick(FIRST_NAMES);
      const patronymic = rnd.pick(PATRONYMICS);
      const key = `${surname} ${first[0]} ${patronymic[0]}`.toLocaleLowerCase('uk');
      if (usedKeys.has(key)) continue;
      usedKeys.add(key);
      break;
    }
    rnd.int(2019, 2025);
    rnd.dateBetween('2019-03-01', '2025-11-30');
    rnd.dateBetween('2026-03-01', '2026-10-31');
    rnd.dateBetween('2026-01-15', '2026-10-30');
  }
}

function buildJournal(rnd, people, fuel) {
  const navPeople = people.filter(p => p.table === 'nav');
  const fuelKeys = [...new Set(fuel.map(r => `${r.unitCode} — ${r.location}`))];
  const plan = [
    ['2026-10-06T09:15', 'pmm', 'Вересень 2026'], ['2026-10-14T16:40', 'nav', 'БР'], ['2026-10-21T11:05', 'nav', 'БР'],
    ['2026-10-29T08:50', 'nav', 'БР'], ['2026-11-04T14:20', 'pmm', 'Жовтень 2026'], ['2026-11-10T10:30', 'nav', 'БР'],
    ['2026-11-13T15:45', 'nav', 'БР'], ['2026-11-18T09:10', 'nav', 'БР'], ['2026-11-24T13:25', 'nav', 'БР'],
    ['2026-11-30T17:05', 'nav', 'БР'], ['2026-12-01T08:40', 'pmm', 'Листопад 2026'], ['2026-12-03T11:55', 'nav', 'БР'],
    ['2026-12-04T16:10', 'nav', 'БР'], ['2026-12-07T09:30', 'nav', 'БР'],
  ];
  return plan.map(([time, table, sheet], i) => {
    const person = table === 'pmm' ? null : rnd.pick(navPeople);
    const count = table === 'pmm' ? rnd.int(3, 5) : rnd.int(1, 6);
    // Особу запам'ятовано, а не її ім'я: ім'я може змінитися на кроці дефектів (той самий ключ).
    return { time, table, sheet, person, fuelKey: table === 'pmm' ? fuelKeys[i % fuelKeys.length] : null, count };
  });
}

// ───────────────────────── дефекти справжніх тек (детерміновано, без випадкових чисел) ─────────────────────────
const SAME_INITIAL = {
  Петро: 'Павло', Павло: 'Петро', Олег: 'Олексій', Олексій: 'Олег', Сергій: 'Степан', Степан: 'Сергій',
  Микола: 'Максим', Максим: 'Микола', Василь: 'Віктор', Віктор: 'Василь',
};
// Інше написання прізвища в Ф-21 (обидва написання — з дозволених списків): зв'язок лише за ініціалами й датою.
const VARIANT_SURNAME = { Вигаданко: 'Вигаданий', Умовний: 'Умовна', Пробний: 'Пробенко', Пробенко: 'Пробний' };
const keyOf = (surname, first, patronymic) => `${surname} ${first[0]} ${patronymic[0]}`.toLocaleLowerCase('uk');
const nameOf = person => `${person.surname} ${person.first} ${person.patronymic}`;

function applyDefects(model) {
  const { positions, people, f21 } = model;
  const conflictIds = new Set(f21.conflicts.map(c => c.personId));
  const free = p => !p.inF21 && !conflictIds.has(p.id);

  // 1. Одна особа в обох Д-02: командир загону 1 ае обіймає ще й посаду штурмана загону.
  const shared = people.find(p => p.table === 'cmd' && p.sub === 'ae1' && p.title === 'Ком. загону');
  const navPos = positions.find(pos => pos.table === 'nav' && pos.sub === 'ae1' && pos.title === 'Штурман загону' && !pos.vacant);
  const replaced = people.find(p => p.id === navPos.personId);
  people.splice(people.indexOf(replaced), 1);
  navPos.personId = shared.id;
  shared.positionIds.push(navPos.id);
  if (!shared.language) shared.language = 'СМР 2';
  // У першому рядку (Д-02 командирів) ці графи порожні, другий рядок (Д-02 штурманів) їх доповнює.
  shared.blankInFirst = ['language', 'serviceYears'];

  // 2. Ті самі «прізвище й ініціали», інша дата народження: дві різні людини з одним ключем.
  const twin = people.find(p => p.table === 'cmd' && free(p) && p !== shared && SAME_INITIAL[p.first]);
  const other = people.find(p => p.table === 'nav' && free(p) && p !== shared && p.birthDate !== twin.birthDate);
  other.surname = twin.surname;
  other.first = SAME_INITIAL[twin.first];
  other.patronymic = twin.patronymic;
  other.name = nameOf(other);
  other.key = keyOf(other.surname, other.first, other.patronymic);

  // 3. Номер «N/M» у графі «№» (особа є, читач її не губить).
  const nm = positions.find(pos => pos.table === 'nav' && !pos.vacant && pos.sub === 'ae2' && pos.title === 'Пом. ком. корабля');
  nm.nm = true;

  // 4. Прізвище в Ф-21 написане інакше: зв'язок за ініціалами й датою народження.
  const keys = new Set(people.map(p => p.key));
  const variant = f21.records.find(r => !conflictIds.has(r.personId) && VARIANT_SURNAME[r.surname]
    && !keys.has(keyOf(VARIANT_SURNAME[r.surname], r.first, r.patronymic)));
  variant.surname = VARIANT_SURNAME[variant.surname];
  variant.match = 'birth';

  // 5. Особа на двох аркушах Ф-21 (керівник літає з 1 ае).
  const dual = f21.records.find(r => r.sub === 'hq' && !conflictIds.has(r.personId) && r !== variant);
  f21.records.push({ ...dual, sub: 'ae1', meteo: { ...dual.meteo }, second: true });

  // 6. Запис Ф-21 без особи в Д-02: підрозділ — більшість аркуша.
  f21.records.push({
    personId: null, sub: 'ae1', rank: 'к-н', birthDate: '1991-04-15', acType: 'Ан-26', klass: '2 клас',
    hoursTotal: 1310.5, hours2026: 96.25, planFlights: 60, planHours: 105,
    meteo: { dayPmu: true, daySmu: true, dayMin: false, nightPmu: false, nightSmu: false, nightMin: false },
    surname: 'Зразковий', first: 'Захар', patronymic: 'Захарович', match: null,
  });

  // Місяць отримання класу (римське число) у трьох записах і місяць метеоумов — у двох.
  f21.records.filter(r => r.klass !== 'без класу').slice(0, 3)
    .forEach((record, index) => { record.klassMonth = [3, 7, 10][index]; });
  f21.records.filter(r => r.meteo.dayPmu).slice(0, 2)
    .forEach((record, index) => { record.meteoMonths = { dayPmu: [4, 9][index] }; });

  model.shared = shared;
  model.sameKey = [twin, other];
  model.variant = variant;
  model.dual = dual;
}

function buildModel() {
  const rnd = prng(SYNTHETIC_SEED);
  const { positions, people, usedKeys } = buildStaff(rnd);
  const { noClearance } = assignDates(rnd, people);
  const f21 = buildF21(rnd, people, noClearance);
  const fuel = buildFuel(rnd);
  consumeGkp(rnd, usedKeys);
  const journal = buildJournal(rnd, people, fuel);
  const model = { positions, people, f21, fuel, journal };
  applyDefects(model);
  return model;
}

let modelCache = null;
const model = () => (modelCache ??= buildModel());

/* ---------------------------------------------------------------- клітинки книг */

function letters(index) {
  let out = '';
  for (let n = index; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}
const ref = (col, row) => `${letters(col)}${row}`;
const hhmm = hours => {
  const whole = Math.floor(hours);
  return `${whole}:${pad2(Math.round((hours - whole) * 60))}`;
};
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const MARK_TAILS = ['пму', 'сму', 'мін'];
const METEO_TAILS = ['ПМУ', 'СМУ', 'ВМП'];

/** Шапка з груп: [{ col, rows: [r2, r3, r4] }] → клітинки й об'єднання (рядки 2–4). */
function headerCells(columns) {
  const cells = [];
  const merges = [];
  for (const column of columns) {
    const [top, middle, bottom] = column.rows;
    const span = column.span ?? 1;
    const last = column.col + span - 1;
    if (top != null) {
      cells.push(cell.text(ref(column.col, 2), top));
      const down = middle == null && bottom == null ? 4 : 2;
      if (span > 1 || down > 2) merges.push(`${ref(column.col, 2)}:${ref(last, down)}`);
    }
    if (middle != null) {
      cells.push(cell.text(ref(column.col, 3), middle));
      if (bottom == null) merges.push(`${ref(column.col, 3)}:${ref(column.col, 4)}`);
    }
    if (bottom != null) cells.push(cell.text(ref(column.col, 4), bottom));
  }
  return { cells, merges };
}

/** Групи сітки позначок: «Група / день / пму» … на шість граф. */
function markGroup(start, title, time, tails) {
  const out = [{ col: start, span: 6, rows: [title, null, null], group: true }];
  [[time[0], 0], [time[1], 3]].forEach(([word, offset]) => {
    out.push({ col: start + offset, span: 3, rows: [null, word, null], group: true });
    tails.forEach((tail, index) => out.push({ col: start + offset + index, rows: [null, null, tail] }));
  });
  return out;
}

function groupHeader(columns) {
  const cells = [];
  const merges = [];
  for (const column of columns) {
    const [top, middle, bottom] = column.rows;
    const span = column.span ?? 1;
    const last = column.col + span - 1;
    if (column.group) {
      const row = top != null ? 2 : 3;
      cells.push(cell.text(ref(column.col, row), top ?? middle));
      if (span > 1) merges.push(`${ref(column.col, row)}:${ref(last, row)}`);
      continue;
    }
    if (top == null && middle == null && bottom != null) {
      cells.push(cell.text(ref(column.col, 4), bottom));
      continue;
    }
    const part = headerCells([column]);
    cells.push(...part.cells);
    merges.push(...part.merges);
  }
  return { cells, merges };
}

/* ----------------------------------------------------- «Бойовий розрахунок» */

const ROSTER = Object.freeze({
  number: 1, title: 2, appointed: 3, rank: 4, name: 5, birth: 6, education: 7, klass: 8, hoursTotal: 9,
  hoursPrev: 10, hoursYear: 11, types: 12, combat: 13, instructor: 19, parachute: 25, llk: 26, leave: 27,
  family: 28, housing: 29, service: 30, language: 31, phones: 32, note: 33,
});
const ROSTER_LAST = 33;

function rosterHeader({ dsk }) {
  const { year, prev } = SYNTHETIC_YEARS;
  const simple = (col, title, middle = null) => ({ col, rows: [title, middle, null] });
  return groupHeader([
    simple(ROSTER.number, '№ з/п'),
    simple(ROSTER.title, 'Посада (згідно штату)'),
    simple(ROSTER.appointed, 'Дата призначення на посаду'),
    simple(ROSTER.rank, 'Військове звання'),
    simple(ROSTER.name, 'П.І.Б.'),
    simple(ROSTER.birth, 'Дата народження'),
    simple(ROSTER.education, 'Освіта, рік випуску'),
    simple(ROSTER.klass, 'Клас'),
    simple(ROSTER.hoursTotal, 'Загальний наліт'),
    simple(ROSTER.hoursPrev, `Наліт за ${prev}`),
    // Варіант із грифом: «Наліт за 2026 / ДСК» — після cleanLabel той самий підпис і та сама роль.
    simple(ROSTER.hoursYear, `Наліт за ${year}`, dsk ? 'ДСК' : null),
    simple(ROSTER.types, 'Наліт по типах'),
    ...markGroup(ROSTER.combat, 'Підготовка до БД', ['день', 'ніч'], MARK_TAILS),
    ...markGroup(ROSTER.instructor, 'Підготовка в якості інструктора', ['день', 'ніч'], MARK_TAILS),
    simple(ROSTER.parachute, 'Стрибки з парашутом'),
    simple(ROSTER.llk, 'ЛЛК'),
    simple(ROSTER.leave, 'Відпустка'),
    simple(ROSTER.family, 'Сімейний стан'),
    simple(ROSTER.housing, 'Забезп. житлом'),
    simple(ROSTER.service, 'Вислуга', 'календ.'),
    simple(ROSTER.language, 'Знання іноземної мови'),
    simple(ROSTER.phones, 'Телефони'),
    simple(ROSTER.note, 'Примітка'),
  ]);
}

const KLASS_TEXT = (klass, index) => ({
  снайпер: 'снайпер', '1 клас': index % 2 ? '1' : '1 кл.', '2 клас': '2', '3 клас': '3 кл.', 'без класу': 'б/к',
})[klass];

function markCell(col, row, value, index) {
  if (value) return cell.text(ref(col, row), '+');
  return index % 9 === 0 ? cell.text(ref(col, row), '-') : cell.empty(ref(col, row), 2);
}

/** Клітинки однієї особи в Д-02 (рядки `row` і `row + 1`). */
function personCells(person, position, row, number, index, { first }) {
  const cells = [];
  const put = (col, item) => cells.push(item(ref(col, row)));
  put(ROSTER.number, r => (position.nm ? cell.text(r, `${number}/${number + 2}`) : cell.number(r, number)));
  put(ROSTER.title, r => cell.text(r, position.title));
  put(ROSTER.appointed, r => cell.date(r, serialOf(position.appointedAt)));
  put(ROSTER.rank, r => cell.text(r, person.rank === 'ст. л-т' && index % 2 ? 'ст.л-т' : person.rank));
  put(ROSTER.name, r => cell.text(r, index % 4 === 1 ? `${person.surname}\n${person.first} ${person.patronymic}` : person.name));
  put(ROSTER.birth, r => (index % 7 === 3 ? cell.text(r, dmyShort(person.birthDate)) : cell.date(r, serialOf(person.birthDate))));
  put(ROSTER.education, r => cell.text(r, person.education.text));
  cells.push(cell.number(ref(ROSTER.education, row + 1), person.education.year));
  put(ROSTER.klass, r => cell.text(r, KLASS_TEXT(person.klass, index)));
  put(ROSTER.hoursTotal, r => cell.number(r, person.hoursTotal, 2));
  put(ROSTER.hoursPrev, r => cell.number(r, person.hours2025, 2));
  put(ROSTER.hoursYear, r => cell.number(r, person.hours2026, 2));
  const [main, ...extra] = person.hoursByType;
  put(ROSTER.types, r => cell.text(r, `${main.type} – ${String(main.hours).replace('.', index % 3 ? '.' : ',')}`));
  if (extra.length) {
    cells.push(cell.text(ref(ROSTER.types, row + 1), extra.map(item => `${item.type} – ${item.hours}`).join(', ')));
  }
  MARK_KEYS.forEach((key, offset) => cells.push(markCell(ROSTER.combat + offset, row, person.combat[key], index)));
  MARK_KEYS.forEach((key, offset) => cells.push(person.instructor
    ? markCell(ROSTER.instructor + offset, row, person.instructor[key], index)
    : cell.empty(ref(ROSTER.instructor + offset, row), 2)));
  put(ROSTER.parachute, r => cell.text(r, person.parachute === 'звільн'
    ? (index % 2 ? 'звільн.' : 'звільнений') : dmyShort(person.parachute)));
  put(ROSTER.llk, r => cell.text(r, index % 5 === 1 ? `амбул. ${dmyShort(person.llk)}` : dmyShort(person.llk)));
  put(ROSTER.leave, r => cell.date(r, serialOf(person.leave.start)));
  put(ROSTER.family, r => cell.text(r, PERSONAL_VALUES[index % 2]));
  put(ROSTER.housing, r => cell.text(r, PERSONAL_VALUES[2 + (index % 3 ? 0 : 1)]));
  const blank = first ? (person.blankInFirst ?? []) : [];
  if (!blank.includes('serviceYears')) put(ROSTER.service, r => cell.number(r, person.serviceYears));
  if (person.language && !blank.includes('language')) put(ROSTER.language, r => cell.text(r, person.language));
  put(ROSTER.phones, r => cell.text(r, `${PHONE_PREFIX}${String(index + 1).padStart(3, '0')}`));
  if (index % 11 === 0) put(ROSTER.note, r => cell.text(r, 'навчання'));
  return cells;
}

/** Аркуш «БР» одного Д-02: розділи «підрозділ» + «категорія», 2 рядки на особу, вакансії в 1 рядок. */
function rosterSheet(table, { dsk = false } = {}) {
  const { positions, people } = model();
  const byId = new Map(people.map(person => [person.id, person]));
  const header = rosterHeader({ dsk });
  const title = table === 'cmd' ? 'Бойовий розрахунок командирів (синтетичний)' : 'Бойовий розрахунок штурманів і помічників (синтетичний)';
  const cells = [cell.text('A1', dsk ? `${title} / Для службового користування` : title), ...header.cells];
  const merges = [`A1:${ref(ROSTER_LAST, 1)}`, ...header.merges];
  for (let col = 1; col <= ROSTER_LAST; col++) cells.push(cell.text(ref(col, 5), String(col)));
  let row = 6;
  let number = 0;
  let unit = null;
  let category = null;
  for (const position of positions.filter(pos => pos.table === table)) {
    if (position.subunit !== unit) {
      cells.push(cell.text(ref(1, row++), position.subunit), cell.text(ref(1, row++), position.crewRole));
      unit = position.subunit;
      category = position.crewRole;
    } else if (position.crewRole !== category) {
      cells.push(cell.text(ref(1, row++), position.crewRole));
      category = position.crewRole;
    }
    number += 1;
    if (position.vacant) {
      cells.push(cell.number(ref(1, row), number), cell.text(ref(ROSTER.title, row), position.title),
        cell.text(ref(ROSTER.name, row), 'вакант'));
      row += 1;
      continue;
    }
    const person = byId.get(position.personId);
    const first = person.positionIds[0] === position.id;
    cells.push(...personCells(person, position, row, number, people.indexOf(person), { first }));
    merges.push(`${ref(1, row)}:${ref(1, row + 1)}`, `${ref(ROSTER.name, row)}:${ref(ROSTER.name, row + 1)}`);
    row += 2;
  }
  cells.push(cell.text(ref(1, row + 1), 'Примітка: синтетичні дані'));
  cells.push(cell.text(ref(2, row + 3), 'Командир частини (синтетичний підпис)'));
  return { name: 'БР', cells, merges };
}

/* ------------------------------------------------------ «Рівень підготовки» */

const TRAINING = Object.freeze({
  number: 1, rank: 2, name: 3, birth: 4, type: 5, klass: 6, hoursTotal: 10, hoursYear: 11, meteo: 12,
  planFlights: 18, planHours: 19,
});
const TRAINING_LAST = 19;
const TRAINING_KLASSES = ['снайпер', '1 клас', '2 клас', '3 клас'];

function trainingHeader() {
  const { year } = SYNTHETIC_YEARS;
  const simple = (col, title) => ({ col, rows: [title, null, null] });
  return groupHeader([
    simple(TRAINING.number, '№ з/п'),
    simple(TRAINING.rank, 'Військове звання'),
    simple(TRAINING.name, 'Прізвище та ініціали'),
    simple(TRAINING.birth, 'Дата народження'),
    simple(TRAINING.type, 'Тип літака'),
    { col: TRAINING.klass, span: 4, rows: ['Класність льотного складу', null, null], group: true },
    ...TRAINING_KLASSES.map((klass, index) => ({ col: TRAINING.klass + index, rows: [null, null, klass] })),
    simple(TRAINING.hoursTotal, 'Загальний наліт'),
    simple(TRAINING.hoursYear, `Наліт у ${year} році`),
    ...markGroup(TRAINING.meteo, 'Рівень підготовки за метеоумовами', ['День', 'Ніч'], METEO_TAILS),
    { col: TRAINING.planFlights, span: 2, rows: [`Заплановано на ${year} рік`, null, null], group: true },
    { col: TRAINING.planFlights, rows: [null, null, 'польотів'] },
    { col: TRAINING.planHours, rows: [null, null, 'наліт'] },
  ]);
}

const initialsOf = record => `${record.first[0]}.${record.patronymic[0]}.`;

/** Аркуш Ф-21 одного підрозділу: 2 рядки на особу (другий тип ПС — у другому рядку). */
function trainingSheet(sub) {
  const { f21, people } = model();
  const byId = new Map(people.map(person => [person.id, person]));
  const header = trainingHeader();
  const cells = [cell.text('A1', 'Досягнутий рівень підготовки льотного складу (синтетичний)'), ...header.cells];
  const merges = [`A1:${ref(TRAINING_LAST, 1)}`, ...header.merges];
  let row = 5;
  let number = 0;
  for (const [index, record] of f21.records.entries()) {
    if (record.sub !== sub) continue;
    number += 1;
    const put = (col, item) => cells.push(item(ref(col, row)));
    put(TRAINING.number, r => cell.number(r, number));
    put(TRAINING.rank, r => cell.text(r, record.rank === 'ст. л-т' && index % 2 ? 'ст.л-т' : record.rank));
    put(TRAINING.name, r => cell.text(r, `${record.surname.toLocaleUpperCase('uk')} ${initialsOf(record)}`));
    put(TRAINING.birth, r => cell.text(r, dmy(record.birthDate)));
    put(TRAINING.type, r => cell.text(r, record.acType));
    const second = byId.get(record.personId)?.hoursByType[1]?.type;
    if (second) cells.push(cell.text(ref(TRAINING.type, row + 1), second));
    const klassIndex = TRAINING_KLASSES.indexOf(record.klass);
    if (klassIndex >= 0) {
      put(TRAINING.klass + klassIndex, r => cell.text(r, record.klassMonth ? ROMAN[record.klassMonth - 1] : '+'));
    }
    put(TRAINING.hoursTotal, r => cell.number(r, record.hoursTotal));
    put(TRAINING.hoursYear, r => cell.number(r, record.hours2026));
    // Без жодного допуску — «0» у кожній графі: заповнено, але без позначки (порожні графи — «даних немає»).
    const blocked = !MARK_KEYS.some(key => record.meteo[key]);
    MARK_KEYS.forEach((key, offset) => {
      const month = record.meteoMonths?.[key];
      if (record.meteo[key]) cells.push(cell.text(ref(TRAINING.meteo + offset, row), month ? ROMAN[month - 1] : '+'));
      else if (blocked) cells.push(cell.text(ref(TRAINING.meteo + offset, row), '0'));
    });
    put(TRAINING.planFlights, r => cell.number(r, record.planFlights));
    put(TRAINING.planHours, r => cell.text(r, hhmm(record.planHours)));
    merges.push(`${ref(1, row)}:${ref(1, row + 1)}`, `${ref(TRAINING.name, row)}:${ref(TRAINING.name, row + 1)}`);
    row += 2;
  }
  if (sub === 'hl') {
    // Вакантний рядок Ф-21 — не посада: штат рахується лише за Д-02.
    cells.push(cell.number(ref(1, row), number + 1), cell.text(ref(TRAINING.name, row), 'вакант'));
    row += 1;
  }
  cells.push(cell.text(ref(1, row + 1), 'Підготовлено до початку року'));
  cells.push(cell.text(ref(1, row + 2), 'Мати підготовлених'));
  return { name: SUBUNITS.find(s => s.id === sub).sheet, cells, merges };
}

/* ------------------------------------------------------------- «ПММ» */

function fuelHeader(cells, merges) {
  cells.push(
    cell.text('B5', 'Військова частина'), cell.text('C5', 'Дислокація'), cell.text('D5', 'Пальне'),
    cell.text('D6', 'Отримано, т'), cell.text('E6', 'Використано, т'), cell.text('F6', 'Залишок, т'),
    cell.text('G5', 'Наліт'), cell.text('G6', 'Середній наліт на 1 члена екіпажу'), cell.text('H6', 'Загальний наліт за в/ч'),
  );
  merges.push('B4:H4', 'B5:B6', 'C5:C6', 'D5:F5', 'G5:H5');
}

function fuelRow(cells, row, item, { received = null } = {}) {
  cells.push(
    cell.styled(cell.text(`B${row}`, item.unitCode), 3),
    cell.styled(cell.text(`C${row}`, item.location), 3),
    received ? cell.styled(cell.text(`D${row}`, received), 3) : cell.number(`D${row}`, item.received, 4),
    cell.number(`E${row}`, item.used, 4),
    cell.number(`F${row}`, item.left, 4),
    cell.styled(cell.text(`G${row}`, hhmm(item.avgHours)), 3),
    cell.number(`H${row}`, item.totalHours, 4),
  );
}

/** Місячний аркуш ПММ: назва аркуша — місяць звіту («Червень 2026»), гриф у першому рядку. */
function fuelMonthSheet(name, rows) {
  const cells = [cell.text('A1', 'Для службового користування'), cell.text('B4', `Стан забезпечення пальним за ${name.toLocaleLowerCase('uk')} року`)];
  const merges = [];
  fuelHeader(cells, merges);
  rows.forEach((item, index) => fuelRow(cells, 7 + index, item));
  cells.push(cell.text(`B${9 + rows.length}`, 'Начальник служби пального (синтетичний підпис)'));
  return { name, cells, merges };
}

/** Річний підсумок ПММ без місяців (знімок): рік — лише в заголовку аркуша. */
function fuelYearSheet(rows) {
  const { year } = SYNTHETIC_YEARS;
  const cells = [cell.text('B4', `Стан забезпечення пальним у ${year} році`)];
  const merges = [];
  fuelHeader(cells, merges);
  rows.forEach((item, index) => fuelRow(cells, 7 + index, item, { received: index === 1 ? `${item.received}т` : null }));
  cells.push(cell.text(`B${9 + rows.length}`, 'Начальник служби пального (синтетичний підпис)'));
  return { name: 'Лист1', cells, merges };
}

/** Річні підсумки за парами (частина, дислокація) з місячних рядків. */
function yearRows() {
  const pairs = new Map();
  for (const item of model().fuel) {
    const key = `${item.unitCode}|${item.location}`;
    const sum = pairs.get(key) ?? { unitCode: item.unitCode, location: item.location, received: 0, used: 0, left: 0, avgHours: 0, totalHours: 0 };
    sum.received = Math.round((sum.received + item.received) * 10) / 10;
    sum.used = Math.round((sum.used + item.used) * 10) / 10;
    sum.left = item.left;
    sum.avgHours = quarter(sum.avgHours + item.avgHours);
    sum.totalHours = quarter(sum.totalHours + item.totalHours);
    pairs.set(key, sum);
  }
  return [...pairs.values()];
}

/* ---------------------------------------------------------------- тека */

const TRAINING_SUBS = ['hq', 'ae1', 'ae2', 'hl'];

function variantOf(options = {}) {
  const training = options.training ?? 1;
  const fuel = options.fuel ?? 1;
  if (![0, 1, 2].includes(training) || ![0, 1, 2].includes(fuel)) {
    throw new Error('easybase-synthetic: training і fuel — 0, 1 або 2');
  }
  return { training, fuel };
}

/** Аркуші книг теки за варіантом: `{ [fileName]: () => sheets[] }` у порядку файлів. */
function bookPlan(options) {
  const { training, fuel } = variantOf(options);
  const plan = {
    [SYNTHETIC_FILES.cmd]: () => [rosterSheet('cmd')],
    [SYNTHETIC_FILES.nav]: () => [rosterSheet('nav', { dsk: true })],
  };
  if (training === 1) plan[SYNTHETIC_FILES.f21] = () => TRAINING_SUBS.map(trainingSheet);
  if (training === 2) {
    plan[SYNTHETIC_FILES.f21] = () => TRAINING_SUBS.filter(sub => sub !== 'hl').map(trainingSheet);
    plan[SYNTHETIC_FILES.f21Second] = () => [trainingSheet('hl')];
  }
  if (fuel >= 1) {
    plan[SYNTHETIC_FILES.pmm] = () => {
      const months = [...new Set(model().fuel.map(item => item.sheet))];
      return months.map(name => fuelMonthSheet(name, model().fuel.filter(item => item.sheet === name)));
    };
  }
  if (fuel === 2) plan[SYNTHETIC_FILES.pmmYear] = () => [fuelYearSheet(yearRows())];
  return plan;
}

/**
 * Синтетична тека як випадки для виконавця читача: `[{ name, bytes }]` (лише .xlsx).
 * `options.training` — 0, 1 (типово) або 2 книги Ф-21; `options.fuel` — 0, 1 (типово) або 2 книги ПММ.
 */
export async function syntheticWorkbooks(options = {}) {
  const plan = bookPlan(options);
  return Promise.all(Object.entries(plan).map(async ([name, sheets]) => ({ name, bytes: await buildWorkbook(sheets()) })));
}

const hex64 = n => n.toString(16).padStart(64, '0');
const JOURNAL_COLUMNS = { nav: ['K', 'I', 'Z', 'Y', 'AA', 'M'], pmm: ['D', 'E', 'F', 'G', 'H'] };

/**
 * Журнал внесеного в теці у формі `excel_form_folder_journal` (найновіші першими):
 * `[{ id, fileName, sheet, recordKey, cells: '["K12",…]', digestBefore, digestAfter, historyCopy, writtenAt }]`.
 */
export function syntheticJournal() {
  return model().journal.map((entry, index) => {
    const row = 7 + (index % 4) * 2;
    const refs = JOURNAL_COLUMNS[entry.table].slice(0, entry.count).map(col => `${col}${row}`);
    return {
      id: index + 1,
      fileName: entry.table === 'pmm' ? SYNTHETIC_FILES.pmm : SYNTHETIC_FILES.nav,
      sheet: entry.sheet,
      recordKey: entry.table === 'pmm' ? entry.fuelKey : entry.person.name,
      cells: JSON.stringify(refs),
      digestBefore: hex64(index * 2 + 1),
      digestAfter: hex64(index * 2 + 2),
      historyCopy: null,
      writtenAt: `${entry.time}:00Z`,
    };
  }).reverse();
}

const markSet = marks => (marks ? { ...marks } : null);

/**
 * Правда генератора для перевірок: що має вийти з набору даних. Особи — унікальні (спільна особа
 * обох Д-02 — одна, з двома посадами); Ф-21 — кожен запис, `personKey` — ключ особи, з якою він
 * має зв'язатися (null — без зв'язку), `match` — 'name' | 'birth' | null.
 */
export function syntheticModel(options = {}) {
  const { training, fuel } = variantOf(options);
  const data = model();
  const byId = new Map(data.people.map(person => [person.id, person]));
  const files = Object.keys(bookPlan(options));
  const subunitOf = sub => SUBUNITS.find(s => s.id === sub).name;
  return {
    today: SYNTHETIC_TODAY,
    years: { ...SYNTHETIC_YEARS },
    files,
    subunits: SYNTHETIC_SUBUNITS.slice(),
    positions: data.positions.map(pos => ({
      fileName: SYNTHETIC_FILES[pos.table], table: pos.table, subunit: pos.subunit, crewRole: pos.crewRole,
      title: pos.title, vacant: pos.vacant, personKey: pos.vacant ? null : byId.get(pos.personId).key,
      appointedAt: pos.appointedAt, nm: Boolean(pos.nm),
    })),
    people: data.people.map(person => ({
      key: person.key, name: person.name, surname: person.surname, birthDate: person.birthDate,
      rank: person.rank, klass: person.klass, hoursTotal: person.hoursTotal, hoursYear: person.hours2026,
      hoursYearPrev: person.hours2025, llk: person.llk, parachute: person.parachute, leaveStart: person.leave.start,
      serviceYears: person.serviceYears, language: person.language, education: { ...person.education },
      hoursByType: person.hoursByType.map(item => ({ ...item })),
      combat: markSet(person.combat), instructor: markSet(person.instructor),
      positions: person.positionIds.length, subunit: person.subunit, crewRole: person.crewRole,
      inF21: training > 0 && data.f21.records.some(r => r.personId === person.id),
    })),
    f21: training === 0 ? [] : data.f21.records.map(record => ({
      name: `${record.surname.toLocaleUpperCase('uk')} ${initialsOf(record)}`,
      personKey: record.personId ? byId.get(record.personId).key : null,
      birthDate: record.birthDate, sheet: SUBUNITS.find(s => s.id === record.sub).sheet,
      subunit: record.personId ? byId.get(record.personId).subunit : subunitOf(record.sub),
      match: record.match, rank: record.rank, hoursTotal: record.hoursTotal, hoursYear: record.hours2026,
      klass: TRAINING_KLASSES.includes(record.klass) ? record.klass : null, klassMonth: record.klassMonth ?? null,
      meteo: { ...record.meteo }, meteoMonths: { ...(record.meteoMonths ?? {}) },
      planFlights: record.planFlights, planHours: record.planHours,
    })),
    conflicts: training === 0 ? [] : data.f21.conflicts.map(item => ({
      personKey: byId.get(item.personId).key, kind: item.kind, left: item.left, right: item.right,
    })),
    fuel: fuel === 0 ? [] : [
      ...data.fuel.map(item => ({ ...item })),
      ...(fuel === 2 ? yearRows().map(item => ({ ...item, month: null, date: null, sheet: 'Лист1', period: String(SYNTHETIC_YEARS.year) })) : []),
    ],
    shared: { key: data.shared.key, filled: ['language', 'serviceYears'] },
    sameKey: { key: data.sameKey[0].key, births: data.sameKey.map(person => person.birthDate) },
    variant: { name: `${data.variant.surname.toLocaleUpperCase('uk')} ${initialsOf(data.variant)}`, personKey: byId.get(data.variant.personId).key },
    dual: { personKey: byId.get(data.dual.personId).key },
    journal: syntheticJournal().length,
  };
}
