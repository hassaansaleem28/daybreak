import './privacy.ts';
import { time } from './brief-evidence.ts';
import { z } from 'zod';
import { cerebras, model, groq, groqModel } from './cerebras.ts';
import { scope, type Scope } from './consent.ts';
import { repair } from './repair.ts';
import type { Worker } from './repair-worker.ts';
import { existsSync, readdirSync } from 'node:fs';
import { basename } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { branchTip, github, list, repo, selected, sha, type Get, type Pull } from './github-api.ts';
import { reviewPull, type GithubReport } from './github-review.ts';
import { privateRead } from './private-read.ts';
import { runId } from './proposal.ts';
import { atomic, json } from './sample.ts';
import { lockShift, openShift, type Plan, type Store } from './shift-store.ts';
import { sonar } from './sonar.ts';
import { verify, type Request } from './verify.ts';
import { offline } from './verify-fixture.ts';
import { runStages } from './workflow.ts';

// Small synthetic dependency graph. No model, network, Sonar or container required.
export function rehearsal():Get {
  const {get} = offline();
  return async path=>{
    if (path.startsWith('pulls?')) return [await get('pulls/2')];
    if (path.startsWith('compare/')) return {...await get(path) as object,files:[{filename:'package.json'},{filename:'package-lock.json'}]};
    if (path.startsWith('contents/')) {
      const file = path.slice(9).split('?')[0];
      const version = path.endsWith((await get('pulls/2') as {head:{sha:string}}).head.sha) ? '2.0.0' : '1.0.0';
      const pkg = {name:'rehearsal',dependencies:{example:version}};
      const bytes = Buffer.from(JSON.stringify(file==='package.json' ? pkg : {lockfileVersion:3,packages:{'':pkg,'node_modules/example':{version}}}));
      return {type:'file',encoding:'base64',path:file,size:bytes.length,content:bytes.toString('base64')};
    }
    return get(path);
  };
}

export async function queue(get:Get,cycle:number) {
  const {results,truncated} = await list(get);
  const unique = [...new Map(results.map(p=>[p.number,p])).values()];
  const start = ((cycle-1)*3) % Math.max(1,unique.length);
  return {items:[...unique.slice(start),...unique.slice(0,start)].slice(0,3),truncated:truncated || unique.length>3 || unique.length!==results.length};
}
export function matches(r:Pick<GithubReport,'pull'|'initialTip'|'final'>,p:Pull,tip:string|null) {
  return !!tip && p.baseRef==='main' && p.head===r.pull.head && p.base===r.pull.base && p.number===r.pull.number &&
    r.pull.baseRef===p.baseRef && r.initialTip===tip && r.final?.tip===tip && r.final.head===p.head && r.final.base===p.base && r.final.baseRef===p.baseRef;
}
// Prior reports are hints, never authority. verify() checks the sealed repair, current
// identity, candidate, receipts, CI and both observations again before we link anything.
export function findProposal(p:Pull,tip:string):Request|undefined {
  const names = readdirSync('runs').filter(n=>/^verify-[a-f0-9-]{36}$/.test(n));
  let latest = -Infinity;
  const now = Date.now();
  let request:Request|undefined;
  for (const name of names) {
    try {
      const r = JSON.parse(privateRead(`runs/${name}/report.json`,512*1024));
      if (!['tirion','cerebras','groq'].includes(r.mode) || !r.link || r.id.repo!==repo || r.id.number!==p.number || r.id.base!==p.base ||
          r.id.head!==p.head || r.id.tip!==tip || r.id.baseRef!=='main') continue;
      const observed = Date.parse(time.parse(r.last.at));
      if (observed>now || observed<=latest) continue;
      const run = runId.parse(r.repair);
      if (JSON.parse(privateRead(`runs/${run}/report.json`)).mode!==r.mode) continue;
      request = {pr:p.number,run,revision:r.published===null ? undefined : sha.parse(r.published)};
      latest = observed;
    } catch { /* Ignore unsafe or incomplete historical snapshots. */ }
  }
  return request;
}
type Direct = {expected?:Scope;worker?:Worker;signal?:AbortSignal;services?:Parameters<typeof verify>[2]};
const budget = z.strictObject({version:z.literal(1),provider:z.enum(['groq','cerebras']).optional(),key:z.string().regex(/^[0-9a-f]{64}$/),pr:z.int().positive()});

