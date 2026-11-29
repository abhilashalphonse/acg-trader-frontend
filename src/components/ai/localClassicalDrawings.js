// Deterministic price-action annotations from the active chart viewport.
// These are geometric hypotheses, not trade recommendations.
import {normalizeAnnotationGeometry,annotationIdentity} from './chartDrawingGeometry.js';

const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1e12;
const valid=b=>b&&b.complete!==false&&b.synthetic!==true&&Number.isSafeInteger(b.time)&&b.time>=946684800&&b.time<=4102444800&&[b.open,b.high,b.low,b.close].every(positive)&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close);
const median=values=>{const sorted=[...values].sort((a,b)=>a-b),i=Math.floor(sorted.length/2);return sorted.length%2?sorted[i]:(sorted[i-1]+sorted[i])/2;};
function segments(candles,step){
 const out=[];let bars=[];
 for(const b of candles){
  if(!valid(b)){if(bars.length)out.push(bars);bars=[];continue;}
  if(bars.length&&b.time-bars.at(-1).time!==step){out.push(bars);bars=[];}
  bars.push(b);
 }
 if(bars.length)out.push(bars);
 return out;
}
function pivots(bars,side){
 const out=[],key=side==='LOW'?'low':'high';
 for(let i=1;i<bars.length-1;i++){
  const a=bars[i-1][key],b=bars[i][key],c=bars[i+1][key];
  if(side==='LOW'?b<a&&b<c:b>a&&b>c)out.push({index:i,time:bars[i].time,price:b});
 }
 return out;
}
const style=side=>({color:side==='LOW'?'#26A69A':'#EF5350',dash:'solid'});
const project=(a,b,i)=>a.price+(b.price-a.price)*(i-a.index)/(b.index-a.index);
const point=(p)=>({time:p.time,price:p.price});
const byRank=(a,b)=>b.end-a.end||b.touches-a.touches||b.start-a.start;
function horizontal(bars,swings,side,tol){
 const groups=[];
 for(const p of swings){
  // Fixed seed prevents transitive clustering of unrelated prices.
  const group=groups.filter(g=>Math.abs(g.seed.price-p.price)<=tol).sort((a,b)=>Math.abs(a.seed.price-p.price)-Math.abs(b.seed.price-p.price))[0];
  if(group)group.points.push(p);else groups.push({seed:p,points:[p]});
 }
 const out=[];
 for(const g of groups){
  if(g.points.length<2)continue;
  const p=g.seed;
  // A level is active only while no subsequent close violates it.
  if(bars.slice(p.index+1).some(b=>side==='LOW'?b.close<p.price-tol:b.close>p.price+tol))continue;
  const kind=side==='LOW'?'SUPPORT':'RESISTANCE';
  out.push({start:p.time,end:g.points.at(-1).time,touches:g.points.length,geometry:{type:'hline',kind,time:p.time,price:p.price,label:side==='LOW'?'Support':'Resistance',style:style(side)}});
 }
 return out;
}
function baselines(bars,swings,side,tol,allowFlat=false){
 const recent=swings.slice(-32),out=[];
 for(let j=1;j<recent.length;j++)for(let i=0;i<j;i++){
  const a=recent[i],b=recent[j],delta=b.price-a.price;
  if(b.index-a.index<3)continue;
  const flat=delta===0;
  if(!(flat&&allowFlat)&&(side==='LOW'?delta<=tol:delta>=-tol))continue;
  const value=k=>project(a,b,k);
  // Actual anchor interval must respect the line on wicks. After the second
  // anchor, a close through the projected line invalidates the active setup.
  if(bars.slice(a.index,b.index+1).some((bar,k)=>side==='LOW'?bar.low<value(k+a.index)-tol:bar.high>value(k+a.index)+tol))continue;
  if(bars.slice(b.index+1).some((bar,k)=>side==='LOW'?bar.close<value(k+b.index+1)-tol:bar.close>value(k+b.index+1)+tol))continue;
  const touches=recent.filter(p=>p.index>=a.index&&p.index<=b.index&&Math.abs(p.price-value(p.index))<=tol).length;
  out.push({a,b,side,flat,start:a.time,end:b.time,touches});
 }
 return out.sort(byRank);
}
function trendline(candidate){
 const {a,b,side}=candidate;
 return {type:'trendline',kind:'TRENDLINE',a:point(a),b:point(b),label:side==='LOW'?'Ascending trendline':'Descending trendline',style:style(side)};
}
function channel(bars,line,opposite,tol){
 const {a,b,side,flat}=line;
 const value=i=>project(a,b,i);
 const interval=bars.slice(a.index,b.index+1);
 // Use the observed outer wick envelope. The opposing boundary must have
 // two independently confirmed pivot touches, not just a fitted extreme.
 const offsets=interval.map((bar,k)=>(side==='LOW'?bar.high:bar.low)-value(k+a.index));
 const offset=side==='LOW'?Math.max(...offsets):Math.min(...offsets);
 if(side==='LOW'?offset<=2*tol:offset>=-2*tol)return null;
 const touches=opposite.filter(p=>p.index>=a.index&&p.index<=b.index&&Math.abs(p.price-value(p.index)-offset)<=tol).length;
 if(touches<2)return null;
 const lower=i=>value(i)+Math.min(0,offset),upper=i=>value(i)+Math.max(0,offset);
 if(bars.slice(b.index+1).some((bar,k)=>{const i=k+b.index+1;return bar.close<lower(i)-tol||bar.close>upper(i)+tol;}))return null;
 const name=flat?'Horizontal':side==='LOW'?'Ascending':'Descending';
 const make=(upperSide)=>({type:'trendline',kind:'CHANNEL',a:{time:a.time,price:upperSide?upper(a.index):lower(a.index)},b:{time:b.time,price:upperSide?upper(b.index):lower(b.index)},label:name+' channel '+(upperSide?'upper':'lower'),style:{color:'#195BE1',dash:'solid'}});
 return {start:a.time,end:b.time,touches:line.touches+touches,geometries:[make(false),make(true)],side,flat};
}
export function classicalDrawingCandidates({candles,step,command,isVisible=()=>true}={}){
 if(!Array.isArray(candles)||candles.length>512||!Number.isSafeInteger(step)||step<=0)return null;
 const supports=[],resistances=[],ascending=[],descending=[],channels=[];
 for(const bars of segments(candles,step)){
  if(bars.length<5)continue;
  const typical=median(bars.map(b=>b.high-b.low));
  if(!positive(typical))continue;
  const tol=typical*0.2;
  const lows=pivots(bars,'LOW'),highs=pivots(bars,'HIGH');
  supports.push(...horizontal(bars,lows,'LOW',tol));
  resistances.push(...horizontal(bars,highs,'HIGH',tol));
  if(['TRENDLINES','ASCENDING_TRENDLINE','DESCENDING_TRENDLINE','CHANNELS','ASCENDING_CHANNEL','DESCENDING_CHANNEL','HORIZONTAL_CHANNEL'].includes(command)){
   const lowLines=baselines(bars,lows,'LOW',tol,true),highLines=baselines(bars,highs,'HIGH',tol,true);
   ascending.push(...lowLines.filter(x=>!x.flat));
   descending.push(...highLines.filter(x=>!x.flat));
   if(command.includes('CHANNEL'))for(const line of [...lowLines,...highLines]){
    const candidate=channel(bars,line,line.side==='LOW'?highs:lows,tol);
    if(candidate)channels.push(candidate);
   }
  }
 }
 const visible=g=>normalizeAnnotationGeometry(g)&&isVisible(g);
 const unique=(candidates,limit)=>{
  const seen=new Set(),out=[];
  for(const g of candidates){if(!visible(g))continue;const key=JSON.stringify(annotationIdentity(g));if(seen.has(key))continue;seen.add(key);out.push(g);if(out.length===limit)break;}
  return out;
 };
 const horizontalGeometry=xs=>xs.sort(byRank).map(x=>x.geometry);
 const lineGeometry=xs=>xs.sort(byRank).map(trendline);
 switch(command){
  case 'SUPPORT':return unique(horizontalGeometry(supports),3);
  case 'RESISTANCE':return unique(horizontalGeometry(resistances),3);
  case 'SUPPORT_RESISTANCE':return [...unique(horizontalGeometry(supports),3),...unique(horizontalGeometry(resistances),3)];
  case 'ASCENDING_TRENDLINE':return unique(lineGeometry(ascending),1);
  case 'DESCENDING_TRENDLINE':return unique(lineGeometry(descending),1);
  case 'TRENDLINES':return [...unique(lineGeometry(ascending),1),...unique(lineGeometry(descending),1)];
  case 'CHANNELS':case 'ASCENDING_CHANNEL':case 'DESCENDING_CHANNEL':case 'HORIZONTAL_CHANNEL':{
   // Never filter a single side of a channel. Both boundaries must be visible
   // and valid before the existing atomic executor receives the pair.
   const best=channels.sort(byRank).find(c=>(command==='CHANNELS'||(command==='HORIZONTAL_CHANNEL'?c.flat:!c.flat&&c.side===(command==='ASCENDING_CHANNEL'?'LOW':'HIGH')))&&c.geometries.every(visible));
   return best?.geometries??[];
  }
  default:return null;
 }
}
