import './privacy.ts';
import { appendFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { configure, team, type Handoff, type Review } from './agents.ts';
import { collectChecks } from './checks.ts';
import { branchTip, mergePoint, selected, repo, type Get, type Pull } from './github-api.ts';
import { history } from './history.ts';
import { snapshots, explainManifests } from './manifests.ts';
import { atomic, hash, json, read } from './sample.ts';
import { runStages } from './workflow.ts';
import { markdown } from './github-report.ts';

import { replay, type Replay } from './replay.ts';
import { planMigration, type Planning } from './planner.ts';

const policy = 'github-replay-v2';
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
    const files = point.files?.length === 2 && point.files.every(p => ['sample/validation/package.json','package-lock.json'].includes(p)) ? point.files : [];
    return { mergeBase, handoff, declarations, files, gaps: [...gaps], reusable: !gaps.size };
  } catch {
    gaps.add('Merge base or npm snapshots inaccessible, malformed or unsupported');
    return { mergeBase, files: [], handoff: await agents.impact({},{}), declarations: [], gaps: [...gaps], reusable: false };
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
  initialTip: string | null; replay: Replay; planning: Planning;
  final: { base: string; head: string; baseRef: string | null; tip: string | null } | null; gaps: string[];
};

export async function reviewPull(get: Get, pr: number, source: 'fixture'|'GitHub', options: {verify?:boolean; live?:boolean; observe?:(stage:'selection'|'impact'|'contracts'|'checks', outcome:'refreshed'|'reused'|'measured'|'unavailable', head:string, out:string)=>void} = {}) {
  const pull = await selected(get,pr);
  const initialTip = await branchTip(get,pull.baseRef);
  const implementation = hash(json(readdirSync('src').filter(f => f.endsWith('.ts')).sort().map(f => read(`src/${f}`))) + read('package-lock.json'));
  const reviewId = hash(json([source,repo,pr,pull.baseRef,pull.base,pull.head,policy,implementation]));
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
  options.observe?.('selection','refreshed',pull.head,out);
  if (analysis) options.observe?.('impact','reused',pull.head,out);
  let measurement: Replay = { status:'skipped', reason:'Verification not requested' };
  let planning: Planning;
  let mutable: Mutable;
  let report: GithubReport | undefined;
  const result = await runStages(reviewId, {
    async impact() {
      if (!analysis) {
        analysis = await analyze(get,pull);
        options.observe?.('impact',analysis.reusable ? 'measured' : 'unavailable',pull.head,out);
      }
      if (analysis.reusable) atomic(receipt,json(analysis));
    },
    async verification() {
      if (!analysis) throw Error('Missing handoff');
      if (options.verify) {
        measurement = analysis.mergeBase && analysis.reusable && analysis.files.length && initialTip
          ? await replay(get,dir,reviewId,analysis.mergeBase,pull.head,analysis.files)
          : { status:'unavailable', reason:!initialTip ? 'Independent base tip unavailable' : 'Unsupported or incomplete dependency-only comparison' };
      }
      options.observe?.('contracts',measurement.status !== 'completed' ? 'unavailable' : measurement.reused?.length === 2 ? 'reused' : 'measured',pull.head,out);
      event('Scoped replay',{ status:measurement.status, reused:measurement.reused });
      planning = await planMigration({ repo, candidate:pull.head, changes:analysis.handoff.changes, jobs:[], history:null,
        policyChange:false, baseTests:measurement.paired?.base ?? [], candidateTests:measurement.paired?.candidate ?? [] },!!options.live);
      event('Migration Planner',{ mode:planning.mode });
      mutable = await refresh(get,pull,analysis.handoff);
      options.observe?.('checks',mutable.checks.gaps.length ? 'unavailable' : 'refreshed',pull.head,out);
      event('Refreshed checks and history');
    },
    async review() {
      if (!analysis) throw Error('Missing handoff');
      const { checks, memory } = mutable;
      const gaps = [...analysis.gaps,...checks.gaps,...memory.omissions,'Branch protection requirements unknown'];
      const latest = await selected(get,pr).catch(() => null);
      const tip = await branchTip(get,pull.baseRef);
      const final = latest && { base: latest.base, head: latest.head, baseRef: latest.baseRef, tip };
      const stale = final?.head !== pull.head || final?.base !== pull.base || final?.baseRef !== pull.baseRef || initialTip !== tip;
      if (!initialTip || !tip) gaps.push('Independent base branch tip unknown');
      if (initialTip !== tip) gaps.push('Base branch moved during review');
      if (tip && tip !== pull.base) gaps.push('PR-supplied base differs from current branch tip; not a merge test');
      if (measurement.status !== 'completed') gaps.push(measurement.reason);
      if (stale) {
        measurement = { status:'skipped',reason:'Stale observation; replay withheld' };
        planning = { mode:'skipped',reason:'Stale observation; notes withheld',facts:{...planning.facts,contracts:[]} };
      }
      const review = await agents.review(analysis.handoff, {
        repo, candidate: pull.head, changes: analysis.handoff.changes, jobs: checks.jobs, policyChange: false,
        github: { required: checks.required, gaps, stale }, baseTests: measurement.paired?.base ?? [],
        candidateTests: measurement.paired?.candidate ?? [], history: memory.verified,
      });
      const { title: _title, ...identity } = pull;
      report = { ...review, ...mutable, replay:measurement, planning, source, policy, implementation, reviewId, pull: identity, initialTip, final, gaps,
        recovery, checkedAt: new Date().toISOString(), mergeBase: analysis.mergeBase, declarations: analysis.declarations,
        action: stale ? 'Refresh the PR and repeat the comparison.' : review.human ? review.action : 'Confirm required jobs and obtain missing evidence for this exact head.' };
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
