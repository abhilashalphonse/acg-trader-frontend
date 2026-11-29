import {normalizeAnnotationGeometry} from './chartDrawingGeometry.js';
import {isRiskPositionCommand} from './riskPositionCommands.js';
const price=n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1e12;
const valid=b=>b&&b.complete!==false&&b.synthetic!==true&&Number.isSafeInteger(b.time)&&b.time>=946684800&&b.time<=4102444800&&[b.open,b.high,b.low,b.close].every(price)&&b.high>=Math.max(b.open,b.low,b.close)&&b.low<=Math.min(b.open,b.close);
// Time anchors are chosen from the latest intact visible closed candles.
// Prices are exclusively the user's explicit levels; never snap or infer them.
export function riskPositionCandidates({candles,step,command,isVisible=()=>true}={}){
 if(!isRiskPositionCommand(command)||command.valid!==true||!['long','short'].includes(command.side)||!Array.isArray(candles)||candles.length>512||!Number.isSafeInteger(step)||step<=0)return null;
 let end=candles.length-1;
 while(end>=0&&candles[end]?.complete===false)end--;
 if(end<1||!valid(candles[end]))return [];
 const tail=[candles[end]];
 for(let i=end-1;i>=0&&tail.length<8;i--){
  if(!valid(candles[i])||tail[0].time-candles[i].time!==step)break;
  tail.unshift(candles[i]);
 }
 for(let j=tail.length-1;j>0;j--)for(let i=0;i<j;i++){
  const geometry={type:command.side+'-position',kind:'RISK_REWARD',a:{time:tail[i].time,price:command.entry},b:{time:tail[j].time,price:command.stop},riskTarget:{time:tail[j].time,price:command.target}};
  if(!normalizeAnnotationGeometry(geometry))return null;
  if(isVisible(geometry))return [geometry];
 }
 return [];
}
