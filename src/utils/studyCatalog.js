// The same field definitions drive editor limits, saved settings and calculations.
const stroke = (color, width = 2, lineStyle = 'solid') => ({ color, width, lineStyle });
const blue = stroke('#54c8ff'), amber = stroke('#f0c35c'), violet = stroke('#b38cff');
const green = stroke('#35d79d'), red = stroke('#ff6673');
const paired = { style: green, signalStyle: red };
const bands = { style: stroke('#72b8f5', 1), midStyle: stroke('#f0c35c', 1, 'dotted') };
const guides = { upperGuide: 80, lowerGuide: 20 };
const length = ['period', 'Length', 2, 200];
const factor = ['multiplier', 'ATR multiplier', 0.1, 10, 0.1];
const swing = ['swing', 'Bars on each side', 1, 25];
const count = ['limit', 'Recent events', 1, 60];
const zones = ['limit', 'Recent zones', 1, 30];
const structure = { swing: 3, limit: 12, ...paired };
const zone = { limit: 8, history: 'active', style: stroke('#35d79d', 1), signalStyle: stroke('#ff6673', 1) };
const levels = { style: stroke('#35d79d', 1, 'dashed'), signalStyle: stroke('#ff6673', 1, 'dashed'), midStyle: stroke('#e6c070', 1, 'dotted') };
const ict = 'ICT / SMC', day = 'Day trading';

function study(id, name, category, placement, title, description, defaults, fields = [], aliases = '') {
  return { id, name, category, placement, title, description, fields, aliases, favorite: false,
    defaults: { timeframeVisibility: 'all', ...defaults } };
}

