import { authenticate } from '../src/proposal.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, chmodSync, statSync, symlinkSync, existsSync } from 'node:fs';
import { repo, type Get } from '../src/github-api.ts';
import { githubEnv } from '../src/github-api.ts';
import { privateDir, repair } from '../src/repair.ts';
import { repairOptions } from '../src/repair-cli.ts';
import { runtime, target } from '../src/repair-evidence.ts';
import { decode, validate, type Worker } from '../src/repair-worker.ts';
import { sampleCases } from '../src/replay.ts';
import { candidate, ci } from '../src/candidate.ts';
import { options as verifyOptions } from '../src/verify-cli.ts';
import { verify } from '../src/verify.ts';
import { atomic, hash, json, read } from '../src/sample.ts';
import type { Output } from '../src/isolation.ts';

test('repair protects existing storage and keeps unrelated credentials out of gh',()=>{
  mkdirSync('runs',{recursive:true,mode:0o700});
  const dir = mkdtempSync('runs/security-');
  chmodSync(dir,0o775);
  privateDir(dir);
  assert.equal(statSync(dir).mode & 0o777,0o700);
  symlinkSync('.',`${dir}/link`);
  assert.throws(()=>privateDir(`${dir}/link`));
  for (const name of ['DAYBREAK_API_KEY','DAYBREAK_REPAIR_KEY','DAYBREAK_CEREBRAS_KEY','DAYBREAK_SONAR_TOKEN','NODE_OPTIONS'])
    assert.equal(Object.hasOwn(githubEnv(),name),false);
});
const original = read(target);
const replacement = original.replace('parsed.data.quantity !== undefined',"typeof row === 'object' && row !== null && 'quantity' in row && row.quantity !== undefined");
const answer = json({path:target,replacement});
const secret = 'PRIVATE-FIXTURE-VALUE';
const sha = () => randomBytes(20).toString('hex');
const options = {pr:17,preserve:true,dispatch:true,second:false};
function fixture(base = sha(), head = sha(), tip = sha()) {
  const origin = {full_name:repo};
  const pull = {number:17,state:'open',title:secret,user:{login:'dependabot[bot]',id:49699333,type:'Bot'},
    base:{sha:base,ref:'main',repo:origin},head:{sha:head,repo:origin}};
  const ci = {runs:[] as unknown[], unavailable:false};
  const get:Get = async path => {
    if (path.includes('/check-runs?')) {
      if (ci.unavailable) throw Error('CI unavailable');
      return {check_runs:ci.runs};
    }
    if (path.includes('/statuses?')) return [];
    return path === 'pulls/17' ? pull : {ref:'refs/heads/main',object:{type:'commit',sha:tip}};
  };
  const paths = ['sample/contracts.ts',...['orders','validation','importer'].flatMap(w => [`sample/${w}/index.ts`,`sample/${w}/package.json`])];
  const sources = Object.fromEntries(paths.map(p=>[p,read(p)]));
  const lock = JSON.parse(read('package-lock.json')).packages;
  const pins = ['sample/validation/node_modules/zod','node_modules/zod'].map(p=>({version:lock[p].version,integrity:lock[p].integrity}));
  const evidence = async () => ({sources,content:{base,head,pins,harness:hash(json(sources)),lock:hash(read('package-lock.json')),candidateBlobs:[]}});
  const calls = {worker:0,isolated:0};
  const worker:Worker = {mode:'fixture',provenance:'offline fixture',ready:async()=>true,run:async source=>{
    assert.equal(source,original);
    calls.worker++;
    return {text:answer};
  }};
  const engine:typeof runtime = {evidence,prerequisite:()=>undefined,artifactBytes:()=>Buffer.alloc(0),execute(snapshot,pin) {
    calls.isolated++;
    const extra = JSON.parse(snapshot['sample/contracts.ts'].split('cases.push(...')[1].split(');')[0]);
    const cases:typeof sampleCases = [...sampleCases,...extra];
    const candidate = pin === pins[1];
    const data:Output = {observations:cases.map((c,i)=>({id:`case-${i}`,fingerprint:hash(JSON.stringify(c)),
      orders:c.orders,importer:c.importer,quantity:c.orders ? c.row.quantity ?? (candidate ? 1 : 'absent') : 'rejected'})),
      tests:cases.flatMap(c=>(['orders','importer'] as const).map(service=>{
        const accepted = c[service] || (candidate && c.row.quantity === undefined && snapshot[target] === original);
        return {service,expected:c[service],accepted,pass:accepted === c[service],input:{...c.row,sku:'[redacted]' as const}};
      }))};
    return {status:'completed',data};
  }};
  const run = (flags = {}) => repair(get,{...options,...flags},worker,engine);
  return {get,worker,calls,run,engine,pull,ci};
}

