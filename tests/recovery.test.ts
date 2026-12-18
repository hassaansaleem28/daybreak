import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { atomic, json, read } from '../src/sample.ts';

test('unconfigured live mode refuses before any review', () => {
  const result = spawnSync(process.execPath, ['src/main.ts','live'], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Live mode requires DAYBREAK_BASE_URL/);
});

test('real local review: kill, reconcile once, repeat resume and invalidate changed candidate', () => {
  mkdirSync('.daybreak', { recursive: true, mode: 0o700 });
  const cwd = mkdtempSync('.daybreak/recovery-');
  for (const path of ['src','sample','package.json','package-lock.json']) {
    cpSync(path, `${cwd}/${path}`, { recursive: true, filter: p => !p.endsWith('node_modules') });
  }
  symlinkSync(resolve('node_modules'), `${cwd}/node_modules`, 'dir');
  function run(...args: string[]) {
    const child = spawnSync(process.execPath, ['src/main.ts','offline','--id','recovery', ...args], { cwd, encoding: 'utf8' });
    if (args.includes('--interrupt-verification')) assert.equal(child.signal, 'SIGKILL', child.stderr);
    else assert.equal(child.status, 0, child.stderr);
    const path = child.stdout.match(/runs\/recovery-[a-f0-9]+/)?.[0];
    assert.ok(path, child.stdout);
    return `${cwd}/${path}`;
  }
  const dir = run('--stop-after-impact');
  assert.equal(run('--interrupt-verification'), dir);
  assert.equal(run(), dir);
  const report = read(`${dir}/report.json`);
  const data = JSON.parse(report);
  assert.equal(data.decision, 'BLOCKED');
  assert.equal(data.failures[0].classification, 'regression');
  assert.equal(data.failures[0].service, 'importer');
  assert.equal(report.includes('DEMO-42'), false);
  assert.ok(data.baseJobs.every((j: {status:string}) => j.status === 'passed'));
  assert.deepEqual(Object.fromEntries(data.coverage.map((j: {name:string; status:string}) => [j.name,j.status])),
    { build: 'passed', Sonar: 'unknown', importer: 'failed', orders: 'passed' });
  assert.match(data.scope, /sample\/orders → sample\/validation/);
  assert.match(data.scope, /sample\/importer → sample\/validation/);
  assert.equal(run(), dir);
  assert.equal(read(`${dir}/report.json`), report);
  const events = read(`${dir}/events.jsonl`).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(events.filter(e => e.action === 'started').map(e => e.name), ['impact','verification','review']);
  assert.deepEqual(events.filter(e => e.action === 'reconciled').map(e => e.name), ['verification']);
  assert.ok(events.every(e => Number.isFinite(Date.parse(e.at))));
  assert.ok(new Set(events.filter(e => e.omegaRunId).map(e => e.omegaRunId)).size >= 2);

  // Fixture only: replace the candidate pin with the baseline in this disposable copy.
  const lockPath = `${cwd}/package-lock.json`;
  const lock = JSON.parse(read(lockPath));
  lock.packages['node_modules/zod'] = lock.packages['sample/validation/node_modules/zod'];
  atomic(lockPath, json(lock));
  const changed = run();
  assert.notEqual(changed, dir);
  assert.match(read(`${changed}/events.jsonl`), /invalidated previous evidence/);
  const fresh = JSON.parse(read(`${changed}/report.json`));
  assert.equal(fresh.reviewId, data.reviewId);
  assert.notEqual(fresh.evidence.candidate, data.evidence.candidate);
  assert.equal(fresh.decision, 'INCOMPLETE');
  assert.deepEqual(fresh.failures, []);
});
