import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { number, repo, sha } from './github-api.ts';
import { workerFields, workerSummary } from './dashboard/worker.ts';
import { privateRead } from './private-read.ts';
import { runId } from './proposal.ts';
import { target } from './repair-evidence.ts';
import { validate } from './repair-worker.ts';
import { hash, json, read } from './sample.ts';

// Only closed vocabularies, numeric evidence and content identifiers reach the browser.
export const time = z.iso.datetime();
export const reference = z.string().regex(/^(?:shift|gh|verify|repair)-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
export function report(id:string) {
  return JSON.parse(privateRead(`runs/${reference.parse(id)}/report.json`,2*1024*1024)) as unknown;
}
const identity = z.object({repo:z.literal(repo),number,head:sha,base:sha,baseRef:z.literal('main'),tip:sha});
const version = z.string().regex(/^\d{1,5}\.\d{1,5}\.\d{1,5}$/);
const status = z.enum(['passed','failed','unknown','pending','skipped','stale']);
const checks = z.object({jobs:z.array(z.object({name:z.string(),revision:sha,status})),
  records:z.array(z.object({name:z.string(),revision:sha,status})),gaps:z.array(z.string())});
function observed(data:z.infer<typeof checks>,head:string) {
  const build = data.jobs.find(j=>j.name==='build' && j.revision===head);
  const sonar = data.records.filter(r=>r.name.startsWith('Sonar') && r.revision===head);
  return {build:data.gaps.length ? 'unknown' : build?.status ?? 'unknown',githubSonar:sonar.length===1 ? sonar[0].status : 'unknown'};
}
const verdict = z.enum(['BLOCKED','INCOMPLETE','HUMAN REVIEW','READY FOR REVIEW']);
const service = z.enum(['orders','importer']);
const quantity = z.union([z.number(),z.literal('missing')]);
const key = z.string().regex(/^case-\d{1,3}$/);
const row = z.object({id:key,service,quantity,expected:z.boolean(),baseline:z.boolean(),candidate:z.boolean(),proposal:z.boolean().nullable()});
export type Row = z.infer<typeof row>;
const assertion = z.object({id:key,service,expected:z.boolean(),accepted:z.boolean(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),
  input:z.object({sku:z.literal('[redacted]'),quantity:z.number().optional()})});
const paired = z.object({base:z.array(assertion).max(100),candidate:z.array(assertion).max(100),
  validation:z.array(z.object({id:key,before:z.unknown(),after:z.unknown()})).max(50)});
const review = z.object({source:z.enum(['GitHub','fixture']),pull:identity.omit({tip:true}),initialTip:sha.nullable(),mergeBase:sha.nullable(),
  final:z.object({base:sha,head:sha,baseRef:z.literal('main'),tip:sha.nullable()}).nullable(),checkedAt:time,decision:verdict,checks,
  replay:z.object({status:z.enum(['completed','skipped','failed','unavailable','timeout']),paired:paired.optional(),
    content:z.object({base:sha,head:sha,pins:z.array(z.object({version})).length(2)}).optional()})});
function reviewRows(data:z.infer<typeof paired>) {
  if (!data.base.length || data.base.length!==data.candidate.length || data.validation.length*2!==data.base.length) throw Error('Partial comparison');
  return data.base.map(({accepted,...before},i)=>{
    const {accepted:candidate,...after} = data.candidate[i];
    if (!isDeepStrictEqual(before,after) || before.id!==`case-${Math.floor(i/2)}` || before.service!==(i%2 ? 'importer':'orders')) throw Error('Different assertions');
    return row.parse({...before,quantity:before.input.quantity ?? 'missing',baseline:accepted,candidate,proposal:null});
  });
}
export function reviewItem(id:string,tip:string|null,synthetic=false) {
  if (!id.startsWith('gh-')) throw Error('Wrong source');
  const r = review.parse(report(id));
  if ((r.source==='fixture')!==synthetic) throw Error('Unexpected provenance');
  const {pull:p,final:f,replay} = r;
  const stale = !tip || tip!==r.initialTip || tip!==f?.tip || f.base!==p.base || f.head!==p.head;
  const measured = !stale && replay.status==='completed' && replay.paired && replay.content?.head===p.head && replay.content.base===r.mergeBase;
  const rows = measured ? reviewRows(replay.paired!) : [];
  const changed = rows.filter(x=>x.service==='importer' && x.quantity==='missing' && !x.expected && !x.baseline && x.candidate);
  const regression = changed.length>0 && changed.every(x=>replay.paired?.validation.some(v=>v.id===x.id && v.before==='absent' && v.after===1));
  return {...p,ref:id,mergeBase:r.mergeBase,tip,at:r.checkedAt,stale,regression,rows,replay:stale?'stale':replay.status,
    versions:measured ? replay.content!.pins.map(pin=>pin.version) : [],original:stale?'INCOMPLETE':r.decision,
    ...observed(r.checks,p.head),proposal:'NOT PROPOSED',published:null as string|null,ci:'unknown',gate:'unknown',diff:'',fixture:false};
}

const gate = z.object({status:z.enum(['passed','failed','unknown']),reason:z.string().optional()});
const observation = z.object({at:time,main:gate,matched:z.boolean(),original:checks,quality:gate.nullable(),checks:gate.extend({revision:sha}).nullable()});
const rows = z.array(row).min(2).max(100);
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const verification = z.object({version:z.literal(1),id:identity,mergeBase:sha,created:time,repair:runId,...workerFields,
  original:verdict,proposal:z.enum(['BLOCKED','INCOMPLETE','LOCAL ONLY','ELIGIBLE FOR HUMAN REVIEW']),link:z.boolean(),
  published:sha.nullable(),local:z.object({patch:digest,fingerprint:digest,sha:z.null()}),first:observation,last:observation,
  contracts:z.object({known:z.boolean(),restored:z.boolean(),baseline:z.int(),upgrade:z.int(),proposal:z.int(),total:number,
    rows:rows.optional(),versions:z.tuple([version,version]).optional()})});
type Snapshot = z.infer<typeof verification>;
function legacyRows(r:Snapshot) {
  const repair = z.object({id:identity,mergeBase:sha,patch:digest,mode:z.literal(r.mode),rows}).parse(report(r.repair));
  if (!isDeepStrictEqual(repair.id,r.id) || repair.mergeBase!==r.mergeBase || repair.patch!==r.local.patch) throw Error('Different repair');
  return repair.rows;
}
function safeDiff(id:string,r:Snapshot) {
  if (!r.link || !r.contracts.restored || !r.contracts.known) return '';
  const patch = privateRead(`runs/${id}/proposal.diff`,8192);
  const source = read(target);
  if (hash(source)!=='a0bce43569bf0bee8228a319069f5be5129c64d99e8e3a85e08407f31710e8aa' || hash(patch)!==r.local.patch) return '';
  const replacement = source.replace('    return parsed.success && parsed.data.quantity !== undefined;',()=>patch.split('\n')[5].slice(1));
  const verified = validate(json({path:target,replacement}),source);
  if (verified.diff!==patch || hash(json({parent:r.id.head,path:target,replacement}))!==r.local.fingerprint) return '';
  return verified.diff;
}
export function snapshot(id:string) {
  if (!id.startsWith('verify-')) throw Error('Wrong source');
  const r = verification.parse(report(id));
  const {contracts:c,last,first,published} = r;
  const cases = c.rows ?? legacyRows(r);
  const count = (side:'baseline'|'candidate'|'proposal')=>cases.filter(x=>x[side]===x.expected).length;
  if (cases.length!==c.total || count('baseline')!==c.baseline || count('candidate')!==c.upgrade || count('proposal')!==c.proposal ||
    cases.some((x,i)=>x.proposal===null || x.id!==`case-${Math.floor(i/2)}` || x.service!==(i%2?'importer':'orders'))) throw Error('Partial evidence');
  const stale = !first.matched || !last.matched || !!last.checks && last.checks.revision!==published;
  let diff = '';
  try { if (!stale) diff = safeDiff(id,r); } catch { /* Missing or altered patch stays private. */ }
  const item = {...r.id,ref:id,mergeBase:r.mergeBase,at:last.at,stale,regression:c.known && !stale && cases.some(x=>x.service==='importer' && x.quantity==='missing' && !x.baseline && x.candidate),
    rows:stale?[]:cases,replay:stale?'stale':'completed',versions:c.versions ?? [],original:stale?'INCOMPLETE':r.original,
    ...observed(last.original,r.id.head),proposal:stale?'INCOMPLETE':r.proposal,published,ci:published && !stale ? last.checks?.status ?? 'unknown':'unknown',
    gate:published && !stale ? last.quality?.status ?? 'unknown':'unknown',diff,fixture:r.mode==='fixture',
    mode:r.mode,attempt:r.attempt,elapsedMs:r.elapsedMs,usage:r.usage,reconciled:r.reconciled,
    workerSummary:`${workerSummary(r)} · independent verification: ${stale?'stale — refresh before acting':r.proposal}. ${diff?'Review the local guard and current main.':'Local diff unavailable; inspect the evidence.'}`};
  return {item,created:r.created,first:first.at,repair:r.repair,main:last.main.reason==='DAYBREAK_SONAR_TOKEN is missing'?'missing token':last.main.status};
}
