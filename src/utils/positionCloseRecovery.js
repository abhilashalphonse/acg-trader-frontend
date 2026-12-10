import { isAmbiguousExecutionError } from './executionReconciliation.js';

const pendingCloses = new Map();
const MAX_RETRY_AGE_MS = 24 * 60 * 60 * 1000;

function readPending(key) {
  try {
    return pendingCloses.get(key) || JSON.parse(globalThis.sessionStorage.getItem(key));
  } catch {
    return pendingCloses.get(key);
  }
}

function writePending(key, pending) {
  if (pending) pendingCloses.set(key, pending);
  else pendingCloses.delete(key);
  try {
    if (pending) globalThis.sessionStorage.setItem(key, JSON.stringify(pending));
    else globalThis.sessionStorage.removeItem(key);
  } catch {
    // Keep recovery available in this tab when browser storage is disabled.
  }
}

function mayHaveExecuted(error) {
  return isAmbiguousExecutionError(error) || error?.code === 'INVALID_RESPONSE' || error?.status >= 500;
}

export async function executePositionClose({ accountId, positionId, percentage, prepare, submit, findOrder, refresh }) {
  const key = `acg:pending-close:${accountId}:${positionId}`;
  const prior = readPending(key);
  const pending = prior || { command: prepare(), percentage, createdAt: Date.now() };
  const clear = () => {
    if (readPending(key)?.command.clientOrderId === pending.command.clientOrderId) writePending(key, null);
  };
  if (prior) {
    // A refreshed position alone cannot distinguish this command from another close.
    // The same key and expected volume make a subsequent submission conditional.
    let order;
    try {
      order = await findOrder(prior.command.clientOrderId);
    } catch (error) {
      refresh();
      throw new Error('Unable to verify the previous close. Check again before submitting another close.', { cause: error });
    }
    if (order) {
      clear();
      refresh();
      if (percentage !== prior.percentage) {
        throw new Error('The previous close was confirmed. Review the updated position before submitting another close.');
      }
      return { order, reconciled: true };
    }
    if (Date.now() - prior.createdAt >= MAX_RETRY_AGE_MS) {
      clear();
      refresh();
      throw new Error('The previous close could not be confirmed. Review the current position and its order history.');
    }
    if (percentage !== prior.percentage) {
      throw new Error(`The previous ${prior.percentage}% close is awaiting confirmation. Select that close size to check it first.`);
    }
  } else {
    writePending(key, pending);
  }

  try {
    const result = await submit(pending.command);
    clear();
    if (result?.idempotentReplay) refresh();
    return result;
  } catch (error) {
    refresh();
    if (mayHaveExecuted(error) || (prior && [401, 403, 429].includes(error?.status))) {
      throw new Error('The close outcome is pending. Select the same close size to check it before retrying.', { cause: error });
    }
    clear();
    throw error;
  }
}
