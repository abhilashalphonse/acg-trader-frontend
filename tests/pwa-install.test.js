import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('installed ACG Trader launches the terminal in standalone mode',()=>{
 const m=JSON.parse(read('public/manifest.webmanifest'));
 assert.equal(m.start_url,'/terminal');assert.equal(m.display,'standalone');assert.equal(m.scope,'/');
 for(const icon of m.icons)assert.ok(existsSync(new URL('../public'+icon.src,import.meta.url)));
 for(const file of ['index.html','public/acg-landing-v6.html']){
  const html=read(file);assert.match(html,/rel="manifest" href="\/manifest.webmanifest"/);assert.match(html,/apple-touch-icon/);assert.match(html,/apple-mobile-web-app-capable/);
 }
});

test('native-sized PNG icons and safe-area viewport are present',()=>{
 const manifest=JSON.parse(read('public/manifest.webmanifest'));
 for(const size of [180,192,512]){
  const data=readFileSync(new URL('../public/icons/acg-'+size+'.png',import.meta.url));
  assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(data.readUInt32BE(16),size);
  assert.equal(data.readUInt32BE(20),size);
  if(size!==180)assert.ok(manifest.icons.some(icon=>icon.src==='/icons/acg-'+size+'.png' && icon.sizes===size+'x'+size && icon.type==='image/png'));
 }
 for(const file of ['index.html','public/acg-landing-v6.html']){
  const html=read(file);
  assert.match(html,/viewport-fit=cover/);
  assert.doesNotMatch(html,/user-scalable=no|maximum-scale=1/);
  assert.match(html,/apple-touch-icon" sizes="180x180" href="\/icons\/acg-180\.png"/);
 }
 assert.match(read('src/components/public/GuestMarketWorkspace.css'),/safe-area-inset-top/);
 assert.match(read('src/components/public/GuestMarketWorkspace.css'),/safe-area-inset-bottom/);
 assert.match(read('src/styles/acg-pure-black.css'),/\.acg-mobile-safe-shell\{.*safe-area-inset-left.*safe-area-inset-right/);
});
