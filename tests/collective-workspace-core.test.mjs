// Синтетичні дані: вигадані імена й ідентифікатори, жодних реальних колективів.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ASSIGNABLE_ROLE_OPTIONS,
  INVITE_TTL_SECONDS,
  MAX_WORKSPACE_FILES,
  ROLE_KEYS,
  assignMemberRole,
  canAssignRole,
  cleanFileContent,
  cleanSingleLine,
  createAuditEntry,
  createCollectiveWorkspace,
  deleteWorkspaceFile,
  formatAuditLine,
  formatInviteCode,
  generateInviteCode,
  issueInviteCode,
  mergeWorkspaceStates,
  normalizeFileKind,
  normalizeRole,
  parseInviteCode,
  redeemInviteCode,
  removeWorkspaceMember,
  rolePermissions,
  saveWorkspaceFile,
} from '../src/workspace/collectives/collective-workspace-core.js';

// Детермінований «генератор» байтів: кожен виклик дає наступне 32-бітне значення зі списку.
function bytesFrom(values) {
  const queue = [...values];
  return () => {
    const v = queue.length ? queue.shift() : 0;
    return new Uint8Array([(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
  };
}

function base() {
  return createCollectiveWorkspace({
    collectiveId: 'coll-test', name: 'Тестовий колектив', founderId: 'm-1', founderName: 'Тест Керівник', now: 1000,
  });
}

function joined(ws, { code, memberId, memberName, now }) {
  return redeemInviteCode(ws, { code, memberId, memberName, now }).workspace;
}

test('normalizeRole: три канонічні ролі, синоніми й помилка на невідоме', () => {
  assert.deepEqual(ROLE_KEYS, ['leader', 'junior_leader', 'user']);
  assert.equal(normalizeRole('owner'), 'leader');
  assert.equal(normalizeRole(' ADMIN '), 'junior_leader');
  assert.equal(normalizeRole('member'), 'user');
  assert.equal(normalizeRole('user', { isFounder: true }), 'leader');
  assert.throws(() => normalizeRole('god'), /Невідома роль/);
  assert.deepEqual(ASSIGNABLE_ROLE_OPTIONS.map(o => o.value), ['user', 'junior_leader']);
});

test('rolePermissions: лише Керівник вилучає учасників і призначає Молодших керівників', () => {
  const leader = rolePermissions('leader');
  const junior = rolePermissions('junior_leader');
  const user = rolePermissions('user');
  assert.ok(leader.canInvite && leader.canAssignJuniorLeader && leader.canRemoveMembers && leader.canDeleteFiles);
  assert.ok(junior.canInvite && junior.canAssignUserRole && junior.canDeleteFiles);
  assert.ok(!junior.canAssignJuniorLeader && !junior.canRemoveMembers);
  assert.ok(user.canCreateFiles && user.canEditAllowedFiles);
  assert.ok(!user.canInvite && !user.canDeleteFiles && !user.canEditAllFiles && !user.canManageTables);
});

test('canAssignRole: Керівника не змінити, другого Керівника не створити, себе не підвищити', () => {
  assert.equal(canAssignRole({ actorRole: 'leader', targetRole: 'user', targetIsFounder: true, newRole: 'user' }).allowed, false);
  assert.equal(canAssignRole({ actorRole: 'leader', targetRole: 'user', newRole: 'leader' }).allowed, false);
  assert.equal(canAssignRole({ actorRole: 'leader', actorId: 'a', targetRole: 'user', targetId: 'a', newRole: 'junior_leader' }).allowed, false);
  assert.equal(canAssignRole({ actorRole: 'leader', actorId: 'a', targetRole: 'user', targetId: 'b', newRole: 'junior_leader' }).allowed, true);
  assert.equal(canAssignRole({ actorRole: 'junior_leader', actorId: 'a', targetRole: 'junior_leader', targetId: 'b', newRole: 'user' }).allowed, false);
  assert.equal(canAssignRole({ actorRole: 'junior_leader', actorId: 'a', targetRole: 'user', targetId: 'b', newRole: 'junior_leader' }).allowed, false);
  assert.equal(canAssignRole({ actorRole: 'junior_leader', actorId: 'a', targetRole: 'user', targetId: 'b', newRole: 'user' }).allowed, true);
  assert.equal(canAssignRole({ actorRole: 'user', actorId: 'a', targetRole: 'user', targetId: 'b', newRole: 'user' }).allowed, false);
});

test('parseInviteCode / formatInviteCode: рівно 6 цифр, пробіли й дефіси дозволені', () => {
  assert.equal(parseInviteCode(' 123 456 '), '123456');
  assert.equal(parseInviteCode('123-456'), '123456');
  assert.equal(formatInviteCode('000042'), '000 042');
  for (const bad of ['12345', '1234567', '12a456', '', null, '123 45б']) {
    assert.throws(() => parseInviteCode(bad), /рівно 6 цифр/);
  }
});

test('generateInviteCode: відкидає значення поза межею вибірки й уже активні коди, доповнює нулями', () => {
  const limit = 0x100000000 - (0x100000000 % 1000000);
  // перше значення поза межею → відкинуто; друге дає 000007 (уже активний) → відкинуто; третє дає 000009.
  const rnd = bytesFrom([limit + 5, 1000007, 2000009]);
  assert.equal(generateInviteCode(rnd, new Set(['000 007'])), '000009');
  assert.throws(() => generateInviteCode(() => new Uint8Array([255, 255, 255, 255]), new Set()), /унікальний 6-значний код/);
  assert.throws(() => generateInviteCode(null), /генератор випадкових байтів/);
});

test('cleanSingleLine / cleanFileContent / normalizeFileKind', () => {
  assert.equal(cleanSingleLine('  Назва   файлу ', 'Назва'), 'Назва файлу');
  assert.throws(() => cleanSingleLine('a\u0007b'), /без керівних знаків/);
  assert.throws(() => cleanSingleLine('x'.repeat(81)), /від 1 до 80/);
  assert.throws(() => cleanSingleLine(42), /введіть текст/);
  assert.equal(cleanFileContent('рядок 1\nрядок 2\tтаб'), 'рядок 1\nрядок 2\tтаб');
  assert.throws(() => cleanFileContent('a‮b'), /без керівних знаків/);
  assert.equal(normalizeFileKind(undefined, 'звіт.xlsx'), 'table');
  assert.equal(normalizeFileKind(undefined, 'нотатка.md'), 'document');
  assert.equal(normalizeFileKind('note', 'щось.xlsx'), 'note');
  assert.equal(normalizeFileKind('невідомо', 'без-розширення'), 'document');
});

test('createAuditEntry / formatAuditLine: лише відомі дії, рядок для людини', () => {
  const e = createAuditEntry({ id: 'log-9', action: 'file_updated', actorId: 'm-2', actorName: 'Тест Юзер', actorRole: 'user', target: 'план.md', details: 'v1 → v2', timestamp: 5 });
  assert.equal(formatAuditLine(e), 'Тест Юзер (Користувач): Оновлено файл у колективному середовищі — «план.md»: v1 → v2');
  assert.throws(() => createAuditEntry({ action: 'hacked', actorName: 'x' }), /Невідомий тип запису журналу/);
  assert.equal(formatAuditLine(null), '');
});

test('createCollectiveWorkspace: творець стає Керівником, перший запис журналу', () => {
  const ws = base();
  assert.equal(ws.members.length, 1);
  assert.equal(ws.members[0].role, 'leader');
  assert.equal(ws.members[0].founder, true);
  assert.equal(ws.auditLog[0].action, 'collective_created');
  assert.equal(ws.nextSeq, 2);
  assert.ok(Object.isFrozen(ws) && Object.isFrozen(ws.members));
  assert.throws(() => createCollectiveWorkspace({ name: '', founderName: 'Х' }), /Назва колективу/);
});

test('запрошення: код видає Керівник або Молодший керівник, вступ за кодом один раз і до строку', () => {
  const ws0 = base();
  const issued = issueInviteCode(ws0, { actorId: 'm-1', randomBytes: bytesFrom([123456]), now: 2000 });
  assert.equal(issued.invite.code, '123456');
  assert.equal(issued.invite.displayCode, '123 456');
  assert.equal(issued.invite.expiresAt, 2000 + INVITE_TTL_SECONDS);
  assert.equal(issued.workspace.auditLog[0].action, 'invite_code_created');

  const ws1 = joined(issued.workspace, { code: '123 456', memberId: 'm-2', memberName: 'Тест Юзер', now: 2100 });
  assert.equal(ws1.members.length, 2);
  assert.equal(ws1.members[1].role, 'user');
  assert.equal(ws1.invites[0].usedBy, 'm-2');
  assert.equal(ws1.auditLog[0].action, 'member_joined_by_code');

  assert.throws(() => redeemInviteCode(ws1, { code: '123456', memberId: 'm-3', memberName: 'Інший', now: 2200 }), /вже використано/);
  assert.throws(() => redeemInviteCode(ws1, { code: '654321', memberId: 'm-3', memberName: 'Інший', now: 2200 }), /Невірний 6-значний код/);
  assert.throws(() => redeemInviteCode(ws1, { code: '123456', memberId: 'm-2', memberName: 'Хтось', now: 2200 }), /вже є учасником/);
  assert.throws(() => redeemInviteCode(ws1, { code: '123456', memberId: 'm-9', memberName: 'тест юзер', now: 2200 }), /таким ім’ям уже є/);

  const expired = issueInviteCode(ws1, { actorId: 'm-1', randomBytes: bytesFrom([111222]), now: 3000, ttlSeconds: 60 });
  assert.throws(() => redeemInviteCode(expired.workspace, { code: '111222', memberId: 'm-3', memberName: 'Запізнілий', now: 3061 }), /Строк дії/);

  // Користувач кодів не видає; Молодший керівник не запрошує на роль Молодшого керівника; Керівника не запросити.
  assert.throws(() => issueInviteCode(ws1, { actorId: 'm-2', randomBytes: bytesFrom([1]), now: 3000 }), /лише Керівник та Молодший керівник/);
  assert.throws(() => issueInviteCode(ws1, { actorId: 'm-1', assignedRole: 'leader', randomBytes: bytesFrom([1]), now: 3000 }), /не може надавати роль Керівника/);
  const ws2 = assignMemberRole(ws1, { actorId: 'm-1', targetId: 'm-2', newRole: 'junior_leader', now: 3100 });
  assert.throws(() => issueInviteCode(ws2, { actorId: 'm-2', assignedRole: 'junior_leader', randomBytes: bytesFrom([1]), now: 3200 }), /лише Керівник колективу/);
  // Активний код не видається повторно: генератор пропускає зайнятий 123456 → бере 123457.
  const first = issueInviteCode(ws2, { actorId: 'm-2', randomBytes: bytesFrom([111222]), now: 3010 });
  const again = issueInviteCode(first.workspace, { actorId: 'm-2', randomBytes: bytesFrom([111222, 123457]), now: 3011 });
  assert.equal(again.invite.code, '123457');
  assert.equal(again.workspace.invites.length, 2, 'використаний код 123456 прибрано зі списку активних');
});

test('ролі й учасники: призначення пише в журнал «було → стало», вилучати може лише Керівник', () => {
  const ws0 = base();
  const i = issueInviteCode(ws0, { actorId: 'm-1', randomBytes: bytesFrom([500500]), now: 10 });
  const ws1 = joined(i.workspace, { code: '500500', memberId: 'm-2', memberName: 'Другий', now: 20 });
  const ws2 = assignMemberRole(ws1, { actorId: 'm-1', targetId: 'm-2', newRole: 'junior_leader', now: 30 });
  assert.equal(ws2.members.find(m => m.id === 'm-2').role, 'junior_leader');
  assert.equal(ws2.auditLog[0].before, 'Користувач');
  assert.equal(ws2.auditLog[0].after, 'Молодший керівник');
  assert.equal(assignMemberRole(ws2, { actorId: 'm-1', targetId: 'm-2', newRole: 'admin', now: 31 }), ws2, 'та сама роль — стан не змінюється');
  assert.throws(() => assignMemberRole(ws2, { actorId: 'm-2', targetId: 'm-1', newRole: 'user', now: 40 }), /Керівника .* змінювати не можна/);
  assert.throws(() => assignMemberRole(ws2, { actorId: 'm-1', targetId: 'm-404', newRole: 'user', now: 40 }), /Учасника немає/);

  const i2 = issueInviteCode(ws2, { actorId: 'm-2', randomBytes: bytesFrom([700700]), now: 50 });
  const ws3 = joined(i2.workspace, { code: '700700', memberId: 'm-3', memberName: 'Третій', now: 60 });
  assert.throws(() => removeWorkspaceMember(ws3, { actorId: 'm-2', targetId: 'm-3', now: 70 }), /лише Керівник колективу/);
  assert.throws(() => removeWorkspaceMember(ws3, { actorId: 'm-1', targetId: 'm-1', now: 70 }), /Керівника колективу вилучити не можна/);
  const ws4 = removeWorkspaceMember(ws3, { actorId: 'm-1', targetId: 'm-3', now: 70 });
  assert.deepEqual(ws4.members.map(m => m.id), ['m-1', 'm-2']);
  assert.equal(ws4.auditLog[0].action, 'member_removed');
});

test('файли: створення, версії, права на редагування за writers, видалення й ліміт', () => {
  const ws0 = base();
  const i = issueInviteCode(ws0, { actorId: 'm-1', randomBytes: bytesFrom([200200, 300300]), now: 1 });
  let ws = joined(i.workspace, { code: '200200', memberId: 'm-2', memberName: 'Автор', now: 2 });
  const i2 = issueInviteCode(ws, { actorId: 'm-1', randomBytes: bytesFrom([300300]), now: 3 });
  ws = joined(i2.workspace, { code: '300300', memberId: 'm-3', memberName: 'Читач', now: 4 });

  const created = saveWorkspaceFile(ws, { actorId: 'm-2', name: 'План.md', content: 'v1', writers: ['m-2'], now: 10 });
  assert.equal(created.created, true);
  assert.equal(created.file.version, 1);
  assert.equal(created.file.kind, 'document');
  assert.deepEqual([...created.file.writers], ['m-2']);
  assert.equal(created.workspace.auditLog[0].action, 'file_created');
  ws = created.workspace;

  // Читач не у writers і не автор → заборона; Керівник редагує все; та сама назва → оновлення тієї ж версії.
  assert.throws(() => saveWorkspaceFile(ws, { actorId: 'm-3', fileId: created.file.id, name: 'План.md', content: 'v2', now: 11 }), /немає прав/);
  const upd = saveWorkspaceFile(ws, { actorId: 'm-1', name: 'план.md', content: 'v2 від керівника', summary: 'Правка', now: 12 });
  assert.equal(upd.created, false);
  assert.equal(upd.file.id, created.file.id);
  assert.equal(upd.file.version, 2);
  assert.equal(upd.file.history.length, 2);
  assert.equal(upd.file.history[0].summary, 'Правка');
  assert.equal(upd.workspace.auditLog[0].before, 'v1 (2 симв.)');
  ws = upd.workspace;

  // Автор відкриває файл усім (writers: []), після чого Читач може редагувати; Читач змінити writers не може.
  ws = saveWorkspaceFile(ws, { actorId: 'm-2', fileId: created.file.id, name: 'План.md', content: 'v3', writers: [], now: 13 }).workspace;
  const byReader = saveWorkspaceFile(ws, { actorId: 'm-3', fileId: created.file.id, name: 'План.md', content: 'v4', writers: ['m-3'], now: 14 });
  assert.equal(byReader.file.version, 4);
  assert.deepEqual([...byReader.file.writers], [], 'список writers Користувач не змінює');
  ws = byReader.workspace;

  // Таблиця за розширенням (kind: null, бо типовий kind 'document' має пріоритет над розширенням) пише table_created;
  // Користувач видаляти не може, Керівник може.
  const tbl = saveWorkspaceFile(ws, { actorId: 'm-3', name: 'облік.csv', kind: null, content: 'a;b\n1;2', now: 15 });
  assert.equal(tbl.file.kind, 'table');
  assert.equal(tbl.workspace.auditLog[0].action, 'table_created');
  ws = tbl.workspace;
  assert.throws(() => deleteWorkspaceFile(ws, { actorId: 'm-3', fileId: tbl.file.id, now: 16 }), /лише Керівник та Молодший керівник/);
  assert.throws(() => deleteWorkspaceFile(ws, { actorId: 'm-1', fileId: 'file-404', now: 16 }), /не знайдено/);
  ws = deleteWorkspaceFile(ws, { actorId: 'm-1', fileId: tbl.file.id, now: 16 });
  assert.equal(ws.files.length, 1);
  assert.equal(ws.auditLog[0].action, 'file_deleted');

  // Ліміт кількості файлів.
  let full = ws;
  for (let n = full.files.length; n < MAX_WORKSPACE_FILES; n += 1) {
    full = saveWorkspaceFile(full, { actorId: 'm-1', name: `файл-${n}.txt`, content: '', now: 100 + n }).workspace;
  }
  assert.equal(full.files.length, MAX_WORKSPACE_FILES);
  assert.throws(() => saveWorkspaceFile(full, { actorId: 'm-1', name: 'зайвий.txt', content: '', now: 999 }), /не більше 100 файлів/);
});

test('mergeWorkspaceStates: учасники, ролі з журналу, новіша версія файлу, видалення перемагає старішу копію', () => {
  const ws0 = base();
  const i = issueInviteCode(ws0, { actorId: 'm-1', randomBytes: bytesFrom([424242]), now: 1 });
  const shared = joined(i.workspace, { code: '424242', memberId: 'm-2', memberName: 'Другий', now: 2 });
  const withFile = saveWorkspaceFile(shared, { actorId: 'm-1', name: 'спільний.md', content: 'v1', now: 3 }).workspace;
  const fileId = withFile.files[0].id;

  // Копія A: Керівник підвищив Другого й оновив файл до v2. Копія B: Другий оновив файл до v2 пізніше (при рівній версії виграє новіший updatedAt).
  const a = saveWorkspaceFile(
    assignMemberRole(withFile, { actorId: 'm-1', targetId: 'm-2', newRole: 'junior_leader', now: 10 }),
    { actorId: 'm-1', fileId, name: 'спільний.md', content: 'A v2', now: 20 },
  ).workspace;
  const b = saveWorkspaceFile(withFile, { actorId: 'm-2', fileId, name: 'спільний.md', content: 'B v2', now: 25 }).workspace;

  const merged = mergeWorkspaceStates(a, b);
  assert.equal(merged.members.find(m => m.id === 'm-2').role, 'junior_leader');
  assert.equal(merged.members.find(m => m.id === 'm-1').role, 'leader');
  assert.equal(merged.files.length, 1);
  assert.equal(merged.files[0].content, 'B v2');
  assert.ok(merged.auditLog.some(e => e.action === 'role_assigned'));
  assert.equal(merged.nextSeq, Math.max(a.nextSeq, b.nextSeq) + 1);
  assert.deepEqual(mergeWorkspaceStates(a, b), mergeWorkspaceStates(a, b), 'детерміновано');

  // Видалення після останньої правки прибирає файл із злитого стану; інший колектив не зливається.
  const deleted = deleteWorkspaceFile(a, { actorId: 'm-1', fileId, now: 30 });
  assert.equal(mergeWorkspaceStates(deleted, b).files.length, 0);
  assert.equal(mergeWorkspaceStates(null, b), b);
  assert.throws(() => mergeWorkspaceStates(a, { ...b, collectiveId: 'other' }), /різні колективи/);
});
