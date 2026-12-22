import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { candidate, ci } from '../src/candidate.ts';
import { body, cerebras, model, groq, groqModel, groqBody } from '../src/cerebras.ts';
import { flags, parseScope } from '../src/consent.ts';
import { githubEnv, repo } from '../src/github-api.ts';
import { repair } from '../src/repair.ts';
import { repairOptions } from '../src/repair-cli.ts';
import { identity, target } from '../src/repair-evidence.ts';
import { read } from '../src/sample.ts';
import { parseShift } from '../src/shift-cli.ts';
import { openShift } from '../src/shift-store.ts';
import { loadView, markdown } from '../src/shift-view.ts';
import { poll, rehearsal } from '../src/shift.ts';
import { fixtureWorker, offline } from '../src/verify-fixture.ts';

const key = 'private-mock-credential';
const env = {DAYBREAK_CEREBRAS_KEY:key,DAYBREAK_CEREBRAS_MODEL:model,DAYBREAK_ALLOW_CEREBRAS:'yes'};
const plan = {mode:'live' as const,durationMs:0,intervalMs:60000};
const options = {pr:2,preserve:true,dispatch:true,second:false};
function disposable(t:test.TestContext) {
  const root = process.cwd();
  const dir = mkdtempSync(join(tmpdir(),'m7-'));
  for (const path of ['src','sample','package-lock.json']) cpSync(path,join(dir,path),{recursive:true,filter:p=>!p.includes('node_modules')});
  process.chdir(dir);
  t.after(()=>{process.chdir(root);rmSync(dir,{recursive:true,force:true});});
}
async function setup() {
  const {engine,get} = offline();
  const expected = parseScope(flags(await identity(get,2)).split(' '));
  const services = {engine,candidate,ci,sonar:async()=>({status:'unknown' as const,reason:'offline',metrics:[]})};
  let calls = 0;
  const worker = cerebras(async(_,init)=>{
    calls++;
    assert.equal(init?.body,body);
    return Response.json({model,choices:[{index:0,finish_reason:'stop',message:{role:'assistant',reasoning:key,
      content:JSON.stringify({guard:['object','nonnull','present','number']})}}],usage:{prompt_tokens:55,completion_tokens:12,total_tokens:67}});
  },env);
  return {engine,get,worker,expected,services,calls:()=>calls};
}
test('M7 exact consent suffix required; neither rehearsal nor resume accepts it',async()=>{
  const {expected} = await setup();
  const args = ['--repo',repo,...flags(expected).split(' ')];
  assert.deepEqual(repairOptions(args),{...options,expected});
  assert.deepEqual(parseShift(['once',...args]),{...plan,expected});
  assert.deepEqual(parseShift(['watch',...args.slice(0,2),'--duration-minutes','375','--interval-minutes','10',...args.slice(2)]),
    {...plan,expected,durationMs:22500000,intervalMs:600000});
  for (const bad of [args.slice(0,-1),args.with(-1,'2'),args.with(3,'02'),args.with(7,'alias'),args.with(9,'bad'),
    args.with(4,'--run-tirion'),[...args,'--authorize-second-attempt'],[...args,'--pr','2'],[...args,'--key',key]]) {
    assert.throws(()=>repairOptions(bad));
    assert.throws(()=>parseShift(['once',...bad]));
  }
  assert.throws(()=>parseShift(['rehearsal',...args]));
  assert.throws(()=>parseShift(['resume',...args]));
  assert.ok(!Object.hasOwn(githubEnv(),'DAYBREAK_CEREBRAS_KEY'));
});
test('M7 moved head, base, main and missing scope cannot dispatch',async t=>{
  disposable(t);
  const f = await setup();
  for (const expected of [undefined,...['head','base','tip'].map(k=>({...f.expected,[k]:'a'.repeat(40)}))]) {
    const result = await repair(f.get,{...options,expected},f.worker,f.engine);
    assert.equal(result.status,'unavailable');
  }
  assert.equal(f.calls(),0);
});
if (process.env.DAYBREAK_TEST_DOCKER==='yes') {
  test('M7 real Omega poll, mock Cerebras, pinned Docker and independent LOCAL ONLY verification',async t=>{
    disposable(t);
    const f = await setup();
    const s = openShift(plan);
    await poll(s,rehearsal,{services:f.services,worker:f.worker});
    assert.equal(f.calls(),0);
    await poll(s,rehearsal,f);
    assert.equal(f.calls(),1);
    assert.equal(s.report.verifications.length,1,JSON.stringify(s.report.events.slice(-5)));
    const first = loadView(s.report.id);
    const proposal = first.items.find(i=>i.proposal==='LOCAL ONLY');
    assert.equal(proposal?.original,'BLOCKED');
    assert.match(proposal!.diff,/typeof row.quantity === 'number'/);
    assert.match(markdown(first),/new repair receipt/);
    assert.ok(!JSON.stringify(first).includes(key));
    assert.ok(!read(`${s.dir}/manifest.json`).includes('expected'));
    await poll(s,rehearsal,f);
    assert.match(markdown(loadView(s.report.id)),/reused repair receipt/);
    assert.equal(f.calls(),1);
    const other = {...fixtureWorker,mode:'tirion' as const,run:async()=>assert.fail('cross-provider dispatch')};
    assert.equal((await repair(f.get,options,other,f.engine)).status,'unavailable');
  });
  for (const [status,reason] of [[402,'payment required'],[429,'quota']] as const) test(`M7 missing authorization, HTTP ${status} and cross-adapter holds never redispatch or stop the queue`,async t=>{
    disposable(t);
    const f = await setup();
    const s = openShift(plan);
    let requests = 0;
    const transport = async()=>{requests++;return new Response(key,{status});};
    const graph = rehearsal();
    const factory = ()=>async(path:string)=>{
      const second = {...await graph('pulls/2') as object,number:3};
      if (path.startsWith('pulls?state=open')) return [await graph('pulls/2'),second];
      return path==='pulls/3' ? second : graph(path);
    };
    await poll(s,factory,{...f,worker:cerebras(transport,{})});
    assert.equal(requests,0);
    assert.ok(s.report.events.some(e=>e.outcome==='missing consent'));
    for (let i=0;i<2;i++) {
      await poll(s,factory,{...f,worker:cerebras(transport,env)});
      assert.equal(s.report.events.findLast(e=>e.stage==='cerebras')?.outcome,reason);
      if (status===402) assert.match(read(`${s.dir}/report.md`),/payment required .*402/);
      assert.equal(s.report.reviews.length,2);
      assert.ok(!read(`${s.dir}/report.md`).includes(key));
    }
    assert.equal(requests,1);
    assert.equal(s.report.verifications.length,0);
    const adapter = {...fixtureWorker,mode:'tirion' as const,run:async()=>{requests++;throw Error('unexpected');}};
    for (const second of [false,true]) assert.equal((await repair(f.get,{...options,second},adapter,f.engine)).status,'unavailable');
    assert.equal(requests,1);
  });
  test('M7 reservation race and crash recovery',async t=>{
    const phase = process.env.M7_TEST_PHASE;
    if (phase) {
      const f = await setup();
      if (phase==='before') f.worker.run = async()=>{process.kill(process.pid,'SIGKILL');throw Error('unreachable');};
      const execute = f.engine.execute;
      if (phase==='after') f.engine.execute = (sources,...rest)=>{
        if (sources[target]!==read(target)) process.kill(process.pid,'SIGKILL');
        return execute(sources,...rest);
      };
      const result = await repair(f.get,{...options,expected:f.expected,shift:process.env.M7_TEST_ID},f.worker,f.engine);
      process.exit(f.calls()===1 && result.status==='verified within scope' ? 10 : 0);
    }
    for (const when of ['before','after','race']) await t.test(when,async child=>{
      disposable(child);
      const f = await setup();
      const s = openShift(plan);
      await repair(f.get,{...options,dispatch:false},f.worker,f.engine);
      const launch = ()=>once(spawn(process.execPath,['--test-name-pattern=M7 reservation',import.meta.filename],{
        env:{PATH:process.env.PATH,HOME:process.env.HOME,DAYBREAK_TEST_DOCKER:'yes',M7_TEST_PHASE:when,M7_TEST_ID:s.report.id},
        stdio:'ignore',timeout:60000}),'exit');
      if (when==='race') {
        const results = await Promise.all([launch(),launch()]);
        assert.deepEqual(results.map(([code])=>code).sort(),[0,10]);
      } else assert.deepEqual(await launch(),[null,'SIGKILL']);
      assert.ok(!readdirSync('runs').some(n=>n.startsWith('verify-')));
      const resumed = openShift(s.report.id);
      await poll(resumed,rehearsal,{services:f.services});
      assert.equal(resumed.report.verifications.length,when==='before'?0:1);
      assert.equal(resumed.report.events.findLast(e=>e.stage==='cerebras')?.outcome,when==='before'?'uncertain':'reused');
      await poll(resumed,rehearsal,f);
      assert.equal(f.calls(),0);
    });
  });
}

