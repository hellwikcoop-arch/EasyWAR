// Захищені колективи: чиста логіка для екрана (без DOM і IPC). Стан приходить від Rust
// (collective_status) і містить лише відбитки, назви й лічильники — секретів тут немає.
export const MIN_PASSWORD_BYTES = 8;
export const MAX_COLLECTIVES = 20;
const encoder = new TextEncoder();

/** Текст стану сховища ключів для користувача. */
export function keyStoreText(status) {
  switch (status?.keyStore) {
    case 'absent': return 'Ключа учасника ще немає. Створіть його паролем профілю.';
    case 'locked': return 'Ключ учасника створено; секрети зберігаються під паролем профілю.';
    case 'damaged': return 'Сховище ключів пошкоджене або належить іншому профілю. Створити новий ключ неможливо, поки файл не прибрано.';
    default: return 'Стан ключа невідомий.';
  }
}

/** Чи можна створити ключ або колектив за цим станом. */
export function canCreateIdentity(status) {
  return status?.keyStore === 'absent' && !status?.identity;
}
export function canCreateCollective(status) {
  return Boolean(status?.identity) && status?.keyStore === 'locked'
    && (status?.collectives?.length ?? 0) < MAX_COLLECTIVES;
}

/** Перевірка пароля до виклику Rust (та сама межа, що й у Rust: 8–1024 байтів UTF-8). */
export function checkPassword(password) {
  const bytes = encoder.encode(String(password ?? '')).length;
  if (bytes < MIN_PASSWORD_BYTES || bytes > 1024) throw new Error('Пароль профілю: від 8 до 1024 байтів.');
}

/** Рядок про колектив у списку. */
export function collectiveLine(summary) {
  const parts = [`учасників: ${summary.members}`, `записів журналу: ${summary.latestSeq}`];
  if (summary.rejectedRecords > 0) parts.push(`відхилених записів: ${summary.rejectedRecords}`);
  return parts.join(', ');
}

// --- Обмін у колективі (C3b, другий зріз) ---------------------------------------------------
// Rust — авторитетне джерело: клас, право запису й допуск рахує він; тут лише підписи для
// людини й перевірки форми до виклику.

export const CLASS_OPTIONS = Object.freeze([
  Object.freeze({ value: 'A', label: 'A — найменш чутливий' }),
  Object.freeze({ value: 'B', label: 'B' }),
  Object.freeze({ value: 'C', label: 'C — облік після факту, можна через інтернет після прийняття' }),
  Object.freeze({ value: 'D', label: 'D — лише локальна мережа' }),
]);
export const PURPOSE_OPTIONS = Object.freeze([
  Object.freeze({ value: 'after-fact', label: 'Облік після факту' }),
  Object.freeze({ value: 'planned', label: 'Планові або попередні дані (завжди D)' }),
]);
export const TRANSPORT_OPTIONS = Object.freeze([
  Object.freeze({ value: 'lan', label: 'Локальна мережа (LAN)' }),
  Object.freeze({ value: 'peer_wan', label: 'Інтернет через інший EasyWAR' }),
  Object.freeze({ value: 'base44', label: 'Base44 власника' }),
]);
export const MAX_OPERATION_BYTES = 64 * 1024;
const TEXT_KINDS = Object.freeze({ 'EWINV1.': 'invitation', 'EWJOIN1.': 'request', 'EWKEYS1.': 'keys', 'EWSYNC1.': 'sync' });
const KIND_NAMES = Object.freeze({ invitation: 'запрошення', request: 'відповідь на запрошення', keys: 'пакет ключів', sync: 'пакет оновлення' });

const purposeLabel = value => PURPOSE_OPTIONS.find(option => option.value === value)?.label ?? 'Невідоме призначення';

/** Учасник у списку: ім’я, яке він вказав сам, і відбиток; без імені — лише відбиток. */
export function memberLine(member) {
  return member?.name ? `${member.name} · ${member.fingerprint}` : String(member?.fingerprint ?? '');
}

