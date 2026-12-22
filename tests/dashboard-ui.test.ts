import assert from 'node:assert/strict';
import test from 'node:test';

const path = '../dashboard/selection.js';
const review = {number:2,ref:'gh-a',head:'abcd1234',original:'BLOCKED',versions:['3.1.0','4.0.0'],replay:'completed'};
const verification = {...review,ref:'verify-b'};

test('one PR counts once across harnesses; scope remains explicit after rotation',async()=>{
  const {unique,select,key} = await import(path);
  assert.deepEqual(unique([verification,review]),[review]);
  assert.equal(select([review,verification],key(verification)),verification);
  assert.equal(select([review],key(verification)),undefined);
});

test('queue filters use recorded fields and do not assign an unknown package',async()=>{
  const {matches,label} = await import(path);
  for(const q of ['zOd',' #2 ','abcd','4.0.0']) assert.ok(matches(review,'BLOCKED',q));
  assert.equal(matches(review,'INCOMPLETE',''),false);
  assert.equal(label({...review,versions:[]}), 'PR #2');
});

test('missing or stale measurements are not passes, failures or changes',async()=>{
  const {score,changed} = await import(path);
  const row = {baseline:false,expected:false,candidate:false,proposal:null};
  assert.equal(score([],'baseline'),null);
  assert.equal(score([row],'proposal'),null);
  assert.equal(changed(row),false);
  assert.equal(score([{...row,candidate:true}],'candidate'),0);
  assert.equal(changed({...row,proposal:true}),true);
});

test('HTTP 402 identifies provider billing without dropping the no-retry instruction',async()=>{
  const {worker} = await import(path);
  assert.match(worker('payment required (HTTP 402) · do not retry automatically'),/billing block.*402.*do not retry automatically/);
});
