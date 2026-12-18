import assert from 'node:assert/strict';
import test from 'node:test';
import { drawingLogicalToX, drawingTimeToLogical, logicalToDrawingTime } from '../src/utils/drawingCoordinates.js';
import { fibonacciPrice, moveRiskHandle, riskDrawingGeometry } from '../src/utils/drawingTools.js';
import { riskPositionReadout } from '../src/utils/riskPositionReadout.js';
import { normalizeDrawing } from '../src/utils/drawingStore.js';

test('off-grid drawings interpolate on coarser intervals and in future space', () => {
  const scale = { logicalToCoordinate: i => Number.isInteger(i) ? 80 + 20 * i : 0 };
  for (const [tf, step] of Object.entries({ '1m':60, '5m':300, '15m':900, '30m':1800, '1h':3600, '4h':14400, '1d':86400, '1w':604800 })) {
    const bars = [{time:1000}, {time:1000 + step}];
    for (const index of [-0.5, 0, 0.25, 1, 1.5]) {
      const time = logicalToDrawingTime(index, bars, tf);
      assert.equal(time, 1000 + index * step);
      assert.equal(drawingLogicalToX(scale, drawingTimeToLogical(time, bars, tf)), 80 + index * 20);
    }
    assert.equal(logicalToDrawingTime(null, bars, tf), null);
    assert.equal(drawingTimeToLogical(null, bars, tf), null);
  }
});

test('Fibonacci retraces both swing directions without relabeling stored manual levels', () => {
  for (const [start, end] of [[100,200],[200,100]]) {
    const old = normalizeDrawing({type:'fibonacci', id:'fib', a:{time:1,price:start}, b:{time:2,price:end}});
    assert.equal(fibonacciPrice(old,0), start);
    for (const d of [{...old,fibFromEnd:true},{...old,createdBy:'ai',aiKind:'FIBONACCI'}]) {
      assert.equal(fibonacciPrice(d,0), end);
      assert.equal(fibonacciPrice(d,1), start);
      assert.equal(fibonacciPrice(d,.618), end + (start - end) * .618);
      assert.equal(fibonacciPrice({...d,fibFromEnd:false},0), start);
    }
  }
});

test('position handles share an edge and clamp at entry on both sides', () => {
  for (const type of ['long-position','short-position']) {
    const a = {time:100,price:200};
    const d = {type,a,...riskDrawingGeometry(type,a,{time:200,price:195},.25)};
    const sign = type === 'long-position' ? 1 : -1;
    const tp = moveRiskHandle(d,'riskTarget',{time:300,price:200 - sign * 20},.25);
    assert.equal(tp.riskTarget.price, 200 + sign * .25);
    assert.equal(tp.b.time, tp.riskTarget.time);
    assert.equal(tp.b.price,d.b.price);
    const sl = moveRiskHandle(d,'b',{time:400,price:200 + sign * 40},.25);
    assert.equal(sl.b.price, 200 - sign * .25);
    assert.equal(sl.b.time,sl.riskTarget.time);
    assert.equal(sl.riskTarget.price,d.riskTarget.price);
    const shifted = moveRiskHandle(d,'a',{time:50,price:205},.25);
    assert.equal(shifted.riskTarget.price,d.riskTarget.price+5);
    assert.equal(shifted.b.price,d.b.price+5);
    assert.equal(d.b.time,200);
  }
});

test('forex distances keep instrument precision even on a single tick', () => {
  const presentation = riskPositionReadout({type:'long-position',a:{price:1.12345},b:{price:1.12344},riskTarget:{price:1.12365}},null,5);
  assert.match(presentation.stopText,/0\.00001/);
  assert.match(presentation.targetText,/0\.00020/);
  assert.equal(presentation.stopPercentText,'<0.01%');
});
