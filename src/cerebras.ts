import { createHash } from 'node:crypto';
import { z } from 'zod';
import { target } from './repair-evidence.ts';
import { validate, type Answer, type Worker } from './repair-worker.ts';

export const model = 'gpt-oss-120b';
const endpoint = 'https://api.cerebras.ai/v1/chat/completions';
const terms = {
  object:"typeof row === 'object'", nonnull:'row !== null', present:"'quantity' in row",
  defined:'row.quantity !== undefined', number:"typeof row.quantity === 'number'",
  normalized:'parsed.data.quantity !== undefined',
};
const symbols = z.enum(Object.keys(terms) as (keyof typeof terms)[]);
const task = `Synthesize a short-circuit conjunction of distinct predicates over an unknown input X and normalized value Y. A preliminary check already rejects invalid numbers but may supply a default Y. Select and order predicates to match the following table safely, including when X is null or primitive. Use no redundant tests.
object: typeof X is object (includes null); nonnull: X is not null; present: X has field F (requires a non-null object); defined: X.F is not undefined; number: X.F is numeric; normalized: Y is not undefined. Field reads require prior proof of presence.
X | Y | accept
null | 7 | no
primitive | 7 | no
empty record | 7 | no
record with F undefined | 7 | no
record with F numeric | same number | yes
Return the ordered predicate names as guard.`;
function requestBody(selected:string) { return JSON.stringify({
  // Chat Completions documents no `n` option; require exactly one choice below.
  model:selected,messages:[{role:'user',content:task}],stream:false,max_completion_tokens:1000,
  reasoning_effort:'low',...(selected===model ? {reasoning_format:'hidden'} : {include_reasoning:false}),
  response_format:{type:'json_schema',json_schema:{name:'guard_plan',strict:true,
    schema:{type:'object',additionalProperties:false,required:['guard'],properties:{
      guard:{type:'array',items:{type:'string',enum:symbols.options}},
    }}}},
}); }
export const body = requestBody(model);
export const groqModel = 'openai/gpt-oss-120b';
export const groqBody = requestBody(groqModel);
export const groqProvenance = `groq/${groqModel}/guard-v1@${createHash('sha256').update(groqBody).digest('hex')}`;
export const provenance = `cerebras/${model}/guard-v1@${createHash('sha256').update(body).digest('hex')}`;
export const failure = z.enum(['denied','payment required','quota','timeout','unavailable','rejected','uncertain']);
export class CerebrasError extends Error {
  readonly code:z.infer<typeof failure>;
  constructor(code:z.infer<typeof failure>) { super(code); this.code = code; }
}

const count = z.number().int().nonnegative();
const envelope = z.strictObject({
  model:z.literal(model),object:z.literal('chat.completion').optional(),id:z.string().optional(),created:count.optional(),
  system_fingerprint:z.string().nullish(),time_info:z.object({}).optional(),service_tier:z.string().nullish(),
  choices:z.tuple([z.strictObject({
    index:z.literal(0),finish_reason:z.literal('stop'),logprobs:z.null().optional(),reasoning_logprobs:z.null().optional(),
    message:z.strictObject({role:z.literal('assistant'),content:z.string(),reasoning:z.string().nullish(),
      refusal:z.null().optional(),tool_calls:z.null().optional()}),
  })]),
  usage:z.object({prompt_tokens:count,completion_tokens:count.max(1000),total_tokens:count})
    .refine(u=>u.prompt_tokens + u.completion_tokens === u.total_tokens).optional(),
});

