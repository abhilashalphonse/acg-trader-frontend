import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GUEST_TIMEFRAMES,shouldUseGuestMarketWorkspace} from '../src/public/guestMarkets.js';
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('guest entry is isolated from explicit login, federation, and account routes',()=>{
 assert.equal(shouldUseGuestMarketWorkspace('/terminal',''),true);
 for(const path of ['/','/auth/callback','/terminal/login','/account','/login/broker','/login/funded'])assert.equal(shouldUseGuestMarketWorkspace(path,''),false);
 for(const query of ['?acg_login=1','?acg_connect_prop=1','?ticket=abc','?acg_ticket=abc','?acg_terminal=1','?acg_auth=signup','?acg_v4_audit=0','?acg_mobile_audit=1','?acg_onboarding_audit=1','?acg_dock_audit=1','?acg_landing_audit=1'])
   assert.equal(shouldUseGuestMarketWorkspace('/terminal',query),false,query);
});
test('public charts use real display API and contain no bundled sample generator',()=>{
 const guest=source('src/components/public/GuestMarketWorkspace.jsx');
 assert.doesNotMatch(guest,/makeGuestCandles|guestCandles=|SAMPLE CHART DATA/);
 assert.doesNotMatch(source('src/public/guestMarkets.js'),/Math\.sin|makeGuestCandles|GUEST_MARKETS/);
 assert.match(guest,/publicAccess/);
 assert.match(guest,/PUBLIC_\s*'\s*\+/);
 assert.match(source('src/api/publicMarket.js'),/\/v1\/public\/market/);
 assert.match(source('src/api/publicMarket.js'),/credentials:'omit'/);
 assert.match(source('src/public/usePublicMarketFeed.js'),/EventSource/);
 assert.match(source('src/components/TradingChart.jsx'),/!guestCandles && !publicAccess && <ChartAlertsOverlay/);
 assert.deepEqual(GUEST_TIMEFRAMES.map(x=>x.key),['M1','M5','M15','M30','H1','H4','D1','W1']);
});
