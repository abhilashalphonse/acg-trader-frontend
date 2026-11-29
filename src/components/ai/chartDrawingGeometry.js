// Chart-only geometry adapter for existing native tools. No provider or
// trading API payload, arbitrary native fields, or unvalidated style passes.
import {DRAWING_CREATE_TOOL_IDS,DRAWING_SINGLE_POINT_TOOL_IDS,isRiskDrawingTool} from '../../utils/drawingTools.js';
const types=new Set(DRAWING_CREATE_TOOL_IDS),singles=new Set(DRAWING_SINGLE_POINT_TOOL_IDS);
const plain=v=>v!==null&&typeof v==='object'&&Object.getPrototypeOf(v)===Object.prototype;
const exact=(v,expected)=>plain(v)&&Object.keys(v).sort().join(',')===expected;
const price=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=1e12;
const time=v=>Number.isSafeInteger(v)&&v>=946684800&&v<=4102444800;
const point=v=>exact(v,'price,time')&&price(v.price)&&time(v.time);
const clone=p=>Object.freeze({time:p.time,price:p.price});
const kinds=Object.freeze({
 LIQUIDITY:['hline'],FVG:['rectangle'],ORDER_BLOCK:['rectangle'],SUPPLY:['rectangle'],DEMAND:['rectangle'],
 BOS:['trendline','hline'],CHOCH:['trendline','hline'],MSS:['trendline','hline'],SWEEP:['trendline','hline','text'],
 SUPPORT:['hline'],RESISTANCE:['hline'],TRENDLINE:['trendline','ray','extended-line'],CHANNEL:['trendline'],
 FIBONACCI:['fibonacci'],PREMIUM:['rectangle'],DISCOUNT:['rectangle'],EQUILIBRIUM:['hline'],SWING_RANGE:['rectangle'],
 RISK_REWARD:['long-position','short-position'],ANNOTATION:['text']
});
export const isNativeAnnotationType=type=>types.has(type);
export function annotationKind(drawing){
 // Backward compatibility: existing chart-local AI drawings predate semantic metadata.
 return drawing?.aiKind??(drawing?.type==='rectangle'?'FVG':drawing?.type==='hline'?'LIQUIDITY':null);
}
const styleValidators=Object.freeze({
 color:v=>typeof v==='string'&&/^#[0-9A-Fa-f]{6}$/.test(v),
 width:v=>Number.isInteger(v)&&v>=1&&v<=4,
 dash:v=>['solid','dashed','dotted'].includes(v),
 opacity:v=>typeof v==='number'&&Number.isFinite(v)&&v>=0.1&&v<=1,
 fillOpacity:v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1
});
function presentation(g){
 const out={};
 if(Object.hasOwn(g,'kind')){
  if(typeof g.kind!=='string'||!Object.hasOwn(kinds,g.kind)||!kinds[g.kind].includes(g.type))return null;
  out.aiKind=g.kind;
 }
 if(Object.hasOwn(g,'label')){
  if(typeof g.label!=='string'||!g.label.trim()||g.label.length>48||!/^[A-Za-z0-9 .,_:/()%-]+$/.test(g.label))return null;
  out.text=g.label.trim();
 }
 if(Object.hasOwn(g,'style')){
  if(!plain(g.style)||!Object.keys(g.style).length||Object.entries(g.style).some(([k,v])=>!Object.hasOwn(styleValidators,k)||!styleValidators[k](v)))return null;
  out.style=Object.freeze({...g.style});
 }
 return out;
}
export function normalizeAnnotationGeometry(g){
 if(!plain(g)||!types.has(g.type))return null;
 const display=presentation(g);if(!display)return null;
 const base=Object.fromEntries(Object.entries(g).filter(([k])=>!['kind','label','style'].includes(k)));
 let a,b,riskTarget;
 if(g.type==='rectangle'){
  if(!exact(base,'fromTime,lower,toTime,type,upper')||!time(g.fromTime)||!time(g.toTime)||g.toTime<=g.fromTime||!price(g.lower)||!price(g.upper)||g.upper<=g.lower)return null;
  a={time:g.fromTime,price:g.upper};b={time:g.toTime,price:g.lower};
 }else if(singles.has(g.type)){
  if(!exact(base,'price,time,type')||!price(g.price)||!time(g.time)||g.type==='text'&&!display.text)return null;
  a=b={time:g.time,price:g.price};
 }else{
  const risk=isRiskDrawingTool(g.type);
  if(!exact(base,risk?'a,b,riskTarget,type':'a,b,type')||!point(g.a)||!point(g.b)||g.a.time>=g.b.time)return null;
  a=g.a;b=g.b;
  if(g.type==='fibonacci'&&a.price===b.price)return null;
  if(risk){
   if(!point(g.riskTarget)||g.riskTarget.time!==b.time)return null;
   riskTarget=g.riskTarget;
   if(g.type==='long-position'?(b.price>=a.price||riskTarget.price<=a.price):(b.price<=a.price||riskTarget.price>=a.price))return null;
  }
 }
 return Object.freeze({type:g.type,a:clone(a),b:clone(b),...(riskTarget?{riskTarget:clone(riskTarget)}:{}),...display});
}
// Keep legacy geometry source IDs stable while new kinds have separate
// semantic identity, independent of presentation and zone extension.
export function annotationIdentity(g){
 const n=normalizeAnnotationGeometry(g);if(!n)return null;
 const prefix=g.kind?[g.kind,g.type]:[g.type];
 if(g.type==='hline')return [...prefix,g.time,g.price];
 if(g.type==='rectangle')return [...prefix,g.fromTime,g.lower,g.upper];
 if(singles.has(g.type))return [...prefix,g.time,g.price,...(g.type==='text'?[n.text]:[])];
 return [...prefix,n.a.time,n.a.price,n.b.time,n.b.price,...(n.riskTarget?[n.riskTarget.time,n.riskTarget.price]:[])];
}
export function annotationAnchors(d){
 if(!d||!types.has(d.type)||!point(d.a))return null;
 if(singles.has(d.type))return [d.a];
 if(!point(d.b))return null;
 if(isRiskDrawingTool(d.type))return point(d.riskTarget)?[d.a,d.b,d.riskTarget]:null;
 return [d.a,d.b];
}