// A budget is a recovery pointer only. Neither it nor a manifest grants permission.
async function nomination(s:Store,p:Pull,tip:string,fresh:()=>Get,d:Direct) {
  const path = `.daybreak/${s.report.id}.budget`;
  const prior = existsSync(path) ? budget.parse(JSON.parse(privateRead(path,1024))) : undefined;
  if ((prior?.pr ?? d.expected?.number)!==p.number) return findProposal(p,tip);
  const detail = {pr:p.number,input:p.head};
  const expected = d.expected ?? scope.parse({repo,number:p.number,base:p.base,tip,head:p.head,baseRef:'main',model:prior?.provider==='groq'?groqModel:model,limit:1});
  const mode = expected.model===groqModel?'groq':'cerebras';
  if (expected.head!==p.head || expected.base!==p.base || expected.tip!==tip) {
    s.emit(mode,'changed',detail);
    return;
  }
  const create = mode==='groq'?groq:cerebras;
  const worker = prior ? create(fetch,{}) : d.worker ?? create();
  if (worker.mode!==mode) throw Error('Invalid shift provider');
  const r = await repair(fresh(),{pr:p.number,preserve:true,dispatch:true,second:false,expected,
    shift:s.report.id,recoveryKey:prior?.key,signal:d.signal},worker,d.services?.engine);
  const verified = r.status==='verified within scope';
  s.emit(mode,verified ? r.reconciled?'reused':'measured' : r.outcome,
    {...detail,attempt:r.reserved ? 1 : undefined,workerMs:r.workerMs});
  if (verified) return {pr:p.number,run:basename(r.out)};
}
async function investigate(s:Store,p:Pull,fresh:()=>Get,d:Direct) {
  const {emit,report} = s;
  const pr = p.number;
  const live = report.mode==='live';
  const result = await reviewPull(fresh(),pr,live?'GitHub':'fixture',{
    verify:true,observe:(stage,outcome,input,out)=>emit(stage,outcome,{pr,input,ref:basename(out)}),
  });
  const ref = basename(result.out);
  const detail = {pr,ref,input:result.report.pull.head};
  if (!matches(result.report,p,report.tip)) {
    emit('review','changed',detail);
    return false;
  }
  report.reviews.push(ref);
  const decision = result.report.decision;
  emit('review',decision==='BLOCKED'||decision==='READY FOR REVIEW'||decision==='HUMAN REVIEW' ? decision : 'INCOMPLETE',detail);
  const request = live && report.tip && await nomination(s,p,report.tip,fresh,d);
  if (request) {
    try {
      const v = await verify(fresh(),request,d.services);
      if (v.report.mode==='fixture'|| !v.report.link || v.report.id.head!==p.head || v.report.id.base!==p.base || v.report.id.tip!==report.tip) throw Error('Stale');
      report.verifications.push(basename(v.out));
      emit('verification','linked',{...detail,ref:basename(v.out)});
    } catch { emit('verification','rejected',detail); return false; }
  }
  return true;
}

export async function poll(s:Store,factory:()=>Get,d:Direct={}) {
  try {
    const result = await investigatePoll(s,factory,d);
    s.finishPoll(true);
    s.save();
    return result;
  } catch (error) {
    s.finishPoll(false);
    throw error;
  }
}

