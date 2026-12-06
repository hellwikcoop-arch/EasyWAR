// EasyFLY → «Таблиці» одержувача (частина 2б): зіставлення людей і граф, план батчів, журнал.
// Лише синтетичні ПІБ і значення.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPLIED_KEY, CELL_BASELINE_KEY, MAX_CELL_CHANGES, RESULT_AMBIGUOUS, RESULT_LOCKED, RESULT_NO_COLUMN, RESULT_NO_PERSON, RESULT_OTHER_SENDER, RESULT_READ_ONLY, RESULT_WRITTEN,
  advanceCellBaseline, cellLabel, cellsForInbox, collectiveText, formatTotal, mergeApplied, patchMedicalCell, planEasyflyWrites, sameName, selfUpdateMark, spansApplied, statusText, tableCellChanges, updateTargets,
} from '../src/workspace/tables-easyfly-core.js';

const fields = [
  { id: 'name', label: 'ПІБ', key: true },
  { id: 'rank', label: 'Військове звання' },
  { id: 'med', label: 'ЛЛК' },
  { id: 'total', label: 'Загальний наліт' },
];

function book(fileName, records, { writable = true, sheet = 'Склад', columns = fields } = {}) {
  return {
    file: { name: fileName, writable, format: 'xlsx' },
    views: [{
      fileName, writable, digest: `digest-${fileName}`,
      layout: { sheet, kind: 'roster', fingerprint: `fp-${fileName}`, fields: columns, records },
    }],
  };
}

const update = (who, what, after, at, extra = {}) => ({
  id: `a:${at}:${what}`, collective: 'c1', collectiveName: 'Тестова ланка', author: 'a',
  who, rank: 'капітан', what, before: '', after, when: String(at), at, ...extra,
});

const now = new Date(2026, 11, 6, 10, 15);

test('графи: лише ВЛК (медогляд) і загальний наліт', () => {
  assert.equal(updateTargets('ВЛК: пройдено'), 'medical');
  assert.equal(updateTargets('Наліт загальний'), 'total');
  for (const what of ['ПМО: пройдено', 'Стаття 205: строк', 'ОВП: строк', 'Наліт за 2026 рік', 'ВЛК: строк']) {
    assert.equal(updateTargets(what), null, what);
  }
});

test('медогляд: міняється лише дата, текст лишається', () => {
  assert.equal(patchMedicalCell('амбул. 06.01.26', '03.12.2026'), 'амбул. 03.12.2026');
  assert.equal(patchMedicalCell('18.12.2025', '03.12.2026'), '03.12.2026');
  assert.equal(patchMedicalCell('', '03.12.2026'), '03.12.2026');
});

test('наліт: формат клітинки зберігається', () => {
  assert.equal(formatTotal('384:50', '390:05'), '390:05');
  assert.equal(formatTotal('', '390:05'), '390:05');
  assert.equal(formatTotal('', '390:06', ['', '1234,5']), '390,1', 'порожня клітинка — як сусіди в графі');
  assert.equal(formatTotal('', '390:05', ['12:30']), '390:05');
  assert.equal(formatTotal('', '390:05', ['—', 'н/д', '12:30', '14:00']), '390:05', 'заглушки не рахуються');
  assert.equal(formatTotal('', '390:06', ['—', '12,5', '13,0', '14:00']), '390,1', 'найчастіший вигляд');
  assert.equal(formatTotal('384,8', '390:06'), '390,1');
  assert.equal(formatTotal('384.8', '390:06'), '390.1');
  assert.equal(formatTotal('385', '390:00'), '390');
});

test('ініціали сумісні з повним ПІБ, різні імена — ні', () => {
  assert.ok(sameName('ТЕСТЕНКО І.П.', 'Тестенко Іван Петрович'));
  assert.ok(!sameName('Тестенко Іван Петрович', 'Тестенко Ігор Павлович'));
});

