// EasyFLY → «Таблиці» одержувача (частина 2б): зіставлення людей і граф, план батчів, журнал.
// Лише синтетичні ПІБ і значення.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPLIED_KEY, CELL_BASELINE_KEY, MAX_CELL_CHANGES, RESULT_AMBIGUOUS, RESULT_LOCKED, RESULT_NO_COLUMN, RESULT_NO_PERSON, RESULT_OTHER_SENDER, RESULT_READ_ONLY, RESULT_WRITTEN,
  BASELINE_FORMAT, cellLabel, cellsForInbox, collectiveText, formatTotal, mergeApplied, mergeBaselineCells, patchMedicalCell, planEasyflyWrites, readerRevisionOf, sameName, selfUpdateMark,
  spansApplied, statusText, tableCellChanges, tableCellSnapshot, tableSpanSnapshot, unsentCells, updateTargets,
} from '../src/workspace/tables-easyfly-core.js';
import { EASYFLY_FILES as FILES, EASYFLY_SHEET as SHEET, easyflyCases } from './fixtures/easybase-easyfly-books.mjs';
import { cargoAvailable, readBooks } from './helpers/easybase-reader.mjs';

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
  assert.equal(first.rebased, true, 'без знімка лише запам\'ятовуємо');
  assert.equal(first.next.cells['Склад.xlsx|Склад|тестенко і п|посада'], 'льотчик');
  assert.ok(!Object.keys(first.next.cells).some(key => key.endsWith('|піб')), 'ключова графа не знімається');
  const second = tableCellChanges(books({ pos: 'командир екіпажу' }), first.next);
  assert.equal(second.rebased, false);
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
  const cellKey = 'Склад.xlsx|Склад|тестенко і п|посада';
  assert.equal(mergeBaselineCells(second.next, unsentCells(second.changes, 0)).cells[cellKey], 'льотчик');
  assert.equal(mergeBaselineCells(second.next, unsentCells(second.changes, 1)).cells[cellKey], 'командир екіпажу');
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
  const after = mergeBaselineCells(tableCellChanges([a, b], base).next, plan.writes[0].cells);
  const bAfter = book('Б.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, values: { pos: 'командир' } }], { columns });
  assert.deepEqual(tableCellChanges([a, bAfter], after).changes, []);
});


/* ===================================================================================================
 * Блокер B1: виправлення читача (ревізія 2: рядки «N/M», приховані значення під об'єднаннями) не має
 * ні надсилати зміни клітинок, яких не було, ні зсувати наявні цілі запису. Кожен тест — пара «до/після»:
 * форма «до» написана вручну так, як її видавав читач ревізії 1 (запис, зведений до одного рядка
 * фантомом під об'єднанням; рядка «N/M» немає), форма «після» взята зі справжнього читача Rust через
 * приклад excel_form_contract_runner (tests/helpers/easybase-reader.mjs) на вигаданих книгах
 * (tests/fixtures/easybase-easyfly-books.mjs). Контроль у кожному тесті: той самий перехід, пройдений
 * плоским порівнянням до формату 2, дає хибні зміни; отже тест справді залежить від захисту.
 * =================================================================================================== */

const FILE = 'Склад.xlsx';

// Один запуск Rust на весь файл: усі книги набору читаються разом, результат запам'ятовано.
let loaded = null;
async function load(t) {
  if (!cargoAvailable()) {
    t.skip('cargo toolchain not installed in this environment');
    return null;
  }
  loaded ??= easyflyCases().then(cases => readBooks(cases));
  return loaded;
}

// Книги теки у формі loadDashboardBooks з виходу читача; ім'я файла можна замінити (знімок — по іменах).
function booksFrom(output, source, as = FILE) {
  const file = output.files.find(item => item.name === source);
  assert.ok(file, source);
  return [{
    file: { ...file, name: as },
    summary: output.books.find(item => item.fileName === source),
    views: output.views.filter(view => view.fileName === source).map(view => ({ ...view, fileName: as })),
  }];
}

const recordAt = (books, row) => books[0].views[0].layout.records.find(record => record.row === row);

// Читач ревізії 1: без readerRevision, записи написано вручну; графи й решта — ті самі (їх ревізія 2 не міняла).
function legacyBooks(books, records) {
  const view = books[0].views[0];
  const { readerRevision, ...layout } = view.layout;
  return [{ ...books[0], views: [{ ...view, layout: { ...layout, records } }] }];
}

// Плоский знімок: ключ → значення, як його зберігав формат 1.
const flatSnapshot = books => Object.fromEntries(Object.entries(tableCellSnapshot(books)).map(([key, cell]) => [key, cell.value]));

