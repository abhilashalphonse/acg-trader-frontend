import { resolveAuthoritativeSessionOpen } from './marketExecutionAvailability.js';

// Compare two server-authored timestamps. Client receipt order alone is not
// sufficient: an in-flight REST response can be older than a WS update.
export function latestSymbolStatus({ realtimeStatus = null, gateway = null, gatewayStatus = null } = {}) {
  const realtimeAt = Number(realtimeStatus?.timestamp);
  const snapshotAt = Number(gatewayStatus?.timestamp);
  const usePolled = Boolean(gateway)
    && Number.isFinite(realtimeAt) && realtimeAt > 0
    && Number.isFinite(snapshotAt) && snapshotAt > realtimeAt;
  const realtime = usePolled ? null : realtimeStatus;
  return {
    realtime,
    usePolled,
    state: String((usePolled ? gateway?.state : realtime?.state) || gateway?.state || '').toUpperCase(),
  };
}

function quoteAgeMs(quote, nowMs) {
  const received = Number(quote?.receivedAtMs);
  if (!Number.isFinite(received) || received <= 0) return Infinity;
  const provider = Number(quote?.providerTimestampMs);
  const effective = Number.isFinite(provider) && provider > 0 ? Math.min(received, provider) : received;
  return Math.max(0, nowMs - effective);
}

export function shouldRecoverSelectedQuote({
  quote = null, realtimeStatus = null, gateway = null,
  gatewayStatus = null, instrument = null, nowMs = Date.now(),
} = {}) {
  const latest = latestSymbolStatus({ realtimeStatus, gateway, gatewayStatus });
  // Session timing is backend-authoritative; never request recovery outside
  // a session merely because the display retains an old price.
  const sessionOpen = resolveAuthoritativeSessionOpen({
    realtimeStatus: latest.realtime, gateway, quote, instrument,
  });
  if (!sessionOpen) return false;
  if (!quote) return true;
  if (quote.isStale === true || quote.sessionOpen === false) return true;
  const bid = Number(quote.bid);
  const ask = Number(quote.ask);
  if (!(Number.isFinite(bid) && bid > 0 && Number.isFinite(ask) && ask >= bid)) return true;

  // Match the server's receipt/provider event time rule. Never turn an old
  // provider event into a fresh execution quote based on local receipt time.
  const maximumAgeMs = Number(gateway?.maxQuoteAgeMs);
  if (Number.isFinite(maximumAgeMs) && maximumAgeMs > 0
      && quoteAgeMs(quote, nowMs) > maximumAgeMs) return true;

  return ['WAITING', 'STALE', 'DISCONNECTED', 'ERROR', 'DISABLED',
    'UNAVAILABLE', 'SUBSCRIPTION_ERROR'].includes(latest.state);
}
