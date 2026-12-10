import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { waitForExecutableProviderQuote, withStaleQuoteRecovery } from './pr72-quote-recovery.mjs';
import process from 'node:process';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ui = 'http://127.0.0.1:5174/';
const api = 'http://127.0.0.1:4000';
if (process.env.CI !== 'true' || process.env.PR72_E2E_DISPOSABLE !== '1'
  || !process.env.PR72_E2E_PRIVATE_DATA || !process.env.PR72_E2E_REPORT) {
  throw Error('PR72 browser acceptance is restricted to disposable CI.');
}
const expectedProvider = process.env.PR72_MARKET_PROVIDER || 'twelve-data';
assert(['twelve-data','mt5'].includes(expectedProvider), 'Unsupported acceptance provider');
const privateData = JSON.parse(fs.readFileSync(process.env.PR72_E2E_PRIVATE_DATA, 'utf8'));
const checks = [];
const record = name => checks.push(name);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox'] });
const report = { outcome:'FAIL', checks:[], browser:'Chrome', authPaths:[], providerLive:false,
  credentialPersistence:false, frontendSha:process.env.PR72_FRONTEND_SHA,
  backendSha:process.env.PR72_BACKEND_SHA, blockedReason:null };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const quoteAgeLimits = new Map();
const executedCommands = [];
// In the disposable paired backend, currency conversion uses
// MARKET_DEFAULT_MAX_QUOTE_AGE_MS=5000; EURUSD's *instrument* policy is 25000.
// Demand a more recent real provider quote and leave backend FX safety intact.
const FX_CONVERSION_PREFLIGHT_AGE_MS = 2000;