function verification(base=sha(),head=sha(),revision=sha()) {
  const f = fixture(base,head,base);
  const state = {tip:base,branch:revision,gate:'passed' as 'passed'|'failed'|'unknown',reads:0,interrupt:false};
  const blob = execFileSync('/usr/bin/git',['hash-object','--stdin'],{input:replacement,encoding:'utf8'}).trim();
  const get:Get = async path=>{
    if (path === `git/blobs/${blob}`) return {sha:blob,encoding:'base64',size:Buffer.byteLength(replacement),content:Buffer.from(replacement).toString('base64')};
    if (path.startsWith('compare/')) return {merge_base_commit:{sha:base}};
    if (path === 'git/ref/heads/main') return {ref:'refs/heads/main',object:{type:'commit',sha:state.tip}};
    if (path === 'git/ref/heads/daybreak/repair-17') return {ref:'refs/heads/daybreak/repair-17',object:{type:'commit',sha:state.branch}};
    for (const id of [head,revision]) {
      if (path === `git/commits/${id}`) return {sha:id,tree:{sha:id},parents:[{sha:head}]};
      if (path === `git/trees/${id}?recursive=1`) return {sha:id,truncated:false,tree:[{path:target,type:'blob',mode:'100644',sha:id === head ? base : blob}]};
    }
    if (path.startsWith(`commits/${revision}/check-runs`)) {
      state.reads++;
      return {total_count:1,check_runs:[{id:4,head_sha:revision,app:{slug:'github-actions',id:15368},name:'build',status:'completed',conclusion:'success'}]};
    }
    if (path === 'branches/main/protection') return {required_status_checks:{contexts:['build'],checks:[{context:'build',app_id:15368}]}};
    if (path === 'rules/branches/main') return [{type:'required_status_checks',parameters:{required_status_checks:[{context:'build',integration_id:15368}]}}];
    return f.get(path);
  };
  const services = {candidate,ci,engine:f.engine,sonar:async (ref:string)=>{
    if (state.interrupt) process.kill(process.pid,'SIGKILL');
    return {status:ref === base ? 'passed' as const : state.gate,reason:'fixture',metrics:[]};
  }};
  const check = (run:string,remote=true)=>verify(get,{pr:17,run,revision:remote ? revision : undefined},services);
  return {...f,state,services,check};
}

