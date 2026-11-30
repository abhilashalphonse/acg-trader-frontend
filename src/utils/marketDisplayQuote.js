// Display-only in-memory last-valid quote cache. Never use these values for order
// execution, risk valuation, margin checks or any price-sensitive commands.
function positive(value) {
  if (value === null || value === undefined || value === '' || value === '—') return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

export function displayQuoteBook(quote) {
  const bid = positive(quote?.bid);
  const ask = positive(quote?.ask);
  return bid !== null && ask !== null && ask >= bid ? { bid, ask } : null;
}

function sourceTimestampMs(quote) {
  for (const value of [quote?.receivedAtMs, quote?.timeMs, quote?.providerTimestampMs]) {
    const number = positive(value);
    if (number !== null) return number;
  }
  const seconds = positive(quote?.time ?? quote?.timestamp);
  return seconds === null ? null : seconds * 1000;
}

export function rememberDisplayQuote(previous = {}, quote) {
  const symbol = String(quote?.symbol || '').trim().toUpperCase();
  if (!symbol) return previous;
  const book = displayQuoteBook(quote);
  // Reject an explicitly invalid bid/ask pair, including its associated last.
  // Last-only market updates can still be cached for stocks and indices.
  const hasBid = quote?.bid !== null && quote?.bid !== undefined && quote?.bid !== '';
  const hasAsk = quote?.ask !== null && quote?.ask !== undefined && quote?.ask !== '';
  if (hasBid && hasAsk && !book) return previous;
  const last = positive(quote?.last ?? quote?.price ?? quote?.mid);
  if (!book && last === null) return previous;

  const prior = previous[symbol] || null;
  const receivedAtMs = sourceTimestampMs(quote);
  // Never regress the displayed quote when an older network response arrives late.
  if (prior?.receivedAtMs != null && receivedAtMs != null && receivedAtMs < prior.receivedAtMs) {
    return previous;
  }
  const next = {
    bid: book ? book.bid : prior?.bid ?? null,
    ask: book ? book.ask : prior?.ask ?? null,
    last: last ?? prior?.last ?? null,
    receivedAtMs: receivedAtMs ?? prior?.receivedAtMs ?? null,
  };
  if (prior && Object.keys(next).every(key => prior[key] === next[key])) return previous;
  return { ...previous, [symbol]: next };
}

export function rememberDisplayQuotes(previous = {}, quotes = []) {
  return (Array.isArray(quotes) ? quotes : []).reduce(rememberDisplayQuote, previous);
}

export function displayValue(value) {
  return positive(value);
}
