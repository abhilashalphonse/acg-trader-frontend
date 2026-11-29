import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isExecutableProviderQuote,
  waitForExecutableProviderQuote,
  withStaleQuoteRecovery,
} from './ui/pr72-quote-recovery.mjs';

const quote = (overrides = {}) => ({
  symbol: 'BTCUSD', bid: 60000, ask: 60001, receivedAtMs: 10000,
  source: 'twelve-data', isStale: false, sessionOpen: true, ...overrides,
});

test('provider quote matches backend instrument age contract, not a fixed six-second allowance', () => {
  assert.equal(isExecutableProviderQuote(quote(), 5000, 14000), true);
  assert.equal(isExecutableProviderQuote(quote(), 5000, 15001), false);
  assert.equal(isExecutableProviderQuote(quote(), 7000, 16000), true);
  assert.equal(isExecutableProviderQuote(quote({ isStale: true }), 5000, 10100), false);
  // A live reference quote may be available while Forex trading is closed.
  // Only the backend may decide if an order may execute.
  assert.equal(isExecutableProviderQuote(quote({ sessionOpen: false }), 5000, 10100), true);
  assert.equal(isExecutableProviderQuote(quote({ source: 'cached' }), 5000, 10100), false);
  assert.equal(isExecutableProviderQuote(quote({ ask: 59999 }), 5000, 10100), false);
});

test('waits for a new real-provider quote within the deadline', async () => {
  let current = 14000;
  let calls = 0;
  const result = await waitForExecutableProviderQuote({
    getQuote: async () => ++calls === 1 ? quote({ receivedAtMs: 8000 }) : quote({ receivedAtMs: current }),
    symbol: 'BTCUSD', maxQuoteAgeMs: 5000,
    now: () => current, sleep: async ms => { current += ms; }, timeoutMs: 5000,
  });
  assert.equal(calls, 2);
  assert.equal(result.receivedAtMs, 15500);
});

test('retries an explicit stale rejection only after confirming zero mutation', async () => {
  const events = [];
  let attempts = 0;
  const result = await withStaleQuoteRecovery({
    label: 'POST market',
    send: async () => {
      events.push('submit');
      return ++attempts === 1
        ? { status: 503, value: { error: { code: 'QUOTE_STALE' } } }
        : { status: 201, value: { order: { id: 'one' } } };
    },
    assertNoMutation: async () => events.push('verified'),
    waitForQuote: async () => events.push('fresh'),
  });
  assert.deepEqual(events, ['submit', 'verified', 'fresh', 'submit']);
  assert.equal(result.staleRejections, 1);
  assert.equal(result.value.order.id, 'one');
});

test('does not retry when the stale response may already have mutated a trade', async () => {
  let attempts = 0;
  await assert.rejects(withStaleQuoteRecovery({
    label: 'POST close',
    send: async () => { attempts++; return { status: 503, value: { error: { code: 'QUOTE_STALE' } } }; },
    assertNoMutation: async () => { throw Error('order already exists'); },
    waitForQuote: async () => { throw Error('should not wait'); },
  }), /order already exists/);
  assert.equal(attempts, 1);
});

test('does not retry non-stale 503, 409 or ambiguous network timeouts', async () => {
  for (const [status, code] of [[503, 'QUOTE_UNAVAILABLE'], [409, 'COMMAND_IN_PROGRESS']]) {
    let attempts = 0;
    await assert.rejects(withStaleQuoteRecovery({
      label: 'POST market',
      send: async () => { attempts++; return { status, value: { error: { code } } }; },
      assertNoMutation: async () => { throw Error('never called'); },
      waitForQuote: async () => { throw Error('never called'); },
    }), new RegExp(code));
    assert.equal(attempts, 1);
  }
  let attempts = 0;
  await assert.rejects(withStaleQuoteRecovery({
    label: 'POST market',
    send: async () => { attempts++; throw Error('response timeout'); },
    assertNoMutation: async () => { throw Error('never called'); },
    waitForQuote: async () => { throw Error('never called'); },
  }), /response timeout/);
  assert.equal(attempts, 1);
});

test('stays bounded if live provider does not recover', async () => {
  let current = 0;
  let attempts = 0;
  await assert.rejects(withStaleQuoteRecovery({
    label: 'POST close', timeoutMs: 2000, now: () => current,
    send: async () => { attempts++; return { status: 503, value: { error: { code: 'QUOTE_STALE' } } }; },
    assertNoMutation: async () => {},
    waitForQuote: async remaining => { current += remaining; },
  }), /recovery deadline exceeded/);
  assert.equal(attempts, 2);
});

test('fails when fresh quotes never arrive and does not silently accept a stale feed', async () => {
  let current = 10000;
  await assert.rejects(waitForExecutableProviderQuote({
    getQuote: async () => quote({ receivedAtMs: 1000 }),
    symbol: 'BTCUSD', maxQuoteAgeMs: 5000,
    now: () => current, sleep: async ms => { current += ms; }, timeoutMs: 1600,
  }), /did not recover/);
});
