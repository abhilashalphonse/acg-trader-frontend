import { mobileRecoveryKey, recoveryReference, findMobileExecutionOutcome } from './mobileExecutionRecovery.js';

const AMBIGUOUS_EXECUTION_CODES = new Set(['REQUEST_TIMEOUT', 'NETWORK_ERROR', 'COMMAND_IN_PROGRESS']);

export function isAmbiguousExecutionError(error) {
  return AMBIGUOUS_EXECUTION_CODES.has(String(error?.code || ''));
}

function paused(accountId, clientOrderId, cause) {
  return Object.assign(new Error('Execution status is unknown. New orders remain paused to prevent duplicate execution.'), {
    code: 'EXECUTION_STATUS_UNKNOWN', accountId, clientOrderId, cause,
  });
}

function accepted(result, ref) {
  const order = result?.order;
  if (!order?.id || order.clientOrderId !== ref.clientOrderId || order.accountId !== ref.accountId || order.targetPositionId) return false;
  return ref.scope === 'MARKET_OPEN'
    ? order.type === 'MARKET' && order.status === 'FILLED'
    : ['LIMIT', 'STOP', 'STOP_LIMIT'].includes(order.type) && ['ACCEPTED', 'PENDING', 'TRIGGERED', 'FILLED'].includes(order.status);
}

// One instance per mounted account. The synchronous guard handles repeated
// taps. A Web Lock serializes the read/write pair across same-origin tabs
// and is automatically relinquished if the submitting page terminates.
export function createOrderRecovery({ accountId, commands, refresh, notify, current,
  storage = () => window.localStorage, locks = () => navigator.locks }) {
  const key = mobileRecoveryKey(accountId);
  let submitting = false;
  let checking = null;
  let observed = null;
  let attempts = 0;
  let timer;
  let stopped = false;
  const active = () => !stopped && current();
  const read = () => storage().getItem(key);
  const own = raw => active() && read() === raw;
  const update = state => { if (active()) notify({ accountId, ...state }); };
  const cancel = () => clearTimeout(timer);
  function wait(ref, conflict = false) {
    if (!active()) return;
    cancel();
    const support = conflict || attempts >= 6;
    update({ blocked: true, support, reference: ref?.clientOrderId?.slice(-10) || ('acct-' + String(accountId).slice(-6)) });
    if (conflict) return;
    const seconds = [1, 2, 3, 5, 10, 15, 30][Math.min(attempts++, 6)];
    timer = setTimeout(check, seconds * 1000);
  }

  async function submit({ clientOrderId, submit: send }) {
    if (submitting || checking || !active()) throw paused(accountId);
    submitting = true;
    try {
      if (!locks()?.request) throw new Error('Secure browser storage is required to submit orders.');
      return await locks().request(key, { ifAvailable: true }, async lock => {
        if (!lock || !active() || observed !== null || read() !== null) {
          wait(null);
          throw paused(accountId);
        }
        const ref = recoveryReference(accountId, JSON.stringify({ accountId, clientOrderId }));
        if (!ref) throw new Error('Cannot safely identify this order.');
        const raw = JSON.stringify(ref);
        storage().setItem(key, raw);
        observed = raw;
        if (!own(raw)) {
          wait(ref);
          throw paused(accountId, clientOrderId);
        }
        try {
          const result = await send();
          if (!accepted(result, ref) || !own(raw)) throw paused(accountId, clientOrderId);
          storage().removeItem(key);
          observed = null;
          return result;
        } catch (error) {
          // A timeout, proxy response, incomplete success, or duplicate-key
          // error is never evidence that a command did not commit.
          if (error?.code === 'IDEMPOTENCY_KEY_REUSED' && own(raw)) {
            // The matching ID could describe a different intent. Preserve
            // this conflict on reload instead of accepting its order.
            observed = JSON.stringify({ ...ref, conflict: true });
            storage().setItem(key, observed);
            wait(ref, true);
            throw paused(accountId, clientOrderId, error);
          }
          wait(ref);
          // Keep the original validation message while recovery establishes
          // a durable outcome, including rejections before reservation.
          if ([400, 403, 422].includes(error?.status) && !isAmbiguousExecutionError(error)) throw error;
          throw paused(accountId, clientOrderId, error);
        }
      });
    } finally {
      submitting = false;
    }
  }

  async function reconcile() {
    cancel();
    let ref;
    try {
      const raw = read();
      // Another tab removing storage is a wakeup, not proof. Independently
      // resolve an observed intent before enabling this tab again.
      if (raw !== null) observed = raw;
      if (observed === null) {
        update({ blocked: false });
        return;
      }
      ref = recoveryReference(accountId, observed);
      if (!ref || ref.conflict || !locks()?.request) return wait(ref, true);
      update({ blocked: true, checking: true });
      await locks().request(key, { ifAvailable: true }, async lock => {
        if (!lock || !own(raw)) return wait(ref);
        const state = await findMobileExecutionOutcome({ recovery: ref, commands, current: () => own(raw) });
        if (!own(raw) || state === 'UNKNOWN') return wait(ref);
        if (state === 'CONFLICT') return wait(ref, true);
        if (!await refresh() || !own(raw)) return wait(ref);
        if (raw !== null) storage().removeItem(key);
        observed = null;
        attempts = 0;
        update({ blocked: false, outcome: state, clientOrderId: ref.clientOrderId });
      });
    } catch {
      wait(ref);
    }
  }

  function check() {
    if (!active() || submitting) return;
    if (!checking) checking = reconcile().finally(() => { checking = null; });
    return checking;
  }

  async function unverifiable() {
    // A malformed amendment has no placement ID. Preserve the existing
    // support lock without replacing any concurrent placement.
    try {
      await locks().request(key, () => {
        if (read() === null) storage().setItem(key, JSON.stringify({ accountId, clientOrderId: null }));
      });
    } finally {
      wait(null, true);
    }
  }

  return { accountId, submit, check, unverifiable, key, stop() { stopped = true; cancel(); } };
}
