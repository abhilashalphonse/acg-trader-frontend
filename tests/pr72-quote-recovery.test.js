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

test('FX conversion 409 retries only after no persisted trade and a verified new FX quote', async () => {
  let attempts = 0;
  const events = [];
  const result = await withStaleQuoteRecovery({
    label: 'EUR market order',
    send: async () => {
      events.push('submit');
      attempts++;
      return attempts === 1
        ? { status: 409, value: { error: { code: 'ACCOUNT_CURRENCY_CONVERSION_UNAVAILABLE' } } }
        : { status: 201, value: { order: { id: 'eur-order' } } };
    },
    assertNoMutation: async () => events.push('zero persisted orders'),
    waitForQuote: async () => { throw Error('not a stale instrument quote'); },
    waitForFxQuote: async () => events.push('fresh EURUSD verified under 5 seconds'),
  });
  assert.deepEqual(events, [
    'submit', 'zero persisted orders', 'fresh EURUSD verified under 5 seconds', 'submit',
  ]);
  assert.equal(result.fxRejections, 1);
  assert.equal(result.staleRejections, 0);
});

test('a currency-conversion 409 without FX authorization must not retry', async () => {
  let attempts = 0;
  await assert.rejects(withStaleQuoteRecovery({
    label: 'USD market order',
    send: async () => {
      attempts++;
      return { status: 409, value: { error: { code: 'ACCOUNT_CURRENCY_CONVERSION_UNAVAILABLE' } } };
    },
    assertNoMutation: async () => { throw Error('must not look up history'); },
    waitForQuote: async () => { throw Error('must not poll FX'); },
  }), /ACCOUNT_CURRENCY_CONVERSION_UNAVAILABLE/);
  assert.equal(attempts, 1);
});

test('FX conversion rejection cannot retry after an ambiguous persistence state', async () => {
  let attempts = 0;
  await assert.rejects(withStaleQuoteRecovery({
    label: 'EUR close',
    send: async () => {
      attempts++;
      return { status: 409, value: { error: { code: 'ACCOUNT_CURRENCY_CONVERSION_UNAVAILABLE' } } };
    },
    assertNoMutation: async () => { throw Error('potential persisted order'); },
    waitForQuote: async () => {},
    waitForFxQuote: async () => { throw Error('never retry after a mutation'); },
  }), /potential persisted order/);
  assert.equal(attempts, 1);
});

test('conversion rejection remains bounded even with repeatedly fresh FX reads', async () => {
  let attempts = 0;
  await assert.rejects(withStaleQuoteRecovery({
    label: 'EUR market order',
    send: async () => {
      attempts++;
      return { status: 409, value: { error: { code: 'ACCOUNT_CURRENCY_CONVERSION_UNAVAILABLE' } } };
    },
    assertNoMutation: async () => {},
    waitForQuote: async () => {},
    waitForFxQuote: async () => {},
  }), /recovery deadline exceeded/);
  assert.equal(attempts, 5);
});

test('FX quote must meet five-second conversion policy, not its looser instrument policy', () => {
  assert.equal(isExecutableProviderQuote(quote({ symbol:'EURUSD', receivedAtMs:10000 }), 25000, 16000), true);
  assert.equal(isExecutableProviderQuote(quote({ symbol:'EURUSD', receivedAtMs:10000 }), 2000, 16000), false);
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


test('authenticated recovery re-reads real provider quotes and is bounded', async () => {
  let now=10000, refreshed=0, reads=0;
  const recovered=await waitForExecutableProviderQuote({
    symbol:'BTCUSD',maxQuoteAgeMs:5000,now:()=>now,timeoutMs:3000,
    sleep:async ms=>{now+=ms;},
    getQuote:async()=>{reads++;return refreshed?quote({receivedAtMs:now}):null;},
    refreshQuote:async(symbol,budget)=>{assert.equal(symbol,'BTCUSD');assert.ok(budget<=3000);refreshed++;},
  });
  assert.equal(refreshed,1);assert.equal(reads,2);assert.equal(recovered.receivedAtMs,10000);
  refreshed=0;
  await assert.rejects(waitForExecutableProviderQuote({
    symbol:'BTCUSD',maxQuoteAgeMs:5000,now:()=>now,timeoutMs:11000,
    sleep:async ms=>{now+=ms;},getQuote:async()=>quote({isStale:true}),
    refreshQuote:async()=>{refreshed++;return quote({receivedAtMs:now});},
  }),/did not recover/);
  assert.equal(refreshed,2);
});


test('MT5 acceptance requires genuine streaming source and fresh provider event time', () => {
  const now=100000;
  const native={source:'mt5',bid:60000,ask:60001,receivedAtMs:now,providerTimestampMs:now,isStale:false};
  const ok=patch=>isExecutableProviderQuote({...native,...patch},5000,now,'mt5');
  assert.equal(ok({}),true);
  for(const patch of [{source:'mt5-rest'},{source:'twelve-data'},{providerTimestampMs:null},{providerTimestampMs:now-6000},{providerTimestampMs:now+6000},{receivedAtMs:now-6000},{bid:60002},{isStale:true}])assert.equal(ok(patch),false);
});
test('MT5 waiter rejects REST snapshots and accepts only genuine streaming ticks',async()=>{
 let now=100000,calls=0;
 const result=await waitForExecutableProviderQuote({symbol:'BTCUSD',expectedProvider:'mt5',maxQuoteAgeMs:5000,now:()=>now,sleep:async ms=>{now+=ms;},getQuote:async()=>({source:++calls===1?'mt5-rest':'mt5',bid:1,ask:2,providerTimestampMs:now,receivedAtMs:now})});
 assert.equal(result.source,'mt5');assert.equal(calls,2);
});
