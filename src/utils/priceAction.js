// Marks use candle timestamps. A break line can point back to its swing, but
// its event time is always the confirming close. Zones begin at confirmation.
function swingAt(bars, i, span, sign) {
  const pivot = i - span;
  if (pivot < span) return null;
  const key = sign > 0 ? 'high' : 'low';
  const level = bars[pivot][key];
  for (let j = pivot - span; j <= i; j++) {
    if (bars[j].synthetic) return null;
    const diff = (bars[j][key] - level) * sign;
    if (diff > 0 || (j > pivot && diff === 0)) return null;
  }
  return { index: pivot, level, broken: false, swept: false };
}

function structureMarks(id, bars, s, tick) {
  const marks = [], active = [], swings = new Map();
  const last = bars.at(-1).time;
  const count = bars.length - (bars.at(-1).complete === false ? 1 : 0);
  const zone = (i, sign, lower, upper) => {
    const item = { from: bars[i].time, to: last, lower, upper, sign, label: id === 'fvg' ? 'FVG' : 'OB' };
    active.push(item);
    marks.push(item);
    // Keep calculation cost bounded even on long, one-directional histories.
    if (active.length > s.limit) active.shift();
  };
  let trend = 0, rangeStart;
  for (let i = 0; i < count; i++) {
    const b = bars[i];
    if (b.synthetic) continue;
    for (let j = active.length - 1; j >= 0; j--) {
      const z = active[j], up = z.sign > 0;
      const filled = id === 'fvg' ? (up ? b.low <= z.lower : b.high >= z.upper)
        : (up ? b.close < z.lower : b.close > z.upper);
      if (filled) {
        z.to = b.time;
        z.retired = true;
        active.splice(j, 1);
      }
    }
    if (id === 'fvg') {
      if (i < 2 || bars[i - 1].synthetic || bars[i - 2].synthetic) continue;
      const first = bars[i - 2], min = tick * (s.minTicks - 1e-7);
      if (b.low - first.high >= min) zone(i, 1, first.high, b.low);
      if (first.low - b.high >= min) zone(i, -1, b.high, first.low);
      continue;
    }
    for (const sign of [1, -1]) {
      const current = swings.get(sign);
      const pivot = swingAt(bars, i, s.swing, sign);
      if (pivot) {
        if (id === 'equal' && current && Math.abs(current.level - pivot.level) <= tick * (s.ticks + 1e-7)) {
          marks.push({ from: bars[current.index].time, to: b.time, upper: current.level, sign: -sign, label: sign > 0 ? 'EQH' : 'EQL' });
        }
        swings.set(sign, pivot);
        rangeStart = b.time;
      }
      if (!current || current.broken) continue;
      const { level, index } = current;
      const close = sign * (b.close - level);
      const beyond = sign * ((sign > 0 ? b.high : b.low) - level) > 0;
      if (beyond && close < 0 && !current.swept && id === 'sweeps') {
        marks.push({ from: bars[index].time, to: b.time, upper: level, sign: -sign, label: sign > 0 ? 'BSL sweep' : 'SSL sweep' });
        current.swept = true;
      }
      if (close <= 0) continue;
      current.broken = true;
      if (id === 'structure') {
        marks.push({ from: bars[index].time, to: b.time, upper: level, sign, label: trend === -sign ? 'CHoCH' : 'BOS' });
        trend = sign;
      }
      if (id === 'orderblock') {
        for (let j = i - 1; j >= Math.max(index, i - s.lookback); j--) {
          const candle = bars[j];
          if (!candle.synthetic && sign * (candle.close - candle.open) < 0) {
            zone(i, sign, candle.low, candle.high);
            break;
          }
        }
      }
    }
  }
  if (id === 'premium') {
    const high = swings.get(1), low = swings.get(-1);
    if (!high || !low || high.level <= low.level || high.broken || low.broken) return [];
    const mid = (high.level + low.level) / 2;
    return [
      { from: rangeStart, to: last, upper: high.level, lower: mid, sign: -1, label: 'Premium' },
      { from: rangeStart, to: last, upper: mid, lower: low.level, sign: 1, label: 'Discount' },
      { from: rangeStart, to: last, upper: mid, sign: 0, label: 'EQ' },
    ];
  }
  if (id === 'fvg' || id === 'orderblock') return s.history === 'all' ? marks.slice(-s.limit) : active;
  return marks.slice(-s.limit);
}

