import React from 'react';
import { createRoot } from 'react-dom/client';
import DesktopTerminal from '../../src/components/trading-v2/DesktopTerminal.jsx';
import PropRiskStrip from '../../src/components/trading-v2/PropRiskStrip.jsx';
import AppErrorBoundary from '../../src/components/AppErrorBoundary.jsx';
import { AuthContext } from '../../src/auth/AuthProvider.jsx';
import { TradingContext } from '../../src/store/TradingProvider.jsx';
import '../../src/index.css';

// Completely local, read-only fixture; no auth tokens, order creation, or
// real trading data. Reproduce the desktop component tree at wide widths.
const market = {
  symbol:'BTCUSD',displaySymbol:'BTC/USD',name:'Bitcoin / US Dollar',assetClass:'CRYPTO',
  bid:60381.82,ask:60383.82,sessionOpen:true,marketState:'OPEN',isStale:false,
  tickSize:0.01,pipSize:0.01,volumeStep:0.01,minVolume:0.01,maxVolume:2,
  contractSize:1,quoteCurrency:'USD',pnlCurrency:'USD',leverage:2
};
const params = new URLSearchParams(window.location.search);
const baseAccount = {
  id:'fixture-account',accountCode:'FIXTURE-ONLY',accountType:'DEMO',status:'ACTIVE',
  currency:'USD',balance:100000,equity:100000,freeMargin:100000,margin:0,
  floatingPnl:0,valuationStatus:'LIVE',leverage:2,tradingEnabled:true,
  capabilities:{},tradingPermissions:{},riskPolicy:{},challenge:{}
};
const account = params.get('instant') === '1' ? {
  ...baseAccount, accountType: 'FUNDED', accountCode: 'INSTANT-FIXTURE', initialBalance: 5000,
  balance: 5080, equity: 5050, floatingPnl: -30, dailyStartEquity: 5200,
  freeMargin: 4950, usedMargin: 100, leverage: 50, riskProcessingState: 'RESOLVED',
  capabilities: { commercialProduct: 'ACG_INSTANT' }, riskPolicy: { maxMarginUsagePercent: '50' },
  riskDayKey: '2026-12-12', instantRisk: {
    originalAllocation: '5000', permanentFloor: '4920', dailyLossLimit: '150', floatingLossLimit: '150',
    dailyPausedRiskDayKey: '2026-12-12',
  },
} : baseAccount;
const noop = () => {};
const props = {
  market, tick:{symbol:'BTCUSD',bid:market.bid,ask:market.ask},markets:[market],
  activeSymbol:'BTCUSD',account,accounts:[account],activeAccountId:account.id,
  positions:[],positionHistory:[],pendingOrders:[],journal:[],
  watchlists:{activeList:null,isWatched:()=>false,toggleSymbol:noop,watchedSymbols:[]},
  timeframe:'30m',chartMode:'candles',selectedTool:'cursor',
  lots:0.01,sizingMode:'lots',riskPercent:0.5,orderType:'market',
  exposureAllowed:false,exposureBlockReason:'Fixture: commands always disabled',
  executionCommandPending:false,readOnly:false,
  onManualOrder:()=>{throw new Error('Test fixture must never place trades');},
  onExecutePlan:()=>{throw new Error('Test fixture must never place trades');},
  onClosePosition:()=>{throw new Error('Test fixture must never close trades');}
};
function IntentionallyBrokenDesktop() {
  throw new TypeError("Cannot read properties of undefined (reading 'map')");
}
const diagnosticFixture = new URLSearchParams(window.location.search).get('simulateCrash') === '1';
window.__acgDesktopFixtureErrors=[];
createRoot(document.getElementById('root'),{
  onUncaughtError:(error,info)=>{
    window.__acgDesktopFixtureErrors.push({
      message:error?.message||String(error),
      componentStack:info?.componentStack||''
    });
  }
}).render(diagnosticFixture
  ? <AppErrorBoundary><IntentionallyBrokenDesktop/></AppErrorBoundary>
  : <AuthContext.Provider value={{authenticated:true,accessToken:null,principal:null,logout:noop}}>
    <TradingContext.Provider value={{market:{candlesByKey:{}},connection:{status:'ready'},subscribeMarket:()=>noop}}>
      {params.get('layout') === 'mobile' ? <PropRiskStrip account={account} embedded /> : <DesktopTerminal {...props}/>}
    </TradingContext.Provider>
  </AuthContext.Provider>
);
