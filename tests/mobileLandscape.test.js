import test from 'node:test';
import assert from 'node:assert/strict';
import { isLandscapePhone, hasCompactPhoneScreen } from '../src/hooks/useMobileLandscape.js';

function device(width, height, options = {}) {
  const { touch = true, hover = false, fullscreen = false, orientation, viewport = [width, height] } = options;
  return {
    innerWidth:viewport[0], innerHeight:viewport[1],
    screen:{width, height, orientation:{type:orientation}},
    navigator:{maxTouchPoints:touch ? 5 : 0},
    document:{fullscreenElement:fullscreen ? {} : null},
    matchMedia:query => ({matches:query === '(pointer: coarse)' ? touch : hover}),
  };
}

test('landscape requires a touch phone, physical screen and a wide layout', () => {
  for (const [w,h] of [[667,375],[740,360],[800,360],[812,375],[844,390],[852,393],[932,430]]) {
    assert.equal(isLandscapePhone(device(w,h)), true);
    assert.equal(isLandscapePhone(device(h,w)), false);
    assert.equal(hasCompactPhoneScreen(device(w,h)), true);
    assert.equal(isLandscapePhone(device(w,h,{touch:false})), false);
    assert.equal(isLandscapePhone(device(w,h,{hover:true})), false);
    assert.equal(isLandscapePhone(device(w,h,{fullscreen:true})), false);
  }
  for (const [w,h] of [[768,1024],[1024,768],[1180,820],[1280,720],[1920,1080]]) {
    assert.equal(isLandscapePhone(device(w,h,{viewport:[800,360]})),false);
  }
});

test('only identified phones get landscape on larger compact screens', () => {
  const large = device(960,520);
  assert.equal(isLandscapePhone(large),false);
  large.navigator.userAgent = 'Android 15; Mobile';
  assert.equal(isLandscapePhone(large),true);
  large.navigator.userAgent = 'Android 15; Tablet';
  assert.equal(isLandscapePhone(large),false);
  large.navigator.userAgentData = {mobile:true};
  assert.equal(isLandscapePhone(large),true);
  large.screen.height = 600;
  assert.equal(isLandscapePhone(large),false);
});

test('keyboard, browser chrome and iOS portrait screen dimensions', () => {
  assert.equal(isLandscapePhone(device(390,844,{viewport:[390,250]})),false);
  assert.equal(isLandscapePhone(device(844,390,{viewport:[844,180]})),true);
  for(const orientation of ['landscape-primary','landscape-secondary']) {
    assert.equal(isLandscapePhone(device(390,844,{viewport:[844,292],orientation})),true);
  }
  const safari = device(375,812,{viewport:[812,280]});
  safari.navigator.maxTouchPoints = 0;
  safari.ontouchstart = null;
  safari.orientation = -90;
  assert.equal(isLandscapePhone(safari), true);
  safari.document.webkitFullscreenElement = {};
  assert.equal(isLandscapePhone(safari), false);
});
