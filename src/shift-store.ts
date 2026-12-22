import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, openSync, readdirSync } from 'node:fs';
import { z } from 'zod';
import { repo, sha } from './github-api.ts';
import { privateRead } from './private-read.ts';
import { privateDir } from './repair.ts';
import { atomic, json } from './sample.ts';
import { shiftClock } from './shift-clock.ts';
import { renderShift } from './shift-view.ts';

export const shiftId = z.string().regex(/^shift-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const evidence = z.string().regex(/^(gh|verify)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const natural = z.int().nonnegative();
const event = z.strictObject({at:z.iso.datetime(),cycle:natural,
  elapsedMs:natural.optional(),attempt:z.literal(1).optional(),workerMs:natural.optional(),
  stage:z.enum(['cerebras','groq','shift','discovery','main','selection','impact','contracts','checks','review','handoff','verification','idle','clock']),
  outcome:z.enum(['quota','payment required','denied','timeout','uncertain','missing consent','started','resumed','recovered','complete','stopped','failed','refreshed','empty','truncated','unavailable','changed','reused','measured','linked','rejected','backoff','gap','waiting','passed','unknown','missing token','BLOCKED','INCOMPLETE','HUMAN REVIEW','READY FOR REVIEW']),
  pr:z.int().positive().optional(),ref:evidence.optional(),input:sha.optional()});
export type ShiftEvent = z.infer<typeof event>;
const plan = z.strictObject({mode:z.enum(['live','rehearsal']),durationMs:natural.max(720*60_000),intervalMs:natural.min(2000).max(60*60_000)})
  .refine(p=>p.mode==='live' ? p.intervalMs>=60_000 && p.durationMs<=p.intervalMs*120 : p.durationMs===0 && p.intervalMs===2000);
export type Plan = z.infer<typeof plan>;
const manifest = z.strictObject({version:z.literal(1),id:shiftId,repo:z.literal(repo),started:z.iso.datetime(),plan});
const progress = z.strictObject({elapsedMs:natural,longestMs:natural,gaps:natural,status:z.enum(['running','complete','stopped','failed'])});
export type ShiftReport = z.infer<typeof progress> & Omit<z.infer<typeof manifest>,'plan'> & {
  updated:string;mode:Plan['mode'];tip:string|null;main:'passed'|'failed'|'unknown'|'missing token';reviews:string[];verifications:string[];events:ShiftEvent[];
};

// flock applies to the inherited open file description, not a PID or a removable lease.
export function lockShift() {
  privateDir('.daybreak');
  const fd = openSync('.daybreak','r');
  if (spawnSync('/usr/bin/flock',['-n','3'],{env:{},stdio:['ignore','ignore','ignore',fd],timeout:3000}).status !== 0) {
    closeSync(fd);
    throw Error('Shift already running or flock unavailable');
  }
  return ()=>closeSync(fd);
}
function restore(dir:string) {
  const files = readdirSync(dir).filter(f=>/^events-\d{6}\.jsonl$/.test(f)).sort((a,b)=>a.localeCompare(b,'en'));
  const events:ShiftEvent[] = [];
  let torn = false;
  for (const [i,name] of files.entries()) {
    if (name !== segment(i)) throw Error('Missing event segment');
    const lines = privateRead(`${dir}/${name}`,16*1024*1024).split('\n');
    // Leave partial bytes untouched; restart a fresh append-only segment on recovery.
    const tail = lines.pop();
    if (i === files.length-1 && tail) torn = true;
    for (const line of lines) events.push(event.parse(JSON.parse(line)));
  }
  return {events,torn,index:files.length};
}
const segment = (n:number)=>`events-${String(n).padStart(6,'0')}.jsonl`;
const now = ()=>new Date().toISOString();
export function openShift(request:Plan|string) {
  privateDir('runs');
  const resume = typeof request==='string';
  const id = resume ? shiftId.parse(request) : `shift-${randomUUID()}`;
  const dir = `runs/${id}`;
  privateDir(dir);
  const path = `${dir}/manifest.json`;
  const config = manifest.parse(resume ? JSON.parse(privateRead(path)) : {version:1,id,repo,started:now(),plan:request});
  if (config.id !== id) throw Error('Manifest mismatch');
  if (!resume) atomic(path,json(config));
  const {events,torn,index} = restore(dir);
  const state = `${dir}/checkpoint.json`;
  const prior = resume && readdirSync(dir).includes('checkpoint.json') ? progress.parse(JSON.parse(privateRead(state))) :
    {elapsedMs:0,longestMs:0,gaps:0,status:'running' as const};
  if (prior.status==='complete') throw Error('Already complete');
  if (resume) {
    prior.gaps++;
    prior.elapsedMs = Math.max(prior.elapsedMs,events.at(-1)?.elapsedMs ?? 0);
  }
  const clock = shiftClock(prior);
  const {plan,...base} = config;
  const report:ShiftReport = {...base,...prior,status:'running',mode:plan.mode,updated:now(),tip:null,main:'unknown',reviews:[],verifications:[],events};
  let cycle = events.at(-1)?.cycle ?? 0;
  const log = `${dir}/${segment(index)}`;
  let polling = false;
  function publishProgress() {
    // The journal owns recovery. Only the final handoff may publish decisions.
    if (!polling) return;
    const snapshot = {...report,updated:now(),reviews:[],verifications:[]};
    atomic(`${dir}/report.json`,json(snapshot));
  }
  function heartbeat() {
    sample();
    publishProgress();
  }
  function emit(stage:ShiftEvent['stage'],outcome:ShiftEvent['outcome'],detail:Pick<ShiftEvent,'pr'|'input'|'ref'|'attempt'|'workerMs'>={}) {
    if (stage!=='clock') sample();
    const row = event.parse({at:now(),elapsedMs:report.elapsedMs,cycle,stage,outcome,...detail});
    appendFileSync(log,JSON.stringify(row)+'\n',{mode:0o600,flush:true});
    events.push(row);
    if (stage!=='clock') publishProgress();
  }
  function sample() {
    const {gap,...time} = clock();
    Object.assign(report,time);
    if (gap) emit('clock','gap');
  }
  function finishPoll(success:boolean) {
    polling = false;
    if (!success) {
      report.reviews = [];
      report.verifications = [];
      report.tip = null;
      report.main = 'unknown';
    }
  }
  function save() {
    sample();
    report.updated = now();
    const {elapsedMs,longestMs,gaps,status} = report;
    atomic(`${dir}/report.json`,json(report));
    atomic(`${dir}/report.md`,renderShift(report));
    atomic(state,json({elapsedMs,longestMs,gaps,status}));
  }
  emit('shift',resume?'resumed':'started');
  if (torn) emit('shift','recovered');
  save();
  return {dir,report,plan,emit,sample,heartbeat,finishPoll,save,next:()=>{ polling=true; return ++cycle; }};
}
export type Store = ReturnType<typeof openShift>;
