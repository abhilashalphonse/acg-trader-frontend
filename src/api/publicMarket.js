import {apiRequest} from './client.js';
import {traderConfig} from './config.js';

const root='/v1/public/market';
export const publicMarketApi=Object.freeze({
 catalog(signal){return apiRequest(root+'/catalog',{signal,credentials:'omit'});},
 candles(query,signal){return apiRequest(root+'/candles',{query,signal,credentials:'omit',timeoutMs:20000});},
 streamUrl(symbol,timeframe,watch=[]){
  const url=new URL(traderConfig.apiBase+root+'/stream');
  url.searchParams.set('symbol',symbol);
  url.searchParams.set('timeframe',timeframe);
  url.searchParams.set('watch',watch.join(','));
  return url.toString();
 }
});
