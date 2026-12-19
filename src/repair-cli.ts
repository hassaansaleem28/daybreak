import './privacy.ts';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { github, number, repo } from './github-api.ts';
import { repair } from './repair.ts';
import { tirion } from './repair-worker.ts';

export function repairOptions(args:string[]) {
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
    const options = repairOptions(process.argv.slice(2));
    const result = await repair(github(),options,tirion());
    console.log(`${result.status}: ${result.reason} · ${result.out}/report.md`);
  } catch {
    console.error('Repair unavailable. Check arguments, private storage and gh access.');
    process.exitCode = 1;
  }
}
