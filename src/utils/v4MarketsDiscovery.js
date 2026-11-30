import { marketCategoryId } from './marketClassification.js';
import { commoditySearchTerms, commoditySubgroup, isCommodityInstrument } from './commodityPresentation.js';
import { formatInstrumentPrice, instrumentPipSize } from './instrumentFormatting.js';

const number=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
const change=item=>number(item?.changePercent??item?.percentChange??item?.changePct??item?.dailyChangePercent??item?.dayChangePercent);
const volume=item=>number(item?.volume??item?.dayVolume??item?.sessionVolume);
const category=item=>isCommodityInstrument(item)?'commodities':marketCategoryId(item);
const isEquity=item=>['EQUITY','STOCK','STOCKS'].includes(String(item?.assetClass||'').toUpperCase());
export function v4StockListingCountry(item) {
  if(!isEquity(item))return null;
  if(category(item)==='india')return 'india';
  const raw=String(item?.listingCountry||item?.countryCode||item?.exchangeCountry||item?.country||item?.marketCountry||'').trim().toLowerCase();
  if(['in','ind','india'].includes(raw))return 'india';
  if(['us','usa','united states','united states of america'].includes(raw))return 'us';
  if(raw)return null; // Do not mislabel future European/Asian shares as US.
  return category(item)==='stocks'?'us':null; // Current non-India catalog is US-listed.
}
const searchable=item=>[` ${item.symbol||''}`,item.displaySymbol,item.name,item.assetClass,commoditySearchTerms(item)].filter(Boolean).join(' ').toLowerCase();
const V4_MARKET_GROUPS = [
  ['forex','Forex'],['commodities','Commodities'],['stocks','Stocks'],
  ['crypto','Crypto'],['indices','Indices'],['other','Other'],
];
export function v4MarketGroupForInstrument(item){
  // Indian market classification describes venue, not the financial product.
  // Group all countries' indices as Indices, equity as Stocks, FX as Forex.
  if(isEquity(item))return 'stocks';
  const asset=String(item?.assetClass||'').toUpperCase();
  if(['INDEX','INDICES'].includes(asset))return 'indices';
  if(['FOREX','FX'].includes(asset))return 'forex';
  if(asset==='CRYPTO')return 'crypto';
  if(isCommodityInstrument(item))return 'commodities';
  return 'other';
}
export function buildV4MarketSections(rows,{category:selected='forex',search=''}={}){
  const grouped=selected==='favorites'||Boolean(search.trim());
  if(!grouped){
    return [{id:selected,label:null,layout:selected==='forex'?'forex':['stocks','crypto','indices'].includes(selected)?'last':'mixed',rows}];
  }
  return V4_MARKET_GROUPS.map(([id,label])=>{
    const matching=rows.filter(item=>v4MarketGroupForInstrument(item)===id);
    return {id,label,layout:id==='forex'?'forex':id==='commodities'?'mixed':'last',rows:matching};
  }).filter(section=>section.rows.length>0);
}
const compareSymbol=(a,b)=>String(a?.symbol||'').localeCompare(String(b?.symbol||''));

export function selectV4Markets({markets=[],category:selected='forex',commodityView='all',stockCountry='us',watched=[],search='',view='popular',recent=[],popularSymbols=[]}={}) {
  const q=search.trim().toLowerCase().replaceAll('/','');
  let rows=markets.filter(item=>item?.marketDataAvailable!==false);
  if(q){
    // Search discovers the entire instrument catalog, including indices
    // which do not have a standalone V4 navigation category.
    rows=rows.filter(item=>searchable(item).replaceAll('/','').includes(q));
  } else {
    if(selected==='favorites'){
      const saved=new Set(watched);
      rows=rows.filter(item=>saved.has(item.symbol));
    } else if(selected==='stocks'){
      rows=rows.filter(item=>v4StockListingCountry(item)===stockCountry);
    } else if(selected!=='all'){
      rows=rows.filter(item=>category(item)===selected);
    }
    if(selected==='commodities'&&commodityView!=='all')rows=rows.filter(item=>commoditySubgroup(item)===commodityView);
  }
  const popular=new Map(popularSymbols.map((symbol,index)=>[symbol,index]));
  const recentIndex=new Map(recent.map((symbol,index)=>[symbol,index]));
  const effectiveView=q?'all':view;
  if(effectiveView==='recent')rows=rows.filter(item=>recentIndex.has(item.symbol)).sort((a,b)=>recentIndex.get(a.symbol)-recentIndex.get(b.symbol));
  else if(effectiveView==='movers')rows=rows.filter(item=>change(item)!==null).sort((a,b)=>Math.abs(change(b))-Math.abs(change(a))||compareSymbol(a,b));
  else if(effectiveView==='active')rows=rows.filter(item=>volume(item)!==null).sort((a,b)=>volume(b)-volume(a)||compareSymbol(a,b));
  else if(effectiveView==='popular')rows=rows.sort((a,b)=>(popular.get(a.symbol)??Number.MAX_SAFE_INTEGER)-(popular.get(b.symbol)??Number.MAX_SAFE_INTEGER)||compareSymbol(a,b));
  else rows=rows.sort(compareSymbol);
  return rows;
}
export function v4MarketPricePresentation(item, forex=false) {
  const bid=number(item?.bid),ask=number(item?.ask);
  const state=String(item?.marketState||'').toUpperCase();
  const blocked=['WAITING','STALE','DISCONNECTED','ERROR','SUBSCRIPTION_ERROR','DISABLED','UNAVAILABLE','CLOSED'].includes(state);
  const liveBook=bid!==null&&ask!==null&&bid>0&&ask>=bid
    &&item?.isStale!==true&&item?.marketDataAvailable!==false
    &&item?.sessionOpen!==false&&item?.live!==false&&!blocked;
  // This fallback is only a last-known UI quote, never an executable book.
  const cachedBid=number(item?.displayBid),cachedAsk=number(item?.displayAsk);
  const cachedBook=cachedBid!==null&&cachedAsk!==null&&cachedBid>0&&cachedAsk>=cachedBid;
  const shownBid=liveBook?bid:cachedBook?cachedBid:null;
  const shownAsk=liveBook?ask:cachedBook?cachedAsk:null;
  const pip=instrumentPipSize(item);
  const latestLast=number(item?.last??item?.price??item?.mid);
  const cachedLast=number(item?.displayLast);
  const last=latestLast!==null&&latestLast>0&&item?.isStale!==true&&item?.live!==false
    &&item?.sessionOpen!==false&&!blocked?latestLast:cachedLast!==null&&cachedLast>0?cachedLast:null;
  const liveLast=latestLast!==null&&latestLast>0&&item?.live!==false&&item?.isStale!==true
    &&item?.sessionOpen!==false&&!blocked;
  const chg=change(item);
  return {
    bid:shownBid!==null?formatInstrumentPrice(shownBid,item):'—',
    ask:shownAsk!==null?formatInstrumentPrice(shownAsk,item):'—',
    spread:shownBid!==null&&shownAsk!==null&&Number.isFinite(pip)&&pip>0
      ? `${((shownAsk-shownBid)/pip).toFixed(1)}p`:'—',
    last:last!==null?formatInstrumentPrice(last,item):'—',
    change:chg===null?'—':`${chg>=0?'+':''}${chg.toFixed(2)}%`,
    changeValue:chg,
    priceSource:liveBook||(!forex&&liveLast)?'live':cachedBook||(cachedLast!==null&&cachedLast>0)?'last':'pending',
  };
}