test('план: запис у кожну форму, де є людина й графа, з expectedDigest і журналом', () => {
  const books = [
    book('Льотний склад.xlsx', [
      { key: 'Тестенко Іван Петрович', row: 7, values: { med: 'амбул. 06.01.26', total: '384:50' } },
      { key: 'вакант', row: 9, vacant: true, values: {} },
    ]),
    book('Наліт.xlsx', [{ key: 'ТЕСТЕНКО І.П.', row: 4, values: { total: '384,8' } }],
      { columns: fields.filter(field => field.id !== 'med') }),
  ];
  const plan = planEasyflyWrites([
    update('Тестенко Іван Петрович', 'ВЛК: пройдено', '03.12.2026', 100),
    update('Тестенко Іван Петрович', 'Наліт загальний', '390:05', 100),
    update('Тестенко Іван Петрович', 'ПМО: пройдено', '01.06.2026', 100),
  ], books, {}, { now });
  assert.equal(plan.writes.length, 2);
  const roster = plan.writes.find(write => write.fileName === 'Льотний склад.xlsx');
  assert.equal(roster.request.expectedDigest, 'digest-Льотний склад.xlsx');
  assert.equal(roster.request.expectedFingerprint, 'fp-Льотний склад.xlsx');
  assert.deepEqual(roster.request.batch, [{
    row: 7, recordKey: 'Тестенко Іван Петрович',
    changes: [{ fieldId: 'med', value: 'амбул. 03.12.2026' }, { fieldId: 'total', value: '390:05' }],
  }]);
  const flights = plan.writes.find(write => write.fileName === 'Наліт.xlsx');
  assert.deepEqual(flights.request.batch[0].changes, [{ fieldId: 'total', value: '390,1' }]);
  assert.equal(roster.journal[0].before, 'амбул. 06.01.26');
  assert.equal(roster.journal[0].result, RESULT_WRITTEN);
  assert.equal(roster.journal[0].date, '06.12.2026 10:15');
  assert.equal(roster.journal[0].collective, 'Тестова ланка');
  assert.deepEqual(plan.journal.map(row => [row.what, row.result]), [['ПМО: пройдено', RESULT_NO_COLUMN]]);
  assert.ok(roster.applied.people['тестенко і п'] === 100);
});

test('немає людини, кілька збігів, файл лише для перегляду — у журнал, без запису', () => {
  const books = [
    book('А.xlsx', [{ key: 'Пробний Олег Олегович', row: 3, values: { med: '01.01.2026' } }]),
    book('Б.xlsx', [{ key: 'Пробний Остап Олексійович', row: 5, values: { med: '02.02.2026' } }]),
    book('В.xlsx', [{ key: 'Зразковий Андрій Андрійович', row: 2, values: { med: '01.01.2026' } }], { writable: false }),
  ];
  const plan = planEasyflyWrites([
    update('Пробний О.О.', 'ВЛК: пройдено', '03.12.2026', 10),
    update('Невідомий Петро Петрович', 'ВЛК: пройдено', '03.12.2026', 11),
    update('Зразковий Андрій Андрійович', 'ВЛК: пройдено', '03.12.2026', 12),
  ], books, {}, { now });
  assert.deepEqual(plan.writes, []);
  assert.deepEqual(plan.journal.map(row => row.result), [RESULT_AMBIGUOUS, RESULT_NO_PERSON, RESULT_READ_ONLY]);
  assert.equal(plan.journal[2].file, 'В.xlsx');
  // «Лише для перегляду» закрито; людини немає чи кілька збігів — у журнал один раз, але спроба
  // повториться, щойно зам виправить таблицю.
  assert.equal(Object.keys(plan.applied.pairs).length, 1);
  assert.equal(Object.keys(plan.applied.noted).length, 2);
  const again = planEasyflyWrites([
    update('Невідомий Петро Петрович', 'ВЛК: пройдено', '03.12.2026', 11),
  ], books, mergeApplied({}, plan.applied), { now });
  assert.deepEqual(again.journal, [], 'той самий рядок журналу не повторюється');
  const added = [...books, book('Г.xlsx', [{ key: 'Невідомий Петро Петрович', row: 4, values: { med: '01.01.2026' } }])];
  const later = planEasyflyWrites([
    update('Невідомий Петро Петрович', 'ВЛК: пройдено', '03.12.2026', 11),
  ], added, mergeApplied({}, plan.applied), { now });
  assert.equal(later.writes.length, 1, 'зам додав людину — зміна вноситься');
  assert.equal(later.writes[0].request.batch[0].changes[0].value, '03.12.2026');
});

test('рев\'ю: людина — за повним ПІБ, не лише за ключем (той самий ключ — інша людина)', () => {
  const books = [
    book('А.xlsx', [{ key: 'Пробний Олег Олегович', row: 3, values: { med: '01.01.2026' } }]),
    book('Б.xlsx', [{ key: 'Пробний Остап Олексійович', row: 5, values: { med: '02.02.2026' } }]),
  ];
  const plan = planEasyflyWrites([update('Пробний Остап Олексійович', 'ВЛК: пройдено', '03.12.2026', 10)], books, {}, { now });
  assert.deepEqual(plan.writes.map(write => [write.fileName, write.request.batch[0].row]), [['Б.xlsx', 5]]);
  // Людина з тим самим ключем, але інше ім'я — «людини немає», не запис у чужий рядок.
  const other = planEasyflyWrites([update('Пробний Олексій Остапович', 'ВЛК: пройдено', '03.12.2026', 11)], books, {}, { now });
  assert.deepEqual(other.writes, []);
  assert.equal(other.journal[0].result, RESULT_NO_PERSON);
});