// Контроль: порівняння без захисту, яким було tableCellChanges до формату 2 (плоский знімок, будь-яке
// відоме значення, що змінилося на непорожнє, — зміна).
function naiveChanges(beforeBooks, afterBooks) {
  const known = flatSnapshot(beforeBooks);
  return Object.entries(tableCellSnapshot(afterBooks))
    .filter(([key, cell]) => key in known && cell.value && known[key] !== cell.value)
    .map(([key, cell]) => ({ key, before: known[key], after: cell.value }));
}

const cellKeyOf = (person, label) => `${FILE}|${SHEET}|${person}|${label}`;

function withRecordValue(books, row, fieldId, value) {
  const copy = structuredClone(books);
  recordAt(copy, row).values[fieldId] = value;
  return copy;
}

test('B1: читач ревізії 1 і 2 розрізняються за readerRevision; макет без неї — ревізія 1', async (t) => {
  const output = await load(t);
  if (!output) return;
  assert.equal(BASELINE_FORMAT, 2);
  assert.equal(readerRevisionOf(undefined), 1);
  assert.equal(readerRevisionOf([]), 1, 'жодного макета — 1');
  assert.equal(readerRevisionOf([{ file: { name: 'Двійка.docx' }, views: [] }]), 1);
  assert.equal(readerRevisionOf([book('Склад.xlsx', [{ key: 'Тестенко Іван Іванович', row: 4, values: {} }])]), 1, 'ручна форма без ревізії');
  const after = booksFrom(output, FILES.hiddenSplit);
  assert.equal(readerRevisionOf(after), 2, 'справжній читач');
  assert.equal(readerRevisionOf(legacyBooks(after, after[0].views[0].layout.records)), 1);
  // Різні ревізії в одній теці: береться найнижча, тож змішаний стан ніколи не збігається з чистою ревізією 2.
  const mixed = [...after, book('Інший.xlsx', [])];
  assert.equal(readerRevisionOf(mixed), 1);
  const stamped = structuredClone(after);
  stamped[0].views[0].layout.readerRevision = 3;
  assert.equal(readerRevisionOf(stamped), 3);
  assert.equal(readerRevisionOf([...stamped, ...after]), 2);
  const broken = structuredClone(after);
  broken[0].views[0].layout.readerRevision = 'два';
  assert.equal(readerRevisionOf(broken), 1, 'нечислова ревізія — як відсутня');
});

test('B1 (а): запис, розрізаний прихованим злиттям, після оновлення читача лише запам\'ятовується', async (t) => {
  const output = await load(t);
  if (!output) return;
  const after = booksFrom(output, FILES.hiddenSplit);
  const second = recordAt(after, 6);
  // Ревізія 2: «Умовний» на двох рядках, друга пара рядків має значення, фантомного запису в рядку 7 немає.
  assert.equal(second.rows, 2);
  assert.equal(second.values['H+1'], 'Тип-2 – 4');
  assert.equal(recordAt(after, 7), undefined);
  assert.match(after[0].views[0].layout.notes.join('\n'), /приховані значення \(2\)/);
  // Ревізія 1 (вручну): фантом у рядку 7 звів запис до одного рядка, друге значення опинилось у фантома.
  const { 'H+1': secondRow, ...firstRowValues } = second.values;
  const before = legacyBooks(after, [
    recordAt(after, 4),
    { ...structuredClone(second), rows: 1, values: firstRowValues },
    { row: 7, rows: 1, key: 'Залишковий З.З.', section: [], vacant: false, values: { A: '7', D: 'Залишковий З.З.', H: secondRow } },
    recordAt(after, 8),
  ]);
  assert.equal(readerRevisionOf(before), 1);
  const baselineBefore = tableCellChanges(before, undefined).next;
  assert.equal(baselineBefore.rev, 1);
  assert.equal(baselineBefore.cells[cellKeyOf('умовний у у', 'наліт по типах (2-й рядок)')], '', 'раніше «2-й рядок» порожній');

  // Контроль: плоске порівняння «до формату 2» надіслало б бригаді зміну, якої не було.
  assert.deepEqual(naiveChanges(before, after), [{ key: cellKeyOf('умовний у у', 'наліт по типах (2-й рядок)'), before: '', after: 'Тип-2 – 4' }]);

  const first = tableCellChanges(after, baselineBefore);
  assert.deepEqual(first.changes, []);
  assert.equal(first.rebased, true);
  assert.deepEqual(cellsForInbox(first.changes), []);
  assert.equal(first.next.format, 2);
  assert.equal(first.next.rev, 2);
  assert.equal(first.next.cells[cellKeyOf('умовний у у', 'наліт по типах (2-й рядок)')], 'Тип-2 – 4', 'нове читання запам\'ятано');
  assert.equal(first.next.spans[`${FILE}|${SHEET}|умовний у у`], '2×1');
  assert.equal(baselineBefore.spans[`${FILE}|${SHEET}|умовний у у`], '1×1');
  // Далі все працює як звичайно: без змін — тиша, справжня зміна — іде.
  const again = tableCellChanges(after, first.next);
  assert.deepEqual([again.changes, again.rebased], [[], false]);
  const real = tableCellChanges(withRecordValue(after, 8, 'G', '50:00'), first.next);
  assert.deepEqual(real.changes.map(change => [change.key, change.before, change.after]), [[cellKeyOf('вигаданий в в', 'загальний наліт'), '45:00', '50:00']]);
});