/** Слово «учасник» у потрібній формі для числа: 1 учасник, 2 учасники, 5 учасників. */
export function membersWord(count) {
  const n = Math.abs(Math.trunc(Number(count) || 0));
  const tens = n % 100;
  const ones = n % 10;
  if (tens >= 11 && tens <= 14) return 'учасників';
  if (ones === 1) return 'учасник';
  if (ones >= 2 && ones <= 4) return 'учасники';
  return 'учасників';
}
export function membersCount(count) {
  return `${Math.trunc(Number(count) || 0)} ${membersWord(count)}`;
}

/** Ініціали для кружка учасника: перші літери двох слів імені; без імені — «?». */
export function memberInitials(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return words.slice(0, 2).map(word => Array.from(word)[0].toUpperCase()).join('');
}

/** Обраний колектив лишається, якщо ще є; інакше — перший зі списку (або жоден). */
export function pickCollective(collectives, current) {
  const list = collectives ?? [];
  if (current && list.some(item => item.fingerprint === current)) return current;
  return list[0]?.fingerprint ?? '';
}

/** Рядок про таблицю колективу. Різниця між вказаним і чинним класом пояснюється. */
export function tableLine(table) {
  const parts = [`клас ${table.class}`];
  if (table.declaredClass !== table.class) parts[0] += ` (вказано ${table.declaredClass}; діє D, бо дані не підтверджені як облік після факту)`;
  const purpose = purposeLabel(table.purpose);
  parts.push(purpose.charAt(0).toLowerCase() + purpose.slice(1));
  parts.push(table.canWrite ? 'запис дозволено' : 'без права запису');
  if (table.mine) parts.push('ваша таблиця');
  return parts.join(', ');
}

/** Рядок про стан колективу. */
export function detailLine(detail) {
  return `епоха ${detail.epoch}, записів журналу: ${detail.latestSeq}, у локальній черзі відправки: ${detail.outbox}`;
}

/** Попередження до «Доповісти» за обраним транспортом. Остаточне рішення — у Rust. */
export function transportNote(detail, transport) {
  if (transport === 'peer_wan' && !detail?.wanAccepted) {
    return 'Інтернет-обмін ще не прийнятий власником: «Підготувати» поверне відмову. Клас таблиці обміну між учасниками не блокує.';
  }
  if (transport === 'base44' && !detail?.base44Accepted) {
    return 'Base44 ще не відкритий власником: «Підготувати» поверне відмову. Клас D у хмару не йде до окремого рішення власника про канал Base44.';
  }
  return 'Конверт ляже в локальну чергу відправки; мережі на цьому етапі немає.';
}

/**
 * Підсумок кроку «Підготувати»: що саме буде відправлено, якщо підтвердити паролем.
 * Це прив'язка підтвердження до операції в Rust, а не доказ натискання людиною.
 */
export function preparedText(prepared) {
  if (!prepared?.allowed) return reportText(prepared);
  return `Таблиця «${prepared.table}», клас ${prepared.class}, транспорт ${prepared.transport}, `
    + `адресати: ${prepared.recipients}, ${prepared.bytes} байт. Підтвердьте паролем протягом ${prepared.expiresIn} с.`;
}

/** Відповідь «Доповісти» для людини. */
export function reportText(outcome) {
  if (outcome?.allowed) return `${outcome.message}. У черзі: ${outcome.outbox}.`;
  return `Відмова (${outcome?.code ?? 'невідомо'}): ${outcome?.message ?? 'невідома причина'}.`;
}

/** Операція «Доповісти»: не порожня й не більша за 64 КіБ (та сама межа в Rust). */
export function checkOperation(text) {
  const bytes = encoder.encode(String(text ?? '')).length;
  if (bytes === 0 || bytes > MAX_OPERATION_BYTES) throw new Error('Операція: від 1 байта до 64 КіБ.');
}

