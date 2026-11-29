// Recovery is deliberately restricted to an explicit, server-rejected QUOTE_STALE.
// Timeouts, unknown responses and other HTTP failures must never cause a second trade.
export function isExecutableProviderQuote(quote, maxQuoteAgeMs, nowMs = Date.now()) {
  const bid = Number(quote?.bid);
  const ask = Number(quote?.ask);
  const received = Number(quote?.receivedAtMs);
  const maxAge = Number(maxQuoteAgeMs);
  const ageMs = nowMs - received;
  // Quote liveness is independent of whether the market session is open.
  // Execution permissions remain authoritative in the backend.
  return quote?.isStale !== true
    && /twelve-data/i.test(String(quote?.source || ''))
    && Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask >= bid
    && Number.isFinite(received) && received > 0
    && Number.isFinite(maxAge) && maxAge > 0
    // The backend enforces maxQuoteAgeMs; use a small scheduling headroom.
    && ageMs >= -10000 && ageMs < maxAge - Math.min(250, maxAge * 0.1);
}

export async function waitForExecutableProviderQuote({
  getQuote, symbol, maxQuoteAgeMs, timeoutMs = 60000,
  now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
}) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    const candidate = await getQuote(symbol);
    if (isExecutableProviderQuote(candidate, maxQuoteAgeMs, now())) return candidate;
    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(1500, remaining));
  }
  throw new Error('BLOCKED: executable real-provider quote did not recover for ' + symbol);
}

export async function withStaleQuoteRecovery({
  send, waitForQuote, assertNoMutation, label,
  timeoutMs = 60000, now = Date.now,
}) {
  const deadline = now() + timeoutMs;
  let staleRejections = 0;
  while (true) {
    // A transport timeout/exception is ambiguous: propagate it, NEVER resubmit.
    const result = await send();
    if (result.status === 200 || result.status === 201) {
      return { ...result, staleRejections };
    }
    const code = result.value?.error?.code || 'UNKNOWN';
    if (result.status !== 503 || code !== 'QUOTE_STALE') {
      throw new Error(label + ' unexpected HTTP ' + result.status + ' (' + code + ')');
    }
    // An explicit stale rejection from the audited backend is before mutation.
    // Verify the authoritative trade history before retrying the same payload/key.
    await assertNoMutation();
    if (now() >= deadline) {
      throw new Error('BLOCKED: QUOTE_STALE recovery deadline exceeded for ' + label);
    }
    await waitForQuote(deadline - now());
    staleRejections += 1;
  }
}