test('B1 (б): рядок «N/M» людини, яка вже має рядок, не дає змін; перший запис людини міняється мовчки', async (t) => {
  const output = await load(t);
  if (!output) return;
  const after = booksFrom(output, FILES.nmRecovered);
  assert.deepEqual(after[0].views[0].layout.records.map(record => record.row), [4, 6, 8, 10], 'рядок «17/15» прочитано');
  // Ревізія 1 (вручну): рядка 6 немає, єдиний запис «Умовної» — рядок 10.
  const before = legacyBooks(after, [recordAt(after, 4), recordAt(after, 8), recordAt(after, 10)]);
  const baselineBefore = tableCellChanges(before, undefined).next;
  assert.equal(baselineBefore.cells[cellKeyOf('умовна о о', 'посада')], 'Пом. ком.');

  // Контроль: без захисту першим записом стає рядок 6, і кожна графа, що відрізняється, — «зміна».
  const naive = naiveChanges(before, after);
  assert.ok(naive.length >= 5, `хибних змін без захисту: ${naive.length}`);
  assert.ok(naive.some(change => change.key === cellKeyOf('умовна о о', 'посада') && change.before === 'Пом. ком.' && change.after === 'Штурман'));
  assert.ok(naive.some(change => change.key === cellKeyOf('умовна о о', 'загальний наліт') && change.after === '210:00'));

  const first = tableCellChanges(after, baselineBefore);
  assert.deepEqual([first.changes, first.rebased], [[], true]);
  assert.equal(first.next.spans[`${FILE}|${SHEET}|умовна о о`], '2×2', 'два записи, перший на двох рядках');
  assert.equal(baselineBefore.spans[`${FILE}|${SHEET}|умовна о о`], '2×1');

  // Те саме в межах однієї ревізії: користувач дописав рядок «N/M» у файл, який EasyFLY уже знає.
  const sameRevisionBefore = structuredClone(after);
  sameRevisionBefore[0].views[0].layout.records = [recordAt(after, 4), recordAt(after, 8), recordAt(after, 10)];
  assert.equal(readerRevisionOf(sameRevisionBefore), 2);
  const known = tableCellChanges(sameRevisionBefore, undefined).next;
  const typed = tableCellChanges(after, known);
  assert.deepEqual([typed.changes, typed.rebased], [[], false], 'новий перший запис людини — не зміна');
  assert.equal(typed.next.cells[cellKeyOf('умовна о о', 'посада')], 'Штурман');
  assert.ok(naiveChanges(sameRevisionBefore, after).length >= 5, 'контроль: без підпису розмаху це були б зміни');
  // Справжня зміна клітинки іншої людини в тому ж опитуванні все одно йде.
  const other = tableCellChanges(withRecordValue(after, 8, 'G', '50:00'), known);
  assert.deepEqual(other.changes.map(change => change.after), ['50:00']);
});

