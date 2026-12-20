import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { repo } from '../src/github-api.ts';
import { atomic, json } from '../src/sample.ts';
import { loadView, markdown, renderShift } from '../src/shift-view.ts';

const secret = 'ghp_NEVER_INCLUDE_THIS';
const at = new Date().toISOString();
const head = 'a'.repeat(40),tip='b'.repeat(40);
function dir(t:test.TestContext,kind:string) {
  const id = `${kind}-${randomUUID()}`;
  mkdirSync(`runs/${id}`,{recursive:true,mode:0o700});
  t.after(()=>rmSync(`runs/${id}`,{recursive:true,force:true}));
  return id;
}
function evidence() {
  const gate = {status:'unknown',reason:'DAYBREAK_SONAR_TOKEN is missing'};
  const observation = {matched:true,at,main:gate,original:{jobs:[],records:[],gaps:[]},checks:null,quality:null};
  return {version:1,id:{head,tip,base:tip,repo,baseRef:'main',number:91},mergeBase:tip,repair:`repair-${randomUUID()}`,mode:'fixture',
    original:'BLOCKED',proposal:'LOCAL ONLY',published:null,created:at,first:observation,last:observation,link:true,reason:secret,
    local:{patch:'c'.repeat(64),fingerprint:'a'.repeat(64),sha:null},contracts:{known:true,restored:true,total:2,baseline:2,upgrade:1,proposal:2,
      rows:[{id:'case-0',quantity:'missing',service:'orders',expected:true,baseline:true,candidate:true,proposal:true},
        {id:'case-0',quantity:'missing',service:'importer',expected:false,baseline:false,candidate:true,proposal:false}]}};
}
test('fixture snapshot exports only safe scoped evidence and drops mismatched patches and stale assertions',t=>{
  const id = dir(t,'verify');
  const r = evidence();
  const save = ()=>atomic(`runs/${id}/report.json`,json(r));
  save();
  atomic(`runs/${id}/proposal.diff`,secret);
  const v = loadView(id);
  assert.equal(v.main,'missing token');
  assert.equal(v.items[0].diff,'');
  assert.equal(v.items[0].regression,true);
  assert.match(markdown(v),/FIXTURE.*snapshot/);
  assert.match(markdown(v),/upgrade: 1\/2/);
  assert.ok(!(JSON.stringify(v)+markdown(v)).includes(secret));
  r.last.matched=false;
  save();
  assert.deepEqual(loadView(id).items[0].rows,[]);
  r.contracts.total++;
  save();
  assert.throws(()=>loadView(id));
});
test('dashboard rejects traversal, oversized or linked reports and arbitrary journal text',t=>{
  const id = dir(t,'shift');
  const path = `runs/${id}/report.json`;
  symlinkSync('../../package.json',path);
  assert.throws(()=>loadView(id));
  assert.throws(()=>loadView(`../${id}`));
  atomic(path,'x'.repeat(2*1024*1024+1));
  assert.throws(()=>loadView(id));
  const record = {version:1,id,repo,mode:'live',status:'complete',started:at,updated:at,elapsedMs:1,longestMs:1,gaps:0,tip,main:'unknown',
    events:[{at,cycle:1,stage:'discovery',outcome:'empty',raw:secret}],reviews:[],verifications:[]};
  assert.match(renderShift(record),/No eligible pull requests/);
  assert.ok(!renderShift(record).includes(secret));
  record.events[0].outcome=secret;
  assert.throws(()=>renderShift(record));
});
test('a rotated PR retains only its last completed handoff, separate from current evidence',t=>{
  const id = dir(t,'shift');
  const detail = {at,cycle:1,pr:2,input:head,ref:`gh-${randomUUID()}`};
  const events = [{...detail,stage:'review',outcome:'BLOCKED'},{...detail,stage:'handoff',outcome:'linked'},
    {...detail,cycle:2,stage:'review',outcome:'READY FOR REVIEW',ref:`gh-${randomUUID()}`},
    {at,cycle:3,stage:'discovery',outcome:'failed'}];
  atomic(`runs/${id}/report.json`,json({version:1,id,repo,mode:'live',status:'complete',started:at,updated:at,
    elapsedMs:1,longestMs:1,gaps:0,tip,main:'unknown',events,reviews:[],verifications:[]}));
  const view = loadView(id);
  assert.deepEqual(view.items,[]);
  assert.deepEqual(view.earlier,[events[0]]);
  assert.match(markdown(view),/Earlier reviews · refresh before acting\n- PR #2 · BLOCKED/);
});
