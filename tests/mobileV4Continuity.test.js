import test from 'node:test';
import assert from 'node:assert/strict';
import {readMobileSizingPreference,mobileSizingPreferenceKey,mobilePreciseChartEdit} from '../src/utils/mobileV4Preferences.js';
import {recoveryReference,findMobileExecutionOutcome} from '../src/utils/mobileExecutionRecovery.js';

test('sizing preferences are scoped to account/instrument and tolerate unavailable storage',()=>{
  assert.notEqual(mobileSizingPreferenceKey('a','EURUSD'),mobileSizingPreferenceKey('b','EURUSD'));
  assert.notEqual(mobileSizingPreferenceKey('a','EURUSD'),mobileSizingPreferenceKey('a','BTCUSD'));
  assert.equal(readMobileSizingPreference({getItem:()=>{throw Error();}},'x',0.1).amount,'0.1');
  assert.deepEqual(readMobileSizingPreference({getItem:()=>JSON.stringify({mode:'riskUSD',amount:'51.23',orderType:'stop',baseLots:0.1})},'x'),{mode:'riskUSD',amount:'51.23',orderType:'stop',baseLots:0.1});
});
test('precise chart editing is local, tick-normalized and cannot move filled entry',()=>{
  const draft={objectType:'position',kind:'sl',objectId:'p',proposedPrice:1.1};
  const next=mobilePreciseChartEdit(draft,'1.120923',{tickSize:0.00001});
  assert.equal(next.proposedPrice,1.12092);
  assert.equal(draft.proposedPrice,1.1);
  for(const value of ['',null,'abc','0','-1']) assert.equal(mobilePreciseChartEdit(draft,value,{tickSize:0.01}),null);
  assert.equal(mobilePreciseChartEdit({...draft,kind:'entry'},'1.12',{tickSize:0.00001}),null);
});
test('legacy recovery requires an exact account, placement prefix and matching response',async()=>{
  const saved = JSON.stringify({accountId:'a',clientOrderId:'pending-1797408000000-qwx183'});
  const recovery = recoveryReference('a',saved);
  assert.equal(recovery.scope,'PENDING_CREATE');
  assert.equal(recoveryReference('b',saved),null);
  for(const item of [null,{clientOrderId:'different'},{accountId:'b'},{scope:'MARKET_OPEN'}]) {
    const commands={executionStatus:async()=>item && {...recovery,state:'EXECUTED',...item}};
    assert.equal(await findMobileExecutionOutcome({recovery,commands,current:()=>true}),'CONFLICT');
  }
});
