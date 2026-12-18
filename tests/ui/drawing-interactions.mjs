import process from 'node:process';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const url = process.env.CHART_QA_URL || 'http://127.0.0.1:5173/tests/fixtures/chart-tools.html';
const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome'});
try {
  const page = await browser.newPage({viewport:{width:1440,height:940}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.goto(url + '?studies');
  await page.getByRole('button',{name:'Close indicators',exact:true}).click();
  await page.waitForSelector('[data-acg-chart-history-ready=true]');
  const svg = page.locator('.fixture-chart svg.touch-none');
  const {x,y,width} = await svg.boundingBox();
  const drawings = () => page.evaluate(() => window.chartToolsQA.drawings());
  const tool = name => page.getByTitle(name,{exact:true}).click();
  const drag = async (x1,y1,x2,y2) => {
    await page.mouse.move(x1,y1);
    await page.mouse.down();
    await page.mouse.move(x2,y2,{steps:10});
    await page.mouse.up();
    await page.waitForTimeout(100);
  };
  const sketch = (a,b,c,d) => drag(x+a,y+b,x+c,y+d);
  const esc = () => page.keyboard.press('Escape');
  await tool('Fibonacci retracement');
  await page.mouse.click(x+200,y+100);
  await tool('Rectangle');
  await sketch(140,160,590,440);
  assert.deepEqual((await drawings()).map(d => d.type),['rectangle']);
  await tool('Fibonacci retracement');
  // Both anchors are over an existing rectangle.
  await page.mouse.click(x+190,y+400);
  await page.mouse.click(x+560,y+205);
  const fib = (await drawings()).at(-1);
  assert.equal(fib.type,'fibonacci');
  const zero = svg.locator('[data-fib-level="0"]');
  assert.equal(Number(await zero.getAttribute('data-fib-price')),fib.b.price);
  await tool('Drawing properties');
  await page.getByLabel('Reverse levels (0% at start)').check();
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  assert.equal(Number(await zero.getAttribute('data-fib-price')),fib.a.price);
  await esc();
  const mid = svg.locator('[data-fib-level="0.5"] line').first();
  const midY = Number(await mid.getAttribute('y1'));
  const selectedFib = svg.locator('[data-fib-selected="true"]');
  const label = await svg.locator('[data-fib-level="0.5"] text').boundingBox();
  await drag(label.x + 12,label.y + 2,label.x + 14,label.y + 3);
  assert.equal(await selectedFib.count(),1,'Label selects the Fib over a rectangle');
  assert.deepEqual((await drawings()).at(-1).a,fib.a,'Small pointer jitter should not move the drawing');
  await esc();
  await page.mouse.click(x+480,y+midY+9);
  await selectedFib.waitFor();
  await esc();
  await sketch(350,midY+4,415,midY+38);
  assert.notDeepEqual((await drawings()).at(-1).a,fib.a);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await drawings()).at(-1).a,fib.a);
  for (const [side,sign] of [['Long',1],['Short',-1]]) {
    await tool(side+' position risk tool');
    await sketch(650,330,920,330+sign*82);
    const shape = page.locator('[data-testid="risk-position-drawing"][data-selected="true"]');
    const before = (await drawings()).at(-1);
    assert.equal(before.type,side.toLowerCase()+'-position');
    const stop = await shape.getByTestId('position-stop-label').boundingBox();
    const target = await shape.getByTestId('position-target-label').boundingBox();
    const toolbar = await page.locator('.acg-drawing-toolbar').boundingBox();
    assert.ok(toolbar.y+toolbar.height < Math.min(stop.y,target.y) || toolbar.y > Math.max(stop.y+stop.height,target.y+target.height));
    const zone = shape.getByTestId('risk-stop-zone');
    const size = async () => Number(await zone.getAttribute('width'));
    const w = await size();
    await page.mouse.move(x+785,y+330+sign*42);
    await page.mouse.wheel(0,-120);
    await page.waitForTimeout(280);
    assert.ok(await size()>w,'Wheel zoom over a drawing');
    const oldHeight = Number(await zone.getAttribute('height'));
    await sketch(width+18,200,width+18,400);
    assert.notEqual(Number(await zone.getAttribute('height')),oldHeight);
    assert.deepEqual((await drawings()).at(-1),before);
    await tool('Return to live chart and restore the default view');
    await page.waitForTimeout(250);
    const handle = async name => shape.getByTestId('position-handle-'+name).boundingBox();
    const tp = await handle('target');
    await drag(tp.x+14,tp.y+14,tp.x+120,y+330+sign*55);
    const moved = (await drawings()).at(-1);
    assert.equal(moved.b.time,moved.riskTarget.time);
    assert.equal(moved.b.price,before.b.price);
    assert.ok(Math.abs((moved.riskTarget.price-moved.a.price)*sign-0.00001)<1e-10);
    assert.equal((await handle('stop')).x,(await handle('target')).x);
    await page.keyboard.press('Control+z');
    assert.deepEqual((await drawings()).at(-1),before);
    await page.keyboard.press('Control+y');
    assert.deepEqual((await drawings()).at(-1),moved);
    await page.keyboard.press('Control+z');
    await tool('Return to live chart and restore the default view');
    await page.waitForTimeout(200);
  }
  const saved = await drawings();
  await page.reload();
  await page.waitForSelector('[data-acg-chart-history-ready=true]');
  assert.deepEqual(await drawings(),saved);
  assert.equal(Number(await zero.getAttribute('data-fib-price')),fib.a.price);
  await page.getByRole('button',{name:'Close indicators',exact:true}).click();
  await tool('Fibonacci retracement');
  await sketch(725,510,1190,100);
  await esc();
  const original = await drawings();
  const lastFib = svg.locator('.acg-fib').last();
  const top = lastFib.locator('[data-fib-level="0"] line').first();
  const originalX = Number(await top.getAttribute('x1'));
  await page.mouse.click(x+850,y+145);
  await selectedFib.waitFor();
  assert.equal(await lastFib.getAttribute('data-fib-selected'),'true','Click between levels selects the Fib');
  // The chart groups consecutive canvas clicks into a double-click for 500 ms.
  await page.waitForTimeout(550);
  await page.mouse.click(x+610,y+530);
  await selectedFib.waitFor({state:'hidden'});
  await sketch(850,145,960,145);
  assert.notEqual(Number(await top.getAttribute('x1')),originalX,'Dragging between levels pans the chart');
  assert.equal(await selectedFib.count(),0);
  assert.deepEqual(await drawings(),original);
  const mobile = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  mobile.on('pageerror', e => errors.push(e.message));
  await mobile.goto(url + '?studies');
  await mobile.getByRole('button',{name:'Close indicators',exact:true}).tap();
  await mobile.waitForSelector('[data-acg-chart-history-ready=true]');
  const pane = await mobile.locator('.fixture-chart svg.touch-none').boundingBox();
  for (const [name,from,to] of [['Fibonacci retracement',100,155],['Long position risk tool',315,325],['Short position risk tool',475,454]]) {
    await mobile.getByTitle(name,{exact:true}).tap();
    await mobile.touchscreen.tap(pane.x+34,pane.y+from);
    await mobile.touchscreen.tap(pane.x+pane.width-39,pane.y+to);
  }
  assert.deepEqual(await mobile.evaluate(() => window.chartToolsQA.drawings().map(d=>d.type)),
    ['fibonacci','long-position','short-position'],'A touch must not trigger the newly opened duplicate button');
  for (const selector of ['[data-fib-level] text','[data-selected="true"] [data-testid^="position-"] > text']) {
    const boxes = await mobile.locator(selector).evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()));
    assert.ok(boxes.length >= 3);
    for (const [i,a] of boxes.entries()) {
      for (const b of boxes.slice(i+1)) {
        assert.ok(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom,'Compressed labels must not overlap');
      }
    }
  }
  const touchSaved = await mobile.evaluate(() => window.chartToolsQA.drawings());
  const touchLabel = await mobile.locator('[data-fib-level="0.5"] text').boundingBox();
  await mobile.touchscreen.tap(touchLabel.x+8,touchLabel.y+3);
  await mobile.locator('[data-fib-selected="true"]').waitFor({timeout:3000});
  assert.deepEqual(await mobile.evaluate(() => window.chartToolsQA.drawings()),touchSaved);
  await mobile.getByTitle('Fibonacci retracement',{exact:true}).tap();
  await mobile.touchscreen.tap(pane.x+34,pane.y+510);
  await mobile.touchscreen.tap(pane.x+pane.width-39,pane.y+170);
  await mobile.keyboard.press('Escape');
  const largeFib = mobile.locator('.acg-fib').last();
  await mobile.touchscreen.tap(pane.x+140,pane.y+170);
  const editor = mobile.locator('.acg-drawing-toolbar');
  await editor.waitFor({timeout:3000});
  assert.ok(await editor.evaluate(el => {
    const header = document.querySelector('[data-acg-chart-series] .z-\\[70\\]');
    return header && Number(getComputedStyle(el).zIndex) > Number(getComputedStyle(header).zIndex)
      && getComputedStyle(el.parentElement).zIndex === 'auto';
  }), 'Mobile drawing controls must stay above the instrument header');
  await mobile.keyboard.press('Escape');
  await mobile.touchscreen.tap(pane.x+140,pane.y+210);
  await mobile.locator('[data-fib-selected="true"]').waitFor({timeout:3000});
  assert.equal(await largeFib.getAttribute('data-fib-selected'),'true','Tap between levels selects on mobile');
  assert.equal(await mobile.evaluate(() => window.chartToolsQA.drawings().length),4);
  assert.deepEqual(errors,[]);
  console.log('Drawing gestures, price scale, zoom, Fibonacci, long/short, undo/redo and reload passed.');
} finally {
  await browser.close();
}