async function investigatePoll(s:Store,factory:()=>Get,d:Direct) {
  const {report,emit} = s;
  const cycle = s.next();
  const key = `${report.id}:${cycle}`;
  const previous = report.tip;
  Object.assign(report,{reviews:[],verifications:[],main:'unknown',tip:null});
  emit('discovery','started');
  let items:Pull[] = [];
  let degraded = false, limited = false, discovered = false;
  function fresh():Get {
    const get = factory();
    return async path=>{
      if (limited) throw Error('Rate limited');
      try { return await get(path); }
      catch (error) {
        if (error instanceof Error && error.message==='Rate limited') limited = true;
        throw error;
      }
    };
  }
  const result = await runStages(key,{
    async discovery() {
      try {
        const q = await queue(fresh(),cycle);
        items = q.items;
        discovered = true;
        emit('discovery',q.truncated?'truncated':items.length?'refreshed':'empty');
      } catch { degraded = true; emit('discovery','failed'); }
      report.tip = await branchTip(fresh(),'main').catch(()=>null);
      if (!report.tip) { degraded = true; emit('main','unavailable'); return; }
      if (previous && previous!==report.tip) emit('main','changed',{input:report.tip});
      if (report.mode==='live') {
        if (d.services) report.main = (await d.services.sonar(report.tip,'main')).status;
        else report.main = process.env.DAYBREAK_SONAR_TOKEN?.trim() ? (await sonar(report.tip,'main')).status : 'missing token';
      }
      emit('main',report.main,{input:report.tip});
    },
    async investigate() {
      for (const p of items) {
        if (limited) break;
        try { if (!await investigate(s,p,fresh,d)) degraded = true; }
        catch { degraded = true; emit('review','failed',{pr:p.number,input:p.head}); }
      }
    },
    async handoff() {
      // Earlier members of this queue may have moved while a later PR was tested.
      for (const ref of [...report.reviews]) {
        const review = report.events.findLast(e=>e.ref===ref && e.stage==='review');
        const p = items.find(item=>item.number===review?.pr);
        const current = p && await selected(fresh(),p.number).catch(()=>null);
        if (!p || !current || current.head!==p.head || current.base!==p.base || current.baseRef!==p.baseRef) {
          report.reviews = report.reviews.filter(id=>id!==ref);
          report.verifications = report.verifications.filter(id=>!report.events.some(e=>e.ref===id && e.pr===p?.number));
          degraded = true;
          emit('review','changed',{pr:p?.number,input:p?.head,ref});
        }
      }
      if (report.tip && await branchTip(fresh(),'main')!==report.tip) {
        report.tip = null;
        report.main = 'unknown';
        report.reviews = [];
        report.verifications = [];
        degraded = true;
        emit('main','changed');
      }
      for (const ref of report.reviews) {
        const review = report.events.findLast(e=>e.ref===ref && e.stage==='review');
        emit('handoff','linked',{ref,pr:review?.pr,input:review?.input});
      }
      if (!report.reviews.length) emit('handoff',degraded || limited ? 'unavailable':'empty');
    },
  },undefined,(point,omegaRunId)=>atomic(`${s.dir}/omega.json`,json({version:1,key,omegaRunId,point})));
  if (result.status!=='succeeded') throw Error('Shift workflow failed');
  if (limited) emit('discovery','backoff');
  return {retry:limited || degraded,failed:!discovered || !report.tip || !!items.length && !report.reviews.length};
}

export function delay(interval:number,failures:number) {
  return Math.min(60*60_000,interval * 2**Math.min(failures,5));
}
export async function runShift(request:Plan|string,signal:AbortSignal,expected?:Scope) {
  if (expected && (typeof request==='string' || request.mode!=='live')) throw Error('No dispatch on resume or rehearsal');
  const release = lockShift();
  try {
    const s = openShift(request);
    const {report,plan,emit} = s;
    console.log(`${report.id} · ${plan.mode} · ${s.dir}/report.md`);
    const demo = plan.mode==='rehearsal';
    const deadline = performance.now() + Math.max(0,plan.durationMs-report.elapsedMs);
    let failures = 0, failed = false, heartbeatFailed = false;
    const heartbeat = setInterval(()=>{
      try { s.heartbeat(); }
      catch { heartbeatFailed = true; clearInterval(heartbeat); }
    },5000);
    try {
      for (let i=0; !signal.aborted; i++) {
        if (i>0 && !demo && performance.now()>=deadline) break;
        const result = await poll(s,demo?rehearsal:github,{expected,signal});
        if (heartbeatFailed) throw Error('Progress checkpoint failed');
        failed = result.failed;
        console.log(`${report.updated} · ${report.reviews.length} current reviews · main ${report.main}`);
        if (signal.aborted || (demo ? i===1 : plan.durationMs===0)) break;
        failures = result.retry ? failures+1 : 0;
        const wait = demo ? plan.intervalMs : Math.min(deadline-performance.now(),delay(plan.intervalMs,failures));
        if (wait<=0) break;
        emit('idle',failures?'backoff':'waiting');
        s.save();
        const wake = performance.now()+wait;
        while (!signal.aborted) {
          const remaining = wake-performance.now();
          if (remaining<=0) break;
          await sleep(Math.min(remaining,30_000),undefined,{signal}).catch(error=>{ if (!signal.aborted) throw error; });
          if (remaining>30_000) s.save();
        }
        emit('idle','complete');
      }
    } catch { failed = true; emit('shift','unavailable'); }
    finally { clearInterval(heartbeat); }
    report.status = signal.aborted?'stopped':(failed || heartbeatFailed)?'failed':'complete';
    emit('shift',report.status);
    s.save();
    return report;
  } finally { release(); }
}