/** Строк запрошення в годинах: ціле від 1 до 168. */
export function checkHours(value) {
  const hours = Number(value);
  if (!Number.isInteger(hours) || hours < 1 || hours > 168) throw new Error('Строк запрошення: від 1 до 168 годин.');
  return hours;
}

/** Який текст вставлено: запрошення, відповідь чи пакет ключів (за префіксом). */
export function textKind(text) {
  const compact = String(text ?? '').replace(/\s+/g, '');
  for (const [prefix, kind] of Object.entries(TEXT_KINDS)) if (compact.startsWith(prefix)) return kind;
  return null;
}

/** Перевірка, що вставлено саме той текст, який очікує форма. */
export function expectText(text, kind) {
  const actual = textKind(text);
  if (actual === kind) return;
  throw new Error(actual
    ? `Вставлено ${KIND_NAMES[actual]}, а тут потрібно вставити: ${KIND_NAMES[kind]}.`
    : `Вставте повністю: ${KIND_NAMES[kind]} (текст починається з ${Object.keys(TEXT_KINDS).find(p => TEXT_KINDS[p] === kind)}).`);
}

/** Підсумок «Пакет оновлення»: що в тексті, який передають учасникам. */
export function syncExportText(made) {
  return `Журнал складу: ${made.records} записів, таблиць: ${made.tables}, пакетів змін: ${made.changes}. `
    + 'Передайте текст учасникам колективу самі; прочитати його можуть лише учасники.';
}

/** Підсумок приймання пакета оновлення. */
export function syncImportText(got) {
  const parts = [`нових записів журналу: ${got.newRecords}`, `таблиць нових або оновлених: ${got.tables}`,
    `нових пакетів змін: ${got.newChanges}`];
  if (got.knownChanges) parts.push(`вже були: ${got.knownChanges}`);
  if (got.rejected) parts.push(`не пройшли перевірку й не збережені: ${got.rejected}`);
  return `Пакет прийнято: ${parts.join(', ')}.`;
}

// --- Ретранслятор колективу -----------------------------------------------------------------
const RELAY_SHARE_PREFIX = 'EWRELAY1.';
const pad2 = value => String(value).padStart(2, '0');

/** Місцевий час «dd.mm.yyyy hh:mm» для позначки з Rust (RFC 3339). */
function relayTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return null;
  return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Стан секції «Ретранслятор»: `null` — вимкнено, інакше рядки про адресу, обмін і чергу. */
export function relaySummary(status) {
  if (!status?.url) return { state: 'off', lines: [] };
  return {
    state: 'on',
    lines: [
      status.url,
      `Останній обмін: ${relayTime(status.lastSyncAt) ?? 'ще не було'}`,
      `У черзі: ${Number(status.outbox) || 0}`,
    ],
  };
}

/**
 * Підсумок обміну. «Очікують» і «пропущено» — не помилки: перші чекають журнал чи таблицю,
 * другі прийдуть із пакетом оновлення. Тільки `rejected` — відхилені перевіркою.
 */
export function relaySyncText(outcome) {
  if (!outcome?.allowed) {
    const byCode = relayCodeText(outcome?.code);
    if (byCode) return byCode;
    const message = String(outcome?.message ?? '').trim();
    return /[А-Яа-яІіЇїЄєҐґ]/.test(message) ? message : 'Обмін не відбувся.';
  }
  let text = `Надіслано ${outcome.sent ?? 0}, отримано ${outcome.received ?? 0}`;
  if (outcome.rejected > 0) text += `, відхилено ${outcome.rejected}`;
  if (outcome.pending > 0) text += `, очікують перевірки ${outcome.pending}`;
  if (outcome.skipped > 0) text += `, пропущено ${outcome.skipped} (прийдуть із пакетом оновлення)`;
  return text;
}

