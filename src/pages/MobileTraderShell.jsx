import MobileAiChat from '../components/ai/MobileAiChat.jsx';
import NativeAiChat from '../components/ai/NativeAiChat.jsx';
import {resetVerifiedDrawingOwnership} from '../components/ai/chartDrawingInventory.js';
import { isAiChatPreviewEnabled } from '../components/ai/aiPreview.js';
import '../styles/mobileAuditSurfaces.css';
import { mobileSizingPreferenceKey } from '../utils/mobileV4Preferences.js';
import { mobileRecoveryKey } from '../utils/mobileExecutionRecovery.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import MobileTradingHeader from '../components/trading-v2/MobileTradingHeader.jsx';
import useMobileLandscape from '../hooks/useMobileLandscape.js';
import MobileLandscapeExecutionPanel from '../components/trading-v2/MobileLandscapeExecutionPanel.jsx';
import MobileAuditHeader from '../components/trading-v2/MobileAuditHeader.jsx';
import { isAmbiguousExecutionError } from '../utils/executionReconciliation.js';
import { buildChartPendingAmendment } from '../utils/pendingOrderChartMove.js';
import MobileAuditManageDock from '../components/trading-v2/MobileAuditManageDock.jsx';
import MobileAuditExecutionDock from '../components/trading-v2/MobileAuditExecutionDock.jsx';
import MarketPanel from '../components/trading-v2/MarketPanel.jsx';
import ExecutionPanel from '../components/trading-v2/ExecutionPanel.jsx';
import MobileScalperMode from '../components/trading-v2/MobileScalperMode.jsx';
import FrontendSheet from '../components/trading-v2/FrontendSheet.jsx';
import PropRiskStrip from '../components/trading-v2/PropRiskStrip.jsx';
import ExecutionStatus from '../components/trading-v2/ExecutionStatus.jsx';
import MobileInstrumentSheet from '../components/trading-v2/MobileInstrumentSheet.jsx';
import MobileTradesSheet from '../components/trading-v2/MobileTradesSheet.jsx';
import MobileAccountSheet from '../components/trading-v2/MobileAccountSheet.jsx';
import { useTradingTerminal } from '../hooks/useTradingTerminal.js';
import { createIndicator, INDICATOR_LIBRARY } from '../utils/indicators.js';
import { calculateRiskOrderSizing, defaultPlannerStopDistance, estimateLossAtStopWithCosts, estimateStopRisk, evaluateRiskToolSetup } from '../utils/tradingRisk.js';
import { resolveExecutionPreview } from '../utils/executionPricing.js';
import { exposureAvailability } from '../utils/exposureAvailability.js';
import { isInstantAccount } from '../utils/accountPresentation.js';
import { readInstantRiskSummary } from '../utils/accountRisk.js';
import {
  normalizePriceToTick,
  normalizeProtectionPrice,
  normalizeVolumeToStep,
  pendingPriceDirection,
} from '../utils/tradingCommandNormalization.js';
import { formatInstrumentPrice, instrumentPipSize } from '../utils/instrumentFormatting.js';
import { normalizeTradePlanPatch } from '../utils/tradePlanNormalization.js';
import { effectiveTradePlan, validateTradePlanForExecution } from '../utils/tradePlanExecution.js';
import { resolveV4PositionSizing } from '../utils/v4ExecutionPrecision.js';

const INDICATOR_STORAGE_KEY = 'acg-trader-indicators-v1';
const INDICATOR_FAVORITES_KEY = 'acg-trader-indicator-favorites-v1';
const TERMINAL_PREFS_KEY = 'acg-trader-terminal-prefs-v1';

function loadIndicators() {
  if (typeof window === 'undefined') return [createIndicator('volume')].filter(Boolean);
  try {
    const stored = JSON.parse(window.localStorage.getItem(INDICATOR_STORAGE_KEY) || 'null');
    if (Array.isArray(stored)) return stored;
  } catch { /* defaults below */ }
  return [createIndicator('volume')].filter(Boolean);
}

function loadIndicatorFavorites() {
  const defaults = INDICATOR_LIBRARY.filter(item => item.favorite).map(item => item.id);
  if (typeof window === 'undefined') return defaults;
  try {
    const stored = JSON.parse(window.localStorage.getItem(INDICATOR_FAVORITES_KEY) || 'null');
    if (Array.isArray(stored)) return stored;
  } catch { /* defaults below */ }
  return defaults;
}

const ALLOWED_TIMEFRAMES = new Set(['1m', '5m', '15m', '30m', '1H', '4H', '1D', '1W']);

function normalizeTimeframePreference(value) {
  const raw = String(value || '');
  const aliases = { '1h': '1H', '4h': '4H', '1d': '1D', D: '1D', '1w': '1W' };
  const normalized = aliases[raw] || raw;
  return ALLOWED_TIMEFRAMES.has(normalized) ? normalized : '1m';
}

function loadTerminalPrefs() {
  if (typeof window === 'undefined') return {};
  try {
    const stored = JSON.parse(window.localStorage.getItem(TERMINAL_PREFS_KEY) || '{}');
    if (!stored || typeof stored !== 'object') return {};
    return { ...stored, timeframe: normalizeTimeframePreference(stored.timeframe) };
  } catch {
    return {};
  }
}

function formatMoneyForNotice(value, currency = 'USD') {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 2 }).format(number);
  } catch {
    return `${number.toFixed(2)} ${currency || ''}`.trim();
  }
}

function stamp() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

function settleChartLayout() {
  if (typeof window === 'undefined') return;
  const notify = () => window.dispatchEvent(new Event('resize'));
  window.requestAnimationFrame(() => {
    notify();
    window.requestAnimationFrame(notify);
  });
  window.setTimeout(notify, 80);
  window.setTimeout(notify, 220);
  window.setTimeout(notify, 420);
}

function fillEvent(result, fallback) {
  const deal = result?.deal;
  return {
    ...fallback,
    status: 'filled',
    fillPrice: Number(deal?.price ?? result?.order?.acceptedPrice ?? fallback.requestedPrice),
    slippage: Number(deal?.slippage || 0),
    positionId: result?.position?.id || deal?.positionId || null,
  };
}

