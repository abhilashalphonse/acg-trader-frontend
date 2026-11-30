import { useEffect, useMemo, useRef, useState } from 'react';
import { marketApi } from '../api/market.js';
import { useTraderAuth } from './useTraderAuth.js';
import { useTradingStore } from './useTradingStore.js';
import { resolveAuthoritativeSessionOpen } from '../utils/marketExecutionAvailability.js';

function formatPrice(value, digits) {
  if (value === null || value === undefined || value === '' || value === '—') return '—';
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toFixed(digits) : '—';
}

function direction(next, previous) {
  const a = Number(next);
  const b = Number(previous);
  return !Number.isFinite(a) || !Number.isFinite(b) || a === b ? 'flat' : a > b ? 'up' : 'down';
}

function normalizeActiveTick(value) {
  if (!value) return null;
  const rawSeconds = Number(value.time ?? value.timestamp);
  const rawMilliseconds = Number(value.timeMs ?? value.receivedAtMs ?? value.providerTimestampMs);
  const time = Number.isFinite(rawSeconds)
    ? Math.floor(rawSeconds)
    : Number.isFinite(rawMilliseconds)
      ? Math.floor(rawMilliseconds / 1000)
      : null;
  return {
    ...value,
    price: Number(value.price ?? value.last ?? value.mid),
    bid: value.bid == null ? null : Number(value.bid),
    ask: value.ask == null ? null : Number(value.ask),
    time,
    timestamp: time,
  };
}

function gatewayStateFor(status, symbol) {
  const rows = Array.isArray(status?.symbols) ? status.symbols : [];
  return rows.find(item => String(item?.symbol || '').toUpperCase() === symbol) || null;
}

