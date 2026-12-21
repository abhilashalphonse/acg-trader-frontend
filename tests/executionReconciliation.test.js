import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrderRecovery } from '../src/utils/executionReconciliation.js';
import { mobileRecoveryKey } from '../src/utils/mobileExecutionRecovery.js';
const accountId = 'a';
const clientOrderId = 'open-51b4e99b-67ea-42da-aee6-f0f7895c37cc';
const legacy = JSON.stringify({ accountId, clientOrderId });
const key = mobileRecoveryKey(accountId);

function fixture(t) {
  const values = new Map(), held = new Set(), views = [];
  const storage = () => ({
    getItem: k => values.get(k) ?? null,
    setItem: (k,v) => values.set(k,v), removeItem: k => values.delete(k),
  });
  const locks = () => ({ async request(k, opts, work) {
    if (held.has(k)) return work(null);
    held.add(k);
    try { return await work({}); } finally { held.delete(k); }
  } });
  function tab(overrides = {}) {
    const controller = createOrderRecovery({ accountId, storage, locks, notify:v=>views.push(v),
      current:()=>true, refresh:async()=>true, commands:{}, ...overrides });
    t.after(()=>controller.stop());
    return controller;
  }
  return { values, tab, views };
}

for (const n of [2,10]) test(n+' taps plus a second tab issue only one placement, with ID saved before send', async t=>{
  const { values,tab } = fixture(t);
  const a=tab(), b=tab(), gate=Promise.withResolvers();
  let calls=0;
  const input={clientOrderId,submit:async()=>{
    calls++;
    assert.equal(JSON.parse(values.get(key)).clientOrderId,clientOrderId);
    await gate.promise;
    return { order:{ accountId, clientOrderId, id:'o',type:'MARKET',status:'FILLED' } };
  }};
  const results=Promise.allSettled([...Array.from({length:n},()=>a.submit(input)),b.submit(input)]);
  gate.resolve();
  assert.equal((await results).filter(r=>r.status==='fulfilled').length,1);
  assert.equal(calls,1);
  assert.equal(values.has(key),false);
});

for (const code of ['NETWORK_ERROR','REQUEST_TIMEOUT','COMMAND_IN_PROGRESS','INVALID_RESPONSE','INTERNAL_ERROR','THIN_SUCCESS']) {
  test(code+' never replays and survives reopening until a fresh account snapshot',async t=>{
    const { values,tab }=fixture(t);
    const original=tab();
    let sends=0, checks=0, fresh=false;
    await assert.rejects(original.submit({clientOrderId,submit:async()=>{
      sends++;
      if(code==='THIN_SUCCESS') return {order:{}};
      throw Object.assign(new Error('lost'),{code});
    }}),{code:'EXECUTION_STATUS_UNKNOWN'});
    original.stop();
    const next=tab({commands:{executionStatus:async ref=>{checks++;return {...ref,state:'EXECUTED'}}},refresh:async()=>fresh});
    await Promise.all(Array.from({length:10},()=>next.check()));
    assert.equal(checks,1);
    assert.ok(values.has(key));
    fresh=true;
    await next.check();
    assert.equal(values.has(key),false);
    assert.equal(sends,1);
  });
}

test('backoff and manual checks only query status, failed reads and uncertain commits retain protection',async t=>{
  const { values,tab }=fixture(t);
  values.set(key,legacy);
  const states=['IN_PROGRESS','UNKNOWN','OFFLINE','UNKNOWN','UNKNOWN'];
  let calls=0,finals=0;
  const c=tab({commands:{
    executionStatus:async ref=>{
      const state=states[calls++];
      if(state==='OFFLINE') throw Error('unavailable');
      return {...ref,state,canFinalize:calls>3};
    },
    finalizeExecution:async ref=>{
      if(++finals===1) throw Error('commit unknown');
      return {...ref,state:'CONFIRMED_NOT_EXECUTED'};
    },
  }});
  for(let i=0;i<4;i++){await c.check();assert.equal(values.get(key),legacy);}
  await c.check();
  assert.equal(finals,2);
  assert.equal(values.has(key),false);
});

test('stale tab, switched account and late response cannot clear a newer intent',async t=>{
  const { values,tab }=fixture(t);
  values.set(key,legacy);
  const gate=Promise.withResolvers();
  const c=tab({commands:{executionStatus:async ref=>{await gate.promise;return {...ref,state:'EXECUTED'}}}});
  const checking=c.check();
  const next=legacy.replace('51b4','92b4');
  values.set(key,next);
  const b=tab({accountId:'b'});
  await b.check();
  gate.resolve();await checking;
  assert.equal(values.get(key),next);
  const switched=tab({commands:{executionStatus:async ref=>{switched.stop();return {...ref,state:'EXECUTED'}}}});
  await switched.check();
  assert.equal(values.get(key),next);
});

test('malformed, wrong scope, missing IDs and conflicts escalate and never issue a placement',async t=>{
  const {values,tab,views}=fixture(t);
  const c=tab({commands:{executionStatus:async ref=>({...ref,state:'CONFLICT'})}});
  for(const raw of ['','{','null','{}',JSON.stringify({accountId,clientOrderId:null}),legacy.replace('open-','close-'),legacy]){
    values.set(key,raw);await c.check();
    assert.ok(views.at(-1).support);
    await assert.rejects(c.submit({clientOrderId,submit:()=>assert.fail()}));
    assert.equal(values.get(key),raw);
  }
});

test('payload conflict cannot be reconciled against a different intent after reload',async t=>{
  const {values,tab,views}=fixture(t);
  await assert.rejects(tab().submit({clientOrderId,submit:async()=>{
    throw Object.assign(new Error('conflict'),{code:'IDEMPOTENCY_KEY_REUSED'});
  }}));
  const next=tab({commands:{executionStatus:async ref=>({...ref,state:'EXECUTED'})}});
  await next.check();
  assert.ok(views.at(-1).support);
  assert.ok(values.has(key));
});

test('no transmission when storage or cross-tab lock cannot be obtained',async t=>{
  const {tab}=fixture(t);
  let count=0;
  for(const opts of [{storage:()=>{throw Error('disabled')}},{locks:()=>null}]){
    await assert.rejects(tab(opts).submit({clientOrderId,submit:()=>count++}));
  }
  assert.equal(count,0);
});

test('definitive status refreshes exactly once for each legacy outcome',async t=>{
  const {values,tab,views}=fixture(t);
  for(const state of ['REJECTED','CONFIRMED_NOT_EXECUTED','CANCELLED','EXPIRED','EXECUTED','PENDING_ACCEPTED']){
    values.set(key,state==='PENDING_ACCEPTED'?legacy.replace('open-','pending-'):legacy);
    let count=0;
    const c=tab({commands:{executionStatus:async ref=>({...ref,state})},refresh:async()=>++count===1});
    await c.check();assert.equal(count,1);
    assert.equal(views.at(-1).outcome,state);assert.equal(values.has(key),false);
  }
});
test('another tab removing storage is not proof of completion for an observed intent', async t => {
  const { values, tab, views } = fixture(t);
  values.set(key, legacy);
  let state = 'IN_PROGRESS';
  const c = tab({ commands: { executionStatus: async ref => ({ ...ref, state }) } });
  await c.check();
  values.delete(key);
  await c.check();
  assert.ok(views.at(-1).blocked);
  await assert.rejects(c.submit({ clientOrderId, submit: () => assert.fail() }));
  state = 'EXECUTED';
  await c.check();
  assert.equal(views.at(-1).outcome, state);
});
