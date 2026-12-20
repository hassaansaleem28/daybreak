import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { parseShift } from '../src/shift-cli.ts';
import { repo, parsePull, type Get } from '../src/github-api.ts';
import { delay, findProposal, matches, poll, queue, rehearsal } from '../src/shift.ts';
import { shiftClock } from '../src/shift-clock.ts';
import { openShift } from '../src/shift-store.ts';
import { atomic, json } from '../src/sample.ts';

const live = {mode:'live' as const,durationMs:0,intervalMs:60000};
function disposable(t:test.TestContext) {
  const before = process.cwd();
  const token = process.env.DAYBREAK_SONAR_TOKEN;
  const dir = mkdtempSync(join(tmpdir(),'shift-test-'));
  process.chdir(dir);
  delete process.env.DAYBREAK_SONAR_TOKEN;
  t.after(()=>{
    if (token!==undefined) process.env.DAYBREAK_SONAR_TOKEN = token;
    process.chdir(before);
    rmSync(dir,{recursive:true,force:true});
  });
}
test('strict shift CLI: bounded foreground watch only and no implicit authorization',()=>{
  assert.deepEqual(parseShift(['once','--repo',repo]),live);
  const watch = ['watch','--repo',repo,'--duration-minutes','375','--interval-minutes','10'];
  assert.deepEqual(parseShift(watch),{mode:'live',durationMs:22500000,intervalMs:600000});
  for (const bad of [[],['resume','--id','../runs'],['once','--repo',repo,'--repair'],['once','--repo','another/repo'],
    [...watch,'--live-notes'],watch.with(4,'0'),watch.with(4,'721'),watch.with(6,'1'),watch.with(6,'01'),watch.with(6,'NaN')]) {
    assert.throws(()=>parseShift(bad));
  }
});
test('queue deduplicates across pages, notes incomplete pagination and rotates a bounded slice',async()=>{
  const fixture = await rehearsal()('pulls/2') as object;
  const pages = async (path:string)=>path.endsWith('1') ? Array(50).fill(fixture) : [3,4,5].map(number=>({...fixture,number}));
  assert.deepEqual((await queue(pages,1)).items.map(p=>p.number),[2,3,4]);
  assert.equal((await queue(pages,2)).items[0].number,5);
  assert.equal((await queue(async()=>Array(50).fill(fixture),1)).truncated,true);
  await assert.rejects(queue(async path=>{ if (path.endsWith('2')) throw Error('page missing'); return pages(path); },1));
});
test('clock excludes suspension, backwards jumps and stalled samples without joining streaks',()=>{
  const tick = shiftClock({elapsedMs:500,longestMs:400,gaps:1},0,0);
  assert.equal(tick(1000,1000).longestMs,1000);
  assert.equal(tick(80000,2000).gap,true);
  assert.equal(tick(500,3000).gap,true);
  assert.equal(tick(80500,83000).gap,true);
  assert.deepEqual(tick(81000,83500),{gap:false,elapsedMs:2000,longestMs:1000,gaps:4});
});
test('successful empty poll differs from throttling and closed selection; next poll clears mutable state',async t=>{
  disposable(t);
  const store = openShift(live);
  const fixture = rehearsal();
  const idle:Get = async path=>path.startsWith('pulls?') ? [] : fixture(path);
  assert.deepEqual(await poll(store,()=>idle),{failed:false,retry:false});
  assert.equal(store.report.main,'missing token');
  assert.ok(store.report.events.some(e=>e.stage==='discovery' && e.outcome==='empty'));
  const closed:Get = async path=>path==='pulls/2' ? {state:'closed'} : fixture(path);
  assert.equal((await poll(store,()=>closed)).failed,true);
  assert.deepEqual(store.report.reviews,[]);
  let requests = 0;
  assert.equal((await poll(store,()=>async()=>{ requests++; throw Error('Rate limited'); })).retry,true);
  assert.equal(requests,1);
  assert.equal(store.report.tip,null);
  assert.equal(store.report.main,'unknown');
  assert.ok(store.report.events.some(e=>e.outcome==='backoff'));
  assert.equal(delay(60000,1),120000);
  assert.equal(delay(600000,20),3600000);
});
test('handoff withdraws an earlier review if the bot head moves after the review agent finishes',async t=>{
  const root = process.cwd();
  disposable(t);
  cpSync(join(root,'src'),'src',{recursive:true});
  cpSync(join(root,'package-lock.json'),'package-lock.json');
  const store = openShift({mode:'rehearsal',durationMs:0,intervalMs:2000});
  const fixture = rehearsal();
  let selections = 0;
  const get:Get = async path=>{
    const data = await fixture(path);
    if (path==='pulls/2' && ++selections===3) {
      const changed = structuredClone(data) as {head:{sha:string}};
      changed.head.sha = 'b'.repeat(40);
      return changed;
    }
    return data;
  };
  const result = await poll(store,()=>get);
  assert.equal(selections,3);
  assert.equal(result.retry,true);
  assert.deepEqual(store.report.reviews,[]);
  assert.ok(store.report.events.some(e=>e.stage==='review' && e.outcome==='changed'));
  assert.ok(!store.report.events.some(e=>e.stage==='handoff' && e.outcome==='linked'));
});
test('same head with changed tip or closure is stale; fixture snapshots never nominate live proposals',async t=>{
  disposable(t);
  const p = parsePull(await rehearsal()('pulls/2'));
  const final = {...p,tip:p.base};
  const r = {pull:p,initialTip:p.base,final};
  assert.equal(matches(r,p,p.base),true);
  assert.equal(matches(r,p,'a'.repeat(40)),false);
  assert.equal(matches({...r,final:null},p,p.base),false);
  assert.equal(matches({...r,final:{...final,head:'b'.repeat(40)}},p,p.base),false);
  const repair = `repair-${randomUUID()}`;
  const dir = 'runs/verify-00000000-0000-4000-8000-000000000000';
  for (let i=0;i<105;i++) mkdirSync(`runs/verify-${randomUUID()}`,{recursive:true});
  for (const d of [dir,`runs/${repair}`]) mkdirSync(d,{recursive:true,mode:0o700});
  const hint = {mode:'tirion',id:final,link:true,repair,published:null,last:{at:new Date().toISOString()}};
  atomic(`${dir}/report.json`,json(hint));
  atomic(`runs/${repair}/report.json`,json({mode:'fixture'}));
  assert.equal(findProposal(p,p.base),undefined);
  atomic(`runs/${repair}/report.json`,json({mode:'tirion'}));
  for (const at of ['invalid','2099-01-01T00:00:00Z','2000-01-01T00:00:00Z']) {
    const other = `runs/verify-${randomUUID()}`;
    mkdirSync(other,{mode:0o700});
    atomic(`${other}/report.json`,json({...hint,published:p.base,last:{at}}));
  }
  assert.deepEqual(findProposal(p,p.base),{pr:p.number,run:repair,revision:undefined});
  assert.equal(findProposal(p,'b'.repeat(40)),undefined);
});
