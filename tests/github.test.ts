import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { argumentsFor } from '../src/github.ts';
import { branchTip, list, parsePull, repo, requestFor, type Get } from '../src/github-api.ts';
import { reviewPull } from '../src/github-review.ts';
import { history } from '../src/history.ts';
import { compare, decide, type Tree } from '../src/policy.ts';
import { parseLock } from '../src/manifests.ts';
import { read } from '../src/sample.ts';

const sha = () => randomBytes(20).toString('hex');
const base = sha(), ancestor = sha();
const origin = { full_name: repo };
const user = { login: 'dependabot[bot]', type: 'Bot', id: 49699333 };
const secret = 'ghp_PRIVATE_SENTINEL';
const payload = `$(touch .daybreak/should-not-exist) ${secret}`;
function bot(head = sha()) {
  return { number: 2, state: 'open', title: payload, user, base: { sha: base, repo: origin }, head: { sha: head, repo: origin } };
}
function tree(old: boolean): Tree {
  const packages: Tree = {
    '': { dependencies: { zod: '4.6.7' }, devDependencies: { tool: '1.0.0' } },
    'node_modules/zod': { version: '4.6.7' },
    'node_modules/tool': { version: '1.0.0', dependencies: { extra: '*' } },
    'node_modules/extra': { version: old ? '1.1.0' : '1.0.0' },
    'node_modules/shared': { link: true, resolved: 'packages/shared' },
    'packages/orders': { dependencies: { shared: '*' } },
    'packages/importer': { dependencies: { shared: '*' } },
    'packages/shared': { dependencies: { zod: old ? '3.25.76' : '4.6.7' } },
  };
  if (old) packages['packages/shared/node_modules/zod'] = { version: '3.25.76' };
  return packages;
}
function contents(path: string, old: boolean) {
  const packages = tree(old);
  const data = path === 'package-lock.json' ? { lockfileVersion: 3, packages } : {
    ...packages[path === 'package.json' ? '' : path.split('/package.json')[0]], scripts: { install: payload }, privateData: secret,
  };
  const bytes = Buffer.from(JSON.stringify(data));
  return { type: 'file', path, size: bytes.length, content: bytes.toString('base64'), encoding: 'base64' };
}

test('offline GitHub: strict input and bot identity, forks and missing heads rejected', async () => {
  for (const pr of ['0','-1','1.1','2;pwd','1e2','999999999999999999999']) {
    assert.throws(() => argumentsFor(['review','--repo',repo,'--pr',pr]));
  }
  assert.throws(() => argumentsFor(['list','--repo','other/repo']));
  assert.equal(argumentsFor(['review','--repo',repo,'--pr','2']),2);
  const ok = bot();
  const invalid = [{ user: { ...user, login: 'person' } }, { user: { ...user, type: 'User' } }, { user: { ...user, id: 1 } },
    { head: null }, { state: 'closed' }, ...['head','base'].map(key => ({ [key]: { sha: base, repo: { full_name: 'other/repo' } } }))];
  for (const patch of invalid) assert.throws(() => parsePull({ ...ok, ...patch }));
  const result = await list(async () => [ok,...invalid.map(p => ({ ...ok,...p }))]);
  assert.equal(result.results.length,1);
  assert.ok(!JSON.stringify(result).includes(secret));
  await assert.rejects(reviewPull(async () => { throw Error('denied'); },2,'fixture'));
});

test('offline GitHub: hoisting changes effective consumer versions; grouped indirect dev downgrade', () => {
  const changes = compare(tree(true),tree(false));
  assert.ok(changes.some(c => c.kind === 'removed' && c.from === '3.25.76'));
  const binding = changes.find(c => c.previousPath)!;
  assert.equal(binding.from,'3.25.76');
  assert.equal(binding.to,'4.6.7');
  assert.deepEqual(binding.routes.map(r => r[0]),['packages/orders','packages/importer','packages/shared']);
  assert.ok(!binding.routes.some(r => r[0] === ''));
  const downgrade = changes.find(c => c.kind === 'downgrade')!;
  assert.deepEqual(downgrade.routes,[['','node_modules/tool','node_modules/extra']]);
  assert.equal(downgrade.direct,false);
});

test('offline GitHub: reject malformed locks, unsafe paths; cycles terminate and missing mapping fails closed', () => {
  for (const value of [{ lockfileVersion: 1 }, { lockfileVersion: 3, packages: { '': {}, '../evil': {} } },
    { lockfileVersion: 3, packages: { '': {}, 'node_modules/x': { link: true, resolved: '/tmp' } } }]) assert.throws(() => parseLock(value));
  const optional = parseLock({ lockfileVersion: 3, packages: { '': {
    peerDependencies: { react: '>=18' }, peerDependenciesMeta: { react: { optional: true } },
  } } });
  const warnings = new Set<string>();
  compare(optional,optional,warnings);
  assert.equal(warnings.size,0);
  const cyclic: Tree = { '': { dependencies: { a: '*' } }, 'node_modules/a': { version: '1.0.0', dependencies: { a: '*', missing: '*' } } };
  const gaps = new Set<string>();
  compare(cyclic,cyclic,gaps);
  assert.ok(gaps.has('Unresolved dependency edge'));
  const decision = decide({ repo, candidate: base, jobs: [], baseTests: [], candidateTests: [], policyChange: false,
    changes: compare({}, { 'node_modules/a': { version: '1.0.0' } }), history: [], github: { required: [], gaps: [], stale: false } });
  assert.equal(decision.decision,'INCOMPLETE');
  assert.ok(decision.reasons.includes('Incomplete dependency mapping'));
});