test('Groq requires matching consent, isolates credentials and validates a synthetic reply',async()=>{
  const {expected} = await setup();
  const args = flags(expected,groqModel).split(' ');
  assert.equal(parseScope(args).model,groqModel);
  assert.throws(()=>parseScope(args.map(a=>a==='--run-groq'?'--run-cerebras':a)));
  assert.equal(await groq(fetch,env).ready(),false);
  const source="function synthetic(row,parsed) {\n    return parsed.success && parsed.data.quantity !== undefined;\n}";
  const worker = groq(async(url,init)=>{
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(init?.body,groqBody);
    assert.equal(init?.redirect,'error');
    assert.equal(JSON.parse(groqBody).include_reasoning,false);
    return Response.json({model:groqModel,x_groq:{id:key},usage_breakdown:null,choices:[{index:0,finish_reason:'stop',
      message:{role:'assistant',content:JSON.stringify({guard:['object','nonnull','present','number']})}}]});
  },{DAYBREAK_GROQ_KEY:key,DAYBREAK_GROQ_MODEL:groqModel,DAYBREAK_ALLOW_GROQ:'yes'});
  const result = await worker.run(source);
  assert.match(result.text,/typeof row.quantity/);
  assert.ok(!JSON.stringify(result).includes(key));
});

test('a running poll publishes progress before handoff without exposing pending verdicts',t=>{
  disposable(t);
  const s = openShift(plan);
  s.next();
  s.emit('discovery','refreshed');
  s.report.reviews.push('gh-00000000-0000-4000-8000-000000000000');
  s.emit('impact','complete',{pr:2});
  const progress = loadView(s.report.id);
  assert.equal(progress.events.at(-1)?.stage,'impact');
  assert.equal(progress.events.at(-1)?.cycle,1);
  assert.equal(progress.items.length,0);
  assert.equal(progress.partial,false);
  assert.ok(!read(s.dir+'/report.json').includes(s.report.reviews[0]));
});

