import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { planMigration } from '../src/planner.ts';
import type { Evidence } from '../src/policy.ts';

const baseTests = ['orders','importer'].map(service => ({ service, input: { sku: 'private-input' },
  expected: service === 'orders', accepted: service === 'orders', pass: true }));
const evidence: Evidence = {
  repo: 'private-repo', candidate: 'private-sha', jobs: [], history: null, policyChange: false,
  changes: [{ pkg: 'zod', path: 'private-path', previousPath: 'private-nested', kind: 'changed', direct: false,
    routes: baseTests.map(t => [`sample/${t.service}`, 'sample/validation', 'private-path']) }],
  baseTests, candidateTests: baseTests.map(t => ({ ...t, accepted: true, pass: t.expected })),
};

test('offline Echo distinguishes changed, unchanged, unavailable and unmapped evidence', async () => {
  const result = await planMigration(evidence, false);
  assert.equal(result.mode, 'offline');
  assert.match(result.plan!.impact, /orders: unchanged.*importer: missing quantity now accepted/);
  assert.doesNotMatch(JSON.stringify(result), /private-/);
  const same = await planMigration({ ...evidence, candidateTests: baseTests }, false);
  assert.match(same.plan!.impact, /importer: unchanged/);
  const unknown = await planMigration({ ...evidence, baseTests: [] }, false);
  assert.deepEqual(unknown.plan!.references, ['dependency']);
  assert.match(unknown.plan!.impact, /unavailable/);
  assert.equal((await planMigration({ ...evidence, changes: [] }, false)).mode, 'skipped');
});

test('compatible provider: consent, sanitized one-shot request and fail-closed responses', async t => {
  const plan = (await planMigration(evidence, false)).plan!;
  let content = JSON.stringify(plan);
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    requests.push(body);
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer private-key');
    res.setHeader('Content-Type', 'application/json');
    if (content === 'stall') { res.write('{'); return; }
    if (content === 'error') { res.writeHead(429).end('private-error'); return; }
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] }));
  });
  const original = process.env;
  t.after(() => { process.env = original; server.close(); server.closeAllConnections(); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  process.env = { ...original, DAYBREAK_BASE_URL: `http://127.0.0.1:${address.port}/v1`,
    DAYBREAK_MODEL: 'test-model', DAYBREAK_API_KEY: 'private-key', DAYBREAK_ALLOW_LIVE: 'no' };
  assert.equal((await planMigration(evidence, true)).mode, 'skipped');
  assert.equal(requests.length, 0);
  process.env.DAYBREAK_ALLOW_LIVE = 'yes';
  const live = await planMigration(evidence, true);
  assert.equal(live.mode, 'live');
  assert.deepEqual(live.plan, plan);
  assert.equal(requests.length, 1);
  assert.doesNotMatch(requests[0], /private-/);
  const body = JSON.parse(requests[0]);
  assert.equal(body.tools, undefined);
  assert.equal(body.max_tokens, 1000);
  assert.match(requests[0], /missing/);
  for (content of ['bad JSON', 'error', 'x'.repeat(33000),
    ...[{ references: ['invented'] }, { consumers: ['orders'] }, { action: 'merge' }, { impact: 'private-key' },
      { question: 'First? Second?' }, { impact: 'unsafe\u001b[31m' }].map(extra => JSON.stringify({ ...plan, ...extra })), 'stall']) {
    const count: number = requests.length;
    const result = await planMigration(evidence, true);
    assert.equal(result.mode, 'failed');
    assert.equal(result.plan, undefined);
    assert.doesNotMatch(JSON.stringify(result), /private-/);
    assert.equal(requests.length, count + 1);
    if (content === 'stall') assert.match(result.reason!, /timed out/);
  }
});