test('verification: independent fixture replay, main never substitutes for the exact candidate', async()=>{
  const f = verification();
  const run = (await f.run()).out.slice(5);
  const local = await f.check(run,false);
  assert.equal(local.report.proposal,'LOCAL ONLY');
  assert.equal(local.report.local.sha,null);
  assert.equal(local.report.original,'BLOCKED');
  assert.doesNotMatch(read(`${local.out}/report.md`),new RegExp(secret));
  assert.deepEqual(f.calls,{worker:1,isolated:6});
  const ready = await f.check(run);
  assert.equal(ready.report.proposal,'ELIGIBLE FOR HUMAN REVIEW');
  assert.equal(f.state.reads,2);
  assert.match(read(`${ready.out}/report.md`),/fixture.*BLOCKED/);
  f.state.gate = 'failed';
  assert.equal((await f.check(run)).report.proposal,'BLOCKED');
  f.state.gate = 'unknown';
  assert.equal((await f.check(run)).report.proposal,'INCOMPLETE');
  f.state.gate = 'passed';
  const sonar = f.services.sonar;
  f.services.sonar = async ref=>{
    if (f.state.reads >= 7) f.state.tip = sha();
    return sonar(ref);
  };
  const moved = await f.check(run);
  assert.equal(moved.report.proposal,'INCOMPLETE');
  assert.equal(moved.report.link,false);
  assert.deepEqual(f.calls,{worker:1,isolated:6});
});

test('verification: reject traversal, stale identities, forged reports and linked or oversized patches',async()=>{
  const f = verification();
  const {out} = await f.run();
  const run = out.slice(5);
  const args = ['--repo',repo,'--pr','17','--run'];
  for (const bad of ['../'+run,'/tmp/'+run,run+'/..',run+'\n']) assert.throws(()=>verifyOptions([...args,bad]));
  assert.throws(()=>verifyOptions([...args,run,'--candidate','4276d1a']));
  f.state.tip = sha();
  await assert.rejects(f.check(run));
  f.state.tip = f.pull.base.sha;
  const file = `${out}/proposal.diff`;
  const originalPatch = read(file);
  for (const bad of [originalPatch+secret,'x'.repeat(8193)]) {
    atomic(file,bad);
    await assert.rejects(f.check(run));
  }
  const {renameSync} = await import('node:fs');
  atomic(file,originalPatch);
  renameSync(file,`${file}.other`);
  symlinkSync('proposal.diff.other',file);
  await assert.rejects(f.check(run));
  atomic(file,originalPatch);
  atomic(`${out}/report.json`,json({...JSON.parse(read(`${out}/report.json`)),mode:'tirion'}));
  await assert.rejects(f.check(run));
  assert.equal(f.calls.isolated,3);
});

test('verification SIGKILL after contracts reconciles immutable evidence and refreshes mutable checks',async()=>{
  const child = process.env.DAYBREAK_VERIFY_IDS;
  if (child) {
    const [base,head,revision,run] = child.split(',');
    const f = verification(base,head,revision);
    f.state.interrupt = true;
    await f.check(run);
    assert.fail('Expected interruption');
  }
  const ids = [sha(),sha(),sha()];
  const f = verification(...ids);
  const run = (await f.run()).out.slice(5);
  const result = spawnSync(process.execPath,['--test-name-pattern=verification SIGKILL',import.meta.filename],{
    env:{PATH:process.env.PATH,DAYBREAK_VERIFY_IDS:[...ids,run].join(',')},timeout:20000,encoding:'utf8'});
  assert.equal(result.signal,'SIGKILL',result.stderr);
  assert.equal((await f.check(run)).report.proposal,'ELIGIBLE FOR HUMAN REVIEW');
  assert.deepEqual(f.calls,{worker:1,isolated:3});
  assert.equal(f.state.reads,2);
});

