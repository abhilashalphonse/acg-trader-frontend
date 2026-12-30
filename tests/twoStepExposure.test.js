import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveLeverage, estimateRequiredMargin } from '../src/utils/tradingRisk.js';
import { deriveV4AffordableVolume } from '../src/utils/v4SliderSizing.js';
test('2-Step projection uses total margin and never relaxes lower leverage',()=>{
  const instrument={symbol:'XAUUSD',defaultLeverage:50,contractSize:100,quoteCurrency:'USD',minVolume:0.01,maxVolume:100,volumeStep:0.01};
  const account={leverage:100,currency:'USD',equity:5000,usedMargin:900,freeMargin:4100,capabilities:{exposureVersion:'ACG_2STEP_V3'}};
  assert.equal(estimateRequiredMargin(4000,0.1,instrument,account),1600);
  assert.equal(effectiveLeverage({...account,leverage:10},instrument),10);
  assert.equal(effectiveLeverage({...account,capabilities:{}},instrument),50);
  assert.equal(effectiveLeverage(account,{symbol:'EURUSD',defaultLeverage:100}),100);
  const max=()=>deriveV4AffordableVolume({account,instrument,pending:true,referencePrice:4000}).affordableLots;
  assert.equal(max(),0.1);
  instrument.commissionPerLot=1;
  assert.equal(max(),0.09);
});