test('рев\'ю: дані про людину — лише від першого відправника', () => {
  const books = [book('Склад.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { med: '06.01.2026' } }])];
  const first = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '01.12.2026', 50, { origin: 'PILOTPILOT' })], books, {}, { now });
  const applied = mergeApplied({}, first.writes[0].applied);
  assert.equal(applied.owners['тестенко і п'], 'PILOTPILOT');
  const forged = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '05.12.2026', 60, { origin: 'MALLORYMAL' })], books, applied, { now });
  assert.deepEqual(forged.writes, []);
  assert.equal(forged.journal[0].result, RESULT_OTHER_SENDER);
  const genuine = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '05.12.2026', 60, { origin: 'PILOTPILOT' })], books, applied, { now });
  assert.equal(genuine.writes.length, 1);
});

test('рев\'ю: час із майбутнього не блокує наступних справжніх змін', () => {
  const books = [book('Склад.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { med: '06.01.2026' } }])];
  const nowS = Math.floor(now.getTime() / 1000);
  const future = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '01.12.2026', nowS + 10 * 365 * 86400)], books, {}, { now });
  const applied = mergeApplied({}, future.writes[0].applied);
  assert.ok(applied.pairs['тестенко і п|влк: пройдено'] <= nowS + 300);
  const later = new Date(now.getTime() + 3600_000);
  const next = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '03.12.2026', nowS + 3600)], books, applied, { now: later });
  assert.equal(next.writes.length, 1);
});

test('рев\'ю: графа з формулою не потрапляє в батч; два аркуші одного файла — по черзі', () => {
  const locked = fields.map(field => (field.id === 'med' ? { ...field, editable: false } : field));
  const plan = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '03.12.2026', 10)],
    [book('Склад.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { med: '06.01.2026' } }], { columns: locked })], {}, { now });
  assert.deepEqual(plan.writes, []);
  assert.equal(plan.journal[0].result, RESULT_LOCKED);
  const twoSheets = {
    file: { name: 'Книга.xlsx', writable: true, format: 'xlsx' },
    views: ['Аркуш1', 'Аркуш2'].map((sheet, index) => ({
      fileName: 'Книга.xlsx', writable: true, digest: 'digest-книга',
      layout: { sheet, kind: 'roster', fingerprint: `fp-${sheet}`, fields, records: [{ key: 'Тестенко Іван Петрович', row: 3 + index, values: { med: '06.01.2026' } }] },
    })),
  };
  const both = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '03.12.2026', 10)], [twoSheets], {}, { now });
  assert.equal(both.writes.length, 1, 'другий аркуш — наступного разу, з новим відбитком файла');
  assert.deepEqual(both.writes[0].applied.pairs, {});
  assert.equal(both.spans.length, 1);
  assert.equal(both.spans[0].deferred, true);
  assert.deepEqual(spansApplied(both.spans, [both.writes[0].id]).pairs, {}, 'відкладене не позначається внесеним');
});

test('рев\'ю: книга не прочитана — «людини немає» не запам\'ятовується', () => {
  const books = [book('Склад.xlsx', []), { file: { name: 'Зіпсований.xlsx', writable: true }, views: [], error: 'Помилка читання' }];
  const plan = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '03.12.2026', 10)], books, {}, { now });
  assert.deepEqual(plan.journal, []);
  assert.deepEqual(plan.applied.pairs, {});
});