test('B1 (в): старий плоский знімок (формат 1) не порівнюється: нічого не шлеться, next — формату 2', async (t) => {
  const output = await load(t);
  if (!output) return;
  const after = booksFrom(output, FILES.hiddenSplit);
  const second = recordAt(after, 6);
  const { 'H+1': secondRow, ...firstRowValues } = second.values;
  const before = legacyBooks(after, [
    recordAt(after, 4),
    { ...structuredClone(second), rows: 1, values: firstRowValues },
    { row: 7, rows: 1, key: 'Залишковий З.З.', section: [], vacant: false, values: { A: '7', D: 'Залишковий З.З.', H: secondRow } },
    recordAt(after, 8),
  ]);
  const flat = flatSnapshot(before);
  assert.equal(flat.format, undefined);
  assert.ok(Object.keys(flat).length > 0);
  const result = tableCellChanges(after, flat);
  assert.deepEqual([result.changes, result.rebased], [[], true]);
  assert.equal(result.next.format, 2);
  assert.equal(result.next.rev, 2);
  assert.equal(typeof result.next.cells, 'object');
  assert.equal(typeof result.next.spans, 'object');
  assert.equal(result.next.cells[cellKeyOf('умовний у у', 'наліт по типах (2-й рядок)')], 'Тип-2 – 4');
  // Контроль: плоский знімок, прочитаний за старим правилом, дав би зміну.
  assert.equal(naiveChanges(before, after).length, 1);
  // Навіть справжня зміна в плоскому знімку цього разу не йде (ціна захисту): наступна піде як звичайно.
  const edited = withRecordValue(after, 8, 'G', '50:00');
  assert.deepEqual(tableCellChanges(edited, flat).changes, []);
  assert.deepEqual(tableCellChanges(edited, result.next).changes.map(change => change.after), ['50:00']);
  // Не знімок формату 2: порожнє, зіпсоване, чужа версія, без ревізії чи підписів, масив — те саме.
  for (const bad of [undefined, null, {}, [], 'x', 7, { format: 1, cells: {}, spans: {} }, { format: 3, rev: 2, cells: {}, spans: {} },
    { format: 2, cells: {}, spans: {} }, { format: 2, rev: 2, cells: {} }, { format: 2, rev: 2, cells: [], spans: {} }, { format: 2, rev: 2, cells: {}, spans: null }]) {
    const outcome = tableCellChanges(after, bad);
    assert.deepEqual([outcome.changes, outcome.rebased, outcome.next.format], [[], true, 2], JSON.stringify(bad));
  }
});

test('B1: інша ревізія читача — знімок лише оновлюється, навіть без зсуву записів', async (t) => {
  const output = await load(t);
  if (!output) return;
  const after = booksFrom(output, FILES.spanBefore);
  const base = tableCellChanges(after, undefined).next;
  assert.equal(base.rev, 2);
  assert.deepEqual(tableCellChanges(after, base).changes, []);
  const edited = withRecordValue(after, 8, 'G', '99:99');
  assert.equal(tableCellChanges(edited, base).changes.length, 1, 'та сама ревізія — зміна йде');
  // Знімок, знятий читачем ревізії 1 (за тими самими рядками), після оновлення читача не порівнюється.
  const old = tableCellChanges(legacyBooks(after, after[0].views[0].layout.records), undefined).next;
  assert.equal(old.rev, 1);
  const bump = tableCellChanges(edited, old);
  assert.deepEqual([bump.changes, bump.rebased, bump.next.rev], [[], true, 2]);
  // І навпаки: знімок новішої ревізії, а читач старіший (повернулися на стару збірку) — теж без порівняння.
  const newer = tableCellChanges(withRecordValue(after, 8, 'G', '99:99'), { ...base, rev: 3 });
  assert.deepEqual([newer.changes, newer.rebased], [[], true]);
});

