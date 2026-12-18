import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateIndicatorData, createIndicator, INDICATOR_LIBRARY, requiredIndicatorHistory } from '../src/utils/indicators.js';
import { searchIndicators, settingsForSave, validateIndicatorSettings } from '../src/utils/chartToolSettings.js';
import { STUDIES, isOverlay } from '../src/utils/studyCatalog.js';

const bar = (close, i) => ({ time: i + 1, high: close + 1, low: close - 1, open: close, close, volume: 10, complete: true });
const run = (id, bars, settings = {}, context = {}) => calculateIndicatorData(createIndicator(id, settings), bars, { tickSize: 0.01, ...context });
const points = (id, bars, settings) => run(id, bars, settings).lines[0].data.map(p => p.value);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, [a, b].join(' != '));
const up = [1, 2, 3, 4, 5, 6].map(bar);

test('every study has distinct metadata, valid inputs and correctly assigned panes', () => {
  assert.equal(new Set(INDICATOR_LIBRARY.map(x => x.id)).size, 31);
  const bars = Array.from({ length: 330 }, (_, i) => bar(100 + Math.sin(i / 3), i));
  for (const { id, defaults, fields } of STUDIES) {
    assert.equal(validateIndicatorSettings(id, defaults), '', id);
    for (const [k, , min, max] of fields) {
      for (const invalid of ['', min - 1, max + 1, Infinity]) assert.ok(validateIndicatorSettings(id, { ...defaults, [k]: invalid }), id);
      assert.equal(settingsForSave({ [k]: String(min) })[k], min);
    }
    const result = run(id, bars);
    assert.equal(result.kind === 'overlay', isOverlay(id), id);
    for (const line of result.lines) {
      assert.ok(line.data.length, id);
      assert.ok(line.data.every((p, i) => Number.isFinite(p.value) && (!i || p.time > line.data[i - 1].time)), id);
    }
  }
  assert.ok(validateIndicatorSettings('ribbon', { fast: 10, medium: 8, slow: 50 }));
  for (const [query, id] of [['choch', 'structure'], ['smc fvg', 'fvg'], ['pdh', 'previous'], ['dmi', 'adx'], ['killzones', 'killzones']]) {
    assert.ok(searchIndicators(INDICATOR_LIBRARY, query, 'All').some(x => x.id === id));
  }
  assert.equal(requiredIndicatorHistory([createIndicator('previous')], 'M1'), 1000);
  assert.equal(requiredIndicatorHistory([createIndicator('previous'), createIndicator('vwap')], 'H1'), 160);
});

test('keyboard search prioritizes exact abbreviations and names over partial matches', () => {
  for (const [query, id] of [['BB', 'bollinger'], ['ob', 'orderblock'], ['Volume', 'volume'], [' RSI ', 'rsi'], ['ema', 'ema']]) {
    assert.equal(searchIndicators(INDICATOR_LIBRARY, query, 'All')[0]?.id, id, query);
  }
});

test('moving average windows, EMA ribbon and channels match hand calculations', () => {
  near(points('wma', up, { period: 3 })[0], 14 / 6);
  near(points('hma', up, { period: 4 })[0], 5);
  assert.deepEqual(run('ribbon', up, { fast: 2, medium: 3, slow: 4 }).lines.map(l => l.data[0].value), [1.5, 2, 2.5]);
  assert.deepEqual(run('donchian', up, { period: 3 }).lines.map(l => l.data[0].value), [4, 2, 0]);
  assert.deepEqual(run('keltner', up, { period: 3, atrPeriod: 2 }).lines.map(l => l.data[0].value), [6, 2, -2]);
});

test('Supertrend changes direction across its trailing stop without drawing a connector', () => {
  const values = run('supertrend', up, { period: 2, multiplier: 1 }).lines[0].data;
  assert.deepEqual(values.map(v => v.value), [4, 4, 4, 3, 4]);
  assert.equal(values[2].color, 'transparent');
  assert.notEqual(values[0].color, values[3].color);
});

test('oscillators wait for their own windows and handle flat ranges', () => {
  const [adx, plus, minus] = run('adx', up, { period: 2, smoothing: 2 }).lines;
  assert.deepEqual(adx.data[0], { time: 4, value: 100 });
  assert.equal(plus.data[0].value, 50);
  assert.equal(minus.data[0].value, 0);
  near(points('cci', up, { period: 3 })[0], 100);
  near(points('roc', up, { period: 2 })[0], 200);
  const [k, d] = run('stochrsi', up, { period: 2, kPeriod: 2, smoothK: 2, dPeriod: 2 }).lines;
  assert.deepEqual(k.data[0], { time: 5, value: 50 });
  assert.deepEqual(d.data[0], { time: 6, value: 50 });
  assert.equal(points('cci', [1, 1, 1].map(bar), { period: 3 })[0], 0);
});

