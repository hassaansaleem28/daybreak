import { z } from 'zod';
import { model } from './cerebras.ts';
import { number, repo, sha } from './github-api.ts';

export const scope = z.strictObject({repo:z.literal(repo),number,head:sha,base:sha,tip:sha,baseRef:z.literal('main'),model:z.literal(model),limit:z.literal(1)});
export type Scope = z.infer<typeof scope>;
export function flags(id:Pick<Scope,'number'|'head'|'base'|'tip'>) {
  return `--pr ${id.number} --preserve-explicit-batch-quantity --run-cerebras --model ${model} --expected-head ${id.head} --expected-base ${id.base} --expected-main ${id.tip} --max-requests 1`;
}
export function parseScope(args:string[]) {
  const [pr,n,policy,run,m,name,h,head,b,base,t,tip,l,limit] = args;
  if (args.length!==14 || pr!=='--pr' || !/^[1-9]\d*$/.test(n) || policy!=='--preserve-explicit-batch-quantity' ||
      run!=='--run-cerebras' || m!=='--model' || h!=='--expected-head' || b!=='--expected-base' || t!=='--expected-main' || l!=='--max-requests' || limit!=='1') throw Error('Invalid consent');
  return scope.parse({repo,number:Number(n),head,base,tip,baseRef:'main',model:name,limit:1});
}
