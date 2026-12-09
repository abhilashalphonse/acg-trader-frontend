import test from 'node:test';
import assert from 'node:assert/strict';
import { isExecutableProviderQuote } from './pr72-quote-recovery.mjs';

test('explicit Bybit provider preserves source, quote and freshness checks', () => {
  const now=Date.now();
  const q={symbol:'BTCUSD',source:'bybit-inverse',bid:100,ask:101,receivedAtMs:now,isStale:false};
  const check=(patch={},provider='bybit',symbol='BTCUSD')=>isExecutableProviderQuote({...q,...patch},5000,now,provider,symbol);
  assert.equal(check(),true);
  assert.equal(check({source:'bybit-linear'}),false);
  assert.equal(check({source:'bybit-rest'}),false);
  assert.equal(check({source:'twelve-data'}),false);
  assert.equal(check({isStale:true}),false);
  assert.equal(check({receivedAtMs:now-6000}),false);
  assert.equal(check({bid:102}),false);
  assert.equal(check({source:'bybit-linear',symbol:'EURUSD'},'bybit','EURUSD'),true);
  assert.equal(check({},'twelve-data'),false);
  assert.equal(check({source:'twelve-data'},'twelve-data'),true);
});