const NOT_HOSTED_TEXT = 'Засновник ще не ввімкнув обмін через сервер.';
const NOT_YET_KNOWN_TEXT = 'Сервер ще не знає вас — обмін запрацює після наступної синхронізації засновника.';
const RELAY_CODE_TEXT = {
  'not-configured': 'Обмін через сервер не ввімкнено.',
  'not-hosted': NOT_HOSTED_TEXT,
  'node-key-changed': 'Сервер показав інший ключ: обмін зупинено. Не вмикайте його знову, доки не звірите відбиток з оператором.',
  'stale-clock': 'Годинник комп’ютера розходиться з сервером більш ніж на 5 хвилин. Виправте час і повторіть.',
  unreachable: 'Сервер недоступний. Перевірте з’єднання й повторіть пізніше.',
  limit: 'Перевищено ліміт сервера (квоту або розмір). Зміни дійдуть пакетом оновлення.',
  'not-yet-known': NOT_YET_KNOWN_TEXT,
  'relay-denied': 'Цей колектив не дозволяє обмін через сервер.',
};

/** Український текст коду результату Rust; `''` для `ok`, `null` для невідомого коду. */
export function relayCodeText(code) {
  if (code === 'ok') return '';
  return Object.hasOwn(RELAY_CODE_TEXT, code) ? RELAY_CODE_TEXT[code] : null;
}

/**
 * Підсумок ввімкнення перемикача. `not-hosted` (засновник ще не ввімкнув) і `not-yet-known`
 * (сервер ще не має учасника в журналі) — очікування, а не помилка: рядок сервера збережено,
 * перемикач показано ввімкненим, і обмін почнеться сам, щойно засновник увімкне обмін або
 * синхронізується.
 */
export function relayEnableResult(outcome) {
  if (outcome?.allowed) return { kind: 'ok', text: relaySyncText(outcome) };
  if (outcome?.code === 'not-hosted') return { kind: 'pending', text: NOT_HOSTED_TEXT };
  if (outcome?.code === 'not-yet-known') return { kind: 'pending', text: NOT_YET_KNOWN_TEXT };
  return { kind: 'error', text: relaySyncText(outcome) };
}

/**
 * Стан головного перемикача «Обмін через сервер EasyWAR». Перемикач відображає лише вбудований
 * сервер (`builtin`); власна адреса — окремий рядок для розділу «Для розробників».
 */
export function relaySwitch(status, isFounder) {
  const hint = isFounder ? 'Увімкніть до того, як розсилати запрошення.' : '';
  if (!status?.url) {
    return { on: false, custom: false, byFounder: false, hint, status: 'Обмін через сервер: вимкнено', lines: [], customLine: '', lastNote: '' };
  }
  const summary = relaySummary(status);
  if (!status.builtin) {
    return {
      on: false, custom: true, byFounder: false, hint, status: 'Обмін через сервер: вимкнено',
      lines: [], customLine: `Підключено власну адресу: ${status.url}`, lastNote: '',
    };
  }
  const byFounder = status.origin === 'founder';
  let lastNote = '';
  if (status.lastCode && status.lastCode !== 'ok') {
    lastNote = relayCodeText(status.lastCode) ?? 'Останній обмін не вдався.';
  }
  return {
    on: true, custom: false, byFounder, hint: '',
    status: byFounder ? 'Обмін через сервер: увімкнено засновником' : 'Обмін через сервер: увімкнено',
    lines: summary.lines.slice(1), customLine: '', lastNote,
  };
}

/** Чи вставлено рядок ретранслятора від засновника (`EWRELAY1.`). */
export function isRelayShareText(text) {
  return String(text ?? '').replace(/\s+/g, '').startsWith(RELAY_SHARE_PREFIX);
}

/**
 * Рядок стану обміну в локальній мережі. Користувач нічого не вмикає: застосунок сам шукає
 * учасників колективу поруч, щойно в цьому сеансі введено пароль профілю.
 */
