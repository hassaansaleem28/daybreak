import { repo, type Get } from './github-api.ts';
import { runtime, target } from './repair-evidence.ts';
import { validateTransition } from './replay-inputs.ts';
import { hash, json, read } from './sample.ts';
import type { Worker } from './repair-worker.ts';

export const fixtureWorker:Worker = {
  mode:'fixture',provenance:'deterministic importer fixture v1',ready:async()=>true,
  async run(original) {
    const replacement = original.replace('parsed.data.quantity !== undefined',
      "typeof row === 'object' && row !== null && 'quantity' in row && row.quantity !== undefined");
    return {text:json({path:target,replacement})};
  },
};
// No network or provider. The synthetic PR exercises the real cache and Docker harness.
export function offline() {
  const base = hash('offline baseline').slice(0,40), head = hash('offline upgrade').slice(0,40);
  const origin = {full_name:repo};
  const get:Get = async path=>{
    if (path === 'pulls/2') return {number:2,state:'open',title:'fixture',user:{login:'dependabot[bot]',type:'Bot',id:49699333},
      base:{sha:base,ref:'main',repo:origin},head:{sha:head,repo:origin}};
    if (path === 'git/ref/heads/main') return {ref:'refs/heads/main',object:{type:'commit',sha:base}};
    if (path.startsWith('compare/')) return {merge_base_commit:{sha:base}};
    if (path.includes('/check-runs?')) return {check_runs:[],total_count:0};
    if (path.includes('/statuses?')) return [];
    throw Error('Unsupported fixture endpoint');
  };
  const engine:typeof runtime = {...runtime,async evidence() {
    const paths = ['sample/contracts.ts',...['orders','validation','importer'].flatMap(w=>[`sample/${w}/index.ts`,`sample/${w}/package.json`])];
    const sources = Object.fromEntries(paths.map(p=>[p,read(p)]));
    const lock = JSON.parse(read('package-lock.json')), manifest = JSON.parse(sources['sample/validation/package.json']);
    const next = structuredClone(lock), pkg = structuredClone(manifest);
    delete next.packages['sample/validation/node_modules/zod'];
    next.packages['sample/validation'].dependencies.zod = pkg.dependencies.zod = next.packages['node_modules/zod'].version;
    const pins = validateTransition(lock,next,manifest,pkg);
    return {sources,content:{base,head,pins,harness:hash(json(sources)),lock:hash(read('package-lock.json')),candidateBlobs:[hash(json(next)),hash(json(pkg))]}};
  }};
  return {get,engine};
}
