import { isOverlay, STUDY_BY_ID } from '../utils/studyCatalog.js';
import { priceActionPrimitive } from './priceActionPrimitive.js';
import { candleReadout } from '../utils/candleReadout.js';
import ChartAlertsOverlay from './alerts/ChartAlertsOverlay.jsx';
import ChartInstrumentHeader from './trading-v2/ChartInstrumentHeader.jsx';
import { mobileChartReadout } from '../utils/mobileChartReadout.js';
import { initialChartRange, normalizeChartViewport } from '../utils/chartViewport.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
} from 'lightweight-charts';
import {
  fetchCandlePage,
  invalidateCandleCache,
  mergeLiveBarIntoCache,
  mergeLiveCandleIntoSeries,
  normalizeCandle,
  prependHistoricalCandles,
  reconcileLatestCandles,
  isRealtimeLogicalRange,
  toBackendTimeframe,
} from '../services/marketData.js';
import { useTraderAuth } from '../hooks/useTraderAuth.js';
import { useTradingStore } from '../hooks/useTradingStore.js';
import { calculateIndicatorData, indicatorVisibleOnTimeframe, requiredIndicatorHistory, sessionMetadata } from '../utils/indicators.js';
import { volumePoint, volumeLabel, volumeValue } from '../utils/volumePresentation.js';
import { instrumentDigits, instrumentTickSize } from '../utils/instrumentFormatting.js';
import { drawingBarsBetween, drawingLogicalToX, drawingTimeToLogical, logicalToDrawingTime } from '../utils/drawingCoordinates.js';
import { ArrowRight, Eye, EyeOff, Settings2, X } from 'lucide-react';
import ACGStartupLoader from './ACGStartupLoader.jsx';
import { indicatorValueAt } from '../utils/chartToolSettings.js';
import { chartCandleColor, desktopChartPalette, formatChartCrosshairTime, formatChartTick } from '../utils/desktopChartSettings.js';

const chartTokens = {
  background: '#09090b',
  text: '#8b8b8f',
  gridline: '#1a1a1d',
  buy: '#2dd39b',
  livePriceLine: 'rgba(45,211,155,0.68)',
  livePriceLabel: '#38d6a3',
  livePriceLabelText: '#06130f',
  sell: '#f05d68',
  buyWick: 'rgba(45,211,155,0.78)',
  sellWick: 'rgba(240,93,104,0.78)',
  blue: '#53c7ff',
  crosshair: '#6f7075',
  crosshairLabel: '#1b1b1d',
};
const EMPTY_INDICATORS = [];
const DEFAULT_BARS_BACK = 44;
const DEFAULT_RIGHT_BARS = 7;
const HISTORY_PREFETCH_BARS = 120;
// Initial chart paint should never wait for a deep history request. The visible
// viewport is only ~42 candles; older bars are already cursor-paginated and
// prefetched as the trader approaches the left edge.
const DESKTOP_INITIAL_HISTORY = 160;
const MOBILE_INITIAL_HISTORY = 160;
const DESKTOP_HISTORY_PAGE = 320;
const MOBILE_HISTORY_PAGE = 240;
const DESKTOP_MAX_LOADED_BARS = 10_000;
const MOBILE_MAX_LOADED_BARS = 3_000;

const fallbackIndicatorColors = {
  ema: ['#54c8ff'], sma: ['#f0c35c'], vwap: ['#b38cff'], bollinger: ['#65b6df', '#7f91a4', '#65b6df'], rsi: ['#b68cff'], atr: ['#f0ad5c'], macd: ['#55c8ff', '#ffb55f'], stochastic: ['#58d5ff', '#ff7fbd'],
};

const histogramPoint = point => ({ ...point, color: point.value >= 0 ? 'rgba(45,211,155,0.45)' : 'rgba(255,95,105,0.45)' });

// A tick can replace just the last point. Rebuild on rollover, missing
// volume, or a change to the set of defined points.
function refreshStudySeries(series, previous, data, tickTime, format) {
  const point = data.at(-1);
  // Supertrend can also change the previous segment's color at a reversal.
  const previousSegmentChanged = previous?.at(-2)?.color !== data.at(-2)?.color;
  if (!previousSegmentChanged && point && point.time === tickTime && previous?.length === data.length && previous.at(-1)?.time === tickTime) {
    series.update(format ? format(point) : point);
  } else {
    series.setData(format ? data.map(format) : data);
  }
}

function chartLineStyle(value) {
  if (value === 'dashed') return LineStyle.Dashed;
  if (value === 'dotted') return LineStyle.Dotted;
  return LineStyle.Solid;
}

function toSeriesPoint(bar, mode) { return mode === 'line' ? { time: bar.time, value: bar.close } : bar; }
function displayTimeframeLabel(value) {
  const map = { M1: '1', M5: '5', M15: '15', M30: '30', H1: '1H', H4: '4H', D1: '1D', W1: '1W' };
  return map[String(value || '').toUpperCase()] || String(value || '').replace(/^M/i, '');
}
function indicatorLabel(indicator) {
  const settings = indicator.settings || {};
  if (indicator.id === 'ema') return `EMA ${settings.period || 20}`;
  if (indicator.id === 'sma') return `SMA ${settings.period || 20}`;
  if (indicator.id === 'rsi') return `RSI ${settings.period || 14}`;
  if (indicator.id === 'atr') return `ATR ${settings.period || 14}`;
  if (indicator.id === 'bollinger') return `BB ${settings.period || 20}, ${settings.deviation || 2}`;
  if (indicator.id === 'macd') return `MACD ${settings.fast || 12},${settings.slow || 26},${settings.signal || 9}`;
  if (indicator.id === 'stochastic') return `Stoch ${settings.kPeriod || 14},${settings.dPeriod || 3}`;
  if (indicator.id === 'vwap') return 'VWAP';
  if (indicator.id === 'volume') return 'Vol';
  if (indicator.id === 'ribbon') return `EMA ${settings.fast}/${settings.medium}/${settings.slow}`;
  if (indicator.id === 'orb') return `ORB ${settings.minutes}m`;
  if (settings.period) return `${indicator.name} ${settings.period}`;
  return indicator.name || indicator.id;
}

