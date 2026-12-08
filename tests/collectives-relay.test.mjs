import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isRelayShareText, lanRangesLine, lanStatusLine, pairCodeDigits, pairInviteView, pairJoinedHint, parseLanRanges, relayCodeText, rosterTree, relayEnableResult, relaySummary, relaySwitch, relaySyncText, relayTransport,
} from '../src/workspace/collectives/secure-core.js';

test('relaySummary: без налаштування — вимкнено', () => {
  assert.equal(relaySummary(null).state, 'off');
  assert.equal(relaySummary(undefined).state, 'off');
  assert.deepEqual(relaySummary(null).lines, []);
});

test('relaySummary: адреса, останній обмін, черга', () => {
  const summary = relaySummary({ url: 'https://r.example.workers.dev', lastSyncAt: '2026-12-05T10:15:00Z', outbox: 2 });
  assert.equal(summary.state, 'on');
  const text = summary.lines.join('\n');
  assert.ok(text.includes('https://r.example.workers.dev'));
  assert.ok(text.includes('Останній обмін: 05.12.2026'));
  assert.ok(text.includes('У черзі: 2'));
  assert.match(text, /Останній обмін: 05\.12\.2026 \d\d:\d\d/);
});

test('relaySummary: обміну ще не було', () => {
  const summary = relaySummary({ url: 'https://r.example.workers.dev', lastSyncAt: null, outbox: 0 });
  assert.ok(summary.lines.join('\n').includes('Останній обмін: ще не було'));
  assert.ok(summary.lines.join('\n').includes('У черзі: 0'));
});

test('relaySyncText: надіслано й отримано', () => {
  assert.equal(relaySyncText({ allowed: true, sent: 1, received: 2, rejected: 0 }), 'Надіслано 1, отримано 2');
  assert.equal(relaySyncText({ allowed: true, sent: 1, received: 2, rejected: 1 }), 'Надіслано 1, отримано 2, відхилено 1');
});

test('relaySyncText: відкладені й пропущені не є відмовою', () => {
  const text = relaySyncText({ allowed: true, sent: 0, received: 3, rejected: 0, pending: 2, skipped: 1 });
  assert.equal(text, 'Надіслано 0, отримано 3, очікують перевірки 2, пропущено 1 (прийдуть із пакетом оновлення)');
  assert.ok(!text.includes('відхилено'));
  assert.equal(relaySyncText({ allowed: true, sent: 0, received: 0, rejected: 0, pending: 0, skipped: 0 }), 'Надіслано 0, отримано 0');
  assert.equal(relaySyncText({ allowed: true, sent: 1, received: 0, pending: 4 }), 'Надіслано 1, отримано 0, очікують перевірки 4');
});

test('relaySyncText: відмова — український текст за кодом, без сирих кодів', () => {
  assert.match(relaySyncText({ allowed: false, code: 'unreachable', message: 'node down' }), /недоступний/);
  assert.equal(relaySyncText({ allowed: false, code: 'x' }), 'Обмін не відбувся.');
  assert.equal(relaySyncText({ allowed: false, code: 'x', message: 'Свій текст від Rust' }), 'Свій текст від Rust');
  assert.equal(relaySyncText({ allowed: false, code: 'not-hosted' }), 'Засновник ще не ввімкнув обмін через сервер.');
});

test('relayCodeText: кожен код Rust має український текст', () => {
  for (const code of ['not-configured', 'not-hosted', 'node-key-changed', 'stale-clock', 'unreachable', 'limit', 'relay-denied', 'not-yet-known']) {
    const text = relayCodeText(code);
    assert.match(text, /[А-Яа-яІіЇїЄєҐґ]/, code);
    assert.doesNotMatch(text, new RegExp(code));
  }
  assert.equal(relayCodeText('ok'), '');
  assert.equal(relayCodeText('щось-нове'), null);
});

