// Public markets are exclusively the backend-approved catalog. No price generator
// or hard-coded sample instrument data belongs in the application runtime.
export const GUEST_TIMEFRAMES=Object.freeze([
 {key:'M1',label:'1m',seconds:60},{key:'M5',label:'5m',seconds:300},{key:'M15',label:'15m',seconds:900},
 {key:'M30',label:'30m',seconds:1800},{key:'H1',label:'1H',seconds:3600},{key:'H4',label:'4H',seconds:14400},
 {key:'D1',label:'1D',seconds:86400},{key:'W1',label:'1W',seconds:604800},
]);
export const PUBLIC_CHART_CONTEXT_KEY='acg-trader-public-chart-context-v1';
export function readPublicChartContext(){
 try{const x=JSON.parse(sessionStorage.getItem(PUBLIC_CHART_CONTEXT_KEY)||'null');
  if(!x||!GUEST_TIMEFRAMES.some(t=>t.key===x.timeframe)||!['candles','line'].includes(x.chartMode)||!(/^[A-Z0-9._-]{1,24}$/.test(x.symbol)))return null;
  return x;
 }catch{return null;}
}
export function savePublicChartContext(value){
 try{sessionStorage.setItem(PUBLIC_CHART_CONTEXT_KEY,JSON.stringify(value));}catch{/* optional */}
}
export function consumePublicChartContext(){
 const value=readPublicChartContext();
 try{sessionStorage.removeItem(PUBLIC_CHART_CONTEXT_KEY);}catch{/* optional */}
 return value;
}
export {shouldUseGuestMarketWorkspace} from '../landing/landing-routing.js';