// JSON.parse normally collapses duplicate names. Count member separators outside
// strings and compare with the number of surviving object members.
function uniqueJson(raw:string):unknown {
  let members = 0;
  const result:unknown = JSON.parse(raw,(_,value:unknown) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) members += Object.keys(value).length;
    return value;
  });
  let quoted = false;
  for (let i=0;i<raw.length;i++) {
    if (quoted && raw[i] === '\\') i++;
    else if (raw[i] === '"') quoted = !quoted;
    else if (!quoted && raw[i] === ':') members--;
  }
  if (members) throw new CerebrasError('rejected');
  return result;
}
const groqEnvelope = envelope.extend({model:z.literal(groqModel),x_groq:z.unknown().optional(),usage_breakdown:z.unknown().optional()});
function assemble(raw:string,original:string,isGroq:boolean):Answer {
  const {choices,usage:u} = (isGroq ? groqEnvelope : envelope).parse(uniqueJson(raw));
  // Groq may include redundant defined/number/normalized predicates. Keep the
  // exact proposal and enforce safe ordering, uniqueness and raw quantity in validate.
  const predicates = isGroq ? z.array(symbols).min(4).max(symbols.options.length) : z.array(symbols).length(4);
  const {guard} = z.strictObject({guard:predicates}).parse(uniqueJson(choices[0].message.content));
  const replacement = original.replace('    return parsed.success && parsed.data.quantity !== undefined;',
    `    return parsed.success && ${guard.map(name=>terms[name]).join(' && ')};`);
  const text = JSON.stringify({path:target,replacement});
  validate(text,original);
  return u ? {text,usage:{input_tokens:u.prompt_tokens,output_tokens:u.completion_tokens,total_tokens:u.total_tokens}} : {text};
}

async function receive(response:Response,signal:AbortSignal,url:string) {
  if (response.redirected || (response.url && response.url !== url)) throw new CerebrasError('rejected');
  const status = response.status;
  if (status === 401 || status === 403) throw new CerebrasError('denied');
  if (status === 402) throw new CerebrasError('payment required');
  if (status === 429) throw new CerebrasError('quota');
  if (status >= 500) throw new CerebrasError('unavailable');
  if (status !== 200 || !response.body) throw new CerebrasError('rejected');
  signal.throwIfAborted();
  const reader = response.body.getReader();
  signal.addEventListener('abort',()=>{void reader.cancel().catch(()=>{});},{once:true});
  const bytes = Buffer.alloc(32768);
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) return new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,size));
    if (size + chunk.value.byteLength > bytes.length) {
      throw new CerebrasError('rejected');
    }
    bytes.set(chunk.value,size);
    size += chunk.value.byteLength;
  }
}

export function cerebras(transport:typeof fetch = fetch, env:NodeJS.ProcessEnv = process.env):Worker {
  return directWorker('cerebras',transport,env);
}
export function groq(transport:typeof fetch = fetch, env:NodeJS.ProcessEnv = process.env):Worker {
  return directWorker('groq',transport,env);
}
function directWorker(mode:'groq'|'cerebras',transport:typeof fetch,env:NodeJS.ProcessEnv):Worker {
  const isGroq = mode==='groq';
  const url = isGroq ? 'https://api.groq.com/openai/v1/chat/completions' : endpoint;
  const payload = isGroq ? groqBody : body;
  const name = mode.toUpperCase();
  const keyName = `DAYBREAK_${name}_KEY`;
  const key = env[keyName];
  const authorized = () => env[`DAYBREAK_ALLOW_${name}`] === 'yes' && env[`DAYBREAK_${name}_MODEL`] === (isGroq ? groqModel : model) &&
    !!key && key === env[keyName] && /^[A-Za-z0-9_-]{1,256}$/.test(key) && Buffer.byteLength(payload) <= 4096;
  return {mode,provenance:isGroq ? groqProvenance : provenance,ready:async()=>authorized(),async run(original) {
    if (!authorized() || !key) throw new CerebrasError('denied');
    const controller = new AbortController();
    const {signal} = controller;
    const timer = setTimeout(()=>controller.abort(),45000);
    try {
      const deadline = new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(new CerebrasError('timeout')),{once:true}));
      const request = transport(url,{method:'POST',redirect:'error',signal,credentials:'omit',
        headers:{'content-type':'application/json',authorization:`Bearer ${key}`},body:payload}).then(response=>receive(response,signal,url));
      const raw = await Promise.race([request,deadline]);
      try { return assemble(raw,original,isGroq); }
      catch { throw new CerebrasError('rejected'); }
    } catch (error) {
      if (signal.aborted || (error instanceof DOMException && error.name === 'TimeoutError')) throw new CerebrasError('timeout');
      if (error instanceof CerebrasError) throw new CerebrasError(failure.safeParse(error.code).data ?? 'rejected');
      throw new CerebrasError('uncertain');
    } finally { clearTimeout(timer); controller.abort(); }
  }};
}