if (process.env.DAYBREAK_TEST_DOCKER==='yes') {
  test('Groq evidence survives a restart and blocks a second provider for the same head',async t=>{
    disposable(t);
    const f = await setup();
    const expected = parseScope(flags(f.expected,groqModel).split(' '));
    let calls = 0;
    const worker = groq(async()=>{
      calls++;
      return Response.json({model:groqModel,choices:[{index:0,finish_reason:'stop',message:{role:'assistant',
        content:JSON.stringify({guard:['object','nonnull','present','number']})}}]});
    },{DAYBREAK_GROQ_KEY:key,DAYBREAK_GROQ_MODEL:groqModel,DAYBREAK_ALLOW_GROQ:'yes'});
    const s = openShift(plan);
    await poll(s,rehearsal,{services:f.services,worker,expected});
    assert.equal(s.report.verifications.length,1);
    assert.match(markdown(loadView(s.report.id)),/Direct Groq/);
    const resumed = openShift(s.report.id);
    await poll(resumed,rehearsal,{services:f.services});
    assert.match(markdown(loadView(s.report.id)),/reused repair receipt/);
    assert.equal((await repair(f.get,{...options,expected:f.expected},f.worker,f.engine)).status,'unavailable');
    assert.equal(f.calls(),0);
    assert.equal(calls,1);
  });
}

test('Groq preserves valid redundant predicates, rejects duplicates and unsafe raw access',async()=>{
  const source="function synthetic(row,parsed) {\n    return parsed.success && parsed.data.quantity !== undefined;\n}";
  const run = (guard:string[]) => groq(async()=>Response.json({model:groqModel,choices:[
    {index:0,finish_reason:'stop',message:{role:'assistant',content:JSON.stringify({guard})}},
  ]}),{DAYBREAK_GROQ_KEY:key,DAYBREAK_GROQ_MODEL:groqModel,DAYBREAK_ALLOW_GROQ:'yes'}).run(source);
  const prefix = ['object','nonnull','present'];
  const result = await run([...prefix,'defined','number','normalized']);
  assert.match(result.text,/row.quantity !== undefined && typeof row.quantity === 'number' && parsed.data.quantity !== undefined/);
  await assert.rejects(run([...prefix,'defined','defined']),{code:'rejected'});
  await assert.rejects(run([...prefix,'normalized']),{code:'rejected'});
  await assert.rejects(run(['present','object','nonnull','defined','number']),{code:'rejected'});
});