test('CLI keeps policy, dispatch and extra attempt separate',()=>{
  const args = ['--repo',repo,'--pr','17'];
  assert.deepEqual(repairOptions(args),{...options,preserve:false,dispatch:false});
  assert.throws(()=>repairOptions([...args,'--authorize-second-attempt']));
  assert.throws(()=>repairOptions([...args,'--run-tirion','--run-tirion']));
  assert.throws(()=>repairOptions(['--repo','other','--pr','17']));
});
test('fixture: consent, preview, denied permissions, unknown PR and isolation gaps never dispatch',async()=>{
  const f = fixture();
  assert.equal((await f.run({preserve:false})).status,'awaiting decision');
  assert.equal((await f.run({dispatch:false})).status,'preview');
  f.worker.ready = async()=>false;
  assert.equal((await f.run()).status,'unavailable');
  f.pull.user.id++;
  assert.equal((await f.run()).status,'unavailable');
  const other = fixture();
  other.engine.prerequisite = ()=>'no Docker';
  assert.equal((await other.run()).status,'unavailable');
  assert.equal(f.calls.worker+other.calls.worker,0);
});
test('fixture: three-way Omega workflow, immutable checkout and completed output reconciliation',async()=>{
  const f = fixture();
  const first = await f.run();
  assert.equal(first.status,'verified within scope');
  assert.equal(read(target),original);
  assert.match(read(`${first.out}/proposal.diff`),/@@ -6,3/);
  const report = read(`${first.out}/report.md`);
  assert.match(report,/fixture .* BLOCKED/);
  assert.ok(!report.includes(secret));
  assert.equal((await f.run()).reconciled,true);
  assert.deepEqual(f.calls,{worker:1,isolated:3});
  assert.equal((await f.run({second:true})).status,'unavailable');
});
test('fixture: malformed, oversized, multiple files, weakened harness and executable edits rejected',()=>{
  for (const text of ['{','x'.repeat(33000),json({path:target,replacement,tests:[]}),
    ...['../index.ts','sample/contracts.ts','package.json','.github/workflows/ci.yml'].map(path=>json({path,replacement})),
    ...["import 'node:fs';",'fetch(url);','process.exit(0);',"if (row.sku === 'DEMO-42') return false;"].map(code=>json({path:target,replacement:code+replacement}))])
    assert.throws(()=>validate(text,original));
  assert.throws(()=>decode(json({exit_classification:'permission_denied',final_text:answer})));
  assert.throws(()=>decode('x'.repeat(33000)));
});
test('fixture: explicit second budget only after certain rejection; secrets discarded',async()=>{
  const f = fixture();
  f.worker.run = async()=>{ f.calls.worker++; return {text:secret}; };
  for (const second of [false,false,true,true]) {
    const result = await f.run({second});
    assert.equal(result.status,'rejected');
    assert.ok(!read(`${result.out}/report.json`).includes(secret));
  }
  assert.equal(f.calls.worker,2);
});

test('fixture: concurrent reservation and uncertain timeout cannot spend twice',async()=>{
  const f = fixture();
  f.worker.run = async()=>{
    f.calls.worker++;
    await new Promise(resolve=>setTimeout(resolve,25));
    throw Error(`timeout ${secret}`);
  };
  const results = await Promise.all([f.run(),f.run()]);
  assert.ok(results.every(r=>r.status === 'unavailable' && !read(`${r.out}/report.md`).includes(secret)));
  assert.equal((await f.run({second:true})).status,'unavailable');
  assert.equal(f.calls.worker,1);
});
test('fixture: moving head before dispatch and after generation withholds success',async()=>{
  const f = fixture();
  f.worker.ready = async()=>{ f.pull.head.sha = sha(); return true; };
  assert.equal((await f.run()).status,'unavailable');
  assert.equal(f.calls.worker,0);
  const g = fixture();
  g.worker.run = async()=>{ g.pull.head.sha = sha(); return {text:answer}; };
  const stale = await g.run();
  assert.equal(stale.status,'unavailable');
  assert.ok(!existsSync(`${stale.out}/proposal.diff`));
});
test('fixture: interruption after output, retest reconciliation and failed verification',async()=>{
  const f = fixture();
  const execute = f.engine.execute;
  f.engine.execute = (...args)=>args[0][target] === original ? execute(...args) : {status:'timeout'};
  assert.equal((await f.run()).status,'unavailable');
  f.engine.execute = execute;
  assert.equal((await f.run()).status,'verified within scope');
  assert.equal(f.calls.worker,1);
  const g = fixture();
  const run = g.engine.execute;
  g.engine.execute = (sources,...args)=>run({...sources,[target]:original},...args);
  assert.equal((await g.run()).status,'rejected');
});
test('fixture SIGKILL after durable completion resumes without a second worker',async()=>{
  const ids = process.env.DAYBREAK_CRASH_IDS;
  if (ids) {
    const child = fixture(...ids.split(','));
    child.engine.execute = () => { process.kill(process.pid,'SIGKILL'); throw Error('Expected termination'); };
    await child.run();
    assert.fail('Expected SIGKILL during retest');
  }
  const refs = [sha(),sha(),sha()];
  const f = fixture(...refs);
  await f.run({dispatch:false});
  const result = spawnSync(process.execPath,['--test-name-pattern=fixture SIGKILL',import.meta.filename],{
    env:{PATH:process.env.PATH,DAYBREAK_CRASH_IDS:refs.join(',')},timeout:15000,encoding:'utf8'});
  assert.equal(result.signal,'SIGKILL',result.stderr);
  const resumed = await f.run();
  assert.equal(resumed.status,'verified within scope');
  assert.equal(resumed.reconciled,true);
  assert.equal(f.calls.worker,0);
});
if (process.env.DAYBREAK_TEST_DOCKER === 'yes') test('offline fixture worker with real isolated Docker verification',async()=>{
  const f = fixture();
  Object.assign(f.engine,{...runtime,evidence:f.engine.evidence});
  assert.equal(runtime.prerequisite(),undefined);
  const result = await f.run();
  console.log(`${result.out}/report.md`);
  assert.equal(result.status,'verified within scope');
  assert.equal(read(target),original);
});

