// Run from the frontend root with Playwright and its WebKit binary installed.
// All trading state and command responses are local to the test page.
import assert from 'node:assert/strict';
import { chromium, webkit } from 'playwright';
import { createServer } from 'vite';
import process from 'node:process';

process.env.VITE_ACG_EXECUTION_V4_ENABLED = 'true';
process.env.VITE_ACG_TRADER_API_BASE = 'http://127.0.0.1:65534';
process.env.VITE_ACG_TRADER_WS_URL = 'ws://127.0.0.1:65534';
const server = await createServer({server:{host:'127.0.0.1', port:5195, strictPort:true}, logLevel:'error'});
const origin = 'http://127.0.0.1:5195';

async function run(browser, engine) {
  const page = await browser.newPage({viewport:{width:844,height:390}, isMobile:true, hasTouch:true});
  page.setDefaultTimeout(6000);
  const errors = [];
  const writes = [];
  const sockets = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('websocket', s => sockets.push(new URL(s.url()).origin));
  await page.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin) return route.continue();
    if (!['GET','OPTIONS'].includes(req.method())) writes.push(url.pathname);
    const headers = {'access-control-allow-origin':origin, 'access-control-allow-credentials':'true'};
    if (url.pathname !== '/v1/market/candles') return route.fulfill({headers,status:404});
    const candles = Array.from({length:300}, (_,i) => {
      const open = 1.2777 + Math.sin(i / 7) * .001;
      return {time:1797408000 + i * 60, open, close:open+.0001, high:open+.0002, low:open-.0001, complete:true};
    });
    return route.fulfill({headers, json:{candles, pagination:{hasMore:false}}});
  });
  const button = name => page.getByRole('button',{name,exact:true});
  const tap = name => button(name).tap();
  const panel = page.locator('[data-landscape-panel]');
  const state = () => page.evaluate(() => window.landscapeQA);
  const open = async query => {
    await page.goto(origin+'/tests/fixtures/phone-landscape.html'+query);
    await page.locator('[data-acg-chart-history-ready=true]').waitFor();
  };
  await open('');
  await panel.waitFor();
  await page.evaluate(() => {
    window.original = [document.querySelector('canvas'), document.querySelector('[data-acg-mobile-audit-dock]')];
  });
  const socketCount = sockets.length;
  await tap('Expand drawing tools');
  const rail = page.locator('[data-acg-mobile-audit-palette]');
  const list = rail.locator('[data-drawing-list]');
  const pinned = () => rail.evaluate(node => [...node.querySelectorAll(
    '[aria-label="Select / move"], [data-acg-mobile-audit-palette-toggle], [data-v4-drawing-control="delete"]'
  )].map(el => {
    const {x,y,width,height} = el.getBoundingClientRect();
    return [x,y,el.contains(document.elementFromPoint(x+width/2,y+height/2))];
  }));
  const fixed = await pinned();
  assert.equal(fixed.length,3);
  assert(fixed.every(([, ,hit]) => hit));
  assert(await rail.evaluate(node => {
    const scrollable = [node, ...node.querySelectorAll('*')].filter(el =>
      /^(auto|scroll)$/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight);
    return scrollable.length === 1 && scrollable[0].hasAttribute('data-drawing-list') && scrollable[0].clientHeight >= 150;
  }));
  for (const name of ['Fibonacci retracement','Long position risk tool','Short position risk tool']) {
    await tap(name);
    assert.equal(await button(name).getAttribute('aria-pressed'),'true');
    assert.deepEqual(await pinned(),fixed);
    await tap('Select / move');
  }
  await list.evaluate(node => { node.scrollTop = node.scrollHeight; });
  assert.deepEqual(await pinned(),fixed);
  await tap('Magnet mode');
  await page.getByRole('dialog',{name:'Magnet mode'}).getByRole('button',{name:/^Off/}).tap();
  await tap('Collapse drawing tools');
  assert.deepEqual((await state()).commands,[]);
  const grip = await button('Move execution panel').boundingBox();
  await page.mouse.move(grip.x+12,grip.y+12);
  await page.mouse.down();
  await page.mouse.move(2,2,{steps:10});
  await page.mouse.up();
  const moved = await panel.boundingBox();
  assert(moved.x >= 55 && moved.x < 90 && moved.y >= 48);
  await tap('Increase sizing amount');
  await tap('Choose order type');
  await tap('Limit');
  await tap('Prepare buy draft');
  await tap('Set stop loss');
  await tap('Set take profit');
  await tap('Set take profit');
  const input = page.getByLabel('Edit numeric value');
  await input.fill('1.28001');
  for (let i=0; i<20; i++) {
    await page.setViewportSize(i%2 ? {width:844,height:390} : {width:390,height:844});
    await panel.waitFor({state:i%2 ? 'visible' : 'detached'});
    assert.equal(await input.inputValue(),'1.28001');
    assert(await page.evaluate(() => window.original.every(element=>element.isConnected)));
  }
  await tap('Apply');
  await tap('Minimise execution panel');
  assert.equal(await button('Review buy draft').count(),0);
  assert.equal(await button('Prepare sell draft').count(),0);
  await tap('Restore execution panel');
  assert.equal(await button('Edit position sizing').textContent(),'0.02');
  assert((await panel.innerText()).includes('1.28001'));
  for (const mode of ['Margin $','Risk %','Risk USD','Lots']) {
    await tap('Choose sizing mode');
    await tap(mode);
    assert.equal((await button('Choose sizing mode').innerText()).trim(),mode);
  }
  assert.equal(sockets.length,socketCount);
  assert.deepEqual(await state(),{subscriptions:1,releases:0,commands:[]});

  await open('?manage');
  // Change the cutout side without changing the viewport. The chart should
  // still fill the phone and keep its existing canvas and accepted levels.
  await page.evaluate(() => { window.managedCanvas = document.querySelector('canvas'); });
  const cdp = engine === 'chromium' ? await page.context().newCDPSession(page) : null;
  for (const [left, right] of [[47,47], [32,0], [0,32], [0,0]]) {
    if (cdp) {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets:{left, right, top:0, bottom:0}});
    } else {
      // Playwright WebKit has no hardware inset override.
      await page.evaluate(([l,r]) => {
        const style = document.querySelector('.acg-mobile-safe-shell').style;
        style.paddingLeft = l+'px';
        style.paddingRight = r+'px';
        style.setProperty('--ls-left', l+'px');
        style.setProperty('--ls-right', r+'px');
      }, [left,right]);
    }
    await page.waitForFunction(([l,r]) => {
      const rect = selector => document.querySelector(selector)?.getBoundingClientRect();
      const chart = rect('[data-acg-chart-series]');
      const plot = rect('[data-acg-chart-series] tr td:nth-child(2)');
      const axis = rect('[data-acg-chart-series] tr td:last-child');
      const controls = document.querySelectorAll(
        '[data-acg-mobile-audit-header], [data-mobile-v4-badge], [data-landscape-panel], [data-acg-mobile-audit-palette], [data-mobile-chart-clock]'
      );
      return chart?.left === 0 && chart.right === innerWidth &&
        plot?.left === 0 && axis?.right === innerWidth &&
        axis.width >= r+52 && axis.width <= r+60 && controls.length >= 6 &&
        [...controls].every(el => {
          const box = el.getBoundingClientRect();
          return box.left >= l && box.right <= innerWidth-r;
        });
    }, [left,right]);
    assert(await page.evaluate(() => window.managedCanvas.isConnected));
    assert.equal(await page.locator('[data-mobile-v4-accepted]').count(),2);
  }
  assert.deepEqual((await state()).commands,[]);
  const select = id => page.locator('[data-mobile-v4-badge$="'+id+':entry"]').tap();
  await select('p1');
  for (const action of ['Break-even','Close 50%']) {
    await tap('Trade actions');
    await tap(action);
    await button('Confirm').waitFor();
    await tap('Back');
  }
  await tap('Finish managing trade');
  await select('o1');
  await tap('Entry');
  await tap('Discard');
  await tap('Trade actions');
  await tap('Cancel order');
  await button('Confirm').waitFor();
  await tap('Back');
  assert.deepEqual((await state()).commands,[]);

  await open('?blocked');
  assert(await button('Prepare buy draft').isDisabled());
  assert(await button('Prepare sell draft').isDisabled());
  // The chosen limit type persists across reloads. Confirm only in the
  // local rejecting fixture, once for each command path.
  for (const command of ['placePendingOrder','openMarketOrder']) {
    await open('');
    assert.equal((await button('Choose order type').innerText()).trim(),'Limit');
    if (command === 'openMarketOrder') {
      await tap('Choose order type');
      await tap('Market');
    }
    await tap('Prepare buy draft');
    await tap('Set stop loss');
    await tap('Review buy draft');
    assert.deepEqual((await state()).commands,[]);
    await tap('Confirm buy order');
    await page.getByText('Rejected',{exact:true}).waitFor();
    await page.getByText('Previous order was not executed',{exact:true}).first().waitFor();
    assert.deepEqual((await state()).commands,[command]);
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  console.log(engine,'passed: rotation, drag, restore, sizing, protections, management and isolated rejection');
}
try {
  await server.listen();
  for (const engine of [chromium,webkit]) {
    const browser = await engine.launch(engine===chromium ? {channel:'chrome'} : {});
    try { await run(browser,engine.name()); }
    finally { await browser.close(); }
  }
} finally { await server.close(); }
