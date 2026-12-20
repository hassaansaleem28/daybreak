import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { ShiftReport } from '../src/shift-store.ts';

test('SIGKILL a checkpointed Omega rehearsal; resume immutable impact but refresh mutable checks', {timeout:30000}, async t=>{
  const cwd = mkdtempSync(join(tmpdir(),'daybreak-unplug-'));
  const cli = resolve('src/shift-cli.ts');
  cpSync('src',join(cwd,'src'),{recursive:true});
  cpSync('package-lock.json',join(cwd,'package-lock.json'));
  const child = spawn(process.execPath,[cli,'rehearsal'],{cwd,stdio:'ignore'});
  t.after(()=>{ child.kill('SIGKILL'); rmSync(cwd,{recursive:true,force:true}); });
  const exited = once(child,'exit');
  let dir = '', id = '';
  const read = (name:string)=>readFileSync(join(dir,name),'utf8');
  const report = ():ShiftReport=>JSON.parse(read('report.json'));
  for (let i=0;i<500;i++) {
    assert.equal(child.exitCode,null,'rehearsal exited before the checkpoint');
    try {
      id = readdirSync(join(cwd,'runs')).find(name=>name.startsWith('shift-'))!;
      dir = join(cwd,'runs',id);
      if (report().events.at(-1)?.outcome==='waiting') break;
    } catch { /* Wait for atomic creation. */ }
    await sleep(20);
  }
  const first = report();
  assert.equal(first.mode,'rehearsal');
  assert.equal(first.events.at(-1)?.outcome,'waiting');
  assert.ok(first.events.some(e=>e.stage==='impact' && e.outcome==='measured'));
  assert.equal(JSON.parse(read('checkpoint.json')).status,'running');
  const resume = ()=>spawnSync(process.execPath,[cli,'resume','--id',id],{cwd,timeout:12000,encoding:'utf8'});
  assert.ok(child.kill('SIGSTOP')); // Don't race the two-second rehearsal timer on slower CI hosts.
  assert.equal(resume().status,1,'a duplicate process must not take the lock');
  assert.ok(child.kill('SIGKILL'));
  assert.deepEqual(await exited,[null,'SIGKILL']);
  const file = 'events-000000.jsonl';
  appendFileSync(join(dir,file),'{"torn":');
  const original = read(file);
  const result = resume();
  assert.equal(result.status,0,result.stdout+result.stderr);
  assert.equal(read(file),original);
  const final = report();
  assert.equal(final.status,'complete');
  assert.equal(final.gaps,1);
  assert.deepEqual(final.events.slice(0,first.events.length),first.events);
  assert.ok(final.events.some(e=>e.outcome==='recovered'));
  const next = final.events.filter(e=>e.cycle===2);
  assert.ok(next.some(e=>e.stage==='impact' && e.outcome==='reused'));
  assert.ok(next.some(e=>e.stage==='checks' && e.outcome==='refreshed'));
  assert.notEqual(first.reviews[0],final.reviews[0]);
  assert.ok(!final.events.slice(first.events.length).some(e=>e.stage==='impact' && e.outcome==='measured'));
  assert.equal(resume().status,1,'completed shifts cannot be extended');
});
