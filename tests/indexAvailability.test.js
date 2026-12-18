import test from 'node:test';
import assert from 'node:assert/strict';
import { isReleasedIndexOrOtherMarket } from '../src/utils/indexAvailability.js';
import { selectV4Markets } from '../src/utils/v4MarketsDiscovery.js';

const approved = ['US500','US100','US30','US2000','GER40','JPN225','AUS200'];
const held = ['UK100','FRA40','EU50','ESP35','NETH25','SWI20','HK50','VIX',
  'CHINA50','INDIA50','KOR200','IT40','SG30','UNKNOWN'];
const market = symbol => ({symbol, assetClass:'INDEX', status:'ACTIVE', executionEnabled:true, chartEnabled:true});
test('only audited tradable indices reach the category, search and saved list', () => {
  const markets = [...approved,...held].map(market).filter(isReleasedIndexOrOtherMarket);
  assert.deepEqual(selectV4Markets({markets,category:'indices'}).map(x=>x.symbol).sort(),[...approved].sort());
  for (const search of held) assert.equal(selectV4Markets({markets,search}).length,0);
  assert.equal(selectV4Markets({markets,category:'favorites',watched:held}).length,0);
  for (const change of [{chartEnabled:false},{executionEnabled:false},{status:'HALTED'}])
    assert.equal(isReleasedIndexOrOtherMarket({...market('US500'), ...change}),false);
  assert.equal(isReleasedIndexOrOtherMarket({assetClass:'FOREX',symbol:'EURUSD'}),true);
});
