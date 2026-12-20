import { existsSync, lstatSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { branchTip, mergePoint, selected, type Get } from './github-api.ts';
import { prepare, artifactBytes } from './replay-inputs.ts';
import { execute, image, prerequisite, type Output } from './isolation.ts';
import { completeRows, pair, sampleCases } from './replay.ts';
import { privateRead } from './private-read.ts';
import { atomic, hash, json } from './sample.ts';

export const target = 'sample/importer/index.ts';
const cases = [...sampleCases,
  {row:{sku:'other'},orders:true,importer:false},
  {row:{sku:'other',quantity:1},orders:true,importer:true},
  {row:{sku:'other',quantity:-1},orders:false,importer:false},
  {row:{sku:'other',quantity:1.5},orders:false,importer:false},
  {row:{sku:'',quantity:3},orders:false,importer:false},
];
export async function identity(get:Get, pr:number) {
  const {repo,base,head,baseRef,number} = await selected(get,pr);
  const tip = await branchTip(get,baseRef);
  if (!tip) throw Error('Missing tip');
  return {repo,base,head,baseRef,number,tip};
}
export type Identity = Awaited<ReturnType<typeof identity>>;
export async function evidence(get:Get, id:Identity) {
  const {mergeBase,files} = await mergePoint(get,id.base,id.head);
  const inputs = await prepare(get,mergeBase,id.head,files ?? [],[id.base,id.tip]);
  return inputs;
}
export const runtime = { evidence, artifactBytes, prerequisite, execute };
export type Inputs = Awaited<ReturnType<typeof evidence>>;
export function extend(inputs:Inputs) {
  const sources = {...inputs.sources};
  const contract = sources['sample/contracts.ts'];
  if (hash(contract) !== '4f6344dadfb7ce33b7ef6a9805f93fc394bdfb1b11c96ede8e744b5e48c0eb28' ||
      hash(sources[target]) !== 'a0bce43569bf0bee8228a319069f5be5129c64d99e8e3a85e08407f31710e8aa' ||
      hash(sources['sample/orders/index.ts']) !== 'a270224ea7737fa9d41f19f0e4f4bf377ff40ea304dec070fdba17cb2f5c8c95' ||
      hash(sources['sample/validation/index.ts']) !== 'b9acb294e334e61b56dac618fe2160e6d8dca73072598aed7f41d8ce12117bb4') throw Error('Unknown policy');
  sources['sample/contracts.ts'] = contract.replace('const batch =',
    `cases.push(...${JSON.stringify(cases.slice(sampleCases.length))});\nconst batch =`);
  return sources;
}
export function verifier(inputs:Inputs, engine:typeof runtime, dir:string, key:string) {
  const sources = extend(inputs);
  const pins = inputs.content.pins;
  const bytes = pins.map(pin => engine.artifactBytes(pin));
  if (pins.length !== 2) throw Error('Missing artifact');
  function measure(side:'baseline'|'candidate'|'proposal', replacement = sources[target]):Output {
    const index = side === 'baseline' ? 0 : 1;
    const snapshot = {...sources,[target]:replacement};
    const binding = hash(json([key,image,side,snapshot,pins[index]]));
    const path = `${dir}/${side}-${binding}.json`;
    if (existsSync(path)) {
      if (!lstatSync(path).isFile()) throw Error('Unsafe receipt');
      const saved = JSON.parse(privateRead(path));
      if (saved.binding !== binding || saved.digest !== hash(json(saved.data))) throw Error('Receipt mismatch');
      completeRows(saved.data,cases);
      return saved.data;
    }
    if (engine.prerequisite()) throw Error('Isolation unavailable');
    const result = engine.execute(snapshot,pins[index],bytes[index]);
    if (result.status !== 'completed') throw Error('Incomplete execution');
    completeRows(result.data,cases);
    atomic(path,json({binding,data:result.data,digest:hash(json(result.data))}));
    return result.data;
  }
  const baseline = measure('baseline'), candidate = measure('candidate');
  const paired = pair(baseline,candidate);
  const known = paired.base.every(r => r.pass) && paired.candidate.every(r =>
    r.pass === !(r.service === 'importer' && !Object.hasOwn(r.input,'quantity'))) &&
    paired.validation.every(({before,after},i) => Object.hasOwn(cases[i].row,'quantity') ? before === after : before === 'absent' && after === 1);
  function verify(replacement:string) {
    const proposed = measure('proposal',replacement);
    const rows = pair(baseline,proposed).candidate;
    return {rows, restored:rows.every(r => r.pass) && isDeepStrictEqual(candidate.observations,proposed.observations)};
  }
  return {known,paired,verify};
}
