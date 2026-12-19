import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { artifactBytes, prepare } from './replay-inputs.ts';
import { execute, image, output, prerequisite, type Output } from './isolation.ts';
import { atomic, hash, json, read } from './sample.ts';
import type { Get } from './github-api.ts';

export type Prepared = Awaited<ReturnType<typeof prepare>>;
export function validatedRows(raw: Output) {
  const { observations, tests } = output.parse(raw);
  if (tests.length !== observations.length * 2) throw Error('Incomplete coverage');
  return tests.map((row,i) => {
    const index = Math.floor(i/2);
    const meta = observations[index];
    if (meta.id !== `case-${index}` || row.service !== (i%2 ? 'importer' : 'orders') ||
        row.expected !== meta[row.service] || row.pass !== (row.accepted === row.expected) ||
        !isDeepStrictEqual(row.input,tests[index*2].input)) throw Error('Invalid assertions');
    return { ...row, id:meta.id, fingerprint:meta.fingerprint };
  });
}
// Comparing two equally truncated receipts cannot establish complete coverage.
export const sampleCases = [
  { row:{sku:'DEMO-42',quantity:2}, orders:true, importer:true },
  { row:{sku:'DEMO-42',quantity:0}, orders:false, importer:false },
  { row:{sku:'DEMO-42'}, orders:true, importer:false },
];
export function completeRows(data: Output, cases = sampleCases) {
  const rows = validatedRows(data);
  if (rows.length !== cases.length * 2 || rows.some(r => {
    const expected = cases[Number(r.id.slice(5))];
    return r.fingerprint !== hash(JSON.stringify(expected)) || r.expected !== expected[r.service] ||
      !isDeepStrictEqual(r.input,{ ...expected.row,sku:'[redacted]' });
  })) throw Error('Incomplete or altered sample cases');
  return rows;
}
export function pair(a: Output,b: Output) {
  const base = validatedRows(a), candidate = validatedRows(b);
  const signature = (rows: typeof base) => rows.map(({id,service,fingerprint,input,expected}) => ({id,service,fingerprint,input,expected}));
  if (!isDeepStrictEqual(signature(base),signature(candidate))) throw Error('Different cases');
  return { base, candidate, validation:a.observations.map((v,i) => ({ id:v.id, before:v.quantity, after:b.observations[i].quantity })) };
}
export type Replay = {
  status:'skipped'|'unavailable'|'timeout'|'failed'|'completed'; reason:string;
  content?: Prepared['content']; image?:string; reused?:string[]; paired?:ReturnType<typeof pair>;
};
const runtime = { prerequisite, execute, artifactBytes };
export async function replay(get: Get, dir: string, key: string, base: string, head: string, files: string[],
  runner = runtime, load = prepare): Promise<Replay> {
  let inputs: Prepared;
  try { inputs = await load(get,base,head,files); }
  catch { return { status:'unavailable', reason:'Cannot verify complete immutable trees, trusted local ancestor, harness or exact dependency-only delta' }; }
  const { content, sources } = inputs;
  const validate = Object.hasOwn(sources,'sample/contracts.ts') ? completeRows : validatedRows;
  const reused: string[] = [];
  const context = { content, image, reused };
  const results: Output[] = [];
  const identity = hash(json([key,base,head,image,content,hash(json(sources))]));
  const pins = content.pins;
  if (pins.length !== 2) return { ...context,status:'unavailable',reason:'Expected exactly two trusted artifact identities' };
  let artifacts: Buffer[];
  try { artifacts = pins.map(pin => runner.artifactBytes(pin)); }
  catch { return { ...context, status:'unavailable', reason:'Cached package missing or SHA-512 integrity mismatch' }; }
  for (const [i,side] of ['base','candidate'].entries()) {
    const path = `${dir}/replay-${identity}-${side}.json`;
    if (existsSync(path)) {
      try {
        const saved = z.strictObject({ identity:z.literal(identity), side:z.literal(side), data:output }).parse(JSON.parse(read(path)));
        validate(saved.data);
        results.push(saved.data);
        reused.push(side);
        continue;
      } catch { /* Invalid receipts are not evidence. */ }
    }
    const missing = runner.prerequisite();
    if (missing) return { ...context, status:'unavailable', reason:missing };
    const result = runner.execute(sources,pins[i],artifacts[i]);
    if (result.status !== 'completed') return { ...context,status:result.status,reason:`${side} isolated runner ${result.status}` };
    try { validate(result.data); }
    catch { return { ...context,status:'failed',reason:'Invalid or incomplete runner assertions' }; }
    atomic(path,json({ identity,side,data:result.data }));
    results.push(result.data);
  }
  try {
    return { ...context,status:'completed',reason:'Scoped dependency replay only; not a PR build or synthetic merge',paired:pair(results[0],results[1]) };
  } catch { return { ...context,status:'failed',reason:'Mismatched case identities, fingerprints or expectations' }; }
}
