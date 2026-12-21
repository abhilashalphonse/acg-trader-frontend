import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createOrderRecovery } from '../utils/executionReconciliation.js';

export function useOrderRecovery({ accountId, commands, connection, trading, requestSnapshot, refreshHistory, onResolved }) {
  const [view, setView] = useState({});
  const controller = useRef(null);
  const latest = useRef(null);
  const waiting = useRef(null);
  const revision = trading.snapshotRevisionByAccountId?.[accountId] || 0;
  useLayoutEffect(() => {
    latest.current = { commands, requestSnapshot, revision, onResolved };
    const pending = waiting.current;
    if (pending?.accountId === accountId && revision > pending.revision) pending.finish(true);
  });

  useLayoutEffect(() => {
    if (!accountId) return;
    function refresh() {
      // A sent websocket frame alone is insufficient. Wait for the reducer
      // to replace this account's positions, pending orders and fills.
      return new Promise(resolve => {
        const finish = ok => {
          clearTimeout(timeout);
          waiting.current = null;
          if (ok) refreshHistory();
          resolve(ok);
        };
        const timeout = setTimeout(() => finish(false), 8000);
        waiting.current = { accountId, revision: latest.current.revision, finish };
        try {
          if (latest.current.requestSnapshot([accountId]) === false) finish(false);
        } catch { finish(false); }
      });
    }
    const session = createOrderRecovery({
      accountId, refresh, current: () => controller.current === session,
      notify: result => {
        setView(result);
        if (result.outcome) latest.current.onResolved(result);
      },
      commands: {
        executionStatus: ref => latest.current.commands.executionStatus(ref),
        finalizeExecution: ref => latest.current.commands.finalizeExecution(ref),
      },
    });
    controller.current = session;
    const resume = () => { if (!document.hidden) session.check(); };
    const sync = event => {
      if (event.key === session.key || event.key === null) {
        session.check();
      }
    };
    window.addEventListener('storage', sync);
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', resume);
    session.check();
    return () => {
      session.stop();
      controller.current = null;
      waiting.current?.finish(false);
      window.removeEventListener('storage', sync);
      window.removeEventListener('online', resume);
      window.removeEventListener('pageshow', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [accountId, refreshHistory, requestSnapshot]);

  useLayoutEffect(() => {
    if (connection.status === 'ready') controller.current?.check();
  }, [connection.status]);

  const submit = useCallback(input => {
    if (controller.current?.accountId !== input.accountId || input.accountId !== accountId) throw new Error('Trading account changed.');
    return controller.current.submit(input);
  }, [accountId]);
  const check = useCallback(() => controller.current?.check(), []);
  const unverifiable = useCallback(() => {
    if (controller.current?.accountId === accountId) return controller.current.unverifiable();
  }, [accountId]);
  return { unverifiable, view: view.accountId === accountId ? view : {}, submit, check };
}
