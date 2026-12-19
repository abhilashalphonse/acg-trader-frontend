// Development-only fixture using real chart components and deterministic candles.
// Not an application entry point; never authenticates or submits orders.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AuthContext } from '../../src/auth/AuthProvider.jsx';
import { TradingContext } from '../../src/store/TradingProvider.jsx';
import ChartArea from '../../src/components/trading-v2/ChartArea.jsx';
import IndicatorManager from '../../src/components/trading-v2/IndicatorManager.jsx';
import { createIndicator } from '../../src/utils/indicators.js';
import { getDrawingSnapshot } from '../../src/utils/drawingStore.js';
import '../../src/index.css';
import '../../src/styles/acg-pure-black.css';
import '../../src/styles/chart-tools.css';

// Deterministic intraday candles with impulses and reversals for the study tests.
function sessionCandles() {
  let price = 1.083, seed = 41;
  const rand = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
  const history = Array.from({ length: 2040 }, (_, i) => {
    const time = Date.parse('2026-09-24T00:00:00Z') / 1000 + i * 60;
    const open = price + 0.0007 * Math.sin((i - 2040) / 8);
    const close = price + 0.0007 * Math.sin((i - 2039) / 8);
    return { time, open, close, high: Math.max(open, close) + 0.0001, low: Math.min(open, close) - 0.0001,
      providerVolume: 120 + i % 80, complete: true };
  });
  return history.concat(Array.from({ length: 240 }, (_, i) => {
    const open = price;
    const impulse = ({ 145: 12, 163: -11, 182: -14, 201: 13, 220: 12 })[i] || 0;
    const close = open + (impulse + (rand() - 0.48) * 7 + Math.sin(i / 5)) * 0.00006;
    price = close;
    return { time: Date.parse('2026-09-25T10:00:00Z') / 1000 + i * 60, open, close,
      high: Math.max(open, close) + rand() * 0.00012, low: Math.min(open, close) - rand() * 0.00012,
      providerVolume: 100 + Math.round(rand() * 300), complete: i !== 239 };
  }));
}
const rail = new URLSearchParams(location.search).get('rail');
const popup = new URLSearchParams(location.search).has('studies');
const candles = popup ? sessionCandles() : Array.from({ length: 180 }, (_, i) => {
  const open = 1.08 + i * 0.00003 + Math.sin(i * 0.4) * 0.0007;
  const close = open + Math.cos(i * 0.9) * 0.0004;
  return { time: 1790323200 + i * 60, open, high: Math.max(open, close) + 0.00025, low: Math.min(open, close) - 0.00025, close, providerVolume: 150 + i % 23 * 30 };
});
window.fetch = async request => {
  if (String(request).includes('/v1/market/candles')) {
    const query = new URL(request, location.href).searchParams;
    const before = Number(query.get('before')) || Infinity;
    const page = popup ? candles.filter(bar => bar.time * 1000 < before).slice(-Number(query.get('limit'))) : candles;
    const pagination = { hasMore: page.length > 0 && page[0] !== candles[0], nextBefore: page[0]?.time * 1000 };
    return new Response(JSON.stringify({ candles: page, pagination }), { headers: { 'Content-Type': 'application/json' } });
  }
  throw new Error('The chart fixture blocks backend requests.');
};
const auth = { authenticated: true };
const store = { market: { candlesByKey: {} }, connection: { status: 'connected' }, subscribeMarket: () => () => {} };
const instrument = { symbol: 'EURUSD', digits: 5, tickSize: 0.00001, pipSize: 0.0001, sessionOpen: true };

