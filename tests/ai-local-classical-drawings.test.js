import test from 'node:test';
import assert from 'node:assert/strict';
import {chartDrawingCandidates,buildLocalDrawingReceipt} from '../src/components/ai/localChartDrawing.js';
import {chartDrawingCommand} from '../src/components/ai/chartDrawingCommand.js';
import {normalizeAnnotationGeometry} from '../src/components/ai/chartDrawingGeometry.js';

const start=1577836800,step=3600,t=i=>start+i*step;
const fixture=(slope=0)=>Array.from({length:15},(_,i)=>{
 const low=100+i*slope+[2,0,2,4][i%4],high=100+i*slope+[5,4,6,8][i%4];
 return {time:t(i),open:(high+low)/2,high,low,close:(high+low)/2,complete:true,synthetic:false};
});
const rising=fixture(1),flat=fixture(),falling=rising.map(b=>({...b,open:250-b.open,close:250-b.close,low:250-b.high,high:250-b.low}));
const detect=(command,candles=flat,isVisible)=>chartDrawingCandidates({candles,step,command,isVisible});
const anchors=g=>[g.a.time,g.a.price,g.b.time,g.b.price];
test('repeat swing levels use observed anchors, distinct semantic kinds and no lookahead',()=>{
 const g=detect('SUPPORT_RESISTANCE');
 assert.deepEqual(g.map(x=>[x.kind,x.time,x.price]),[['SUPPORT',t(1),100],['RESISTANCE',t(3),108]]);
 assert.ok(g.every(x=>normalizeAnnotationGeometry(x)));
 assert.equal(detect('SUPPORT',flat.slice(0,5)).length,0);
 assert.equal(detect('RESISTANCE',flat.slice(0,7)).length,0);
 const broken=flat.map((b,i)=>i===14?{...b,low:98,open:99,close:99}:b);
 assert.equal(detect('SUPPORT',broken).length,0);
 assert.equal(detect('RESISTANCE',broken).length,1);
});
test('ascending/descending trendlines connect real confirmed lows/highs and reject broken projections',()=>{
 const up=detect('ASCENDING_TRENDLINE',rising),down=detect('DESCENDING_TRENDLINE',falling);
 assert.equal(up.length,1);assert.equal(down.length,1);
 assert.deepEqual(anchors(up[0]),[t(1),101,t(13),113]);
 assert.deepEqual(anchors(down[0]),[t(1),149,t(13),137]);
 assert.equal(detect('DESCENDING_TRENDLINE',rising).length,0);
 assert.equal(detect('TRENDLINES',flat).length,0);
 const broken=rising.map((b,i)=>i===14?{...b,low:100,open:101,close:101}:b);
 assert.equal(detect('ASCENDING_TRENDLINE',broken).length,0);
});
test('parallel rising, falling and horizontal channels share times and exactly parallel price slopes',()=>{
 const cases=[
 ['ASCENDING_CHANNEL',rising,[[t(1),101,t(13),113],[t(1),109,t(13),121]]],
 ['DESCENDING_CHANNEL',falling,[[t(1),141,t(13),129],[t(1),149,t(13),137]]],
 ['HORIZONTAL_CHANNEL',flat,[[t(1),100,t(13),100],[t(1),108,t(13),108]]]
 ];
 for(const [command,bars,expected] of cases){
  const out=detect(command,bars);assert.equal(out.length,2,command);
  assert.deepEqual(out.map(anchors),expected);
  assert.ok(out.every(g=>g.kind==='CHANNEL'&&normalizeAnnotationGeometry(g)));
  assert.equal(out[0].b.price-out[0].a.price,out[1].b.price-out[1].a.price);
  assert.equal(detect(command,bars,g=>g.label.endsWith('lower')).length,0);
 }
 assert.equal(detect('DESCENDING_CHANNEL',rising).length,0);
 assert.equal(detect('CHANNELS',rising.slice(0,7)).length,0);
});
test('gaps and synthetic bars cannot be bridged, unrelated intact segments remain usable',()=>{
 const gap=rising.map((b,i)=>({...b,time:b.time+(i>=7?step*3:0)}));
 assert.equal(detect('ASCENDING_CHANNEL',gap).length,0);
 const synthetic=rising.map((b,i)=>({...b,synthetic:i===7}));
 assert.equal(detect('ASCENDING_CHANNEL',synthetic).length,0);
 const prefix=[{...flat[0],time:start-10*step}];
 assert.deepEqual(detect('ASCENDING_CHANNEL',[...prefix,...rising]).map(anchors),detect('ASCENDING_CHANNEL',rising).map(anchors));
});
test('command recognition is explicit, chart scoped and non-executing',()=>{
 for(const [q,expected] of [
 ['Mark support and resistance','SUPPORT_RESISTANCE'],['Draw support levels','SUPPORT'],['Plot key resistance lines on my chart','RESISTANCE'],
 ['Draw trendlines','TRENDLINES'],['Draw ascending trendline','ASCENDING_TRENDLINE'],['Draw descending trendline','DESCENDING_TRENDLINE'],
 ['Draw parallel channels','CHANNELS'],['Draw bullish price channel','ASCENDING_CHANNEL'],['Draw descending parallel channel','DESCENDING_CHANNEL'],['Mark horizontal channel','HORIZONTAL_CHANNEL']
 ])assert.equal(chartDrawingCommand(q),expected,q);
 for(const q of ['Explain support and resistance','Draw trendlines and buy BTC','Draw channels on XAUUSD','"Draw support"','Draw trendlines then open trade'])assert.equal(chartDrawingCommand(q),null,q);
});
test('paired channel receipt has stable identities, no partial visibility and no provider dependence',async()=>{
 const snapshot={candles:rising,step,latestClosedAtMs:t(15)*1000};
 const request={workspace:{symbol:'EURUSD',timeframe:'H1',chartInstanceId:'active'},actionId:'00000000-0000-4000-8000-000000000001',chartContextVersion:'a'.repeat(64),latestClosedAtMs:snapshot.latestClosedAtMs,complete:true,userRequested:true};
 const config={snapshot,request,command:'CHANNELS',now:()=>1700000000000};
 const result=await buildLocalDrawingReceipt(config);
 assert.equal(result.state,'READY');assert.equal(result.receipt.actions.length,2);
 assert.equal(new Set(result.receipt.actions.map(a=>a.sourceId)).size,2);
 assert.deepEqual((await buildLocalDrawingReceipt(config)).receipt,result.receipt);
 assert.equal((await buildLocalDrawingReceipt({...config,isVisible:g=>g.label.endsWith('upper')})).state,'EMPTY');
 const controller=new AbortController();controller.abort();
 assert.equal(await buildLocalDrawingReceipt({...config,signal:controller.signal}),null);
});

