import React from 'react';
import { createRoot } from 'react-dom/client';
import MobileTraderShell from '../../src/pages/MobileTraderShell.jsx';
import { AuthContext } from '../../src/auth/AuthProvider.jsx';
import { TradingContext } from '../../src/store/TradingProvider.jsx';
import { initialTradingState } from '../../src/store/tradingReducer.js';
import '../../src/index.css';
import '../../src/styles/acg-pure-black.css';

// Isolated terminal with no execution transport. Record any command attempt.
const params = new URLSearchParams(location.search);
const market = {
  symbol:'GBPUSD', displaySymbol:'GBP/USD', assetClass:'FOREX',
  baseCurrency:'GBP', quoteCurrency:'USD', marginCurrency:'USD', pnlCurrency:'USD',
  sessionOpen:true, live:true, marketState:'LIVE', bid:1.27777, ask:1.27797,
  tickSize:0.00001, pipSize:0.0001, volumeStep:0.01, minVolume:0.01,
  maxVolume:10, contractSize:100000, defaultLeverage:100, commissionPerLotPerSide:0,
};
const account = {
  id:'landscape-test', status:'ACTIVE', currency:'USD', financialRevision:1,
  tradingEnabled:!params.has('blocked'), leverage:100, state:{balance:100000},
};
const record = {accountId:account.id, symbol:market.symbol, side:'BUY'};
const log = window.landscapeQA = {commands:[], subscriptions:0, releases:0};
const history = async () => ({items:[]});
const store = {
  ...initialTradingState,
  connection:{status:'ready'},
  commands:new Proxy({
    executionStatus: async ref => {
      log.checks = (log.checks || 0) + 1;
      return {...ref, state:window.recoveryState || 'REJECTED', canFinalize:window.missing === true};
    },
    finalizeExecution: async ref => {
      log.finalized = (log.finalized || 0) + 1;
      return {...ref, state:'CONFIRMED_NOT_EXECUTED'};
    },
    historyOrders:history, historyDeals:history, historyPositions:history}, {
    get(obj,key) {
      return obj[key] || (async command => {
        log.commands.push(key);
        if (params.has('interrupt')) {
          log.persisted = JSON.parse(localStorage.getItem('acg-mobile-v4-recovery:' + command.accountId) || 'null')?.clientOrderId === command.clientOrderId;
          return new Promise(() => {});
        }
        throw Object.assign(new Error('Isolated test rejected the command'), { status: 422 });
      });
    },
  }),
  subscribeMarket(){ log.subscriptions++; return () => { log.releases++; }; },
  trading:{
    ...initialTradingState.trading,
    accountsById:{[account.id]:account},
    valuationsByAccountId:{[account.id]:{
      accountId:account.id, balance:100000, equity:100000, floatingPnl:0, freeMargin:100000,
      financialRevision:1, complete:true, valuationStatus:'LIVE',
    }},
    positionsById:params.has('manage') ? {p1:{...record,id:'p1',entryPrice:1.27735,openVolume:0.1,status:'OPEN'}} : {},
    ordersById:params.has('manage') ? {o1:{...record,id:'o1',type:'STOP',stopPrice:1.27845,requestedVolume:0.1,status:'PENDING'}} : {},
  },
};
const auth = {authenticated:true,accessToken:null,principal:{
  accountIds:[account.id],selectedAccountId:account.id,accountGrants:[account],
},setSelectedAccountId(){}};
const markets = [market];
export function Fixture() {
  const [revision, advance] = React.useReducer(n => n + 1, 0);
  const value = {...store, requestSnapshot:advance, trading:{
    ...store.trading, snapshotRevisionByAccountId:{[account.id]:revision},
  }};
  return <AuthContext.Provider value={auth}><TradingContext.Provider value={value}>
    <MobileTraderShell mobileAudit={!params.has('legacy')} market={market} tick={market} markets={markets} activeSymbol={market.symbol}/>
  </TradingContext.Provider></AuthContext.Provider>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
