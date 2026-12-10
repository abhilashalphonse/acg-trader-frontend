import test from 'node:test';
import assert from 'node:assert/strict';
import { executePositionClose } from '../src/utils/positionCloseRecovery.js';

function fixture(positionId) {
  const calls = [];
  const command = { accountId: 'account', clientOrderId: 'close-order', volume: '0.5', expectedOpenVolume: '1' };
  const context = {
    accountId: 'account',
    positionId,
    percentage: 50,
    prepare: () => { calls.push('prepare'); return command; },
    submit: async submitted => {
      assert.deepEqual(submitted, command);
      calls.push('timeout');
      throw Object.assign(new Error('timeout'), { code: 'REQUEST_TIMEOUT' });
    },
    findOrder: async () => { throw new Error('unexpected history lookup'); },
    refresh: () => calls.push('refresh'),
  };
  return { calls, command, context };
}

test('retries an unchanged close only after checking the original order', async () => {
  const { calls, command, context } = fixture('retry');
  await assert.rejects(executePositionClose(context), /outcome is pending/);
  const result = await executePositionClose({
    ...context,
    findOrder: async key => { assert.equal(key, command.clientOrderId); calls.push('lookup'); return null; },
    submit: async submitted => { assert.deepEqual(submitted, command); calls.push('submit'); return { order: { id: 'one' } }; },
  });
  assert.equal(result.order.id, 'one');
  assert.deepEqual(calls, ['prepare', 'timeout', 'refresh', 'lookup', 'submit']);
});

test('a confirmed partial close is returned without submitting another trade', async () => {
  const { context } = fixture('confirmed');
  await assert.rejects(executePositionClose(context), /outcome is pending/);
  const result = await executePositionClose({
    ...context,
    findOrder: async () => ({ id: 'filled' }),
    submit: async () => { assert.fail('would close twice'); },
  });
  assert.deepEqual(result, { order: { id: 'filled' }, reconciled: true });
});

test('a different close size waits for the unresolved command to be checked', async () => {
  const { context } = fixture('changed');
  await assert.rejects(executePositionClose(context), /outcome is pending/);
  await assert.rejects(executePositionClose({
    ...context,
    percentage: 100,
    findOrder: async () => null,
    submit: async () => { assert.fail('would submit a different close'); },
  }), /previous 50% close is awaiting confirmation/);
});


test('a replay refreshes the account snapshot after returning the original receipt', async () => {
  const { calls, context } = fixture('replay');
  await assert.rejects(executePositionClose(context), /outcome is pending/);
  const result = await executePositionClose({
    ...context,
    findOrder: async () => null,
    submit: async () => ({ idempotentReplay: true, order: { id: 'filled' } }),
  });
  assert.equal(result.idempotentReplay, true);
  assert.deepEqual(calls, ['prepare', 'timeout', 'refresh', 'refresh']);
});