test('B1 (г): та сама ревізія, змінився підпис розмаху однієї людини — її клітинки мовчки, чужа справжня зміна йде', async (t) => {
  const output = await load(t);
  if (!output) return;
  const beforeBooks = booksFrom(output, FILES.spanBefore);
  const afterBooks = booksFrom(output, FILES.spanAfter);
  assert.equal(readerRevisionOf(beforeBooks), readerRevisionOf(afterBooks));
  assert.deepEqual(recordAt(afterBooks, 6).rows, 1, 'запис «Умовного» став однорядковим');
  const baseline = tableCellChanges(beforeBooks, undefined).next;
  assert.equal(baseline.spans[`${FILE}|${SHEET}|умовний у у`], '2×1');

  // Контроль: без підпису розмаху пішли б обидві зміни, і «Умовного» — теж.
  const naive = naiveChanges(beforeBooks, afterBooks);
  assert.deepEqual(naive.map(change => [change.key, change.after]).sort(), [
    [cellKeyOf('вигаданий в в', 'загальний наліт'), '46:30'],
    [cellKeyOf('умовний у у', 'загальний наліт'), '121:00'],
  ]);

  const result = tableCellChanges(afterBooks, baseline);
  assert.equal(result.rebased, false, 'ревізія та сама: це не перебазування всього знімка');
  assert.deepEqual(result.changes, [{
    key: cellKeyOf('вигаданий в в', 'загальний наліт'), person: 'вигаданий в в', who: 'Вигаданий Віктор Вікторович', rank: 'ст. л-т',
    label: 'Загальний наліт', before: '45:00', after: '46:30',
  }]);
  assert.equal(result.next.spans[`${FILE}|${SHEET}|умовний у у`], '1×1');
  assert.equal(result.next.cells[cellKeyOf('умовний у у', 'загальний наліт')], '121:00', 'клітинки людини перебазовано');
  assert.equal(result.next.cells[cellKeyOf('новий н н', 'посада')], 'Штурман', 'нова людина лише запам\'ятовується');
  // Наступне опитування — вже без змін, а нова зміна «Умовного» піде як звичайно.
  assert.deepEqual(tableCellChanges(afterBooks, result.next).changes, []);
  const later = tableCellChanges(withRecordValue(afterBooks, 6, 'G', '125:00'), result.next);
  assert.deepEqual(later.changes.map(change => [change.person, change.before, change.after]), [['умовний у у', '121:00', '125:00']]);
  // Не прийнято сервером (taken 0): справжня зміна лишається в знімку старою й піде наступного разу, перебазоване — нове.
  const kept = mergeBaselineCells(result.next, unsentCells(result.changes, 0));
  assert.equal(kept.cells[cellKeyOf('вигаданий в в', 'загальний наліт')], '45:00');
  assert.equal(kept.cells[cellKeyOf('умовний у у', 'загальний наліт')], '121:00');
  assert.deepEqual(tableCellChanges(afterBooks, kept).changes.map(change => change.after), ['46:30']);
});

test('B1 (д): підпис розмаху — рядки першого запису й кількість записів людини; вакантні не рахуються', () => {
  const columns = [{ id: 'name', label: 'ПІБ', key: true }, { id: 'pos', label: 'Посада' }];
  const records = [
    { key: 'Тестенко Іван Іванович', row: 4, rows: 2, values: { pos: 'пілот' } },
    { key: 'вакант', row: 6, rows: 1, vacant: true, values: {} },
    { key: 'ТЕСТЕНКО І.І.', row: 7, rows: 1, values: { pos: 'штурман' } },
    { key: 'Пробний Петро', row: 9, values: { pos: 'бортмеханік' } },
  ];
  const spans = tableSpanSnapshot([book('Склад.xlsx', records, { columns })]);
  assert.deepEqual(spans, { 'Склад.xlsx|Склад|тестенко і і': '2×2', 'Склад.xlsx|Склад|пробний п': '1×1' });
  const cells = tableCellSnapshot([book('Склад.xlsx', records, { columns })]);
  assert.equal(cells['Склад.xlsx|Склад|тестенко і і|посада'].value, 'пілот', 'знімок читає перший запис');
  assert.equal(cells['Склад.xlsx|Склад|тестенко і і|посада'].span, 'Склад.xlsx|Склад|тестенко і і');
  assert.deepEqual(tableSpanSnapshot([]), {});
});