async function requestJson(request, method, path, token, data, accepted=[200,201]) {
  const response = await request.fetch(api + path, {
    method, headers: { Authorization:'Bearer ' + token }, data,
    timeout: 12000, failOnStatusCode: false,
  });
  if (!accepted.includes(response.status())) {
    const value = await response.json().catch(()=>({}));
    throw Error(method + ' ' + path.replace(/\/[0-9a-f]{24}/ig,'/:id')
      + ' unexpected HTTP ' + response.status() + ' (' + (value.error?.code||'UNKNOWN') + ')');
  }
  return { response, value:await response.json() };
}
async function control(request, action, payload={}) {
  const response = await request.post(api + '/__pr72_ci/' + action, {
    headers: { 'x-pr72-ci-control':privateData.controlToken }, data:payload, timeout:10000,
  });
  if (!response.ok()) throw Error('Disposable control failed: ' + action + ' HTTP '+response.status());
  return response.json();
}
async function quote(request, symbol) {
  const response = await request.get(api+'/v1/market/quotes?symbols='+symbol, {timeout:10000});
  if (!response.ok()) throw Error('Provider quote request failed HTTP '+response.status());
  const body=await response.json();
  return body.quotes?.find(q=>q.symbol===symbol)||null;
}
async function freshQuote(request, symbol, timeout=60000) {
  const maxQuoteAgeMs = quoteAgeLimits.get(symbol);
  assert(Number.isFinite(maxQuoteAgeMs) && maxQuoteAgeMs > 0, 'Missing backend quote age contract for ' + symbol);
  return waitForExecutableProviderQuote({
    expectedProvider,
    getQuote: requested => quote(request, requested),
    symbol, maxQuoteAgeMs, timeoutMs: timeout,
  });
}
async function freshConversionQuote(request, timeoutMs=60000) {
  return waitForExecutableProviderQuote({
    expectedProvider,
    getQuote: symbol => quote(request, symbol),
    symbol:'EURUSD',
    maxQuoteAgeMs: FX_CONVERSION_PREFLIGHT_AGE_MS,
    timeoutMs,
  });
}
// Read all pages. A partial history cannot prove an order/deal was not duplicated.
async function tradingHistory(request, token, accountId, kind) {
  const items = [];
  let cursor = null;
  for (let page = 0; page < 30; page++) {
    const path = '/v1/trading/accounts/' + accountId + '/history/' + kind
      + '?limit=200' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const result = await requestJson(request, 'GET', path, token);
    assert(Array.isArray(result.value.items), 'History response must contain items');
    items.push(...result.value.items);
    if (!result.value.page?.hasMore) return items;
    cursor = result.value.page.nextCursor;
    assert(cursor, 'Incomplete paginated ' + kind + ' history');
  }
  throw Error('Cannot verify trade uniqueness: ' + kind + ' history exceeded 30 pages');
}
async function assertNoOrderForKey(request, token, accountId, clientOrderId) {
  const orders = await tradingHistory(request, token, accountId, 'orders');
  assert.equal(orders.filter(order => order.clientOrderId === clientOrderId).length, 0,
    'Stale quote rejected but order already persisted for ' + clientOrderId);
}
async function tradingRequest(request, method, path, token, data, symbols) {
  assert(typeof data?.clientOrderId === 'string' && data.clientOrderId.length > 0,
    'A stable clientOrderId is required for retryable trading commands');
  assert(Array.isArray(symbols) && symbols.length > 0, 'Require a symbol for quote recovery');
  const label = method + ' ' + path.replace(/\/[0-9a-f]{24}/ig, '/:id');
  const needsEurConversion = data.accountId === privateData.accounts.eur
    && symbols.includes('EURUSD');
  // The backend converter is stricter than the instrument quote freshness
  // contract. A reference quote aged 6-24 seconds is not executable FX.
  if (needsEurConversion) await freshConversionQuote(request);
  // The payload and clientOrderId remain byte-for-byte identical on every attempt.
  const result = await withStaleQuoteRecovery({
    label,
    send: async () => {
      const { response, value } = await requestJson(request, method, path, token, data, [200, 201, 409, 503]);
      return { status: response.status(), response, value };
    },
    assertNoMutation: () => assertNoOrderForKey(request, token, data.accountId, data.clientOrderId),
    // Only the isolated EUR-account test can recover this explicit 409.
    // The real provider must satisfy the stricter 5-second backend converter.
    waitForFxQuote: needsEurConversion
      ? remaining => freshConversionQuote(request, remaining)
      : null,
    waitForQuote: async remaining => {
      const deadline = Date.now() + remaining;
      for (const symbol of symbols) {
        await freshQuote(request, symbol, Math.max(1, deadline - Date.now()));
      }
    },
  });
  assert.equal(result.value.order?.clientOrderId, data.clientOrderId,
    'Executed order must match the requested idempotency key');
  assert(result.value.deal?.id && result.value.order?.id, 'A successful trade must have one order and deal');
  executedCommands.push({ accountId: data.accountId, key: data.clientOrderId,
    orderId: result.value.order.id, dealId: result.value.deal.id });
  if (result.staleRejections) record('stale quote safely recovered for ' + data.clientOrderId);
  if (result.fxRejections) record('verified live EURUSD conversion recovered for ' + data.clientOrderId);
  return { response: result.response, value: result.value };
}
async function assertUniqueExecutions(request, token) {
  const byAccount = new Map();
  for (const entry of executedCommands) {
    if (!byAccount.has(entry.accountId)) {
      const [orders, deals] = await Promise.all([
        tradingHistory(request, token, entry.accountId, 'orders'),
        tradingHistory(request, token, entry.accountId, 'deals'),
      ]);
      byAccount.set(entry.accountId, { orders, deals });
    }
    const { orders, deals } = byAccount.get(entry.accountId);
    const matchedOrders = orders.filter(o => o.clientOrderId === entry.key);
    assert.equal(matchedOrders.length, 1, 'Exactly one order is required for ' + entry.key);
    assert.equal(matchedOrders[0].id, entry.orderId, 'Order identity must remain stable for ' + entry.key);
    const matchedDeals = deals.filter(d => d.orderId === entry.orderId);
    assert.equal(matchedDeals.length, 1, 'Exactly one deal is required for ' + entry.key);
    assert.equal(matchedDeals[0].id, entry.dealId, 'Deal identity must remain stable for ' + entry.key);
  }
}