test('same-head failure before dispatch prevents spending, then a successful rerun allows repair',async()=>{
  const f = fixture();
  const build = {id:1,name:'build',app:{slug:'github-actions'},head_sha:f.pull.head.sha};
  f.ci.runs = [{...build,status:'in_progress'}];
  f.worker.ready = async()=>{
    f.ci.runs = [{...build,status:'completed',conclusion:'failure'}];
    return true;
  };
  assert.equal((await f.run()).status,'unavailable');
  assert.equal(f.calls.worker,0);
  f.worker.ready = async()=>true;
  f.ci.runs.push({...build,id:2,status:'completed',conclusion:'success'});
  assert.equal((await f.run()).status,'verified within scope');
  assert.equal(f.calls.worker,1);
});

test('same-head CI failure or outage at handoff withholds patch and verification',async()=>{
  for (const unavailable of [false,true]) {
    const f = fixture();
    const run = f.worker.run;
    f.worker.run = async source=>{
      f.ci.unavailable = unavailable;
      f.ci.runs = [{name:'test',head_sha:f.pull.head.sha,status:'completed',conclusion:'failure'}];
      return run(source);
    };
    const result = await f.run();
    assert.equal(result.status,'unavailable');
    assert.ok(!existsSync(result.out+'/proposal.diff'));
    assert.ok(JSON.parse(read(result.out+'/report.json')).rows.every((r:{proposal:unknown})=>r.proposal === null));
  }
});

test('main movement refreshes only fixture reservations and preserves replay protection',async()=>{
  const base = sha(), head = sha();
  const before = fixture(base,head), after = fixture(base,head);
  const first = await before.run();
  assert.equal(first.status,'verified within scope');
  await assert.rejects(authenticate(after.get,17,first.out.slice(5),after.engine),/Stale repair/);
  const next = await after.run();
  assert.equal(next.status,'verified within scope');
  assert.equal((await after.run()).reconciled,true);
  assert.equal(after.calls.worker,1);

  // Same injected offline worker, using the live reservation policy only.
  before.worker.mode = after.worker.mode = 'tirion';
  assert.equal((await before.run()).status,'verified within scope');
  assert.equal((await after.run()).status,'unavailable');
  assert.equal(after.calls.worker,1);
});
