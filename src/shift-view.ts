import { z } from 'zod';
import { label as providerLabel } from './dashboard/worker.ts';
import { number, repo, sha } from './github-api.ts';
import { reference, report, reviewItem, snapshot, time } from './brief-evidence.ts';

const stage = z.enum(['shift','discovery','main','selection','impact','contracts','checks','review','handoff','verification','idle','clock']);
const outcome = z.enum(['started','resumed','recovered','complete','stopped','failed','refreshed','empty','truncated','unavailable','changed','reused',
  'measured','linked','rejected','backoff','gap','waiting','passed','unknown','missing token','BLOCKED','INCOMPLETE','HUMAN REVIEW','READY FOR REVIEW']);
const timing = {at:time,elapsedMs:z.int().nonnegative().optional(),cycle:z.int().nonnegative()};
const results = {
  'payment required':'payment required (HTTP 402) · check provider credits',quota:'quota failure',denied:'access denied',timeout:'timeout — delivery uncertain',unavailable:'unavailable',
  rejected:'request or proposal rejected',uncertain:'uncertain delivery',measured:'new receipt · locally verified',
  reused:'reused receipt · locally verified',changed:'revision changed','missing consent':'missing consent',
};
const workerEvent = z.object({...timing,stage:z.enum(['cerebras','groq']),outcome:z.enum(resultsKeys()),pr:number,input:sha,
  ref:z.never().optional(),attempt:z.literal(1).optional(),workerMs:z.int().nonnegative().optional()});
function resultsKeys() { return Object.keys(results) as (keyof typeof results)[]; }
function describe(e:z.infer<typeof workerEvent>) {
  const action = e.outcome==='measured' || e.outcome==='reused' ? 'Check independent verification before acting.' : 'Inspect evidence; do not retry automatically.';
  return `${providerLabel(e.stage)} · ${results[e.outcome]} · ${e.attempt?'attempt 1':'no attempt recorded'} · generation ${e.workerMs===undefined?'unknown':e.workerMs+' ms'}. ${action}`;
}
const event = z.union([workerEvent,z.object({...timing,stage,outcome,pr:number.optional(),ref:reference.optional(),input:sha.optional()})]);
const shift = z.object({version:z.literal(1),id:reference,repo:z.literal(repo),mode:z.enum(['live','rehearsal','fixture']),
  status:z.enum(['running','complete','stopped','failed']),started:time,updated:time,elapsedMs:z.number().nonnegative(),longestMs:z.number().nonnegative(),
  gaps:z.int().nonnegative(),tip:sha.nullable(),main:z.enum(['passed','failed','unknown','missing token']),reviews:z.array(reference).max(20),
  verifications:z.array(reference).max(20),events:z.array(event).max(12000)});