test('пізніший рядок перемагає, повтор і старіший не пишуться', () => {
  const books = [book('Склад.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { med: '06.01.2026' } }])];
  const updates = [
    update('Тестенко Іван Петрович', 'ВЛК: пройдено', '01.12.2026', 50),
    update('Тестенко Іван Петрович', 'ВЛК: пройдено', '03.12.2026', 60),
  ];
  const first = planEasyflyWrites(updates, books, {}, { now });
  assert.equal(first.writes[0].request.batch[0].changes[0].value, '03.12.2026');
  const applied = mergeApplied({}, first.writes[0].applied);
  assert.deepEqual(planEasyflyWrites(updates, books, applied, { now }), { writes: [], journal: [], applied: { pairs: {}, people: {}, noted: {}, owners: {} }, spans: [] });
  assert.equal(APPLIED_KEY, 'tables.easyfly.applied');
});

test('значення вже в таблиці — нічого не пишемо й не повторюємо', () => {
  const books = [book('Склад.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { med: '03.12.2026' } }])];
  const plan = planEasyflyWrites([update('Тестенко Іван Петрович', 'ВЛК: пройдено', '03.12.2026', 70)], books, {}, { now });
  assert.deepEqual(plan.writes, []);
  assert.deepEqual(plan.journal, []);
  assert.equal(plan.applied.pairs['тестенко і п|влк: пройдено'], 70);
});

test('рядок стану і помітка на картці', () => {
  assert.match(statusText({ code: 'needs-password' }), /Колективах.*Дані EasyFLY/);
  assert.equal(statusText({ code: 'none' }), '');
  assert.equal(statusText({ code: 'ok', written: 2, skipped: 1, at: new Date(2026, 11, 6, 9, 5) }), 'Оновлення EasyFLY: внесено 2, не внесено 1 · 09:05');
  const at = Math.floor(new Date(2026, 11, 6, 12).getTime() / 1000);
  assert.equal(selfUpdateMark({ people: { 'тестенко і п': at } }, 'тестенко і п'), 'Оновлює дані сама · 06.12.2026');
  assert.equal(selfUpdateMark({}, 'тестенко і п'), '');
});

test('вкладка «Таблиці»: опитує лише видима, пише файл → журнал → позначку в профіль', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/workspace/tables.js', import.meta.url), 'utf8');
  assert.match(source, /root\.isConnected && !root\.closest\('\[hidden\]'\) && !document\.hidden/);
  assert.match(source, /setInterval\([\s\S]*?POLL_MS\)/);
  const poll = source.slice(source.indexOf('async function pollEasyfly('), source.indexOf('function startEasyfly('));
  const order = ['tableCellChanges(books', 'api.shareInbox(true, cellsForInbox(', 'api.write(folderId', 'api.journalAppend(folderId', 'profile.write(APPLIED_KEY', 'profile.write(CELL_BASELINE_KEY'];
  const positions = order.map(item => poll.indexOf(item));
  assert.ok(positions.every(position => position > 0), positions.join(','));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  // Збій запису одного файла не зупиняє інші й не позначає їх внесеними.
  assert.match(poll, /catch \{\n\s+failed \+= 1;/);
});

test('2в: переслане з бригади — у журналі ланцюжок, рахунок пересланого в рядку стану', () => {
  assert.equal(collectiveText({ collectiveName: 'Синтетична бригада', chain: 'Ескадрилья 1 (Тестенко)' }),
    'Синтетична бригада — через Ескадрилья 1 (Тестенко)');
  assert.equal(collectiveText({ collectiveName: 'Тестова ланка', chain: '' }), 'Тестова ланка');
  const books = [book('Склад.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { med: '06.01.2026' } }])];
  const plan = planEasyflyWrites([
    update('Тестенко Іван Петрович', 'ВЛК: пройдено', '03.12.2026', 80, { collectiveName: 'Бригада', chain: 'Ланка (Комеск)' }),
  ], books, {}, { now });
  assert.equal(plan.writes[0].journal[0].collective, 'Бригада — через Ланка (Комеск)');
  assert.equal(statusText({ code: 'ok', written: 1, skipped: 0, forwarded: 3, at: new Date(2026, 11, 6, 9, 5) }),
    'Оновлення EasyFLY: внесено 1, не внесено 0, переслано вгору 3 · 09:05');
});

test('2в, зміни клітинок: перший раз лише знімок, далі — змінені графи людини', () => {
  const columns = [...fields, { id: 'pos', label: 'Посада' }];
  const books = values => [book('Склад.xlsx', [
    { key: 'Тестенко Іван Петрович', row: 7, values: { rank: 'капітан', med: '06.01.2026', pos: values.pos, total: '10:00' } },
    { key: 'вакант', row: 9, vacant: true, values: { pos: 'х' } },
  ], { columns })];
  const first = tableCellChanges(books({ pos: 'льотчик' }), undefined);
  assert.deepEqual(first.changes, []);
  assert.equal(first.next['Склад.xlsx|Склад|тестенко і п|посада'], 'льотчик');
  assert.ok(!Object.keys(first.next).some(key => key.endsWith('|піб')), 'ключова графа не знімається');
  const second = tableCellChanges(books({ pos: 'командир екіпажу' }), first.next);
  assert.deepEqual(second.changes, [{
    key: 'Склад.xlsx|Склад|тестенко і п|посада', person: 'тестенко і п', who: 'Тестенко Іван Петрович', rank: 'капітан',
    label: 'Посада', before: 'льотчик', after: 'командир екіпажу',
  }]);
  assert.deepEqual(cellsForInbox(second.changes), [{
    person: 'тестенко і п', who: 'Тестенко Іван Петрович', rank: 'капітан', label: 'Посада', before: 'льотчик', after: 'командир екіпажу',
  }]);
  // Очищена клітинка не шлеться; нова графа лише запам'ятовується.
  assert.deepEqual(tableCellChanges(books({ pos: '' }), first.next).changes, []);
  // Не прийнято (taken 0) — стара клітинка лишається в знімку й піде наступного разу.
  assert.equal(advanceCellBaseline(first.next, second.next, second.changes, 0)['Склад.xlsx|Склад|тестенко і п|посада'], 'льотчик');
  assert.equal(advanceCellBaseline(first.next, second.next, second.changes, 1)['Склад.xlsx|Склад|тестенко і п|посада'], 'командир екіпажу');
  assert.equal(MAX_CELL_CHANGES, 200);
  assert.equal(CELL_BASELINE_KEY, 'tables.easyfly.cell-baseline');
});

test('2в, зміни клітинок у бригаді: графа з тією ж назвою, значення як є, у знімок теки', () => {
  assert.equal(cellLabel('Графа:  Посада '), 'посада');
  assert.equal(cellLabel('ВЛК: пройдено'), '');
  const columns = [...fields, { id: 'pos', label: 'посада' }];
  const books = [book('Бригада.xlsx', [{ key: 'ТЕСТЕНКО І.П.', row: 5, values: { pos: 'льотчик' } }], { columns })];
  const plan = planEasyflyWrites([
    update('Тестенко Іван Петрович', 'Графа: Посада', 'командир екіпажу', 90, { collectiveName: 'Бригада', chain: 'Ланка (Комеск)' }),
    update('Тестенко Іван Петрович', 'Графа: Позивний', 'Сокіл', 91),
  ], books, {}, { now });
  assert.equal(plan.writes.length, 1);
  assert.deepEqual(plan.writes[0].request.batch, [{ row: 5, recordKey: 'ТЕСТЕНКО І.П.', changes: [{ fieldId: 'pos', value: 'командир екіпажу' }] }]);
  assert.equal(plan.writes[0].journal[0].collective, 'Бригада — через Ланка (Комеск)');
  assert.deepEqual(plan.writes[0].cells, { 'Бригада.xlsx|Склад|тестенко і п|посада': 'командир екіпажу' });
  assert.deepEqual(plan.writes[0].applied.people, {}, 'зміна клітинки не робить позначки «оновлює дані сама»');
  assert.equal(plan.journal[0].result, RESULT_NO_COLUMN);
  // Прямий рядок «Графа: …» без ланцюжка (будь-який учасник) у графу не пишеться.
  const direct = planEasyflyWrites([update('Тестенко Іван Петрович', 'Графа: Посада', 'хтось', 92)], books, {}, { now });
  assert.deepEqual(direct.writes, []);
  assert.equal(direct.journal[0].result, RESULT_NO_COLUMN);
});

test('рев\'ю: знімок клітинок — по файлах; новий файл з тією ж людиною не дає «змін»', () => {
  const columns = [...fields, { id: 'pos', label: 'Посада' }];
  const b = book('Б.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { pos: 'пілот' } }], { columns });
  const a = book('А.xlsx', [{ key: 'Тестенко Іван Петрович', row: 2, values: { pos: 'штурман' } }], { columns });
  const base = tableCellChanges([b], undefined).next;
  assert.deepEqual(tableCellChanges([a, b], base).changes, []);
  // Те, що внесено в другий файл, у знімку саме цього файла; перший файл не «повертає» старе.
  const plan = planEasyflyWrites([update('Тестенко Іван Петрович', 'Графа: Посада', 'командир', 10, { chain: 'Ескадрилья' })],
    [book('А.xlsx', [{ key: 'Тестенко Іван Петрович', row: 2, values: { pos: 'штурман' } }], { columns, writable: false }), b], {}, { now });
  const after = { ...tableCellChanges([a, b], base).next, ...plan.writes[0].cells };
  const bAfter = book('Б.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { pos: 'командир' } }], { columns });
  assert.deepEqual(tableCellChanges([a, bAfter], after).changes, []);
});
