import assert from 'node:assert/strict';
import test from 'node:test';
import { localPaths, launchAgentPlist } from '../script/kombat-local.mjs';
import { createKombatProxy } from '../server/kombat/proxy.mjs';

test('macOS deployment separates runtime from private budget and admin data', () => {
  const paths = localPaths('/Users/tester');
  assert.equal(paths.data, '/Users/tester/Library/Application Support/EasyWAR/Kombat/data');
  assert.equal(paths.runtime, '/Users/tester/Library/Application Support/EasyWAR/Kombat/runtime');
  assert.equal(paths.plist, '/Users/tester/Library/LaunchAgents/com.hellwikcoop.easywar.kombat.plist');
  assert.notEqual(paths.data, paths.runtime);
});

test('LaunchAgent contains no key, admin token or budget credentials', () => {
  const plist = launchAgentPlist('/usr/local/bin/node', '/Users/tester/Kombat/runtime/server/kombat/local-runner.mjs');
  assert.match(plist, /<key>RunAtLoad<\/key><true\/>/u);
  assert.match(plist, /<key>KeepAlive<\/key><true\/>/u);
  assert.match(plist, /<key>StandardErrorPath<\/key><string>\/dev\/null<\/string>/u);
  assert.doesNotMatch(plist, /ANTHROPIC_API_KEY|KOMBAT_ADMIN_TOKEN|sk-ant-|admin-token|ledger\.json/u);
  assert.match(launchAgentPlist('/node', '/some/<unsafe>&path'), /&lt;unsafe&gt;&amp;path/u);
});

test('disabled proxy can start without a provider key, but an approved gate requires one', () => {
  const config = { ledger: { state: {} }, apiKey: '', adminToken: 'a'.repeat(64) };
  assert.doesNotThrow(() => createKombatProxy(config));
  assert.throws(() => createKombatProxy({ ...config, allowEnable: true }), /proxy-not-configured/u);
});

test('owner approval opens the gate only with a valid budget file and a Keychain key', async () => {
  const { approvalRecord, parseOwnerApproval, runnerEnvironment } = await import('../server/kombat/owner-approval.mjs');
  const record = approvalRecord('50', new Date('2026-12-05T19:00:00Z'));
  assert.deepEqual(record, { version: 1, budgetCents: 5000, approvedAt: '2026-12-05T19:00:00.000Z' });
  for (const bad of ['0', '0.5', '101', '-5', '1e2', '20.555', '', undefined]) assert.throws(() => approvalRecord(bad), /invalid-budget/u);
  assert.deepEqual(parseOwnerApproval(JSON.stringify(record)), record);
  for (const bad of ['', '{', '{"version":1,"budgetCents":20000,"approvedAt":"2026-12-05T19:00:00Z"}',
    JSON.stringify({ ...record, apiKey: 'synthetic' }), JSON.stringify({ ...record, approvedAt: 'never' })]) {
    assert.equal(parseOwnerApproval(bad), null);
  }
  assert.deepEqual(runnerEnvironment(null, 'synthetic-key'), { KOMBAT_BUDGET_CENTS: '200' });
  assert.deepEqual(runnerEnvironment(record, ''), { KOMBAT_BUDGET_CENTS: '5000', KOMBAT_OWNER_BUDGET_APPROVED: '1' });
  assert.deepEqual(runnerEnvironment(record, 'synthetic-key'),
    { KOMBAT_BUDGET_CENTS: '5000', KOMBAT_OWNER_BUDGET_APPROVED: '1', KOMBAT_ENABLE_AFTER_JE_APPROVAL: '1' });
});

test('AI Gateway file holds only the address; anything else is ignored', async () => {
  const { parseGatewayFile } = await import('../server/kombat/owner-approval.mjs');
  assert.equal(parseGatewayFile('{"url":"https://gateway.ai.cloudflare.com/v1/x/y/anthropic/v1/messages"}'),
    'https://gateway.ai.cloudflare.com/v1/x/y/anthropic/v1/messages');
  for (const bad of ['', '{', '{"url":1}', '{"url":"u","token":"synthetic"}']) assert.equal(parseGatewayFile(bad), '');
});