export function lanStatusLine(status, { lanOnly = false } = {}) {
  if (!status?.active) {
    return { state: 'idle', text: 'Локальна мережа: почне працювати сама після першої дії з паролем профілю.' };
  }
  const nearby = Number(status.nearby) || 0;
  if (nearby <= 0) {
    return { state: 'alone', text: lanOnly
      ? 'Локальна мережа: учасників поруч не видно. Зміни чекають у черзі, доки хтось з’явиться поруч.'
      : 'Локальна мережа: учасників поруч не видно. Зміни підуть через сервер EasyWAR, якщо його ввімкнено.' };
  }
  const word = nearby === 1 ? 'застосунок учасника' : nearby < 5 ? 'застосунки учасників' : 'застосунків учасників';
  return { state: 'near', text: `Локальна мережа: поруч ${nearby} ${word}. Зміни доходять самі, без сервера.` };
}

/** Шість цифр коду запрошення з того, що ввела людина («482 731», «482-731»), або null. */
export function pairCodeDigits(text) {
  const raw = String(text ?? '');
  if (/[^0-9\s\u00a0-]/u.test(raw)) return null;
  const digits = raw.replace(/[^0-9]/gu, '');
  return digits.length === 6 ? digits : null;
}

/**
 * Що показати запрошувачу про запрошення за кодом. Код, питання «Впустити?» і підсумок
 * приходять із Rust; тут лише слова й відлік часу.
 */
export function pairInviteView(status, nowSec) {
  const state = status?.state;
  const who = status?.memberName ? `«${status.memberName}»` : 'учасник без імені';
  const fp = status?.memberFingerprint ?? '—';
  if (state === 'waiting' && status.code) {
    const left = Math.max(0, Math.floor(Number(status.expiresAt) - Number(nowSec)) || 0);
    const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    const where = status.viaServer
      ? 'Код діє і поруч (одна локальна мережа), і через сервер EasyWAR — з іншого міста.'
      : 'Ви обоє маєте бути в одній локальній мережі.';
    return { state, code: String(status.code), cancel: true, decide: false,
      text: left > 0 ? `Чекаю нового учасника. Код діє ще ${clock}.` : 'Строк коду минає.',
      hint: `Назвіть цей код новому учасникові: він вводить його у себе в «Вступити в колектив». ${where} Коли він введе код, ви побачите його ім’я й відбиток і вирішите, чи впускати. Код одноразовий: якщо хтось введе не той код, запрошення закриється.` };
  }
  if (state === 'confirm') {
    return { state, code: null, cancel: false, decide: true,
      text: `Код увів ${who}, відбиток ${fp}. Впустити в колектив?`,
      hint: 'Переконайтеся, що це та людина, якій ви називали код: спитайте в неї ім’я й відбиток (він видно в неї у вікні «Колективи»). Ім’я учасник вказав сам. Якщо сумніваєтеся — «Відхилити».' };
  }
  if (state === 'admitting') {
    return { state, code: null, cancel: false, decide: false, text: `Впускаю ${who}…`, hint: '' };
  }
  if (state === 'joined') {
    return { state, code: null, cancel: false, decide: false,
      text: `Вступив ${who}, відбиток ${fp}.`, hint: '' };
  }
  if (state === 'failed') {
    return { state, code: null, cancel: false, decide: false,
      text: String(status.message || 'Запрошення не вдалося.'), hint: '' };
  }
  return null;
}

/** Підсумок вступу за кодом для нового учасника. */
export function pairJoinedHint(joined) {
  const name = joined?.collective?.name ?? '';
  const via = joined?.via === 'server' ? 'через сервер EasyWAR' : 'у локальній мережі';
  const tables = joined?.tablesReceived
    ? 'Таблиці колективу вже у вас.'
    : 'Таблиці колективу не прийшли разом із вступом (завеликі чи зв’язок обірвався): попросіть у запрошувача пакет оновлення.';
  return `«${name}»: ви в колективі (вступ ${via}). ${tables}`;
}

