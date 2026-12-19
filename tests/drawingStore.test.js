import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cloneDrawings,
  commitDrawings,
  commitLiveDrawingTransaction,
  deleteChartDrawings,
  getDrawingSnapshot,
  patchDrawing,
  redoDrawings,
  removeDrawing,
  replaceDrawingsLive,
  undoDrawings,
  visibleDrawingOnTimeframe,
} from '../src/utils/drawingStore.js';

function line(id, price = 1) {
  return {
    id,
    type: 'hline',
    a: { time: 100, price },
    b: { time: 100, price },
    timeframeVisibility: 'all',
  };
}

test('drawing store is canonical for every consumer of the same symbol', () => {
  const symbol = 'STORE_SYNC_TEST';
  commitDrawings(symbol, [line('a')]);
  const first = getDrawingSnapshot(symbol);
  const second = getDrawingSnapshot(symbol);
  assert.equal(first, second);
  assert.deepEqual(first.present.map(item => item.id), ['a']);

  commitDrawings(symbol, current => [...current, line('b', 2)]);
  assert.deepEqual(getDrawingSnapshot(symbol).present.map(item => item.id), ['a', 'b']);

  removeDrawing(symbol, 'a');
  assert.deepEqual(getDrawingSnapshot(symbol).present.map(item => item.id), ['b']);
});

test('symbol-level undo and redo operate on the shared drawing history', () => {
  const symbol = 'STORE_HISTORY_TEST';
  commitDrawings(symbol, [line('first')]);
  commitDrawings(symbol, current => [...current, line('second')]);

  assert.equal(undoDrawings(symbol), true);
  assert.deepEqual(getDrawingSnapshot(symbol).present.map(item => item.id), ['first']);

  assert.equal(redoDrawings(symbol), true);
  assert.deepEqual(getDrawingSnapshot(symbol).present.map(item => item.id), ['first', 'second']);
});

test('drawing timeframe visibility respects scalar and array rules', () => {
  const base = line('visibility');
  assert.equal(visibleDrawingOnTimeframe({ ...base, timeframeVisibility: 'M5' }, 'M1'), false);
  assert.equal(visibleDrawingOnTimeframe({ ...base, timeframeVisibility: 'M5' }, 'M5'), true);
  assert.equal(visibleDrawingOnTimeframe({ ...base, timeframeVisibility: ['M1', 'H1'] }, 'M5'), false);
  assert.equal(visibleDrawingOnTimeframe({ ...base, timeframeVisibility: ['M1', 'H1'] }, 'H1'), true);
  assert.equal(visibleDrawingOnTimeframe({ ...base, hidden: true }, 'M1'), false);
  assert.equal(visibleDrawingOnTimeframe({ ...base, timeframeVisibility: '5m' }, 'M5'), true);
  assert.equal(visibleDrawingOnTimeframe({ ...base, timeframeVisibility: ['1m', '1H'] }, 'H1'), true);
});

test('delete removes only visible unlocked drawings in one undoable step', () => {
  const symbol = 'DELETE_VISIBLE';
  const all = [line('a'), line('b'), { ...line('locked'), locked: true },
    { ...line('other-frame'), timeframeVisibility: 'H4' }, { ...line('hidden'), hidden: true }];
  const ids = all.map(item => item.id);
  commitDrawings(symbol, all);
  const before = getDrawingSnapshot(symbol);
  const notice = deleteChartDrawings(symbol, 'M1', ids, before.revision);
  assert.equal(notice.count, 2);
  assert.equal(getDrawingSnapshot(symbol).revision, notice.revision);
  assert.deepEqual(getDrawingSnapshot(symbol).present.map(d => d.id), ids.slice(2));
  assert.equal(undoDrawings(symbol), true);
  assert.deepEqual(getDrawingSnapshot(symbol).present.map(d => d.id), ids);
  assert.equal(deleteChartDrawings(symbol, 'M1', ids, before.revision), null);
  assert.equal(redoDrawings(symbol), true);
  const after = getDrawingSnapshot(symbol);
  assert.equal(deleteChartDrawings(symbol, 'M1', ids, after.revision), null);
  assert.equal(getDrawingSnapshot(symbol), after);
});