export default function Fixture() {
  const [liveCandle, setLiveCandle] = useState(null);
  const liveStore = { ...store, market: { ...store.market, candlesByKey: liveCandle ? { 'EURUSD:1m': liveCandle } : {} } };
  const [indicators, setIndicators] = useState([createIndicator('ema'), createIndicator('rsi')]);
  const [favorites, setFavorites] = useState(['ema', 'rsi']);
  const [tool, setTool] = useState('cursor');
  const [opened, setOpened] = useState(true);
  const [focus, setFocus] = useState(null);
  const remove = id => setIndicators(items => items.filter(item => item.instanceId !== id));
  const toggle = id => setIndicators(items => items.map(item => item.instanceId === id ? { ...item, visible: !item.visible } : item));
  useEffect(() => { window.chartToolsQA = { indicators, pushCandle: setLiveCandle, lastCandle: candles.at(-1), drawings: () => getDrawingSnapshot('EURUSD').present }; }, [indicators]);
  return <AuthContext.Provider value={auth}><TradingContext.Provider value={liveStore}>
    <header className="fixture-header"><strong>ACG Trader <span> / Chart workspace</span></strong>{popup && <button type="button" className="fixture-trigger" data-v4-header-tool="indicators" onClick={() => { setFocus(null); setOpened(v => !v); }}>∑  Indicators</button>}<span>TEST FIXTURE · SYNTHETIC DATA</span></header>
    <main className={popup ? "fixture-popup" : "fixture-layout"}><section className={rail === 'mobile' ? 'fixture-chart acg-mobile-audit-shell' : 'fixture-chart'} aria-label="Analysis chart"><ChartArea symbol="EURUSD" instrument={instrument} chartTimeframe="M1" chartMode="candles" price={candles.at(-1).close} ask={candles.at(-1).close + .0001} selectedTool={tool} onSelectTool={setTool} indicators={indicators} onToggleIndicator={toggle} onRemoveIndicator={remove} onOpenIndicatorSettings={id => { setFocus(id); setOpened(true); }} embedded desktopEnhanced chartOrderV4={rail === 'desktop'} auditMobile={rail === 'mobile'} drawingToolbarOverlay={rail === 'mobile'} fillAvailableHeight={rail === 'mobile'} /></section>
      {opened && <aside className={popup ? '' : 'fixture-library'}>{!popup && <div className="fixture-library-title"><strong>Indicators</strong></div>}<IndicatorManager popup={popup} onClearFocus={() => setFocus(null)} onClose={() => setOpened(false)} applied={indicators} favorites={favorites} focusInstanceId={focus} onAdd={id => setIndicators(items => [...items, createIndicator(id)])} onRemove={remove} onToggleVisible={toggle} onUpdate={(id, patch) => setIndicators(items => items.map(item => item.instanceId === id ? { ...item, settings: { ...item.settings, ...patch } } : item))} onToggleFavorite={id => setFavorites(items => items.includes(id) ? items.filter(item => item !== id) : [...items, id])} /></aside>}
    </main>
    <style>{`.fixture-popup{padding:10px}.fixture-popup .fixture-chart{height:calc(100dvh - 100px)}.fixture-trigger{font:500 12px system-ui;color:#eee;background:#222428;border:1px solid #383b42;border-radius:4px;padding:4px 10px;cursor:pointer}.fixture-header{align-items:center;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;padding:20px 24px;border-bottom:1px solid #2a303a;font:13px system-ui;color:#e1e8f2}.fixture-header span{color:#99a7ba;font-size:11px}.fixture-layout{display:grid;grid-template-columns:minmax(0,1fr) 440px;gap:16px;padding:16px;align-items:start}.fixture-chart{height:650px;min-width:0}.fixture-library{background:#0e1116;border:1px solid #2a303a;border-radius:12px;padding:20px;min-width:0}.fixture-library-title{display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;font:16px system-ui}.fixture-library-title span{color:#99a7ba;font-size:12px}@media(max-width:800px){.fixture-layout{grid-template-columns:minmax(0,1fr);padding:8px}.fixture-chart{height:440px}.fixture-library{padding:14px}.fixture-header{padding:14px}}`}</style>
  </TradingContext.Provider></AuthContext.Provider>;
}
createRoot(document.getElementById('root')).render(<Fixture />);
