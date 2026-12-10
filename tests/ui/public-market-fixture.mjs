// Explicit CI-only market contract fixture. Never bundled or used in production.
// It proves HTTP history/SSE transport and UI behavior, not live MT5 availability.
const instruments=[
 {symbol:'EURUSD',name:'Euro / US Dollar',displaySymbol:'EUR/USD',assetClass:'FOREX',baseCurrency:'EUR',quoteCurrency:'USD',digits:5,tickSize:0.00001},
 {symbol:'XAUUSD',name:'Gold / US Dollar',displaySymbol:'XAUUSD',assetClass:'METAL',baseCurrency:'XAU',quoteCurrency:'USD',digits:2,tickSize:0.01},
 {symbol:'BTCUSD',name:'Bitcoin / US Dollar',displaySymbol:'BTC/USD',assetClass:'CRYPTO',baseCurrency:'BTC',quoteCurrency:'USD',digits:2,tickSize:0.01},
].map(x=>({...x,sessionOpen:true,maxQuoteAgeMs:5000,softQuoteAgeMs:3000,executionEnabled:false,timezone:'UTC',tradingSessions:[]}));
const steps={'1m':60000,'5m':300000,'15m':900000,'30m':1800000,'1h':3600000,'4h':14400000,'1d':86400000,'1w':604800000};
const prices={EURUSD:1.08321,XAUUSD:2514.12,BTCUSD:64120.25};
const base=Date.now();
const stepPrice=s=>s==='EURUSD'?0.00001:0.01;
const round=(s,p)=>Number(p.toFixed(s==='EURUSD'?5:2));
function bar(s,tf,t,i=0){
 const price=prices[s]+stepPrice(s)*i;
 return {symbol:s,timeframe:tf,openTimeMs:t,closeTimeMs:t+steps[tf],time:t/1000,open:round(s,price),high:round(s,price+stepPrice(s)*6),low:round(s,price-stepPrice(s)*4),close:round(s,price+stepPrice(s)*2),complete:false,synthetic:false,volumeMode:'tick',displayVolume:20+i,tickCount:20+i,stateEpoch:base,stateVersion:i+100};
}
export function createPublicMarketFixture(origin){
 const calls=[],violations=[];let enabled=true;let activeStreams=0;let sentUpdates=0;
 function serve(req,res){
  const u=new URL(req.url,'http://127.0.0.1:65534');
  if(!u.pathname.startsWith('/v1/public/market/'))return false;
  calls.push(u.pathname);
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Cache-Control':'no-store'};
  if(req.method!=='GET'||req.headers.authorization||req.headers.cookie){violations.push(req.method+' '+u.pathname);res.writeHead(403,headers);res.end('{}');return true;}
  if(!enabled){res.writeHead(503,{...headers,'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'PUBLIC_MARKET_DISABLED'}}));return true;}
  const symbol=u.searchParams.get('symbol'),tf=u.searchParams.get('timeframe');
  const json=x=>{res.writeHead(200,{...headers,'Content-Type':'application/json'});res.end(JSON.stringify(x));};
  if(u.pathname.endsWith('/catalog')){json({instruments,timeframes:Object.keys(steps)});return true;}
  if(!prices[symbol]||!steps[tf]){res.writeHead(400,headers);res.end('{}');return true;}
  const bucket=Math.floor(Date.now()/steps[tf])*steps[tf];
  if(u.pathname.endsWith('/candles')){
   const end=Number(u.searchParams.get('before'))||bucket+steps[tf];
   const bars=Array.from({length:80},(_,i)=>({...bar(symbol,tf,end-(80-i)*steps[tf],i),complete:i<79}));
   json({symbol,timeframe:tf,candles:bars,pagination:{hasMore:false,nextBefore:bars[0].openTimeMs,limit:80}});return true;
  }
  if(u.pathname.endsWith('/stream')){
   res.writeHead(200,{...headers,'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
   activeStreams++;let i=0;
   const send=(type,data)=>res.write('data: '+JSON.stringify({type,data})+'\n\n');
   send('connection.ready',{symbol,timeframe:tf});
   const watch=[...new Set([symbol,...(u.searchParams.get('watch')||'').split(',').filter(s=>prices[s])])];
   const tick=()=>{i++;sentUpdates++;const now=Date.now();
    for(const s of watch){const last=round(s,prices[s]+stepPrice(s)*(80+i));send('market.quote',{symbol:s,last,price:last,bid:last,ask:round(s,last+stepPrice(s)*2),providerTimestampMs:now,receivedAtMs:now,timeMs:now,sessionOpen:true,isStale:false});}
    send('market.candle.update',bar(symbol,tf,Math.floor(now/steps[tf])*steps[tf],80+i));
   };
   tick();const timer=setInterval(tick,600);
   res.once('close',()=>{clearInterval(timer);activeStreams--;});
   return true;
  }
  res.writeHead(404,headers);res.end('{}');return true;
 }
 return {serve,calls,violations,setEnabled(v){enabled=v;},get activeStreams(){return activeStreams;},get sentUpdates(){return sentUpdates;}};
}
