export const mobileRecoveryKey = accountId => `acg-mobile-v4-recovery:${accountId}`;

const keyPattern = /^(open|pending)-(?:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}|\d{13}-[a-z0-9]{1,10})$/;
const finalStates = new Set(['EXECUTED', 'PENDING_ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'CONFIRMED_NOT_EXECUTED']);

export function recoveryReference(accountId, raw) {
  try {
    const saved = JSON.parse(raw);
    if (!accountId || saved?.accountId !== accountId || typeof saved.clientOrderId !== 'string') return null;
    const match = keyPattern.exec(saved.clientOrderId);
    if (!match) return null;
    const scope = match[1] === 'open' ? 'MARKET_OPEN' : 'PENDING_CREATE';
    if ('scope' in saved && saved.scope !== scope) return null;
    return { accountId, clientOrderId: saved.clientOrderId, scope, ...(saved.conflict && { conflict: true }) };
  } catch {
    return null;
  }
}

export async function findMobileExecutionOutcome({ recovery, commands, current }) {
  const matches = data => data?.accountId === recovery.accountId &&
    data.clientOrderId === recovery.clientOrderId && data.scope === recovery.scope;
  let data = await commands.executionStatus(recovery);
  if (!matches(data) || !current()) return 'CONFLICT';
  if (data.state === 'UNKNOWN' && data.canFinalize === true) {
    // No original order payload is stored or sent through this operation.
    data = await commands.finalizeExecution(recovery);
  }
  if (!matches(data) || !current() || (data.state === 'PENDING_ACCEPTED' && recovery.scope !== 'PENDING_CREATE')) return 'CONFLICT';
  if (finalStates.has(data.state)) return data.state;
  return data.state === 'CONFLICT' ? 'CONFLICT' : 'UNKNOWN';
}
