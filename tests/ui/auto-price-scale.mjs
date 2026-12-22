// Uses real Lightweight Charts with deterministic candles. No authenticated session or order transport.
import assert from 'node:assert/strict';
import process from 'node:process';
import { chromium, webkit } from 'playwright';
import { createServer } from 'vite';

process.env.VITE_ACG_EXECUTION_V4_ENABLED = 'true';
process.env.VITE_ACG_TRADER_API_BASE = 'http://127.0.0.1:65534';
process.env.VITE_ACG_TRADER_WS_URL = 'ws://127.0.0.1:65534';
const server = await createServer({
  server: { host: '127.0.0.1', port: 5198, strictPort: true },
  logLevel: 'error',
  plugins: [{
    name: 'observe-price-axis', enforce: 'pre',
    transform(code, id) {
      // Only expose the chart to this isolated dev server, never in the app.
      if (id.endsWith('/components/TradingChart.jsx')) {
        return code.replace('chartRef.current = chart;', 'chartRef.current = chart; window.chartQA = chart;');
      }
    },
  }],
});
const origin = 'http://127.0.0.1:5198';

async function run(browser, width, height) {
  const mobile = width < 1000;
  const page = await browser.newPage({ viewport: {width,height}, screen: {width,height}, isMobile: mobile, hasTouch: mobile });
  const errors = [];
  page.setDefaultTimeout(7500);
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.pathname !== '/v1/market/candles' || route.request().method() !== 'GET') return route.abort();
    const candles = Array.from({length: 450}, (_, i) => {
      const open = 1.2777 + .00008 * (i - 449) + .0003 * Math.sin(i / 7);
      return {time: 1797408000 + i * 60, open, close: open + .0001, high: open + .0002, low: open - .0001, complete: true};
    });
    return route.fulfill({headers: {'access-control-allow-origin':origin, 'access-control-allow-credentials':'true'},
      json: {candles, pagination:{hasMore:false}}});
  });
  const button = page.getByRole('button', {name:'Auto price scale', exact:true});
  const wait = () => page.waitForTimeout(160);
  const state = () => page.evaluate(() => {
    const axis = window.chartQA.priceScale('right');
    return {auto:axis.options().autoScale, prices:axis.getVisibleRange(), bars:window.chartQA.timeScale().getVisibleLogicalRange()};
  });
  const toggle = async () => { await (mobile ? button.tap() : button.click()); await wait(); };
  const touch = mobile && browser.browserType() === chromium ? await page.context().newCDPSession(page) : null;
  const gesture = async points => {
    for (let i=0; i<=10; i++) {
      await touch.send('Input.dispatchTouchEvent', {type:i ? 'touchMove' : 'touchStart', touchPoints:points(i)});
      await page.waitForTimeout(17);
    }
    await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    await wait();
  };
  const verify = async expected => {
    assert.equal(await button.getAttribute('aria-pressed'), String(expected));
    assert.equal((await state()).auto, expected);
  };
  try {
    await page.goto(origin + '/tests/fixtures/' + (mobile ? 'phone-landscape.html' : 'chart-tools.html?studies&rail=desktop'));
    if (!mobile) await page.getByRole('button',{name:'Close indicators',exact:true}).click();
    await page.locator('[data-acg-chart-history-ready=true]').first().waitFor();
    await page.waitForTimeout(850);
    await verify(true);
    const start = await state();
    const chart = page.locator('[data-acg-chart-series]').first();
    const bounds = await chart.boundingBox();
    const corner = await chart.locator('tr:last-child td:last-child').first().boundingBox();
    const auto = await button.boundingBox();
    assert.ok(auto.x >= corner.x && auto.x + auto.width <= corner.x + corner.width,
      'Auto stays below the price scale, clear of time labels');
    // The canvas can round down to an even pixel size within its container.
    assert.ok(auto.y >= corner.y && auto.y + auto.height <= bounds.y + bounds.height,
      'Auto stays below the plot and inside the chart');
    const background = () => button.evaluate(node => getComputedStyle(node).backgroundColor);
    const highlighted = await background();
    await toggle();
    await verify(false);
    assert.notEqual(await background(),highlighted);
    assert.deepEqual((await state()).bars,start.bars);
    if (touch) {
      await gesture(i => [1,-1].map((sign,id) => ({x:width*.43 + sign*(26+i*4), y:height*.4, id})));
    } else if (!mobile) {
      await page.mouse.move(width*.45,height*.4);
      await page.mouse.wheel(0,-140);
      await wait();
    }
    if (touch || !mobile) {
      assert.notDeepEqual((await state()).bars,start.bars);
      assert.deepEqual((await state()).prices,start.prices);
    }
    // Exercise the same native range changes as horizontal zoom and scroll.
    for (const from of [260, 200]) {
      await page.evaluate(left => window.chartQA.timeScale().setVisibleLogicalRange({from:left,to:left+45}),from);
      await wait();
      const changed = await state();
      assert.equal(changed.bars.from,from);
      assert.deepEqual(changed.prices,start.prices);
      await verify(false);
    }
    const before = await state();
    await toggle();
    await verify(true);
    assert.deepEqual((await state()).bars,before.bars);
    assert.notDeepEqual((await state()).prices,before.prices);
    const axis = page.locator('[data-acg-chart-series] tr td:last-child').first();
    const box = await axis.boundingBox();
    const x = box.x + box.width/2, y = box.y + box.height * .35;
    if (touch) {
      await gesture(i => [{x,y:y+i*6,id:0}]);
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y+55, {steps: 10});
      await page.mouse.up();
    }
    await wait();
    await verify(false);
    if (mobile) {
      await toggle();
      assert.deepEqual(await page.evaluate(() => window.landscapeQA.commands), []);
    } else {
      await page.getByTitle('Return to live chart and restore the default view',{exact:true}).click();
    }
    await wait();
    await verify(true);
    assert.deepEqual(errors,[]);
    console.log(browser.browserType().name(), width, 'passed manual range, horizontal zoom, pan, refit, axis drag and restore');
  } finally { await page.close(); }
}

try {
  await server.listen();
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(engine === chromium ? {channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome'} : {});
    try {
      for (const [width,height] of [[1440,940],[390,844],[844,390]]) await run(browser,width,height);
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
