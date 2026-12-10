import {useEffect,useMemo,useState} from 'react';
import {publicMarketApi} from '../api/publicMarket.js';
import {toBackendTimeframe} from '../services/marketData.js';
import {isOlderCandle} from '../utils/candleRevision.js';

const EMPTY=[];
export function usePublicCatalog(){
 const [catalog,setCatalog]=useState({instruments:EMPTY,timeframes:EMPTY,loading:true,error:null});
 useEffect(()=>{
  let disposed=false,timer,controller;
  const refresh=async()=>{
   if(disposed)return;
   controller?.abort();controller=new AbortController();
   const current=controller;
   try{
    const response=await publicMarketApi.catalog(current.signal);
    if(!disposed&&!current.signal.aborted)setCatalog({instruments:Array.isArray(response?.instruments)?response.instruments:EMPTY,timeframes:Array.isArray(response?.timeframes)?response.timeframes:EMPTY,loading:false,error:null});
   }catch(error){if(!disposed&&!current.signal.aborted)setCatalog({instruments:EMPTY,timeframes:EMPTY,loading:false,error});}
   finally{if(!disposed&&!current.signal.aborted)timer=setTimeout(refresh,60000);}
  };
  void refresh();
  return()=>{disposed=true;clearTimeout(timer);controller?.abort();};
 },[]);
 return catalog;
}
const fresh=(q,now)=>q&&q.isStale!==true&&Number.isFinite(Number(q.providerTimestampMs))&&now-Number(q.providerTimestampMs)>=-5000;
export function usePublicMarketFeed(symbol,timeframe,watch,instruments){
 const [market,setMarket]=useState({candlesByKey:{},quotesBySymbol:{},historyRecoveryRevision:0});
 const [status,setStatus]=useState('connecting');
 const [now,setNow]=useState(()=>Date.now());
 const watchKey=[...new Set([symbol,...(watch||[])].filter(Boolean))].slice(0,30).sort().join(',');
 useEffect(()=>{
  if(!symbol||!timeframe)return;
  const tf=toBackendTimeframe(timeframe);
  let stream,retry,disposed=false,attempt=0;
  let pageHidden=false;
  const disconnect=()=>{clearTimeout(retry);if(stream){const previous=stream;stream=null;previous.onmessage=null;previous.onerror=null;previous.close();}};
  const connect=()=>{
   disconnect();
   if(disposed||pageHidden||document.visibilityState==='hidden')return;
   setStatus('connecting');
   const current=new EventSource(publicMarketApi.streamUrl(symbol,tf,watchKey.split(',').filter(Boolean)),{withCredentials:false});
   stream=current;
   current.onmessage=event=>{
    if(disposed||stream!==current)return;
    let message;try{message=JSON.parse(event.data);}catch{return;}
    const {type,data}=message||{};
    if(type==='connection.ready'){
     attempt=0;setStatus('ready');setNow(Date.now());return;
    }
    if(type==='market.quote'&&watchKey.split(',').includes(data?.symbol)){
     setMarket(old=>{
      const prior=old.quotesBySymbol[data.symbol];
      const previousTime=Number(prior?.providerTimestampMs||0),nextTime=Number(data.providerTimestampMs||0);
      if(previousTime>nextTime)return old;
      return {...old,quotesBySymbol:{...old.quotesBySymbol,[data.symbol]:data},
       historyRecoveryRevision:old.historyRecoveryRevision+(data.symbol===symbol&&prior?.isStale===true&&data.isStale===false?1:0)};
     });
     return;
    }
    if(!['market.candle.update','market.candle.closed','market.candle.corrected'].includes(type)||data?.symbol!==symbol||data.timeframe!==tf||data.synthetic)return;
    setMarket(old=>{
     const key=symbol+':'+tf,prior=old.candlesByKey[key];
     if(prior&&Number(data.openTimeMs)<Number(prior.openTimeMs)){
      return type==='market.candle.corrected'?{...old,historyRecoveryRevision:old.historyRecoveryRevision+1}:old;
     }
     if(prior&&isOlderCandle(data,prior))return old;
     return {...old,candlesByKey:{[key]:data}};
    });
   };
   current.onerror=()=>{
    if(disposed||stream!==current)return;
    disconnect();setStatus('disconnected');
    if(!pageHidden&&document.visibilityState!=='hidden')retry=setTimeout(connect,Math.min(30000,1000*2**Math.min(attempt++,5)));
   };
  };
  const visibility=()=>{if(document.visibilityState==='hidden'){disconnect();setStatus('disconnected');}else if(!stream&&!pageHidden)connect();};
  const pagehide=()=>{pageHidden=true;disconnect();setStatus('disconnected');};
  const pageshow=()=>{if(!pageHidden)return;pageHidden=false;if(document.visibilityState!=='hidden')connect();};
  const clock=setInterval(()=>setNow(Date.now()),1000);
  connect();document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',pageshow);
  return()=>{disposed=true;disconnect();clearInterval(clock);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageshow);};
 },[symbol,timeframe,watchKey]);
 const markets=useMemo(()=>instruments.map(instrument=>{
  const q=market.quotesBySymbol[instrument.symbol];
  const live=status==='ready'&&fresh(q,now)&&q.sessionOpen!==false&&now-Number(q.providerTimestampMs)<=Number(instrument.maxQuoteAgeMs||5000);
  return {...instrument,...(q||{}),sessionOpen:q?.sessionOpen??instrument.sessionOpen,live,
   displayBid:q?.bid??null,displayAsk:q?.ask??null,displayLast:q?.last??q?.price??null,bid:live?q.bid:null,ask:live?q.ask:null};
 }),[instruments,market.quotesBySymbol,now,status]);
 return {market,markets,connection:{status},subscribeMarket:()=>()=>{}};
}
