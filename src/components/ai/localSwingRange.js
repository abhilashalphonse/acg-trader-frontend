// Deterministic range hypotheses on the pinned, visible chart only.
// No live quote, provider, inferred order flow or trade execution.
import {normalizeAnnotationGeometry} from './chartDrawingGeometry.js';

const price=v=>typeof v==='number'&&Number.isFinite(v)&&v>0&&v<=1e12;
const valid=b=>b&&b.complete!==false&&b.synthetic!==true&&Number.isSafeInteger(b.time)&&b.time>=946684800&&b.time<=4102444800&&[b.open,b.high,b.low,b.close].every(price)&&b.high>=Math.max(b.open,b.close,b.low)&&b.low<=Math.min(b.open,b.close);
export function identifySwingRange(candles,step){
 if(!Array.isArray(candles)||candles.length>512||!Number.isSafeInteger(step)||step<=0)return null;
 // Use the latest intact segment only; never claim an old range is still
 // active across unknown or missing bars. A forming tail is not evidence.
 const bars=[];let end=candles.length;
 while(end&&candles[end-1]?.complete===false)end--;
 for(let i=end-1;i>=0;i--){
  const b=candles[i];
  if(!valid(b)||(bars.length&&bars[0].time-b.time!==step))break;
  bars.unshift(b);
 }
 if(bars.length<5)return null;
 const pivots=[];
 for(let i=1;i<bars.length-1;i++){
  const [a,b,c]=bars.slice(i-1,i+2);
  const high=b.high>a.high&&b.high>c.high,low=b.low<a.low&&b.low<c.low;
  // Outside bars with both pivots have unknown intrabar ordering.
  if(high===low)continue;
  pivots.push({index:i,time:b.time,price:high?b.high:b.low,side:high?'HIGH':'LOW'});
 }
 const terminal=pivots.at(-1);
 if(!terminal)return null;
 for(let i=pivots.length-2;i>=0;i--){
  const origin=pivots[i];
  if(origin.side===terminal.side)continue;
  const lower=origin.side==='LOW'?origin.price:terminal.price;
  const upper=origin.side==='HIGH'?origin.price:terminal.price;
  if(!(upper>lower))continue;
  // All observed wicks, including after confirmation, must remain inside
  // the selected range. No extrapolation or choosing stale broken ranges.
  if(bars.slice(origin.index).some(b=>b.low<lower||b.high>upper))continue;
  const midpoint=lower+(upper-lower)/2;
  if(!(midpoint>lower&&midpoint<upper))continue;
  const direction=origin.side==='LOW'?'BULLISH':'BEARISH';
  return Object.freeze({origin:Object.freeze({time:origin.time,price:origin.price}),terminal:Object.freeze({time:terminal.time,price:terminal.price}),lower,upper,midpoint,direction,endTime:bars.at(-1).time});
 }
 return null;
}
const line=(kind,time,price,label,color)=>({type:'hline',kind,time,price,label,style:{color,dash:'dashed'}});
const rectangle=(kind,r,lower,upper,label,color)=>({type:'rectangle',kind,fromTime:r.origin.time,toTime:r.endTime,lower,upper,label,style:{color,fillOpacity:0.1}});
export function swingRangeDrawingCandidates({candles,step,command,isVisible=()=>true}={}){
 const known=['FIBONACCI','PREMIUM','DISCOUNT','EQUILIBRIUM','PREMIUM_DISCOUNT','SWING_RANGE'];
 if(!known.includes(command))return null;
 const r=identifySwingRange(candles,step);
 if(!r)return [];
 const fib={type:'fibonacci',kind:'FIBONACCI',a:r.origin,b:r.terminal,label:r.direction==='BULLISH'?'Bullish Fibonacci':'Bearish Fibonacci',style:{color:'#195BE1'}};
 const premium=rectangle('PREMIUM',r,r.midpoint,r.upper,'Premium zone','#EF5350');
 const discount=rectangle('DISCOUNT',r,r.lower,r.midpoint,'Discount zone','#26A69A');
 const eq=line('EQUILIBRIUM',r.origin.time,r.midpoint,'Equilibrium 50%','#AEB6C2');
 const range=rectangle('SWING_RANGE',r,r.lower,r.upper,r.direction==='BULLISH'?'Bullish swing range':'Bearish swing range','#195BE1');
 const groups={FIBONACCI:[fib],PREMIUM:[premium],DISCOUNT:[discount],EQUILIBRIUM:[eq],PREMIUM_DISCOUNT:[premium,discount,eq],SWING_RANGE:[range]};
 const group=groups[command];
 // Whole multi-shape range must be visible, not a misleading half.
 return group.every(g=>normalizeAnnotationGeometry(g)&&isVisible(g))?group:[];
}
