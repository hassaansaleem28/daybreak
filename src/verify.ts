import './privacy.ts';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { candidate, ci } from './candidate.ts';
import { collectChecks } from './checks.ts';
import { mergePoint, sha, type Get } from './github-api.ts';
import { authenticate, type Proposal } from './proposal.ts';
import { identity, runtime, verifier } from './repair-evidence.ts';
import { privateDir } from './repair.ts';
import { atomic, hash, json } from './sample.ts';
import { sonar, type Gate } from './sonar.ts';
import { runStages } from './workflow.ts';
import { markdown } from './morning.ts';

const now = () => new Date().toISOString();
const services = {engine:runtime,sonar,ci,candidate};
type Services = typeof services;
export type Request = {pr:number;run:string;revision?:string};
function contracts(p:Proposal, engine:typeof runtime) {
  const key = hash(json(['verify-v1',p.key,p.fingerprint]));
  const dir = `.daybreak/verify-${key}`;
  privateDir(dir);
  // Independent namespace: never reuse the repair workflow's claimed measurements.
  const check = verifier(p.inputs,engine,dir,key);
  const result = check.verify(p.patch.replacement);
  const count = (rows:typeof result.rows) => rows.filter(r=>r.pass).length;
  const rows = result.rows.map((r,i)=>({id:r.id,service:r.service,quantity:r.input.quantity ?? 'missing',expected:r.expected,
    baseline:check.paired.base[i].accepted,candidate:check.paired.candidate[i].accepted,proposal:r.accepted}));
  return {version:1,key,rows,versions:p.inputs.content.pins.map(pin=>pin.version),known:check.known,restored:result.restored,baseline:count(check.paired.base),
    upgrade:count(check.paired.candidate),proposal:count(result.rows),total:result.rows.length};
}
async function current(get:Get,p:Proposal,revision:string|undefined,s:Services) {
  try {
    if (revision) await s.candidate(get,p.id,revision,p.patch.replacement);
    const point = await mergePoint(get,p.id.base,p.id.head);
    return point.mergeBase === p.inputs.content.base && isDeepStrictEqual(await identity(get,p.id.number),p.id);
  } catch { return false; }
}
async function observe(get:Get,p:Proposal,revision:string|undefined,s:Services) {
  const main = await s.sonar(p.id.tip,'main');
  const original = await collectChecks(get,p.id.head);
  let quality:Gate | null = null;
  let checks:Awaited<ReturnType<typeof ci>> | null = null;
  if (revision && await current(get,p,revision,s)) {
    quality = await s.sonar(revision,`daybreak/repair-${p.id.number}`);
    checks = await s.ci(get,revision);
  }
  const matched = await current(get,p,revision,s);
  return {at:now(),main,original,quality,checks,matched};
}
type Observation = Awaited<ReturnType<typeof observe>>;
function decide(p:Proposal,c:ReturnType<typeof contracts>,first:Observation,last:Observation,revision?:string) {
  if (!c.restored || [first,last].some(o=>o.quality?.status === 'failed' || o.checks?.status === 'failed' && last.checks?.status !== 'passed')) return 'BLOCKED';
  if (!first.matched || !last.matched || !c.known) return 'INCOMPLETE';
  if (!revision) return 'LOCAL ONLY';
  if (last.checks?.status !== 'passed' || last.quality?.status !== 'passed' ||
      first.checks?.status !== 'passed' || first.quality?.status !== 'passed' || first.quality.evidenceUrl !== last.quality.evidenceUrl ||
      p.id.tip !== p.id.base || p.id.tip !== p.inputs.content.base) return 'INCOMPLETE';
  return 'ELIGIBLE FOR HUMAN REVIEW';
}
function summary(p:Proposal,request:Request,c:ReturnType<typeof contracts>,first:Observation,last:Observation) {
  const proposal = decide(p,c,first,last,request.revision);
  const original = c.known ? 'BLOCKED' : 'INCOMPLETE';
  const action = {
    'INCOMPLETE':'Refresh the PR and obtain complete matching evidence before reconsidering.',
    'BLOCKED':'Investigate the failed proposal evidence before any publication or review.',
    'LOCAL ONLY':'Inspect the local guard and seek separate authorization for an exact candidate branch.',
    'ELIGIBLE FOR HUMAN REVIEW':'Review the importer guard and policy manually; no merge is authorized.',
  }[proposal];
  return {version:1,decision:`${p.mode} · PR #${p.id.number} at ${p.id.head.slice(0,7)}: ${original}; proposal: ${proposal}.`,
    original,proposal,action,mode:p.mode,repair:request.run,created:p.created,attempt:p.attempt,id:p.id,mergeBase:p.inputs.content.base,
    worker:p.worker,elapsedMs:p.elapsedMs,usage:p.usage,reconciled:p.reconciled,
    local:{fingerprint:p.fingerprint,patch:hash(p.patch.diff),sha:null},published:request.revision ?? null,
    contracts:c,first,last,link:first.matched && last.matched && c.known && c.restored};
}
export type Morning = ReturnType<typeof summary>;
export async function verify(get:Get,request:Request,s:Services = services) {
  const revision = request.revision === undefined ? undefined : sha.parse(request.revision);
  const out = `runs/verify-${randomUUID()}`;
  privateDir('runs');
  privateDir(out);
  let p:Proposal, measured:ReturnType<typeof contracts>, first:Observation, report:Morning|undefined;
  const result = await runStages(out,{
    async authenticate() { p = await authenticate(get,request.pr,request.run,s.engine); },
    async contracts() {
      measured = contracts(p,s.engine);
      atomic(`${out}/contracts.json`,json(measured));
    },
    async observe() {
      first = await observe(get,p,revision,s);
      atomic(`${out}/observations.json`,json(first));
    },
    async reconcile() {
      const last = await observe(get,p,revision,s);
      report = summary(p,request,measured,first,last);
      if (report.link) atomic(`${out}/proposal.diff`,p.patch.diff);
      atomic(`${out}/report.json`,json(report));
      atomic(`${out}/report.md`,markdown(report));
    },
  },undefined,point=>atomic(`${out}/omega.json`,json({version:1,point})));
  if (result.status !== 'succeeded' || !report) throw Error('Verification incomplete');
  return {out,report:report as Morning};
}
