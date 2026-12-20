import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { parseCommand } from '../src/github.ts';
import { repo } from '../src/github-api.ts';
import { exactFiles, validateTransition } from '../src/replay-inputs.ts';
import { completeRows, pair, replay, type Prepared } from '../src/replay.ts';
import type { Execution, Output } from '../src/isolation.ts';
import { decide, type Evidence } from '../src/policy.ts';
import { hash, read } from '../src/sample.ts';

const args = ['review','--repo',repo,'--pr','12'];
test('verification and live notes are independent review-only flags', () => {
  assert.deepEqual(parseCommand([...args,'--verify-contracts']),{ pr:12,verify:true,live:false });
  assert.deepEqual(parseCommand([...args,'--live-notes']),{ pr:12,verify:false,live:true });
  assert.throws(() => parseCommand([...args,'--pr','10']));
  assert.throws(() => parseCommand(['list','--repo',repo,'--verify-contracts']));
});

function fixture() {
  const old = JSON.parse(read('package-lock.json'));
  const pkg = JSON.parse(read('sample/validation/package.json'));
  const candidate = structuredClone(old), manifest = structuredClone(pkg);
  delete candidate.packages['sample/validation/node_modules/zod'];
  candidate.packages['sample/validation'].dependencies.zod = manifest.dependencies.zod = old.packages['node_modules/zod'].version;
  return { old,pkg,candidate,manifest };
}
test('exact hoisting delta accepted; altered integrity, scripts, changed harness or truncated file list rejected', () => {
  const { old,pkg,candidate,manifest } = fixture();
  const pins = validateTransition(old,candidate,pkg,manifest);
  assert.deepEqual(pins.map(p => p.version),[pkg.dependencies.zod,manifest.dependencies.zod]);
  assert.throws(() => validateTransition(old,candidate,pkg,{ ...manifest,scripts:{ install:'untrusted' } }));
  candidate.packages['node_modules/zod'].integrity = 'invalid';
  assert.throws(() => validateTransition(old,candidate,pkg,manifest));
  const files = ['package-lock.json','sample/validation/package.json'];
  const tree = (changed:boolean) => new Map([...files,'sample/contracts.ts'].map(path => [path,
    { type:'blob' as const, path, mode:'100644', sha:changed && files.includes(path) ? 'b' : 'a' }]));
  const a = tree(false), b = tree(true);
  assert.ok(exactFiles(a,b,files));
  assert.ok(exactFiles(a,b,[...files].reverse()));
  assert.ok(!exactFiles(a,b,[files[0],files[0]]));
  assert.ok(!exactFiles(a,b,[...files,files[1]]));
  assert.ok(!exactFiles(a,b,files.slice(1)));
  b.get('sample/contracts.ts')!.sha = 'changed';
  assert.ok(!exactFiles(a,b,files));
});
function observed(imported:boolean): Output {
  return { observations:[{ id:'case-0',fingerprint:hash('fixture'),orders:true,importer:false,quantity:imported ? 1 : 'absent' }],
    tests:[{ service:'orders',input:{sku:'[redacted]'},expected:true,accepted:true,pass:true },
      { service:'importer',input:{sku:'[redacted]'},expected:false,accepted:imported,pass:!imported }] };
}
test('matching partial receipts are not complete sample evidence', () => {
  assert.throws(() => completeRows(observed(false)), /Incomplete/);
  assert.throws(() => completeRows(observed(true)), /Incomplete/);
});
function evidence(before:boolean,after:boolean): Evidence {
  const rows = pair(observed(before),observed(after));
  return { repo,candidate:'head',baseTests:rows.base,candidateTests:rows.candidate,policyChange:false,history:[],
    changes:[{ pkg:'zod',path:'node_modules/zod',kind:'changed',direct:false,routes:[['sample/orders'],['sample/importer']] }],
    jobs:[{ name:'build',revision:'head',status:'passed' }],github:{ required:['build'],gaps:[],stale:false } };
}
test('paired missing quantity: unchanged orders, regression, pre-existing failure, no false readiness', () => {
  const e = evidence(false,true);
  const result = decide(e);
  assert.equal(result.decision,'BLOCKED');
  assert.ok(!result.reasons.includes('Paired contracts unavailable'));
  assert.equal(result.failures.length,1);
  assert.equal(result.failures[0].service,'importer');
  assert.equal(result.failures[0].classification,'regression');
  assert.equal(decide(evidence(true,true)).failures[0].classification,'pre-existing');
  assert.equal(decide(evidence(false,false)).decision,'INCOMPLETE');
  e.github!.stale = true;
  assert.equal(decide(e).decision,'INCOMPLETE');
});
test('wrong case, fingerprint, expectation or missing consumer cannot prove a regression', () => {
  for (const patch of [{id:'case-2'},{fingerprint:hash('other')},{expected:true},{service:'orders'}]) {
    const e = evidence(false,true);
    Object.assign(e.candidateTests[1],patch);
    const result = decide(e);
    assert.ok(result.reasons.includes('Paired contracts unavailable'));
    assert.equal(result.failures.length,0);
  }
  const b = observed(true);
  b.observations[0].fingerprint = hash('other');
  assert.throws(() => pair(observed(false),b));
});

test('offline replay fixture: no fallback on missing isolation, mismatch, timeout or interrupted candidate; reuse only matching receipts', async () => {
  mkdirSync('.daybreak',{recursive:true});
  const dir = mkdtempSync('.daybreak/mock-replay-');
  const { old,pkg,candidate,manifest } = fixture();
  const pins = validateTransition(old,candidate,pkg,manifest);
  const data:Prepared = { sources:{},content:{base:'base',head:'head',pins,harness:'v1',lock:'lock',candidateBlobs:[]} };
  let missing:string|undefined = 'missing isolation';
  let bad = false, calls = 0;
  const run = () => replay(async () => null,dir,'key','base','head',[],{
    prerequisite:() => missing,
    artifactBytes:() => { if (bad) throw Error('invalid'); return Buffer.alloc(0); },
    execute:(_,pin):Execution => {
      calls++;
      if (calls === 2) return { status:'timeout' };
      return { status:'completed',data:observed(pin === pins[1]) };
    },
  },async () => data);
  assert.equal((await run()).status,'unavailable');
  missing = undefined;
  bad = true;
  assert.equal((await run()).status,'unavailable');
  assert.equal(calls,0);
  bad = false;
  assert.equal((await run()).status,'timeout');
  assert.deepEqual((await run()).reused,['base']);
  assert.deepEqual((await run()).reused,['base','candidate']);
  assert.equal(calls,3);
  data.content.harness = 'v2';
  assert.deepEqual((await run()).reused,[]);
  assert.equal(calls,5);
});