test('deleted legacy drawings stay deleted after reload', async () => {
  const previous = globalThis.window;
  const symbol = 'DELETE_LEGACY';
  const data = new Map([['acg-trader-drawings-v2:' + symbol + ':M1', JSON.stringify([line('old')])]]);
  globalThis.window = { localStorage: { getItem: key => data.get(key), setItem: (key, v) => data.set(key, v) } };
  try {
    const before = getDrawingSnapshot(symbol);
    assert.equal(before.present.length, 1);
    deleteChartDrawings(symbol, 'M1', ['old'], before.revision);
    const reloaded = await import('../src/utils/drawingStore.js?test-reload');
    assert.deepEqual(reloaded.getDrawingSnapshot(symbol).present, []);
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});


test('live drag stays transient until the drawing transaction commits', () => {
  const symbol = 'STORE_LIVE_TRANSACTION_TEST';
  const previousWindow = globalThis.window;
  const writes = [];
  globalThis.window = {
    localStorage: {
      getItem: () => null,
      setItem: (key, value) => writes.push([key, value]),
    },
  };

  try {
    commitDrawings(symbol, [line('dragged', 1)]);
    const baselineWrites = writes.length;
    const before = cloneDrawings(getDrawingSnapshot(symbol).present);

    replaceDrawingsLive(symbol, [line('dragged', 2)]);
    replaceDrawingsLive(symbol, [line('dragged', 3)]);
    assert.equal(writes.length, baselineWrites);
    assert.equal(getDrawingSnapshot(symbol).present[0].a.price, 3);

    commitLiveDrawingTransaction(symbol, before);
    assert.equal(writes.length, baselineWrites + 1);

    assert.equal(undoDrawings(symbol), true);
    assert.equal(getDrawingSnapshot(symbol).present[0].a.price, 1);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});


test('no-op live drawing transaction does not create an undo history entry', () => {
  const symbol = 'STORE_NOOP_TRANSACTION_TEST';
  commitDrawings(symbol, [line('same', 2)]);
  const before = cloneDrawings(getDrawingSnapshot(symbol).present);
  const pastBefore = getDrawingSnapshot(symbol).past.length;
  replaceDrawingsLive(symbol, cloneDrawings(before));
  assert.equal(commitLiveDrawingTransaction(symbol, before), false);
  assert.equal(getDrawingSnapshot(symbol).past.length, pastBefore);
});

test('individual long/short visibility is independent from the global chart-layer eye toggle', () => {
  const symbol = 'STORE_RISK_VISIBILITY_TEST';
  const drawings = ['long-position','short-position'].map(type => ({
    id:type, type, a:{time:100,price:100},
    b:{time:110,price:type === 'long-position' ? 95 : 105},
    riskTarget:{time:110,price:type === 'long-position' ? 110 : 90},
    timeframeVisibility:'all',
  }));
  commitDrawings(symbol, [...drawings, line('line')]);
  for (const drawing of drawings) {
    patchDrawing(symbol,drawing.id,{hidden:true});
    assert.equal(visibleDrawingOnTimeframe(getDrawingSnapshot(symbol).present.find(item => item.id === drawing.id),'M1'),false);
    patchDrawing(symbol,drawing.id,{hidden:false});
    assert.equal(visibleDrawingOnTimeframe(getDrawingSnapshot(symbol).present.find(item => item.id === drawing.id),'M1'),true);
  }
  assert.equal(getDrawingSnapshot(symbol).present.find(item => item.id === 'line').hidden,false);
  assert.deepEqual(getDrawingSnapshot(symbol).present.slice(0,2).map(item => item.riskTarget),drawings.map(item => item.riskTarget));
  patchDrawing(symbol,'long-position',{hidden:true});
  commitDrawings(symbol,current => current.map(item => item.hidden ? {...item,hidden:false} : item));
  assert.ok(getDrawingSnapshot(symbol).present.every(item => visibleDrawingOnTimeframe(item,'M1')));
});
