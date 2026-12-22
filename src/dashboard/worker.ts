import { z } from 'zod';

import { model, groqModel, provenance, groqProvenance } from '../cerebras.ts';

export const provider = `Direct Cerebras · ${model}`;
export function label(mode:'cerebras'|'groq') {
  return mode==='groq' ? `Direct Groq · ${groqModel}` : provider;
}
const count = z.int().nonnegative().optional();
export const workerFields = {
  mode:z.enum(['fixture','tirion','cerebras','groq']),attempt:z.union([z.literal(1),z.literal(2)]).optional(),
  worker:z.string().optional(),elapsedMs:count,reconciled:z.boolean().optional(),
  usage:z.object({input_tokens:count,output_tokens:count,total_tokens:count}).optional(),
};
const metadata = z.object(workerFields);
export function workerSummary(raw:unknown) {
  const r = metadata.parse(raw);
  if (r.mode==='fixture') return 'Deterministic fixture · not AI';
  const attempt = r.attempt ? `attempt ${r.attempt}` : 'attempt unknown';
  const elapsed = r.elapsedMs===undefined ? 'generation time unknown' : `generation ${r.elapsedMs} ms`;
  if (r.mode==='tirion') return `Tirion · OpenAI · ${attempt} · ${elapsed}`;
  if (r.worker!==(r.mode==='groq'?groqProvenance:provenance) || r.attempt!==1 || r.reconciled===undefined || r.elapsedMs===undefined) throw Error('Missing worker evidence');
  const u = r.usage;
  return `${label(r.mode)} · AI-proposed guard logic, local code assembly · ${r.reconciled?'reused':'new'} repair receipt · ${attempt} · ${elapsed} · tokens: input ${u?.input_tokens ?? 'unknown'}, output ${u?.output_tokens ?? 'unknown'}, total ${u?.total_tokens ?? 'unknown'}`;
}
