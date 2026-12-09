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