test('offline GitHub + real Omega: merge-base comparison, refresh after restart, stale head and base', async () => {
  const p = bot();
  const requests: string[] = [];
  let reads = 0;
  let moved = '';
  let conclusion = 'success';
  const get: Get = async path => {
    requests.push(path);
    if (path === 'pulls/2') {
      reads++;
      return reads % 2 === 0 && moved ? { ...p, [moved]: { sha: sha(), repo: origin } } : p;
    }
    if (path.startsWith(`compare/${base}...${p.head.sha}?`)) return { merge_base_commit: { sha: ancestor }, files: [{ filename: 'packages/shared/package.json' }] };
    if (path.startsWith('contents/')) {
      const [name,ref] = path.slice(9).split('?ref=');
      return contents(name,ref === ancestor);
    }
    if (path.startsWith(`commits/${p.head.sha}/check-runs?`)) return { check_runs: [{ id: 1, name: 'build', app: { slug: 'github-actions' }, head_sha: p.head.sha, status: 'completed', conclusion }] };
    if (path.startsWith(`commits/${p.head.sha}/statuses?`) || path.startsWith('pulls?state=closed')) return [];
    throw Error('Unexpected endpoint');
  };
  const run = () => reviewPull(get,2,'fixture');
  const { report, out } = await run();
  assert.equal(report.mergeBase,ancestor);
  assert.equal(report.decision,'HUMAN REVIEW');
  assert.ok(report.evidence.changes.some(c => c.previousPath));
  assert.deepEqual(report.evidence.candidateTests,[]);
  assert.ok(requests.filter(r => r.startsWith('contents/')).every(r => r.endsWith(ancestor) || r.endsWith(p.head.sha)));
  for (const name of ['report.md','report.json','events.jsonl']) {
    const output = read(`${out}/${name}`);
    assert.ok(!output.includes(secret) && !output.includes('touch ') && !output.includes('DEMO-42'));
  }
  assert.equal(existsSync('.daybreak/should-not-exist'),false);
  conclusion = 'failure';
  const resumed = await run();
  assert.equal(resumed.report.reviewId,report.reviewId);
  assert.equal(resumed.report.recovery,'Resumed immutable impact');
  assert.equal(resumed.report.decision,'BLOCKED');
  for (moved of ['head','base']) {
    const stale = await run();
    assert.equal(stale.report.decision,'INCOMPLETE');
    assert.match(stale.report.reasons[0],/STALE/);
  }
  for (const path of requests) {
    assert.deepEqual(requestFor(path), ['api','--hostname','github.com','--method','GET',`repos/${repo}/${path}`]);
  }
  for (const input of ['pulls/2;pwd','contents/../other','https://example.org','pulls/$(id)']) assert.throws(() => requestFor(input));
  assert.equal(requests.filter(r => r.startsWith('compare/')).length,1);
  assert.equal(requests.filter(r => r.startsWith('pulls?state=closed')).length,4);
  assert.ok(requests.every(r => /^(pulls|contents|compare|commits)[/?]/.test(r) && !r.includes('$')));
});

test('offline history: require explicit reference and actual inverse transition; issue closure is insufficient', async () => {
  const original = sha(), reverted = sha(), ambiguous = sha();
  const past = (n:number, commit:string, title:string, body:string) => ({ number:n, title, body, base:{ repo:origin }, merged_at:`2026-01-0${n}T00:00:00Z`, merge_commit_sha:commit });
  const rows = [past(1,original,'Dependency update',''),past(2,reverted,'Revert #1','Tracking #9'),past(3,ambiguous,'Revert similar change','')];
  const get: Get = async path => {
    if (path.startsWith('pulls?')) return rows;
    if (path.startsWith('commits/')) {
      const id = path.slice(8);
      return { sha:id, parents:[{ sha:id === original ? ancestor : original }] };
    }
    if (path.startsWith('contents/')) return contents('package-lock.json', !path.endsWith(original));
    if (path === 'issues/9') return { number:9, state:'closed' };
    throw Error('Unexpected request');
  };
  const result = await history(get,compare(tree(true),tree(false)));
  assert.ok(result.verified.some(v => v.pkg === 'zod' && v.workspace === 'packages/shared'));
  assert.ok(result.verified.every(v => !v.fixed && v.revert?.endsWith('/2') && v.issue?.endsWith('/9')));
  assert.equal(result.issues[0].state,'closed');
  assert.ok(result.tentative.some(url => url.endsWith('/3')));
});

test('independent branch movement invalidates identical PR responses; unsafe refs never reach GitHub', async () => {
  const p = bot();
  let calls = 0;
  const get: Get = async path => {
    if (path === 'pulls/2') return { ...p, base: { ...p.base, ref: 'main' } };
    if (path === 'git/ref/heads/main') return { ref: 'refs/heads/main', object: { type: 'commit', sha: calls++ ? ancestor : base } };
    throw Error('unavailable');
  };
  const { report } = await reviewPull(get,2,'fixture');
  assert.equal(report.initialTip,base);
  assert.equal(report.final?.tip,ancestor);
  assert.match(report.reasons[0], /STALE/);
  assert.equal(report.decision,'INCOMPLETE');
  assert.equal(await branchTip(async () => assert.fail(), '../main'),null);
  assert.equal(await branchTip(async () => ({}),'main'),null);
});

test('offline history: interrupted, denied, rate limited and completed searches differ', async () => {
  const partial = await history(async path => {
    if (path.endsWith('page=2')) throw Error(secret);
    return Array(20).fill({ merged_at:null });
  },[]);
  assert.equal(partial.status,'partial');
  assert.ok(!JSON.stringify(partial).includes(secret));
  assert.equal((await history(async () => { throw Error('denied'); },[])).status,'unavailable');
  assert.equal((await history(async () => { throw Error('Rate limited'); },[])).status,'rate-limited');
  assert.equal((await history(async () => [],[])).status,'complete within window');
});