async function finishFailure(e) {
  report.outcome='FAIL';
  report.blockedReason=String(e.message||e)
    .replace(/ticket=[^&\s]+/ig,'ticket=[REDACTED]')
    .replace(/Bearer\s+[^\s'"]+/ig,'Bearer [REDACTED]')
    .replace(/\b[0-9a-f]{24}\b/ig,':id')
    .slice(0,240);
  report.checks=checks;
  fs.writeFileSync(process.env.PR72_E2E_REPORT,JSON.stringify(report,null,2),{mode:0o600});
  console.error('PR72_E2E_FAIL',report.blockedReason);
  process.exitCode=1;
}
try {
  const nativeContext = await browser.newContext({ viewport:{width:1440,height:900} });
  const native = await nativeContext.newPage();
  const pageErrors=[];
  native.on('pageerror',err=>pageErrors.push(err.name));
  const publicAcceptance=process.env.PR72_PUBLIC_MARKET_ACCEPTANCE==='1';
  const publicRequests=[],publicSockets=[];
  const collectRequest=request=>publicRequests.push({path:new URL(request.url()).pathname,method:request.method(),authorization:Boolean(request.headers()['authorization'])});
  const collectSocket=socket=>publicSockets.push(new URL(socket.url()).pathname);
  if(publicAcceptance){
    assert.equal(expectedProvider,'mt5','Public real-feed acceptance requires native MT5');
    native.on('request',collectRequest);native.on('websocket',collectSocket);
    const catalogResponse=native.waitForResponse(r=>r.url().includes('/v1/public/market/catalog')&&r.status()===200,{timeout:30000});
    await native.goto(ui+'terminal',{waitUntil:'domcontentloaded'});
    const catalog=await (await catalogResponse).json();
    assert.deepEqual(catalog.instruments.map(x=>x.symbol).sort(),['BTCUSD','EURUSD']);
    assert(catalog.instruments.every(x=>x.executionEnabled===false&&!x.providerSymbol&&!x.providerMappings),'public catalog excludes execution metadata');
    const guest=native.locator('[data-acg-guest-workspace="true"]');
    await guest.locator('[data-acg-chart-history-ready="true"]').waitFor({timeout:40000});
    await guest.getByRole('button',{name:'Select market'}).click();
    await guest.getByRole('group',{name:'Select instrument'}).locator('button[aria-pressed]').filter({hasText:/BTCUSD|BTC\/USD|Bitcoin/}).click();
    const historyResponse=native.waitForResponse(r=>{const u=new URL(r.url());return u.pathname==='/v1/public/market/candles'&&u.searchParams.get('symbol')==='BTCUSD'&&u.searchParams.get('timeframe')==='1h'&&r.status()===200;},{timeout:40000});
    await guest.getByRole('button',{name:'1H',exact:true}).click();
    const history=await (await historyResponse).json();
    assert(history.candles.length>=20&&history.candles.every(c=>c.synthetic!==true&&Number(c.open)>0&&Number(c.close)>0),'real MT5 history is nonempty and contains no synthetic candles');
    const authoritative=await nativeContext.request.get(api+'/v1/market/candles?symbol=BTCUSD&timeframe=1h&limit=100');
    assert.equal(authoritative.status(),200);
    const byTime=new Map((await authoritative.json()).candles.filter(c=>c.complete&&c.provider==='mt5'&&!c.synthetic).map(c=>[c.openTimeMs,c]));
    const comparable=history.candles.filter(c=>c.complete&&byTime.has(c.openTimeMs));
    assert(comparable.length>=10,'public history must overlap authoritative closed MT5 candles');
    for(const c of comparable){const a=byTime.get(c.openTimeMs);for(const field of ['open','high','low','close'])assert.equal(Number(c[field]),Number(a[field]),'public history differs from MT5 for '+field);}
    await native.waitForFunction(()=>document.querySelector('[data-acg-public-market-status]')?.textContent==='Live',null,{timeout:60000});
    const oldQuote=await guest.locator('[data-acg-public-quote="BTCUSD"]').textContent();
    await native.waitForFunction(previous=>document.querySelector('[data-acg-public-quote="BTCUSD"]')?.textContent!==previous,oldQuote,{timeout:60000});
    await guest.getByRole('button',{name:'Line chart'}).click();
    await guest.locator('[data-acg-chart-series="BTCUSD:H1:line"][data-acg-chart-history-ready="true"]').waitFor({timeout:40000});
    assert.equal(await guest.locator('[data-v4-markets-panel]').count(),1,'same premium desktop markets panel');
    assert.equal(publicRequests.filter(r=>r.path.startsWith('/v1/trading/')||r.path.startsWith('/v1/market/')||r.authorization).length,0,'guest makes no private trading or market calls');
    assert.equal(publicSockets.filter(p=>p==='/v1/ws').length,0,'guest never opens trading WebSocket');
    assert(publicRequests.some(r=>r.path==='/v1/public/market/stream'&&r.method==='GET'),'public SSE opened');
    const denied=await nativeContext.request.post(api+'/v1/public/market/quote/refresh',{data:{symbol:'BTCUSD'}});
    assert.equal(denied.status(),404,'public feed rejects write/refresh commands');
    record('real public MT5 candles and changing streamed prices without account access');
    await native.screenshot({path:path.join(path.dirname(process.env.PR72_E2E_REPORT),'public-desktop-before-login.png')});
    native.off('request',collectRequest);native.off('websocket',collectSocket);
    await guest.locator('[data-acg-gated="account"]').click();
    await native.getByLabel('Tenant ID / identifier',{exact:true}).fill('acg-pr72-ci');
    await native.getByRole('textbox',{name:'Username / Trading Account ID'}).fill(privateData.nativeLogin);
  }else{
    await native.goto(ui+'?acg_login=1');
    await native.getByRole('textbox',{name:'Trading Account ID'}).fill(privateData.nativeLogin);
  }
  await native.getByLabel('Password',{exact:true}).fill(privateData.nativePassword);
  const nativeAuth = native.waitForResponse(response=>response.url().endsWith('/v1/auth/login')&&response.request().method()==='POST');
  await native.getByRole('button',{name:'Sign in'}).click();
  assert.equal((await nativeAuth).status(),200,'native session must pass actual HTTP login');
  await native.getByRole('button',{name:'Switch trading account'}).waitFor({timeout:40000});
  if(publicAcceptance){
    assert.equal(new URL(native.url()).pathname,'/terminal');
    assert.equal(await native.locator('[data-acg-guest-workspace]').count(),0);
    await native.locator('[data-acg-chart-series="BTCUSD:H1:line"][data-acg-chart-history-ready="true"]').first().waitFor({timeout:40000});
    assert.equal(await native.locator('[data-v4-timeframe="1H"]').getAttribute('aria-pressed'),'true');
    await native.screenshot({path:path.join(path.dirname(process.env.PR72_E2E_REPORT),'public-desktop-after-login.png')});
    record('authenticated chart handoff preserves public instrument timeframe and chart type');
  }
  record('native login via actual application form');
  report.authPaths.push('native UI');
  // Browser reload must bootstrap via actual refresh cookie, not storageState.
  const refresh = native.waitForResponse(r=>r.url().endsWith('/v1/auth/refresh')&&r.request().method()==='POST');
  await native.reload();
  assert.equal((await refresh).status(),200,'cookie refresh after browser reload');
  await native.getByRole('button',{name:'Switch trading account'}).waitFor({timeout:35000});
  record('browser session refresh after reload');
  await nativeContext.close();

  const federatedContext = await browser.newContext({ viewport:{width:1440,height:900} });
  const ticket = await control(federatedContext.request, 'federation');
  const page = await federatedContext.newPage();
  page.on('pageerror',err=>pageErrors.push(err.name));
  const exchange = page.waitForResponse(r=>r.url().endsWith('/v1/auth/federated/exchange')&&r.request().method()==='POST');
  await page.goto(ui+'?ticket='+encodeURIComponent(ticket.ticket));
  const exchanged = await exchange;
  assert.equal(exchanged.status(),200,'real federation ticket exchange');
  const auth = await exchanged.json();
  const token = auth.accessToken;
  assert(typeof token==='string' && token.length>20);
  await page.getByRole('button',{name:'Switch trading account'}).waitFor({timeout:35000});
  record('federated ticket exchanged by application bootstrap');
  report.authPaths.push('federated UI');

  const active = page.locator('[data-v4-header-account-name]');
  await active.waitFor({timeout:20000});
  await page.getByRole('button',{name:'Switch trading account'}).click();
  const target = page.locator('[data-v4-header-menu="account"]').getByRole('button').filter({hasText:privateData.accountCodes.secondary});
  await target.click();
  await page.waitForFunction(code=>document.querySelector('[data-v4-header-account]')?.getAttribute('title')===code,
    privateData.accountCodes.secondary,{timeout:30000});
  record('account switching through V4 account dropdown');
  const granted=await requestJson(federatedContext.request,'GET','/v1/auth/accounts',token);
  assert(granted.value.accounts.length>=3,'federated grants include USD and EUR account');
  const acc = privateData.accounts.primary;

  const btcContract = (await requestJson(federatedContext.request,'GET','/v1/instruments/BTCUSD',token)).value.instrument;
  const fxContract = (await requestJson(federatedContext.request,'GET','/v1/instruments/EURUSD',token)).value.instrument;
  for (const contract of [btcContract, fxContract]) {
    const age = Number(contract.maxQuoteAgeMs || 5000);
    assert(Number.isFinite(age) && age > 0, 'Backend instrument quote freshness limit must be valid');
    quoteAgeLimits.set(contract.symbol, age);
  }
  const liveBtc=await freshQuote(federatedContext.request,'BTCUSD');
  const liveFx=await freshQuote(federatedContext.request,'EURUSD');
  assert(liveBtc.source&&liveFx.source);
  report.providerLive=true;
  record('real provider quote freshness for BTCUSD and EURUSD');

  // Unlike the browser-authenticated HTTP checks below, this is a true
  // execution click in the V4 ticket: no hand-written command is submitted.
  // The V4 desktop defaults to a collapsed right execution rail.
  await page.getByRole('button',{name:'Trade',exact:true}).click();
  const ticketPanel = page.getByRole('region',{name:'ACG Trader V4 live execution ticket'});
  await ticketPanel.waitFor({state:'visible',timeout:30000});
  record('V4 desktop execution available by default without audit query flag');
  const buyButton=ticketPanel.getByRole('button',{name:/^BUY\b/});
  const deadline=Date.now()+30000;
  while (!(await buyButton.isEnabled()) && Date.now()<deadline) await delay(750);
  assert(await buyButton.isEnabled(),'V4 Buy must be enabled on fresh provider quotes');
  const isMarketRequest = request => request.url().endsWith('/v1/trading/orders/market') && request.method()==='POST';
  let submittedMarketRequests = 0;
  page.on('request', request => { if (isMarketRequest(request)) submittedMarketRequests++; });
  const marketResponse = response => isMarketRequest(response.request());
  const buyPlanState = () => ticketPanel.getAttribute('data-v4-buy-plan-ready');
  const readyBeforeClick = (await buyPlanState()) === 'true';
  const firstAttempt=page.waitForResponse(marketResponse,{timeout:25000}).catch(()=>null);
  await buyButton.click();
  // An unplanned V4 Buy may intentionally create a chart draft rather than
  // submit. Confirm that *positive UI state* appeared before a second click.
  // Never use an HTTP timeout or missing response as permission to resubmit.
  if (!readyBeforeClick) {
    const draftReady = await page.waitForFunction(() =>
      document.querySelector('[aria-label="ACG Trader V4 live execution ticket"]')
        ?.getAttribute('data-v4-buy-plan-ready')==='true',
      null,{timeout:5000}).then(()=>true).catch(()=>false);
    if (draftReady) {
      assert.equal(submittedMarketRequests,0,
        'Refusing to confirm chart draft after a market request was submitted');
      assert(await buyButton.isEnabled(), 'V4 Buy confirmation must be enabled');
      await buyButton.click();
      record('V4 chart-plan review explicitly confirmed before submission');
    }
  }
  const uiFilled=await firstAttempt;
  assert(uiFilled,'Ambiguous UI execution: no backend response; refusing to submit another order');
  assert.equal(submittedMarketRequests,1,'The UI must send exactly one market order request');
  assert.equal(uiFilled.status(),201,'V4 ticket actually submitted and filled');
  const uiExecution=await uiFilled.json();
  const uiPosition=uiExecution.position;
  assert(uiPosition?.id,'V4 ticket returned an open position');
  assert(uiExecution.order?.clientOrderId && uiExecution.deal?.id,'UI order and deal identities must be available');
  executedCommands.push({accountId:privateData.accounts.secondary,key:uiExecution.order.clientOrderId,
    orderId:uiExecution.order.id,dealId:uiExecution.deal.id});
  record('V4 ticket Buy button executes through authenticated backend');
  // V4 can execute the selected chart instrument, not necessarily BTCUSD.
  const uiSymbol = String(uiPosition.symbol || '').toUpperCase();
  assert(uiSymbol, 'UI fill must expose its actual execution symbol');
  if (!quoteAgeLimits.has(uiSymbol)) {
    const uiContract = (await requestJson(federatedContext.request,'GET',
      '/v1/instruments/'+encodeURIComponent(uiSymbol),token)).value.instrument;
    const age = Number(uiContract.maxQuoteAgeMs || 5000);
    assert(Number.isFinite(age) && age > 0, 'UI instrument quote age contract must be valid');
    quoteAgeLimits.set(uiSymbol, age);
  }
  await tradingRequest(federatedContext.request,'POST','/v1/trading/positions/'+uiPosition.id+'/close',token,
    {accountId:privateData.accounts.secondary,clientOrderId:'ci-ui-close'},[uiSymbol]);

  const first=await tradingRequest(federatedContext.request,'POST','/v1/trading/orders/market',token,
    {accountId:acc,clientOrderId:'ci-market-primary',symbol:'BTCUSD',side:'BUY',volume:'0.1'},['BTCUSD']);
  assert.equal(first.value.position.status,'OPEN');
  assert(Number(first.value.position.margin)>0,'positive live quote margin');
  const pid=first.value.position.id;
  record('authenticated provider-price market order and initial margin');
  // Provider quotes can have odd cents; halving one is not necessarily tick-aligned.
  // Read the actual instrument contract and round the distant BUY level down.
  const { tickSize, digits } = btcContract;
  const tick = Number(tickSize);
  assert(tick > 0 && Number.isInteger(digits) && digits >= 0 && digits <= 12);
  const tickCount = Math.floor(Number(liveBtc.bid) * 0.5 / tick);
  assert(Number.isSafeInteger(tickCount) && tickCount > 0);
  const distantBuyPrice = (tickCount * tick).toFixed(digits);
  await requestJson(federatedContext.request,'PATCH','/v1/trading/positions/'+pid+'/protection',token,
    {accountId:acc,clientRequestId:'ci-protection-1',stopLoss:distantBuyPrice});
  record('live-position stop loss edit');
  const pending=await requestJson(federatedContext.request,'POST','/v1/trading/orders/pending',token,
    {accountId:acc,clientOrderId:'ci-pending-1',symbol:'BTCUSD',side:'BUY',type:'LIMIT',
      volume:'0.1',limitPrice:distantBuyPrice});
  assert.equal(pending.value.order.status,'PENDING');
  const oid=pending.value.order.id;
  await requestJson(federatedContext.request,'POST','/v1/trading/orders/'+oid+'/cancel',token,
    {accountId:acc,clientRequestId:'ci-cancel-1'});
  record('authenticated pending creation and cancellation');
  await tradingRequest(federatedContext.request,'POST','/v1/trading/positions/'+pid+'/close',token,
    {accountId:acc,clientOrderId:'ci-partial-close-1',volume:'0.05'},['BTCUSD']);
  await tradingRequest(federatedContext.request,'POST','/v1/trading/positions/'+pid+'/close',token,
    {accountId:acc,clientOrderId:'ci-final-close-1',volume:'0.05'},['BTCUSD']);
  record('partial close and full close at provider-derived executable prices');

  const euro=privateData.accounts.eur;
  const euroTrade=await tradingRequest(federatedContext.request,'POST','/v1/trading/orders/market',token,
    {accountId:euro,clientOrderId:'ci-eur-cross',symbol:'BTCUSD',side:'BUY',volume:'0.1'},['BTCUSD','EURUSD']);
  assert(Number(euroTrade.value.position.margin)>0,'EUR account margin');
  record('cross-currency EUR account trade with live EURUSD conversion');
  // Keep an open cross-currency position while interrupting its FX converter.
  // This must not present cached equity as a valid live account metric.
  await page.getByRole('button',{name:'Switch trading account'}).click();
  await page.locator('[data-v4-header-menu="account"]').getByRole('button')
    .filter({hasText:privateData.accountCodes.eur}).click();
  await page.waitForFunction(code=>document.querySelector('[data-v4-header-account]')?.getAttribute('title')===code,
    privateData.accountCodes.eur,{timeout:30000});
  const equityInDock = () => page.locator('[aria-label="Account trading metrics"] .v4-positions-metric')
    .filter({hasText:'Equity'}).locator('strong');
  await equityInDock().waitFor({state:'visible',timeout:30000});
  await page.waitForFunction(() => {
    const row=[...document.querySelectorAll('[aria-label="Account trading metrics"] .v4-positions-metric')]
      .find(el=>el.querySelector('span')?.textContent==='Equity');
    const displayed=row?.querySelector('strong')?.textContent;
    return displayed && displayed!=='—';
  },null,{timeout:25000});
  await control(federatedContext.request,'outage',{symbol:'EURUSD'});
  await page.waitForFunction(() => {
    const row=[...document.querySelectorAll('[aria-label="Account trading metrics"] .v4-positions-metric')]
      .find(el=>el.querySelector('span')?.textContent==='Equity');
    return row?.querySelector('strong')?.textContent==='—';
  },null,{timeout:15000});
  record('frontend hides unverified cross-currency equity on controlled feed outage');
  const afterOutage=await requestJson(federatedContext.request,'POST','/v1/trading/orders/market',token,
    {accountId:euro,clientOrderId:'ci-eur-fx-outage',symbol:'BTCUSD',side:'BUY',volume:'0.1'},[409,422,503]);
  assert.notEqual(afterOutage.value?.position?.status,'OPEN','stale FX must not execute');
  await assertNoOrderForKey(federatedContext.request,token,euro,'ci-eur-fx-outage');
  record('isolated FX delivery interruption blocks exposure');
  await control(federatedContext.request,'recover',{symbol:'EURUSD'});
  await freshQuote(federatedContext.request,'EURUSD');
  await page.waitForFunction(() => {
    const row=[...document.querySelectorAll('[aria-label="Account trading metrics"] .v4-positions-metric')]
      .find(el=>el.querySelector('span')?.textContent==='Equity');
    const display=row?.querySelector('strong')?.textContent;
    return display && display!=='—';
  },null,{timeout:30000});
  record('frontend restores verified equity only after provider recovery');
  await tradingRequest(federatedContext.request,'POST','/v1/trading/positions/'+euroTrade.value.position.id+'/close',token,
    {accountId:euro,clientOrderId:'ci-eur-close'},['BTCUSD','EURUSD']);
  const resumed=await tradingRequest(federatedContext.request,'POST','/v1/trading/orders/market',token,
    {accountId:euro,clientOrderId:'ci-eur-fx-recovered',symbol:'BTCUSD',side:'BUY',volume:'0.1'},['BTCUSD','EURUSD']);
  assert.equal(resumed.value.position.status,'OPEN');
  await tradingRequest(federatedContext.request,'POST','/v1/trading/positions/'+resumed.value.position.id+'/close',token,
    {accountId:euro,clientOrderId:'ci-eur-fx-recovered-close'},['BTCUSD','EURUSD']);
  record('real FX quote recovery restores trading');
  const value=await requestJson(federatedContext.request,'GET','/v1/trading/accounts/'+euro+'/valuation',token);
  assert.equal(value.value.valuationStatus,'LIVE');
  assert(Number(value.value.equity)>0);
  record('authenticated live valuation after all positions closed');
  await assertUniqueExecutions(federatedContext.request,token);
  record('all executed commands have exactly one persisted order and deal');
  assert.equal(pageErrors.length,0,'no uncaught browser exceptions');
  record('browser runtime without uncaught errors');
  await federatedContext.close();
  report.outcome='PASS';report.checks=checks;
  fs.writeFileSync(process.env.PR72_E2E_REPORT,JSON.stringify(report,null,2),{mode:0o600});
  console.log('PR72_E2E_PASS',JSON.stringify({checks:checks.length,
    backendSha:report.backendSha,frontendSha:report.frontendSha,providerLive:true}));
} catch(error) {
  await finishFailure(error);
} finally {
  await browser.close();
}