export type Item = ReturnType<typeof reviewItem> | ReturnType<typeof snapshot>['item'];
type Event = z.infer<typeof event>;
// Only completed handoffs survive rotation. Prior checks never count as current.
function earlierReviews(events:Event[],items:Item[]) {
  const current = new Set(items.filter(p=>!p.stale).map(p=>p.number));
  const decisions = new Map<string,Event>();
  const previous = new Map<number,Event>();
  for (const e of events) {
    if (!e.ref || !e.pr || current.has(e.pr)) continue;
    if (e.stage==='review' && ['BLOCKED','INCOMPLETE','HUMAN REVIEW','READY FOR REVIEW'].includes(e.outcome))
      decisions.set(e.ref,e);
    if (e.stage!=='handoff' || e.outcome!=='linked') continue;
    const review = decisions.get(e.ref);
    if (review?.pr===e.pr && review.cycle===e.cycle && review.input===e.input) previous.set(e.pr,review);
  }
  return [...previous.values()];
}
export type View = Omit<z.infer<typeof shift>,'reviews'|'verifications'|'mode'|'status'> & {
  workerSummary:string;
  mode:'live'|'rehearsal'|'fixture'|'verification';status:'running'|'complete'|'stopped'|'failed'|'snapshot';items:Item[];partial:boolean;earlier:Event[];
};
function shiftView(raw:unknown):View {
  const {reviews,verifications,...data} = shift.parse(raw);
  if (!data.id.startsWith('shift-')) throw Error('Invalid shift');
  const items:Item[] = [];
  const latest = data.events.findLast((e):e is z.infer<typeof workerEvent>=>e.stage==='cerebras'||e.stage==='groq');
  if (latest && data.mode!=='live') throw Error('Unexpected live worker');
  let workerSummary = data.mode==='live'?'No direct AI attempt recorded in this shift.':'Synthetic fixture · no live AI';
  let partial = data.events.some(e=>['failed','unavailable','truncated','changed','rejected','quota','payment required','denied','timeout','uncertain','missing consent'].includes(e.outcome));
  for (const ref of reviews) {
    try {
      const item = reviewItem(ref,data.tip,data.mode!=='live');
      if (items.some(p=>p.number===item.number)) throw Error('Duplicate review');
      items.push(item);
      if (item.stale || item.replay!=='completed') partial = true;
    } catch { partial = true; }
  }
  for (const ref of verifications) {
    try {
      const {item} = snapshot(ref);
      const original = items.find(p=>p.number===item.number);
      if (!original || original.stale || item.stale || data.mode==='rehearsal' || item.fixture !== (data.mode==='fixture') ||
        original.base!==item.base || original.head!==item.head || original.tip!==item.tip || original.mergeBase!==item.mergeBase)
        throw Error('Unrelated verification');
      const linked = data.events.findLast(e=>e.stage==='verification' && e.ref===ref && e.outcome==='linked');
      if (linked && data.mode==='live' && !data.events.some(e=>(e.stage==='cerebras'||e.stage==='groq') && e.cycle===linked.cycle && e.pr===item.number && e.input===item.head && ['measured','reused'].includes(e.outcome)))
        item.workerSummary = `Echo · prior proposal rechecked, no new generation · ${item.workerSummary}`;
      items.push(item); // Do not merge the two harnesses or their denominators.
    } catch { partial = true; }
  }
  if (latest) {
    const current = latest.cycle===data.events.at(-1)?.cycle && items.some(p=>p.number===latest.pr && p.head===latest.input && !p.stale);
    const label = current ? 'Latest poll' : 'Historical only — no matching current review';
    workerSummary = `${label} · PR #${latest.pr} · ${latest.at} · ${describe(latest)}`;
  }
  items.sort((a,b)=>Number(b.regression)-Number(a.regression));
  const events = data.events.map(e=>(e.stage==='cerebras'||e.stage==='groq')?{...e,workerSummary:describe(e)}:e);
  return {...data,events,workerSummary,items,partial,earlier:earlierReviews(data.events,items)};
}
export function loadView(id:string):View {
  reference.parse(id);
  if (id.startsWith('shift-')) {
    const view = shiftView(report(id));
    if (view.id!==id) throw Error('Wrong report');
    return view;
  }
  const {item,created,first,repair,main} = snapshot(id);
  const detail = {cycle:1,pr:item.number,input:item.head};
  return {version:1,id,repo,workerSummary:item.workerSummary,mode:item.fixture?'fixture':'verification',status:'snapshot',started:created,updated:item.at,
    elapsedMs:0,longestMs:0,gaps:0,tip:item.tip,main:main as View['main'],items:[item],earlier:[],partial:item.stale,
    events:[{...detail,at:created,stage:'handoff',outcome:'complete',ref:repair},
      {...detail,at:first,stage:'checks',outcome:'refreshed',ref:id},
      {...detail,at:item.at,stage:'verification',outcome:item.stale?'changed':'complete',ref:id}]};
}
export function markdown(v:View) {
  const lines = [`# Daybreak · ${v.mode==='fixture'?'FIXTURE — not live AI':v.mode==='rehearsal'?'REHEARSAL — synthetic fixture':v.mode} · ${v.status}`,``,
    `${v.repo} · ${v.id}`,`${v.started} → ${v.updated}`,`Main ${v.tip ?? 'unknown'} · independent gate: ${v.main}`];
  if (v.status!=='snapshot') lines.push(`Measured ${v.elapsedMs} ms · longest continuous ${v.longestMs} ms · ${v.gaps} gaps. Not a qualification claim.`);
  if (v.status!=='snapshot') lines.push(v.workerSummary);
  if (v.partial || v.status==='failed') lines.push('Incomplete observations — refresh before acting.');
  if (!v.items.length) lines.push(v.events.findLast(e=>e.stage==='discovery')?.outcome==='empty'?'No eligible pull requests at poll.':'No current review available.');
  for (const p of v.items) {
    lines.push('',`## PR #${p.number} · ${p.original} · ${p.proposal}`,`${p.ref} · ${p.at}`,`Head ${p.head} · base ${p.base} · merge base ${p.mergeBase ?? 'unknown'}`,
      `Scoped replay: ${p.replay}${p.versions.length?' · Zod '+p.versions.join(' → '):''}`);
    if ('workerSummary' in p) lines.push(p.workerSummary);
    if (p.diff) lines.push('','```diff',p.diff.trimEnd(),'```','');
    if (p.regression) lines.push('Missing quantity defaults to one. Should batch rows still require an explicit quantity?');
    for (const side of ['baseline','candidate','proposal'] as const) {
      if (p.rows.length && p.rows[0][side]!==null) lines.push(`- ${side==='candidate'?'upgrade':side}: ${p.rows.filter(r=>r[side]===r.expected).length}/${p.rows.length}`);
    }
    lines.push(`Original build ${p.build} · GitHub Sonar observation ${p.githubSonar}`,
      `Published: ${p.published ?? 'none'} · candidate CI ${p.ci} · independent candidate gate ${p.gate}`);
  }
  if (v.earlier.length) lines.push('','## Earlier reviews · refresh before acting');
  for (const e of v.earlier) lines.push(`- PR #${e.pr} · ${e.outcome} · ${e.at} · ${e.input ?? 'unknown'} · ${e.ref}`);
  lines.push('','No approval or merge. Review scoped evidence and current main separately.','','## Activity (UTC)');
  for (const e of v.events) lines.push(`- ${e.at}${e.elapsedMs===undefined?'':' · +'+e.elapsedMs+' ms'} · cycle ${e.cycle} · ${(e.stage==='cerebras'||e.stage==='groq')?describe(e):e.stage+' '+e.outcome}${e.pr?' · #'+e.pr:''} ${e.input ?? ''} ${e.ref ?? ''}`.trimEnd());
  return lines.join('\n')+'\n';
}
export function renderShift(raw:unknown) { return markdown(shiftView(raw)); }
