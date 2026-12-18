import { z } from 'zod';
import { file, number, repo, sha, web, type Get } from './github-api.ts';
import { parseLock } from './manifests.ts';
import { compare, type Change, type Revert } from './policy.ts';

const merged = z.object({ number, title: z.string(), body: z.string().nullable(), merged_at: z.string(),
  merge_commit_sha: sha, base: z.object({ repo: z.object({ full_name: z.literal(repo) }) }) });
type Past = z.infer<typeof merged>;
const link = (p: Past) => `${web}/pull/${p.number}`;
const text = (p: Past) => `${p.title}\n${p.body ?? ''}`.slice(0,8000);
const issue = z.object({ number, state: z.enum(['open','closed']), pull_request: z.unknown().optional() });
function refs(p: Past) {
  const ids = new Set<number>();
  for (const match of text(p).matchAll(/(?:^|\s|\()#([1-9]\d{0,8})\b/g)) ids.add(Number(match[1]));
  for (const part of text(p).split(`${web}/`).slice(1)) {
    const id = /^(?:issues|pull)\/([1-9]\d{0,8})\b/.exec(part);
    if (id) ids.add(Number(id[1]));
  }
  return ids;
}
function transitions(changes: Change[]) {
  return changes.flatMap(c => c.from && c.to && c.from !== c.to ? c.routes.map(r => ({
    workspace: r[0], pkg: c.pkg, from: c.from!, to: c.to!,
  })) : []);
}
async function mergedChanges(get: Get, pr: Past) {
  const commit = z.object({ sha, parents: z.array(z.object({ sha })).min(1) }).parse(await get(`commits/${pr.merge_commit_sha}`));
  if (commit.sha !== pr.merge_commit_sha) throw Error('Wrong commit');
  const lock = async (ref: string) => parseLock(await file(get,ref,'package-lock.json'));
  const gaps = new Set<string>();
  const changes = compare(await lock(commit.parents[0].sha),await lock(commit.sha),gaps);
  if (gaps.size) throw Error('Incomplete historical mapping');
  return transitions(changes);
}

export async function history(get: Get, changes: Change[]) {
  const scope = 'Up to 40 most recently updated closed PRs (2 × 20); inspect up to 8 merged first-parent lock diffs and 5 issue references. PR titles and first 8k characters only; no comments or standalone reverts.';
  const omissions = new Set<string>();
  const leads = new Set<string>();
  const verified: Revert[] = [];
  const issues: { url: string; state: string; linkedFrom: string }[] = [];
  const upgrades: { url: string; commit: string; workspace: string; pkg: string; from: string; to: string }[] = [];
  const window: Past[] = [];
  let scanned = 0;
  let inspected = 0;
  function unavailable(error: unknown) {
    omissions.add(error instanceof Error && error.message === 'Rate limited' ? 'Rate limited' : 'Historical data unavailable or invalid');
  }
  try {
    for (let page = 1; page <= 2; page++) {
      const rows = z.array(z.object({ merged_at: z.string().nullable() }).passthrough()).max(20)
        .parse(await get(`pulls?state=closed&sort=updated&direction=desc&per_page=20&page=${page}`));
      scanned += rows.length;
      for (const row of rows) if (row.merged_at) window.push(merged.parse(row));
      if (rows.length < 20) break;
    }
  } catch (error) { unavailable(error); }
  if (window.length > 8) omissions.add('Merged PR inspection capped');
  const targets = transitions(changes);
  const records = [];
  for (const pr of window.slice(0,8)) {
    if (text(pr).length === 8000) omissions.add('Reference text truncated');
    try {
      const diff = await mergedChanges(get, pr);
      records.push({ pr, diff });
      inspected++;
    } catch (error) { unavailable(error); if (/revert/i.test(pr.title)) leads.add(link(pr)); }
  }
  let lookups = 0;
  for (const { pr, diff } of records) {
    const matches = targets.filter(t => diff.some(d => d.workspace === t.workspace && d.pkg === t.pkg && d.from === t.from && d.to === t.to));
    if (!matches.length && /revert/i.test(pr.title)) leads.add(link(pr));
    for (const t of matches) {
      upgrades.push({ url: link(pr), commit: pr.merge_commit_sha, ...t });
      for (const other of records) {
        if (other.pr.merged_at <= pr.merged_at || !/\brevert(?:s|ed)?\b/i.test(text(other.pr))) continue;
        const referenced = refs(other.pr).has(pr.number) || text(other.pr).includes(pr.merge_commit_sha);
        const reversed = other.diff.some(d => d.workspace === t.workspace && d.pkg === t.pkg && d.from === t.to && d.to === t.from);
        if (referenced && reversed) verified.push({ ...t, repo, pr: link(pr), revert: link(other.pr), fixed: false });
        else if (referenced || reversed) leads.add(link(other.pr));
      }
    }
    if (!matches.length && !/revert/i.test(pr.title)) continue;
    for (const id of refs(pr)) {
      if (window.some(p => p.number === id)) continue;
      if (++lookups > 5) { omissions.add('Issue lookups capped'); break; }
      try {
        const data = issue.parse(await get(`issues/${id}`));
        if (!data.pull_request && data.number === id) issues.push({ url: `${web}/issues/${id}`, state: data.state, linkedFrom: link(pr) });
      } catch (error) { unavailable(error); }
    }
  }
  for (const match of verified) {
    leads.delete(match.revert!);
    match.issue = issues.find(i => i.linkedFrom === match.revert || i.linkedFrom === match.pr)?.url;
  }
  const status = omissions.has('Rate limited') ? 'rate-limited' : omissions.size ? (scanned ? 'partial' : 'unavailable') : 'complete within window';
  return { scope, status, scanned, inspected, verified, upgrades, issues, tentative: [...leads], omissions: [...omissions] };
}
