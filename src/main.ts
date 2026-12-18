import './privacy.ts';
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { AgentWorkflowRunner, defineWorkflow, toolStep, type AgentWorkflowCheckpoint } from '@future-agi/omega-core';
import { createOmega, tool } from '@future-agi/omega-sdk';
import { configure, team, type Handoff, type Review } from './agents.ts';
import { atomic, hash, json, read, snapshot, verify } from './sample.ts';

process.umask(0o077);
const mode = process.argv[2];
const config = configure(mode);
const { values } = parseArgs({ args: process.argv.slice(3), options: {
  id: { type: 'string' }, 'stop-after-impact': { type: 'boolean' }, 'interrupt-verification': { type: 'boolean' },
} });
const reviewId = values.id ?? randomUUID();
if (!/^[a-zA-Z0-9_-]{1,64}$/.test(reviewId)) throw Error('Invalid review ID');
const base = snapshot('base');
const candidate = snapshot('candidate');
const implementation = ['src/main.ts','src/privacy.ts','src/sample.ts','src/agents.ts','src/policy.ts','package-lock.json'].map(read).join('\n');
const key = hash(json([reviewId, base.revision, candidate.revision, config.identity, process.version, implementation]));
const runId = `${reviewId}-${key.slice(0,16)}`;
const dir = `.daybreak/${runId}`;
const out = `runs/${runId}`;
mkdirSync(dir, { recursive: true });
mkdirSync(out, { recursive: true });
console.log(`Review ${reviewId} • ${mode} • ${out}`);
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
  const task = tool({ name, description: `Run ${name} for this local review`, execute: async () => {
    const file = `${dir}/${name}.json`;
    if (existsSync(file)) event('reconciled', { name });
    else {
      event('started', { name });
      atomic(file, json(await work()));
      event('recorded', { name });
      if (name === 'verification' && values['interrupt-verification']) process.kill(process.pid, 'SIGKILL');
    }
    return { content: `${key}:${name}` };
  } });
  return toolStep(name, task, { arguments: {} });
}
const verification = async () => ({ base: verify(`${dir}/base`, base), candidate: verify(`${dir}/candidate`, candidate) });
const workflow = defineWorkflow({ name: 'Daybreak', steps: [
  stage('impact', () => agents.impact(base.tree, candidate.tree)),
  stage('verification', verification),
  stage('review', async () => {
    const handoff = receipt<Handoff>('impact');
    const checks = receipt<Awaited<ReturnType<typeof verification>>>('verification');
    return agents.review(handoff, {
      repo: 'local/daybreak', candidate: candidate.revision, changes: handoff.changes,
      baseTests: checks.base.tests, candidateTests: checks.candidate.tests, policyChange: false,
      history: null, jobs: [...checks.candidate.jobs, { name: 'Sonar', revision: candidate.revision, status: 'unknown' }],
    });
  }),
] });
const runner = new AgentWorkflowRunner({
  runtime: createOmega({ tools: workflow.tools }).runtime, journal: false, durability: 'sync',
  onCheckpoint(checkpoint, ctx) {
    atomic(checkpointFile, json(checkpoint));
    event('checkpoint', { omegaRunId: ctx.workflowRunId, phase: checkpoint.phase, completed: checkpoint.completedNodeIds });
    if (values['stop-after-impact'] && checkpoint.nextNodeIds.includes('verification')) process.exit(0);
  },
});
const checkpoint: AgentWorkflowCheckpoint | undefined = existsSync(checkpointFile) ? JSON.parse(read(checkpointFile)) : undefined;
const input = { input: key };
if (checkpoint) event('resume', { reused: checkpoint.completedNodeIds });
if (checkpoint?.phase !== 'finished') {
  const result = checkpoint ? await runner.resume(workflow.workflow, input, { checkpoint }) : await runner.run(workflow.workflow, input);
  if (result.status !== 'succeeded') {
    event('workflow failed');
    throw Error(mode === 'offline' ? json(result.output) : 'Live workflow failed; inspect private checkpoint and provider configuration');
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
console.log(markdown);
