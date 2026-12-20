import './privacy.ts';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { branchTip, github, number, repo, sha, type Get } from './github-api.ts';
import { candidate, ci } from './candidate.ts';
import { runId } from './proposal.ts';
import { repair } from './repair.ts';
import { runtime } from './repair-evidence.ts';
import { mainIssues, sonar } from './sonar.ts';
import { verify } from './verify.ts';
import { fixtureWorker, offline } from './verify-fixture.ts';

const help = `Daybreak verification (read-only; no live worker)
  npm run verify:demo                          offline fixture PR + worker, real Docker
  npm run verify -- main                      main-only Sonar diagnostic
  npm run verify -- fixture --repo ${repo} --pr 2 --preserve-explicit-batch-quantity
  npm run verify -- --repo ${repo} --pr 2 --run repair-<uuid> [--candidate <40 lowercase hex>]
Fixture uses real GitHub reads and a deterministic local guard. Repeat verification with the same run ID to recover.
Candidate must already be the single-child tip of daybreak/repair-<pr>. No publishing or approval.`;
export function options(args:string[]) {
  const fixture = args[0] === 'fixture';
  const {values,tokens} = parseArgs({args:fixture ? args.slice(1) : args,tokens:true,options:{repo:{type:'string'},pr:{type:'string'},
    run:{type:'string'},candidate:{type:'string'},'preserve-explicit-batch-quantity':{type:'boolean'}}});
  const names = tokens.filter(t=>t.kind === 'option').map(t=>t.name);
  if (new Set(names).size !== names.length || values.repo !== repo || !values.pr || !/^[1-9]\d*$/.test(values.pr) ||
      fixture !== !!values['preserve-explicit-batch-quantity'] || (fixture && names.length !== 3)) throw Error('Invalid options');
  const pr = number.parse(Number(values.pr));
  return {pr,run:fixture ? undefined : runId.parse(values.run),revision:sha.optional().parse(values.candidate)};
}
async function generate(get:Get,pr:number,engine:typeof runtime) {
  const result = await repair(get,{pr,preserve:true,dispatch:true,second:false},fixtureWorker,engine);
  console.log(`fixture: ${result.status} · ${result.out}/report.md`);
  if (result.status !== 'verified within scope') throw Error('No proposal');
  return result.out.slice(5);
}
async function main(args:string[]) {
  process.umask(0o077);
  if (args.length === 1 && args[0] === '--help') return console.log(help);
  if (args.length === 1 && args[0] === 'main') {
    const get = github();
    const revision = await branchTip(get,'main');
    if (!revision) throw Error('No main');
    const gate = await sonar(revision,'main');
    const branchIssues = gate.evidenceUrl ? await mainIssues() : null;
    if (await branchTip(get,'main') !== revision) throw Error('Stale main');
    return console.log(JSON.stringify({scope:'project main only',revision,at:new Date().toISOString(),gate,branchIssues},null,2));
  }
  if (args.length === 1 && args[0] === 'demo') {
    const {get,engine} = offline();
    const run = await generate(get,2,engine);
    const result = await verify(get,{pr:2,run},{engine,candidate,ci,sonar:async()=>({status:'unknown',reason:'offline fixture',metrics:[]})});
    return console.log(`Synthetic PR · ${result.report.decision} ${result.out}/report.md`);
  }
  const input = options(args);
  const get = github();
  const run = input.run ?? await generate(get,input.pr,runtime);
  const result = await verify(get,{...input,run});
  console.log(`${result.report.decision} ${result.out}/report.md`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2)).catch(()=>{
    console.error('Verification unavailable. Check --help, current PR, private versioned repair evidence, Docker and GitHub access.');
    process.exitCode = 1;
  });
}
