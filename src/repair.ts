import './privacy.ts';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { repo, type Get } from './github-api.ts';
import { CerebrasError, failure, provenance, groqProvenance, groqModel } from './cerebras.ts';
import { scope, type Scope } from './consent.ts';
import { collectChecks } from './checks.ts';
import { image } from './isolation.ts';
import { identity, runtime, target, verifier, type Identity } from './repair-evidence.ts';
import { privateRead } from './private-read.ts';
import { usage, validate, type Worker } from './repair-worker.ts';
import { atomic, hash, json, read } from './sample.ts';
import { runStages } from './workflow.ts';

export const implementationId = () => hash(json(readdirSync('src').filter(f=>f.endsWith('.ts')).sort().map(f=>[f,read(`src/${f}`)])) + read('package-lock.json') + process.version);
export const policy = 'repair-v1-explicit-batch';
const completion = z.strictObject({key:z.string(),attempt:z.int().positive(),elapsedMs:z.int().nonnegative(),usage:usage.strict().optional(),failure:failure.optional(),
  status:z.enum(['rejected','accepted']),replacement:z.string().optional(),patch:z.string().optional()});
type Receipt = z.infer<typeof completion>;
export type Options = {pr:number; preserve:boolean; dispatch:boolean; second:boolean; expected?:Scope;
  recoveryKey?:string; shift?:string; signal?:AbortSignal};
