import test from 'node:test';
import assert from 'node:assert/strict';
import { isExecutableProviderQuote, waitForExecutableProviderQuote } from './ui/pr72-quote-recovery.mjs';

test('MT5 acceptance requires fresh streamed BBO and genuine provider event time', () => {
  const now = Date.now();
  const q = {source:'mt5',bid:1.1,ask:1.2,receivedAtMs:now,providerTimestampMs:now,isStale:false};
  const check = (patch={},provider='mt5') => isExecutableProviderQuote({...q,...patch},5000,now,provider);
  assert.equal(check(),true);
  assert.equal(check({source:'mt5-rest'}),false);
  assert.equal(check({source:'twelve-data'}),false);
  assert.equal(check({providerTimestampMs:now-6000}),false);
  assert.equal(check({providerTimestampMs:null}),false);
  assert.equal(check({providerTimestampMs:now+6000}),false);
  assert.equal(check({receivedAtMs:now-6000}),false);
  assert.equal(check({bid:1.3}),false);
  assert.equal(check({isStale:true}),false);
  assert.equal(check({},'unknown'),false);
  assert.equal(check({source:'twelve-data'},'twelve-data'),true);
});
test('waiter passes explicit MT5 source and does not accept a REST quote', async () => {
  let now=100000;
  let calls=0;
  const quote = await waitForExecutableProviderQuote({
    getQuote: async () => ({source:++calls===1?'mt5-rest':'mt5',bid:1,ask:2,providerTimestampMs:now,receivedAtMs:now}),
    symbol:'EURUSD',maxQuoteAgeMs:5000,expectedProvider:'mt5',now:()=>now,sleep:async ms=>{now+=ms;}
  });
  assert.equal(quote.source,'mt5');
  assert.equal(calls,2);
});
