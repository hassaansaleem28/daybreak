import './privacy.ts';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { runStages } from './workflow.ts';
import { configure, team, type Handoff, type Review } from './agents.ts';
import { atomic, hash, json, read, snapshot, verify } from './sample.ts';

process.umask(0o077);
const mode = process.argv[2];
async function main() {
const config = configure(mode);
const { values } = parseArgs({ args: process.argv.slice(3), options: {
  id: { type: 'string' }, 'stop-after-impact': { type: 'boolean' }, 'interrupt-verification': { type: 'boolean' },
} });
const reviewId = values.id ?? randomUUID();
if (!/^[a-zA-Z0-9_-]{1,64}$/.test(reviewId)) throw Error('Invalid review ID');
const base = snapshot('base');
const candidate = snapshot('candidate');
const implementation = ['src/main.ts','src/privacy.ts','src/sample.ts','src/agents.ts','src/policy.ts','src/workflow.ts','src/dependencies.ts','package-lock.json'].map(read).join('\n');
const key = hash(json([reviewId, base.revision, candidate.revision, config.identity, process.version, implementation]));
const runId = `recovery-${key.slice(0,24)}`;
const dir = `.daybreak/${runId}`;
const out = `runs/${runId}`;
mkdirSync(dir, { recursive: true });
mkdirSync(out, { recursive: true });
console.log(`${out}/report.md`);
function event(action: string, details: object = {}) {
  appendFileSync(`${out}/events.jsonl`, JSON.stringify({ at: new Date().toISOString(), reviewId, action, ...details }) + '\n');
}
const latest = `.daybreak/${reviewId}.latest`;
if (existsSync(latest) && read(latest) !== key) event('invalidated previous evidence', { candidate: candidate.revision });
atomic(latest, key);
const agents = team(config);
const checkpointFile = `${dir}/checkpoint.json`;
function receipt<T>(stage: string): T {
  return JSON.parse(read(`${dir}/${stage}.json`));
}
function stage(name: string, work: () => Promise<unknown>) {
  return async () => {
    const file = `${dir}/${name}.json`;
    if (existsSync(file)) event('reconciled', { name });
    else {
      event('started', { name });
      atomic(file, json(await work()));
      event('recorded', { name });
      if (name === 'verification' && values['interrupt-verification']) process.kill(process.pid, 'SIGKILL');
    }
  };
}
const verification = async () => ({ base: verify(`${dir}/base`, base), candidate: verify(`${dir}/candidate`, candidate) });
const stages = {
  impact: stage('impact', () => agents.impact(base.tree, candidate.tree)),
  verification: stage('verification', verification),
  review: stage('review', async () => {
    const handoff = receipt<Handoff>('impact');
    const checks = receipt<Awaited<ReturnType<typeof verification>>>('verification');
    return agents.review(handoff, {
      repo: 'local/daybreak', candidate: candidate.revision, changes: handoff.changes,
      baseTests: checks.base.tests, candidateTests: checks.candidate.tests, policyChange: false,
      history: null, jobs: [...checks.candidate.jobs, { name: 'Sonar', revision: candidate.revision, status: 'unknown' }],
    });
  }),
};
const checkpoint: AgentWorkflowCheckpoint | undefined = existsSync(checkpointFile) ? JSON.parse(read(checkpointFile)) : undefined;
if (checkpoint) event('resume', { reused: checkpoint.completedNodeIds });
if (checkpoint?.phase !== 'finished') {
  const result = await runStages(key, stages, checkpoint, (point, omegaRunId) => {
    atomic(checkpointFile, json(point));
    event('checkpoint', { omegaRunId, phase: point.phase, completed: point.completedNodeIds });
    if (values['stop-after-impact'] && point.nextNodeIds.includes('verification')) process.exit(0);
  });
  if (result.status !== 'succeeded') {
    event('workflow failed');
    throw Error('Workflow failed');
  }
}
if (snapshot('candidate').revision !== candidate.revision || snapshot('base').revision !== base.revision) throw Error('Stale evidence: rerun review');
const review = receipt<Review>('review');
const { decision, risk, action, reasons, evidence, coverage, failures } = review;
const baseJobs = receipt<Awaited<ReturnType<typeof verification>>>('verification').base.jobs;
const source = `Local npm snapshots and contracts; ${mode === 'offline' ? 'offline Omega Echo (deterministic notes)' : 'live model notes'}; no GitHub PR. History and Sonar unknown.`;
const report = { decision, evidence, action, reasons, risk, coverage, failures, human: review.human, matches: review.matches, scope: review.scope,
  source, reviewId, runId, base: base.revision, baseJobs };
const markdown = [
  `# ${decision} — Daybreak`, '', risk, '', `**Next:** ${action}`, '', source, '',
  ...reasons.map(r => `- ${r}`), '', '## Resolved impact',
  ...evidence.changes.flatMap(c => [`- ${c.pkg}: ${c.from ?? 'absent'} → ${c.to ?? 'absent'} (${c.kind})`,
    ...c.routes.map(r => `  - ${r.join(' → ')}`)]), '',
  `Base: ${base.revision}`, '', `Candidate: ${candidate.revision}`, '',
  '| Check | Base | Candidate |', '|---|---|---|',
  ...coverage.map(j => `| ${j.name} | ${baseJobs.find(b => b.name === j.name)?.status ?? 'unknown'} | ${j.status} |`), '',
  ...failures.map(f => `- ${f.service} ${f.classification}: \`${JSON.stringify(f.input)}\` expected accepted=${f.expected}, observed accepted=${f.accepted}`),
  '', 'See report.json for every assertion and events.jsonl for recovery. Maintainers alone decide whether to merge.', '',
].join('\n');
atomic(`${out}/report.json`, json(report));
atomic(`${out}/report.md`, markdown);
event('report available', { decision });
switch (decision) {
  case 'BLOCKED': console.log('BLOCKED'); break;
  case 'HUMAN REVIEW': console.log('HUMAN REVIEW'); break;
  case 'READY FOR REVIEW': console.log('READY FOR REVIEW'); break;
  default: console.log('INCOMPLETE');
}
}

await main().catch(() => {
  console.error(mode === 'live' ? 'Live mode requires DAYBREAK_BASE_URL, DAYBREAK_MODEL, DAYBREAK_API_KEY and DAYBREAK_ALLOW_LIVE=yes. Check configuration and provider.' : 'Local review failed. Check the Node/npm installation and sample inputs.');
  process.exitCode = 1;
});