test('relayEnableResult: not-hosted — не помилка, а очікування засновника', () => {
  const wait = relayEnableResult({ allowed: false, code: 'not-hosted' });
  assert.equal(wait.kind, 'pending');
  assert.equal(wait.text, 'Засновник ще не ввімкнув обмін через сервер.');
  const bad = relayEnableResult({ allowed: false, code: 'unreachable' });
  assert.equal(bad.kind, 'error');
  assert.doesNotMatch(bad.text, /unreachable/);
  const unknown = relayEnableResult({ allowed: false, code: 'not-yet-known' });
  assert.equal(unknown.kind, 'pending');
  assert.equal(unknown.text, 'Сервер ще не знає вас — обмін запрацює після наступної синхронізації засновника.');
  const ok = relayEnableResult({ allowed: true, code: 'ok', sent: 1, received: 0 });
  assert.equal(ok.kind, 'ok');
  assert.match(ok.text, /Надіслано 1/);
});

test('relaySwitch: вимкнено', () => {
  const off = relaySwitch(null, true);
  assert.deepEqual([off.on, off.custom, off.byFounder], [false, false, false]);
  assert.match(off.hint, /Увімкніть до того, як розсилати запрошення/);
  assert.equal(relaySwitch(null, false).hint, '');
});

test('relaySwitch: вбудований сервер, увімкнений самим користувачем', () => {
  const on = relaySwitch({ url: 'https://r.example.workers.dev', builtin: true, origin: 'user', outbox: 3, lastSyncAt: null }, false);
  assert.deepEqual([on.on, on.custom, on.byFounder], [true, false, false]);
  assert.equal(on.status, 'Обмін через сервер: увімкнено');
  assert.match(on.lines.join('|'), /У черзі: 3/);
});

test('relaySwitch: увімкнено засновником', () => {
  const on = relaySwitch({ url: 'https://r.example.workers.dev', builtin: true, origin: 'founder' }, false);
  assert.equal(on.on, true);
  assert.equal(on.byFounder, true);
  assert.equal(on.status, 'Обмін через сервер: увімкнено засновником');
});

test('relaySwitch: власна адреса — перемикач вимкнений, стан у розділі розробників', () => {
  const custom = relaySwitch({ url: 'https://my.example.org', builtin: false, origin: 'user' }, true);
  assert.deepEqual([custom.on, custom.custom], [false, true]);
  assert.match(custom.customLine, /https:\/\/my\.example\.org/);
});

test('relaySwitch: останній код показано по-українськи', () => {
  const s = relaySwitch({ url: 'https://r.example.workers.dev', builtin: true, origin: 'user', lastCode: 'stale-clock' }, false);
  assert.match(s.lastNote, /годинник/i);
  assert.doesNotMatch(s.lastNote, /stale-clock/);
  assert.equal(relaySwitch({ url: 'u', builtin: true, origin: 'user', lastCode: 'ok' }, false).lastNote, '');
  assert.equal(relaySwitch({ url: 'u', builtin: true, origin: 'user', lastCode: 'щось-нове' }, false).lastNote, 'Останній обмін не вдався.');
});

test('isRelayShareText', () => {
  assert.equal(isRelayShareText('EWRELAY1.abc'), true);
  assert.equal(isRelayShareText('  EWRELAY1.\nabc'), true);
  assert.equal(isRelayShareText('EWSYNC1.abc'), false);
  assert.equal(isRelayShareText(null), false);
});

test('relayTransport: ретранслятор лише коли увімкнено', () => {
  assert.equal(relayTransport({ url: 'https://r.example.workers.dev' }), 'relay');
  assert.equal(relayTransport(null), 'lan');
});