export default function TradingChart({
  symbol = 'EURUSD',
  instrument = null,
  timeframe = 'M1',
  tick = null,
  chartMode = 'candles',
  bidPrice = null,
  askPrice = null,
  positions = [],
  indicators = EMPTY_INDICATORS,
  onCoordinateApi = () => {},
  showBidAskLines = false,
  showMobileQuoteMarkers = false,
  mobileReference = false,
  auditMobile = false,
  onChartReadout,
  showPositionPriceLines = true,
  priceScaleAnchors = [],
  showIndicatorControls = false,
  showAttributionLogo = true,
  desktopEnhanced = false,
  compactContext = false,
  candleAppearance = null,
  chartTheme = 'dark',
  viewportSettings = null,
  chartTimezone = null,
  layoutRevision = '',
  onToggleIndicator = () => {},
  onOpenIndicatorSettings = () => {},
  onRemoveIndicator = () => {},
  guestCandles = null,
  publicAccess = false,
}) {
  const { authenticated } = useTraderAuth();
  const { market, connection, subscribeMarket } = useTradingStore();
  const hostRef = useRef(null);
  const chartRef = useRef(null);
  const lastBarRef = useRef(null);
  const barsRef = useRef([]);
  const barsByTimeRef = useRef(new Map());
  const seriesRef = useRef(null);
  const marketLineRef = useRef(null);
  const askLineRef = useRef(null);
  const midLineRef = useRef(null);
  const positionLinesRef = useRef([]);
  const scaleAnchorLinesRef = useRef([]);
  const paneObserverRef = useRef(null);
  const indicatorBindingsRef = useRef([]);
  const paneFrameRef = useRef(null);
  const indicatorsRef = useRef(indicators);
  const marksRef = useRef(null);
  const indicatorFrameRef = useRef(null);
  const coordinateCallbackRef = useRef(onCoordinateApi);
  const autoFollowRef = useRef(true);
  const realtimeStateRef = useRef(true);
  const latestLiveCandleRef = useRef(null);
  const initialLoadCompleteRef = useRef(false);
  const historyPagingRef = useRef({ hasMore: false, nextBefore: null, loading: false });
  const loadOlderHistoryRef = useRef(null);
  const previousConnectionStatusRef = useRef(null);
  const historyRecoveryRevision = Number(market?.historyRecoveryRevision || 0);
  const previousHistoryRecoveryRevisionRef = useRef(historyRecoveryRevision);
  const [error, setError] = useState('');
  const chartRequestKey = `${String(symbol || '').toUpperCase()}:${timeframe}:${chartMode}`;
  const canvasPalette = desktopChartPalette(chartTheme);
  const lightCanvas = chartTheme === 'light';
  const [readyKey, setReadyKey] = useState(null);
  const [displayBar, setDisplayBar] = useState(null);
  const [inspectingCandle, setInspectingCandle] = useState(false);
  const selectedCandleTimeRef = useRef(null);
  const refreshDisplayBar = useCallback(() => {
    setDisplayBar(candleReadout(barsByTimeRef.current, lastBarRef.current, selectedCandleTimeRef.current));
    setInspectingCandle(selectedCandleTimeRef.current != null);
  }, []);
  const [paneLayout, setPaneLayout] = useState([]);
  const [legendExpanded, setLegendExpanded] = useState(false);
  const [indicatorReadouts, setIndicatorReadouts] = useState([]);
  const [isAtRealtime, setIsAtRealtime] = useState(true);
  const chartRightBars = mobileReference ? 10 : DEFAULT_RIGHT_BARS;
  const viewport = useMemo(() => normalizeChartViewport(viewportSettings), [viewportSettings]);
  const viewportRef = useRef(viewport);
  useEffect(() => { viewportRef.current = viewport; }, [viewport]);
  const visibleBars = useCallback(() => desktopEnhanced && !mobileReference ? viewportRef.current.bars : DEFAULT_BARS_BACK + 1, [desktopEnhanced, mobileReference]);

  const backendTimeframe = useMemo(() => {
    try { return toBackendTimeframe(timeframe); } catch { return null; }
  }, [timeframe]);
  const candleKey = symbol && backendTimeframe ? `${String(symbol).toUpperCase()}:${backendTimeframe}` : null;
  const rawLiveCandle = candleKey ? market.candlesByKey[candleKey] : null;
  const liveCandle = useMemo(() => rawLiveCandle ? normalizeCandle(rawLiveCandle) : null, [rawLiveCandle]);
  useEffect(() => { latestLiveCandleRef.current = liveCandle; }, [liveCandle]);
  const decimals = instrumentDigits(instrument);
  const minMove = instrumentTickSize(instrument);
  // A fresh quote can carry a new session object with unchanged values.
  const { timezone, start } = sessionMetadata(instrument);
  const indicatorInstrument = useMemo(() => ({ session: { timezone, start } }), [timezone, start]);
  const visibleIndicators = useMemo(() => indicators.filter(item => indicatorVisibleOnTimeframe(item, timeframe)), [indicators, timeframe]);
  const historyProfile = useMemo(() => {
    const desktop = typeof window === 'undefined' || window.matchMedia?.('(min-width: 1024px)')?.matches;
    return desktop
      ? { initial: DESKTOP_INITIAL_HISTORY, page: DESKTOP_HISTORY_PAGE, max: DESKTOP_MAX_LOADED_BARS }
      : { initial: MOBILE_INITIAL_HISTORY, page: MOBILE_HISTORY_PAGE, max: MOBILE_MAX_LOADED_BARS };
  }, []);
  // Keep the chart lifecycle and the initial candle cache independent of
  // indicator edits. Additional warmup bars are prepended in place.
  const historyLimit = historyProfile.initial;
  const warmupTarget = useMemo(
    () => requiredIndicatorHistory(indicators, timeframe, { baseline: historyProfile.initial, max: 1000 }),
    [historyProfile.initial, indicators, timeframe],
  );

  const setRealtimeTracking = useCallback(next => {
    const resolved = Boolean(next);
    autoFollowRef.current = resolved;
    if (realtimeStateRef.current === resolved) return;
    realtimeStateRef.current = resolved;
    setIsAtRealtime(resolved);
  }, []);

  const returnToLive = useCallback(() => {
    const timeScale = chartRef.current?.timeScale?.();
    if (!timeScale || !barsRef.current.length) return;
    setRealtimeTracking(true);
    try {
      timeScale.applyOptions?.({ rightOffset: chartRightBars });
      timeScale.scrollToRealTime();
    } catch {
      const lastIndex = barsRef.current.length - 1;
      timeScale.setVisibleLogicalRange?.(initialChartRange(lastIndex + 1, desktopEnhanced && !mobileReference ? viewportRef.current.bars : DEFAULT_BARS_BACK + 1, chartRightBars));
    }
    refreshDisplayBar();
  }, [chartRightBars, desktopEnhanced, mobileReference, setRealtimeTracking, refreshDisplayBar]);

  useEffect(() => {
    const onKeyDown = event => {
      if (event.key !== 'End' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const target = event.target;
      const tag = String(target?.tagName || '').toLowerCase();
      if (target?.isContentEditable || ['input', 'textarea', 'select'].includes(tag)) return;
      event.preventDefault();
      returnToLive();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [returnToLive]);

  useEffect(() => { coordinateCallbackRef.current = onCoordinateApi; }, [onCoordinateApi]);
  useEffect(() => { indicatorsRef.current = indicators; }, [indicators]);
  useEffect(() => {
    if (guestCandles || !authenticated || !symbol || !backendTimeframe) return undefined;
    return subscribeMarket({ quotes: [String(symbol).toUpperCase()], candles: [{ symbol: String(symbol).toUpperCase(), timeframe: backendTimeframe }] });
  }, [authenticated, backendTimeframe, subscribeMarket, symbol, guestCandles]);

  const syncPanes = useCallback(() => {
    if (paneFrameRef.current != null) return;
    paneFrameRef.current = window.requestAnimationFrame(() => {
      paneFrameRef.current = null;
      const chart = chartRef.current;
      if (!chart || !hostRef.current) return;
      const host = hostRef.current.getBoundingClientRect();
      let top = 0;
      const layout = chart.panes().map(pane => {
        const rect = pane.getHTMLElement()?.getBoundingClientRect();
        const height = rect?.height || pane.getHeight();
        const item = { top: rect?.height ? rect.top - host.top : top, height, width: host.width };
        top = item.top + height + 1;
        return item;
      });
      setPaneLayout(old => old.length === layout.length && old.every((p, i) =>
        p.top === layout[i].top && p.height === layout[i].height && p.width === layout[i].width) ? old : layout);
    });
  }, []);

  const renderIndicators = useCallback((chart, bars, editing = false) => {
    if (!chart || !bars?.length) return;
    const previous = indicatorBindingsRef.current;
    const visible = indicatorsRef.current.filter(item => indicatorVisibleOnTimeframe(item, timeframe) && !(compactContext && item.id === 'volume'));
    const panes = chart.panes();
    const availableHeight = panes.reduce((sum, pane) => sum + pane.getHeight(), 0);
    const paneHeights = new Map(previous.filter(b => b.paneIndex > 0).map(b => [b.instanceId, panes[b.paneIndex]?.getHeight()]));
    const retained = new Map();
    const range = editing && chart.timeScale().getVisibleLogicalRange();
    // Removing a pane renumbers all panes below it. Reuse unchanged overlays
    // and the unchanged prefix of oscillators. Retire the rest bottom-up.
    if (editing) {
      let nextPane = 1;
      let prefix = true;
      for (const indicator of visible) {
        const binding = previous.find(b => b.instanceId === indicator.instanceId);
        const same = binding && JSON.stringify(binding.indicator) === JSON.stringify(indicator);
        if (isOverlay(indicator.id)) {
          if (same) retained.set(indicator.instanceId, binding);
        } else {
          prefix = prefix && same && binding.paneIndex === nextPane;
          if (prefix) retained.set(indicator.instanceId, binding);
          nextPane++;
        }
      }
    }
    paneObserverRef.current?.disconnect();
    for (const binding of [...previous].reverse()) {
      if (retained.has(binding.instanceId)) continue;
      if (binding.volume) chart.removeSeries(binding.volume);
      if (binding.histogram) chart.removeSeries(binding.histogram);
      for (const line of binding.lines) chart.removeSeries(line.series);
    }
    indicatorBindingsRef.current = [];
    let paneIndex = 1;
    visible.forEach(indicator => {
      const current = retained.get(indicator.instanceId);
      if (current) {
        indicatorBindingsRef.current.push(current);
        if (current.paneIndex > 0) paneIndex++;
        return;
      }
      if (indicator.id === 'volume') {
        const targetPane = paneIndex++;
        const volume = chart.addSeries(HistogramSeries, {
          priceFormat: { type: 'volume' }, priceScaleId: 'right',
          lastValueVisible: false, priceLineVisible: false, base: 0,
        }, targetPane);
        volume.priceScale().applyOptions({ autoScale: true, scaleMargins: { top: 0.22, bottom: 0 } });
        volume.setData(bars.map(volumePoint));
        indicatorBindingsRef.current.push({
          instanceId: indicator.instanceId,
          indicator,
          paneIndex: targetPane,
          precision: 0,
          readouts: [],
          lines: [],
          histogram: null,
          volume,
          lastTime: bars.at(-1).time,
        });
        return;
      }
      const result = calculateIndicatorData(indicator, bars, { instrument: indicatorInstrument, tickSize: minMove, timeframe });
      if (!result) return;
      const colors = fallbackIndicatorColors[indicator.id] || ['#53c7ff', '#f0ad5c', '#b38cff'];
      const targetPane = result.kind === 'overlay' ? 0 : paneIndex++;
      const precision = targetPane === 0 || indicator.id === 'atr' ? decimals : indicator.id === 'macd' ? Math.min(8, decimals + 1) : 2;
      const binding = { instanceId: indicator.instanceId, indicator, paneIndex: targetPane, precision, lastTime: bars.at(-1).time, needsPeriod: result.needsPeriod, pendingTime: bars.at(-1).complete === false ? bars.at(-1).time : null, marks: result.marks, note: result.note, readouts: result.lines || [], lines: [], histogram: null };
      result.lines?.forEach((line, lineIndex) => {
        const visual = line.style || {};
        const series = chart.addSeries(LineSeries, {
          color: visual.color || colors[lineIndex % colors.length],
          lineWidth: Math.max(1, Math.min(4, Number(visual.width) || (line.key === 'bb-mid' ? 1 : 2))),
          lineStyle: chartLineStyle(visual.lineStyle || (line.key === 'bb-mid' ? 'dotted' : 'solid')),
          priceLineVisible: false,
          lastValueVisible: result.kind !== 'overlay',
          crosshairMarkerVisible: true,
          title: targetPane === 0 ? '' : line.label,
          priceFormat: { type: 'price', precision, minMove: targetPane === 0 ? minMove : 10 ** -precision },
          ...(result.min != null && result.max != null ? { autoscaleInfoProvider: () => ({ priceRange: { minValue: result.min, maxValue: result.max } }) } : {}),
        }, targetPane);
        series.setData(line.data);
        binding.lines.push({ key: line.key, series });
        if (lineIndex === 0 && Array.isArray(result.guides)) result.guides.forEach(guide => series.createPriceLine({ price: guide, color: 'rgba(113,131,153,0.38)', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: '' }));
      });
      if (result.kind === 'macd') {
        const histogram = chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, base: 0 }, targetPane);
        binding.histogramData = result.histogram || [];
        histogram.setData(binding.histogramData.map(histogramPoint));
        binding.histogram = histogram;
      }
      indicatorBindingsRef.current.push(binding);
    });
    marksRef.current?.refresh();
    setIndicatorReadouts(indicatorBindingsRef.current.map(({ instanceId, precision, readouts, note }) => ({ instanceId, precision, readouts, note })));
    if (range) chart.timeScale().setVisibleLogicalRange(range);
    const oscillatorBindings = indicatorBindingsRef.current.filter(binding => binding.paneIndex > 0);
    const samePanes = oscillatorBindings.length === paneHeights.size &&
      oscillatorBindings.every(binding => paneHeights.has(binding.instanceId));
    const desiredHeights = oscillatorBindings.map(binding => paneHeights.get(binding.instanceId) || 130);
    const totalDesired = desiredHeights.reduce((sum, value) => sum + value, 0);
    const oscillatorBudget = samePanes ? totalDesired : Math.min(totalDesired, availableHeight * 0.55);
    if (!samePanes || oscillatorBindings.some(b => !retained.has(b.instanceId))) {
      chart.panes()[0]?.setStretchFactor?.(Math.max(1, availableHeight - oscillatorBudget));
      oscillatorBindings.forEach((binding, index) => chart.panes()[binding.paneIndex]?.setStretchFactor?.(Math.max(1, desiredHeights[index] * oscillatorBudget / totalDesired)));
    }
    if (typeof ResizeObserver === 'function' && oscillatorBindings.length) {
      paneObserverRef.current ||= new ResizeObserver(syncPanes);
      for (const pane of chart.panes()) {
        const element = pane.getHTMLElement();
        if (element) paneObserverRef.current.observe(element);
      }
    }
    syncPanes();
  }, [syncPanes, compactContext, indicatorInstrument, timeframe, decimals, minMove]);

  const updateIndicatorData = useCallback(bars => {
    if (!bars?.length) return;
    indicatorBindingsRef.current.forEach(binding => {
      const last = bars.at(-1);
      const tickTime = binding.lastTime === last.time ? last.time : null;
      binding.lastTime = last.time;
      if (binding.volume) {
        if (tickTime != null) binding.volume.update(volumePoint(last));
        else binding.volume.setData(bars.map(volumePoint));
        return;
      }
      // Only the live candle changes between same-time ticks. The marks
      // depend on completed candles and time boundaries, never its live close.
      const pendingTime = last.complete === false ? last.time : null;
      if (binding.marks && pendingTime != null && pendingTime === binding.pendingTime) return;
      binding.pendingTime = pendingTime;
      const indicator = indicatorsRef.current.find(item => item.instanceId === binding.instanceId) || binding.indicator;
      const result = calculateIndicatorData(indicator, bars, { instrument: indicatorInstrument, tickSize: minMove, timeframe });
      if (!result) return;
      binding.marks = result.marks;
      binding.note = result.note;
      binding.needsPeriod = result.needsPeriod;
      for (const { key, series } of binding.lines) {
        const previous = binding.readouts.find(line => line.key === key)?.data;
        const data = result.lines?.find(line => line.key === key)?.data || [];
        refreshStudySeries(series, previous, data, tickTime);
      }
      binding.readouts = result.lines || [];
      if (binding.histogram && result.histogram) {
        refreshStudySeries(binding.histogram, binding.histogramData, result.histogram, tickTime, histogramPoint);
        binding.histogramData = result.histogram;
      }
    });
    if (indicatorBindingsRef.current.some(b => b.marks)) marksRef.current?.refresh();
    if (indicatorBindingsRef.current.length) setIndicatorReadouts(indicatorBindingsRef.current.map(({ instanceId, precision, readouts, note }) => ({ instanceId, precision, readouts, note })));
  }, [indicatorInstrument, minMove, timeframe]);
  const scheduleIndicatorUpdate = useCallback(() => {
    if (indicatorFrameRef.current) return;
    indicatorFrameRef.current = window.requestAnimationFrame(() => { indicatorFrameRef.current = null; updateIndicatorData(barsRef.current); });
  }, [updateIndicatorData]);

  useEffect(() => {
    if (!hostRef.current) return undefined;
    setReadyKey(null);
    selectedCandleTimeRef.current = null;
    const host = hostRef.current;
    const initialRect = host.getBoundingClientRect();
    const initialWidth = Math.max(1, Math.floor(initialRect.width || host.clientWidth || 1));
    const initialHeight = Math.max(1, Math.floor(initialRect.height || host.clientHeight || 1));
    const chart = createChart(host, {
      autoSize: false,
      width: initialWidth,
      height: initialHeight,
      ...(chartTimezone ? {
        localization: {
          timeFormatter: time => formatChartCrosshairTime(time, chartTimezone, instrument),
        },
      } : {}),
      layout: { background: { type: ColorType.Solid, color: canvasPalette.background }, textColor: canvasPalette.text, attributionLogo: showAttributionLogo, fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif', fontSize: mobileReference ? 10 : 11, panes: { separatorColor: canvasPalette.paneSeparator, separatorHoverColor: 'rgba(83,199,255,0.18)', enableResize: true } },
      grid: { vertLines: { visible: !compactContext, color: canvasPalette.gridline, style: LineStyle.Dotted }, horzLines: { visible: !compactContext, color: canvasPalette.gridline, style: LineStyle.Dotted } },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { visible: !compactContext, color: canvasPalette.crosshair, width: 1, style: LineStyle.Dashed, labelVisible: !compactContext, labelBackgroundColor: canvasPalette.crosshairLabel }, horzLine: { visible: !compactContext, color: canvasPalette.crosshair, width: 1, style: LineStyle.Dashed, labelVisible: !compactContext, labelBackgroundColor: canvasPalette.crosshairLabel } },
      rightPriceScale: { visible: true, borderVisible: true, borderColor: canvasPalette.border, ticksVisible: true, scaleMargins: desktopEnhanced && !mobileReference ? { top: viewportRef.current.top, bottom: viewportRef.current.bottom } : { top: 0.045, bottom: 0.07 } },
      timeScale: {
        visible: true,
        borderVisible: true,
        borderColor: canvasPalette.border,
        ticksVisible: true,
        timeVisible: true,
        secondsVisible: ['S1', 'S5', 'S15', 'S30'].includes(timeframe),
        rightOffset: chartRightBars,
        // Initial/reset zoom is set by the logical range after loading data.
        minBarSpacing: 3,
        fixLeftEdge: false,
        lockVisibleTimeRangeOnResize: !mobileReference,
        ...(chartTimezone ? {
          tickMarkFormatter: (time, tickMarkType) => formatChartTick(time, tickMarkType, chartTimezone, instrument),
        } : {}),
      },
      handleScroll: compactContext ? false : { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true }, handleScale: compactContext ? false : { axisPressedMouseMove: true, mouseWheel: true, pinch: true },
    });
    chartRef.current = chart;

    let resizeFrame = null;
    let revealFrame = null;
    let resizeSettleTimers = [];
    let mobileRealtimeTimers = [];

    const restoreMobileRealtimeViewport = () => {
      if (
        !mobileReference
        || chartRef.current !== chart
        || !initialLoadCompleteRef.current
        || !autoFollowRef.current
        || !barsRef.current.length
      ) return;

      const timeScale = chart.timeScale();
      try {
        timeScale.applyOptions({ rightOffset: chartRightBars });
        timeScale.scrollToRealTime();
      } catch {
        const lastIndex = barsRef.current.length - 1;
        timeScale.setVisibleLogicalRange?.({
          from: Math.max(0, lastIndex - DEFAULT_BARS_BACK),
          to: lastIndex + chartRightBars,
        });
      }
    };

    const settleMobileRealtimeViewport = () => {
      if (!mobileReference) return;
      mobileRealtimeTimers.forEach(timer => window.clearTimeout(timer));
      mobileRealtimeTimers = [0, 80, 220, 420].map(delay =>
        window.setTimeout(restoreMobileRealtimeViewport, delay)
      );
    };

    const mobileFrame = auditMobile ? host.parentElement : null;
    let scaleInset = 0;
    const resizeChart = () => {
      resizeFrame = null;
      if (!host.isConnected || chartRef.current !== chart) return;
      const rect = host.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width || host.clientWidth || 0));
      const height = Math.max(1, Math.floor(rect.height || host.clientHeight || 0));
      if (width <= 1 || height <= 1) return;

      // Fullscreen transitions on mobile browsers can report the old viewport
      // for one or more frames. Always remeasure the live host and force a
      // repaint so the chart canvas cannot retain fullscreen dimensions.
      // The right axis paints text from its inner edge. Extend the axis
      // background under a cutout without moving the plot's pointer origin.
      if (mobileFrame) {
        const inset = Math.ceil(parseFloat(getComputedStyle(mobileFrame).paddingRight) || 0);
        if (inset !== scaleInset) {
          const scale = chart.priceScale('right');
          const labelWidth = Math.max(54, scale.width() - scaleInset);
          scale.applyOptions({ minimumWidth: inset ? labelWidth + inset : 0 });
          scaleInset = inset;
        }
      }
      chart.resize(width, height, true);
      if (mobileReference && initialLoadCompleteRef.current && autoFollowRef.current) {
        settleMobileRealtimeViewport();
      }
    };
    const scheduleResize = () => {
      if (resizeFrame != null) window.cancelAnimationFrame(resizeFrame);
      resizeFrame = window.requestAnimationFrame(resizeChart);
    };
    const settleResize = () => {
      scheduleResize();
      resizeSettleTimers.forEach(timer => window.clearTimeout(timer));
      resizeSettleTimers = [60, 180, 360].map(delay => window.setTimeout(scheduleResize, delay));
    };
    const resizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(settleResize)
      : null;
    resizeObserver?.observe(host);
    if (mobileFrame) resizeObserver?.observe(mobileFrame);
    window.addEventListener('resize', settleResize);
    window.addEventListener('orientationchange', settleResize);
    document.addEventListener('fullscreenchange', settleResize);
    window.visualViewport?.addEventListener('resize', settleResize);
    settleResize();

    const priceFormat = { type: 'price', precision: decimals, minMove };
    const basisOptions = {
      // Candles are provider/reference prices; execution BID/ASK lines are shown
      // separately. Do not add a third overlapping price line/axis badge.
      title: '',
      priceLineVisible: false,
      lastValueVisible: false,
    };
    const customCandle = candleAppearance && !compactContext;
    const series = chartMode === 'line'
      ? chart.addSeries(LineSeries, { color: compactContext ? 'rgba(0,0,0,0)' : chartTokens.blue, lineWidth: 2, priceFormat, ...basisOptions, crosshairMarkerVisible: !compactContext })
      : chart.addSeries(CandlestickSeries, {
          upColor: compactContext ? 'rgba(0,0,0,0)' : chartCandleColor(candleAppearance, 'upBody', chartTokens.buy),
          downColor: compactContext ? 'rgba(0,0,0,0)' : chartCandleColor(candleAppearance, 'downBody', chartTokens.sell),
          wickUpColor: compactContext ? 'rgba(0,0,0,0)' : chartCandleColor(candleAppearance, 'upWick', chartTokens.buyWick),
          wickDownColor: compactContext ? 'rgba(0,0,0,0)' : chartCandleColor(candleAppearance, 'downWick', chartTokens.sellWick),
          borderVisible: Boolean(customCandle),
          borderUpColor: chartCandleColor(candleAppearance, 'upBorder', chartTokens.buy),
          borderDownColor: chartCandleColor(candleAppearance, 'downBorder', chartTokens.sell),
          priceFormat,
          ...basisOptions,
        });
    seriesRef.current = series; marketLineRef.current = null; askLineRef.current = null; midLineRef.current = null; positionLinesRef.current = []; scaleAnchorLinesRef.current = []; setError('');
    marksRef.current = priceActionPrimitive(indicatorBindingsRef);
    series.attachPrimitive(marksRef.current);
    const timeScale = chart.timeScale();
    const visibleRangeHandler = () => {
      const range = timeScale.getVisibleLogicalRange();
      const lastIndex = barsRef.current.length - 1;
      if (!range || lastIndex < 0) return;
      setRealtimeTracking(isRealtimeLogicalRange(range, lastIndex, chartRightBars));
      if (range.from <= HISTORY_PREFETCH_BARS) {
        void loadOlderHistoryRef.current?.();
      }
    };
    timeScale.subscribeVisibleLogicalRangeChange(visibleRangeHandler);
    const priceAxis = chart.priceScale('right');
    const scaleListeners = new Set();
    const setAutoScale = enabled => {
      priceAxis.setAutoScale(enabled);
      // Price-only changes don't emit a visible time range event. Reproject
      // price-based drawings and orders without scrolling to the last bar.
      scaleListeners.forEach(schedule => schedule());
    };
    const coordinateApi = {
      // Native viewport history is the evidence for visual annotations.
      // No quote age, exchange session, or server history synchronization gate.
      agentDrawingSnapshot() {
        if (chartRef.current !== chart || !host.isConnected || !initialLoadCompleteRef.current) return null;
        const step = {M1:60,M5:300,M15:900,M30:1800,H1:3600,H4:14400,D1:86400,W1:604800}[timeframe];
        if (!step) return null;
        const range=timeScale.getVisibleLogicalRange();
        const bars=barsRef.current;
        const end=range?Math.min(bars.length,Math.max(0,Math.floor(range.to)+1)):bars.length;
        const start=Math.max(0,end-512,range?Math.ceil(range.from):end-128);
        const visible=bars.slice(start,end);
        // Keep invalid/synthetic bars in sequence so the planner cannot join
        // patterns across them; exclude the forming tail from the fingerprint.
        while(visible.at(-1)?.complete===false)visible.pop();
        const candles=visible.map(b=>({time:b.time,open:b.open,high:b.high,low:b.low,close:b.close,complete:b.complete,synthetic:b.synthetic}));
        const last=candles.at(-1);
        if (!last || !Number.isSafeInteger(last.time)) return null;
        return {latestClosedAtMs:(last.time+step)*1000,step,candles,
          fingerprint:JSON.stringify(candles)};
      },
      plotSize() {
        return { width: timeScale.width(), height: chart.panes()[0]?.getHeight?.() || host.clientHeight };
      },
      subscribePlotClick(handler) {
        const click = ({ point, paneIndex }) => {
          if (paneIndex === 0 && point) handler(point);
        };
        chart.subscribeClick(click);
        return () => chart.unsubscribeClick(click);
      },
      toData(point) {
        if (!point) return null;
        const x = Number(point.x);
        const y = Number(point.y);
        const price = series.coordinateToPrice(y);
        if (price == null || !Number.isFinite(Number(price))) return null;

        const nativeTime = timeScale.coordinateToTime(x);
        let time = nativeTime == null ? null : Number(nativeTime);
        if (!Number.isFinite(time)) {
          const logical = timeScale.coordinateToLogical(x);
          time = logicalToDrawingTime(logical, barsRef.current, timeframe);
        }

        return Number.isFinite(time) ? { time, price: Number(price) } : null;
      },
      toScreen(point) {
        if (!point || point.time == null || point.price == null) return null;
        const time = Number(point.time);
        const price = Number(point.price);
        if (!Number.isFinite(time) || !Number.isFinite(price)) return null;

        let x = timeScale.timeToCoordinate(time);
        if (x == null || !Number.isFinite(Number(x))) {
          const logical = drawingTimeToLogical(time, barsRef.current, timeframe);
          x = drawingLogicalToX(timeScale, logical);
        }

        const y = series.priceToCoordinate(price);
        return x == null || y == null || !Number.isFinite(Number(x)) || !Number.isFinite(Number(y))
          ? null
          : { x: Number(x), y: Number(y) };
      },
      priceToY(price) {
        const y = series.priceToCoordinate(Number(price));
        return y == null || !Number.isFinite(Number(price)) || !Number.isFinite(Number(y)) ? null : Number(y);
      },
      yToPrice(y) {
        const price = series.coordinateToPrice(Number(y));
        return price == null || !Number.isFinite(Number(price)) ? null : Number(price);
      },
      setCrosshairAt(point) {
        if (!point || typeof chart.setCrosshairPosition !== 'function') return false;
        const x = Number(point.x);
        const y = Number(point.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return false;

        const price = series.coordinateToPrice(y);
        if (price == null || !Number.isFinite(Number(price))) return false;

        let time = timeScale.coordinateToTime(x);
        if (time == null) {
          const logical = timeScale.coordinateToLogical(x);
          time = logicalToDrawingTime(logical, barsRef.current, timeframe);
        }
        if (time == null || !Number.isFinite(Number(time))) return false;

        try {
          chart.setCrosshairPosition(Number(price), Number(time), series);
          return true;
        } catch {
          return false;
        }
      },
      clearCrosshair() {
        try {
          chart.clearCrosshairPosition?.();
        } catch {
          // Crosshair cleanup is best-effort during chart teardown.
        }
      },
      snapToCandle(point, maxDistancePx = 14) {
        if (!point) return null;
        const logical = timeScale.coordinateToLogical(Number(point.x));
        if (logical == null || !Number.isFinite(Number(logical))) return null;

        const center = Math.round(Number(logical));
        const candidateIndexes = [...new Set([center - 1, center, center + 1])]
          .filter(index => index >= 0 && index < barsRef.current.length);
        let best = null;

        for (const index of candidateIndexes) {
          const bar = barsRef.current[index];
          if (!bar) continue;
          const candleX = timeScale.timeToCoordinate(bar.time);
          if (candleX == null || !Number.isFinite(Number(candleX))) continue;
          for (const source of ['open', 'high', 'low', 'close']) {
            const price = Number(bar[source]);
            if (!Number.isFinite(price)) continue;
            const candleY = series.priceToCoordinate(price);
            if (candleY == null || !Number.isFinite(Number(candleY))) continue;
            const distance = Math.hypot(Number(candleX) - Number(point.x), Number(candleY) - Number(point.y));
            if (!best || distance < best.distance) best = { time: bar.time, price, source, distance };
          }
        }

        const threshold = Math.max(0, Number(maxDistancePx) || 0);
        return best && best.distance <= threshold ? best : null;
      },
      barsBetween(startTime, endTime) {
        return drawingBarsBetween(startTime, endTime, barsRef.current, timeframe);
      },
      forwardWheel(event) {
        const chartElement = chart.chartElement();
        if (compactContext || !chartElement.isConnected) return;
        const forwarded = new WheelEvent('wheel', {
          bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY,
          deltaX: event.deltaX, deltaY: event.deltaY, deltaMode: event.deltaMode,
          ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey,
        });
        if (!chartElement.dispatchEvent(forwarded)) event.preventDefault();
      },
      autoScaleEnabled() {
        return chartRef.current === chart && priceAxis.options().autoScale;
      },
      toggleAutoScale() {
        if (chartRef.current === chart && priceAxis.getVisibleRange()) {
          setAutoScale(!priceAxis.options().autoScale);
        }
      },
      fitContent() {
        setAutoScale(true);
        timeScale.fitContent();
      },
      focusTime(time) {
        const numeric = Number(time);
        const logical = drawingTimeToLogical(numeric, barsRef.current, timeframe);
        if (logical == null || !Number.isFinite(Number(logical))) return;
        const halfWindow = (visibleBars() - 1) / 2;
        timeScale.setVisibleLogicalRange({
          from: logical - halfWindow,
          to: logical + halfWindow + chartRightBars,
        });
      },
      resetView() {
        const lastIndex = barsRef.current.length - 1;
        if (lastIndex >= 0) {
          setAutoScale(true);
          timeScale.setVisibleLogicalRange(initialChartRange(lastIndex + 1, visibleBars(), chartRightBars));
        }
      },
      subscribe(handler) {
        let frame = null;
        const schedule = () => {
          if (frame != null) return;
          frame = window.requestAnimationFrame(() => { frame = null; handler?.(); });
        };
        timeScale.subscribeVisibleLogicalRangeChange(schedule);
        timeScale.subscribeSizeChange(schedule);
        series.subscribeDataChanged(schedule);
        scaleListeners.add(schedule);
        host.addEventListener('pointermove', schedule);
        host.addEventListener('dblclick', schedule);
        host.addEventListener('touchend', schedule, { passive: true });
        host.addEventListener('wheel', schedule, { passive: true });
        window.addEventListener('pointerup', schedule);
        const observer = new ResizeObserver(schedule);
        observer.observe(host);
        const pricePane = chart.panes()[0]?.getHTMLElement?.();
        if (pricePane) observer.observe(pricePane);
        schedule();
        return () => {
          timeScale.unsubscribeVisibleLogicalRangeChange(schedule);
          timeScale.unsubscribeSizeChange(schedule);
          series.unsubscribeDataChanged(schedule);
          scaleListeners.delete(schedule);
          host.removeEventListener('pointermove', schedule);
          host.removeEventListener('dblclick', schedule);
          host.removeEventListener('touchend', schedule);
          host.removeEventListener('wheel', schedule);
          window.removeEventListener('pointerup', schedule);
          observer.disconnect();
          if (frame != null) window.cancelAnimationFrame(frame);
        };
      },
    };
    coordinateCallbackRef.current?.(coordinateApi);
    const controller = new AbortController();
    let disposed = false;
    historyPagingRef.current = { hasMore: false, nextBefore: null, loading: false };

    const setSeriesData = bars => {
      barsRef.current = bars;
      barsByTimeRef.current = new Map(bars.map(bar => [Number(bar.time), bar]));
      series.setData(bars.map(bar => toSeriesPoint(bar, chartMode)));
      lastBarRef.current = bars[bars.length - 1] || null;
      refreshDisplayBar();
    };

    const loadOlderHistory = async (batch = historyProfile.page) => {
      const paging = historyPagingRef.current;
      if (
        guestCandles
        || disposed
        || paging.loading
        || !paging.hasMore
        || !Number.isFinite(Number(paging.nextBefore))
      ) return;

      const remainingCapacity = Math.max(0, historyProfile.max - barsRef.current.length);
      if (!remainingCapacity) {
        paging.hasMore = false;
        return;
      }

      const requestLimit = Math.min(1000, batch, remainingCapacity);
      const cursor = Number(paging.nextBefore);
      paging.loading = true;

      try {
        const page = await fetchCandlePage(
          symbol,
          timeframe,
          requestLimit,
          controller.signal,
          { before: cursor, publicAccess },
        );
        if (disposed || controller.signal.aborted) return;

        const visibleBefore = timeScale.getVisibleLogicalRange();
        const merged = prependHistoricalCandles(
          barsRef.current,
          page.bars,
          historyProfile.max,
        );

        if (merged.added > 0) {
          setSeriesData(merged.bars);
          renderIndicators(chart, merged.bars);
          // Prepending shifts logical indexes. Shift the viewport by the exact
          // number of inserted bars so the candle under the cursor does not
          // move while history loads, matching professional chart behavior.
          if (visibleBefore) {
            timeScale.setVisibleLogicalRange({
              from: visibleBefore.from + merged.added,
              to: visibleBefore.to + merged.added,
            });
          }
        }

        const nextBefore = Number(page.pagination?.nextBefore);
        const cursorProgressed = Number.isFinite(nextBefore) && nextBefore < cursor;
        paging.nextBefore = cursorProgressed
          ? nextBefore
          : (merged.bars[0]?.time ? Number(merged.bars[0].time) * 1000 : null);
        paging.hasMore = Boolean(
          page.pagination?.hasMore
          && cursorProgressed
          && barsRef.current.length < historyProfile.max
        );
      } catch (error) {
        if (error?.name !== 'AbortError' && !disposed) {
          console.warn('Older candle history load failed', error);
        }
      } finally {
        paging.loading = false;
      }
    };
    // A scroll prefetch and a new study can ask for the same cursor.
    // Wait for that page before deciding if enough history was loaded.
    let pendingPage;
    loadOlderHistoryRef.current = batch => {
      pendingPage ??= loadOlderHistory(batch).finally(() => { pendingPage = null; });
      return pendingPage;
    };

    const crosshairHandler = param => {
      selectedCandleTimeRef.current = param?.time == null ? null : Number(param.time);
      refreshDisplayBar();
    };
    chart.subscribeCrosshairMove(crosshairHandler);
    void (async () => {
      try {
        // Guest samples are bundled and must never request private market APIs.
        const page = Array.isArray(guestCandles)
          ? { bars: guestCandles, pagination: { hasMore: false } }
          : await fetchCandlePage(symbol, timeframe, historyLimit, controller.signal, {publicAccess});
        if (disposed) return;
        const bars = Array.isArray(guestCandles)
          ? page.bars
          : mergeLiveCandleIntoSeries(page.bars, latestLiveCandleRef.current, historyProfile.max);
        if (!bars.length) throw new Error('No market candles returned');
        setSeriesData(bars);
        const providerFirstTime = page.bars[0]?.time ?? null;
        const displayedFirstTime = bars[0]?.time ?? null;
        const liveMergeTrimmedHistory = providerFirstTime != null
          && displayedFirstTime != null
          && displayedFirstTime > providerFirstTime;
        historyPagingRef.current = {
          hasMore: Boolean((page.pagination?.hasMore || liveMergeTrimmedHistory) && bars.length < historyProfile.max),
          nextBefore: displayedFirstTime == null ? null : Number(displayedFirstTime) * 1000,
          loading: false,
        };
        renderIndicators(chart, bars);
        // Direct phone landscape loads use the portrait candle spacing. Subsequent
        // rotations resize the existing time scale and preserve the user's zoom.
        const phoneWidth = mobileReference && host.closest('[data-acg-mobile-landscape="true"]')
          ? Math.min(window.screen.width, window.screen.height) : 0;
        const initialBars = phoneWidth
          ? Math.max(visibleBars(), Math.round((visibleBars() + chartRightBars) * (host.clientWidth - 54) / Math.max(1, phoneWidth - 54)) - chartRightBars)
          : visibleBars();
        chart.timeScale().setVisibleLogicalRange(initialChartRange(bars.length, initialBars, chartRightBars));
        setRealtimeTracking(true);
        initialLoadCompleteRef.current = true;
        // Mobile layout height/width can settle after the first candle render
        // (browser chrome, drawing rail, execution panel). Re-anchor only while
        // still in live-follow mode so a late resize cannot strand the latest
        // candles outside the visible viewport. Desktop behavior is untouched.
        settleMobileRealtimeViewport();
        revealFrame = window.requestAnimationFrame(() => {
          if (!disposed && chartRef.current === chart) setReadyKey(chartRequestKey);
        });
      } catch (e) {
        if (e?.name === 'AbortError' || disposed) return;
        console.error('Trading chart data failed', e);
        setReadyKey(null);
        setError(e?.message || 'Unable to load market data');
      }
    })();
    return () => {
      disposed = true;
      controller.abort();
      initialLoadCompleteRef.current = false;
      historyPagingRef.current = { hasMore: false, nextBefore: null, loading: false };
      loadOlderHistoryRef.current = null;
      timeScale.unsubscribeVisibleLogicalRangeChange(visibleRangeHandler);
      coordinateCallbackRef.current?.(null);
      if (indicatorFrameRef.current) window.cancelAnimationFrame(indicatorFrameRef.current);
      indicatorFrameRef.current = null;
      chart.unsubscribeCrosshairMove(crosshairHandler);
      paneObserverRef.current?.disconnect();
      if (paneFrameRef.current != null) window.cancelAnimationFrame(paneFrameRef.current);
      paneFrameRef.current = null;
      indicatorBindingsRef.current = [];
      resizeObserver?.disconnect();
      window.removeEventListener('resize', settleResize);
      window.removeEventListener('orientationchange', settleResize);
      document.removeEventListener('fullscreenchange', settleResize);
      window.visualViewport?.removeEventListener('resize', settleResize);
      resizeSettleTimers.forEach(timer => window.clearTimeout(timer));
      resizeSettleTimers = [];
      mobileRealtimeTimers.forEach(timer => window.clearTimeout(timer));
      mobileRealtimeTimers = [];
      if (resizeFrame != null) window.cancelAnimationFrame(resizeFrame);
      if (revealFrame != null) window.cancelAnimationFrame(revealFrame);
      resizeFrame = null;
      revealFrame = null;
      chartRef.current = null;
      seriesRef.current = null;
      marketLineRef.current = null;
      askLineRef.current = null;
      midLineRef.current = null;
      positionLinesRef.current = [];
      scaleAnchorLinesRef.current = [];
      lastBarRef.current = null;
      barsRef.current = [];
      barsByTimeRef.current = new Map();
      series.detachPrimitive(marksRef.current);
      marksRef.current = null;
      chart.remove();
    };
  }, [symbol, timeframe, chartMode, chartRequestKey, refreshDisplayBar, renderIndicators, decimals, minMove, historyLimit, historyProfile.max, historyProfile.page, setRealtimeTracking, chartRightBars, mobileReference, auditMobile, desktopEnhanced, visibleBars, showAttributionLogo, compactContext, guestCandles, publicAccess]);

  // Repaint in place: do not recreate the chart, reset zoom, or reload candles.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const palette = desktopChartPalette(chartTheme);
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: palette.background },
        textColor: palette.text,
        panes: { separatorColor: palette.paneSeparator },
      },
      grid: {
        vertLines: { color: palette.gridline },
        horzLines: { color: palette.gridline },
      },
      crosshair: {
        vertLine: { color: palette.crosshair, labelBackgroundColor: palette.crosshairLabel },
        horzLine: { color: palette.crosshair, labelBackgroundColor: palette.crosshairLabel },
      },
      rightPriceScale: { borderColor: palette.border },
      timeScale: { borderColor: palette.border },
    });
  }, [chartTheme]);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series || chartMode !== 'candles') return;
    const custom = candleAppearance && !compactContext;
    series.applyOptions({
      upColor: compactContext ? 'rgba(0,0,0,0)' : chartCandleColor(candleAppearance, 'upBody', chartTokens.buy),
      downColor: compactContext ? 'rgba(0,0,0,0)' : chartCandleColor(candleAppearance, 'downBody', chartTokens.sell),
      wickUpColor: compactContext ? 'rgba(0,0,0,0)' : chartCandleColor(candleAppearance, 'upWick', chartTokens.buyWick),
      wickDownColor: compactContext ? 'rgba(0,0,0,0)' : chartCandleColor(candleAppearance, 'downWick', chartTokens.sellWick),
      borderVisible: Boolean(custom),
      borderUpColor: chartCandleColor(candleAppearance, 'upBorder', chartTokens.buy),
      borderDownColor: chartCandleColor(candleAppearance, 'downBorder', chartTokens.sell),
    });
  }, [
    candleAppearance?.downBody,
    candleAppearance?.downBodyOpacity,
    candleAppearance?.downBorder,
    candleAppearance?.downBorderOpacity,
    candleAppearance?.downWick,
    candleAppearance?.downWickOpacity,
    candleAppearance?.upBody,
    candleAppearance?.upBodyOpacity,
    candleAppearance?.upBorder,
    candleAppearance?.upBorderOpacity,
    candleAppearance?.upWick,
    candleAppearance?.upWickOpacity,
    chartMode,
    compactContext,
  ]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !chartTimezone) return;
    chart.applyOptions({
      localization: {
        timeFormatter: time => formatChartCrosshairTime(time, chartTimezone, instrument),
      },
    });
    chart.timeScale().applyOptions({
      tickMarkFormatter: (time, tickMarkType) => formatChartTick(time, tickMarkType, chartTimezone, instrument),
    });
  }, [
    chartTimezone,
    instrument?.exchangeTimezone,
    instrument?.sessionTimezone,
    instrument?.timeZone,
    instrument?.timezone,
  ]);

  useEffect(() => {
    const chart = chartRef.current;
    const host = hostRef.current;
    if (!chart || !host || typeof window === 'undefined') return undefined;

    let frame = null;
    const timers = [];
    const remeasure = () => {
      if (!host.isConnected || chartRef.current !== chart) return;
      const rect = host.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width || host.clientWidth || 0));
      const height = Math.max(1, Math.floor(rect.height || host.clientHeight || 0));
      if (width <= 1 || height <= 1) return;
      chart.resize(width, height, true);
    };
    const schedule = () => {
      if (frame != null) window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(remeasure);
    };

    schedule();
    [50, 140, 280].forEach(delay => timers.push(window.setTimeout(schedule, delay)));
    return () => {
      if (frame != null) window.cancelAnimationFrame(frame);
      timers.forEach(timer => window.clearTimeout(timer));
    };
  }, [layoutRevision]);

  useEffect(() => { indicatorsRef.current = indicators; if (chartRef.current && barsRef.current.length) renderIndicators(chartRef.current, barsRef.current, true); }, [indicators, renderIndicators]);

  // A prior UTC day can take 2,880 M1 candles. Page only when a study
  // needs it, keeping the chart's existing capacity and viewport safeguards.
  useEffect(() => {
    if (readyKey !== chartRequestKey || guestCandles) return;
    let cancelled = false;
    const backfill = async () => {
      for (let page = 0; page < (publicAccess ? 6 : 3); page++) {
        const needsHistory = barsRef.current.length < warmupTarget ||
          indicatorBindingsRef.current.some(b => b.needsPeriod);
        if (cancelled || !needsHistory || !historyPagingRef.current.hasMore) break;
        const before = barsRef.current.length;
        // Minute charts need up to two full days. On longer intervals
        // use smaller pages so a study doesn't request 1,000 hourly bars.
        const minuteOrFaster = ['S1', 'S5', 'S15', 'S30', 'M1'].includes(timeframe);
        const batch = minuteOrFaster ? 1000 : 320;
        await loadOlderHistoryRef.current?.(batch);
        if (barsRef.current.length <= before) break;
      }
    };
    void backfill();
    return () => { cancelled = true; };
  }, [indicators, readyKey, chartRequestKey, guestCandles, warmupTarget, publicAccess, timeframe]);

  useEffect(() => {
    const status = connection?.status || null;
    const previousStatus = previousConnectionStatusRef.current;
    previousConnectionStatusRef.current = status;
    if (guestCandles || status !== 'ready' || previousStatus === 'ready' || !initialLoadCompleteRef.current || !seriesRef.current) return undefined;

    const controller = new AbortController();
    void (async () => {
      try {
        const page = await fetchCandlePage(symbol, timeframe, historyLimit, controller.signal, { force: true, publicAccess });
        const latest = mergeLiveCandleIntoSeries(page.bars, latestLiveCandleRef.current, historyProfile.max);
        const bars = reconcileLatestCandles(barsRef.current, latest, historyProfile.max);
        if (!bars.length || controller.signal.aborted || !seriesRef.current) return;
        barsRef.current = bars;
        barsByTimeRef.current = new Map(bars.map(bar => [Number(bar.time), bar]));
        seriesRef.current.setData(bars.map(bar => toSeriesPoint(bar, chartMode)));
        lastBarRef.current = bars[bars.length - 1];
        refreshDisplayBar();
        renderIndicators(chartRef.current, bars);
        if (autoFollowRef.current) chartRef.current?.timeScale().scrollToRealTime();
      } catch (error) {
        if (error?.name !== 'AbortError') console.warn('Candle history reconciliation failed', error);
      }
    })();

    return () => controller.abort();
  }, [refreshDisplayBar, chartMode, connection?.status, historyLimit, historyProfile.max, renderIndicators, symbol, timeframe, guestCandles, publicAccess]);

  useEffect(() => {
    const previousRevision = previousHistoryRecoveryRevisionRef.current;
    previousHistoryRecoveryRevisionRef.current = historyRecoveryRevision;
    if (
      guestCandles
      || historyRecoveryRevision <= previousRevision
      || !initialLoadCompleteRef.current
      || !seriesRef.current
    ) return undefined;

    const controller = new AbortController();
    void (async () => {
      try {
        // Provider websocket recovery can happen while the browser websocket
        // stays connected. Invalidate every local page for this series, then
        // force authoritative REST history. Preserve already-loaded older bars
        // while replacing the recovered overlap.
        invalidateCandleCache(symbol, timeframe, publicAccess);
        const page = await fetchCandlePage(symbol, timeframe, historyLimit, controller.signal, { force: true, publicAccess });
        const latest = mergeLiveCandleIntoSeries(page.bars, latestLiveCandleRef.current, historyProfile.max);
        const bars = reconcileLatestCandles(barsRef.current, latest, historyProfile.max);
        if (!bars.length || controller.signal.aborted || !seriesRef.current) return;
        barsRef.current = bars;
        barsByTimeRef.current = new Map(bars.map(bar => [Number(bar.time), bar]));
        seriesRef.current.setData(bars.map(bar => toSeriesPoint(bar, chartMode)));
        lastBarRef.current = bars[bars.length - 1];
        refreshDisplayBar();
        renderIndicators(chartRef.current, bars);
        if (autoFollowRef.current) chartRef.current?.timeScale().scrollToRealTime();
      } catch (error) {
        if (error?.name !== 'AbortError') console.warn('Provider-gap candle reconciliation failed', error);
      }
    })();

    return () => controller.abort();
  }, [refreshDisplayBar, chartMode, historyLimit, historyProfile.max, historyRecoveryRevision, renderIndicators, symbol, timeframe, guestCandles, publicAccess]);

  useEffect(() => {
    window.addEventListener('pointerup', syncPanes);
    window.addEventListener('resize', syncPanes);
    return () => {
      window.removeEventListener('pointerup', syncPanes);
      window.removeEventListener('resize', syncPanes);
    };
  }, [syncPanes]);
  useEffect(() => {
    chartRef.current?.priceScale('right').applyOptions({
      scaleMargins: mobileReference
        ? { top: 0.085, bottom: 0.09 }
        : desktopEnhanced ? { top: viewport.top, bottom: viewport.bottom } : { top: 0.045, bottom: 0.07 },
    });
  }, [chartMode, compactContext, desktopEnhanced, mobileReference, symbol, timeframe, viewport.top, viewport.bottom]);
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;

    if (compactContext) {
      if (marketLineRef.current) {
        try { series.removePriceLine(marketLineRef.current); } catch { /* disposed */ }
        marketLineRef.current = null;
      }
      if (askLineRef.current) {
        try { series.removePriceLine(askLineRef.current); } catch { /* disposed */ }
        askLineRef.current = null;
      }
      if (midLineRef.current) {
        try { series.removePriceLine(midLineRef.current); } catch { /* disposed */ }
        midLineRef.current = null;
      }
      return;
    }

    const liveBid = Number(tick?.bid ?? tick?.price ?? bidPrice);
    const liveAsk = Number(tick?.ask ?? askPrice);
    const mobileQuotes = showMobileQuoteMarkers === true;
    const labelledQuotes = showBidAskLines || mobileQuotes;

    if (Number.isFinite(liveBid)) {
      const bidColor = mobileQuotes ? '#19c9ad' : showBidAskLines ? canvasPalette.liveBidLine : chartTokens.livePriceLine;
      const bidLabelColor = mobileQuotes ? '#0fa68f' : showBidAskLines ? canvasPalette.liveBidLabel : chartTokens.livePriceLabel;
      const bidLabelText = labelledQuotes ? canvasPalette.quoteLabelText : chartTokens.livePriceLabelText;
      if (!marketLineRef.current) {
        marketLineRef.current = series.createPriceLine({
          price: liveBid,
          color: bidColor,
          lineWidth: 1,
          lineStyle: labelledQuotes ? LineStyle.Dashed : LineStyle.Dotted,
          axisLabelVisible: true,
          axisLabelColor: bidLabelColor,
          axisLabelTextColor: bidLabelText,
          title: labelledQuotes ? 'BID' : '',
        });
      } else {
        marketLineRef.current.applyOptions({
          price: liveBid,
          color: bidColor,
          lineStyle: labelledQuotes ? LineStyle.Dashed : LineStyle.Dotted,
          axisLabelColor: bidLabelColor,
          axisLabelTextColor: bidLabelText,
          title: labelledQuotes ? 'BID' : '',
        });
      }
    }

    if (labelledQuotes && Number.isFinite(liveAsk)) {
      const askColor = mobileQuotes ? '#ff5d70' : canvasPalette.liveAskLine;
      if (!askLineRef.current) {
        askLineRef.current = series.createPriceLine({
          price: liveAsk,
          color: askColor,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          ...(mobileQuotes ? { axisLabelColor: '#d93d52', axisLabelTextColor: '#ffffff' } : { axisLabelColor: canvasPalette.liveAskLabel, axisLabelTextColor: chartTheme === 'light' ? canvasPalette.quoteLabelText : '#F3F4F6' }),
          title: 'ASK',
        });
      } else {
        askLineRef.current.applyOptions({
          price: liveAsk,
          color: askColor,
          ...(mobileQuotes ? { axisLabelColor: '#d93d52', axisLabelTextColor: '#ffffff' } : { axisLabelColor: canvasPalette.liveAskLabel, axisLabelTextColor: chartTheme === 'light' ? canvasPalette.quoteLabelText : '#F3F4F6' }),
          title: 'ASK',
        });
      }
    } else if (askLineRef.current) {
      try { series.removePriceLine(askLineRef.current); } catch { /* disposed */ }
      askLineRef.current = null;
    }

    const midpoint = Number.isFinite(liveBid) && Number.isFinite(liveAsk)
      ? (liveBid + liveAsk) / 2
      : null;
    if (mobileQuotes && Number.isFinite(midpoint)) {
      if (!midLineRef.current) {
        midLineRef.current = series.createPriceLine({
          price: midpoint,
          color: '#448cff',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          axisLabelColor: '#2f6fd7',
          axisLabelTextColor: '#ffffff',
          title: 'MID',
        });
      } else {
        midLineRef.current.applyOptions({ price: midpoint });
      }
    } else if (midLineRef.current) {
      try { series.removePriceLine(midLineRef.current); } catch { /* disposed */ }
      midLineRef.current = null;
    }
  }, [askPrice, bidPrice, chartMode, compactContext, showBidAskLines, showMobileQuoteMarkers, symbol, tick?.ask, tick?.bid, tick?.price, timeframe, chartTheme, canvasPalette]);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;

    positionLinesRef.current.forEach(line => {
      try { series.removePriceLine(line); } catch { /* disposed */ }
    });
    positionLinesRef.current = [];

    if (!showPositionPriceLines) return undefined;

    const openPositions = (Array.isArray(positions) ? positions : []).filter(position =>
      String(position?.symbol || '').toUpperCase() === String(symbol || '').toUpperCase()
      && Number.isFinite(Number(position?.entry ?? position?.entryPrice))
    );

    positionLinesRef.current = openPositions.map(position => {
      const isBuy = String(position?.side || '').toUpperCase() === 'BUY';
      const lineColor = isBuy ? '#21d79a' : '#ff5a66';
      const labelColor = isBuy ? '#0aa06f' : '#d94250';

      return series.createPriceLine({
        price: Number(position.entry ?? position.entryPrice),
        color: lineColor,
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: true,
        axisLabelColor: labelColor,
        axisLabelTextColor: '#ffffff',
        title: '',
      });
    });

    return () => {
      positionLinesRef.current.forEach(line => {
        try { series.removePriceLine(line); } catch { /* disposed */ }
      });
      positionLinesRef.current = [];
    };
  }, [positions, symbol, timeframe, chartMode, showPositionPriceLines]);

  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return undefined;

    scaleAnchorLinesRef.current.forEach(line => {
      try { series.removePriceLine(line); } catch { /* disposed */ }
    });
    scaleAnchorLinesRef.current = [];

    const uniquePrices = [...new Set(
      (Array.isArray(priceScaleAnchors) ? priceScaleAnchors : [])
        .map(value => Number(value))
        .filter(value => Number.isFinite(value) && value > 0)
    )];

    scaleAnchorLinesRef.current = uniquePrices.map(price =>
      series.createPriceLine({
        price,
        color: 'rgba(0,0,0,0)',
        lineWidth: 1,
        lineStyle: LineStyle.Solid,
        axisLabelVisible: false,
        title: '',
      })
    );

    return () => {
      scaleAnchorLinesRef.current.forEach(line => {
        try { series.removePriceLine(line); } catch { /* disposed */ }
      });
      scaleAnchorLinesRef.current = [];
    };
  }, [priceScaleAnchors, symbol, timeframe, chartMode]);

  useEffect(() => {
    if (!liveCandle || !seriesRef.current) return;
    const shouldAutoFollow = autoFollowRef.current;
    const lastIndex = barsRef.current.length - 1;
    const previousLast = lastIndex >= 0 ? barsRef.current[lastIndex] : null;
    if (previousLast && liveCandle.time < previousLast.time) return;

    // The series is already normalized and sorted. Only its final candle can
    // change here. Avoid normalizing thousands of historical bars per tick.
    const tail = mergeLiveCandleIntoSeries(previousLast ? [previousLast] : [], liveCandle, 2);
    const mergedBars = barsRef.current.slice(Math.max(0, lastIndex + tail.length - historyProfile.max), -1);
    mergedBars.push(...tail);
    const next = mergedBars[mergedBars.length - 1];
    if (!next) return;

    const dropped = barsRef.current.findIndex(bar => bar.time === mergedBars[0].time);
    const visibleRange = dropped > 0 ? chartRef.current?.timeScale().getVisibleLogicalRange() : null;
    barsRef.current = mergedBars;
    lastBarRef.current = next;
    const rollover = previousLast?.time !== next.time;
    if ((rollover || dropped > 0) && indicatorFrameRef.current != null) {
      window.cancelAnimationFrame(indicatorFrameRef.current);
      indicatorFrameRef.current = null;
    }
    if (dropped > 0) {
      barsByTimeRef.current = new Map(mergedBars.map(bar => [Number(bar.time), bar]));
      seriesRef.current.setData(mergedBars.map(bar => toSeriesPoint(bar, chartMode)));
      // Trim indicator series in the same turn: all panes share logical indexes.
      updateIndicatorData(mergedBars);
      if (visibleRange && !shouldAutoFollow) {
        chartRef.current?.timeScale().setVisibleLogicalRange({
          from: visibleRange.from - dropped, to: visibleRange.to - dropped,
        });
      }
    } else {
      barsByTimeRef.current.set(Number(next.time), next);
      seriesRef.current.update(toSeriesPoint(next, chartMode));
      // Publish a new timestamp and its indicator readouts in one render.
      // Same-candle ticks can still share an animation frame.
      if (rollover) updateIndicatorData(mergedBars);
      else scheduleIndicatorUpdate();
    }
    refreshDisplayBar();
    if (shouldAutoFollow && rollover) chartRef.current?.timeScale().scrollToRealTime();
    mergeLiveBarIntoCache(symbol, timeframe, next, historyLimit, publicAccess);
  }, [refreshDisplayBar, chartMode, historyLimit, historyProfile.max, liveCandle, scheduleIndicatorUpdate, updateIndicatorData, symbol, timeframe, publicAccess]);

  const ohlc = displayBar;
  useEffect(() => {
    if (!auditMobile || !onChartReadout) return;
    onChartReadout(readyKey === chartRequestKey && !error
      ? mobileChartReadout({ symbol, timeframe, bar:displayBar, inspecting:inspectingCandle }) : null);
  }, [auditMobile, onChartReadout, readyKey, chartRequestKey, error, symbol, timeframe, displayBar, inspectingCandle]);
  const format = value => value != null && Number.isFinite(Number(value)) ? Number(value).toFixed(decimals) : '—';
  const candleChange = ohlc && Number.isFinite(Number(ohlc.open)) && Number.isFinite(Number(ohlc.close))
    ? Number(ohlc.close) - Number(ohlc.open)
    : null;
  const candleChangePercent = candleChange != null && Number(ohlc?.open) !== 0
    ? (candleChange / Number(ohlc.open)) * 100
    : null;
  const candleChangeTone = candleChange == null || candleChange === 0
    ? 'text-[#8E99A5]'
    : candleChange > 0
      ? 'text-[#2dd39b]'
      : 'text-[#f05d68]';
  const signed = (value, formatter) => {
    if (!Number.isFinite(Number(value))) return '—';
    const numeric = Number(value);
    return `${numeric > 0 ? '+' : ''}${formatter(numeric)}`;
  };
  const mobileTimeframeLabel = displayTimeframeLabel(timeframe);
  const mobileQuoteLive = Number.isFinite(Number(tick?.bid ?? bidPrice))
    && instrument?.sessionOpen !== false
    && instrument?.isStale !== true;

  const overlayIndicators = visibleIndicators.filter(indicator => isOverlay(indicator.id));
  const paneIndicators = visibleIndicators.filter(indicator => !isOverlay(indicator.id) && !(compactContext && indicator.id === 'volume'));

  const indicatorReadout = indicator => {
    const binding = indicatorReadouts.find(item => item.instanceId === indicator.instanceId);
    if (!binding) return null;
    if (binding.note) return <span className="ml-1 opacity-80">· {binding.note}</span>;
    if (['mfi', 'obv', 'vwap'].includes(indicator.id) && displayBar && !Number.isFinite(displayBar.volume)) return <span className="ml-1">· Volume unavailable</span>;
    return <span className="acg-indicator-values">{binding.readouts.map(line => {
      const value = indicatorValueAt(line.data, displayBar?.time);
      return <span key={line.key} style={{ color: line.style?.color || '#b5c3d5' }} title={line.label}>{Number.isFinite(value) ? value.toFixed(binding.precision) : '—'}</span>;
    })}</span>;
  };

  const stopIndicatorPointer = event => {
    // Keep chart-cell activation, drawing gestures and Lightweight Charts pointer
    // handlers from stealing indicator-toolbar interactions on desktop.
    event.stopPropagation();
  };
  const runIndicatorAction = (event, action) => {
    event.preventDefault();
    event.stopPropagation();
    action();
  };
  const indicatorActions = (indicator, compact = true) => (
    <span
      className="acg-indicator-actions pointer-events-auto relative z-[80] ml-1 inline-flex items-center gap-0.5 rounded bg-black/80 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100"
      onPointerDown={stopIndicatorPointer}
      onMouseDown={stopIndicatorPointer}
      onDoubleClick={stopIndicatorPointer}
    >
      <button
        type="button"
        onClick={event => runIndicatorAction(event, () => onToggleIndicator(indicator.instanceId))}
        className={`grid ${compact ? 'size-5' : 'size-6'} place-items-center rounded text-[#71879a] hover:bg-white/[0.06] hover:text-[#dfe9f0] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#195be1]`}
        title={indicator.visible === false ? 'Show indicator' : 'Hide indicator'}
        aria-label={indicator.visible === false ? 'Show indicator' : 'Hide indicator'}
      >
        {indicator.visible === false ? <EyeOff size={10}/> : <Eye size={10}/>}
      </button>
      <button
        type="button"
        onClick={event => runIndicatorAction(event, () => onOpenIndicatorSettings(indicator.instanceId))}
        className={`grid ${compact ? 'size-5' : 'size-6'} place-items-center rounded text-[#71879a] hover:bg-white/[0.06] hover:text-[#59c8ff] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#195be1]`}
        title="Indicator settings"
        aria-label="Indicator settings"
      >
        <Settings2 size={10}/>
      </button>
      <button
        type="button"
        onClick={event => runIndicatorAction(event, () => onRemoveIndicator(indicator.instanceId))}
        className={`grid ${compact ? 'size-5' : 'size-6'} place-items-center rounded text-[#815f68] hover:bg-[#35151d] hover:text-[#ff7380] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#ff7380]`}
        title="Remove indicator"
        aria-label="Remove indicator"
      >
        <X size={10}/>
      </button>
    </span>
  );

  return <div data-acg-chart-series={chartRequestKey} data-acg-chart-history-ready={readyKey===chartRequestKey&&!error?'true':'false'} data-acg-chart-theme={lightCanvas ? "light" : "dark"}
    className={`relative size-full min-h-0 min-w-0 overflow-hidden ${lightCanvas ? "bg-[#FAFBFC]" : "bg-black"}`}>
    <div ref={hostRef} className="absolute inset-0" />
    {!guestCandles && !publicAccess && <ChartAlertsOverlay key={chartRequestKey} chart={readyKey===chartRequestKey?chartRef.current:null}
      series={readyKey===chartRequestKey?seriesRef.current:null} hostRef={hostRef}
      symbol={symbol} instrument={instrument} theme={lightCanvas?'light':'dark'}/>}
    {mobileReference && (
      <div className="pointer-events-none absolute bottom-8 left-2 z-20 select-none" aria-hidden="true">
        <img
          src="/acg-logo.png"
          alt=""
          draggable="false"
          className="h-5 w-auto select-none opacity-90"
        />
      </div>
    )}
    {readyKey !== chartRequestKey && !error && <ACGStartupLoader canvas />}
    {(!auditMobile || (inspectingCandle && ohlc) || overlayIndicators.length > 0) && <div data-chart-instrument-info={auditMobile ? undefined : 'true'} className={auditMobile
      ? 'acg-mobile-study-label pointer-events-none absolute left-[64px] right-[56px] top-2 z-20 text-[11px] text-[#a1a1aa]'
      : mobileReference
      ? "acg-mobile-chart-info pointer-events-none absolute left-3 top-3 z-20 max-w-[78%] text-[#9ba8b6] [text-shadow:0_1px_2px_#000,0_0_8px_#000]"
       : `pointer-events-none absolute left-2.5 top-2.5 z-[70] max-w-[calc(100%-70px)] px-1 text-[11px] leading-[1.45] ${lightCanvas ? "text-black" : "text-[#8E99A5] [text-shadow:0_1px_2px_#000,0_0_6px_#000]"}`
    }>
      {!auditMobile && (mobileReference ? (
        <>
          <div className="flex items-center gap-1.5 text-[14px] font-extrabold tracking-[-0.015em] text-[#f2f6f9]">
            <span>{symbol}</span>
            <span className="text-[#7f8b98]">·</span>
            <span>{mobileTimeframeLabel}</span>
            <span className="text-[#7f8b98]">·</span>
            <span>ACG</span>
            <span className={`ml-0.5 size-1.5 rounded-full ${mobileQuoteLive ? 'bg-[#24d7b7]' : 'bg-[#697785]'}`} aria-label={mobileQuoteLive ? 'Live quotes' : 'Quotes unavailable'} />
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-2.5 whitespace-nowrap text-[10px] font-semibold text-[#9ba8b6]">
            <span>O <b className="font-bold text-[#c5ced8]">{format(ohlc?.open)}</b></span>
            <span>H <b className="font-bold text-[#c5ced8]">{format(ohlc?.high)}</b></span>
            <span>L <b className="font-bold text-[#c5ced8]">{format(ohlc?.low)}</b></span>
            <span>C <b className="font-bold text-[#c5ced8]">{format(ohlc?.close)}</b></span>
          </div>
          {candleChange != null && (
            <div className={`mt-1 text-[10px] font-bold ${candleChangeTone}`}>
              {signed(candleChange, value => value.toFixed(decimals))}
              {candleChangePercent != null ? ` (${signed(candleChangePercent, value => value.toFixed(2))}%)` : ''}
            </div>
          )}
        </>
      ) : lightCanvas ? (
        <>
          <ChartInstrumentHeader instrument={instrument} symbol={symbol} timeframe={timeframe} sampleOnly={Array.isArray(guestCandles)} localArtwork={publicAccess}
            light compact={compactContext} />
          {!compactContext && <div data-testid="chart-ohlc"
            className="mt-[5px] flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] leading-[15px] tabular-nums">
            {[
              ['O', ohlc?.open], ['H', ohlc?.high],
              ['L', ohlc?.low], ['C', ohlc?.close],
            ].map(([label,value])=>(
              <span key={label} className="inline-flex items-baseline gap-1 whitespace-nowrap">
                <span data-testid={`chart-ohlc-label-${label}`} className="text-[9px] font-medium"
                  style={{ color: canvasPalette.ohlcLabel }}>{label}</span>
                <b data-testid={`chart-ohlc-value-${label}`} className="font-semibold"
                  style={{ color: canvasPalette.instrumentValue }}>{format(value)}</b>
              </span>
            ))}
            {candleChange != null && (
              <span data-testid="chart-ohlc-change" className="whitespace-nowrap font-medium"
                style={{ color: candleChange > 0 ? canvasPalette.candleChangeUp
                  : candleChange < 0 ? canvasPalette.candleChangeDown : canvasPalette.candleChangeFlat }}>
                {signed(candleChange, value => value.toFixed(decimals))}
                {candleChangePercent != null ? ` (${signed(candleChangePercent, value => value.toFixed(2))}%)` : ''}
              </span>
            )}
          </div>}
        </>
      ) : (
        <>
          <ChartInstrumentHeader instrument={instrument} symbol={symbol} timeframe={timeframe} sampleOnly={Array.isArray(guestCandles)} localArtwork={publicAccess}
            compact={compactContext} />
          {!compactContext && <div data-testid="chart-ohlc" className="mt-1 flex flex-wrap gap-x-2 whitespace-nowrap font-medium"
            style={lightCanvas ? {color:canvasPalette.instrumentValue} : undefined}><span>O <b className={lightCanvas ? undefined : "text-[#aab9c8]"} style={lightCanvas ? {color:canvasPalette.instrumentValue} : undefined}>{format(ohlc?.open)}</b></span><span>H <b className={lightCanvas ? undefined : "text-[#aab9c8]"} style={lightCanvas ? {color:canvasPalette.instrumentValue} : undefined}>{format(ohlc?.high)}</b></span><span>L <b className={lightCanvas ? undefined : "text-[#aab9c8]"} style={lightCanvas ? {color:canvasPalette.instrumentValue} : undefined}>{format(ohlc?.low)}</b></span><span>C <b className={lightCanvas ? undefined : "text-[#aab9c8]"} style={lightCanvas ? {color:canvasPalette.instrumentValue} : undefined}>{format(ohlc?.close)}</b></span>{candleChange != null && <span className={`font-semibold ${lightCanvas ? "" : candleChangeTone}`} style={lightCanvas ? {color:canvasPalette.instrumentValue} : undefined}>{signed(candleChange, value => value.toFixed(decimals))}{candleChangePercent != null ? ` (${signed(candleChangePercent, value => value.toFixed(2))}%)` : ''}</span>}</div>}
        </>
      ))}
      {auditMobile && inspectingCandle && ohlc && <div data-mobile-candle-inspection className="rounded-[4px] border border-white/[0.08] bg-[#09090b]/95 p-1.5 tabular-nums">
        <div className="mb-0.5 text-[10px] text-[#96969f]">Selected candle</div>
        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
          {[['O',ohlc.open],['H',ohlc.high],['L',ohlc.low],['C',ohlc.close]].map(([label,value]) => <span key={label}>{label} <b className="font-medium text-[#eeeef0]">{format(value)}</b></span>)}
        </div>
      </div>}
      {!compactContext && overlayIndicators.length > 0 && (
        <div className="mt-1.5 text-[9px] font-medium text-[#7F8A95]">
          <button type="button" className="pointer-events-auto rounded bg-black/75 px-2 py-1 text-[#becbd6] sm:hidden"
            aria-expanded={legendExpanded} aria-label="Toggle indicator legend"
            onPointerDown={stopIndicatorPointer} onClick={() => setLegendExpanded(v => !v)}>
            ƒx {overlayIndicators.length} {legendExpanded ? '−' : '+'}
          </button>
          <div className={`${legendExpanded ? 'flex bg-black/80' : 'hidden'} flex-wrap gap-x-1.5 gap-y-1 sm:flex sm:bg-transparent`}>
          {overlayIndicators.map(indicator => (
            <span key={indicator.instanceId} className="group pointer-events-auto inline-flex h-6 items-center rounded px-1 hover:bg-black/72">
              <span>{indicatorLabel(indicator)}</span>
              {(!mobileReference || STUDY_BY_ID.get(indicator.id)?.placement === 'marks') && indicatorReadout(indicator)}
              {showIndicatorControls && indicatorActions(indicator)}
            </span>
          ))}
          </div>
        </div>
      )}
    </div>}
    {!auditMobile && !desktopEnhanced && !isAtRealtime && !error && (
      <button
        type="button"
        onClick={returnToLive}
        className="absolute bottom-8 right-14 z-30 inline-flex h-8 items-center gap-1.5 rounded-md border border-white/[0.10] bg-[#151719]/95 px-2.5 text-[10px] font-semibold text-[#DCE4EA] shadow-[0_4px_18px_rgba(0,0,0,.45)] backdrop-blur-sm transition hover:border-[#2dd39b]/45 hover:bg-[#1a1d1f] hover:text-white active:scale-[0.98]"
        title="Go to realtime (End)"
        aria-label="Go to realtime"
      >
        <span>Live</span>
        <ArrowRight size={12} strokeWidth={2.2} />
      </button>
    )}
    {paneIndicators.map((indicator, index) => {
      if (compactContext) return null;
      const pane = paneLayout[index + 1];
      if (!pane || pane.height <= 0) return null;
      return (
        <div key={indicator.instanceId} className="group pointer-events-auto absolute left-2.5 z-[70] flex h-6 items-center rounded-md bg-black/72 px-1.5 text-[9px] font-semibold text-[#8fa1b1] shadow-[0_2px_10px_rgba(0,0,0,.28)] backdrop-blur-sm" data-study-pane={indicator.id} style={{ top: Math.max(4, pane.top + 3), maxWidth: 'calc(100% - 78px)', overflow: 'hidden', whiteSpace: 'nowrap' }}>
          <span>{indicator.id === 'volume' ? `${volumeLabel(ohlc)} · ${volumeValue(ohlc)}` : indicatorLabel(indicator)}</span>
          {indicator.id !== 'volume' && pane.width > 330 && indicatorReadout(indicator)}
          {showIndicatorControls && indicatorActions(indicator)}
        </div>
      );
    })}
        {error && <div className="absolute inset-0 z-40 grid place-items-center bg-black/95 px-5 text-center text-[10px] font-medium text-[#718399]">{error}</div>}
  </div>;
}