/**
 * Додаткові діапазони адрес локальної мережі з поля налаштувань: по одному в рядку або через
 * кому чи пробіл. Тут лише розбір тексту; чи діапазон придатний, вирішує Rust.
 */
export function parseLanRanges(text) {
  const seen = new Set();
  return String(text ?? '').split(/[\s,;]+/u).map(part => part.trim()).filter(part => {
    if (!part || seen.has(part)) return false;
    seen.add(part);
    return true;
  }).slice(0, 64);
}

/** Підпис до налаштування адрес: що діє зараз. */
export function lanRangesLine(ranges) {
  const builtin = Array.isArray(ranges?.builtin) ? ranges.builtin : [];
  const extra = Array.isArray(ranges?.extra) ? ranges.extra : [];
  const base = `Стандартно застосунок шукає учасників лише в приватних мережах: ${builtin.join(', ')}.`;
  return extra.length
    ? `${base} Додано вручну: ${extra.join(', ')}.`
    : `${base} Додаткових діапазонів немає.`;
}

/** Найбільше учасників, для яких дерево малює лінії до кожної картки (один ряд). */
export const ROSTER_RAIL_MAX = 4;

/**
 * «Дерево складу»: засновник угорі, решта учасників під ним, у кожного — як до нього доходять
 * зміни. `near` — застосунок учасника щойно звертався до вузла цього комп'ютера (точно поруч);
 * `relay` — не поруч, але для колективу ввімкнено сервер; `off` — ні мережі, ні сервера.
 * Чи учасник зараз у мережі через сервер, застосунок не знає і не вдає, що знає.
 */
export function rosterTree(detail, lan, relay, { lanOnly = false } = {}) {
  const members = detail?.members ?? [];
  const near = new Set(lan?.nearbyMembers ?? []);
  const relayOn = Boolean(relay?.url);
  const link = member => {
    if (member.me) return { state: 'me', text: 'Цей комп’ютер' };
    if (near.has(member.fingerprint)) return { state: 'near', text: 'Поруч у мережі' };
    // «Лише локальна мережа»: про сервер картка не говорить, навіть якщо його ввімкнено деінде.
    if (lanOnly) return { state: 'off', text: 'Не поруч' };
    if (relayOn) return { state: 'relay', text: 'Через сервер' };
    return { state: 'off', text: 'Не на зв’язку' };
  };
  const card = member => ({
    fingerprint: member.fingerprint,
    name: member.name || 'Учасник без імені',
    initials: memberInitials(member.name),
    me: Boolean(member.me),
    founder: Boolean(member.founder),
    role: memberRoleLabel(member),
    link: link(member),
  });
  const founder = members.find(member => member.founder) ?? null;
  const order = { me: 0, near: 1, relay: 2, off: 3 };
  const others = members.filter(member => member !== founder).map(card)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => order[a.item.link.state] - order[b.item.link.state] || a.index - b.index)
    .map(entry => entry.item);
  const nearby = Number(lan?.nearby) || 0;
  const lanText = !lan?.active ? 'локальна мережа — після пароля профілю'
    : nearby > 0 ? `локальна мережа, поруч: ${nearby}` : 'локальна мережа, поруч нікого';
  const relayText = !relayOn ? 'сервер вимкнено' : relay.builtin ? 'сервер EasyWAR' : 'власний сервер';
  return {
    founder: founder ? card(founder) : null,
    members: others,
    rail: others.length > 0 && others.length <= ROSTER_RAIL_MAX,
    strip: lanOnly ? [
      { label: 'Обмін', value: lanText },
      { label: 'У черзі на відправку', value: String(Number(detail?.outbox) || 0) },
    ] : [
      { label: 'Обмін', value: `${lanText}; ${relayText}` },
      { label: 'Останній обмін через сервер', value: relayOn ? relayTime(relay.lastSyncAt) ?? 'ще не було' : '—' },
      { label: 'У черзі на відправку', value: String(Number(detail?.outbox) || 0) },
    ],
  };
}

