// Deterministic chart-local hypotheses, not proof of institutional orders.
// Confirm one-bar fractal swings only after the right candle closes.
// Each discontinuity resets swing/bias state; no inference across missing bars.
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=1e12;
const valid=b=>b&&b.complete!==false&&b.synthetic!==true&&Number.isSafeInteger(b.time)&&b.time>=946684800&&b.time<=4102444800&&[b.open,b.high,b.low,b.close].every(positive)&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close);
const median=values=>{const s=[...values].sort((a,b)=>a-b),m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const range=b=>b.high-b.low,body=b=>Math.abs(b.close-b.open);
const color=side=>side==='UP'?'#26A69A':'#EF5350';
const direction=side=>side==='UP'?'Bullish':'Bearish';
const segmentLine=(kind,pivot,bar,label,side)=>({type:'trendline',kind,a:{time:pivot.time,price:pivot.price},b:{time:bar.time,price:pivot.price},label,style:{color:color(side),dash:'dashed'}});
const zone=(kind,from,end,lower,upper,label,side)=>({type:'rectangle',kind,fromTime:from.time,toTime:end.time,lower,upper,label,style:{color:color(side),fillOpacity:0.12}});
function contiguousSegments(candles,step){
 const segments=[];let current=[];
 for(const b of candles){
  if(!valid(b)){if(current.length)segments.push(current);current=[];continue;}
  if(current.length&&b.time-current.at(-1).time!==step){segments.push(current);current=[];}
  current.push(b);
 }
 if(current.length)segments.push(current);
 return segments;
}
function displacement(bars,i,side){
 const sample=bars.slice(Math.max(0,i-10),i),b=bars[i];
 if(sample.length<3||range(b)<=0)return false;
 const typical=median(sample.map(body));
 return typical>0&&body(b)>=1.5*typical&&body(b)>=0.6*range(b)&&(side==='UP'?b.close>b.open:b.close<b.open);
}
function survives(bars,i,side,lower,upper){
 return !bars.slice(i+1).some(b=>side==='UP'?b.close<lower:b.close>upper);
}
function zonesForBreak(bars,i,pivot,side,out){
 if(!displacement(bars,i,side))return;
 const end=bars.at(-1),event=bars[i],start=Math.max(pivot.index,i-5,0);
 // Last opposing candle before a displacement-confirmed structural close.
 // Full candle range, retained until a later close crosses the distal edge.
 for(let j=i-1;j>=start;j--){
  const b=bars[j],opposing=side==='UP'?b.close<b.open:b.close>b.open;
  if(!opposing)continue;
  if(b.high>b.low&&survives(bars,j,side,b.low,b.high)&& (side==='UP'?event.close>b.high:event.close<b.low))
   out.push(zone('ORDER_BLOCK',b,end,b.low,b.high,direction(side)+' OB',side));
  break;
 }
 // Supply/demand base: up to three adjacent compressed candles immediately
 // before the displacement. Require the break close to leave the base.
 const prior=bars.slice(Math.max(0,i-10),i),typical=median(prior.map(range));
 if(!(typical>0))return;
 const base=[];
 for(let j=i-1;j>=Math.max(pivot.index,i-3,0);j--){
  const b=bars[j];
  if(range(b)>typical||range(b)<=0||body(b)>0.5*range(b))break;
  base.unshift(b);
 }
 if(!base.length)return;
 const lower=Math.min(...base.map(b=>b.low)),upper=Math.max(...base.map(b=>b.high));
 if(lower>=upper||upper-lower>typical*1.5||!survives(bars,i-base.length,side,lower,upper)||(side==='UP'?event.close<=upper:event.close>=lower))return;
 out.push(zone(side==='UP'?'DEMAND':'SUPPLY',base[0],end,lower,upper,side==='UP'?'Demand zone':'Supply zone',side));
}
export function marketStructureAnnotations(candles,step){
 if(!Array.isArray(candles)||candles.length>512||!Number.isSafeInteger(step)||step<=0)return [];
 const out=[];
 for(const bars of contiguousSegments(candles,step)){
  let high=null,low=null,bias=null;
  for(let i=2;i<bars.length;i++){
   const [a,b,c]=bars.slice(i-2,i+1);
   // Existing swing references are evaluated before confirming the new pivot.
   // A wick-only sweep is separate from a close break; each reference can
   // yield at most one sweep and one break before replacement.
   for(const [pivot,side] of [[high,'UP'],[low,'DOWN']]){
    if(!pivot||pivot.broken)continue;
    const closeBreak=side==='UP'?c.close>pivot.price:c.close<pivot.price;
    const sweep=side==='UP'?c.high>pivot.price&&c.close<pivot.price:c.low<pivot.price&&c.close>pivot.price;
    if(closeBreak){
     const reversal=bias!==null&&bias!==side;
     const kind=reversal?'CHOCH':'BOS';
     out.push(segmentLine(kind,pivot,c,direction(side)+' '+(reversal?'CHoCH':'BOS'),side));
     if(reversal&&displacement(bars,i,side))out.push(segmentLine('MSS',pivot,c,direction(side)+' MSS',side));
     zonesForBreak(bars,i,pivot,side,out);
     pivot.broken=true;bias=side;
    }else if(sweep&&!pivot.swept){
     out.push(segmentLine('SWEEP',pivot,c,side==='UP'?'Buy-side sweep':'Sell-side sweep',side==='UP'?'DOWN':'UP'));
     pivot.swept=true;
    }
   }
   if(b.high>a.high&&b.high>c.high)high={time:b.time,price:b.high,index:i-1,broken:false,swept:false};
   if(b.low<a.low&&b.low<c.low)low={time:b.time,price:b.low,index:i-1,broken:false,swept:false};
  }
 }
 return out;
}