test('rounded EURUSD fixture preserves rank, exact anchors and visible-only fallback',()=>{
 const scale=v=>Number((1.1173+(v-110)*.0001).toFixed(5));
 const scaled=rising.map(b=>({...b,open:scale(b.open),high:scale(b.high),low:scale(b.low),close:scale(b.close)}));
 const prefix=Array.from({length:90},(_,i)=>({...scaled[0],time:t(i-90)}));
 const history=[...prefix,...scaled];
 const full=detect('ASCENDING_TRENDLINE',history);
 assert.equal(full.length,1);
 assert.deepEqual(anchors(full[0]),[t(1),scale(101),t(13),scale(113)]);
 const cropped=detect('ASCENDING_TRENDLINE',history,g=>g.a.time>=t(5));
 assert.deepEqual(anchors(cropped[0]),[t(5),scale(105),t(13),scale(113)]);
 const pair=detect('ASCENDING_CHANNEL',history);
 assert.equal(pair.length,2);
 assert.deepEqual(pair.map(g=>[g.a.time,g.b.time]),[[t(1),t(13)],[t(1),t(13)]]);
 assert.ok(Math.abs(pair[0].a.price-scale(101))<1e-10);
 assert.ok(Math.abs(pair[1].a.price-scale(109))<1e-10);
});
