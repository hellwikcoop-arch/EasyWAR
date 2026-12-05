// Owner (JE) approval for real Anthropic calls from the local macOS service.
// The file holds only the approved budget and a timestamp: never keys or tokens.
export const OWNER_APPROVAL_FILE = 'owner-approval.json';
export const MAX_OWNER_BUDGET_USD = 100;

export function approvalRecord(usdText, now = new Date()) {
  if (typeof usdText !== 'string' || !/^\d{1,3}(\.\d{1,2})?$/u.test(usdText)) throw new Error('invalid-budget');
  const budgetCents = Math.round(Number(usdText) * 100);
  if (!Number.isSafeInteger(budgetCents) || budgetCents < 100 || budgetCents > MAX_OWNER_BUDGET_USD * 100) throw new Error('invalid-budget');
  return { version: 1, budgetCents, approvedAt: now.toISOString() };
}

// Anything unreadable or malformed means "not approved": the gate stays closed.
export function parseOwnerApproval(text) {
  try {
    const value = JSON.parse(text);
    if (!value || value.version !== 1 || Object.keys(value).sort().join(',') !== 'approvedAt,budgetCents,version') return null;
    if (!Number.isSafeInteger(value.budgetCents) || value.budgetCents < 100 || value.budgetCents > MAX_OWNER_BUDGET_USD * 100) return null;
    if (typeof value.approvedAt !== 'string' || Number.isNaN(Date.parse(value.approvedAt))) return null;
    return value;
  } catch { return null; }
}

export function runnerEnvironment(approval, apiKey) {
  if (!approval) return { KOMBAT_BUDGET_CENTS: '200' };
  return { KOMBAT_BUDGET_CENTS: String(approval.budgetCents), KOMBAT_OWNER_BUDGET_APPROVED: '1',
    ...(apiKey ? { KOMBAT_ENABLE_AFTER_JE_APPROVAL: '1' } : {}) };
}

export const AI_GATEWAY_FILE = 'ai-gateway.json';

// Only the gateway address is stored in the file; the optional gateway token lives in Keychain.
export function parseGatewayFile(text) {
  try {
    const value = JSON.parse(text);
    if (!value || Object.keys(value).join(',') !== 'url' || typeof value.url !== 'string') return '';
    return value.url;
  } catch { return ''; }
}
