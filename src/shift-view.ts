import { z } from 'zod';
import { number, repo, sha } from './github-api.ts';
import { reference, report, reviewItem, snapshot, time } from './brief-evidence.ts';

const stage = z.enum(['shift','discovery','main','selection','impact','contracts','checks','review','handoff','verification','idle','clock']);
const outcome = z.enum(['started','resumed','recovered','complete','stopped','failed','refreshed','empty','truncated','unavailable','changed','reused',
  'measured','linked','rejected','backoff','gap','waiting','passed','unknown','missing token','BLOCKED','INCOMPLETE','HUMAN REVIEW','READY FOR REVIEW']);
const event = z.object({at:time,elapsedMs:z.int().nonnegative().optional(),cycle:z.int().nonnegative(),stage,outcome,pr:number.optional(),ref:reference.optional(),input:sha.optional()});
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
  mode:'live'|'rehearsal'|'fixture'|'verification';status:'running'|'complete'|'stopped'|'failed'|'snapshot';items:Item[];partial:boolean;earlier:Event[];
};
function shiftView(raw:unknown):View {
  const {reviews,verifications,...data} = shift.parse(raw);
  if (!data.id.startsWith('shift-')) throw Error('Invalid shift');
  const items:Item[] = [];
  let partial = data.events.some(e=>['failed','unavailable','truncated','changed','rejected'].includes(e.outcome));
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
      if (!original || original.stale || item.stale || item.fixture !== (data.mode==='fixture') ||
        original.base!==item.base || original.head!==item.head || original.tip!==item.tip || original.mergeBase!==item.mergeBase)
        throw Error('Unrelated verification');
      items.push(item); // Do not merge the two harnesses or their denominators.
    } catch { partial = true; }
  }
  items.sort((a,b)=>Number(b.regression)-Number(a.regression));
  return {...data,items,partial,earlier:earlierReviews(data.events,items)};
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
  return {version:1,id,repo,mode:item.fixture?'fixture':'verification',status:'snapshot',started:created,updated:item.at,
    elapsedMs:0,longestMs:0,gaps:0,tip:item.tip,main:main as View['main'],items:[item],earlier:[],partial:item.stale,
    events:[{...detail,at:created,stage:'handoff',outcome:'complete',ref:repair},
      {...detail,at:first,stage:'checks',outcome:'refreshed',ref:id},
      {...detail,at:item.at,stage:'verification',outcome:item.stale?'changed':'complete',ref:id}]};
}
export function markdown(v:View) {
  const lines = [`# Daybreak · ${v.mode==='fixture'?'FIXTURE — not live AI':v.mode==='rehearsal'?'REHEARSAL — synthetic fixture':v.mode} · ${v.status}`,``,
    `${v.repo} · ${v.id}`,`${v.started} → ${v.updated}`,`Main ${v.tip ?? 'unknown'} · independent gate: ${v.main}`];
  if (v.status!=='snapshot') lines.push(`Measured ${v.elapsedMs} ms · longest continuous ${v.longestMs} ms · ${v.gaps} gaps. Not a qualification claim.`);
  if (v.partial || v.status==='failed') lines.push('Incomplete observations — refresh before acting.');
  if (!v.items.length) lines.push(v.events.findLast(e=>e.stage==='discovery')?.outcome==='empty'?'No eligible pull requests at poll.':'No current review available.');
  for (const p of v.items) {
    lines.push('',`## PR #${p.number} · ${p.original} · ${p.proposal}`,`${p.ref} · ${p.at}`,`Head ${p.head} · base ${p.base} · merge base ${p.mergeBase ?? 'unknown'}`,
      `Scoped replay: ${p.replay}${p.versions.length?' · Zod '+p.versions.join(' → '):''}`);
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
  for (const e of v.events) lines.push(`- ${e.at}${e.elapsedMs===undefined?'':' · +'+e.elapsedMs+' ms'} · cycle ${e.cycle} · ${e.stage} ${e.outcome}${e.pr?' · #'+e.pr:''} ${e.input ?? ''} ${e.ref ?? ''}`.trimEnd());
  return lines.join('\n')+'\n';
}
export function renderShift(raw:unknown) { return markdown(shiftView(raw)); }
