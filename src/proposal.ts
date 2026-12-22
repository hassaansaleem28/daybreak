import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { repo, sha, type Get } from './github-api.ts';
import { image } from './isolation.ts';
import { privateRead } from './private-read.ts';
import { identity, target, type runtime } from './repair-evidence.ts';
import { implementationId, policy, repairDirectory } from './repair.ts';
import { provenance, groqProvenance } from './cerebras.ts';
import { usage, validate } from './repair-worker.ts';
import { hash, json } from './sample.ts';

export const runId = z.string().regex(/^repair-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const attempt = z.union([z.literal(1),z.literal(2)]);
const elapsedMs = z.number().int().nonnegative();
const anchor = z.strictObject({version:z.literal(1),key:digest,report:digest,completion:digest});
const row = z.strictObject({id:z.string().regex(/^case-[0-7]$/),service:z.enum(['importer','orders']),
  quantity:z.union([z.number(),z.literal('missing')]),expected:z.boolean(),baseline:z.boolean(),candidate:z.boolean(),proposal:z.boolean()});
const report = z.strictObject({id:z.strictObject({repo:z.literal(repo),number:z.number().int().positive(),base:sha,head:sha,tip:sha,baseRef:z.literal('main')}),
  mergeBase:sha,key:digest,policy:z.literal(policy),implementation:digest,originalDecision:z.literal('BLOCKED'),
  status:z.string(),reason:z.string(),rows:z.array(row).length(16),mode:z.enum(['fixture','tirion','cerebras','groq']),worker:z.string().max(200),
  reconciled:z.boolean(),attempt,elapsedMs,usage:usage.optional(),patch:digest,stages:z.array(z.string()),at:z.iso.datetime()});
const done = z.strictObject({key:digest,attempt,elapsedMs,usage:usage.optional(),status:z.literal('accepted'),replacement:z.string().max(2048),patch:digest});
const reserved = z.strictObject({key:digest,attempt,start:z.number().int().positive()});

export async function authenticate(get:Get, pr:number, run:string, engine:typeof runtime) {
  const path = `runs/${runId.parse(run)}`;
  const seal = anchor.parse(JSON.parse(privateRead(`.daybreak/${run}.json`,1024)));
  const raw = privateRead(`${path}/report.json`);
  if (hash(raw) !== seal.report) throw Error('Report mismatch');
  const saved = report.parse(JSON.parse(raw));
  const {mode,worker} = saved;
  if ((mode==='cerebras'||mode==='groq') && (worker!==(mode==='groq'?groqProvenance:provenance) || saved.attempt!==1)) throw Error('Invalid direct worker');
  const implementation = implementationId();
  if (saved.implementation !== implementation || saved.id.number !== pr) throw Error('Obsolete repair');
  const id = await identity(get,pr);
  if (!isDeepStrictEqual(id,saved.id)) throw Error('Stale repair');
  const inputs = await engine.evidence(get,id);
  const binding = {id,policy,implementation,image,content:inputs.content,mode,worker};
  const key = hash(json(binding));
  const dir = repairDirectory(id,mode,key);
  if (saved.mergeBase !== inputs.content.base || key !== saved.key || key !== seal.key || privateRead(`${dir}/${key}.json`) !== json(binding))
    throw Error('Binding mismatch');
  const prefix = `${dir}/attempt-${saved.attempt}`;
  const reservation = reserved.parse(JSON.parse(privateRead(`${prefix}.reserved`,1024)));
  const receipt = privateRead(`${prefix}.done`,8192);
  const result = done.parse(JSON.parse(receipt));
  if (hash(receipt) !== seal.completion || [reservation,result].some(r=>r.key !== key || r.attempt !== saved.attempt))
    throw Error('Attempt mismatch');
  if (result.elapsedMs!==saved.elapsedMs || !isDeepStrictEqual(result.usage,saved.usage)) throw Error('Worker metadata mismatch');
  const patch = validate(json({path:target,replacement:result.replacement}),inputs.sources[target]);
  if (hash(patch.diff) !== saved.patch || saved.patch !== result.patch || privateRead(`${path}/proposal.diff`,8192) !== patch.diff)
    throw Error('Patch mismatch');
  const fingerprint = hash(json({parent:id.head,path:target,replacement:patch.replacement}));
  return {id,inputs,key,mode,worker,elapsedMs:result.elapsedMs,usage:result.usage,reconciled:saved.reconciled,fingerprint,patch,attempt:saved.attempt,created:saved.at};
}
export type Proposal = Awaited<ReturnType<typeof authenticate>>;