export default function MobileTraderShell({ market, tick, markets = [], activeSymbol, onSelectSymbol = () => {}, watchlists = null, onViewportQuoteSymbolsChange = () => {}, mobileAudit = false, staffAiPreview = false, staffAiRuntime = null, publicChartHandoff = null }) {
  const shellRef = useRef(null);
  const noticeTimerRef = useRef(null);
  const executionDismissRef = useRef(null);
  const nativeFullscreenRef = useRef(false);
  const auditIdentityRef = useRef(null);
  const auditSubmissionRef = useRef(false);
  const restoredAuditRecovery = useRef(null);
  const [auditSubmitting, setAuditSubmitting] = useState(false);
  const [auditUnknownSubmission, setAuditUnknownSubmission] = useState(false);
  const prefsRef = useRef(loadTerminalPrefs());
  const trading = useTradingTerminal(markets);
  const { account, positions, pendingOrders, positionHistory, historyOrders, historyLoaded } = trading;
  const activeAuditAccount = useRef(trading.accountId);
  activeAuditAccount.current=trading.accountId;
  // Reuse the same fresh FX conversion quotes as the V4 desktop ticket.
  const auditAccount = useMemo(() => mobileAudit ? { ...account, conversionMarkets: markets } : account, [account, markets, mobileAudit]);
  const readOnly = String(account?.status || '').toUpperCase() === 'BREACHED';

  const [timeframe, setTimeframe] = useState(()=>({M1:'1m',M5:'5m',M15:'15m',M30:'30m',H1:'1H',H4:'4H',D1:'1D',W1:'1W'}[publicChartHandoff?.timeframe]||prefsRef.current.timeframe||'1m'));
  useEffect(()=>{const select=e=>setTimeframe(e.detail);window.addEventListener('acg-alert-timeframe',select);return()=>window.removeEventListener('acg-alert-timeframe',select);},[]);
  const [chartMode, setChartMode] = useState(publicChartHandoff?.chartMode || prefsRef.current.chartMode || 'candles');
  const [selectedTool, setSelectedTool] = useState('cursor');
  const favorite = watchlists?.isWatched?.(activeSymbol) === true;
  const setFavorite = () => watchlists?.toggleSymbol?.(activeSymbol);
  const [chartFocus, setChartFocus] = useState(false);
  const landscape = useMobileLandscape(mobileAudit && !chartFocus);
  const [lots, setLots] = useState(Number(prefsRef.current.lots) || 0.10);
  const [sizingMode, setSizingMode] = useState(prefsRef.current.sizingMode || 'lots');
  const [riskPercent, setRiskPercent] = useState(Number(prefsRef.current.riskPercent) || 0.5);
  const [orderType, setOrderType] = useState(prefsRef.current.orderType || 'market');
  const [tradePlan, setTradePlan] = useState(null);
  const [selectedOpenPositionId, setSelectedOpenPositionId] = useState(null);
  const [auditPreferenceRevision,setAuditPreferenceRevision]=useState(0);
  const [auditSizingPreference, setAuditSizingPreference] = useState(null);
  const [auditRecoveryMessage, setAuditRecoveryMessage] = useState('');
  const [auditCheckingStatus, setAuditCheckingStatus] = useState(false);
  const [auditChartSelection, setAuditChartSelection] = useState(null);
  const [auditManagement, setAuditManagement] = useState(null);
  const [positionProtectionDraft, setPositionProtectionDraft] = useState(null);
  const [positionProtectionSaving, setPositionProtectionSaving] = useState(false);
  const [historicalChartContext, setHistoricalChartContext] = useState(null);
  const [journal, setJournal] = useState([]);
  const [executionEvent, setExecutionEvent] = useState(null);
  const [indicators, setIndicators] = useState(loadIndicators);
  const [indicatorFavorites, setIndicatorFavorites] = useState(loadIndicatorFavorites);
  const [overlay, setOverlay] = useState(null);
  const aiPreview = mobileAudit && ((staffAiPreview === true && !trading.accountSwitching && !trading.accountGrantMissing) || isAiChatPreviewEnabled(import.meta.env.DEV, typeof window !== 'undefined' ? window.location.search : ''));
  const agentDrawingRef=useRef(null);
  const agentDrawingPort=useMemo(()=>({onReady:port=>{agentDrawingRef.current=port;},get:()=>agentDrawingRef.current}),[]);
  const scopedAiRuntime=staffAiRuntime?.accountId===trading.accountId&&!trading.accountSwitching&&!trading.accountGrantMissing?staffAiRuntime:null;
  const splitAi=aiPreview&&overlay==='ai'&&!chartFocus&&scopedAiRuntime?.runtimeMode==='WORKSPACE_CHAT';
  React.useLayoutEffect(()=>{
    resetVerifiedDrawingOwnership();
    return ()=>resetVerifiedDrawingOwnership();
  },[scopedAiRuntime?.sessionId,scopedAiRuntime?.accountId,scopedAiRuntime?.token,trading.accountId,trading.accountSwitching]);
  const [mobileChartReadout, setMobileChartReadout] = useState(null);
  const [notice, setNotice] = useState('');
  const exposure = exposureAvailability({ account, connectionStatus: trading.connection.status, market, commandState: trading.commandState });

  // Never let an account/symbol switch retain a previous account's draft or editors.
  useEffect(() => {
    if (!mobileAudit) return;
    const identity = `${trading.accountId || ''}:${activeSymbol || ''}`;
    if (auditIdentityRef.current && auditIdentityRef.current !== identity) {
      setTradePlan(null);
      setPositionProtectionDraft(null);
      setOverlay(null);
      setAuditManagement(null);
      setAuditChartSelection(null);
    }
    auditIdentityRef.current = identity;
  }, [mobileAudit, trading.accountId, activeSymbol]);

  useEffect(() => {
    if (!mobileAudit || !trading.accountId) return;
    restoredAuditRecovery.current=null;
    setAuditUnknownSubmission(false);
    try {
      const saved=JSON.parse(localStorage.getItem(mobileRecoveryKey(trading.accountId)) || 'null');
      if (String(saved?.accountId)===String(trading.accountId)) {restoredAuditRecovery.current=saved;setAuditUnknownSubmission(true);}
    } catch { /* no persisted recovery */ }
  },[mobileAudit,trading.accountId]);
  useEffect(() => {
    if (!mobileAudit || !trading.accountId || (!auditUnknownSubmission && !trading.commandState.uncertain)) return;
    if (trading.commandState.uncertain && String(trading.commandState.error?.accountId)!==String(trading.accountId)) return;
    if (!trading.commandState.uncertain && String(restoredAuditRecovery.current?.accountId)!==String(trading.accountId)) return;
    const record={accountId:trading.accountId,clientOrderId:trading.commandState.error?.clientOrderId || restoredAuditRecovery.current?.clientOrderId || null};
    restoredAuditRecovery.current=record;
    try {localStorage.setItem(mobileRecoveryKey(trading.accountId),JSON.stringify(record));} catch { /* storage may be unavailable */ }
  },[mobileAudit,trading.accountId,auditUnknownSubmission,trading.commandState.uncertain,trading.commandState.error]);

  useEffect(() => {
    if (chartFocus || typeof window === 'undefined') return;
    window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
      if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
    });
  }, [activeSymbol, chartFocus]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return undefined;

    const syncFullscreenState = () => {
      const shellIsNativeFullscreen = document.fullscreenElement === shellRef.current;
      if (shellIsNativeFullscreen) {
        nativeFullscreenRef.current = true;
      } else if (nativeFullscreenRef.current) {
        nativeFullscreenRef.current = false;
        setChartFocus(false);
      }

      settleChartLayout();
    };

    document.addEventListener('fullscreenchange', syncFullscreenState);
    return () => document.removeEventListener('fullscreenchange', syncFullscreenState);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined' || chartFocus) return undefined;

    const html = document.documentElement;
    const body = document.body;
    const previous = {
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyOverscroll: body.style.overscrollBehavior,
    };

    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0;

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';

    return () => {
      html.style.overflow = previous.htmlOverflow;
      html.style.overscrollBehavior = previous.htmlOverscroll;
      body.style.overflow = previous.bodyOverflow;
      body.style.overscrollBehavior = previous.bodyOverscroll;
    };
  }, [chartFocus]);

  useEffect(() => () => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    if (executionDismissRef.current) window.clearTimeout(executionDismissRef.current);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') try { window.localStorage.setItem(INDICATOR_STORAGE_KEY, JSON.stringify(indicators)); } catch { /* preferences are non-critical */ }
  }, [indicators]);

  useEffect(() => {
    if (typeof window !== 'undefined') try { window.localStorage.setItem(INDICATOR_FAVORITES_KEY, JSON.stringify(indicatorFavorites)); } catch { /* preferences are non-critical */ }
  }, [indicatorFavorites]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try { window.localStorage.setItem(TERMINAL_PREFS_KEY, JSON.stringify({ timeframe, chartMode, lots, sizingMode, riskPercent, orderType })); } catch { /* preferences are non-critical */ }
  }, [timeframe, chartMode, lots, sizingMode, riskPercent, orderType]);

  useEffect(() => {
    const currentSymbol = String(activeSymbol || market?.symbol || '').toUpperCase();
    const activePositions = positions.filter(position =>
      String(position?.symbol || '').toUpperCase() === currentSymbol
    );
    const selected = positions.find(position => String(position?.id) === String(selectedOpenPositionId));
    const selectedStillValid = selected
      && String(selected?.symbol || '').toUpperCase() === currentSymbol;
    const nextSelectedId = selectedStillValid
      ? selected.id
      : activePositions.length === 1
        ? activePositions[0].id
        : null;

    if (String(nextSelectedId ?? '') !== String(selectedOpenPositionId ?? '')) {
      setSelectedOpenPositionId(nextSelectedId);
    }

    if (positionProtectionDraft) {
      const draftPositionExists = positions.some(position => String(position?.id) === String(positionProtectionDraft.positionId));
      const draftMatchesSymbol = String(positionProtectionDraft.symbol || '').toUpperCase() === currentSymbol;
      if (!draftPositionExists || !draftMatchesSymbol) setPositionProtectionDraft(null);
    }
  }, [activeSymbol, market?.symbol, positionProtectionDraft, positions, selectedOpenPositionId]);

  const showNotice = message => {
    setNotice(message);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 2600);
  };

  useEffect(() => {
    if (!readOnly || !trading.accountId) return;
    setChartFocus(false);
    setTradePlan(null);
    setSelectedOpenPositionId(null);
    setPositionProtectionDraft(null);
    setOverlay('trades');
    showNotice('This account is breached and read-only. Trading history remains available.');
  }, [readOnly, trading.accountId]);

  const logEvent = (type, message, details = {}) => {
    const item = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, time: stamp(), type, message, ...details };
    setJournal(current => [item, ...current].slice(0, 200));
  };

  const dismissExecutionLater = () => {
    if (executionDismissRef.current) window.clearTimeout(executionDismissRef.current);
    executionDismissRef.current = window.setTimeout(() => setExecutionEvent(null), 2200);
  };

  const handleTradingError = (error, context = 'Trading command') => {
    const message = trading.errorMessage(error);
    const unknownExposure = error?.code === 'EXECUTION_STATUS_UNKNOWN';
    const unknown = unknownExposure || (mobileAudit && isAmbiguousExecutionError(error));
    if (mobileAudit && unknownExposure) setAuditUnknownSubmission(true);
    setExecutionEvent(current => current ? { ...current, status: unknown ? 'unknown' : 'rejected', message } : { status: unknown ? 'unknown' : 'rejected', message });
    logEvent(unknown ? 'warning' : 'error', `${context}: ${message}`);
    showNotice(message);
    dismissExecutionLater();
  };

  const runMarketExecution = async ({ side, executionLots, symbol, requestedPrice, stopLoss = null, takeProfit = null, riskBudget = null }) => {
    if (!symbol || !trading.accountId) return null;
    if (!exposure.allowed) { showNotice(exposure.reason); return null; }
    const base = { side: String(side).toUpperCase(), lots: Number(executionLots), symbol, requestedPrice: Number(requestedPrice) };
    setExecutionEvent({ ...base, status: 'submitting' });
    logEvent('execution', `${base.side} ${base.lots.toFixed(2)} ${symbol} submitted`, base);
    try {
      const result = await trading.openMarketOrder({
        symbol,
        side: base.side,
        volume: base.lots,
        stopLoss,
        takeProfit,
        riskBudget,
        requestedPrice: Number.isFinite(base.requestedPrice) ? base.requestedPrice : null,
      });
      if (mobileAudit && !(result?.position || result?.reconciled || String(result?.order?.status || '').toUpperCase() === 'FILLED')) {
        restoredAuditRecovery.current={accountId:trading.accountId,clientOrderId:result?.order?.clientOrderId || null};
        setAuditUnknownSubmission(true);
        setExecutionEvent({ ...base, status: 'unknown', message: 'Execution not yet confirmed. Check order history before trying again.' });
        showNotice('Execution unconfirmed. Check your trades; do not submit again.');
        return null;
      }
      const filled = fillEvent(result, base);
      setExecutionEvent(filled);
      const instrument = markets.find(item => item.symbol === symbol) || market;
      logEvent('fill', `${base.side} ${base.lots.toFixed(2)} ${symbol} filled @ ${formatInstrumentPrice(filled.fillPrice, instrument)}`, filled);
      dismissExecutionLater();
      return result;
    } catch (error) {
      handleTradingError(error, `${base.side} ${symbol}`);
      return null;
    }
  };

  const closePosition = async (id, percentage = 100) => {
    const position = positions.find(item => String(item.id) === String(id));
    if (!position) return false;
    try {
      await trading.closePosition(id, percentage);
      if (tradePlan?.positionId === id && Number(percentage) >= 100) setTradePlan(null);
      logEvent('position', `${percentage >= 100 ? 'Closed' : `Closed ${percentage}% of`} ${position.symbol} ${position.side}`);
      showNotice(percentage >= 100 ? 'Position closed' : `${percentage}% of position closed`);
      return true;
    } catch (error) {
      handleTradingError(error, `Close ${position.symbol}`);
      if (mobileAudit && isAmbiguousExecutionError(error)) throw error;
      return false;
    }
  };

  const closeAllPositions = async () => {
    if (!positions.length) return;
    try {
      const result = await trading.closeAllPositions();
      trading.refreshState();
      setTradePlan(null);
      if (result?.complete === false) {
        logEvent('warning', `Close all partially completed: ${result.closed || 0} closed, ${result.failed || 0} failed`);
        showNotice(`${result.closed || 0} positions closed; ${result.failed || 0} still require attention`);
      } else {
        logEvent('position', `Close all completed for ${result?.closed ?? positions.length} positions`);
        showNotice('All positions closed');
      }
    } catch (error) {
      handleTradingError(error, 'Close all');
    }
  };

  const updatePosition = async (id, patch) => {
    const position = positions.find(item => String(item.id) === String(id));
    if (!position || (!Object.prototype.hasOwnProperty.call(patch, 'sl') && !Object.prototype.hasOwnProperty.call(patch, 'tp'))) return;
    const instrument = markets.find(item => item.symbol === position.symbol) || market;
    const isBuy = String(position.side).toUpperCase() === 'BUY';
    const slDirection = isBuy ? 'down' : 'up';
    const tpDirection = isBuy ? 'up' : 'down';
    const normalizedPatch = {
      ...(Object.prototype.hasOwnProperty.call(patch, 'sl') ? { sl: normalizePriceToTick(patch.sl, instrument, slDirection) } : {}),
      ...(Object.prototype.hasOwnProperty.call(patch, 'tp') ? { tp: normalizePriceToTick(patch.tp, instrument, tpDirection) } : {}),
    };
    try {
      await trading.updatePosition(id, normalizedPatch);
      if (tradePlan?.positionId === id) setTradePlan(plan => plan ? { ...plan, ...normalizedPatch } : plan);
      logEvent('modify', `${position.symbol} protection updated`);
      showNotice('Position protection updated');
      return true;
    } catch (error) {
      handleTradingError(error, `Modify ${position.symbol}`);
      if (mobileAudit && isAmbiguousExecutionError(error)) throw error;
      return false;
    }
  };

  const selectOpenPosition = positionOrId => {
    const id = typeof positionOrId === 'object' ? positionOrId?.id : positionOrId;
    const position = positions.find(item => String(item?.id) === String(id));
    if (!position) return false;

    setHistoricalChartContext(null);
    setSelectedOpenPositionId(position.id);
    if (positionProtectionDraft && String(positionProtectionDraft.positionId) !== String(position.id)) {
      setPositionProtectionDraft(null);
    }
    if (position.symbol && position.symbol !== market?.symbol) onSelectSymbol(position.symbol);
    return true;
  };

  const beginPositionProtection = (field, positionOrId = null) => {
    if (!['sl', 'tp'].includes(field)) return false;
    if (tradePlan) {
      showNotice('Finish or cancel the current order plan before editing an open position');
      return false;
    }

    const explicitId = typeof positionOrId === 'object' ? positionOrId?.id : positionOrId;
    const currentSymbol = String(activeSymbol || market?.symbol || '').toUpperCase();
    const candidates = positions.filter(position =>
      String(position?.symbol || '').toUpperCase() === currentSymbol
    );
    let position = explicitId == null
      ? candidates.find(item => String(item?.id) === String(selectedOpenPositionId))
      : positions.find(item => String(item?.id) === String(explicitId));
    if (!position && explicitId == null && candidates.length === 1) position = candidates[0];

    if (!position) {
      showNotice(explicitId == null && candidates.length > 1
        ? 'Tap the position badge on the chart, then choose SL or TP'
        : 'There is no open position available to protect');
      return false;
    }

    const instrument = markets.find(item => item.symbol === position.symbol) || market;
    const side = String(position.side || '').toUpperCase();
    const entry = Number(position.entry ?? position.entryPrice);
    if (!['BUY', 'SELL'].includes(side) || !Number.isFinite(entry) || entry <= 0) {
      showNotice('This position does not have a valid entry price');
      return false;
    }

    const existingPrice = value => {
      if (value === null || value === undefined || value === '') return null;
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
    };
    const pip = Number(instrumentPipSize(instrument));
    const tickSize = Number(instrument?.tickSize);
    const stopDistance = defaultPlannerStopDistance(instrument, entry)
      || (Number.isFinite(pip) && pip > 0 ? pip * 10 : null)
      || (Number.isFinite(tickSize) && tickSize > 0 ? tickSize * 10 : null)
      || entry * 0.005;

    setSelectedOpenPositionId(position.id);
    if (position.symbol && position.symbol !== market?.symbol) onSelectSymbol(position.symbol);
    setPositionProtectionDraft(current => {
      const samePosition = current && String(current.positionId) === String(position.id);
      const draft = samePosition ? { ...current } : {
        accountId: trading.accountId,
        positionId: position.id,
        symbol: position.symbol,
        side: side.toLowerCase(),
        entry,
        sl: existingPrice(position.sl),
        tp: existingPrice(position.tp),
        manualLots: Number(position.volume ?? position.lots) || lots,
        sizingMode: 'lots',
        pending: false,
        open: false,
        source: 'open-position',
      };

      if (existingPrice(draft[field]) == null) {
        const distanceMultiplier = field === 'tp' ? 2 : 1;
        const direction = field === 'sl'
          ? (side === 'BUY' ? -1 : 1)
          : (side === 'BUY' ? 1 : -1);
        draft[field] = normalizeProtectionPrice(
          entry + direction * stopDistance * distanceMultiplier,
          instrument,
          side,
          field,
        );
      }

      return { ...draft, activeField: field, stage: 'draft' };
    });
    setSelectedTool('cursor');
    return true;
  };

  const updatePositionProtectionDraft = patch => {
    if (!patch || typeof patch !== 'object') return;
    setPositionProtectionDraft(current => {
      if (!current) return current;
      const instrument = markets.find(item => item.symbol === current.symbol) || market;
      const side = String(current.side || '').toUpperCase();
      const next = { ...current, ...patch };
      for (const field of ['sl', 'tp']) {
        if (!Object.prototype.hasOwnProperty.call(patch, field)) continue;
        const value = patch[field];
        next[field] = value === null || value === undefined || value === ''
          ? null
          : normalizeProtectionPrice(value, instrument, side, field);
      }
      return next;
    });
  };

  const requestPositionProtectionChange = (positionId, field, value) => {
    if (!['sl', 'tp'].includes(field) || positionProtectionSaving) return false;
    if (tradePlan) {
      showNotice('Finish or cancel the current order plan before editing an open position');
      return false;
    }

    const position = positions.find(item => String(item?.id) === String(positionId));
    if (!position) {
      showNotice('That position is no longer open');
      return false;
    }

    const instrument = markets.find(item => item.symbol === position.symbol) || market;
    const side = String(position.side || '').toUpperCase();
    const entry = Number(position.entry ?? position.entryPrice);
    const requested = normalizeProtectionPrice(value, instrument, side, field);
    if (!['BUY', 'SELL'].includes(side) || !Number.isFinite(entry) || entry <= 0 || !Number.isFinite(Number(requested)) || Number(requested) <= 0) {
      showNotice('The requested protection price is invalid');
      return false;
    }

    const existingPrice = current => {
      if (current === null || current === undefined || current === '') return null;
      const numeric = Number(current);
      return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
    };

    setSelectedOpenPositionId(position.id);
    setPositionProtectionDraft({
      accountId: trading.accountId,
      positionId: position.id,
      symbol: position.symbol,
      side: side.toLowerCase(),
      entry,
      sl: field === 'sl' ? Number(requested) : existingPrice(position.sl),
      tp: field === 'tp' ? Number(requested) : existingPrice(position.tp),
      manualLots: Number(position.volume ?? position.lots) || lots,
      sizingMode: 'lots',
      pending: false,
      open: false,
      source: 'open-position',
      activeField: field,
      stage: 'ready',
    });
    setSelectedTool('cursor');
    showNotice(`${field.toUpperCase()} moved · review and tap Apply`);
    return true;
  };

  const editPositionOnChart = positionOrId => {
    if (tradePlan) {
      showNotice('Finish or cancel the current order plan before editing an open position on the chart');
      return false;
    }
    const id = typeof positionOrId === 'object' ? positionOrId?.id : positionOrId;
    const position = positions.find(item => String(item?.id) === String(id));
    if (!position) {
      showNotice('That position is no longer open');
      return false;
    }

    setHistoricalChartContext(null);
    setOverlay(null);
    selectOpenPosition(position);
    if (mobileAudit) setAuditChartSelection({objectType:'position',id:position.id,revision:Date.now()});
    const preferredField = Number(position.sl) > 0 ? 'sl' : Number(position.tp) > 0 ? 'tp' : null;
    if (!preferredField) {
      showNotice('Position selected · tap SL or TP below the chart to add protection');
      return true;
    }
    return beginPositionProtection(preferredField, position.id);
  };

  const removePositionProtectionFromChart = (positionId, field) => {
    if (!['sl', 'tp'].includes(field) || positionProtectionSaving) return false;
    if (tradePlan) {
      showNotice('Finish or cancel the current order plan before editing an open position');
      return false;
    }

    const position = positions.find(item => String(item?.id) === String(positionId));
    if (!position) {
      showNotice('That position is no longer open');
      return false;
    }

    const entry = Number(position.entry ?? position.entryPrice);
    const side = String(position.side || '').toUpperCase();
    if (!['BUY', 'SELL'].includes(side) || !Number.isFinite(entry) || entry <= 0) {
      showNotice('This position does not have a valid entry price');
      return false;
    }

    const existingPrice = value => {
      if (value === null || value === undefined || value === '') return null;
      const numeric = Number(value);
      return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
    };

    setSelectedOpenPositionId(position.id);
    setPositionProtectionDraft({
      accountId: trading.accountId,
      positionId: position.id,
      symbol: position.symbol,
      side: side.toLowerCase(),
      entry,
      sl: field === 'sl' ? null : existingPrice(position.sl),
      tp: field === 'tp' ? null : existingPrice(position.tp),
      manualLots: Number(position.volume ?? position.lots) || lots,
      sizingMode: 'lots',
      pending: false,
      open: false,
      source: 'open-position',
      activeField: field,
      stage: 'ready',
    });
    setSelectedTool('cursor');
    showNotice(`${field.toUpperCase()} removed from draft · tap Apply to confirm`);
    return true;
  };

  const cancelPositionProtection = () => {
    if (positionProtectionSaving) return;
    setPositionProtectionDraft(null);
  };

  const applyPositionProtection = async () => {
    const draft = positionProtectionDraft;
    if (!draft || positionProtectionSaving) return false;
    const position = positions.find(item => String(item?.id) === String(draft.positionId));
    if (!position) {
      setPositionProtectionDraft(null);
      showNotice('That position is no longer open');
      return false;
    }

    const entry = Number(position.entry ?? position.entryPrice ?? draft.entry);
    const side = String(position.side || draft.side || '').toUpperCase();
    const sl = draft.sl == null ? null : Number(draft.sl);
    const tp = draft.tp == null ? null : Number(draft.tp);

    if (!Number.isFinite(entry) || entry <= 0) {
      showNotice('Position entry price is unavailable');
      return false;
    }
    if (sl != null && (!Number.isFinite(sl) || sl <= 0)) {
      showNotice('Enter a valid stop-loss price');
      return false;
    }
    if (tp != null && (!Number.isFinite(tp) || tp <= 0)) {
      showNotice('Enter a valid take-profit price');
      return false;
    }
    if (side === 'BUY' && ((sl != null && sl >= entry) || (tp != null && tp <= entry))) {
      showNotice('For a BUY position, SL must be below entry and TP above entry');
      return false;
    }
    if (side === 'SELL' && ((sl != null && sl <= entry) || (tp != null && tp >= entry))) {
      showNotice('For a SELL position, SL must be above entry and TP below entry');
      return false;
    }

    setPositionProtectionSaving(true);
    try {
      const saved = await updatePosition(position.id, { sl, tp });
      if (saved) setPositionProtectionDraft(null);
      return Boolean(saved);
    } finally {
      setPositionProtectionSaving(false);
    }
  };

  const movePositionToBreakEven = async id => {
    const position = positions.find(item => String(item.id) === String(id));
    if (!position) return false;
    try {
      await trading.movePositionToBreakEven(id);
      if (tradePlan?.positionId === id) setTradePlan(plan => plan ? { ...plan, sl: position.entry } : plan);
      logEvent('modify', `${position.symbol} stop moved to break even`);
      showNotice('Stop moved to break even');
      return true;
    } catch (error) {
      handleTradingError(error, `Break-even ${position.symbol}`);
      if (mobileAudit && isAmbiguousExecutionError(error)) throw error;
      return false;
    }
  };

  const reversePosition = async id => {
    if (!exposure.allowed) { showNotice(exposure.reason); return; }
    const position = positions.find(item => String(item.id) === String(id));
    if (!position) return;
    try {
      await trading.reversePosition(id);
      setTradePlan(null);
      logEvent('position', `${position.symbol} reverse completed as close + opposite market order`);
      showNotice('Position reversed');
    } catch (error) {
      handleTradingError(error, `Reverse ${position.symbol}`);
    }
  };

  const setPositionTrailing = async (id, enabled, pips) => {
    const position = positions.find(item => String(item.id) === String(id));
    if (!position) return;
    try {
      await trading.setPositionTrailing(id, enabled, pips);
      logEvent('modify', `${position.symbol} trailing stop ${enabled ? `${Math.max(1, Number(pips) || 5)} pips` : 'disabled'}`);
      showNotice(enabled ? 'Trailing stop updated' : 'Trailing stop disabled');
      return true;
    } catch (error) {
      handleTradingError(error, `Trailing stop ${position.symbol}`);
      if (mobileAudit && isAmbiguousExecutionError(error)) throw error;
      return false;
    }
  };

  const duplicatePosition = async id => {
    if (!exposure.allowed) { showNotice(exposure.reason); return; }
    const position = positions.find(item => String(item.id) === String(id));
    if (!position) return;
    try {
      await trading.duplicatePosition(id);
      logEvent('execution', `${position.symbol} ${position.side} duplicated`);
      showNotice('Position duplicated');
    } catch (error) {
      handleTradingError(error, `Duplicate ${position.symbol}`);
    }
  };

  const startPlan = (side, requestedType = orderType, auditOptions = {}) => {
    const marketPrice = Number(side === 'buy' ? market?.ask : market?.bid);
    if (!Number.isFinite(marketPrice) || marketPrice <= 0) {
      showNotice('Executable market price is unavailable');
      return;
    }
    const pip = instrumentPipSize(market);
    const pending = requestedType !== 'market';
    let entry = marketPrice;
    if (requestedType === 'limit') entry = side === 'buy' ? marketPrice - 5 * pip : marketPrice + 5 * pip;
    if (requestedType === 'stop' || requestedType === 'stop-limit') entry = side === 'buy' ? marketPrice + 5 * pip : marketPrice - 5 * pip;
    const sideUpper = String(side).toUpperCase();
    entry = normalizePriceToTick(entry, market, pendingPriceDirection(requestedType, sideUpper, 'entry'));
    const stopDistance = defaultPlannerStopDistance(market, entry) || 10 * pip;
    const sl = normalizeProtectionPrice(side === 'buy' ? entry - stopDistance : entry + stopDistance, market, sideUpper, 'sl');
    const tp = normalizeProtectionPrice(side === 'buy' ? entry + stopDistance * 2 : entry - stopDistance * 2, market, sideUpper, 'tp');
    const limitPrice = requestedType === 'stop-limit'
      ? normalizePriceToTick(side === 'buy' ? entry + 1.5 * pip : entry - 1.5 * pip, market, pendingPriceDirection(requestedType, sideUpper, 'limit'))
      : null;
    setTradePlan({ symbol: market?.symbol, side, entry, sl: mobileAudit ? null : sl, tp: mobileAudit ? null : tp,
      limitPrice, marketPrice, orderType: requestedType, pending, sizingMode, manualLots: lots,
      expiration: 'GTC', stage: 'planning', open: false,
      ...(mobileAudit ? { auditMode: auditOptions.auditMode || 'lots', auditValue: String(auditOptions.auditValue ?? lots), auditReviewRevision: 0 } : {}),
    });
  };


  const createPlanFromRiskTool = setup => {
    if (!setup?.symbol || !setup?.side) return;
    const instrument = markets.find(item => item.symbol === setup.symbol) || (market?.symbol === setup.symbol ? market : null);
    if (!instrument) {
      showNotice('Instrument is unavailable for this risk setup');
      return;
    }

    const side = String(setup.side).toLowerCase();
    if (!['buy', 'sell'].includes(side)) return;
    const livePrice = Number(side === 'buy' ? instrument.ask : instrument.bid);
    if (!Number.isFinite(livePrice) || livePrice <= 0) {
      showNotice('Live market price is unavailable — risk setup was not loaded');
      return;
    }

    const rawEntry = Number(setup.entry);
    const rawSl = Number(setup.sl);
    const rawTp = Number(setup.tp);
    const numericRisk = Math.max(0.1, Math.min(5, Number(setup.riskPercent) || riskPercent));
    const evaluation = evaluateRiskToolSetup({
      plan: { entry: rawEntry, sl: rawSl, tp: rawTp, side },
      riskPercent: numericRisk,
      account,
      instrument,
    });
    if (!evaluation.canCreateOrder) {
      showNotice(evaluation.message || 'Risk setup cannot create an order');
      return;
    }

    const tickSize = Number(instrument.tickSize) > 0 ? Number(instrument.tickSize) : Number(instrumentPipSize(instrument));
    const nearMarket = Number.isFinite(tickSize) && tickSize > 0 && Math.abs(rawEntry - livePrice) <= tickSize * 1.5;
    let nextOrderType = 'market';
    if (!nearMarket) {
      if (side === 'buy') nextOrderType = rawEntry < livePrice ? 'limit' : 'stop';
      else nextOrderType = rawEntry > livePrice ? 'limit' : 'stop';
    }

    const sideUpper = side.toUpperCase();
    const entry = nextOrderType === 'market'
      ? normalizePriceToTick(livePrice, instrument, 'nearest')
      : normalizePriceToTick(rawEntry, instrument, pendingPriceDirection(nextOrderType, sideUpper, 'entry'));
    const sl = normalizeProtectionPrice(rawSl, instrument, sideUpper, 'sl');
    const tp = normalizeProtectionPrice(rawTp, instrument, sideUpper, 'tp');
    const sizedLots = Number(evaluation.sizing?.requestedLots);
    const normalizedLots = Number.isFinite(sizedLots) && sizedLots > 0
      ? normalizeVolumeToStep(sizedLots, instrument)
      : lots;

    if (setup.symbol !== activeSymbol) onSelectSymbol(setup.symbol);
    setRiskPercent(numericRisk);
    setSizingMode('risk');
    setOrderType(nextOrderType);
    setLots(normalizedLots);
    setTradePlan({
      symbol: setup.symbol,
      side,
      entry,
      sl,
      tp,
      limitPrice: null,
      marketPrice: livePrice,
      orderType: nextOrderType,
      pending: nextOrderType !== 'market',
      sizingMode: 'risk',
      manualLots: normalizedLots,
      expiration: 'GTC',
      stage: 'ready',
      open: false,
      sourceDrawingId: setup.sourceDrawingId || null,
      ...(mobileAudit ? { auditMode: 'riskPercent', auditValue: String(numericRisk), auditReviewRevision: 0, stage: 'planning' } : {}),
    });
    setSelectedTool('cursor');
    setOverlay(null);
    logEvent('planner', `${sideUpper} risk setup loaded from chart · ${numericRisk.toFixed(2)}% risk`, {
      symbol: setup.symbol,
      entry,
      stopLoss: sl,
      takeProfit: tp,
      lots: normalizedLots,
      riskPercent: numericRisk,
      orderType: nextOrderType,
    });
    showNotice('Risk setup loaded into order planner — review and confirm');
  };

  const cancelPlan = () => {
    // Audit cancellation is draft-only, and cannot route through live position close.
    if (mobileAudit) {
      if (tradePlan?.open) { showNotice('Use position management to close a live position.'); return; }
      setTradePlan(null);
      return;
    }
    if (tradePlan?.open && tradePlan.positionId) {
      void closePosition(tradePlan.positionId, 100);
      return;
    }
    setTradePlan(null);
  };

  const executePlan = async () => {
    if (!tradePlan || trading.commandState.pending || (mobileAudit && auditUnknownSubmission)) return;
    if (mobileAudit && tradePlan.stage !== 'review') return;
    if (!exposure.allowed) { showNotice(exposure.reason); return; }

    const planSymbol = String(tradePlan.symbol || '').toUpperCase();
    if (!planSymbol) {
      showNotice('This order plan has no instrument. Cancel it and create a new order.');
      return;
    }
    if (String(market?.symbol || '').toUpperCase() !== planSymbol) {
      showNotice(`This order plan belongs to ${planSymbol}. Return to ${planSymbol} to execute it.`);
      return;
    }
    const planMarket = markets.find(item => String(item?.symbol || '').toUpperCase() === planSymbol) || market;
    if (!planMarket) {
      showNotice(`${planSymbol} is unavailable. Cancel this plan and try again.`);
      return;
    }
    const basePlan = tradePlan.open ? tradePlan : effectiveTradePlan(tradePlan, planMarket);
    if (mobileAudit) {
      const checked = validateTradePlanForExecution(basePlan, planMarket);
      if (!checked.valid) { showNotice(checked.message); return; }
    }
    const auditSizing = mobileAudit ? resolveV4PositionSizing({
      mode: tradePlan.auditMode, amount: tradePlan.auditValue, plan: basePlan, account: auditAccount, instrument: planMarket,
    }) : null;
    if (mobileAudit && !auditSizing?.canExecute) { showNotice(auditSizing?.message || 'Sizing unavailable'); return; }
    const effectiveRiskPercent = mobileAudit && auditSizing.riskPercent != null ? auditSizing.riskPercent : riskPercent;
    const sourcePlan = mobileAudit ? { ...basePlan, sizingMode: auditSizing.backendSizingMode, manualLots: auditSizing.manualLots ?? auditSizing.lots } : basePlan;
    const preview = resolveExecutionPreview({ plan: sourcePlan, riskPercent: effectiveRiskPercent, manualLots: sourcePlan.manualLots ?? lots, account: auditAccount, instrument: planMarket });
    const executionPlan = preview.plan || sourcePlan;

    let calculated;
    if (mobileAudit) {
      calculated = auditSizing.lots;
    } else if (executionPlan.sizingMode === 'risk') {
      const sizing = preview.sizing?.riskSizing;
      if (!sizing) {
        showNotice('Risk % sizing is unavailable because this instrument P&L requires currency conversion. Use Lots sizing.');
        return;
      }
      if (!sizing.canExecute) {
        if (sizing.blockReason === 'INSUFFICIENT_MARGIN') {
          showNotice(`Risk size requires ${formatMoneyForNotice(sizing.requiredMargin, account.currency)} margin; only ${formatMoneyForNotice(sizing.freeMargin, account.currency)} is free.`);
        } else if (sizing.blockReason === 'MAX_VOLUME') {
          showNotice(`Selected risk requires ${sizing.requestedRaw.toFixed(2)} lots, above the instrument maximum. Widen the stop or reduce risk.`);
        } else {
          showNotice('The minimum tradable volume exceeds the selected risk. Increase risk or use Lots sizing.');
        }
        return;
      }
      calculated = sizing.requestedLots;
    } else {
      calculated = Math.max(0.01, Number(executionPlan.manualLots ?? lots) || 0.01);
    }
    const volume = normalizeVolumeToStep(calculated, planMarket);
    if (executionPlan.pending) {
      const request = {
        symbol: planSymbol,
        side: executionPlan.side,
        type: executionPlan.orderType,
        volume,
        entry: executionPlan.entry,
        limitPrice: executionPlan.limitPrice,
        stopLoss: executionPlan.sl,
        takeProfit: executionPlan.tp,
        riskBudget: executionPlan.sizingMode === 'risk' ? Number(account?.equity) * Number(effectiveRiskPercent) / 100 : null,
        timeInForce: executionPlan.expiration || 'GTC',
        expiresAt: executionPlan.expirationAt || executionPlan.expiresAt || null,
      };
      setExecutionEvent({ side: executionPlan.side, lots: volume, symbol: planSymbol, requestedPrice: executionPlan.entry, status: 'submitting' });
      try {
        const result = executionPlan.editingOrderId
          ? await trading.replacePendingOrder(executionPlan.editingOrderId, request)
          : await trading.placePendingOrder(request);
        if (mobileAudit && !result?.order?.id) {
          restoredAuditRecovery.current={accountId:trading.accountId,clientOrderId:null};
          setAuditUnknownSubmission(true);
          setExecutionEvent({ side: executionPlan.side, lots: volume, symbol: planSymbol, status: 'unknown', message: 'Order not yet confirmed. Check Orders before retrying.' });
          showNotice('Pending-order outcome unconfirmed. Check Orders before retrying.');
          return;
        }
        setExecutionEvent({ side: executionPlan.side, lots: volume, symbol: planSymbol, requestedPrice: executionPlan.entry, status: 'pending', message: `${String(executionPlan.orderType).toUpperCase()} order waiting for trigger` });
        logEvent('order', `${String(executionPlan.side).toUpperCase()} ${String(executionPlan.orderType).toUpperCase()} ${volume.toFixed(2)} ${planSymbol} placed`, { orderId: result?.order?.id });
        setTradePlan(null);
        dismissExecutionLater();
      } catch (error) {
        handleTradingError(error, 'Pending order');
      }
      return;
    }

    const result = await runMarketExecution({
      side: executionPlan.side,
      executionLots: volume,
      symbol: planSymbol,
      requestedPrice: executionPlan.entry,
      stopLoss: executionPlan.sl,
      takeProfit: executionPlan.tp,
      riskBudget: executionPlan.sizingMode === 'risk' ? Number(account?.equity) * Number(effectiveRiskPercent) / 100 : null,
    });
    if (result?.position || result?.reconciled || String(result?.order?.status || '').toUpperCase() === 'FILLED') setTradePlan(null);
  };

  const executeAuditPlan = async () => {
    if (auditSubmissionRef.current || auditUnknownSubmission) return;
    auditSubmissionRef.current = true;
    setAuditSubmitting(true);
    try { await executePlan(); }
    finally { auditSubmissionRef.current = false; setAuditSubmitting(false); }
  };

  const checkAuditStatus = async () => {
    if (auditCheckingStatus) return;
    const checkingAccount=trading.accountId;
    setAuditCheckingStatus(true);
    try {
      const result=await trading.checkExecutionStatus(restoredAuditRecovery.current);
      if (activeAuditAccount.current!==checkingAccount) return null;
      if (result?.confirmed) {
        setAuditUnknownSubmission(false);setTradePlan(null);
        setAuditRecoveryMessage(`Previous order status: ${String(result.order?.status || 'confirmed').toUpperCase()}.`);
        restoredAuditRecovery.current=null;
        try {localStorage.removeItem(mobileRecoveryKey(trading.accountId));} catch { /* storage unavailable */ }
        trading.refreshHistory();
      } else setAuditRecoveryMessage(result?.message || 'Account refresh requested.');
      return result;
    } catch {setAuditRecoveryMessage('Unable to check status. Check your connection and try again.');return null;}
    finally {setAuditCheckingStatus(false);}
  };

  const manualOrder = order => {
    if (trading.commandState.pending || !exposure.allowed) { if (!exposure.allowed) showNotice(exposure.reason); return; }
    const instrument = markets.find(item => item.symbol === order.symbol) || market;
    const executionLots = normalizeVolumeToStep(order.lots, instrument);
    void runMarketExecution({ side: order.side, executionLots, symbol: order.symbol, requestedPrice: order.price });
  };

  const modifyPlan = async stage => {
    if (tradePlan?.open && tradePlan.positionId && stage === 'open' && tradePlan.stage === 'modifying') {
      const applied = await updatePosition(tradePlan.positionId, { sl: tradePlan.sl, tp: tradePlan.tp });
      if (!applied) return;
    }
    setTradePlan(plan => plan ? { ...plan, stage } : plan);
  };

  const updatePlan = patch => {
    setTradePlan(plan => {
      if (!plan) return plan;
      const planMarket = markets.find(item => String(item?.symbol || '').toUpperCase() === String(plan.symbol || '').toUpperCase()) || market;
      return { ...plan, ...normalizeTradePlanPatch(plan, patch, planMarket),
        ...(mobileAudit && !plan.open ? { stage: patch?.stage === 'review' ? 'review' : 'planning' } : {}),
      };
    });
  };

  const cancelPendingOrder = async id => {
    const order = pendingOrders.find(item => String(item.id) === String(id));
    if (!order) return;
    try {
      await trading.cancelPendingOrder(id);
      logEvent('order', `${String(order.side).toUpperCase()} ${String(order.orderType).toUpperCase()} ${order.symbol} cancelled`);
      showNotice('Pending order cancelled');
      return true;
    } catch (error) {
      handleTradingError(error, `Cancel ${order.symbol}`);
      if (mobileAudit && isAmbiguousExecutionError(error)) throw error;
      return false;
    }
  };

  const movePendingOnChart = async (id, nextPrice, field = 'entry') => {
    if (!mobileAudit || readOnly || trading.commandState.pending) return false;
    const order = pendingOrders.find(item => String(item.id) === String(id));
    if (!order) return false;
    const replacement = buildChartPendingAmendment(order, nextPrice, field);
    if (!replacement) return false;
    try {
      await trading.replacePendingOrder(id, replacement);
      logEvent('order', `${order.symbol} pending ${field} updated on chart`);
      return true;
    } catch (error) {
      handleTradingError(error, `Modify ${order.symbol} pending ${field}`);
      if (mobileAudit && isAmbiguousExecutionError(error)) throw error;
      return false;
    }
  };

  const modifyPendingOrder = id => {
    const order = pendingOrders.find(item => String(item.id) === String(id));
    if (!order) return;
    if (mobileAudit) {
      setTradePlan(null); setOverlay(null);
      setPositionProtectionDraft(null);
      if (order.symbol && order.symbol !== activeSymbol) onSelectSymbol(order.symbol);
      setAuditChartSelection({ objectType:'pending', id:order.id, revision:Date.now() });
      return;
    }
    if (order.symbol && order.symbol !== activeSymbol) onSelectSymbol(order.symbol);
    setTradePlan({ ...order, editingOrderId: id, stage: 'ready', open: false, pending: true });
    setOrderType(order.orderType);
    setSizingMode('lots');
    if (Number.isFinite(Number(order.manualLots))) setLots(Number(order.manualLots));
    setOverlay(null);
    showNotice('Pending order loaded for modification');
  };

  const openChart = symbol => {
    setHistoricalChartContext(null);
    if (symbol) onSelectSymbol(symbol);
    setOverlay(null);
  };

  const viewClosedPositionOnChart = position => {
    if (!position?.symbol) return false;
    if (tradePlan) {
      showNotice('Finish or cancel the current order plan before viewing a closed position on the chart');
      return false;
    }
    setPositionProtectionDraft(null);
    setSelectedOpenPositionId(null);
    setHistoricalChartContext(position);
    if (position.symbol !== activeSymbol) onSelectSymbol(position.symbol);
    setOverlay(null);
    showNotice('Closed position entry and exit shown on chart');
    return true;
  };

  const addIndicator = id => setIndicators(current => {
    if (id === 'volume') {
      const existing = current.find(item => item.id === 'volume');
      if (existing) return current.map(item => item.instanceId === existing.instanceId ? { ...item, visible: true } : item);
    }
    const created = createIndicator(id);
    return created ? [...current, created] : current;
  });
  const removeIndicator = instanceId => setIndicators(current => current.filter(item => item.instanceId !== instanceId));
  const toggleIndicator = instanceId => setIndicators(current => current.map(item => item.instanceId === instanceId ? { ...item, visible: item.visible === false } : item));
  const updateIndicator = (instanceId, patch) => setIndicators(current => current.map(item => item.instanceId === instanceId ? { ...item, settings: { ...item.settings, ...patch } } : item));
  const toggleIndicatorFavorite = id => setIndicatorFavorites(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);

  const applyTradingProfile = profile => {
    if (!profile) return;
    if (mobileAudit && (tradePlan || auditManagement?.saving || auditUnknownSubmission || trading.commandState.pending || trading.commandState.uncertain)) {showNotice('Finish or discard the current draft before applying a profile.');return;}
    if (mobileAudit) {
      const settings=profile.settings || {};
      const next={mode:settings.sizingMode==='risk'?'riskPercent':'lots',amount:String(settings.sizingMode==='risk' ? settings.riskPercent || riskPercent : settings.lots || (auditSizingPreference?.mode==='lots'?auditSizingPreference.amount:lots)),orderType:settings.orderType || 'market'};
      try {localStorage.setItem(mobileSizingPreferenceKey(account?.id,profile.symbol || market?.symbol),JSON.stringify(next));} catch { /* storage unavailable */ }
      setAuditPreferenceRevision(value=>value+1);
    }
    const settings = profile.settings || {};
    if (settings.timeframe) setTimeframe(normalizeTimeframePreference(settings.timeframe));
    if (settings.chartMode) setChartMode(settings.chartMode);
    if (settings.sizingMode) setSizingMode(settings.sizingMode);
    if (Number.isFinite(Number(settings.riskPercent))) setRiskPercent(Number(settings.riskPercent));
    if (Number.isFinite(Number(settings.lots))) setLots(Math.max(0.01, Number(settings.lots)));
    if (settings.orderType) setOrderType(settings.orderType);
    if (Array.isArray(profile.indicators)) setIndicators(profile.indicators.map(item => createIndicator(item.id, item.settings || {})).filter(Boolean));
    if (profile.symbol && markets.some(item => item.symbol === profile.symbol)) onSelectSymbol(profile.symbol);
    setSelectedTool('cursor');
    setTradePlan(null);
    setOverlay(null);
    showNotice(`${profile.name || 'Trading'} profile applied`);
  };

  const enterChartFocus = async () => {
    setChartFocus(true);
    try {
      if (!document.fullscreenElement && shellRef.current?.requestFullscreen) {
        await shellRef.current.requestFullscreen();
        nativeFullscreenRef.current = document.fullscreenElement === shellRef.current;
      }
    } catch {
      nativeFullscreenRef.current = false;
      // Native fullscreen is optional; keep the in-app focus layout available.
    }

    settleChartLayout();
  };

  const exitChartFocus = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen?.();
    } catch {
      // The in-app focus state still needs to close even if the browser rejects exitFullscreen.
    } finally {
      nativeFullscreenRef.current = false;
      setChartFocus(false);
      settleChartLayout();
    }
  };

  const activeOpenPositions = positions.filter(position =>
    String(position?.symbol || '').toUpperCase() === String(activeSymbol || market?.symbol || '').toUpperCase()
  );
  const selectedOpenPosition = positions.find(position =>
    String(position?.id) === String(selectedOpenPositionId)
    && String(position?.symbol || '').toUpperCase() === String(activeSymbol || market?.symbol || '').toUpperCase()
  ) || (activeOpenPositions.length === 1 ? activeOpenPositions[0] : null);
  const positionProtectionAvailable = activeOpenPositions.length > 0;

  const plannedRiskInstrument = markets.find(item => String(item?.symbol || '').toUpperCase() === String(tradePlan?.symbol || '').toUpperCase()) || market;
  const canonicalTradePlan = useMemo(() => {
    if (!tradePlan || tradePlan.open) return tradePlan;
    return effectiveTradePlan(tradePlan, plannedRiskInstrument);
  }, [plannedRiskInstrument, tradePlan]);
  const canonicalRiskSizing = useMemo(() => {
    if (!canonicalTradePlan || canonicalTradePlan.sizingMode !== 'risk') return null;
    return resolveExecutionPreview({ plan: canonicalTradePlan, riskPercent, manualLots: canonicalTradePlan.manualLots ?? lots, account, instrument: plannedRiskInstrument }).sizing?.riskSizing || null;
  }, [account, canonicalTradePlan, plannedRiskInstrument, riskPercent, lots]);
  const canonicalAuditSizing = useMemo(() => {
    if (!mobileAudit || !canonicalTradePlan || canonicalTradePlan.open || !canonicalTradePlan.auditMode) return null;
    return resolveV4PositionSizing({
      mode: canonicalTradePlan.auditMode,
      amount: canonicalTradePlan.auditValue,
      plan: canonicalTradePlan,
      account: auditAccount,
      instrument: plannedRiskInstrument,
    });
  }, [mobileAudit, canonicalTradePlan, auditAccount, plannedRiskInstrument]);
  const tradePlanLots = mobileAudit && canonicalTradePlan?.auditMode
    ? (canonicalAuditSizing?.canExecute ? canonicalAuditSizing.lots : null)
    : canonicalTradePlan
    ? normalizeVolumeToStep(
      canonicalTradePlan.sizingMode === 'risk'
        ? (canonicalRiskSizing?.requestedLots ?? canonicalTradePlan.manualLots ?? lots)
        : (canonicalTradePlan.manualLots ?? lots),
      plannedRiskInstrument,
    )
    : lots;
  const plannedRisk = canonicalTradePlan && Number.isFinite(Number(tradePlanLots)) && Number(tradePlanLots) > 0
    ? estimateLossAtStopWithCosts(canonicalTradePlan, tradePlanLots, plannedRiskInstrument, account)
    : 0;
  const indicatorSheetProps = {
    indicators,
    indicatorFavorites,
    onAddIndicator: addIndicator,
    onRemoveIndicator: removeIndicator,
    onToggleIndicator: toggleIndicator,
    onUpdateIndicator: updateIndicator,
    onToggleIndicatorFavorite: toggleIndicatorFavorite,
    terminalPrefs: { timeframe, chartMode, lots, sizingMode, riskPercent, orderType, hotkeysEnabled: false, ...(mobileAudit && auditSizingPreference ? {sizingMode:auditSizingPreference.mode, sizingAmount:auditSizingPreference.amount, orderType:auditSizingPreference.orderType} : {}) },
    onToggleHotkeys: () => {},
    onApplyTradingProfile: applyTradingProfile,
    account,
  };

  const chartContent = (
    <div className={`acg-mobile-chart-shell flex h-dvh min-h-0 flex-col overflow-hidden overscroll-none bg-black ${splitAi ? "acg-mobile-ai-split" : ""} ${mobileAudit ? 'acg-mobile-audit-shell' : ''}`}>
      {mobileAudit ? <MobileAuditHeader
        market={market}
        account={account}
        chartReadout={mobileChartReadout}
        timeframe={timeframe}
        onTimeframe={setTimeframe}
        positionsCount={positions.length}
        onSelectInstrument={() => setOverlay('markets')}
        onOpenTrades={() => setOverlay('trades')}
        onOpenAccount={() => setOverlay('account')}
        onOpenIndicators={() => setOverlay('indicators')}
        onOpenSettings={() => setOverlay('platform')}
        onOpenHelp={() => setOverlay('help')}
        onOpenAi={aiPreview ? () => setOverlay('ai') : undefined}
      /> : <MobileTradingHeader
        market={market}
        account={account}
        positionsCount={positions.length}
        pendingCount={pendingOrders.length}
        onSelectInstrument={() => setOverlay('markets')}
        onOpenTrades={() => setOverlay('trades')}
        onOpenAccount={() => setOverlay('account')}
      />}
      {!readOnly && account?.status === 'ACTIVE' && isInstantAccount(account) && readInstantRiskSummary(account).paused && (
        <div className="shrink-0"><PropRiskStrip account={account} compact /></div>
      )}
      <div className={`acg-mobile-reference-content flex min-h-0 flex-1 flex-col ${mobileAudit ? 'px-0 pt-0' : 'px-2 pt-[10px]'}`}>
        <div className="acg-mobile-reference-chart-wrap min-h-0 flex-1">
          <MarketPanel onCheckStatus={checkAuditStatus} onBreakEven={movePositionToBreakEven} onSetTrailing={setPositionTrailing} mobileTradeSelection={auditChartSelection} onMobileManagementChange={mobileAudit ? setAuditManagement : undefined} managementDisabled={readOnly || trading.commandState.pending || trading.commandState.uncertain} onMovePending={movePendingOnChart} onCancelPositionProtection={cancelPositionProtection} onChartReadout={mobileAudit ? setMobileChartReadout : undefined} market={market} tick={tick} timeframe={timeframe} setTimeframe={setTimeframe} chartMode={chartMode} setChartMode={setChartMode} selectedTool={selectedTool} setSelectedTool={setSelectedTool} favorite={favorite} setFavorite={setFavorite} fullscreen={chartFocus} onFullscreen={enterChartFocus} tradePlan={canonicalTradePlan} tradePlanLots={tradePlanLots} accountCurrency={account.currency} account={mobileAudit ? auditAccount : account} riskPercent={riskPercent} onCreateRiskOrder={createPlanFromRiskTool} onTradePlanChange={updatePlan} positions={positions} pendingOrders={pendingOrders} onModifyPending={modifyPendingOrder} onCancelPending={cancelPendingOrder} onUpdatePosition={updatePosition} onRemovePositionProtection={mobileAudit ? (id, field) => updatePosition(id, {[field]:null}) : removePositionProtectionFromChart} onRequestPositionProtection={mobileAudit ? (id, field, value) => value == null ? beginPositionProtection(field, id) : requestPositionProtectionChange(id, field, value) : requestPositionProtectionChange} onClosePosition={closePosition} historicalPosition={historicalChartContext} onClearHistoricalPosition={() => setHistoricalChartContext(null)} selectedPositionId={selectedOpenPositionId} onSelectPosition={selectOpenPosition} positionProtectionDraft={positionProtectionDraft} onPositionProtectionDraftChange={updatePositionProtectionDraft} onSelectInstrument={() => setOverlay('markets')} onIndicators={() => setOverlay('indicators')} indicators={indicators} showInstrumentHeader={false} compactMobileToolbar auditMobile={mobileAudit} fillAvailableHeight agentDrawingPort={splitAi&&!positionProtectionDraft&&!auditManagement?agentDrawingPort:null} />
        </div>
        {splitAi?<div className="acg-mobile-ai-inline" data-mobile-ai-inline><NativeAiChat key={JSON.stringify([trading.accountId,scopedAiRuntime.sessionId,activeSymbol,timeframe])} symbol={activeSymbol} timeframe={timeframe} market={market} staffRuntime={scopedAiRuntime} agentDrawingPort={agentDrawingPort} onClose={()=>setOverlay(null)} mobile/></div>:<div data-landscape-panel={landscape || undefined} className={`acg-mobile-reference-order-wrap relative z-50 shrink-0 ${mobileAudit ? 'mt-0 bg-[#101114] pb-[max(5px,env(safe-area-inset-bottom))]' : 'mt-1.5'}`}>
          {mobileAudit ? <>
            {auditManagement && !canonicalTradePlan && <MobileAuditManageDock management={auditManagement} market={market} account={auditAccount}/>}
            <div hidden={Boolean(auditManagement && !canonicalTradePlan)}><MobileAuditExecutionDock
            key={`${account?.id}:${market?.symbol}:${auditPreferenceRevision}`}
            landscape={landscape}
            onPreferenceChange={setAuditSizingPreference}
            recoveryRequired={auditUnknownSubmission || trading.commandState.uncertain}
            recoveryMessage={auditRecoveryMessage}
            onCheckStatus={checkAuditStatus}
            onOpenTrades={() => setOverlay('trades')}
            market={market}
            account={auditAccount}
            tradePlan={canonicalTradePlan}
            onStartPlan={startPlan}
            onCancelPlan={cancelPlan}
            onExecutePlan={executeAuditPlan}
            onTradePlanChange={updatePlan}
            exposureAllowed={exposure.allowed && !readOnly && !auditUnknownSubmission}
            exposureBlockReason={auditUnknownSubmission ? 'Verify your previous order before submitting again.' : exposure.reason}
            commandPending={auditSubmitting || auditCheckingStatus || trading.commandState.pending}
          /></div>
            {landscape && <MobileLandscapeExecutionPanel
              key={auditManagement?.owner?.id || 'order'}
              hasTradeBadges={activeOpenPositions.length > 0 || pendingOrders.some(order => order.symbol === market?.symbol)}
            />}
          </> : <ExecutionPanel
            market={market}
            account={account}
            exposureAllowed={exposure.allowed}
            exposureBlockReason={exposure.reason}
            lots={lots}
            onLotsChange={setLots}
            sizingMode={sizingMode}
            onSizingModeChange={setSizingMode}
            riskPercent={riskPercent}
            onRiskPercentChange={setRiskPercent}
            orderType={orderType}
            onOrderTypeChange={setOrderType}
            tradePlan={canonicalTradePlan}
            onStartPlan={startPlan}
            onCancelPlan={cancelPlan}
            onExecutePlan={executePlan}
            onModifyPlan={modifyPlan}
            onManualOrder={manualOrder}
            onTradePlanChange={updatePlan}
            mobileDocked
            riskContent={<PropRiskStrip account={account} plannedRisk={plannedRisk} embedded />}
            selectedPosition={selectedOpenPosition}
            positionProtectionAvailable={positionProtectionAvailable}
            positionProtectionDraft={positionProtectionDraft}
            onBeginPositionProtection={beginPositionProtection}
            onApplyPositionProtection={applyPositionProtection}
            onCancelPositionProtection={cancelPositionProtection}
            positionProtectionSaving={positionProtectionSaving}
          />}
        </div>}
        {!mobileAudit && <div className="h-[max(5px,env(safe-area-inset-bottom))] shrink-0 bg-black" aria-hidden="true" />}
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-black font-sans text-[#f5f8fb] antialiased">
      <main ref={shellRef} data-acg-mobile-landscape={landscape || undefined} className={`acg-mobile-safe-shell relative mx-auto h-dvh w-full overflow-hidden overscroll-none bg-black ${chartFocus ? 'max-w-none' : 'max-w-[460px]'}`}>
        {chartFocus ? (
          <MobileScalperMode market={market} tick={tick} timeframe={timeframe} setTimeframe={setTimeframe} chartMode={chartMode} setChartMode={setChartMode} selectedTool={selectedTool} setSelectedTool={setSelectedTool} lots={lots} setLots={setLots} sizingMode={sizingMode} setSizingMode={setSizingMode} riskPercent={riskPercent} setRiskPercent={setRiskPercent} orderType={orderType} setOrderType={setOrderType} tradePlan={canonicalTradePlan} tradePlanLots={tradePlanLots} onStartPlan={startPlan} onCancelPlan={cancelPlan} onExecutePlan={executePlan} onModifyPlan={modifyPlan} onManualOrder={manualOrder} onTradePlanChange={updatePlan} onCreateRiskOrder={createPlanFromRiskTool} positions={positions} pendingOrders={pendingOrders} onModifyPending={modifyPendingOrder} onCancelPending={cancelPendingOrder} onUpdatePosition={updatePosition} onRemovePositionProtection={removePositionProtectionFromChart} onRequestPositionProtection={requestPositionProtectionChange} onClosePosition={closePosition} historicalPosition={historicalChartContext} onClearHistoricalPosition={() => setHistoricalChartContext(null)} selectedPositionId={selectedOpenPositionId} onSelectPosition={selectOpenPosition} positionProtectionDraft={positionProtectionDraft} onPositionProtectionDraftChange={updatePositionProtectionDraft} selectedPosition={selectedOpenPosition} positionProtectionAvailable={positionProtectionAvailable} onBeginPositionProtection={beginPositionProtection} onApplyPositionProtection={applyPositionProtection} onCancelPositionProtection={cancelPositionProtection} positionProtectionSaving={positionProtectionSaving} onIndicators={() => setOverlay('indicators')} indicators={indicators} account={account} plannedRisk={plannedRisk} exposureAllowed={exposure.allowed} exposureBlockReason={exposure.reason} onExit={exitChartFocus} />
        ) : chartContent}

        <ExecutionStatus event={executionEvent} instrument={market} onDismiss={() => setExecutionEvent(null)} />
        {notice && (!landscape || notice !== executionEvent?.message) && <div data-landscape-secondary-notice={landscape && executionEvent ? true : undefined} className="fixed left-1/2 top-[calc(52px+env(safe-area-inset-top))] z-[120] w-[calc(100%-24px)] max-w-[420px] -translate-x-1/2 rounded-xl border border-white/[0.08] bg-[#101010]/95 px-3 py-2.5 text-center text-[10px] font-semibold text-[#dce9f2] shadow-[0_16px_48px_rgba(0,0,0,.45)] backdrop-blur-xl">{notice}</div>}

        {overlay === 'markets' && (
          <MobileInstrumentSheet auditMobile={mobileAudit}
            markets={markets}
            activeSymbol={activeSymbol}
            watchlists={watchlists}
            onSelectSymbol={symbol => { setHistoricalChartContext(null); onSelectSymbol(symbol); }}
            onClose={() => setOverlay(null)}
            onViewportQuoteSymbolsChange={onViewportQuoteSymbolsChange}
          />
        )}

        {overlay === 'trades' && (
          <MobileTradesSheet auditMobile={mobileAudit}
            onClose={() => setOverlay(null)}
            account={account}
            positions={positions}
            pendingOrders={pendingOrders}
            positionHistory={positionHistory}
            historyOrders={historyOrders}
            historyLoaded={historyLoaded}
            historyError={trading.historyError}
            onRetryHistory={trading.refreshHistory}
            onCheckStatus={checkAuditStatus}
            commandPending={trading.commandState.pending || trading.commandState.uncertain || auditUnknownSubmission}
            markets={markets}
            onOpenChart={openChart}
            onViewClosedPositionChart={viewClosedPositionOnChart}
            onEditPositionOnChart={editPositionOnChart}
            onSelectPosition={selectOpenPosition}
            onClosePosition={closePosition}
            onCloseAll={closeAllPositions}
            onCancelPending={cancelPendingOrder}
            onModifyPending={modifyPendingOrder}
            onUpdatePosition={updatePosition}
            onBreakEven={movePositionToBreakEven}
            onNotice={showNotice}
            initialTab={readOnly ? 'history' : 'open'}
            readOnly={readOnly}
          />
        )}

        {overlay === 'account' && (
          <MobileAccountSheet auditMobile={mobileAudit}
            account={account}
            accounts={trading.accounts}
            activeAccountId={trading.activeAccountId}
            accountSwitching={trading.accountSwitching}
            accountSwitchError={trading.accountSwitchError}
            onSelectAccount={trading.selectAccount}
            onClose={() => setOverlay(null)}
            onPlatformSettings={() => setOverlay('platform')}
            onHelp={() => setOverlay('help')}
          />
        )}

        {aiPreview && overlay === 'ai' && !splitAi && <MobileAiChat key={JSON.stringify([trading.accountId || null,trading.accountSwitching,activeSymbol,timeframe])} symbol={activeSymbol} timeframe={timeframe} market={market} staffRuntime={staffAiRuntime?.accountId===trading.accountId&&!trading.accountSwitching&&!trading.accountGrantMissing?staffAiRuntime:null} onClose={() => setOverlay(null)}/>}
        {overlay && !['markets', 'trades', 'account', 'ai'].includes(overlay) && (
          <FrontendSheet
            auditMobile={mobileAudit} onChartModeChange={setChartMode} onTimeframeChange={setTimeframe}
            type={overlay}
            onClose={() => setOverlay(null)}
            markets={markets}
            activeSymbol={activeSymbol}
            watchlists={watchlists}
            onSelectSymbol={symbol => { setHistoricalChartContext(null); onSelectSymbol(symbol); setOverlay(null); }}
            {...indicatorSheetProps}
          />
        )}
      </main>
    </div>
  );
}
