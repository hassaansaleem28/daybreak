import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { mainIssues, sonar } from '../src/sonar.ts';

const revision = 'a'.repeat(40);
const branch = 'daybreak/repair-2';
const project = 'hassaansaleem28_daybreak';
const token = 'fake_private_token';
const date = '2026-10-01T10:00:00+0000';
const component = { organization: 'hassaansaleem28', key: project, qualifier: 'TRK', analysisDate: date };
const analysis = { key: 'analysis-1', date, revision };
const history = { paging: { pageIndex: 1, pageSize: 100, total: 1 }, analyses: [analysis] };
const condition = { status: 'OK', metricKey: 'new_security_rating', actualValue: '1', errorThreshold: '1' };
const gate = { status: 'OK', ignoredConditions: false, conditions: [condition] };
const ce = { queue: [], current: { componentKey: project, status: 'SUCCESS' } };

function offline(t: TestContext) {
  // Replace rather than inspect any inherited credential.
  const env = process.env;
  process.env = { DAYBREAK_SONAR_TOKEN: token };
  t.after(() => { process.env = env; });
  const calls: URL[] = [];
  const replies: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (input: URL, init: RequestInit) => {
    calls.push(input);
    assert.equal(input.origin, 'https://sonarcloud.io');
    assert.equal(init.redirect, 'error');
    assert.equal(init.method ?? 'GET', 'GET');
    assert.equal(new Headers(init.headers).get('authorization'), `Bearer ${token}`);
    assert.ok(init.signal);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return next instanceof Response ? next : Response.json(next);
  });
  return { calls, replies };
}

test('binds branch and main diagnostics to an analysis ID, never project-latest', async t => {
  const { calls, replies } = offline(t);
  for (const context of [branch, 'main']) {
    replies.push({ component }, history, { projectStatus: gate }, ce);
    const result = await sonar(revision, context);
    assert.equal(result.status, 'passed');
    assert.deepEqual(calls.map(c => c.pathname), ['/api/components/show', '/api/project_analyses/search', '/api/qualitygates/project_status', '/api/ce/component']);
    assert.equal(calls[0].searchParams.get('component'), project);
    assert.equal(calls[1].searchParams.get('project'), project);
    for (const call of calls.slice(0, 2)) assert.equal(call.searchParams.get('branch'), context);
    assert.equal(calls[2].search, '?analysisId=analysis-1');
    assert.equal(result.evidenceUrl, calls[2].href);
    calls.length = 0;
  }
});

test('reports only failed conditions, with actual value and threshold', async t => {
  const { replies } = offline(t);
  replies.push({ component }, history, { projectStatus: { ...gate, status: 'ERROR', conditions: [
    { ...condition, status: 'ERROR', actualValue: '4' }, { ...condition, metricKey: 'coverage' },
  ] } });
  const result = await sonar(revision, branch);
  assert.equal(result.status, 'failed');
  assert.deepEqual(result.metrics, [{ metric: 'new_security_rating', actual: '4', threshold: '1' }]);
});

test('missing authentication, PR-only and abbreviated revisions make no requests', async t => {
  const { calls } = offline(t);
  assert.equal((await sonar(revision, 'refs/pull/2/head')).status, 'unknown');
  assert.equal((await sonar('aaaaaaa', branch)).status, 'unknown');
  delete process.env.DAYBREAK_SONAR_TOKEN;
  assert.match((await sonar(revision, branch)).reason, /missing/);
  assert.equal(calls.length, 0);
});

test('rejects stale, ambiguous, truncated or foreign evidence before gate lookup', async t => {
  const { calls, replies } = offline(t);
  for (const override of [{ organization: 'other' }, { key: 'other' }, { branch: 'main' }]) {
    replies.push({ component: { ...component, ...override } });
    assert.equal((await sonar(revision, branch)).status, 'unknown');
  }
  for (const override of [
    { analyses: [{ ...analysis, revision: 'b'.repeat(40) }] },
    { analyses: [{ ...analysis, date: '2026-09-01T10:00:00+0000' }] },
    { analyses: [{ ...analysis, revision: undefined }] },
    { paging: { ...history.paging, total: 101 } },
    { paging: { ...history.paging, total: 2 }, analyses: [analysis, { ...analysis, key: 'second' }] },
  ]) {
    replies.push({ component }, { ...history, ...override });
    assert.equal((await sonar(revision, branch)).status, 'unknown');
  }
  assert.ok(calls.every(c => !c.pathname.includes('qualitygates')));
});

test('incomplete conditions, pending tasks and unsafe content never turn green', async t => {
  const { replies } = offline(t);
  for (const override of [{ status: 'NONE' }, { status: 'WARN' }, { ignoredConditions: true }, { conditions: [] },
    { conditions: [condition, condition] }, { conditions: [{ ...condition, status: 'ERROR' }] },
    { status: 'ERROR', conditions: [{ ...condition, status: 'ERROR', metricKey: token }] }]) {
    replies.push({ component }, history, { projectStatus: { ...gate, ...override } });
    const result = await sonar(revision, branch);
    assert.equal(result.status, 'unknown');
    assert.ok(!JSON.stringify(result).includes(token));
  }
  replies.push({ component }, history, { projectStatus: gate }, { ...ce, queue: [{}] });
  assert.match((await sonar(revision, branch)).reason, /pending/);
});

test('rejects a contradictory gate ID and keeps branch issue details separate and bounded',async t=>{
  const {calls,replies} = offline(t);
  replies.push({component},history,{projectStatus:{...gate,analysisId:'other'}},ce);
  assert.equal((await sonar(revision,branch)).status,'unknown');
  replies.length = 0;
  const issue = {project,component:`${project}:src/repair.ts`,line:3,rule:'typescript:S123',message:token};
  replies.push({paging:history.paging,issues:[issue]});
  assert.deepEqual(await mainIssues(),[{rule:issue.rule,path:'src/repair.ts',line:3}]);
  assert.equal(calls.at(-1)?.searchParams.get('branch'),'main');
  replies.push({paging:history.paging,issues:[]});
  assert.equal(await mainIssues(),null);
});

test('redacts HTTP, network, bad JSON, size and timeout failures', async t => {
  const { replies } = offline(t);
  for (const failure of [401, 403, 404, 429, 302, 202].map(status => new Response(token, { status }))
    .concat(new Response(token), new Response('x'.repeat(262145)))) {
    replies.push(failure);
    const result = await sonar(revision, branch);
    assert.equal(result.status, 'unknown');
    assert.ok(!JSON.stringify(result).includes(token));
  }
  replies.push(new Error(token));
  assert.ok(!JSON.stringify(await sonar(revision, branch)).includes(token));
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort());
  replies.push(new Error(token));
  assert.match((await sonar(revision, branch)).reason, /deadline/);
});