export const STUDIES = [
  study('supertrend', 'Supertrend', 'Trend', 'overlay', 'Supertrend', 'An ATR trailing level that changes color on a trend reversal.',
    { period: 10, multiplier: 3, ...paired }, [length, factor]),
  study('ribbon', 'EMA Ribbon', 'Trend', 'overlay', 'EMA Ribbon', 'Three independently styled EMAs for fast, medium and slow trends.',
    { fast: 9, medium: 21, slow: 50, source: 'close', style: blue, midStyle: amber, signalStyle: violet },
    [['fast', 'Fast length', 1, 498], ['medium', 'Middle length', 2, 499], ['slow', 'Slow length', 3, 500]]),
  study('hma', 'HMA', 'Trend', 'overlay', 'Hull Moving Average', 'Combines weighted averages to reduce smoothing lag.',
    { period: 21, source: 'close', style: violet }, [length]),
  study('wma', 'WMA', 'Trend', 'overlay', 'Weighted Moving Average', 'Weights the newest prices most heavily in a fixed window.',
    { period: 20, source: 'close', style: amber }, [['period', 'Length', 1, 500]]),
  study('keltner', 'KC', 'Volatility', 'overlay', 'Keltner Channels', 'EMA with upper and lower bands based on Wilder ATR.',
    { period: 20, atrPeriod: 10, multiplier: 2, source: 'close', ...bands }, [length, ['atrPeriod', 'ATR length', 2, 200], factor]),
  study('donchian', 'DC', 'Volatility', 'overlay', 'Donchian Channels', 'Highest high, lowest low and midpoint over the selected bars.',
    { period: 20, ...bands }, [length]),
  study('adx', 'ADX / DMI', 'Trend', 'oscillator', 'Directional Movement Index', 'Wilder ADX measures strength. +DI and −DI show direction.',
    { period: 14, smoothing: 14, style: amber, midStyle: green, signalStyle: red }, [['period', 'DI length', 2, 200], ['smoothing', 'ADX smoothing', 2, 200]], 'average directional index dmi'),
  study('stochrsi', 'Stoch RSI', 'Momentum', 'oscillator', 'Stochastic RSI', 'Smoothed %K and %D over the recent RSI range.',
    { period: 14, kPeriod: 14, smoothK: 3, dPeriod: 3, source: 'close', ...guides, style: blue, signalStyle: amber },
    [['period', 'RSI length', 2, 200], ['kPeriod', 'Stochastic length', 2, 200], ['smoothK', '%K smoothing', 1, 50], ['dPeriod', '%D smoothing', 1, 50]]),
  study('cci', 'CCI', 'Momentum', 'oscillator', 'Commodity Channel Index', 'Price deviation from its mean, scaled by mean absolute deviation.',
    { period: 20, source: 'hlc3', style: blue }, [length]),
  study('roc', 'ROC', 'Momentum', 'oscillator', 'Rate of Change', 'Percentage change from the selected number of bars ago.',
    { period: 9, source: 'close', style: amber }, [['period', 'Length', 1, 500]]),
  study('obv', 'OBV', 'Volume', 'oscillator', 'On Balance Volume', 'Adds volume on rising closes and subtracts it on falling closes. Starts at zero.',
    { style: blue }),
  study('mfi', 'MFI', 'Volume', 'oscillator', 'Money Flow Index', 'Compares positive and negative typical price flow using feed volume.',
    { period: 14, ...guides, style: violet }, [length]),
  study('previous', 'Prev H/L', day, 'marks', 'Previous High & Low', 'Previous complete day or week high and low with the current open. UTC boundaries.',
    { anchor: 'day', ...levels }, [], 'pdh pdl pwh pwl daily weekly levels'),
  study('pivots', 'Pivots', day, 'marks', 'Traditional Pivot Points', 'Pivot, R1, R2, S1 and S2 from the last complete UTC day or week.',
    { anchor: 'day', ...levels }, [], 'classic support resistance'),
  study('orb', 'ORB', day, 'marks', 'Opening Range', 'Locks the high and low after the opening window. Requires aligned, continuous intraday bars.',
    { minutes: 15, market: 'ny', style: levels.style, signalStyle: levels.signalStyle }, [['minutes', 'Range minutes', 1, 120]], 'opening range breakout london new york'),
  study('structure', 'BOS / CHoCH', ict, 'marks', 'Market Structure', 'A close beyond a confirmed swing marks BOS. An opposing break marks CHoCH.',
    structure, [swing, count], 'break of structure change of character mss market structure shift'),
  study('fvg', 'FVG', ict, 'marks', 'Fair Value Gaps', 'Three candles with non-overlapping outer wicks. A full wick fill retires the gap.',
    { ...zone, minTicks: 1 }, [['minTicks', 'Minimum gap in ticks', 1, 1000], zones], 'imbalance inefficiency'),
  study('orderblock', 'OB', ict, 'marks', 'Order Blocks', 'Last opposite candle before a swing break. Zones start at confirmation and end on a close through the far edge.',
    { ...zone, swing: 3, lookback: 12, style: stroke('#54c8ff', 1, 'dashed'), signalStyle: stroke('#f0ad5c', 1, 'dashed') }, [swing, ['lookback', 'Search bars', 1, 60], zones], 'supply demand bullish bearish'),
  study('sweeps', 'Sweeps', ict, 'marks', 'Liquidity Sweeps', 'First wick beyond a confirmed swing that closes back inside the level.',
    structure, [swing, count], 'bsl ssl buy side sell side stop hunt grab'),
  study('equal', 'EQH / EQL', ict, 'marks', 'Equal Highs & Lows', 'Consecutive confirmed swing highs or lows within the selected tick distance.',
    { ...structure, ticks: 3 }, [swing, ['ticks', 'Tolerance in ticks', 0, 1000], count], 'liquidity double top bottom'),
  study('premium', 'Premium / Discount', ict, 'marks', 'Premium & Discount', 'Upper and lower halves of the latest confirmed swing range, split at equilibrium.',
    { swing: 5, ...levels }, [swing], 'equilibrium dealing range midpoint'),
  study('killzones', 'Kill Zones', ict, 'marks', 'ICT Kill Zones', 'New York time, with daylight saving. Asia 20–00, London 02–05, New York 07–10, London close 10–12.',
    { window: 'all', style: stroke('#7e99ff', 1, 'dotted') }, [], 'sessions killzones asia london new york'),
];

export const STUDY_BY_ID = new Map(STUDIES.map(item => [item.id, item]));
export function isOverlay(id) {
  return ['ema', 'sma', 'vwap', 'bollinger'].includes(id) || ['overlay', 'marks'].includes(STUDY_BY_ID.get(id)?.placement);
}
