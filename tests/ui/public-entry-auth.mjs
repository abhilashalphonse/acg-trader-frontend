import assert from 'node:assert/strict';
import process from 'node:process';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {mkdir} from 'node:fs/promises';
import {chromium,webkit,devices} from 'playwright';
const ios=process.env.ACG_TEST_WEBKIT==='1';
const origin='http://127.0.0.1:5198';
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5198','--strictPort'],{
 env:{...process.env,VITE_ACG_EXECUTION_V4_ENABLED:'true',VITE_ACG_SUPABASE_AUTH_ENABLED:'true',
 VITE_ACG_TRADER_API_BASE:'http://127.0.0.1:65534',VITE_ACG_TRADER_WS_URL:'ws://127.0.0.1:65534'},stdio:'ignore'});
let browser;
try{
 let ready=false;
 for(let i=0;i<75;i++){if(server.exitCode!==null)throw Error('Vite stopped');try{if((await fetch(origin+'/acg-landing-v6.html')).ok){ready=true;break;}}catch{}await delay(250);}
 assert.ok(ready);
 browser=ios?await webkit.launch({headless:true}):await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
 await mkdir('artifacts',{recursive:true});
 for(const width of (ios?[390]:[320,390,1440])){
  const page=await browser.newPage(ios?{...devices['iPhone 13'],reducedMotion:'reduce'}:{viewport:{width,height:width===320?640:880},isMobile:width<500,hasTouch:width<500,reducedMotion:'reduce'});
  const shotPrefix=ios?'artifacts/public-entry-ios-':'artifacts/public-entry-';
  try{
   // UI-only: no real authentication submissions or provider credentials.
   await page.route('https://*.supabase.co/**',route=>route.abort());
   const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'No horizontal overflow');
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
   await login.click();
   await page.getByRole('heading',{name:'Welcome back.'}).waitFor();
   assert.equal(new URL(page.url()).pathname,'/login');
   await page.getByLabel('Email',{exact:true}).waitFor();
   await fit();
   if(width<500){
    const bounds=await page.getByLabel('Email',{exact:true}).boundingBox();
    assert.ok(bounds && bounds.y<340,'Mobile login form begins above the fold');
    assert.equal(await page.getByLabel('Email',{exact:true}).evaluate(el=>getComputedStyle(el).fontSize),'16px');
   }
   await page.screenshot({path:shotPrefix+'login-'+width+'.png'});
   await page.getByRole('button',{name:'Create an account'}).click();
   await page.getByRole('heading',{name:'Create your account.'}).waitFor();
   assert.equal(new URL(page.url()).pathname,'/signup');
   assert.equal(new URL(page.url()).search,'');
   await page.reload({waitUntil:'domcontentloaded'});
   await page.getByRole('heading',{name:'Create your account.'}).waitFor();
   assert.equal(new URL(page.url()).searchParams.has('acg_onboarding_audit'),false);
   await fit();
   await page.screenshot({path:shotPrefix+'signup-'+width+'.png'});
   await page.goBack();
   await page.getByRole('heading',{name:'Welcome back.'}).waitFor();
   await page.getByRole('button',{name:'Forgot password?'}).click();
   await page.getByRole('heading',{name:'Reset your password'}).waitFor();
   assert.equal(new URL(page.url()).pathname,'/forgot-password');
   await page.getByRole('link',{name:'Continue as guest'}).click();
   await page.locator('[data-acg-guest-workspace="true"]').waitFor({timeout:25000});
   await page.locator('[data-acg-gated="account"]').click();
   await page.getByText('Tenant ID / identifier',{exact:true}).waitFor({timeout:25000});
   assert.equal(new URL(page.url()).pathname,'/login/broker');
   await fit();
   await page.getByRole('link',{name:'Back to charts'}).click();
   await page.locator('[data-acg-guest-workspace="true"]').waitFor({timeout:25000});
  }finally{await page.close();}
 }
 console.log(ios?'IPHONE_WEBKIT_EMULATED_ENTRY_PASS':'PUBLIC_ENTRY_AUTH_DESKTOP_MOBILE_PASS');
}finally{await browser?.close();server.kill('SIGTERM');}
