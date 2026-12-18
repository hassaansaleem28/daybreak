import test from 'node:test';
import assert from 'node:assert/strict';
import { compare, decide, type Evidence, type Revert } from '../src/policy.ts';
import { snapshot } from '../src/sample.ts';

function fixture(): Evidence {
  const changes = compare(snapshot('base').tree, snapshot('candidate').tree);
  const tests = ['orders','importer'].map(service => ({ service, input: {}, expected: false, accepted: false, pass: true }));
  return {
    repo: 'fixture', changes, candidate: 'head', history: [], policyChange: false,
    jobs: ['build','Sonar','orders','importer'].map(name => ({ name, revision: 'head', status: 'passed' })),
    baseTests: tests, candidateTests: structuredClone(tests),
  };
}

test('fixture: all gates required on the exact revision', () => {
  const e = fixture();
  assert.equal(decide(e).decision, 'READY FOR REVIEW');
  const importer = e.jobs.pop()!;
  assert.ok(decide(e).reasons.includes('importer: missing'));
  e.jobs.push(importer);
  for (const status of ['skipped','pending','unknown','failed'] as const) {
    importer.status = status;
    assert.ok(decide(e).reasons.includes(`importer: ${status}`));
    assert.equal(decide(e).decision, status === 'failed' ? 'BLOCKED' : 'INCOMPLETE');
  }
  importer.status = 'passed';
  e.candidate = 'new-head';
  assert.ok(decide(e).coverage.every(j => j.status === 'stale'));
  e.candidate = 'head';
  e.baseTests = [];
  assert.equal(decide(e).decision, 'INCOMPLETE');
});

test('fixture: pre-existing failure is blocked, not attributed to candidate', () => {
  const e = fixture();
  e.candidateTests[1] = { ...e.candidateTests[1], accepted: true, pass: false };
  assert.equal(decide(e).failures[0].classification, 'regression');
  e.baseTests[1] = e.candidateTests[1];
  assert.equal(decide(e).failures[0].classification, 'pre-existing');
  assert.equal(decide(e).decision, 'BLOCKED');
});

test('fixture: match reverts by repository, workspace and resolved transition; require targeted proof', () => {
  const e = fixture();
  const change = e.changes[0];
  const revert: Revert = { repo: e.repo, workspace: 'sample/validation', pkg: 'zod', from: change.from!, to: change.to!,
    pr: 'fixture:pr/1', issue: 'fixture:issue/2', fixed: false, failure: 'missing quantity', reproduce: 'import one row without quantity', targetedCheck: 'bulk-policy' };
  e.history = [revert, { ...revert, repo: 'other' }, { ...revert, to: '1.0.0' }, { ...revert, workspace: 'other' }];
  assert.deepEqual(decide(e).matches, [revert]);
  assert.equal(decide(e).decision, 'HUMAN REVIEW');
  revert.fixed = true;
  assert.equal(decide(e).decision, 'HUMAN REVIEW');
  e.jobs.push({ name: 'bulk-policy', revision: 'head', status: 'passed' });
  assert.equal(decide(e).decision, 'READY FOR REVIEW');
  e.policyChange = true;
  assert.equal(decide(e).decision, 'HUMAN REVIEW');
  e.policyChange = false;
  e.history = null;
  assert.equal(decide(e).decision, 'INCOMPLETE');
});

test('fixture: preserve parallel versions, detect unrelated downgrade and path moves', () => {
  const tree = {
    'sample/orders': { dependencies: { lib: '*' } },
    'node_modules/lib': { version: '2.0.0', dependencies: { extra: '*' } },
    'node_modules/lib/node_modules/extra': { version: '1.0.0' },
    'node_modules/extra': { version: '3.0.0' },
  };
  const nested = 'node_modules/lib/node_modules/extra';
  const changes = compare(tree, { ...tree, [nested]: { version: '1.0.0-rc.1' } });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].direct, false);
  assert.deepEqual(changes[0].routes, [['sample/orders','node_modules/lib',nested]]);
  const e = fixture();
  e.changes.push(...changes);
  assert.equal(decide(e).decision, 'HUMAN REVIEW');
  const moved = compare({ [nested]: tree[nested] }, { 'node_modules/extra': tree[nested] });
  assert.deepEqual(moved.map(c => c.kind), ['removed','added']);
});