function periodMarks(id, bars, anchor) {
  const week = anchor === 'week', duration = week ? 604800 : 86400;
  const floor = time => Math.floor((time + (week ? 259200 : 0)) / duration) * duration - (week ? 259200 : 0);
  const groups = [];
  for (const b of bars) {
    const start = floor(b.time);
    let g = groups.at(-1);
    if (g?.start !== start) {
      g = { start, from: b.time, open: b.open, high: b.high, low: b.low };
      groups.push(g);
    }
    g.high = Math.max(g.high, b.high);
    g.low = Math.min(g.low, b.low);
    g.close = b.close;
    g.to = b.time;
  }
  const marks = [];
  for (let i = Math.max(1, groups.length - 8); i < groups.length; i++) {
    const { from, to, open } = groups[i], prev = groups[i - 1];
    if (i === 1 && prev.start !== prev.from) continue; // History started inside that period.
    const add = (label, upper, sign) => marks.push({ from, to, upper, label, sign });
    if (id === 'previous') {
      add(week ? 'PWH' : 'PDH', prev.high, -1);
      add(week ? 'PWL' : 'PDL', prev.low, 1);
      add(week ? 'WO' : 'DO', open, 0);
    } else {
      const p = (prev.high + prev.low + prev.close) / 3, range = prev.high - prev.low;
      add('R2', p + range, -1);
      add('R1', 2 * p - prev.low, -1);
      add('P', p, 0);
      add('S1', 2 * p - prev.high, 1);
      add('S2', p - range, 1);
    }
  }
  return marks;
}

const markets = { ny: ['America/New_York', 570], london: ['Europe/London', 480], asia: ['Asia/Tokyo', 540] };
const windows = [['asia', 1200, 1440, 'Asia'], ['london', 120, 300, 'London'], ['ny', 420, 600, 'New York'], ['close', 600, 720, 'London close']];
const clocks = new Map();
const localClocks = new WeakMap();
function minutes(bar, zone) {
  const { time } = bar;
  const cached = localClocks.get(bar);
  if (cached?.time === time && cached.zone === zone) return cached.value;
  if (!clocks.has(zone)) clocks.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
  const [h, m] = clocks.get(zone).format(time * 1000).split(':');
  const value = Number(h) * 60 + Number(m);
  localClocks.set(bar, { time, zone, value });
  return value;
}

function intraday(id, bars, s, step) {
  const [zone, open] = markets[s.market] || markets.ny;
  const marks = [];
  let range, window;
  for (const b of bars) {
    const m = minutes(b, zone);
    if (id === 'killzones') {
      const hit = windows.find(([key, start, end]) => (s.window === 'all' || key === s.window) && m >= start && m < end);
      if (!hit) { window = null; continue; }
      if (!window || window.label !== hit[3] || b.time - window.to > step) {
        window = { from: b.time, label: hit[3], session: true, sign: 1 };
        marks.push(window);
      }
      window.to = b.time;
      continue;
    }
    if (m === open && b.time % 60 === 0) range = { start: b.time, high: b.high, low: b.low, next: b.time };
    if (!range) continue;
    const end = range.start + s.minutes * 60;
    if (b.time < end) {
      if (b.time !== range.next || b.synthetic) { range = null; continue; }
      range.high = Math.max(range.high, b.high);
      range.low = Math.min(range.low, b.low);
      range.next += step;
    } else if (range.next === end && b.time - range.start < 86400 && m >= open) {
      if (!range.lines) {
        range.lines = [{ label: 'ORH', upper: range.high, sign: -1 }, { label: 'ORL', upper: range.low, sign: 1 }];
        for (const line of range.lines) { line.from = b.time; marks.push(line); }
      }
      for (const line of range.lines) line.to = b.time;
    } else range = null;
  }
  return marks.slice(-24);
}

export function priceAction(id, bars, settings, { tickSize, timeframe }) {
  const step = { S1: 1, S5: 5, S15: 15, S30: 30, M1: 60, M5: 300, M15: 900, M30: 1800, H1: 3600, H4: 14400, D1: 86400, W1: 604800 }[timeframe] || bars[1]?.time - bars[0].time || 60;
  let marks = [], note = '';
  if (id === 'pivots' || id === 'previous') {
    if (step > (settings.anchor === 'week' ? 604800 : 86400)) note = 'Use a shorter timeframe';
    else marks = periodMarks(id, bars, settings.anchor);
    if (!note && !marks.length) note = 'Load a complete prior period';
  } else if (id === 'orb' || id === 'killzones') {
    if (id === 'orb' && (settings.minutes * 60 % step || (markets[settings.market]?.[1] * 60) % step)) note = 'Use an aligned interval (try 1m)';
    else if (step > 3600) note = 'Use 1h or shorter';
    else marks = intraday(id, bars, settings, step);
    if (!note && !marks.length) note = id === 'orb' ? 'Waiting for a full range' : 'Outside loaded sessions';
  } else {
    marks = structureMarks(id, bars, settings, tickSize > 0 ? tickSize : 1e-8);
    if (!marks.length) note = 'No confirmed setup';
  }
  const needsPeriod = (id === 'pivots' || id === 'previous') && !marks.length && step <= (settings.anchor === 'week' ? 604800 : 86400);
  return { kind: 'overlay', lines: [], marks, note, needsPeriod };
}
