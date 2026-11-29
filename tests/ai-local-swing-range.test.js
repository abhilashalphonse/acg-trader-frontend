import test from 'node:test';
import assert from 'node:assert/strict';
import {identifySwingRange} from '../src/components/ai/localSwingRange.js';
import {chartDrawingCandidates,buildLocalDrawingReceipt} from '../src/components/ai/localChartDrawing.js';
import {chartDrawingCommand} from '../src/components/ai/chartDrawingCommand.js';
import {normalizeAnnotationGeometry} from '../src/components/ai/chartDrawingGeometry.js';

const start=1577836800,step=3600,t=i=>start+i*step;
const rows=[[105,108,103,106],[104,106,100,103],[105,110,104,109],[110,115,109,114],[115,120,114,118],[116,118,112,115],[114,116,111,113],[113,115,110,112]];
const bars=rows.map(([open,high,low,close],i)=>({time:t(i),open,high,low,close,complete:true,synthetic:false}));
const mirror=bars.map(b=>({...b,open:250-b.open,high:250-b.low,low:250-b.high,close:250-b.close}));
const detect=(command,candles=bars,isVisible)=>chartDrawingCandidates({candles,step,command,isVisible});
test('confirmed active bullish and bearish range use observed wick anchors',()=>{
 assert.deepEqual(identifySwingRange(bars,step),{origin:{time:t(1),price:100},terminal:{time:t(4),price:120},lower:100,upper:120,midpoint:110,direction:'BULLISH',endTime:t(7)});
 assert.deepEqual(identifySwingRange(mirror,step),{origin:{time:t(1),price:150},terminal:{time:t(4),price:130},lower:130,upper:150,midpoint:140,direction:'BEARISH',endTime:t(7)});
 assert.equal(identifySwingRange(bars.slice(0,5),step),null,'right-hand confirmation required');
 assert.equal(identifySwingRange(bars.map((b,i)=>i===7?{...b,high:121}:b),step),null);
 assert.equal(identifySwingRange(bars.map((b,i)=>i===7?{...b,low:99}:b),step),null);
});
test('native fib chronology and exact premium/discount halves for both directions',()=>{
 for(const [candles,low,high,origin,terminal] of [[bars,100,120,100,120],[mirror,130,150,150,130]]){
  const mid=(low+high)/2,fib=detect('FIBONACCI',candles);
  assert.equal(fib.length,1);assert.deepEqual(fib[0].a,{time:t(1),price:origin});assert.deepEqual(fib[0].b,{time:t(4),price:terminal});
  assert.equal(fib[0].kind,'FIBONACCI');assert.equal(fib[0].type,'fibonacci');
  const out=detect('PREMIUM_DISCOUNT',candles);
  assert.deepEqual(out.map(g=>g.kind),['PREMIUM','DISCOUNT','EQUILIBRIUM']);
  assert.deepEqual(out.slice(0,2).map(g=>[g.fromTime,g.toTime,g.lower,g.upper]),[[t(1),t(7),mid,high],[t(1),t(7),low,mid]]);
  assert.equal(out[2].time,t(1));assert.equal(out[2].price,mid);
  assert.deepEqual(detect('PREMIUM',candles),[out[0]]);assert.deepEqual(detect('DISCOUNT',candles),[out[1]]);
  assert.deepEqual(detect('EQUILIBRIUM',candles),[out[2]]);
  const range=detect('SWING_RANGE',candles)[0];assert.deepEqual([range.fromTime,range.toTime,range.lower,range.upper],[t(1),t(7),low,high]);
  assert.ok([...fib,...out,range].every(g=>normalizeAnnotationGeometry(g)));
  assert.equal(detect('PREMIUM_DISCOUNT',candles,g=>g.kind!=='DISCOUNT').length,0);
 }
});
test('forming tails, missing bars, synthetic data and ambiguous outside pivots cannot fabricate ranges',()=>{
 const tail={...bars.at(-1),time:t(8),high:200,complete:false};
 assert.deepEqual(identifySwingRange([...bars,tail],step),identifySwingRange(bars,step));
 assert.equal(identifySwingRange(bars.map((b,i)=>({...b,time:b.time+(i>=4?step:0)})),step),null);
 assert.equal(identifySwingRange(bars.map((b,i)=>({...b,synthetic:i===4})),step),null);
 assert.equal(identifySwingRange(bars.map((b,i)=>i===4?{...b,low:99}:b),step),null);
 assert.equal(identifySwingRange([...bars,{...bars.at(-1),time:t(8),high:0}],step),null);
 const prefix=Array.from({length:90},(_,i)=>({...bars[0],time:t(i-90)}));
 const scale=v=>Number((1.1173+(v-110)*.0001).toFixed(5));
 const scaled=[...prefix,...bars].map(b=>({...b,open:scale(b.open),high:scale(b.high),low:scale(b.low),close:scale(b.close)}));
 assert.deepEqual(identifySwingRange(scaled,step).origin,{time:t(1),price:scale(100)});
 assert.deepEqual(identifySwingRange(scaled,step).terminal,{time:t(4),price:scale(120)});
});
test('range command vocabulary remains explicit and rejects trade or cross-chart instructions',()=>{
 for(const [q,id] of [['Draw Fibonacci retracement','FIBONACCI'],['Plot fib','FIBONACCI'],['Draw premium zone','PREMIUM'],['Mark discount zones','DISCOUNT'],['Draw equilibrium level','EQUILIBRIUM'],['Draw 50% level','EQUILIBRIUM'],['Draw premium and discount zones','PREMIUM_DISCOUNT'],['Mark the current swing range on my chart','SWING_RANGE'],['Draw dealing range','SWING_RANGE']])assert.equal(chartDrawingCommand(q),id,q);
 for(const q of ['Explain Fibonacci','Draw Fibonacci then buy BTC','Draw premium zones on XAUUSD','"Draw swing range"','Draw swing range and execute a trade'])assert.equal(chartDrawingCommand(q),null,q);
});
test('combined range receipt is stable, semantic and pinned; extension does not stack duplicates',async()=>{
 const snapshot={candles:bars,step,latestClosedAtMs:t(8)*1000};
 const request={workspace:{symbol:'EURUSD',timeframe:'H1',chartInstanceId:'chart'},actionId:'00000000-0000-4000-8000-000000000001',chartContextVersion:'a'.repeat(64),latestClosedAtMs:snapshot.latestClosedAtMs,complete:true,userRequested:true};
 const config={snapshot,request,command:'PREMIUM_DISCOUNT',now:()=>1700000000000};
 const r=await buildLocalDrawingReceipt(config);
 assert.equal(r.state,'READY');assert.equal(r.receipt.actions.length,3);assert.equal(new Set(r.receipt.actions.map(a=>a.sourceId)).size,3);
 const later={...bars.at(-1),time:t(8),high:114,low:109,open:112,close:111};
 const next={...snapshot,candles:[...bars,later],latestClosedAtMs:t(9)*1000};
 const r2=await buildLocalDrawingReceipt({...config,snapshot:next,request:{...request,latestClosedAtMs:next.latestClosedAtMs}});
 assert.equal(r2.state,'READY');assert.deepEqual(r2.receipt.actions.map(a=>a.sourceId),r.receipt.actions.map(a=>a.sourceId));
 assert.equal(r2.receipt.actions[0].geometry.toTime,t(8));
 assert.equal((await buildLocalDrawingReceipt({...config,isVisible:g=>g.kind!=='EQUILIBRIUM'})).state,'EMPTY');
 const controller=new AbortController();controller.abort();assert.equal(await buildLocalDrawingReceipt({...config,signal:controller.signal}),null);
});
