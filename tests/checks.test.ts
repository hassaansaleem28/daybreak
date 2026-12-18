import test from 'node:test';
import assert from 'node:assert/strict';
import { collectChecks } from '../src/checks.ts';

const head = 'a'.repeat(40);
const other = 'b'.repeat(40);
const build = {
  id: 100, head_sha: head, name: 'build', app: { slug: 'github-actions' },
  status: 'completed', conclusion: 'success', completed_at: '2026-01-01T00:00:00Z',
  html_url: 'https://github.com/hassaansaleem28/daybreak/actions/runs/123/job/456',
};
function fixture(runs: unknown[], statuses: unknown[] = []) {
  return collectChecks(async path => {
    assert.ok(path.startsWith(`commits/${head}/`));
    return path.includes('check-runs?filter=all&') ? { check_runs: runs } : statuses;
  }, head);
}

test('offline CI: missing, stale and current evidence remain distinct', async () => {
  assert.ok(!(await fixture([])).jobs.some(job => job.name === 'build'));
  const stale = await fixture([{ ...build, head_sha: other }]);
  assert.equal(stale.records[0].status, 'stale');
  assert.equal(stale.jobs.find(job => job.name === 'build')?.revision, other);
  const current = await fixture([build]);
  assert.deepEqual(current.records[0], {
    name: 'build', source: 'github-actions', status: 'passed', conclusion: 'success',
    revision: head, trusted: true, timestamp: build.completed_at, url: build.html_url,
  });
  assert.equal(current.jobs.find(job => job.name === 'build')?.status, 'passed');
});

test('offline CI: a newer run supersedes even a late-finishing success', async () => {
  for (const [status, conclusion, expected] of [
    ['queued', null, 'pending'], ['completed', 'failure', 'failed'], ['completed', 'skipped', 'skipped'],
    ['completed', 'cancelled', 'unknown'], ['completed', 'neutral', 'unknown'],
  ]) {
    const result = await fixture([{ ...build, id: 101, status, conclusion, completed_at: null }, build]);
    assert.equal(result.jobs.find(job => job.name === 'build')?.status, expected);
  }
  const ambiguous = await fixture([build, { ...build, conclusion: 'failure' }]);
  assert.equal(ambiguous.jobs.find(job => job.name === 'build')?.status, 'unknown');
});

test('offline CI: only the mapped app and job count, never GitHub-reported Sonar or legacy statuses', async () => {
  const secret = 'ghp_SENTINEL';
  const result = await fixture([
    { ...build, app: { slug: secret }, html_url: `https://example.org/${secret}` },
    { ...build, name: secret, conclusion: secret, completed_at: secret, html_url: `${build.html_url}?token=${secret}` },
    { ...build, name: 'SonarCloud Code Analysis', app: { slug: 'sonarqubecloud' } },
  ], [{ context: 'build', creator: { login: 'github-actions[bot]' }, state: 'success', target_url: `javascript:${secret}` }]);
  assert.ok(result.records.every(record => !record.trusted));
  assert.equal(result.records[2].source, 'sonarqubecloud');
  assert.equal(result.records[3].revision, head);
  assert.equal(result.records[3].status, 'passed');
  assert.deepEqual(result.jobs, [{ name: 'Sonar', revision: head, status: 'unknown' }]);
  assert.ok(!JSON.stringify(result).includes(secret));
});

test('offline CI: interrupted pagination cannot qualify a partial success and still reads statuses', async () => {
  const calls: string[] = [];
  const result = await collectChecks(async path => {
    calls.push(path);
    if (path.includes('/statuses?')) return [{ context: 'test', state: 'error' }];
    if (path.endsWith('page=2')) throw new Error('SENTINEL');
    return { check_runs: [build], total_count: 2 };
  }, head);
  assert.equal(calls.length, 3);
  assert.equal(result.records[1].status, 'failed');
  assert.equal(result.jobs.find(job => job.name === 'build')?.status, 'unknown');
  assert.ok(result.gaps.some(gap => gap.startsWith('check-runs:')));
  assert.ok(!JSON.stringify(result).includes('SENTINEL'));
});

test('offline CI: cap pages, redact API denial and reject invalid revisions before transport', async () => {
  let calls = 0;
  const result = await collectChecks(async path => {
    calls++;
    if (path.includes('/statuses?')) throw new Error('SENTINEL');
    return { check_runs: Array(100).fill(build) };
  }, head);
  assert.equal(calls, 4);
  assert.equal(result.records.length, 300);
  assert.ok(result.gaps.some(gap => gap.includes('pagination')));
  assert.ok(result.gaps.some(gap => gap.startsWith('statuses:')));
  assert.ok(!JSON.stringify(result).includes('SENTINEL'));
  await assert.rejects(collectChecks(async () => calls++, '../main'));
  assert.equal(calls, 4);
});