test('«Оновити таблицю»: помилка ретранслятора не зупиняє імпорт пакета й збирання таблиці', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/workspace/collectives/app.js', import.meta.url), 'utf8');
  const start = source.indexOf('function refreshForm(fp)');
  const end = source.indexOf('// Обмін через сервер EasyWAR:', start);
  assert.ok(start > 0 && end > start);
  const form = source.slice(start, end);
  const relayAt = form.indexOf('relaySync(');
  const importAt = form.indexOf("syncImport(password, pack.value)");
  const loadAt = form.indexOf('await loadTable(password, fp, !withPack)');
  assert.ok(relayAt > 0 && importAt > relayAt && loadAt > importAt);
  // Автоперевірка вбудованого сервера — один раз на дію: без пакета через `tableRead(refresh)`,
  // з пакетом її вже зробив `syncImport`. Інші перезбирання таблиці її не просять.
  assert.match(source, /async function loadTable\(password, fp, refresh = false\)/);
  assert.equal((source.match(/loadTable\([^)]*, (?:true|!withPack)\)/g) || []).length, 1);
  // Виклик ретранслятора обгорнуто в try/catch, що показує текст помилки й іде далі.
  const guarded = form.slice(0, importAt);
  assert.match(guarded, /try\s*\{[^}]*relaySync\([^}]*\}\s*catch\s*\(/);
  assert.match(guarded, /catch \(error\) \{[^}]*relayResult = `Ретранслятор:/);
});

test('вікно «Колективи»: один перемикач, ручне підключення — у згорнутому «Для розробників»', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/workspace/collectives/app.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/workspace/collectives/collectives.css', import.meta.url), 'utf8');
  assert.match(source, /'Обмін через сервер EasyWAR'/);
  assert.match(source, /На сервер іде лише зашифроване, без імен; зберігається до 7 днів\./);
  assert.match(source, /setAttribute\('role', 'switch'\)/);
  // Увімкнення питає пароль профілю й викликає вбудований шлях; вимкнення — relayDisable.
  const enableAt = source.indexOf('relayEnableBuiltin(password, exchangeFp)');
  assert.ok(enableAt > 0);
  assert.match(source.slice(enableAt - 200, enableAt), /passwordForm\('Увімкнути'/);
  assert.match(source, /relayEnableResult\(await host\.collectives\.relayEnableBuiltin/);
  assert.match(source, /host\.collectives\.relayDisable\(exchangeFp\)/);
  // Ручні елементи — лише всередині relayDevBody, під розділом «Для розробників».
  const devAt = source.indexOf('function relayDevBody(founder)');
  assert.ok(devAt > 0);
  assert.match(source, /section\('relay-dev', 'Для розробників', relayDevBody\(founder\)\)/);
  const main = source.slice(source.indexOf('function relayBody()'), devAt);
  for (const manual of ['relayProbe(', 'relayConnect(', 'relayJoin(', 'relayShare(', 'EWRELAY1']) {
    assert.ok(!main.includes(manual), `${manual} має бути лише в «Для розробників»`);
  }
  const dev = source.slice(devAt, source.indexOf('// Пакет оновлення для інших учасників'));
  for (const manual of ['relayProbe(', 'relayConnect(', 'relayJoin(', 'relayShare(', "'Перевірити'", "'Підключити'", "'Рядок для учасників'"]) {
    assert.ok(dev.includes(manual), `${manual} відсутній у «Для розробників»`);
  }
  // Сирих кодів у UI немає.
  assert.doesNotMatch(source, /lastCode/);
  assert.doesNotMatch(source, /кодом «/);
  assert.match(css, /\.ec-switch\[aria-checked=true\]/);
});

test('власний сервер: перемикач вимкнено з поясненням, поверхня без дублікатів', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/workspace/collectives/app.js', import.meta.url), 'utf8');
  assert.match(source, /toggle\.disabled = secureBusy \|\| sw\.custom/);
  assert.match(source, /Підключено власний сервер — див\. «Для розробників»\./);
  assert.match(source, /section\('relay', 'Сервер'/);
  assert.doesNotMatch(source, /section\('relay', 'Обмін через сервер EasyWAR'/);
  // У вимкненому стані лише один рядок про стан.
  assert.doesNotMatch(source, /dataset\.state = sw\.on \? 'on' : 'off'/);
});

test('relaySwitch: учасник, якого сервер ще не знає, бачить очікування, а не заборону', () => {
  const sw = relaySwitch({ url: 'https://r.example.workers.dev', builtin: true, origin: 'founder', lastCode: 'not-yet-known' }, false);
  assert.equal(sw.status, 'Обмін через сервер: увімкнено засновником');
  assert.match(sw.lastNote, /Сервер ще не знає вас/);
  assert.doesNotMatch(sw.lastNote, /не дозволяє/);
});

test('lanStatusLine: до пароля, нікого поруч, учасники поруч', () => {
  assert.equal(lanStatusLine(null).state, 'idle');
  assert.equal(lanStatusLine({ active: false, nearby: 3 }).state, 'idle');
  const alone = lanStatusLine({ active: true, nearby: 0 });
  assert.equal(alone.state, 'alone');
  assert.match(alone.text, /сервер EasyWAR/);
  assert.match(lanStatusLine({ active: true, nearby: 1 }).text, /поруч 1 застосунок учасника/);
  assert.match(lanStatusLine({ active: true, nearby: 3 }).text, /поруч 3 застосунки учасників/);
  const many = lanStatusLine({ active: true, nearby: 7 });
  assert.equal(many.state, 'near');
  assert.match(many.text, /поруч 7 застосунків учасників/);
});

test('rosterTree: засновник угорі, стан зв’язку кожного учасника й порядок', () => {
  const detail = { outbox: 2, members: [
    { fingerprint: 'F', name: 'Синтетик Власник', founder: true, me: false, role: 'leader' },
    { fingerprint: 'A', name: 'Синтетик Перший', founder: false, me: false, role: 'user' },
    { fingerprint: 'B', name: '', founder: false, me: false, role: 'junior_leader' },
    { fingerprint: 'M', name: 'Синтетик Я', founder: false, me: true, role: 'user' },
  ] };
  const lan = { active: true, nearby: 2, nearbyMembers: ['B', 'F'] };
  const tree = rosterTree(detail, lan, { url: 'https://x', builtin: true, lastSyncAt: null });
  assert.equal(tree.founder.fingerprint, 'F');
  assert.deepEqual(tree.founder.link, { state: 'near', text: 'Поруч у мережі' });
  assert.deepEqual(tree.members.map(item => [item.fingerprint, item.link.state]),
    [['M', 'me'], ['B', 'near'], ['A', 'relay']]);
  assert.equal(tree.members[1].name, 'Учасник без імені');
  assert.equal(tree.members[1].role, 'Молодший керівник');
  assert.equal(tree.rail, true);
  assert.deepEqual(tree.strip.map(cell => cell.value),
    ['локальна мережа, поруч: 2; сервер EasyWAR', 'ще не було', '2']);
  // Без сервера й без сусідів: «Не на зв’язку»; про мережу учасника застосунок не вигадує.
  const off = rosterTree(detail, { active: true, nearby: 0, nearbyMembers: [] }, null);
  assert.equal(off.members.find(item => item.fingerprint === 'A').link.text, 'Не на зв’язку');
  assert.equal(off.strip[0].value, 'локальна мережа, поруч нікого; сервер вимкнено');
  assert.equal(off.strip[1].value, '—');
  assert.equal(rosterTree(detail, null, null).strip[0].value, 'локальна мережа — після пароля профілю; сервер вимкнено');
});

test('rosterTree: лінії до карток лише для одного ряду; порожній колектив не ламається', () => {
  const many = { members: [{ fingerprint: 'F', founder: true, me: true }, ...Array.from({ length: 5 },
    (_, index) => ({ fingerprint: `P${index}`, founder: false, me: false }))] };
  assert.equal(rosterTree(many, null, null).rail, false);
  assert.equal(rosterTree(many, null, null).founder.link.state, 'me');
  const alone = rosterTree({ members: [{ fingerprint: 'F', founder: true, me: true }] }, null, null);
  assert.equal(alone.rail, false);
  assert.deepEqual(alone.members, []);
  assert.deepEqual(rosterTree(null, null, null).founder, null);
});

test('картка «Колективи (LAN)»: дерево й рядок стану не говорять про сервер', () => {
  const detail = { outbox: 1, members: [
    { fingerprint: 'F', name: 'Синтетик Власник', founder: true, me: true, role: 'leader' },
    { fingerprint: 'A', name: 'Синтетик Перший', founder: false, me: false, role: 'user' },
    { fingerprint: 'B', name: 'Синтетик Другий', founder: false, me: false, role: 'user' },
  ] };
  const relayOn = { url: 'https://x', builtin: true, lastSyncAt: null };
  const tree = rosterTree(detail, { active: true, nearby: 1, nearbyMembers: ['B'] }, relayOn, { lanOnly: true });
  assert.deepEqual(tree.members.map(item => [item.fingerprint, item.link.text]), [['B', 'Поруч у мережі'], ['A', 'Не поруч']]);
  assert.deepEqual(tree.strip, [
    { label: 'Обмін', value: 'локальна мережа, поруч: 1' },
    { label: 'У черзі на відправку', value: '1' },
  ]);
  assert.doesNotMatch(lanStatusLine({ active: true, nearby: 0 }, { lanOnly: true }).text, /сервер/);
});

test('адреси локальної мережі: розбір поля і підпис; перевірку діапазонів робить Rust', async () => {
  assert.deepEqual(parseLanRanges(' 100.64.0.0/10,\n203.0.113.0/24 ; 100.64.0.0/10  \n'), ['100.64.0.0/10', '203.0.113.0/24']);
  assert.deepEqual(parseLanRanges(''), []);
  assert.deepEqual(parseLanRanges(null), []);
  assert.equal(parseLanRanges(Array.from({ length: 80 }, (_, n) => `10.${n}.0.0/16`).join(' ')).length, 64);
  const builtin = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16'];
  assert.match(lanRangesLine({ builtin, extra: [] }), /лише в приватних мережах: 10\.0\.0\.0\/8, .*Додаткових діапазонів немає\./);
  assert.match(lanRangesLine({ builtin, extra: ['100.64.0.0/10'] }), /Додано вручну: 100\.64\.0\.0\/10\./);
  assert.match(lanRangesLine(null), /Додаткових діапазонів немає/);

  const read = async path => (await import('node:fs/promises')).readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  const app = await read('src/workspace/collectives/app.js');
  assert.match(app, /section\('lan-ranges', 'Адреси локальної мережі'/);
  assert.match(app, /lanRangesSave\(password, parseLanRanges\(extra\.value\)\)/, 'зберігає лише через Rust і з паролем');
  // Межі тримає Rust: стандартні приватні, додаткові — не ширші за /8, і та сама перевірка
  // стоїть і на маяку, і перед з'єднанням.
  const relay = await read('src-tauri/src/pair_relay.rs');
  assert.match(relay, /if !\(8\.\.=32\)\.contains\(&prefix\)/);
  assert.match(relay, /ip\.is_private\(\)\s*\|\| ip\.is_link_local\(\)\s*\|\| ip\.is_loopback\(\)\s*\|\| extra\.iter\(\)\.any/);
  assert.match(relay, /if !lan_address_allowed\(&address, extra\)/);
  assert.match(await read('src-tauri/src/collective_lan.rs'), /lan_address_allowed\(&addr, &shared\.ranges\(\)\)/);
  const lib = await read('src-tauri/src/lib.rs');
  const save = lib.slice(lib.indexOf('async fn collective_lan_ranges_save('), lib.indexOf('async fn collective_detail('));
  assert.match(save, /ensure_collectives_editor/);
  assert.match(save, /collective_password_held\(/, 'зміна адрес — лише з паролем профілю');
});

test('вступ за кодом: розбір коду, «Впустити?» у запрошувача, підсумок у нового учасника; рішення — у Rust', async () => {
  assert.equal(pairCodeDigits('482 731'), '482731');
  assert.equal(pairCodeDigits(' 482-731 '), '482731');
  assert.equal(pairCodeDigits('48273'), null);
  assert.equal(pairCodeDigits('4827311'), null);
  assert.equal(pairCodeDigits('48a731'), null);
  assert.equal(pairCodeDigits(null), null);

  assert.equal(pairInviteView(null, 0), null);
  assert.equal(pairInviteView({ state: 'none' }, 0), null);
  const waiting = pairInviteView({ state: 'waiting', code: '482 731', expiresAt: 1000 }, 1000 - 125);
  assert.equal(waiting.code, '482 731');
  assert.match(waiting.text, /Код діє ще 2:05/);
  assert.match(waiting.hint, /одній локальній мережі/);
  assert.match(waiting.hint, /вирішите, чи впускати/);
  assert.equal(waiting.cancel, true);
  assert.equal(waiting.decide, false);
  assert.match(pairInviteView({ state: 'waiting', code: '1', expiresAt: 10, viaServer: true }, 0).hint, /через сервер EasyWAR/);
  assert.match(pairInviteView({ state: 'waiting', code: '482 731', expiresAt: 10 }, 99).text, /минає/);
  const ask = pairInviteView({ state: 'confirm', memberName: 'Синтетик', memberFingerprint: 'AAAAA-BBBBB' }, 0);
  assert.equal(ask.decide, true);
  assert.equal(ask.code, null);
  assert.match(ask.text, /Код увів «Синтетик», відбиток AAAAA-BBBBB\. Впустити в колектив\?/);
  assert.match(ask.hint, /Відхилити/);
  assert.match(pairInviteView({ state: 'confirm', memberFingerprint: 'AAAAA-BBBBB' }, 0).text, /учасник без імені/);
  assert.match(pairInviteView({ state: 'admitting', memberName: 'Синтетик' }, 0).text, /Впускаю «Синтетик»/);
  const joined = pairInviteView({ state: 'joined', memberName: 'Синтетик', memberFingerprint: 'AAAAA-BBBBB' }, 0);
  assert.match(joined.text, /Вступив «Синтетик», відбиток AAAAA-BBBBB/);
  assert.equal(pairInviteView({ state: 'failed', message: 'Хтось увів не той код.' }, 0).text, 'Хтось увів не той код.');

  assert.match(pairJoinedHint({ collective: { name: 'Група' }, via: 'lan', tablesReceived: true }), /«Група»: ви в колективі \(вступ у локальній мережі\)\. Таблиці колективу вже у вас\./);
  assert.match(pairJoinedHint({ collective: { name: 'Група' }, via: 'server', tablesReceived: false }), /через сервер EasyWAR.*пакет оновлення/);

  const read = async path => (await import('node:fs/promises')).readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  const app = await read('src/workspace/collectives/app.js');
  assert.match(app, /passwordForm\('Запросити за кодом'/);
  assert.match(app, /passwordForm\('Вступити за кодом'/);
  assert.match(app, /button\('Впустити'\)/);
  assert.match(app, /button\('Відхилити'\)/);
  assert.match(app, /host\.collectives\.pairDecide\(yes\)/);
  assert.match(app, /pairJoin\(password, code, pairName\.value\)/);
  assert.match(app, /'Не поруч\? Запрошення текстом'/, 'три тексти лишаються запасним способом');
  // Rust: запрошувач вирішує сам, ключі — лише після його згоди; через інтернет — лише вбудований
  // ретранслятор EasyWAR (relay_accepted), інші сервери зустрічі закриті; обидві команди з паролем.
  const pairing = await read('src-tauri/src/collective_pair.rs');
  assert.match(pairing, /let allowed = \(self\.ask\)\(pending\)\.await;/);
  assert.match(pairing, /serve_pair_only\(listener, rendezvous/);
  assert.match(pairing, /PairServer::new_lan\(addr, &ranges\)/);
  assert.match(pairing, /PairServer::new_relay\(&self\.base, &GatePolicy::CURRENT\)/);
  assert.match(pairing, /base: crate::collective_sync::BUILTIN_RELAY_URL\.to_owned\(\)/);
  assert.doesNotMatch(pairing, /PairServer::new\(/, 'загальний клієнт сервера зустрічі не використовується');
  assert.match(await read('src-tauri/src/pair_relay.rs'), /http_client\(base, policy\.relay_accepted\)/);
  const lib = await read('src-tauri/src/lib.rs');
  for (const name of ['collective_pair_start', 'collective_pair_join']) {
    const from = lib.indexOf(`async fn ${name}(`);
    const body = lib.slice(from, lib.indexOf('#[tauri::command]', from));
    assert.match(body, /ensure_collectives_editor/, name);
    assert.match(body, /collective_password_held\(/, name);
    // Картка LAN на сервер не ходить.
    assert.match(body, /collectives_lan_only\(&handles\)/, name);
  }
  assert.match(await read('src-tauri/src/collective_lan.rs'), /pairs\.cancel_all\(\)/, 'вихід із профілю закриває запрошення');
  const worker = await read('relay-worker/src/lib.rs');
  assert.match(worker, /handle_request\(&mut self\.rendezvous\.borrow_mut\(\)/, 'Worker говорить тим самим протоколом');
  assert.match(worker, /Rendezvous::with_limits\(RendezvousLimits::worker\(\)\)/);
  assert.match(await read('relay-worker/wrangler.toml'), /class_name = "RelayPair"/);
});
