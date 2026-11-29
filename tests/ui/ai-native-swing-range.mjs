import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

// Mounted native range drawing acceptance. Historical OHLC comes exclusively from
// the normal chart candle route. Any AI generation/draw/trade call is denied.
const origin='http://127.0.0.1:5174';
const bullishRows=[[105,108,103,106],[104,106,100,103],[105,110,104,109],[110,115,109,114],[115,120,114,118],[116,118,112,115],[114,116,111,113],[113,115,110,112]];
const rowsFor=bearish=>bearish?bullishRows.map(([o,h,l,c])=>[220-o,220-l,220-h,220-c]):bullishRows;
const steps={'1m':60,'5m':300,'15m':900,'30m':1800,'1h':3600,'4h':14400,'1d':86400,'1w':604800};
const scale=v=>Number((1.1173+(v-110)*.0001).toFixed(5));
const common={contractVersion:'restricted-pilot-v1',mode:'WORKSPACE_CHAT',executionAllowed:false};
const clock=Date.now();
const browser=await chromium.launch({headless:true,channel:'chrome',args:['--no-sandbox']});
await mkdir('artifacts',{recursive:true});
try{
 for(const mobile of [false,true])for(const bearish of [false,true]){
  const pattern=rowsFor(bearish),prefixLength=90;
  // Match the normal populated chart history. A short 15-bar series can be
  // fitted against the left edge and clip the earliest anchor after resize.
  const rows=[...Array.from({length:prefixLength},()=>pattern[0]),...pattern];
  const page=await browser.newPage({viewport:mobile?{width:393,height:852}:{width:1440,height:900},isMobile:mobile,hasTouch:mobile,reducedMotion:'no-preference'});
  const errors=[],unexpected=[],byTimeframe=new Map();
  let revision=0,grants=0;
  page.on('pageerror',e=>errors.push(e.message));
  const json=(route,body,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':origin,'access-control-allow-credentials':'true','access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'GET,POST,OPTIONS'},body:JSON.stringify(body)});
  await page.route('http://127.0.0.1:65534/**',async route=>{
   const req=route.request(),url=new URL(req.url()),path=url.pathname;
   if(req.method()==='OPTIONS')return json(route,{},204);
   if(path==='/v1/auth/refresh'&&req.method()==='POST')return json(route,{error:{code:'UNAUTHENTICATED'}},401);
   if(path==='/v1/market/candles'&&req.method()==='GET'){
    const tf=url.searchParams.get('timeframe'),step=steps[tf];
    if(!step||url.searchParams.has('before'))return json(route,{candles:[],pagination:{hasMore:false}});
    const end=Math.floor(clock/1000/step)*step-7*86400;
    const candles=rows.map(([o,h,l,c],i)=>({time:end-(rows.length-i)*step,open:scale(o),high:scale(h),low:scale(l),close:scale(c),complete:true,synthetic:false,stateVersion:1}));
    if(url.searchParams.get('symbol')==='EURUSD')byTimeframe.set(tf,candles);
    return json(route,{candles,pagination:{hasMore:false}});
   }
   if(path.startsWith('/v1/ai/pilot/')){
    assert.equal(req.headers().authorization,'Bearer synthetic-browser-only');
    const b=req.postDataJSON();
    if(path.endsWith('/status'))return json(route,{...common,model:'gpt-6-luna',revision,chartDrawingEnabled:true});
    if(path.endsWith('/grant')){assert.equal(b.expectedRevision,revision);grants++;return json(route,{...common,revision:++revision});}
    unexpected.push(path);return json(route,{error:{code:'UNEXPECTED_AI_CALL'}},403);
   }
   if(req.method()!=='GET'){unexpected.push(path);return json(route,{},403);}
   return json(route,{});
  });
  await page.goto(origin+(mobile?'/mobile-audit-browser.html?agent_drawing_review=1':'/v4-positions-audit.html?public_review=1&acg_v4_audit=1&acg_ai_preview=1&agent_drawing_review=1'));
  if(mobile){await page.getByRole('button',{name:'Open terminal menu'}).click();await page.getByRole('menuitem',{name:'ACG AI preview'}).click();}
  else await page.getByRole('button',{name:'Open ACG AI preview'}).click();
  const panel=page.locator(mobile?'[data-mobile-ai-inline]':'[data-ai-chat-preview]');
  const input=panel.getByRole('textbox',{name:'Message ACG AI'}),send=panel.getByRole('button',{name:'Send message'});
  const cursor=page.locator('.acg-agent-cursor.is-visible .acg-agent-cursor-image');
  const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('acg-trader-drawings-v3:EURUSD')||'[]'));
  await input.waitFor();
  await page.locator('.acg-agent-cursor-surface').waitFor();
  await page.waitForFunction(()=>performance.getEntriesByType('resource').some(e=>e.name.includes('/v1/market/candles')));
  // TradingChart schedules resize settling at 60/180/360 ms.
  await page.waitForTimeout(450);
  const shape=(kind,type,i,j,upper,lower,label)=>({kind,type,i:i+prefixLength,j:j+prefixLength,upper,lower,label});
  const swingOrigin=bearish?120:100,swingTerminal=bearish?100:120;
  const direction=bearish?'Bearish':'Bullish';
  const cases=[
   ['Draw Fibonacci retracement','Marked 1 Fibonacci retracement drawings',[shape('FIBONACCI','fibonacci',1,4,swingOrigin,swingTerminal,direction+' Fibonacci')]],
   ['Draw premium and discount zones','Marked 3 premium/discount range drawings',[shape('PREMIUM','rectangle',1,7,120,110,'Premium zone'),shape('DISCOUNT','rectangle',1,7,110,100,'Discount zone'),shape('EQUILIBRIUM','hline',1,1,110,110,'Equilibrium 50%')]],
   ['Draw equilibrium level','Marked 1 equilibrium levels',[shape('EQUILIBRIUM','hline',1,1,110,110,'Equilibrium 50%')]],
   ['Mark swing range','Marked 1 swing ranges',[shape('SWING_RANGE','rectangle',1,7,120,100,direction+' swing range')]]
  ];
  for(const [question,message,expected] of cases){
   await input.fill(question);await send.click();
   await cursor.waitFor({state:'visible',timeout:15000});
   await panel.getByText(message,{exact:false}).waitFor({timeout:15000});
   const stored=await read();
   assert.equal(stored.length,expected.length,question);
   const frame=Object.keys(steps).find(tf=>({M1:'1m',M5:'5m',M15:'15m',M30:'30m',H1:'1h',H4:'4h',D1:'1d',W1:'1w'}[stored[0].sourceTimeframe]||stored[0].sourceTimeframe)===tf);
   const candles=byTimeframe.get(frame);assert.ok(candles,frame);
   assert.equal(new Set(stored.map(d=>d.actionId)).size,1);
   for(const [i,d] of stored.entries()){
    const e=expected[i];
    assert.equal(d.aiKind,e.kind);assert.equal(d.type,e.type);assert.equal(d.text,e.label);assert.equal(d.createdBy,'ai');
    assert.equal(d.a.time,candles[e.i].time,question+' '+d.text+' start index '+candles.findIndex(b=>b.time===d.a.time));assert.ok(Math.abs(d.a.price-scale(e.upper))<1e-10);
    assert.equal(d.b.time,candles[e.j].time,question+' '+d.text+' end index '+candles.findIndex(b=>b.time===d.b.time));assert.ok(Math.abs(d.b.price-scale(e.lower))<1e-10);
    if(d.type==='fibonacci'){
     const levels=page.locator('[data-ai-fibonacci-level]');
     await levels.first().waitFor({state:'attached'});
     assert.equal(await levels.count(),7);
     for(const ratio of [0,0.236,0.382,0.5,0.618,0.786,1]){
      const level=page.locator('[data-ai-fibonacci-level="'+ratio+'"]');
      const p=Number(await level.getAttribute('data-ai-fibonacci-price'));
      assert.ok(Math.abs(p-(scale(swingTerminal)+(scale(swingOrigin)-scale(swingTerminal))*ratio))<1e-10,'retracement '+ratio);
      assert.ok((await level.textContent()).includes(Math.round(ratio*1000)/10+'%'));
     }
    }else{
     const label=page.locator('[data-ai-drawing-label="'+d.id+'"]');
     await label.waitFor({state:'attached'});assert.equal(await label.textContent(),e.label);
    }
   }
   await cursor.waitFor({state:'detached'});
   await input.fill('Undo the last AI drawing batch');await send.click();
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('acg-trader-drawings-v3:EURUSD')||'[]').length===0);
   assert.deepEqual(await read(),[]);
  }
  assert.equal(grants,cases.length);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS '+(mobile?'mobile':'desktop')+' '+direction+' Fibonacci, zones, equilibrium and swing range with exact anchors, native labels and undo without provider calls');
  await page.close();
 }
}finally{await browser.close();}
