// macOS LaunchAgent entry point. Secrets never appear in the plist or command line.
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir, userInfo } from 'node:os';
import { AI_GATEWAY_FILE, OWNER_APPROVAL_FILE, parseGatewayFile, parseOwnerApproval, runnerEnvironment } from './owner-approval.mjs';

const data = join(homedir(), 'Library', 'Application Support', 'EasyWAR', 'Kombat', 'data');
const adminToken = (await readFile(join(data, 'admin-token'), 'utf8')).trim();
if (!/^[a-f0-9]{64}$/u.test(adminToken)) throw new Error('invalid-local-admin-token');

// A missing or locked Keychain item keeps the real API gate closed.
const keyResult = spawnSync('/usr/bin/security', ['find-generic-password', '-a', userInfo().username,
  '-s', 'EasyWAR.Kombat.AnthropicAPI', '-w'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
const apiKey = keyResult.status === 0 ? keyResult.stdout.trim() : '';
process.env.ANTHROPIC_API_KEY = apiKey;
process.env.KOMBAT_ADMIN_TOKEN = adminToken;
process.env.KOMBAT_LEDGER_PATH = join(data, 'ledger.json');
process.env.KOMBAT_ALLOWED_ORIGINS = 'tauri://localhost';
process.env.KOMBAT_PORT = '8765';
delete process.env.KOMBAT_ENABLE_AFTER_JE_APPROVAL;
delete process.env.KOMBAT_OWNER_BUDGET_APPROVED;
// The gate opens only with the owner's approval file (`kombat-local.mjs approve <usd>`) and a Keychain key.
let approval = null;
try { approval = parseOwnerApproval(await readFile(join(data, OWNER_APPROVAL_FILE), 'utf8')); } catch { approval = null; }
Object.assign(process.env, runnerEnvironment(approval, apiKey));
// Optional Cloudflare AI Gateway (`kombat-local.mjs gateway <url>`); its token, if any, is in Keychain.
delete process.env.KOMBAT_AI_GATEWAY_URL; delete process.env.KOMBAT_AI_GATEWAY_TOKEN;
let gatewayUrl = '';
try { gatewayUrl = parseGatewayFile(await readFile(join(data, AI_GATEWAY_FILE), 'utf8')); } catch { gatewayUrl = ''; }
if (gatewayUrl) {
  process.env.KOMBAT_AI_GATEWAY_URL = gatewayUrl;
  const gatewayKey = spawnSync('/usr/bin/security', ['find-generic-password', '-a', userInfo().username,
    '-s', 'EasyWAR.Kombat.AIGateway', '-w'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
  if (gatewayKey.status === 0 && gatewayKey.stdout.trim()) process.env.KOMBAT_AI_GATEWAY_TOKEN = gatewayKey.stdout.trim();
}

await import('./start.mjs');
