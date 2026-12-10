// Recovery is deliberately restricted to explicit pre-execution server rejections:
// QUOTE_STALE and, only when a caller verifies a fresh conversion quote,
// ACCOUNT_CURRENCY_CONVERSION_UNAVAILABLE. Transport ambiguity NEVER retries.
export function isExecutableProviderQuote(quote, maxQuoteAgeMs, nowMs = Date.now(), expectedProvider = 'twelve-data') {
  const bid = Number(quote?.bid);
  const ask = Number(quote?.ask);
  const received = Number(quote?.receivedAtMs);
  const maxAge = Number(maxQuoteAgeMs);
  const ageMs = nowMs - received;
  const source = String(quote?.source || '');
  const eventTime = Number(quote?.providerTimestampMs);
  const eventAge = nowMs - eventTime;
  const sourceOk = expectedProvider === 'mt5'
    ? source === 'mt5' && Number.isFinite(eventTime) && eventTime > 0
      && eventAge >= -5000 && eventAge < maxAge - Math.min(250, maxAge * 0.1)
    : expectedProvider === 'twelve-data' && /twelve-data/i.test(source);
  // Quote liveness is independent of whether the market session is open.
  // Execution permissions remain authoritative in the backend.
  return quote?.isStale !== true
    && sourceOk
    && Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid
    && Number.isFinite(received) && received > 0
    && Number.isFinite(maxAge) && maxAge > 0
    // The backend enforces maxQuoteAgeMs; use a small scheduling headroom.
    && ageMs >= -10000 && ageMs < maxAge - Math.min(250, maxAge * 0.1);
}

export async function waitForExecutableProviderQuote({
  getQuote, symbol, maxQuoteAgeMs, timeoutMs = 60000,
  refreshQuote = null, expectedProvider = 'twelve-data',
  now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
}) {
  const deadline = now() + timeoutMs;
  let lastRefreshAt = -Infinity;
  while (now() < deadline) {
    const candidate = await getQuote(symbol);
    if (isExecutableProviderQuote(candidate, maxQuoteAgeMs, now(), expectedProvider)) return candidate;
    // Use the existing authenticated recovery path for an unselected symbol.
    // Never accept the refresh response as proof: re-read the backend quote store.
    if (typeof refreshQuote === 'function' && now() < deadline && now() - lastRefreshAt >= 10000) {
      lastRefreshAt = now();
      await refreshQuote(symbol, Math.min(8000, deadline - now()));
      if (now() < deadline) {
        const recovered = await getQuote(symbol);
        if (isExecutableProviderQuote(recovered, maxQuoteAgeMs, now(), expectedProvider)) return recovered;
      }
    }
    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(1500, remaining));
  }
  throw new Error('BLOCKED: executable real-provider quote did not recover for ' + symbol);
}

export async function withStaleQuoteRecovery({
  send, waitForQuote, waitForFxQuote = null, assertNoMutation, label,
  timeoutMs = 60000, now = Date.now,
}) {
  const deadline = now() + timeoutMs;
  let staleRejections = 0;
  let fxRejections = 0;
  while (true) {
    // A transport timeout/exception is ambiguous: propagate it, NEVER resubmit.
    const result = await send();
    if (result.status === 200 || result.status === 201) {
      return { ...result, staleRejections, fxRejections };
    }
    const code = result.value?.error?.code || 'UNKNOWN';
    const isStale = result.status === 503 && code === 'QUOTE_STALE';
    const isUnavailableFx = result.status === 409
      && code === 'ACCOUNT_CURRENCY_CONVERSION_UNAVAILABLE'
      && typeof waitForFxQuote === 'function';
    if (!isStale && !isUnavailableFx) {
      throw new Error(label + ' unexpected HTTP ' + result.status + ' (' + code + ')');
    }
    // This result is an explicit backend rejection, not a timeout or unknown
    // transport outcome. Require ZERO persisted orders for the exact stable
    // clientOrderId before allowing another attempt.
    await assertNoMutation();
    if (now() >= deadline || (isUnavailableFx && fxRejections >= 4)) {
      throw new Error('BLOCKED: ' + code + ' recovery deadline exceeded for ' + label);
    }
    if (isStale) {
      await waitForQuote(deadline - now());
      staleRejections += 1;
    } else {
      // Never broaden the backend's 5-second FX freshness policy. The
      // caller must observe a real provider quote that meets that tighter
      // budget before retrying this identical payload and idempotency key.
      await waitForFxQuote(deadline - now());
      fxRejections += 1;
    }
  }
}