test('B1 (е): план запису — той самий ПІБ у рядку «N/M» пишеться, як і інші записи людини; старі цілі не зсуваються', async (t) => {
  const output = await load(t);
  if (!output) return;
  const after = booksFrom(output, FILES.nmRecovered);
  const before = legacyBooks(after, [recordAt(after, 4), recordAt(after, 8), recordAt(after, 10)]);
  const updates = [update('Умовна Олена Олегівна', 'ВЛК: пройдено', '03.12.2026', 100)];
  const planBefore = planEasyflyWrites(updates, before, {}, { now });
  const planAfter = planEasyflyWrites(updates, after, {}, { now });
  assert.equal(planBefore.writes.length, 1);
  assert.equal(planAfter.writes.length, 1);
  assert.deepEqual(planBefore.writes[0].request.batch, [
    { row: 10, recordKey: 'Умовна Олена Олегівна', changes: [{ fieldId: 'F', value: '03.12.2026' }] },
  ]);
  // Старий запис: той самий рядок, та сама графа, те саме значення. Додано лише відновлений рядок «17/15».
  assert.deepEqual(planAfter.writes[0].request.batch, [
    { row: 6, recordKey: 'Умовна Олена Олегівна', changes: [{ fieldId: 'F', value: 'амбул. 03.12.2026' }] },
    planBefore.writes[0].request.batch[0],
  ]);
  const request = planAfter.writes[0].request;
  assert.equal(request.expectedDigest, after[0].views[0].digest);
  assert.equal(request.expectedFingerprint, after[0].views[0].layout.fingerprint);
  assert.deepEqual(planAfter.writes[0].journal.map(row => [row.before, row.after, row.file, row.result]), [
    ['амбул. 02.02.26', 'амбул. 03.12.2026', FILE, RESULT_WRITTEN],
    ['18.12.2025', '03.12.2026', FILE, RESULT_WRITTEN],
  ]);
  // Графа клітинки знімка — значення першого запису людини на аркуші (рядок 6), бо його й читає знімок.
  assert.deepEqual(planAfter.writes[0].cells, { [cellKeyOf('умовна о о', 'ллк')]: 'амбул. 03.12.2026' });
  assert.deepEqual(planBefore.writes[0].cells, { [cellKeyOf('умовна о о', 'ллк')]: '03.12.2026' }, 'у старому читанні першим був рядок 10');
  // Внесене самі «Таблиці» не повертається як зміна клітинки: знімок після запису не дає змін.
  const baseline = tableCellChanges(after, undefined).next;
  let written = withRecordValue(after, 6, 'F', 'амбул. 03.12.2026');
  written = withRecordValue(written, 10, 'F', '03.12.2026');
  assert.deepEqual(tableCellChanges(written, mergeBaselineCells(baseline, planAfter.writes[0].cells)).changes, []);
  // Контроль: якби в знімок лягало значення останнього запису (рядка 10), наступне опитування бачило б «зміну».
  const lastWins = mergeBaselineCells(baseline, { [cellKeyOf('умовна о о', 'ллк')]: '03.12.2026' });
  assert.equal(tableCellChanges(written, lastWins).changes.length, 1);
});

test('B1 (е): різні повні ПІБ під одним ключем — «кілька збігів», запису немає', async (t) => {
  const output = await load(t);
  if (!output) return;
  const after = booksFrom(output, FILES.nmOtherName);
  const before = legacyBooks(after, [recordAt(after, 4)]);
  const initials = [update('Пробний О.О.', 'ВЛК: пройдено', '03.12.2026', 100)];
  // Раніше рядок «17/15» не читався, тож єдиний збіг — рядок 4 — отримував запис.
  const planBefore = planEasyflyWrites(initials, before, {}, { now });
  assert.deepEqual(planBefore.writes[0].request.batch.map(row => row.row), [4]);
  // Тепер за ініціалами збігаються дві різні людини: нікому не пишемо; журнал — раз, спроба повториться.
  const planAfter = planEasyflyWrites(initials, after, {}, { now });
  assert.deepEqual(planAfter.writes, []);
  assert.deepEqual(planAfter.journal.map(row => row.result), [RESULT_AMBIGUOUS]);
  assert.deepEqual(planAfter.applied.pairs, {}, 'пару не закрито');
  assert.equal(Object.keys(planAfter.applied.noted).length, 1);
  // Повне ім'я однозначне: «Остап» пишеться у свій рядок 6, «Олег» — у рядок 4 (як і раніше).
  const olegBefore = planEasyflyWrites([update('Пробний Олег Олегович', 'ВЛК: пройдено', '03.12.2026', 101)], before, {}, { now });
  const olegAfter = planEasyflyWrites([update('Пробний Олег Олегович', 'ВЛК: пройдено', '03.12.2026', 101)], after, {}, { now });
  assert.deepEqual(olegAfter.writes[0].request.batch, olegBefore.writes[0].request.batch);
  const ostap = planEasyflyWrites([update('Пробний Остап Олексійович', 'ВЛК: пройдено', '03.12.2026', 102)], after, {}, { now });
  assert.deepEqual(ostap.writes[0].request.batch.map(row => row.row), [6]);
  assert.equal(planEasyflyWrites([update('Пробний Остап Олексійович', 'ВЛК: пройдено', '03.12.2026', 102)], before, {}, { now }).journal[0].result, RESULT_NO_PERSON);
});