test('VWAP distinguishes missing MT5 volume from zero and recovers at a session boundary', () => {
  const bars = [10, 11, 12, 13, 14].map(bar);
  bars[1].volume = 0;
  bars[2].volume = null;
  const partial = run('vwap', bars.slice(0, 2));
  assert.equal(partial.needsPeriod, true);
  assert.deepEqual(partial.lines[0].data.map(p => p.value), [10, 10]);
  assert.equal(run('vwap', bars).note, 'Volume unavailable');
  bars[4].time = 86400;
  const next = run('vwap', bars);
  assert.deepEqual(next.lines[0].data.map(p => p.value), [10, 10, 14]);
  assert.equal(next.needsPeriod, false);
  assert.equal(next.note, '');
});

test('OBV and money flow use the supplied volume and skip missing data', () => {
  const bars = [5, 6, 4, 4].map(bar);
  assert.deepEqual(points('obv', bars), [0, 10, 0, 0]);
  near(points('mfi', bars, { period: 2 })[0], 60);
  bars[2].volume = null;
  assert.deepEqual(points('mfi', bars, { period: 2 }), []);
  assert.deepEqual(points('obv', bars.map(b => ({ ...b, volume: null }))), []);
});

test('FVG respects tick minimum, closed candle confirmation and full fill retirement', () => {
  const bars = [10, 12, 14].map(bar);
  const gap = b => run('fvg', b).marks;
  assert.equal(gap([...bars.slice(0, 2), { ...bars[2], complete: false }]).length, 0);
  assert.equal(gap([{ ...bars[0], synthetic: true }, ...bars.slice(1)]).length, 0);
  assert.equal(run('fvg', bars, { minTicks: 201 }).marks.length, 0);
  assert.deepEqual(gap(bars)[0], { from: 3, to: 3, lower: 11, upper: 13, sign: 1, label: 'FVG' });
  assert.equal(gap([...bars, bar(13, 3)]).length, 1);
  bars.push(bar(12, 3));
  assert.equal(gap(bars).length, 0);
  assert.equal(run('fvg', bars, { history: 'all' }).marks[0].to, 4);
  assert.equal(gap([14, 12, 10].map(bar))[0].sign, -1);
});

test('swing breaks require a close, fire once, then identify reversal and invalidate the block', () => {
  const bars = [10, 14, 11, 13, 16, 17, 9].map(bar);
  bars[2].open = 12;
  const marks = (id, b) => run(id, b, { swing: 1 }).marks;
  assert.equal(marks('structure', [...bars.slice(0, 4), { ...bars[4], complete: false }]).length, 0);
  assert.deepEqual(marks('structure', bars).map(m => [m.label, m.to]), [['BOS', 5], ['CHoCH', 7]]);
  assert.equal(marks('orderblock', bars.slice(0, 6))[0].from, 5);
  assert.equal(marks('orderblock', bars).length, 0);
  const range = marks('premium', bars.slice(0, 4));
  assert.equal(range[2].upper, 12.5);
  assert.deepEqual(marks('premium', bars.slice(0, 5)), []);
});

test('wick rejection and equal levels are separate events with right-side confirmation', () => {
  const b = [10, 14, 11, 14, 12].map(bar);
  b[3].high += 0.02;
  assert.equal(run('sweeps', b, { swing: 1 }).marks[0].label, 'BSL sweep');
  assert.equal(run('equal', b.slice(0, 4), { swing: 1 }).marks.length, 0);
  assert.equal(run('equal', b, { swing: 1, ticks: 1 }).marks.length, 0);
  assert.equal(run('equal', b, { swing: 1, ticks: 2 }).marks[0].label, 'EQH');
});

test('UTC period levels ignore the current candle and a truncated first period', () => {
  const b = [10, 14, 12, 20].map((p, i) => ({ ...bar(p, i), time: 86400 + [0, 28800, 57600, 86400][i] }));
  assert.deepEqual(run('previous', b).marks.map(m => m.upper), [15, 9, 20]);
  assert.deepEqual(run('pivots', b).marks.map(m => m.upper), [18, 15, 12, 9, 6]);
  assert.equal(run('pivots', b.slice(1)).marks.length, 0);
  assert.equal(run('pivots', b, {}, { timeframe: 'W1' }).marks.length, 0);
});

test('opening range follows New York DST, locks after the window and rejects missing bars', () => {
  for (const start of ['2026-07-07T13:30:00Z', '2026-12-18T14:30:00Z']) {
    const b = [10, 11, 9, 20].map((p, i) => ({ ...bar(p, i), time: Date.parse(start) / 1000 + i * 300 }));
    const range = bars => run('orb', bars, {}, { timeframe: '5m' }).marks;
    assert.deepEqual(range(b).map(m => m.upper), [12, 8]);
    assert.deepEqual(range(b.slice(0, 3)), []);
    assert.deepEqual(range([b[0], b[2], b[3]]), []);
    assert.equal(run('killzones', b, { window: 'ny' }).marks[0].label, 'New York');
    assert.equal(run('killzones', b, { window: 'london' }).marks.length, 0);
  }
});
