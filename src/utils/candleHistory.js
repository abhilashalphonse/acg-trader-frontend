import { normalizeCandleSeries } from './candleNormalization.js';
import { isOlderCandle } from './candleRevision.js';

export function prependHistoricalCandles(existing = [], older = [], maxBars = 10_000) {
  const current = normalizeCandleSeries(existing);
  const boundedMax = Math.max(1, Number(maxBars) || 1);
  // Existing/live data comes last so it wins on a boundary overlap.
  const merged = normalizeCandleSeries([...(older || []), ...current]);
  const bounded = merged.length > boundedMax ? merged.slice(-boundedMax) : merged;
  return {
    bars: bounded,
    added: Math.max(0, bounded.length - current.length),
  };
}

export function reconcileLatestCandles(existing = [], latest = [], maxBars = 10_000) {
  const boundedMax = Math.max(1, Number(maxBars) || 1);
  const current = normalizeCandleSeries(existing);
  const authoritative = normalizeCandleSeries(latest);
  if (!authoritative.length) return current.slice(-boundedMax);

  // A successful REST refresh is an authoritative *set*, not just a source of
  // updates. Missing bars inside its time range were intentionally excluded by
  // the backend (for example a corrected holiday session). A union would
  // reintroduce deleted/invalid weekend candles indefinitely.
  const boundary = authoritative[0].time;
  const previousByTime = new Map(current.map(bar => [bar.time, bar]));
  const older = current.filter(bar => bar.time < boundary);
  const recovered = authoritative.map(bar => {
    const previous = previousByTime.get(bar.time);
    // A truly newer live websocket revision can arrive after the REST
    // snapshot; preserve it only at timestamps still present in REST.
    return previous && isOlderCandle(bar, previous) ? previous : bar;
  });
  const result = normalizeCandleSeries([...older, ...recovered]);
  return result.length > boundedMax ? result.slice(-boundedMax) : result;
}


export function isRealtimeLogicalRange(range, lastIndex, rightOffset = 0, tolerance = 1.25) {
  const rightEdge = Number(range?.to);
  const latestIndex = Number(lastIndex);
  const expectedOffset = Number(rightOffset);
  const safeTolerance = Math.max(0, Number(tolerance) || 0);

  if (!Number.isFinite(rightEdge) || !Number.isFinite(latestIndex) || latestIndex < 0) return true;

  const expectedRightEdge = latestIndex + (Number.isFinite(expectedOffset) ? expectedOffset : 0);
  return Math.abs(rightEdge - expectedRightEdge) <= safeTolerance;
}
