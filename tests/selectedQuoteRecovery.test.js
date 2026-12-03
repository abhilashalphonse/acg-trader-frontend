import test from 'node:test';
import assert from 'node:assert/strict';
import { latestSymbolStatus, shouldRecoverSelectedQuote } from '../src/utils/selectedQuoteRecovery.js';

const quote = (overrides = {}) => ({
  symbol: 'EURUSD', bid: 1.08122, ask: 1.08124,
  receivedAtMs: 100_000, providerTimestampMs: 100_000,
  sessionOpen: true, isStale: false, ...overrides,
});
const gateway = (overrides = {}) => ({
  symbol: 'EURUSD', state: 'LIVE', sessionOpen: true,
  maxQuoteAgeMs: 30_000, marketDataAvailable: true, ...overrides,
});
const instrument = { symbol: 'EURUSD', sessionOpen: true };

test('newer backend snapshot supersedes older WS STALE status after recovery', () => {
  const realtimeStatus = { state: 'STALE', sessionOpen: true, timestamp: 110_000 };
  const polled = gateway();
  const status = latestSymbolStatus({
    realtimeStatus, gateway: polled, gatewayStatus: { timestamp: 115_000 },
  });
  assert.equal(status.usePolled, true);
  assert.equal(status.state, 'LIVE');
  assert.equal(shouldRecoverSelectedQuote({
    quote: quote(), realtimeStatus, gateway: polled,
    gatewayStatus: { timestamp: 115_000 }, instrument, nowMs: 120_000,
  }), false);
});

test('newer realtime status cannot be overwritten by an older REST snapshot', () => {
  const realtimeStatus = { state: 'STALE', sessionOpen: true, timestamp: 120_000 };
  const status = latestSymbolStatus({
    realtimeStatus, gateway: gateway(), gatewayStatus: { timestamp: 115_000 },
  });
  assert.equal(status.usePolled, false);
  assert.equal(status.state, 'STALE');
  assert.equal(shouldRecoverSelectedQuote({
    quote: quote(), realtimeStatus, gateway: gateway(),
    gatewayStatus: { timestamp: 115_000 }, instrument, nowMs: 120_000,
  }), true);
});

test('fresh open-session quote stays valid for its instrument-specific backend age budget', () => {
  assert.equal(shouldRecoverSelectedQuote({
    quote: quote(), gateway: gateway(), instrument, nowMs: 125_000,
  }), false);
  assert.equal(shouldRecoverSelectedQuote({
    quote: quote(), gateway: gateway(), instrument, nowMs: 130_001,
  }), true);
});

test('late provider events are not freshened by a new transport receipt', () => {
  assert.equal(shouldRecoverSelectedQuote({
    quote: quote({ receivedAtMs: 119_000, providerTimestampMs: 80_000 }),
    gateway: gateway(), instrument, nowMs: 120_000,
  }), true);
});

test('missing, stale, invalid, or disconnected selected quote triggers recovery only while open', () => {
  for (const q of [null, quote({ isStale: true }), quote({ ask: 1.08000 })]) {
    assert.equal(shouldRecoverSelectedQuote({
      quote: q, gateway: gateway(), instrument, nowMs: 120_000,
    }), true);
  }
  assert.equal(shouldRecoverSelectedQuote({
    quote: quote(), gateway: gateway({ state: 'DISCONNECTED' }), instrument, nowMs: 110_000,
  }), true);
  assert.equal(shouldRecoverSelectedQuote({
    quote: quote({ isStale: true }), gateway: gateway({ sessionOpen: false }),
    instrument, nowMs: 120_000,
  }), false);
  assert.equal(shouldRecoverSelectedQuote({
    quote: quote({ isStale: true }), realtimeStatus: { state: 'LIVE', sessionOpen: false, timestamp: 120_000 },
    gateway: gateway(), gatewayStatus: { timestamp: 110_000 }, instrument, nowMs: 120_000,
  }), false);
});
