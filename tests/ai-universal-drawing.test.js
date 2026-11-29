import assert from 'node:assert/strict';
import test from 'node:test';
import {DRAWING_CREATE_TOOL_IDS} from '../src/utils/drawingTools.js';
import {normalizeAnnotationGeometry,annotationAnchors,annotationIdentity} from '../src/components/ai/chartDrawingGeometry.js';
const t=1577836800,a={time:t,price:100},b={time:t+300,price:90};
const g=type=>({type,a,b});
const line={type:'hline',time:t,price:100};
const rect={type:'rectangle',fromTime:t,toTime:t+300,lower:90,upper:100};
const long={...g('long-position'),kind:'RISK_REWARD',riskTarget:{time:b.time,price:120}};
const short={type:'short-position',a:{...a,price:100},b:{...b,price:110},riskTarget:{time:b.time,price:80}};
test('all native tool IDs have bounded chart-only geometry adapters',()=>{
 const shapes=[line,rect,...['trendline','ray','extended-line','ruler','fibonacci'].map(g),...['vline','horizontal-ray'].map(type=>({...line,type})),{...line,type:'text',label:'BOS'},long,short];
 assert.deepEqual(shapes.map(x=>x.type).sort(),[...DRAWING_CREATE_TOOL_IDS].sort());
 for(const shape of shapes){
  const n=normalizeAnnotationGeometry(shape);
  assert.ok(n,shape.type);assert.ok(Object.isFrozen(n.a));
  assert.equal(annotationAnchors(n).length,['long-position','short-position'].includes(shape.type)?3:['hline','horizontal-ray','vline','text'].includes(shape.type)?1:2);
 }
 assert.deepEqual(normalizeAnnotationGeometry(long).riskTarget,long.riskTarget);
});
test('invalid geometry, arbitrary style, execution fields and wrong semantic kind fail closed',()=>{
 for(const invalid of [{...line,type:'market-order'},{...line,side:'buy'},{...line,kind:'ORDER_BLOCK'},{...line,style:{color:'url(x)'}},{...line,style:{width:99}},{...line,label:'<script>'},{...long,riskTarget:{time:b.time,price:99}},{...long,riskTarget:{time:b.time+1,price:120}},{...short,b:{...b,price:99}},g('cursor'),{...g('fibonacci'),b:{...b,price:a.price}},{...g('trendline'),b:{...b,time:t}}, {...g('trendline'),a:{...a,accountId:'x'}}])assert.equal(normalizeAnnotationGeometry(invalid),null,JSON.stringify(invalid));
});
test('legacy source identity is unchanged, new semantic types are independent and labels are presentation only',()=>{
 assert.deepEqual(annotationIdentity(line),['hline',t,100]);
 assert.deepEqual(annotationIdentity(rect),['rectangle',t,90,100]);
 const block={...rect,kind:'ORDER_BLOCK',label:'Bullish OB',style:{color:'#26A69A',fillOpacity:0.15}};
 const n=normalizeAnnotationGeometry(block);assert.equal(n.aiKind,'ORDER_BLOCK');assert.equal(n.text,'Bullish OB');assert.equal(n.style.color,'#26A69A');
 assert.notDeepEqual(annotationIdentity(block),annotationIdentity({...rect,kind:'DEMAND'}));
 assert.deepEqual(annotationIdentity(block),annotationIdentity({...block,toTime:t+600,label:'OB'}));
});
