import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { candidate, ci } from '../src/candidate.ts';
import { repo, type Get } from '../src/github-api.ts';
import { target } from '../src/repair-evidence.ts';

const head = 'a'.repeat(40), revision = 'b'.repeat(40), base = 'c'.repeat(40);
const id = { head, base, tip: base, baseRef: 'main', number: 2, repo };
const replacement = 'fixture\n';
const digest = execFileSync('/usr/bin/git',['hash-object','--stdin'],{input:replacement,encoding:'utf8'}).trim();
function remote() {
  const branch = { ref: 'refs/heads/daybreak/repair-2', object: { type: 'commit', sha: revision } };
  const commit = { sha: revision, tree: { sha: revision }, parents: [{ sha: head }] };
  const tree = [target, 'package.json', '.github/workflows/build.yml', 'tests/demo.ts'].map(path =>
    ({ path, type: 'blob', mode: '100644', sha: base }));
  const published = { sha: revision, truncated: false, tree: structuredClone(tree) };
  published.tree[0].sha = digest;
  const blob = {sha:digest,encoding:'base64',size:Buffer.byteLength(replacement),content:Buffer.from(replacement).toString('base64')+'\n'};
  const endpoints: Record<string, unknown> = {
    [`git/blobs/${digest}`]: blob,
    'git/ref/heads/daybreak/repair-2': branch,
    [`git/commits/${head}`]: { sha: head, tree: { sha: head } },
    [`git/commits/${revision}`]: commit,
    [`git/trees/${head}?recursive=1`]: { sha: head, truncated: false, tree },
    [`git/trees/${revision}?recursive=1`]: published,
  };
  const get: Get = async path => endpoints[path];
  return { get, published, commit, branch, blob };
}

test('candidate requires the complete importer-only child on the expected branch', async () => {
  await candidate(remote().get, id, revision, replacement);
  await assert.rejects(candidate(remote().get, id, revision.slice(0, 7), replacement));
  await assert.rejects(candidate(remote().get, id, revision, 'other'));
  const changes: ((r: ReturnType<typeof remote>) => void)[] = [
    r => r.blob.sha = base, r => r.blob.size++, r => r.blob.content += '!',
    r => r.blob.content = Buffer.from('changed\n').toString('base64'),
    r => r.branch.object.sha = base, r => r.commit.parents.push({ sha: base }),
    r => r.commit.parents[0].sha = base, r => r.published.truncated = true,
    r => r.published.tree.pop(), r => r.published.tree[0].mode = '100755',
    r => r.published.tree.push(r.published.tree[0]),
    ...[1, 2, 3].map(index => (r: ReturnType<typeof remote>) => r.published.tree[index].sha = head),
  ];
  for (const change of changes) {
    const fixture = remote();
    change(fixture);
    await assert.rejects(candidate(fixture.get, id, revision, replacement));
  }
});

const build = { name: 'build', id: 1, app: { slug: 'github-actions', id: 15368 }, head_sha: revision,
  status: 'completed', conclusion: 'success' };
const rules = [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'build', integration_id: 15368 }] } }];
function check(runs: unknown[], required: unknown = rules, total = runs.length) {
  return ci(async path => {
    if (path === 'rules/branches/main') return required;
    if (path === 'branches/main/protection' && required === rules) return {required_status_checks:{contexts:['build'],checks:[{context:'build',app_id:15368}]}};
    if (path === `commits/${revision}/statuses?per_page=100&page=1`) return [];
    if (path === `commits/${revision}/check-runs?filter=all&per_page=100&page=1`) return { check_runs: runs, total_count: total };
    throw Error('secret');
  }, revision);
}
test('required build needs exact app, revision, coverage and latest rerun', async () => {
  const failed = { ...build, conclusion: 'failure' };
  assert.equal((await check([failed])).status, 'failed');
  assert.equal((await check([{ ...build, id: 2 }, failed])).status, 'passed');
  for (const runs of [[], [{ ...build, app: { ...build.app, id: 42 } }], [{ ...build, head_sha: head }],
    [build, build], [build, { ...build, id: 2, status: 'queued', conclusion: null }],
    [build, { ...build, id: 2, conclusion: 'cancelled' }]]) {
    assert.equal((await check(runs)).status, 'unknown');
  }
  for (const required of [null, [], [...rules, ...rules], [...rules, { type: 'workflows' }],
    [{ type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'build' }] } }]]) {
    assert.equal((await check([build], required)).status, 'unknown');
  }
  const incomplete = await check([build], rules, 2);
  assert.equal(incomplete.status, 'unknown');
  assert.doesNotMatch(JSON.stringify(incomplete), /secret/);
});
