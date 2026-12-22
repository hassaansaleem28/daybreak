import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, symlinkSync } from 'node:fs';
import { provenance } from '../src/cerebras.ts';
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
test('Cerebras snapshot exports only verified worker labels, usage and scoped outcomes',t=>{
  const id = dir(t,'verify');
  const path = `runs/${id}/report.json`;
  const r = {...evidence(),mode:'cerebras',worker:provenance,attempt:1,elapsedMs:801,reconciled:true,
    usage:{input_tokens:38,output_tokens:12,reasoning:secret}};
  atomic(path,json(r));
  const view = loadView(id);
  const text = markdown(view);
  assert.match(text,/Direct Cerebras · gpt-oss-120b · AI-proposed guard logic, local code assembly/);
  assert.match(text,/reused repair receipt · attempt 1 · generation 801 ms · tokens: input 38, output 12, total unknown/);
  assert.match(text,/BLOCKED · LOCAL ONLY/);
  assert.match(text,/candidate CI unknown/);
  assert.ok(!(JSON.stringify(view)+text).includes(secret));
  for (const change of [{worker:secret},{usage:{input_tokens:-1}},{attempt:2}]) {
    atomic(path,json({...r,...change}));
    assert.throws(()=>loadView(id));
  }
});

test('Cerebras journal keeps local success separate from independent verification and closes failure labels',t=>{
  const id = dir(t,'shift');
  const record = {version:1,id,repo,mode:'live',status:'complete',started:at,updated:at,elapsedMs:1,longestMs:1,gaps:0,tip,main:'unknown',reviews:[],verifications:[]};
  const detail = {at,cycle:1,stage:'cerebras',pr:91,input:head,raw:secret};
  const render = (outcome:string,extra={})=>renderShift({...record,events:[{...detail,outcome,...extra}]});
  assert.match(renderShift({...record,events:[]}),/No direct AI attempt recorded/);
  for (const outcome of ['quota','payment required','denied','timeout','unavailable','rejected','uncertain','missing consent','changed']) {
    const text = render(outcome);
    assert.ok(text.includes(outcome) && !text.includes(secret));
    assert.match(text,/do not retry automatically/);
  }
  for (const outcome of ['measured','reused']) assert.match(render(outcome,{attempt:1,workerMs:20}),/locally verified · attempt 1 · generation 20 ms. Check independent verification/);
  assert.match(render('reused',{attempt:1}),/Historical only — no matching current review/);
  assert.throws(()=>render(secret));
  assert.throws(()=>render('linked'));
  assert.throws(()=>render('quota',{ref:`verify-${randomUUID()}`}));
  assert.throws(()=>render('measured',{attempt:2}));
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
