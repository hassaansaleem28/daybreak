import './privacy.ts';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { unlinkSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { branchTip, github, repo } from './github-api.ts';
import { prerequisite } from './isolation.ts';
import { privateDir } from './repair.ts';
import { artifactBytes } from './replay-inputs.ts';
import { atomic, read } from './sample.ts';
import { lockShift, shiftId, type Plan } from './shift-store.ts';
import { parseScope, type Scope } from './consent.ts';
import { runShift } from './shift.ts';

const help = `npm run shift -- preflight --repo ${repo}
npm run shift -- once --repo ${repo}
npm run shift -- watch --repo ${repo} --duration-minutes 375 --interval-minutes 10
npm run shift -- resume --id shift-<uuid>
npm run shift -- rehearsal
Foreground only. Duration 1–720 minutes; interval 1–60 minutes; maximum 120 polls.
GitHub read-only. No generation unless once/watch includes the exact authorization suffix printed by repair preview.
Offline public request: npm run repair -- --public-task. Rehearsal is offline. Ctrl-C stops after current work.`;
function minutes(value:string,max:number) {
  if (!/^[1-9]\d{0,2}$/.test(value) || Number(value)>max) throw Error('Invalid minutes');
  return Number(value)*60_000;
}
export function parseShift(args:string[]):(Plan & {expected?:Scope})|string {
  const size = args[0]==='once' ? 3 : args[0]==='watch' ? 7 : 0;
  if (size && args.length>size) {
    const plan = parseShift(args.slice(0,size));
    if (typeof plan==='string') throw Error('Invalid plan');
    return {...plan,expected:parseScope(args.slice(size))};
  }
  const [op,flag,value,d,duration,i,interval] = args;
  if (args.length===1 && (op==='--help'||op==='help')) return 'help';
  if (args.length===1 && op==='rehearsal') return {mode:'rehearsal',durationMs:0,intervalMs:2000};
  if (args.length===3 && op==='resume' && flag==='--id') return shiftId.parse(value);
  if (flag!=='--repo'||value!==repo) throw Error('Invalid repository');
  if (args.length===3 && op==='preflight') return op;
  if (args.length===3 && op==='once') return {mode:'live',durationMs:0,intervalMs:60_000};
  if (args.length===7 && op==='watch' && d==='--duration-minutes' && i==='--interval-minutes') {
    const durationMs = minutes(duration,720), intervalMs = minutes(interval,60);
    if (durationMs<=120*intervalMs) return {mode:'live',durationMs,intervalMs};
  }
  throw Error('Invalid command');
}
async function preflight() {
  const release = lockShift();
  try {
    for (const dir of ['runs','.daybreak']) {
      privateDir(dir);
      const path = `${dir}/probe-${randomUUID()}`;
      atomic(path,'private');
      unlinkSync(path);
    }
    console.log('Private writable state and foreground lock OK. Max 3 PRs/poll; 100 GETs, 24 MiB, 120s per phase. No model budget.');
    try {
      execFileSync('/usr/bin/git',['rev-parse','--verify','HEAD'],{env:{},stdio:'ignore',timeout:3000});
      const nodes = JSON.parse(read('package-lock.json')).packages;
      for (const pin of ['node_modules/zod','sample/validation/node_modules/zod']) artifactBytes(nodes[pin]);
      console.log('Git checkout and pinned npm cache OK.');
    } catch { console.log('Degraded replay: check Git checkout and populate pinned cache with npm ci.'); }
    const missing = prerequisite();
    console.log(missing ? `Degraded replay: ${missing}` : 'Docker limits and pinned local image OK.');
    console.log(process.env.DAYBREAK_SONAR_TOKEN?.trim() ? 'Sonar token present (not tested).' : 'Independent gate unknown: DAYBREAK_SONAR_TOKEN missing; browser sign-in is not CLI access.');
    const get = github();
    if (!await branchTip(get,'main') || !Array.isArray(await get('pulls?state=open&per_page=1&page=1'))) throw Error('No read access');
    console.log('GitHub main and PR reads OK.');
  } finally { release(); }
}
async function main() {
  process.umask(0o077);
  const command = parseShift(process.argv.slice(2));
  if (command==='help') return console.log(help);
  if (command==='preflight') return preflight();
  const controller = new AbortController();
  const stop = ()=>controller.abort();
  process.once('SIGINT',stop);
  process.once('SIGTERM',stop);
  const start = ({expected,...plan}:Plan & {expected?:Scope})=>runShift(plan,controller.signal,expected);
  const report = await (typeof command==='string' ? runShift(command,controller.signal) : start(command));
  console.log(`${report.status} · ${report.elapsedMs} ms measured · ${report.gaps} gaps`);
  if (report.status==='failed') {
    console.error('Poll incomplete. Check gh authentication, access and rate limits; see shift journal.');
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  await main().catch(()=>{
    console.error(`Shift unavailable. Check arguments, private state, resumable ID, exclusive flock and gh read access.\n${help}`);
    process.exitCode = 1;
  });
}
