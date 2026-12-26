import assert from 'node:assert/strict';
import process from 'node:process';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
import {createPublicMarketFixture} from './public-market-fixture.mjs';
const ios=process.env.ACG_TEST_WEBKIT==='1';
const origin='http://127.0.0.1:5198';
const publicFixture=createPublicMarketFixture(origin);
// Exercise a production build, not Vite's on-demand module/HMR graph.
const env={...process.env,VITE_ACG_EXECUTION_V4_ENABLED:'true',VITE_ACG_SUPABASE_AUTH_ENABLED:'true',
 VITE_ACG_TRADER_API_BASE:'http://127.0.0.1:65534',VITE_ACG_TRADER_WS_URL:'ws://127.0.0.1:65534'};
const build=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build'],{env,stdio:'inherit'});
assert.equal(build.status,0,'Production build must succeed');
// Isolated real HTTP response, no real credentials or market-data service.
// The actual AuthProvider still performs its normal session bootstrap.
const forbidden=[];
let refreshes=0;
let unavailable=false;
let holdRefresh=false;
const held=new Set();
const releaseHeld=()=>{holdRefresh=false;for(const finish of held)finish();held.clear();};
const api=createServer((req,res)=>{
 if(publicFixture.serve(req,res))return;
 const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true',
  'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'x-acg-refresh, authorization, content-type',
  'Content-Type':'application/json','Cache-Control':'no-store'};
 const path=new URL(req.url,'http://127.0.0.1:65534').pathname;
 if(path!=='/v1/auth/refresh'){
  forbidden.push(req.method+' '+path);res.writeHead(404,cors);return res.end('{}');
 }
 if(req.method==='OPTIONS'){res.writeHead(204,cors);return res.end();}
 if(req.method!=='POST'){forbidden.push(req.method+' '+path);res.writeHead(405,cors);return res.end('{}');}
 refreshes++;
 const status=unavailable?503:401;
 const finish=()=>{if(res.destroyed||res.writableEnded)return;res.writeHead(status,cors);res.end(JSON.stringify({error:{code:status===503?'UNAVAILABLE':'UNAUTHENTICATED',message:status===503?'Test API unavailable':'No session'}}));};
 if(holdRefresh){held.add(finish);res.once('close',()=>held.delete(finish));}else finish();
});
await new Promise((resolve,reject)=>{api.once('error',reject);api.listen(65534,'127.0.0.1',resolve);});
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','5198','--strictPort'],{env,stdio:'ignore'});
let browser;
try{
 let ready=false;
 for(let i=0;i<75;i++){if(server.exitCode!==null)throw Error('Production preview stopped');try{if((await fetch(origin+'/acg-landing-v6.html')).ok){ready=true;break;}}catch{}await delay(250);}
 assert.ok(ready);
 browser=ios?await webkit.launch({headless:true}):await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
 await mkdir('artifacts',{recursive:true});
 for(const width of (ios?[390]:[320,390,1440])){
  const page=await browser.newPage(ios?{...devices['iPhone 13'],reducedMotion:'reduce'}:{viewport:{width,height:width===320?640:880},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce'});
  const shotPrefix=ios?'artifacts/public-entry-ios-':'artifacts/public-entry-';
  const errors=[],failed=[],sockets=[],guestExternal=[];
  let checkingGuest=false;
  let stage='initial';
  const mark=label=>{stage=label;console.log('PUBLIC_ENTRY_STAGE',ios?'webkit':'chrome',width,label);};
  page.on('pageerror',error=>errors.push(error.message.slice(0,200)));
  page.on('crash',()=>errors.push('Browser page crashed'));
  page.on('requestfailed',request=>{const url=new URL(request.url());if(url.origin===origin||url.port==='65534')failed.push(url.pathname+' '+request.failure()?.errorText);});
  page.on('websocket',socket=>sockets.push(new URL(socket.url()).pathname));
  page.on('request',req=>{const url=new URL(req.url());if(checkingGuest&&url.origin!==origin&&url.port!=='65534'&&/^https?:$/.test(url.protocol)){
    // Existing optional typography is not instrument artwork. Keep the
    // exception limited to Google font CSS and font resources, not images,
    // provider requests, scripts or any other third-party dependency.
    const optionalFont=(url.hostname==='fonts.googleapis.com'&&req.resourceType()==='stylesheet')||(url.hostname==='fonts.gstatic.com'&&req.resourceType()==='font');
    if(!optionalFont)guestExternal.push(url.hostname+' '+req.resourceType());
   }});
  const guest=page.locator('[data-acg-guest-workspace="true"]');
  const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'No horizontal overflow');
  const guestReady=async()=>{
   await guest.waitFor({state:'visible',timeout:25000});
   await guest.locator('canvas').first().waitFor({state:'visible',timeout:25000});
   assert.equal(new URL(page.url()).pathname,'/terminal');
   assert.equal(new URL(page.url()).search,'');
   await guest.locator('[data-acg-chart-history-ready="true"]').waitFor({state:'visible',timeout:25000});
   assert.equal(await guest.getByText('SAMPLE CHART DATA').count(),0);
   await guest.locator('[data-acg-local-sample-icon]').first().waitFor({state:'visible'});
   await guest.locator('[data-acg-public-quote]').waitFor({state:'visible'});
   await page.waitForFunction(()=>document.querySelector('[data-acg-public-market-status]')?.textContent==='Live');
   await fit();
   if(width<500){const chartBox=await guest.locator('.acg-guest-chart').boundingBox();assert.ok(chartBox&&chartBox.height>=250,'Mobile chart fills usable viewport');}
  };
  const follow=async(link,path)=>{
   // Wait explicitly for the destination document and then its actual React UI,
   // rather than waiting on Playwright's implicit scheduled-navigation/load barrier.
   await Promise.all([page.waitForURL(origin+path,{waitUntil:'domcontentloaded',timeout:25000}),link.click({noWaitAfter:true})]);
  };
  try{
   // UI-only: no real authentication submissions or provider credentials.
   await page.route('https://*.supabase.co/**',route=>route.abort());
   // Cold launch is the actual manifest start URL. Check independently of auth navigation.
   mark('cold terminal launch while session verification is held');
   checkingGuest=true;
   holdRefresh=true;
   const before=refreshes;
   await page.goto(origin+'/terminal',{waitUntil:'domcontentloaded'});
   await guestReady();
   for(let i=0;i<80&&refreshes===before;i++)await delay(25);
   assert.ok(refreshes>before && held.size>0,'Guest chart must render before session verification responds');
   assert.equal(await guest.getByRole('button',{name:'Select market'}).count(),1);
   const initialQuote=await guest.locator('[data-acg-public-quote]').textContent();
   await page.waitForFunction(previous=>document.querySelector('[data-acg-public-quote]')?.textContent!==previous,initialQuote,{timeout:10000});
   for(const name of [/Gold/,/Bitcoin/,/Euro/]){
    await guest.getByRole('button',{name:'Select market'}).click();
    await guest.getByRole('group',{name:'Select instrument'}).getByRole('button',{name}).click();
    await guestReady();
   }
   releaseHeld();
   await guestReady();
   checkingGuest=false;
   mark('landing');
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   await page.waitForURL(origin+'/');
   const manifest=await page.evaluate(async()=>await (await fetch('/manifest.webmanifest')).json());
   assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/terminal');
   for(const size of [180,192,512]){
    const dimensions=await page.evaluate(size=>new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve([img.naturalWidth,img.naturalHeight]);img.onerror=reject;img.src='/icons/acg-'+size+'.png';}),size);
    assert.deepEqual(dimensions,[size,size]);
   }
   await page.locator('.acg-cinema-primary').waitFor();
   assert.equal(await page.locator('.acg-cinema-primary').getAttribute('href'),'/terminal');
   assert.equal(await page.locator('.acg-cinema-secondary').getAttribute('href'),'/signup');
   await fit();
   await page.screenshot({path:shotPrefix+'home-'+width+'.png'});
   const login=width<500?page.locator('.mobile-quick-login'):page.locator('.header-actions .btn-text');
   mark('login');
   await follow(login,'/login');
   await page.getByRole('heading',{name:'Welcome back.'}).waitFor();
   assert.equal(new URL(page.url()).pathname,'/login');
   await page.getByLabel('Email',{exact:true}).waitFor();
   await fit();
   if(width<500){
    // WebKit can briefly report the previous document's viewport after navigation.
    await page.waitForFunction(() => window.innerWidth < 500 && document.querySelector('.acg-auth-switch')?.offsetWidth > 0);
    await page.evaluate(() => document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(() => resolve()))));
    const bounds=await page.getByLabel('Email',{exact:true}).boundingBox();
    assert.ok(bounds && bounds.y<340,'Mobile login form begins above the fold');
    assert.equal(await page.getByLabel('Email',{exact:true}).evaluate(el=>getComputedStyle(el).fontSize),'16px');
   }
   await page.screenshot({path:shotPrefix+'login-'+width+'.png'});
   mark('account switch');
   const current=page.locator('.acg-auth-switch [aria-current=page]');
   const password=page.getByLabel('Password',{exact:true});
   const accountLink=name=>page.getByRole('link',{name,exact:true});
   assert.equal((await current.innerText()).trim(),'ACG Trader Login');
   const funded=accountLink('Log in with ACG Funded');
   const changeProvider=accountLink('Change provider');
   const fundedHeading=page.getByRole('heading',{name:'ACG Funded',exact:true});
   assert.equal(await page.locator('.acg-auth-switch a').count(),2);
   assert.equal(await funded.count(),0);
   await password.fill('fixture-only');
   await page.getByRole('button',{name:'Show password'}).click();
   assert.equal(await password.getAttribute('type'),'text');
   await follow(accountLink('Broker / Prop Firm'),'/login/broker');
   await page.getByLabel('Provider ID',{exact:true}).waitFor();
   assert.equal((await current.innerText()).trim(),'Broker / Prop Firm');
   assert.equal(await password.inputValue(),'');
   assert.equal(await password.getAttribute('type'),'password');
   await page.getByRole('button',{name:'Where to find your provider ID'}).click();
   assert.ok(await page.locator('#tenant-help').isVisible());
   assert.ok(await funded.isVisible());
   assert.equal(await page.getByRole('switch').count(),0);
   await password.fill('broker-only');
   await follow(funded,'/login/funded');
   await page.getByLabel('Trading Account ID',{exact:true}).waitFor();
   assert.equal((await current.innerText()).trim(),'Broker / Prop Firm');
   assert.ok(await fundedHeading.isVisible());
   assert.equal(await password.inputValue(),'');
   assert.equal(await page.getByLabel('Provider ID',{exact:true}).count(),0);
   assert.equal(await page.locator('#tenant-help').count(),0);
   await page.reload({waitUntil:'domcontentloaded'});
   await changeProvider.waitFor();
   assert.ok(await fundedHeading.isVisible());
   await follow(changeProvider,'/login/broker');
   await page.getByLabel('Provider ID',{exact:true}).waitFor();
   assert.ok(await funded.isVisible());
   assert.equal(await page.getByRole('switch').count(),0);
   await follow(accountLink('ACG Trader Login'),'/login');
   await page.getByLabel('Email',{exact:true}).waitFor();
   assert.equal(await password.inputValue(),'');
   await page.locator('summary').click();
   assert.ok(await accountLink('Account security').isVisible());
   await page.locator('summary').click();
   mark('signup');
   await page.getByRole('button',{name:'Create an account'}).click();
   await page.getByRole('heading',{name:'Create your account.'}).waitFor();
   assert.equal(new URL(page.url()).pathname,'/signup');
   assert.equal(new URL(page.url()).search,'');
   await page.reload({waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:'Create your account.'}).waitFor();
   assert.equal(new URL(page.url()).searchParams.has('acg_onboarding_audit'),false);
   await fit();
   await page.screenshot({path:shotPrefix+'signup-'+width+'.png'});
   mark('browser back');
   await page.goBack({waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:'Welcome back.'}).waitFor();
   mark('password recovery');
   await page.getByRole('button',{name:'Forgot password?'}).click();
   await page.getByRole('heading',{name:'Reset your password'}).waitFor();
   assert.equal(new URL(page.url()).pathname,'/forgot-password');
   mark('recovery to guest');
   await page.evaluate(()=>{window.__acgEntryDocument='same-document';});
   await follow(page.getByRole('link',{name:'Continue as guest'}),'/terminal');
   await guestReady();
   assert.equal(await page.evaluate(()=>window.__acgEntryDocument),'same-document','Auth to terminal must reuse the document');
   await page.screenshot({path:shotPrefix+'guest-'+width+'.png'});
   mark('guest to authorized broker login');
   await follow(page.locator('[data-acg-gated="account"]'),'/login/broker');
   await page.getByText('Provider ID',{exact:true}).waitFor({timeout:25000});
   assert.equal(new URL(page.url()).pathname,'/login/broker');
   await fit();
   mark('broker login to guest');
   await follow(page.getByRole('link',{name:'Back to charts'}),'/terminal');
   await guestReady();
   mark('returning user session restoration without guest flash');
   await page.evaluate(()=>{localStorage.setItem('acg-trader-terminal-session-present-v1','1');});
   holdRefresh=true;
   const beforeReturning=refreshes;
   await page.reload({waitUntil:'domcontentloaded'});
   await page.getByRole('status',{name:'Loading ACG Trader'}).waitFor({state:'visible'});
   for(let i=0;i<80&&refreshes===beforeReturning;i++)await delay(25);
   assert.ok(refreshes>beforeReturning&&held.size>0);
   assert.equal(await guest.count(),0,'Returning users must not see public charts during verification');
   releaseHeld();
   await guestReady();
   assert.equal(await page.evaluate(()=>localStorage.getItem('acg-trader-terminal-session-present-v1')),null,'Rejected session clears hint');
   mark('guest bootstrap with unavailable API');
   unavailable=true;
   await page.reload({waitUntil:'domcontentloaded'});
   await guestReady();
   // An offline returning user sees a recovery screen, not sample prices.
   await page.evaluate(()=>localStorage.setItem('acg-trader-terminal-session-present-v1','1'));
   await page.reload({waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:'Reconnect to your workspace'}).waitFor();
   assert.equal(await guest.count(),0);
   unavailable=false;
   await page.getByRole('button',{name:'Reconnect',exact:true}).click({noWaitAfter:true});
   await guestReady();
   assert.deepEqual(errors,[],'No uncaught browser errors');
   assert.deepEqual(sockets,[],'Guest must never subscribe to trading WebSockets');
   assert.deepEqual(forbidden,[],'No account APIs or private market APIs may be requested by guests');
   assert.deepEqual(guestExternal,[],'Guest chart artwork must not depend on third-party network requests');
   assert.deepEqual(publicFixture.violations,[],'Public requests are GET-only and carry no credentials');
   assert.ok(publicFixture.calls.some(x=>x.endsWith('/candles'))&&publicFixture.sentUpdates>0,'History and stream exercised');
  }catch(error){
   console.error('PUBLIC_ENTRY_FAILURE',JSON.stringify({stage,url:new URL(page.url()).pathname,errors,failed,refreshes,forbidden}));
   // Only a test browser with no customer credentials is captured.
   try{console.error('PUBLIC_ENTRY_DOM',JSON.stringify(await page.evaluate(()=>({ready:document.readyState,title:document.title,text:document.body.innerText.slice(0,1200)}))));}catch{/* document not available */}
   try{await page.screenshot({path:shotPrefix+'failure-'+width+'.png',timeout:5000});}catch{/* page may not have committed */}
   throw error;
  }finally{releaseHeld();unavailable=false;await page.close();}
 }
 assert.ok(refreshes>0,'Session bootstrap must have reached the controlled HTTP API');
 console.log(ios?'IPHONE_WEBKIT_EMULATED_ENTRY_PASS':'PUBLIC_ENTRY_AUTH_DESKTOP_MOBILE_PASS');
}finally{releaseHeld();await browser?.close();server.kill('SIGTERM');api.closeAllConnections();api.close();}
