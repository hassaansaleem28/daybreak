import './privacy.ts';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { github, number, repo } from './github-api.ts';
import { body, cerebras } from './cerebras.ts';
import { flags, parseScope } from './consent.ts';
import { repair, type Options } from './repair.ts';
import { tirion } from './repair-worker.ts';

export function repairOptions(args:string[]):Options {
  if (args[0]==='--repo' && args[1]===repo && args.includes('--run-cerebras')) {
    const expected = parseScope(args.slice(2));
    return {pr:expected.number,preserve:true,dispatch:true,second:false,expected};
  }
  const {values,tokens} = parseArgs({args,tokens:true,options:{repo:{type:'string'},pr:{type:'string'},
    'preserve-explicit-batch-quantity':{type:'boolean'},'run-tirion':{type:'boolean'},'authorize-second-attempt':{type:'boolean'}}});
  const names = tokens.filter(t => t.kind === 'option').map(t => t.name);
  if (new Set(names).size !== names.length || values.repo !== repo || !values.pr || !/^[1-9]\d*$/.test(values.pr) ||
      (values['authorize-second-attempt'] && !values['run-tirion'])) throw Error('Unsupported arguments');
  return {pr:number.parse(Number(values.pr)),preserve:!!values['preserve-explicit-batch-quantity'],
    dispatch:!!values['run-tirion'],second:!!values['authorize-second-attempt']};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077);
  try {
    const args = process.argv.slice(2);
    if (args.length===1 && args[0]==='--public-task') console.log(body);
    else {
      const options = repairOptions(args);
      const preview = !options.dispatch && options.preserve;
      const worker = options.expected ? cerebras() : preview ? cerebras(fetch,{}) : tirion();
      const result = await repair(github(),options,worker);
      console.log(`${result.status}: ${result.reason} · ${result.out}/report.md`);
      if (preview) {
        console.log(`Direct Cerebras · preserve-explicit-batch-quantity · at most one request\n${body}`);
        const id = result.id;
        if (id) console.log(`PR ${id.number} head ${id.head} base ${id.base} main ${id.baseRef==='main'?id.tip:'unknown'}`);
        if (id && result.status==='preview') console.log(`npm run shift -- watch --repo ${repo} --duration-minutes 375 --interval-minutes 10 ${flags(id)}`);
      }
    }
  } catch {
    console.error('Repair unavailable. Check arguments, private storage and gh access.');
    process.exitCode = 1;
  }
}