test('B1 (е): той самий повний ПІБ і різні дати народження — «кілька збігів», запису немає', async (t) => {
  const output = await load(t);
  if (!output) return;
  const updates = [update('Тестенко Іван Іванович', 'ВЛК: пройдено', '03.12.2026', 100)];
  const homonym = booksFrom(output, FILES.nmHomonym);
  const births = homonym[0].views[0].layout.records.map(record => record.values.E);
  assert.deepEqual(births, ['11.08.1987', '07.05.1990']);
  const plan = planEasyflyWrites(updates, homonym, {}, { now });
  assert.deepEqual(plan.writes, []);
  assert.deepEqual(plan.journal.map(row => [row.what, row.result]), [['ВЛК: пройдено', RESULT_AMBIGUOUS]]);
  assert.deepEqual(plan.applied.pairs, {});
  // Контроль: ті самі два рядки з однаковою датою народження чи без дати в другого — це одна людина.
  for (const source of [FILES.nmHomonymSameBirth, FILES.nmHomonymNoBirth]) {
    const same = planEasyflyWrites(updates, booksFrom(output, source), {}, { now });
    assert.deepEqual(same.writes[0].request.batch.map(row => row.row), [4, 6], source);
  }
  // Повторне опитування не плодить рядків журналу, а після виправлення таблиці внесення відбудеться саме.
  const again = planEasyflyWrites(updates, homonym, mergeApplied({}, plan.applied), { now });
  assert.deepEqual([again.writes, again.journal], [[], []]);
  const fixed = planEasyflyWrites(updates, booksFrom(output, FILES.nmHomonymNoBirth), mergeApplied({}, plan.applied), { now });
  assert.equal(fixed.writes.length, 1);
});

test('B1 (е): різні дати народження в різних файлах теки теж не вносяться; без графи дати — як раніше', () => {
  const withBirth = [
    ...fields.slice(0, 2), { id: 'birth', label: 'Дата народження' }, ...fields.slice(2),
  ];
  const books = [
    book('А.xlsx', [{ key: 'Тестенко Іван Іванович', row: 7, values: { birth: '11.08.1987', med: '01.01.2026' } }], { columns: withBirth }),
    book('Б.xlsx', [{ key: 'ТЕСТЕНКО І.І.', row: 3, values: { birth: '07.05.1990', med: '02.02.2026' } }], { columns: withBirth }),
  ];
  const updates = [update('Тестенко Іван Іванович', 'ВЛК: пройдено', '03.12.2026', 100)];
  const plan = planEasyflyWrites(updates, books, {}, { now });
  assert.deepEqual(plan.writes, []);
  assert.equal(plan.journal[0].result, RESULT_AMBIGUOUS);
  // Дата в одному з файлів не вказана чи неможлива — це не суперечність: пишемо в обидва.
  for (const other of ['', '31.02.1990', 'невідомо']) {
    const ok = [books[0], book('Б.xlsx', [{ key: 'ТЕСТЕНКО І.І.', row: 3, values: { birth: other, med: '02.02.2026' } }], { columns: withBirth })];
    assert.deepEqual(planEasyflyWrites(updates, ok, {}, { now }).writes.map(write => write.fileName).sort(), ['А.xlsx', 'Б.xlsx'], JSON.stringify(other));
  }
  // Однакова дата в різних форматах запису — одна людина.
  const same = [books[0], book('Б.xlsx', [{ key: 'ТЕСТЕНКО І.І.', row: 3, values: { birth: '11.08.87', med: '02.02.2026' } }], { columns: withBirth })];
  assert.equal(planEasyflyWrites(updates, same, {}, { now }).writes.length, 2);
  // Форми без графи дати народження (як у решті тестів) — без змін.
  const plain = [book('А.xlsx', [{ key: 'Тестенко Іван Іванович', row: 7, values: { med: '01.01.2026' } }]), book('Б.xlsx', [{ key: 'ТЕСТЕНКО І.І.', row: 3, values: { med: '02.02.2026' } }])];
  assert.equal(planEasyflyWrites(updates, plain, {}, { now }).writes.length, 2);
  // Відмова не стосується іншої людини з тим самим ключем, яку й так відсіює повний ПІБ: «Ігор» не збігається
  // з «Іван» (рядок А), тож єдиний збіг — запис за ініціалами в Б, і він сам не суперечить нікому.
  const split = planEasyflyWrites([update('Тестенко Ігор Іванович', 'ВЛК: пройдено', '03.12.2026', 100)], books, {}, { now });
  assert.deepEqual(split.writes.map(write => write.fileName), ['Б.xlsx']);
  assert.deepEqual(split.writes[0].journal.map(row => row.result), [RESULT_WRITTEN]);
});

