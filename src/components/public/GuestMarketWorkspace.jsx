import React,{useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {ArrowUpRight,ChevronDown,LockKeyhole,PanelRightOpen,Settings2,Star,X} from 'lucide-react';
import {TradingContext} from '../../store/TradingProvider.jsx';
import ChartArea from '../trading-v2/ChartArea.jsx';
import ChartControls,{mapTimeframe} from '../trading-v2/ChartControls.jsx';
import IndicatorManager from '../trading-v2/IndicatorManager.jsx';
import InstrumentAvatar from '../trading-v2/InstrumentAvatar.jsx';
import WatchlistSection from '../trading-v2/WatchlistSection.jsx';
import DesktopWatchlist from '../trading-v2/desktop/DesktopWatchlist.jsx';
import DesktopChartSettingsPopover from '../trading-v2/desktop/DesktopChartSettingsPopover.jsx';
import {createIndicator} from '../../utils/indicators.js';
import {DEFAULT_DESKTOP_CHART_SETTINGS,normalizeDesktopChartSettings} from '../../utils/desktopChartSettings.js';
import {formatInstrumentPrice} from '../../utils/instrumentFormatting.js';
import {useWatchlists} from '../../hooks/useWatchlists.js';
import {GUEST_TIMEFRAMES,readPublicChartContext,savePublicChartContext} from '../../public/guestMarkets.js';
import {usePublicCatalog,usePublicMarketFeed} from '../../public/usePublicMarketFeed.js';
import ACGStartupLoader from '../ACGStartupLoader.jsx';
import './GuestMarketWorkspace.css';
import '../../styles/chart-tools.css';

const EMPTY=[];
const INDICATOR_KEY='acg-trader-guest-indicators-v2';
const SETTINGS_KEY='acg-trader-public-chart-settings-v1';
function readJSON(key,fallback){try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}}
function GuestHeader(){
 return <header className="acg-guest-header">
  <a href="/" className="acg-guest-brand" aria-label="ACG Trader landing page">
    <img src="/acg-tab-icon.svg?v=1" alt="" width="30" height="30"/><span>ACG <span className="acg-guest-brand-muted">Trader</span></span>
  </a>
  <span className="acg-guest-state" aria-label="Guest workspace">Explore Markets</span>
  <div className="acg-guest-header-actions"><a href="/login">Log in</a><a href="/signup" className="acg-guest-primary" data-acg-gated="demo">Sign up <ArrowUpRight size={15}/></a></div>
 </header>;
}
export default function GuestMarketWorkspace(){
 const catalog=usePublicCatalog();
 const initial=useMemo(()=>readPublicChartContext(),[]);
 const [symbol,setSymbol]=useState(initial?.symbol||'EURUSD');
 const [timeframe,setTimeframe]=useState(GUEST_TIMEFRAMES.find(t=>t.key===initial?.timeframe)?.label||'30m');
 const [chartMode,setChartMode]=useState(initial?.chartMode||'candles');
 const [selectedTool,setSelectedTool]=useState('cursor');
 const [libraryOpen,setLibraryOpen]=useState(false);
 const [watchlistOpen,setWatchlistOpen]=useState(()=>window.innerWidth>=1024);
 const [desktop,setDesktop]=useState(()=>window.matchMedia('(min-width:1024px)').matches);
 const [marketPanelMode,setMarketPanelMode]=useState('watchlist');
 const [viewportSymbols,setViewportSymbols]=useState([]);
 const marketSearchRef=useRef(null);
 useEffect(()=>{
  const media=window.matchMedia('(min-width:1024px)');
  const change=event=>setDesktop(event.matches);
  media.addEventListener?.('change',change);
  return()=>media.removeEventListener?.('change',change);
 },[]);
 const updateViewport=useCallback(symbols=>setViewportSymbols(old=>old.join(',')===symbols.join(',')?old:symbols),[]);
 const [marketListOpen,setMarketListOpen]=useState(false);
 const [query,setQuery]=useState('');
 const [settingsOpen,setSettingsOpen]=useState(false);
 const [drawingTools,setDrawingTools]=useState(true);
 const [focusMode,setFocusMode]=useState(false);
 const [focus,setFocus]=useState(null);
 const [settings,setSettings]=useState(()=>normalizeDesktopChartSettings(readJSON(SETTINGS_KEY,DEFAULT_DESKTOP_CHART_SETTINGS)));
 const [indicators,setIndicators]=useState(()=>{const stored=readJSON(INDICATOR_KEY,[]);return Array.isArray(stored)?stored.filter(x=>x?.instanceId&&x?.id).slice(0,12):[];});
 const [favorites,setFavorites]=useState(['ema','rsi']);
 const instruments=catalog.instruments||EMPTY;
 const watchlists=useWatchlists(instruments,{storageKey:'acg-trader-public-watchlists-v1'});
 const instrument=instruments.find(item=>item.symbol===symbol)||instruments[0]||null;
 const active=instrument?.symbol||null;
 const tf=mapTimeframe(timeframe);
 const subscriptionSymbols=useMemo(()=>[...new Set([...(watchlistOpen&&desktop?viewportSymbols:[]),...watchlists.activeSymbols])].filter(s=>instruments.some(i=>i.symbol===s)),[watchlistOpen,desktop,viewportSymbols,watchlists.activeSymbols,instruments]);
 const feed=usePublicMarketFeed(active,tf,subscriptionSymbols,instruments);
 const market=feed.markets.find(item=>item.symbol===active)||instrument;
 const quote=feed.market.quotesBySymbol[active];
 const matches=useMemo(()=>instruments.filter(item=>(item.symbol+' '+item.name+' '+item.displaySymbol).toLowerCase().includes(query.trim().toLowerCase())),[instruments,query]);
 useEffect(()=>{
  if(!active)return;
  if(symbol!==active)setSymbol(active);
  document.title=(instrument.displaySymbol||active)+' · ACG Trader';
  savePublicChartContext({symbol:active,timeframe:tf,chartMode});
 },[active,symbol,tf,chartMode,instrument?.displaySymbol]);
 useEffect(()=>{try{localStorage.setItem(INDICATOR_KEY,JSON.stringify(indicators));}catch{/* optional */}},[indicators]);
 useEffect(()=>{try{localStorage.setItem(SETTINGS_KEY,JSON.stringify(settings));}catch{/* optional */}},[settings]);
 const select=next=>{setSymbol(next);setMarketListOpen(false);setSelectedTool('cursor');};
 const add=id=>setIndicators(old=>old.length>=12?old:[...old,createIndicator(id)]);
 const remove=id=>setIndicators(old=>old.filter(i=>i.instanceId!==id));
 const toggle=id=>setIndicators(old=>old.map(i=>i.instanceId===id?{...i,visible:i.visible===false}:i));
 const update=(id,next)=>setIndicators(old=>old.map(i=>i.instanceId===id?{...i,settings:{...i.settings,...next}}:i));
 const enabled=Boolean(instrument);
 const status=feed.connection.status==='ready'&&market?.live?'Live':market?.sessionOpen===false?'Market closed':quote?'Last price':catalog.loading?'Connecting':'Connecting';
 return <TradingContext.Provider value={feed}>
  <div className="acg-guest-workspace" data-acg-guest-workspace="true">
   <GuestHeader/>
   {!enabled?<main className="flex flex-1 items-center justify-center px-6 text-center">
    {catalog.loading?<ACGStartupLoader/>:<div className="max-w-[360px]"><h1 className="text-xl font-semibold">Explore Markets</h1>
     <p className="mt-2 text-sm text-neutral-400">Public market access is currently unavailable. Sign in to your trading account.</p>
     <a className="mt-5 inline-block rounded-md bg-white px-6 py-3 text-sm font-semibold text-black" href="/login">Log in</a></div>}
   </main>:<>
    <div className="acg-guest-toolbar" data-acg-public-live-toolbar>
      <div className="acg-guest-selector">
       <button className="acg-guest-market-button" type="button" onClick={()=>setMarketListOpen(x=>!x)} aria-label="Select market" aria-expanded={marketListOpen}>
        <InstrumentAvatar instrument={instrument} size={22} sampleOnly singleAsset/>
        <strong>{instrument.displaySymbol||active}</strong><ChevronDown size={14}/>
       </button>
       {marketListOpen&&<div className="acg-guest-markets" role="group" aria-label="Select instrument">
        <input aria-label="Search markets" placeholder="Search markets" value={query} onChange={event=>setQuery(event.target.value)}/>
        {matches.map(item=><div className="acg-guest-market-row" key={item.symbol}>
         <button type="button" aria-pressed={active===item.symbol} onClick={()=>select(item.symbol)}><InstrumentAvatar instrument={item} size={22} sampleOnly/><strong>{item.displaySymbol||item.symbol}</strong><span>{item.name}</span></button>
         <button type="button" aria-label={(watchlists.isWatched(item.symbol)?'Remove ':'Add ')+item.symbol+' to watchlist'} onClick={()=>watchlists.toggleSymbol(item.symbol)}><Star size={14} fill={watchlists.isWatched(item.symbol)?'currentColor':'none'}/></button>
        </div>)}
       </div>}
      </div>
      <span className="acg-public-price" data-acg-public-quote={active}>{quote?formatInstrumentPrice(quote.last??quote.price,instrument):'—'}</span>
      <span className="acg-public-status" data-acg-public-market-status>{status}</span>
      <button className="acg-guest-action" type="button" aria-label="Watchlist" aria-expanded={watchlistOpen} onClick={()=>setWatchlistOpen(x=>!x)}><PanelRightOpen size={16}/> <span>Watchlist</span></button>
      <button className="acg-guest-action" type="button" aria-label="Chart settings" onClick={()=>setSettingsOpen(x=>!x)}><Settings2 size={16}/></button>
      <DesktopChartSettingsPopover open={settingsOpen} settings={settings} onChange={setSettings} onClose={()=>setSettingsOpen(false)} v4Theme/>
    </div>
    <div className="acg-public-chart-controls"><ChartControls timeframe={timeframe} onTimeframe={setTimeframe}
      chartMode={chartMode} onChartMode={setChartMode} onIndicators={()=>setLibraryOpen(x=>!x)}
      drawingsOpen={drawingTools} onToggleDrawings={()=>setDrawingTools(x=>!x)}
      fullscreen={focusMode} onFullscreen={()=>setFocusMode(x=>!x)}/></div>
    <main className="acg-guest-main">
      <section className="acg-guest-chart" aria-label="Interactive market chart">
       <ChartArea symbol={active} drawingStorageSymbol={'PUBLIC_'+active} instrument={market}
        chartTimeframe={tf} chartMode={chartMode} onChartMode={setChartMode}
        tick={market?.live?quote:null} price={market?.bid} ask={market?.ask}
        publicAccess selectedTool={selectedTool} onSelectTool={setSelectedTool}
        indicators={indicators} onToggleIndicator={toggle} onRemoveIndicator={remove}
        onOpenIndicatorSettings={id=>{setFocus(id);setLibraryOpen(true);}}
        positions={EMPTY} pendingOrders={EMPTY} embedded desktopEnhanced focusMode={focusMode}
        hideToolbar={!drawingTools} chartSettings={settings}/>
      </section>
      {watchlistOpen&&!focusMode&&<aside className="acg-public-watchlist">{desktop?<DesktopWatchlist markets={feed.markets} activeSymbol={active}
        watchlists={watchlists} onSelectSymbol={select} readOnly mode={marketPanelMode} onModeChange={setMarketPanelMode}
        onClose={()=>setWatchlistOpen(false)} searchRef={marketSearchRef} onViewportQuoteSymbolsChange={updateViewport}/>:<WatchlistSection markets={feed.markets} activeSymbol={active}
        watchlists={watchlists} onOpenTrade={select} onAddInstrument={()=>setMarketListOpen(true)} readOnly/>}</aside>}
      {libraryOpen&&<aside className="acg-guest-library" aria-label="Indicators">
        <div className="acg-guest-library-header"><strong>Indicators</strong><button type="button" aria-label="Close indicators" onClick={()=>setLibraryOpen(false)}><X size={17}/></button></div>
        <IndicatorManager limit={12} applied={indicators} favorites={favorites} focusInstanceId={focus} onAdd={add}
         onRemove={remove} onToggleVisible={toggle} onUpdate={update} onToggleFavorite={id=>setFavorites(items=>items.includes(id)?items.filter(x=>x!==id):[...items,id])} onClearFocus={()=>setFocus(null)}/>
      </aside>}
    </main></>}
    <footer className="acg-guest-footer"><span>Market data for charting. Sign in to trade.</span><div>
      <a href="/login/broker" data-acg-gated="account"><LockKeyhole size={13}/> Connect broker / prop account</a><a href="/login">Sign in to your account</a></div></footer>
  </div>
 </TradingContext.Provider>;
}
