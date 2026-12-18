// Skip warmup rather than letting nulls become zero in a nested window.
function windowed(values, n, compute) {
  let run = 0;
  return values.map((value, i) => {
    run = Number.isFinite(value) ? run + 1 : 0;
    return run >= n ? compute(i - n + 1, i) : null;
  });
}

function weighted(values, n) {
  return windowed(values, n, (start, end) => {
    let sum = 0;
    for (let j = start; j <= end; j++) sum += values[j] * (j - start + 1);
    return sum * 2 / (n * (n + 1));
  });
}

function average(values, n) {
  return windowed(values, n, (start, end) => {
    let sum = 0;
    for (let j = start; j <= end; j++) sum += values[j];
    return sum / n;
  });
}

function wilder(values, n) {
  let count = 0, sum = 0, previous = 0;
  return values.map(value => {
    if (value == null) return null;
    if (count < n) {
      sum += value;
      if (++count < n) return null;
      previous = sum / n;
    } else previous += (value - previous) / n;
    return previous;
  });
}

function directional(bars, n, smoothing) {
  const pos = [null], neg = [null], ranges = [null];
  for (let i = 1; i < bars.length; i++) {
    const { high, low } = bars[i], prev = bars[i - 1];
    const up = high - prev.high, down = prev.low - low;
    pos.push(up > down && up > 0 ? up : 0);
    neg.push(down > up && down > 0 ? down : 0);
    ranges.push(Math.max(high, prev.close) - Math.min(low, prev.close));
  }
  const tr = wilder(ranges, n);
  const di = values => wilder(values, n).map((v, i) => v == null ? null : tr[i] ? 100 * v / tr[i] : 0);
  const plus = di(pos), minus = di(neg);
  const dx = plus.map((p, i) => p == null ? null : p + minus[i] ? 100 * Math.abs(p - minus[i]) / (p + minus[i]) : 0);
  return { plus, minus, adx: wilder(dx, smoothing) };
}

function supertrend(bars, atr, settings) {
  let upper, lower, rising = false;
  const points = [];
  bars.forEach(({ high, low, close, time }, i) => {
    if (atr[i] == null) return;
    const spread = settings.multiplier * atr[i], center = (high + low) / 2;
    const prev = bars[i - 1]?.close;
    if (upper == null || center + spread < upper || prev > upper) upper = center + spread;
    if (lower == null || center - spread > lower || prev < lower) lower = center - spread;
    const wasRising = rising;
    if (points.length) rising = rising ? close >= lower : close > upper;
    // A turn starts a new segment. Do not draw a vertical connector across price.
    if (rising !== wasRising) points.at(-1).color = 'transparent';
    points.push({ time, value: rising ? lower : upper, color: (rising ? settings.style : settings.signalStyle).color });
  });
  return points;
}

function moneyFlow(bars, n) {
  const prices = bars.map(b => (b.high + b.low + b.close) / 3);
  const flows = bars.map((b, i) => i && Number.isFinite(b.volume) && b.volume >= 0
    ? Math.sign(prices[i] - prices[i - 1]) * prices[i] * b.volume : null);
  return windowed(flows, n, (start, end) => {
    let positive = 0, negative = 0;
    for (let j = start; j <= end; j++) {
      positive += Math.max(0, flows[j]);
      negative += Math.max(0, -flows[j]);
    }
    return positive + negative ? 100 * positive / (positive + negative) : 50;
  });
}

export function technicalStudy(id, bars, s, source, { emaValues, atrValues, rsiValues, linePoints }) {
  const n = s.period;
  const line = (key, values, style = s.style) => ({ key, label: key, data: linePoints(bars, values), style });
  const overlay = (...lines) => ({ kind: 'overlay', lines });
  const pane = (lines, guides = []) => ({ kind: 'oscillator', lines, guides });
  const bounded = lines => ({ ...pane(lines, [s.lowerGuide, s.upperGuide]), min: 0, max: 100 });
  switch (id) {
    case 'wma':
      return overlay(line('WMA', weighted(source, n)));
    case 'hma': {
      const full = weighted(source, n), half = weighted(source, Math.floor(n / 2));
      const raw = full.map((v, i) => v == null ? null : 2 * half[i] - v);
      return overlay(line('HMA', weighted(raw, Math.round(Math.sqrt(n)))));
    }
    case 'ribbon':
      return overlay(line('Fast', emaValues(source, s.fast)), line('Middle', emaValues(source, s.medium), s.midStyle), line('Slow', emaValues(source, s.slow), s.signalStyle));
    case 'supertrend':
      return overlay({ key: 'st', label: 'Supertrend', style: s.style, data: supertrend(bars, atrValues(bars, n), s) });
    case 'donchian':
    case 'keltner': {
      let high, low, middle;
      if (id === 'donchian') {
        high = windowed(source, n, (a, b) => Math.max(...bars.slice(a, b + 1).map(bar => bar.high)));
        low = windowed(source, n, (a, b) => Math.min(...bars.slice(a, b + 1).map(bar => bar.low)));
        middle = high.map((v, i) => v == null ? null : (v + low[i]) / 2);
      } else {
        const atr = atrValues(bars, s.atrPeriod);
        middle = emaValues(source, n);
        const band = sign => middle.map((v, i) => v == null || atr[i] == null ? null : v + sign * atr[i] * s.multiplier);
        high = band(1);
        low = band(-1);
      }
      return overlay(line('Upper', high), line('Basis', middle, s.midStyle), line('Lower', low));
    }
    case 'adx': {
      const { plus, minus, adx } = directional(bars, n, s.smoothing);
      return pane([line('ADX', adx), line('+DI', plus, s.midStyle), line('-DI', minus, s.signalStyle)], [25]);
    }
    case 'stochrsi': {
      const rsi = rsiValues(source, n);
      const raw = windowed(rsi, s.kPeriod, (a, b) => {
        const values = rsi.slice(a, b + 1), lo = Math.min(...values), hi = Math.max(...values);
        return hi === lo ? 50 : 100 * (rsi[b] - lo) / (hi - lo);
      });
      const k = average(raw, s.smoothK);
      return bounded([line('%K', k), line('%D', average(k, s.dPeriod), s.signalStyle)]);
    }
    case 'roc':
      return pane([line('ROC', source.map((v, i) => i < n || !source[i - n] ? null : 100 * (v / source[i - n] - 1)))], [0]);
    case 'cci': {
      const means = average(source, n);
      return pane([line('CCI', windowed(source, n, (a, b) => {
        let deviation = 0;
        for (let i = a; i <= b; i++) deviation += Math.abs(source[i] - means[b]);
        return deviation ? (source[b] - means[b]) * n / (0.015 * deviation) : 0;
      }))], [-100, 100]);
    }
    case 'mfi':
      return bounded([line('MFI', moneyFlow(bars, n))]);
    case 'obv': {
      let total = 0;
      return pane([line('OBV', bars.map((b, i) => {
        if (!Number.isFinite(b.volume) || b.volume < 0) return null;
        if (i) total += Math.sign(b.close - bars[i - 1].close) * b.volume;
        return total;
      }))]);
    }
    default: return null;
  }
}
