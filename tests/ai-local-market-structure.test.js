import test from 'node:test';
import assert from 'node:assert/strict';
import {marketStructureAnnotations} from '../src/components/ai/localMarketStructure.js';
import {chartDrawingCandidates,buildLocalDrawingReceipt} from '../src/components/ai/localChartDrawing.js';
import {chartDrawingCommand} from '../src/components/ai/chartDrawingCommand.js';
import {normalizeAnnotationGeometry} from '../src/components/ai/chartDrawingGeometry.js';
const step=3600,start=1577836800;
const rows=[[100,103,99,102],[102,105,101,104],[104,104.5,101,102],[102,106,101.5,104],[104,104.5,102.5,103.5],[103.5,111,103,110],[110,112,109,111],[111,111.5,107,108],[108.5,110,108,109],[109,110,104,105],[105,107,104.5,106]];
const candles=rows.map(([open,high,low,close],i)=>({time:start+i*step,open,high,low,close,complete:true,synthetic:false}));
const t=i=>start+i*step;
const detect=b=>marketStructureAnnotations(b,step);
const candidates=(command,b=candles)=>chartDrawingCandidates({candles:b,step,command});
const geometry=g=>({kind:g.kind,type:g.type,a:g.a,b:g.b,fromTime:g.fromTime,toTime:g.toTime,lower:g.lower,upper:g.upper,label:g.label});
test('confirmed swing, wick sweep, BOS, CHoCH and displacement MSS use exact observed geometry',()=>{
 const found=detect(candles);
 const lines=found.filter(g=>g.type==='trendline');
 assert.deepEqual(lines.map(g=>[g.kind,g.a.time,g.b.time,g.a.price,g.b.price,g.label]),[
  ['SWEEP',t(1),t(3),105,105,'Buy-side sweep'],
  ['BOS',t(3),t(5),106,106,'Bullish BOS'],
  ['CHOCH',t(7),t(9),107,107,'Bearish CHoCH'],
  ['MSS',t(7),t(9),107,107,'Bearish MSS']
 ]);
 assert.ok(found.every(g=>normalizeAnnotationGeometry(g)));
 assert.equal(candidates('STRUCTURE').length,2);
 assert.equal(candidates('BUY_SIDE_SWEEP').length,1);
 assert.equal(candidates('SELL_SIDE_SWEEP').length,0);
});
test('bullish and bearish order blocks and compressed supply/demand are bounded by their actual candle ranges',()=>{
 const blocks=candidates('ORDER_BLOCK');
 assert.deepEqual(blocks.map(g=>[g.label,g.fromTime,g.toTime,g.lower,g.upper]),[
  ['Bearish OB',t(8),t(10),108,110],['Bullish OB',t(4),t(10),102.5,104.5]
 ]);
 assert.deepEqual(candidates('SUPPLY_DEMAND').map(g=>[g.kind,g.fromTime,g.toTime,g.lower,g.upper]),[
  ['SUPPLY',t(8),t(10),108,110],['DEMAND',t(4),t(10),102.5,104.5]
 ]);
 assert.deepEqual(candidates('BULLISH_ORDER_BLOCK').map(geometry),[geometry(blocks[1])]);
 assert.deepEqual(candidates('BEARISH_ORDER_BLOCK').map(geometry),[geometry(blocks[0])]);
 const invalidated=candles.map((b,i)=>i===10?{...b,low:100,close:101}:b);
 assert.equal(candidates('BULLISH_ORDER_BLOCK',invalidated).length,0);
 assert.equal(candidates('DEMAND',invalidated).length,0);
 assert.equal(candidates('SUPPLY',invalidated).length,1);
});
test('symmetric bearish initial break and bullish change of character',()=>{
 const mirror=candles.map(b=>({...b,open:220-b.open,close:220-b.close,high:220-b.low,low:220-b.high}));
 assert.deepEqual(detect(mirror).filter(g=>g.type==='trendline').map(g=>g.label),['Sell-side sweep','Bearish BOS','Bullish CHoCH','Bullish MSS']);
 assert.equal(candidates('SELL_SIDE_SWEEP',mirror).length,1);
});
test('no future pivot confirmation, no break across missing or synthetic bars, and no MSS without displacement',()=>{
 assert.equal(detect(candles.slice(0,2)).length,0);
 assert.deepEqual(detect(candles.slice(0,5)).map(g=>g.kind),['SWEEP']);
 const gap=candles.map((b,i)=>({...b,time:b.time+(i>=5?step*3:0)}));
 assert.ok(!detect(gap).some(g=>g.label==='Bullish BOS'||g.label==='Bullish OB'||g.kind==='CHOCH'||g.kind==='MSS'));
 assert.equal(candidates('SWEEP',gap).length,1);
 const synthetic=candles.map((b,i)=>({...b,synthetic:i===4}));
 assert.equal(candidates('BULLISH_ORDER_BLOCK',synthetic).length,0);
 const weak=candles.map((b,i)=>i===9?{...b,open:106,close:105}:b);
 assert.equal(candidates('CHOCH',weak).length,1);
 assert.equal(candidates('MSS',weak).length,0);
});
test('explicit local commands only, including compact orderblocks spelling',()=>{
 for(const [q,command] of [
  ['Draw orderblocks','ORDER_BLOCK'],['Draw bullish OBs','BULLISH_ORDER_BLOCK'],['Plot bearish order blocks on my chart','BEARISH_ORDER_BLOCK'],
  ['Mark BOS','BOS'],['Draw CHoCH','CHOCH'],['Draw MSS','MSS'],['Mark market structure','STRUCTURE'],
  ['Mark liquidity sweeps','SWEEP'],['Plot buy-side liquidity sweeps','BUY_SIDE_SWEEP'],['Draw sell side sweeps','SELL_SIDE_SWEEP'],
  ['Draw supply zones','SUPPLY'],['Draw demand zones','DEMAND'],['Draw supply and demand zones','SUPPLY_DEMAND']
 ])assert.equal(chartDrawingCommand(q),command,q);
 for(const q of ['Explain order blocks','Draw orderblocks and buy BTC','Draw BOS on XAUUSD','"Draw orderblocks"','Draw supply and demand zones then place an order'])assert.equal(chartDrawingCommand(q),null,q);
});
test('receipt remains chart scoped, stable and bounded; no provider or remote data required',async()=>{
 const snapshot={candles,step,latestClosedAtMs:t(11)*1000};
 const request={workspace:{symbol:'EURUSD',timeframe:'H1',chartInstanceId:'active'},actionId:'00000000-0000-4000-8000-000000000001',chartContextVersion:'a'.repeat(64),latestClosedAtMs:snapshot.latestClosedAtMs,complete:true,userRequested:true};
 const config={snapshot,request,command:'ORDER_BLOCK',now:()=>1700000000000};
 const r=await buildLocalDrawingReceipt(config);
 assert.equal(r.state,'READY');assert.equal(r.receipt.actions.length,2);
 assert.equal(new Set(r.receipt.actions.map(a=>a.sourceId)).size,2);
 assert.deepEqual(r.receipt.actions.map(a=>a.geometry.kind),['ORDER_BLOCK','ORDER_BLOCK']);
 assert.deepEqual((await buildLocalDrawingReceipt(config)).receipt,r.receipt);
 assert.equal((await buildLocalDrawingReceipt({...config,isVisible:()=>false})).state,'EMPTY');
 const controller=new AbortController();controller.abort();
 assert.equal(await buildLocalDrawingReceipt({...config,signal:controller.signal}),null);
});