/** Транспорт «Доповісти»: `relay`, коли ретранслятор увімкнено (рішення все одно за Rust). */
export function relayTransport(status) {
  return status?.url ? 'relay' : 'lan';
}
// --- Дані EasyFLY (2а): згода учасника й одержувачі засновника ------------------------------

/**
 * Модель розділу «Дані EasyFLY» за станом із Rust (`collective_share_state`) і складом.
 * mode: 'ask' (питання ще не ставили) | 'on' (згода чинна, пароль цього входу в пам'яті Rust) |
 * 'locked' (згода є, після входу треба пароль) | 'off' (учасник відмовився).
 */
export function shareView(state, members, collectiveName = '') {
  if (!state) return null;
  const list = Array.isArray(members) ? members : [];
  const name = fp => list.find(member => member.fingerprint === fp)?.name || fp;
  let mode = 'off';
  if (!state.asked) mode = 'ask';
  else if (state.granted) mode = state.unlocked ? 'on' : 'locked';
  const status = {
    ask: `Ділитися з колективом «${collectiveName}» даними EasyFLY (ВЛК/ПМО, перевірки, наліт)?`,
    on: 'Ви ділитеся: зміни EasyFLY ідуть самі командиру й позначеним ним одержувачам.',
    locked: 'Згода є, але після входу в профіль потрібен пароль — інакше зміни чекатимуть.',
    off: 'Ви не ділитеся даними EasyFLY з цим колективом.',
  }[mode];
  const mine = new Set(list.filter(member => member.me).map(member => member.fingerprint));
  const recipients = (state.recipients || []).filter(fp => !mine.has(fp)).map(name);
  const notes = [];
  if (mode === 'ask' || state.granted) {
    // 2в: засновник іншого колективу (командир ескадрильї) пересилає сюди зміни своїх пілотів.
    notes.push('Якщо ви засновник іншого колективу, зміни його пілотів і змінені клітинки таблиць вашої теки теж підуть сюди (з позначкою «через вас»), поки відкрита вкладка «Таблиці».');
  }
  if (state.granted && !state.founder && !state.tableReady) {
    notes.push('Командир ще не підключив EasyFLY у цьому колективі — зміни підуть, щойно підключить.');
  }
  if (state.granted && recipients.length) notes.push(`Отримують: ${recipients.join(', ')}.`);
  // Засновник позначає одержувачів серед інших учасників; сам отримує завжди.
  const candidates = state.founder
    ? list.filter(member => !member.me).map(member => ({
      fingerprint: member.fingerprint,
      name: member.name || 'Учасник без імені',
      checked: (state.recipients || []).includes(member.fingerprint),
    }))
    : [];
  return { mode, status, notes, founder: Boolean(state.founder), candidates };
}

// --- Ролі колективу, 6-значний код запрошення та колективне файлове середовище -------------

export {
  ROLES,
  ROLE_KEYS,
  ASSIGNABLE_ROLE_OPTIONS,
  ALL_ROLE_OPTIONS,
  FILE_KINDS,
  FILE_KIND_OPTIONS,
  AUDIT_ACTIONS,
  normalizeRole,
  roleLabel,
  rolePermissions,
  canAssignRole,
  formatInviteCode,
  parseInviteCode,
  generateInviteCode,
  createCollectiveWorkspace,
  issueInviteCode,
  redeemInviteCode,
  assignMemberRole,
  removeWorkspaceMember,
  saveWorkspaceFile,
  deleteWorkspaceFile,
  mergeWorkspaceStates,
  formatAuditLine,
} from './collective-workspace-core.js';

/** Підпис учасника з його роллю (Керівник / Молодший керівник / Користувач). */
export function memberRoleLabel(member) {
  if (member?.founder || member?.role === 'leader' || member?.role === 'owner') return 'Керівник';
  if (member?.role === 'junior_leader' || member?.role === 'admin') return 'Молодший керівник';
  return 'Користувач';
}