test('B1 (є): mergeBaselineCells зберігає формат 2 після запису, ревізію й підписи розмаху', () => {
  const columns = [...fields, { id: 'pos', label: 'Посада' }];
  const books = [book('Склад.xlsx', [{ key: 'Тестенко Іван Петрович', row: 7, rows: 2, values: { med: '06.01.2026', pos: 'пілот' } }], { columns })];
  const base = tableCellChanges(books, undefined).next;
  const plan = planEasyflyWrites([update('Тестенко Іван Петрович', 'Графа: Посада', 'штурман', 10, { chain: 'Ескадрилья' })], books, {}, { now });
  const merged = mergeBaselineCells(base, plan.writes[0].cells);
  assert.equal(merged.format, 2);
  assert.equal(merged.rev, base.rev);
  assert.deepEqual(merged.spans, base.spans);
  assert.deepEqual(merged.spans, { 'Склад.xlsx|Склад|тестенко і п': '2×1' });
  assert.equal(merged.cells['Склад.xlsx|Склад|тестенко і п|посада'], 'штурман');
  assert.equal(merged.cells['Склад.xlsx|Склад|тестенко і п|ллк'], '06.01.2026', 'решта клітинок лишилася');
  assert.equal(base.cells['Склад.xlsx|Склад|тестенко і п|посада'], 'пілот', 'вхідний знімок не змінюється');
  // Після запису наступне опитування файла, у якому значення вже змінилося, не бачить змін.
  const written = structuredClone(books);
  written[0].views[0].layout.records[0].values.pos = 'штурман';
  assert.deepEqual(tableCellChanges(written, merged).changes, []);
  assert.deepEqual(tableCellChanges(written, base).changes.map(change => change.after), ['штурман'], 'контроль: без злиття це була б зміна');
  // Старий плоский знімок чи порожній не «оновлюється» до формату 2 мимохідь: з нього не зробити знімок із ревізією.
  const flat = { 'Склад.xlsx|Склад|тестенко і п|посада': 'пілот' };
  assert.equal(mergeBaselineCells(flat, plan.writes[0].cells), flat);
  assert.equal(mergeBaselineCells(undefined, plan.writes[0].cells), undefined);
  assert.equal(mergeBaselineCells(null, {}), null);
  assert.deepEqual(mergeBaselineCells(base, {}), base);
  // Не прийняті сервером зміни: перші taken — прийнято, решта лишається старою; межа MAX_CELL_CHANGES.
  const changes = [1, 2, 3].map(n => ({ key: `k${n}`, before: `було${n}`, after: `стало${n}` }));
  assert.deepEqual(unsentCells(changes, 0), { k1: 'було1', k2: 'було2', k3: 'було3' });
  assert.deepEqual(unsentCells(changes, 2), { k3: 'було3' });
  assert.deepEqual(unsentCells(changes, 3), {});
  assert.deepEqual(unsentCells(changes, undefined), { k1: 'було1', k2: 'було2', k3: 'було3' });
  assert.deepEqual(unsentCells(changes, -5), { k1: 'було1', k2: 'було2', k3: 'було3' });
  assert.deepEqual(unsentCells(undefined, 1), {});
  const many = Array.from({ length: MAX_CELL_CHANGES + 5 }, (_, n) => ({ key: `k${n}`, before: `b${n}` }));
  assert.equal(Object.keys(unsentCells(many, 1000)).length, 5, 'прийняти можна не більше MAX_CELL_CHANGES');
});

test('B1: вкладка «Таблиці» — знімок формату 2: одна допоміжна функція, жодного ручного злиття плоского словника', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../src/workspace/tables.js', import.meta.url), 'utf8');
  const poll = source.slice(source.indexOf('async function pollEasyfly('), source.indexOf('function startEasyfly('));
  assert.match(poll, /mergeBaselineCells\(cellChanges\.next, unsentCells\(cellChanges\.changes, inbox\.cellsTaken \?\? 0\)\)/);
  assert.match(poll, /baseline = mergeBaselineCells\(baseline, write\.cells\)/);
  assert.doesNotMatch(source, /advanceCellBaseline/);
  assert.doesNotMatch(poll, /\.\.\.baseline, \.\.\.write\.cells/);
  assert.doesNotMatch(poll, /cellChanges\.rebased/, 'тихе перебазування вирішує tableCellChanges, а не місце виклику');
  // Знімок читається й пишеться в профіль після відповіді сервера, як і раніше.
  assert.ok(poll.indexOf('tableCellChanges(books') < poll.indexOf('api.shareInbox(true, cellsForInbox('));
  assert.ok(poll.indexOf('mergeBaselineCells(cellChanges.next') < poll.indexOf('profile.write(CELL_BASELINE_KEY'));
  const { readdir } = await import('node:fs/promises');
  for (const name of await readdir(new URL('../src/workspace/', import.meta.url))) {
    if (!name.endsWith('.js')) continue;
    const text = await readFile(new URL(`../src/workspace/${name}`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /advanceCellBaseline/, name);
  }
});
