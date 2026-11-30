import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tradingReducer, initialTradingState } from '../src/store/tradingReducer.js';
import { displayQuoteBook, rememberDisplayQuote, rememberDisplayQuotes } from '../src/utils/marketDisplayQuote.js';

const fresh={symbol:'EURUSD',bid:1.07321,ask:1.07334,last:1.07327,receivedAtMs:2000};
const old={symbol:'EURUSD',bid:1.071,ask:1.072,last:1.0715,receivedAtMs:1000};

test('last-valid cache rejects absent, zero, one-sided, crossed and nonnumeric quotes',()=>{
 let history=rememberDisplayQuotes({},[fresh]);
 assert.deepEqual(history.EURUSD,{bid:1.07321,ask:1.07334,last:1.07327,receivedAtMs:2000});
 assert.equal(rememberDisplayQuote(history,{symbol:'EURUSD',bid:null,ask:null,last:null}),history);
 assert.equal(rememberDisplayQuote(history,{symbol:'EURUSD',bid:0,ask:1,last:null}),history);
 assert.equal(rememberDisplayQuote(history,{symbol:'EURUSD',bid:1.1,ask:1.0,last:null}),history);
 assert.equal(rememberDisplayQuote(history,{symbol:'EURUSD',bid:1.1,ask:1.0,last:1.2}),history);
 assert.equal(rememberDisplayQuote(history,{symbol:'EURUSD',bid:1.1,ask:undefined,last:'—'}),history);
 assert.equal(rememberDisplayQuote(history,old),history);
 assert.deepEqual(displayQuoteBook({bid:null,ask:1.2}),null);
 assert.deepEqual(displayQuoteBook({bid:1.2,ask:1.1}),null);
 const next=rememberDisplayQuote(history,{symbol:'EURUSD',bid:1.074,ask:1.0742,receivedAtMs:3000});
 assert.deepEqual(next.EURUSD,{bid:1.074,ask:1.0742,last:1.07327,receivedAtMs:3000});
 assert.deepEqual(history.EURUSD,{bid:1.07321,ask:1.07334,last:1.07327,receivedAtMs:2000});
});
test('quote ingestion preserves display history independently of the raw execution stream',()=>{
 let state=tradingReducer(initialTradingState,{type:'market/quotes',payload:[fresh]});
 assert.equal(state.market.quotesBySymbol.EURUSD.bid,fresh.bid);
 assert.equal(state.market.displayQuotesBySymbol.EURUSD.bid,fresh.bid);
 state=tradingReducer(state,{type:'market/quotes',payload:[{symbol:'EURUSD',bid:null,ask:null,last:null,isStale:true}]});
 assert.equal(state.market.quotesBySymbol.EURUSD.bid,null);
 assert.equal(state.market.displayQuotesBySymbol.EURUSD.bid,fresh.bid);
 state=tradingReducer(state,{type:'socket/envelope',payload:{type:'market.quote',data:{symbol:'EURUSD',bid:1.2,ask:1.1,isStale:true}}});
 assert.equal(state.market.quotesBySymbol.EURUSD.bid,1.2);
 assert.equal(state.market.displayQuotesBySymbol.EURUSD.bid,fresh.bid);
 state=tradingReducer(state,{type:'socket/envelope',payload:{type:'market.tick',data:{symbol:'EURUSD',bid:1.074,ask:1.0741,last:1.07405}}});
 assert.equal(state.market.displayQuotesBySymbol.EURUSD.bid,1.074);
 assert.equal(state.market.quotesBySymbol.EURUSD.bid,1.074);
 state=tradingReducer(state,{type:'connection/reset'});
 assert.deepEqual(state.market.displayQuotesBySymbol,{});
});
test('all watchlist layouts use display cache, without replacing executable price fields',()=>{
 const hook=readFileSync(new URL('../src/hooks/useMarketData.js',import.meta.url),'utf8');
 assert.match(hook,/displayBid: displayQuote\?\.bid/);
 assert.match(hook,/displayAsk: displayQuote\?\.ask/);
 assert.match(hook,/bid: formatPrice\(quote\?\.bid, digits\)/);
 assert.match(hook,/ask: formatPrice\(quote\?\.ask, digits\)/);
 assert.match(hook,/if \(value === null \|\| value === undefined/);
 const desktop=readFileSync(new URL('../src/components/trading-v2/desktop/DesktopWatchlist.jsx',import.meta.url),'utf8');
 assert.match(desktop,/data-display-price-source=\{presentation.priceSource\}/);
 assert.match(desktop,/Loading prices/);
 const mobile=readFileSync(new URL('../src/components/trading-v2/MobileInstrumentSheet.jsx',import.meta.url),'utf8');
 assert.match(mobile,/Last price/);
 assert.match(mobile,/displayLast/);
 const legacy=readFileSync(new URL('../src/components/trading-v2/WatchlistSection.jsx',import.meta.url),'utf8');
 assert.match(legacy,/displayBook/);
});