export function useMarketData(instruments, activeSymbol, requestedSymbols = null) {
  const { authenticated, accessToken } = useTraderAuth();
  const { market, connection, subscribeMarket, ingestQuotes } = useTradingStore();
  const [error, setError] = useState(null);
  const [directions, setDirections] = useState({});
  const [gatewayStatus, setGatewayStatus] = useState(null);
  const previousQuotesRef = useRef({});
  const activeRefreshRef = useRef({ symbol: null, at: 0 });
  const quoteSubscriptionCleanupsRef = useRef(new Map());

  const universeSymbols = useMemo(() => [...new Set((instruments || []).map(item => item.symbol).filter(Boolean))], [instruments]);
  const symbols = useMemo(() => {
    if (!Array.isArray(requestedSymbols)) return universeSymbols;
    const allowed = new Set(universeSymbols);
    return [...new Set([...requestedSymbols, activeSymbol].filter(Boolean))]
      .map(symbol => String(symbol).toUpperCase())
      .filter(symbol => allowed.has(symbol));
  }, [activeSymbol, requestedSymbols, universeSymbols]);
  const subscribedSet = useMemo(() => new Set(symbols), [symbols]);

  useEffect(() => {
    let disposed = false;
    let controller = new AbortController();
    let timer = null;
    const refresh = async () => {
      try {
        const response = await marketApi.status(controller.signal);
        if (!disposed && !controller.signal.aborted) {
          setGatewayStatus(response);
          setError(null);
        }
      } catch (nextError) {
        if (!disposed && !controller.signal.aborted) setError(nextError);
      } finally {
        if (!disposed) timer = window.setTimeout(() => {
          controller = new AbortController();
          void refresh();
        }, connection.status === 'ready' ? 15000 : 3000);
      }
    };
    void refresh();
    return () => {
      disposed = true;
      controller.abort();
      if (timer) window.clearTimeout(timer);
    };
  }, [connection.status]);

  useEffect(() => {
    const cleanups = quoteSubscriptionCleanupsRef.current;
    const desired = authenticated ? new Set(symbols) : new Set();

    for (const [symbol, cleanup] of [...cleanups.entries()]) {
      if (desired.has(symbol)) continue;
      cleanup?.();
      cleanups.delete(symbol);
    }

    if (!authenticated) return;
    for (const symbol of desired) {
      if (cleanups.has(symbol)) continue;
      cleanups.set(symbol, subscribeMarket({ quotes: [symbol] }));
    }
  }, [authenticated, subscribeMarket, symbols]);

  useEffect(() => {
    if (!authenticated || !activeSymbol) return undefined;
    return subscribeMarket({ ticks: [activeSymbol] });
  }, [activeSymbol, authenticated, subscribeMarket]);

  useEffect(() => () => {
    for (const cleanup of quoteSubscriptionCleanupsRef.current.values()) cleanup?.();
    quoteSubscriptionCleanupsRef.current.clear();
  }, []);

  useEffect(() => {
    if (!symbols.length) return undefined;
    let disposed = false;
    let controller = new AbortController();
    let timer = null;
    const shouldPoll = !authenticated || connection.status !== 'ready';
    const refresh = async () => {
      try {
        const response = await marketApi.quotes(symbols, controller.signal);
        if (!disposed && !controller.signal.aborted) {
          ingestQuotes(response?.quotes || []);
          setError(null);
        }
      } catch (nextError) {
        if (!disposed && !controller.signal.aborted) setError(nextError);
      } finally {
        if (!disposed && shouldPoll) timer = window.setTimeout(() => {
          controller = new AbortController();
          void refresh();
        }, 2000);
      }
    };
    void refresh();
    return () => {
      disposed = true;
      controller.abort();
      if (timer) window.clearTimeout(timer);
    };
  }, [authenticated, connection.status, ingestQuotes, symbols]);

  useEffect(() => {
    if (!activeSymbol || !accessToken) return undefined;
    const activeInstrument = (instruments || []).find(item => item.symbol === activeSymbol);
    if (activeInstrument?.sessionOpen === false) return undefined;
    const gateway = gatewayStateFor(gatewayStatus, activeSymbol);
    const state = String(gateway?.state || '').toUpperCase();
    if (!['REFRESHING', 'STALE', 'UNAVAILABLE'].includes(state)) return undefined;

    const now = Date.now();
    const previous = activeRefreshRef.current;
    if (previous.symbol === activeSymbol && now - previous.at < 2500) return undefined;
    activeRefreshRef.current = { symbol: activeSymbol, at: now };

    const controller = new AbortController();
    void marketApi.refreshQuote(activeSymbol, accessToken, controller.signal)
      .then(response => {
        if (!controller.signal.aborted && response?.quote) {
          ingestQuotes([response.quote]);
          setError(null);
        }
      })
      .catch(nextError => {
        if (!controller.signal.aborted) setError(nextError);
      });

    return () => controller.abort();
  }, [accessToken, activeSymbol, gatewayStatus, ingestQuotes, instruments]);

  useEffect(() => {
    const updates = {};
    let changed = false;
    for (const symbol of symbols) {
      const quote = subscribedSet.has(symbol) ? market.quotesBySymbol[symbol] : null;
      if (!quote || previousQuotesRef.current[symbol] === quote) continue;
      const previous = previousQuotesRef.current[symbol];
      updates[symbol] = {
        direction: direction(quote.last ?? quote.price ?? quote.mid, previous?.last ?? previous?.price ?? previous?.mid),
        bidDirection: direction(quote.bid, previous?.bid),
        askDirection: direction(quote.ask, previous?.ask),
      };
      previousQuotesRef.current[symbol] = quote;
      changed = true;
    }
    if (changed) setDirections(current => ({ ...current, ...updates }));
  }, [market.quotesBySymbol, symbols]);

  const markets = useMemo(() => (instruments || []).map(instrument => {
    const symbol = instrument.symbol;
    const quote = subscribedSet.has(symbol) ? market.quotesBySymbol[symbol] : null;
    // Last known valid values are for display only; execution still reads quote.
    const displayQuote = market.displayQuotesBySymbol?.[symbol] || null;
    const digits = Number.isFinite(Number(instrument.digits)) ? Number(instrument.digits) : 5;
    const itemDirections = directions[symbol] || { direction: 'flat', bidDirection: 'flat', askDirection: 'flat' };
    const gateway = gatewayStateFor(gatewayStatus, symbol);
    const realtimeStatus = market.symbolStatusBySymbol?.[symbol] || null;
    const realtimeState = String(realtimeStatus?.state || '').toUpperCase();
    const polledState = String(gateway?.state || '').toUpperCase();
    const effectiveState = realtimeState || polledState;
    const unavailableStates = ['ERROR', 'SUBSCRIPTION_ERROR', 'DISABLED', 'UNAVAILABLE'];
    const marketDataAvailable = realtimeState
      ? !unavailableStates.includes(realtimeState)
      : gateway?.marketDataAvailable !== false && !unavailableStates.includes(polledState);
    // Session state is backend-authoritative. Realtime status wins over the
    // polled snapshot and quote payload; catalog state is compatibility-only.
    const sessionOpen = resolveAuthoritativeSessionOpen({ realtimeStatus, gateway, quote, instrument });
    const rawStale = quote ? Boolean(quote.isStale) : Boolean(gateway?.isStale ?? true);
    const quoteBelongsToOpenSession = quote ? quote.sessionOpen !== false : false;
    // Exchange session state wins over provider freshness/connection state.
    // When a session has just reopened, keep execution in WAITING until the
    // backend delivers the first quote that belongs to the new open session.
    const isStale = sessionOpen
      ? (marketDataAvailable ? rawStale : Boolean(quote?.isStale ?? true))
      : false;
    const marketState = !sessionOpen
      ? 'CLOSED'
      : !marketDataAvailable
        ? (effectiveState || 'UNAVAILABLE')
        : quote && !quoteBelongsToOpenSession
          ? 'WAITING'
          : (effectiveState || (quote ? (isStale ? 'STALE' : 'LIVE') : 'WAITING'));
    return {
      ...instrument,
      bid: formatPrice(quote?.bid, digits),
      ask: formatPrice(quote?.ask, digits),
      last: formatPrice(quote?.last ?? quote?.price ?? quote?.mid, digits),
      displayBid: displayQuote?.bid ?? null,
      displayAsk: displayQuote?.ask ?? null,
      displayLast: displayQuote?.last ?? null,
      displayQuoteReceivedAtMs: displayQuote?.receivedAtMs ?? null,
      spreadProfile: instrument.spreadProfile || instrument.spread || null,
      spread: Number.isFinite(Number(quote?.spread)) ? Number(quote.spread) : null,
      spreadPoints: Number.isFinite(Number(quote?.spreadPoints)) ? Number(quote.spreadPoints) : null,
      providerSpreadPoints: Number.isFinite(Number(quote?.providerSpreadPoints)) ? Number(quote.providerSpreadPoints) : null,
      pricingModel: quote?.pricingModel || null,
      spreadSource: quote?.spreadSource || null,
      volatilityMultiplier: Number.isFinite(Number(quote?.volatilityMultiplier)) ? Number(quote.volatilityMultiplier) : 1,
      sessionMultiplier: Number.isFinite(Number(quote?.sessionMultiplier)) ? Number(quote.sessionMultiplier) : 1,
      timestamp: quote?.providerTimestampMs ?? quote?.receivedAtMs ?? quote?.timeMs ?? null,
      // Currency conversion must use backend receive-time (not provider trade time).
      receivedAtMs: quote?.receivedAtMs ?? null,
      dayVolume: quote?.dayVolume ?? null,
      isStale,
      live: marketDataAvailable && sessionOpen && quoteBelongsToOpenSession && Boolean(quote) && !isStale && !['DISCONNECTED', 'UNAVAILABLE', 'SUBSCRIPTION_ERROR'].includes(marketState),
      marketState,
      marketDataAvailable,
      marketDataError: realtimeStatus?.message || gateway?.subscriptionError || null,
      sessionOpen,
      subscribed: subscribedSet.has(symbol),
      // Number(null) === 0. Preserve missing daily quote fields as null.
      previousClose: quote?.previousClose != null && quote.previousClose !== '' && Number.isFinite(Number(quote.previousClose)) ? Number(quote.previousClose) : null,
      change: quote?.change != null && quote.change !== '' && Number.isFinite(Number(quote.change)) ? Number(quote.change) : null,
      changePercent: quote?.changePercent != null && quote.changePercent !== '' && Number.isFinite(Number(quote.changePercent)) ? Number(quote.changePercent) : null,
      ...itemDirections,
    };
  }), [directions, gatewayStatus, instruments, market.quotesBySymbol, market.displayQuotesBySymbol, market.symbolStatusBySymbol, subscribedSet]);

  const activeQuote = activeSymbol ? market.quotesBySymbol[activeSymbol] : null;
  const activeStreamTick = activeSymbol ? market.ticksBySymbol[activeSymbol] : null;
  const freshnessMs = value => {
    const candidates = [value?.receivedAtMs, value?.timeMs, value?.providerTimestampMs];
    for (const candidate of candidates) {
      const number = Number(candidate);
      if (Number.isFinite(number) && number > 0) return number;
    }
    const seconds = Number(value?.time ?? value?.timestamp);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
  };
  const activeRaw = !activeStreamTick
    ? activeQuote
    : !activeQuote
      ? activeStreamTick
      : freshnessMs(activeQuote) > freshnessMs(activeStreamTick)
        ? activeQuote
        : activeStreamTick;
  const activeTick = normalizeActiveTick(activeRaw);
  const activeMarket = markets.find(item => item.symbol === activeSymbol) || null;
  const status = gatewayStatus?.state || market.status?.state || (authenticated ? connection.status : (error ? 'ERROR' : 'PUBLIC'));

  return {
    markets,
    activeTick,
    activeMarket,
    connected: connection.status === 'ready',
    status,
    gatewayStatus,
    error: connection.error || error,
    source: 'acg-trader-backend',
    subscribedSymbols: symbols,
  };
}
