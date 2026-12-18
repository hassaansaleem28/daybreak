import './privacy.ts';
import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { configure, team, type Handoff, type Review } from './agents.ts';
import { collectChecks } from './checks.ts';
import { mergePoint, selected, repo, type Get, type Pull } from './github-api.ts';
import { history } from './history.ts';
import { snapshots, explainManifests } from './manifests.ts';
import { atomic, hash, json, read } from './sample.ts';
import { runStages } from './workflow.ts';
import { markdown } from './github-report.ts';

const policy = 'github-readonly-v1';
const agents = team(configure('offline'));
async function analyze(get: Get, pull: Pull) {
  const gaps = new Set<string>();
  let mergeBase: string | null = null;
  try {
    const point = await mergePoint(get,pull.base,pull.head);
    mergeBase = point.mergeBase;
    const { before, after } = await snapshots(get,mergeBase,pull.head,point.files,gaps);
    const handoff = await agents.impact(before.tree,after.tree,gaps);
    const declarations = explainManifests(before,after,handoff.changes,gaps);
    return { mergeBase, handoff, declarations, gaps: [...gaps], reusable: !gaps.size };
  } catch {
    gaps.add('Merge base or npm snapshots inaccessible, malformed or unsupported');
    return { mergeBase, handoff: await agents.impact({},{}), declarations: [], gaps: [...gaps], reusable: false };
  }
}
async function refresh(get: Get, pull: Pull, handoff: Handoff) {
  const checks = await collectChecks(get,pull.head);
  const memory = await history(get,handoff.changes);
  return { checks, memory };
}
type Analysis = Awaited<ReturnType<typeof analyze>>;
type Mutable = Awaited<ReturnType<typeof refresh>>;
export type GithubReport = Review & Mutable & {
  pull: Omit<Pull,'title'>; source: string; reviewId: string; policy: string; implementation: string;
  mergeBase: string | null; declarations: Analysis['declarations']; recovery: string; checkedAt: string;
  final: { base: string; head: string } | null; gaps: string[];
};

export async function reviewPull(get: Get, pr: number, source: 'fixture'|'GitHub') {
  const pull = await selected(get,pr);
  const implementation = hash(json(readdirSync('src').filter(f => f.endsWith('.ts')).sort().map(f => read(`src/${f}`))) + read('package-lock.json'));
  const reviewId = hash(json([source,repo,pr,pull.base,pull.head,policy,implementation]));
  const dir = `.daybreak/gh-${reviewId}`;
  const out = `runs/gh-${randomUUID()}`;
  for (const path of [dir,out]) mkdirSync(path,{ recursive: true, mode: 0o700 });
  function event(action: string, details: object = {}) {
    const line = JSON.stringify({ at: new Date().toISOString(), reviewId, source, action, ...details });
    appendFileSync(`${out}/events.jsonl`,line + '\n',{ mode: 0o600 });
  }
  const receipt = `${dir}/impact.json`;
  const resume = `${dir}/immutable.json`;
  let analysis: Analysis | undefined = existsSync(receipt) ? JSON.parse(read(receipt)) : undefined;
  const checkpoint: AgentWorkflowCheckpoint | undefined = analysis && existsSync(resume) ? JSON.parse(read(resume)) : undefined;
  const recovery = checkpoint ? 'Resumed immutable impact' : analysis ? 'Reconciled impact receipt' : 'Fresh impact';
  event(recovery);
  let mutable: Mutable;
  let report: GithubReport | undefined;
  const result = await runStages(reviewId, {
    async impact() {
      analysis ??= await analyze(get,pull);
      if (analysis.reusable) atomic(receipt,json(analysis));
    },
    async verification() {
      if (!analysis) throw Error('Missing handoff');
      mutable = await refresh(get,pull,analysis.handoff);
      event('Refreshed checks and history');
    },
    async review() {
      if (!analysis) throw Error('Missing handoff');
      const { checks, memory } = mutable;
      const gaps = [...analysis.gaps,...checks.gaps,...memory.omissions,'Branch protection requirements unknown'];
      const latest = await selected(get,pr).catch(() => null);
      const final = latest && { base: latest.base, head: latest.head };
      const stale = final?.head !== pull.head || final?.base !== pull.base;
      const review = await agents.review(analysis.handoff, {
        repo, candidate: pull.head, changes: analysis.handoff.changes, jobs: checks.jobs, policyChange: false,
        github: { required: checks.required, gaps, stale }, baseTests: [], candidateTests: [], history: memory.verified,
      });
      const { title: _title, ...identity } = pull;
      report = { ...review, ...mutable, source, policy, implementation, reviewId, pull: identity, final, gaps,
        recovery, checkedAt: new Date().toISOString(), mergeBase: analysis.mergeBase, declarations: analysis.declarations,
        action: stale ? 'Refresh the PR and repeat the comparison.' : review.human ? review.action : 'Confirm required jobs and obtain paired contracts and independent Sonar evidence for this head.' };
    },
  }, checkpoint, (point, omegaRunId) => {
    atomic(`${dir}/checkpoint.json`,json(point));
    if (analysis?.reusable && point.nextNodeIds.includes('verification')) atomic(resume,json(point));
    event('checkpoint',{ omegaRunId, phase: point.phase, completed: point.completedNodeIds });
  });
  if (result.status !== 'succeeded' || !report) throw Error('Review unavailable');
  atomic(`${out}/report.json`,json(report));
  atomic(`${out}/report.md`,markdown(report));
  event('report available',{ decision: report.decision });
  return { out, report };
}
