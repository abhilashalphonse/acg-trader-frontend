// Run from the frontend root with local Playwright Chromium and WebKit.
import { createServer } from 'vite';
import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import process from 'node:process';

process.env.VITE_ACG_EXECUTION_V4_ENABLED = 'true';
process.env.VITE_ACG_TRADER_API_BASE = 'http://127.0.0.1:65534';
process.env.VITE_ACG_TRADER_WS_URL = 'ws://127.0.0.1:65534';
const server = await createServer({ server: { host: '127.0.0.1', port: 5196, strictPort: true }, logLevel: 'error' });
const origin = 'http://127.0.0.1:5196';
const url = origin + '/tests/fixtures/phone-landscape.html';
const key = 'acg-mobile-v4-recovery:landscape-test';

async function run(browser) {
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
  const errors = [];
  context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  context.setDefaultTimeout(12000);
  await context.route('**/*', route => {
    const req = route.request();
    if (new URL(req.url()).origin === origin) return route.continue();
    if (!['GET', 'OPTIONS'].includes(req.method())) errors.push('unexpected external write');
    const candles = Array.from({length: 300}, (_, i) => ({
      time: 1797408000 + i * 60, open: 1.2777, close: 1.2778, high: 1.2779, low: 1.2776, complete: true,
    }));
    return route.fulfill({ json: { candles, pagination: { hasMore: false } }, headers: { 'access-control-allow-origin': origin, 'access-control-allow-credentials':'true' } });
  });
  const a = await context.newPage();
  const b = await context.newPage();
  await b.addInitScript(() => { window.recoveryState = 'IN_PROGRESS'; });
  await b.goto(url);
  const dock = page => page.locator('[data-mobile-recovery]');
  const tap = (page, name) => page.getByRole('button', { name, exact: true }).tap();
  await b.getByLabel('Prepare buy draft').waitFor();
  await a.goto(url + '?interrupt');
  for (const name of ['Prepare buy draft', 'Set stop loss', 'Review buy draft', 'Confirm buy order']) await tap(a,name);
  await a.waitForFunction(() => window.landscapeQA.persisted);
  assert.deepEqual(await a.evaluate(() => window.landscapeQA.commands), ['openMarketOrder']);
  await dock(b).waitFor();
  assert.equal(await b.evaluate(() => window.landscapeQA.checks || 0), 0);
  await a.close();
  await b.bringToFront();
  await b.waitForFunction(() => window.landscapeQA.checks > 0);
  const raw = await b.evaluate(k => localStorage.getItem(k),key);
  await b.reload();
  await dock(b).waitFor();
  await tap(b,'Check status');
  assert.equal(await b.evaluate(k => localStorage.getItem(k),key),raw);
  await b.evaluate(() => {
    window.recoveryState = 'EXECUTED';
    window.dispatchEvent(new Event('online'));
  });
  await dock(b).waitFor({state:'detached'});
  assert.equal(await b.evaluate(k => localStorage.getItem(k),key),null);
  assert.deepEqual(await b.evaluate(() => window.landscapeQA.commands),[]);
  await b.setViewportSize({width:390,height:844});
  await b.evaluate(({key,raw})=>{
    const {accountId, clientOrderId} = JSON.parse(raw);
    localStorage.setItem(key,JSON.stringify({accountId,clientOrderId:clientOrderId.replace('open-','pending-')}));
    window.recoveryState = 'UNKNOWN';
    window.missing = true;
    document.dispatchEvent(new Event('visibilitychange'));
  }, {key,raw});
  await b.waitForFunction(k=>window.landscapeQA.finalized===1 && localStorage.getItem(k)===null,key);
  await b.evaluate(k=>localStorage.setItem(k,'{"accountId":"landscape-test"}'),key);
  await b.reload();
  await dock(b).getByText(/Support ref/).waitFor();
  await tap(b,'Check status');
  assert.equal(await b.evaluate(() => window.landscapeQA.checks || 0),0);
  assert.deepEqual(await b.evaluate(() => window.landscapeQA.commands),[]);
  assert.deepEqual(errors,[]);
  await context.close();
}

try {
  await server.listen();
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch(engine===chromium ? {channel:'chrome'} : {});
    try { await run(browser); console.log(engine.name(), 'passed interruption, multi-tab, reload, status, reconnect, legacy and escalation'); }
    finally { await browser.close(); }
  }
} finally { await server.close(); }
