import test from 'node:test';
import assert from 'node:assert/strict';
import {chartDrawingCommand} from '../src/components/ai/chartDrawingCommand.js';
import {chartDrawingCandidates,buildLocalDrawingReceipt} from '../src/components/ai/localChartDrawing.js';
import {exactRiskRatio,isChartOnlyRisk} from '../src/utils/chartOnlyRisk.js';
import {normalizeAnnotationGeometry} from '../src/components/ai/chartDrawingGeometry.js';
const step=60,start=1700000000;
const bars=Array.from({length:10},(_,i)=>({time:start+i*step,open:100,high:130,low:70,close:100,complete:true,synthetic:false}));
const long='Draw a long position with entry at 100, SL at 90 and TP at 130';
const short='Plot short position entry 100, stop loss 110, take profit 70 on my chart';
const command=q=>chartDrawingCommand(q);
const plan=(q,candles=bars,isVisible)=>chartDrawingCandidates({candles,step,command:command(q),isVisible});
test('explicit levels, long and short direction, exact risk:reward',()=>{
 for(const q of [long,short]){
  const c=command(q);assert.equal(c.valid,true);const [g]=plan(q);
  assert.equal(g.kind,'RISK_REWARD');assert.equal(g.type,c.side+'-position');
  assert.deepEqual(g.a,{time:bars[2].time,price:c.entry});
  assert.deepEqual(g.b,{time:bars[9].time,price:c.stop});
  assert.deepEqual(g.riskTarget,{time:g.b.time,price:c.target});
  assert.equal(exactRiskRatio(g).text,'1:3');
  assert.ok(normalizeAnnotationGeometry(g));
 }
 const d={type:'long-position',a:{price:1.1173},b:{price:1.1169},riskTarget:{price:1.1181}};
 assert.equal(exactRiskRatio(d).text,'1:2');
 assert.equal(exactRiskRatio({...d,riskTarget:{price:1.1179}}).text,'2:3');
 assert.equal(exactRiskRatio({...d,b:{price:1.1173}}),null);
 assert.ok(isChartOnlyRisk({...d,aiKind:'RISK_REWARD'}));assert.equal(isChartOnlyRisk(d),false);
});
test('invalid visual intent is local and cannot produce candidates',()=>{
 for(const q of ['Draw long position','Draw a long position entry 100 SL 101 TP 130','Draw short position entry 100 SL 90 TP 70','Draw long position entry 100 SL 100 TP 130','Draw long position entry 0 SL 1 TP 2','Draw long position entry 100 SL 90 TP 130 and buy','Draw long position entry 100 SL 90 TP 130 on XAUUSD','Draw long position entry 1e2 SL 90 TP 130']){
  assert.equal(command(q).valid,false,q);assert.equal(plan(q),null,q);
 }
 assert.equal(command('Explain a long position'),null);
 assert.equal(command('Buy at 100 SL 90 TP 130'),null);
});
test('visible anchors only, no inferred price, no gap or forming tail',()=>{
 assert.deepEqual(plan(long,bars,()=>false),[]);
 const [g]=plan(long,bars,x=>x.a.time>=bars[5].time);
 assert.equal(g.a.time,bars[5].time);assert.equal(g.a.price,100);
 assert.deepEqual(plan(long,[...bars,{...bars.at(-1),time:bars.at(-1).time+120}]),[]);
 assert.deepEqual(plan(long,[...bars,{...bars.at(-1),time:bars.at(-1).time+60,complete:false}]),plan(long));
});
test('receipt identity, cancellation and scope',async()=>{
 const snapshot={candles:bars,step,latestClosedAtMs:bars.at(-1).time*1000};
 const request={workspace:{symbol:'EURUSD',timeframe:'M1'},actionId:'test',chartContextVersion:'a'.repeat(64),latestClosedAtMs:snapshot.latestClosedAtMs,userRequested:true,complete:true};
 const config={snapshot,request,command:command(long),now:()=>1700000000000};
 const r=await buildLocalDrawingReceipt(config);
 assert.equal(r.state,'READY');assert.equal(r.receipt.actions.length,1);
 assert.equal((await buildLocalDrawingReceipt(config)).receipt.actions[0].sourceId,r.receipt.actions[0].sourceId);
 const controller=new AbortController();controller.abort();
 assert.equal(await buildLocalDrawingReceipt({...config,signal:controller.signal}),null);
 assert.equal(await buildLocalDrawingReceipt({...config,request:{...request,userRequested:false}}),null);
});