export function privateDir(path:string) {
  if (!existsSync(path)) {
    try { mkdirSync(path,{mode:0o700}); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  const info = lstatSync(path);
  if (!info.isDirectory() || info.uid !== process.getuid?.() || realpathSync(path) !== resolve(path)) throw Error('Unsafe storage');
  if (info.mode & 0o077) chmodSync(path,0o700);
}
function completed(prefix:string,key:string,attempt:number) {
  const paths = [`${prefix}.reserved`,`${prefix}.done`];
  if (paths.some(path => !lstatSync(path).isFile())) throw Error('Invalid receipt');
  const reservation = z.strictObject({key:z.string(),attempt:z.int(),start:z.int().positive()}).parse(JSON.parse(privateRead(paths[0])));
  const raw = privateRead(paths[1],8192);
  const saved = completion.parse(JSON.parse(raw));
  if (json(saved)!==raw || (saved.status==='accepted' ? !saved.replacement || !saved.patch || saved.failure :
      saved.patch!==undefined || saved.replacement!==undefined)) throw Error('Invalid completion');
  if (reservation.key !== key || reservation.attempt !== attempt || saved.key !== key || saved.attempt !== attempt)
    throw Error('Mismatched attempt');
  return saved;
}
function reserve(path:string,data:object) {
  writeFileSync(path,json(data),{flag:'wx',flush:true,mode:0o600});
}
export function repairDirectory(id:Identity,mode:Worker['mode'],bindingKey:string) {
  // Keep the historical live namespace, including uncertain pre-M7 reservations.
  const scope = [repo,id.number,id.head,mode==='fixture' ? mode : 'tirion'];
  // Scope free fixtures to all evidence. A changed tip must never reset live spending.
  if (mode === 'fixture') scope.push(bindingKey);
  return `.daybreak/repair-${hash(json(scope))}`;
}
export async function repair(get:Get, options:Options, worker:Worker, engine = runtime) {
  const out = `runs/repair-${randomUUID()}`;
  privateDir('runs');
  privateDir(out);
  const implementation = implementationId();
  let id:Identity | undefined, key = '', dir = '', original = '';
  let evidence:ReturnType<typeof verifier> | undefined, proposed:ReturnType<ReturnType<typeof verifier>['verify']> | undefined;
  let receipt:Receipt | undefined, diff:string | undefined, mergeBase:string | undefined;
  let stale = false, reserved = false;
  let outcome:z.infer<typeof failure>|'uncertain'|'missing consent'|'changed' = 'unavailable';
  const isGroq = worker.mode==='groq';
  const provider = isGroq?'Groq':'Cerebras';
  const direct = worker.mode==='cerebras' || isGroq;
  let status = 'unavailable', reason = 'Open bot identity, branch, trusted inputs, exact dependency delta, build, cache or isolated evidence unavailable';
  let eligible = false, reconciled = false;
  const stages:string[] = [];
  const fresh = async () => {
    if (!id || (await collectChecks(get,id.head)).repairBlocked) return false;
    const matches = isDeepStrictEqual(id,await identity(get,options.pr).catch(()=>null));
    if (!matches) outcome = 'changed';
    return matches;
  };
  const stop = (state:string,message:string) => { status = state; reason = message; eligible = false; };
  const attempt = options.second ? 2 : 1;
  const result = await runStages(out,{
    async eligibility() {
      try {
        id = await identity(get,options.pr);
        if (direct) {
          if (worker.provenance!==(isGroq?groqProvenance:provenance) || options.second || id.baseRef!=='main') return stop('unavailable','Invalid provider or branch');
          if (options.dispatch) {
            const {model,limit,...expected} = scope.parse(options.expected);
            if ((model===groqModel)!==isGroq || !isDeepStrictEqual(id,expected)) {
              outcome = 'changed';
              return stop('unavailable','Approved revision changed');
            }
          }
        } else if (options.expected || options.recoveryKey || options.shift) return stop('unavailable','Provider mismatch');
        const inputs = await engine.evidence(get,id);
        mergeBase = inputs.content.base;
        original = inputs.sources[target];
        const binding = {id,policy,implementation,image,content:inputs.content,mode:worker.mode,worker:worker.provenance};
        key = hash(json(binding));
        if (options.recoveryKey!==undefined && options.recoveryKey!==key) {
          outcome = 'changed';
          return stop('unavailable','Shift receipt binding changed');
        }
        privateDir('.daybreak');
        dir = repairDirectory(id,worker.mode,key);
        privateDir(dir);
        atomic(`${dir}/${key}.json`,json(binding));
        evidence = verifier(inputs,engine,dir,key);
        if (!await fresh()) return stop('unavailable','PR, branch or CI checks no longer eligible');
        if (!evidence.known) return stop('awaiting decision','Unexpected behavior; owner must investigate');
        if (!options.preserve) return stop('awaiting decision','Should batches require an explicit positive quantity while checkout keeps defaults?');
        if (direct && !options.dispatch) {
          if (existsSync(`${dir}/attempt-1.reserved`) || existsSync(`${dir}/attempt-1.done`)) return stop('unavailable','Live attempt already reserved; inspect privately');
          if (engine.prerequisite()) return stop('unavailable','Docker isolation unavailable');
        }
        if (!options.dispatch) return stop('preview','Eligible within scope; policy selected, worker not enabled');
        eligible = true;
      } catch { eligible = false; }
    },
    async proposal() {
      if (!eligible) return;
      const prefix = `${dir}/attempt-${attempt}`;
      const uncertain = () => {
        outcome = 'uncertain';
        stop('unavailable','Reserved, changed or uncertain attempt; inspect privately, never redispatch automatically');
      };
      try {
        if (options.second) {
          const first = completed(`${dir}/attempt-1`,key,1);
          if (first.status !== 'rejected') return uncertain();
        }
        if (existsSync(`${prefix}.reserved`) || existsSync(`${prefix}.done`)) {
          reserved = true;
          receipt = completed(prefix,key,attempt);
          if (receipt.failure && !direct) throw Error('Invalid provider failure');
          reconciled = true;
          return;
        }
        if (options.recoveryKey!==undefined) return uncertain();
        if (!await worker.ready()) {
          outcome = 'missing consent';
          return stop('unavailable','Worker permission, binary pin, model or dedicated authorization unavailable');
        }
        if (direct && id) {
          const inputs = await engine.evidence(get,id);
          if (key!==hash(json({id,policy,implementation:implementationId(),image,content:inputs.content,mode:worker.mode,worker:worker.provenance}))) return stop('unavailable','Evidence changed');
          inputs.content.pins.forEach(pin=>engine.artifactBytes(pin));
        }
        if (engine.prerequisite()) return stop('unavailable','Docker isolation unavailable');
        if (!await fresh()) return stop('unavailable','PR, branch or CI checks changed before dispatch');
        const start = Date.now();
        if (options.signal?.aborted) return stop('unavailable','Stopped before dispatch');
        if (options.shift) {
          if (!/^shift-[a-f0-9-]{36}$/.test(options.shift)) throw Error('Invalid shift');
          reserve(`.daybreak/${options.shift}.budget`,{version:1,key,pr:options.pr,provider:worker.mode});
        }
        reserve(`${prefix}.reserved`,{key,attempt,start});
        reserved = true;
        let answer;
        try { answer = await worker.run(original); }
        catch (error) {
          if (!direct || !(error instanceof CerebrasError)) throw error;
          const saved:Receipt = {key,attempt,elapsedMs:Math.max(0,Date.now()-start),failure:failure.parse(error.code),status:'rejected'};
          atomic(`${prefix}.done`,json(saved));
          receipt = saved;
          return;
        }
        const details = {key,attempt,elapsedMs:Math.max(0,Date.now()-start),usage:usage.safeParse(answer.usage).data};
        let saved:Receipt;
        try {
          const patch = validate(answer.text,original);
          saved = {...details,status:'accepted',replacement:patch.replacement,patch:hash(patch.diff)};
        } catch { saved = {...details,status:'rejected'}; }
        atomic(`${prefix}.done`,json(saved));
        receipt = saved;
      } catch { receipt = undefined; uncertain(); }
    },
    async validation() {
      if (!eligible || !receipt) return;
      if (receipt.failure) {
        outcome = receipt.failure;
        return stop('unavailable',`${provider}: ${receipt.failure}; inspect privately, no retry`);
      }
      if (receipt.status === 'rejected') return stop('rejected',attempt === 2 ? 'Scope rejected; budget exhausted' : 'Malformed or out-of-scope replacement');
      try {
        const patch = validate(json({path:target,replacement:receipt.replacement}),original);
        if (hash(patch.diff) !== receipt.patch) throw Error('Patch mismatch');
        diff = patch.diff;
      } catch { stop('rejected','Patch receipt invalid'); }
    },
    async retest() {
      if (!eligible || !evidence || !diff || !receipt?.replacement) return;
      try {
        proposed = evidence.verify(receipt.replacement);
        if (proposed.restored) stop('verified within scope','Both consumers restored on identical cases');
        else stop('rejected','Contract or validator mismatch');
      } catch { stop('unavailable','Incomplete isolated proposal verification'); }
    },
    async handoff() {
      if (id && !await fresh()) {
        stale = true;
        outcome = 'changed';
        stop('unavailable','Final PR, branch or CI checks unavailable or ineligible; discard proposal');
        diff = undefined;
        proposed = undefined;
      }
      if (diff) atomic(`${out}/proposal.diff`,diff);
      const originalDecision = evidence?.known && !stale ? 'BLOCKED' : 'unknown';
      const rows = evidence?.paired.candidate.map((r,i) => ({id:r.id,service:r.service,quantity:r.input.quantity ?? 'missing',
        expected:r.expected,baseline:evidence!.paired.base[i].accepted,candidate:r.accepted,proposal:proposed?.rows[i].accepted ?? null}));
      const report = {id,mergeBase,key,policy,implementation,originalDecision,status,reason,rows,mode:worker.mode,worker:worker.provenance,
        reconciled,attempt:reserved ? attempt : undefined,elapsedMs:receipt?.elapsedMs,usage:receipt?.usage,patch:receipt?.patch,stages,at:new Date().toISOString()};
      const label = (value:boolean|null) => value === null ? '—' : value ? 'accept' : 'reject';
      atomic(`${out}/report.json`,json(report));
      if (diff && receipt && proposed && evidence?.known) {
        // Keep the trust anchor outside the untrusted presentation directory.
        atomic(`.daybreak/${out.slice(5)}.json`,json({version:1,key,report:hash(json(report)),completion:hash(json(receipt))}));
      }
      atomic(`${out}/report.md`,[
        `# ${worker.mode} · PR #${options.pr} ${originalDecision} · proposal: ${status}`,'',reason,'',
        `Base ${id?.base ?? 'unknown'} · merge base ${mergeBase ?? 'unknown'} · head ${id?.head ?? 'unknown'} · tip ${id?.tip ?? 'unknown'}`,
        id && id.base !== id.tip ? 'Branch differs from PR base; scoped comparison only.' : '',
        evidence?.known ? 'Missing quantity: validator supplies 1; importer changes reject → accept. Checkout accepts both.' : '',
        '', '| Case | Consumer | Quantity | Expected | Baseline | Candidate | Proposal |','|---|---|---|---|---|---|---|',
        ...(rows ?? []).map(r => `| ${r.id} | ${r.service} | ${r.quantity} | ${label(r.expected)} | ${label(r.baseline)} | ${label(r.candidate)} | ${label(r.proposal)} |`),
        '',diff ? '[Local diff](proposal.diff)' : 'No current diff.',
        direct ? `Direct ${provider} · AI-proposed guard logic, local code assembly · ${reconciled?'reused receipt':'no receipt reuse'}.` : '',
        `Worker: ${worker.provenance}; attempt ${reserved ? attempt : 'none confirmed'}; elapsed ms ${receipt?.elapsedMs ?? 'unknown'}; usage ${JSON.stringify(receipt?.usage) ?? 'unknown'}.`,
        'No merge test or readiness claim. Still required: current-main integration, full CI and independent Sonar on the exact repair.',
        options.preserve ? 'Owner: decide whether to pursue a separate reviewed change.' : 'Owner: decide whether to preserve explicit batch quantity.', ''].join('\n'));
    },
  },undefined,point => {
    stages.splice(0,stages.length,...point.completedNodeIds);
    atomic(`${out}/omega.json`,json(point));
  });
  if (result.status !== 'succeeded' || !existsSync(`${out}/report.md`)) throw Error('Repair workflow incomplete');
  return {out,status,reason,reconciled,id,outcome:status==='rejected' ? 'rejected' as const : outcome, reserved,workerMs:receipt?.elapsedMs};
}
