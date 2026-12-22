import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, lstatSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { target } from './repair-evidence.ts';

const binary = join(homedir(),'.local/bin/tirion');
const digest = '22a1619cc370d24c17693130c14bf692a53ee1a862beb4b0b7d73aa11a35b919';
const limit = 32768;
const count = z.number().int().nonnegative();
export const usage = z.object({ input_tokens:count.optional(),output_tokens:count.optional(),total_tokens:count.optional() });
export type Answer = {text:string; usage?:z.infer<typeof usage>};
export type Worker = { mode:'fixture'|'tirion'|'cerebras'|'groq'; provenance:string; ready:()=>Promise<boolean>; run:(original:string)=>Promise<Answer> };
const shape = { type:'object',additionalProperties:false,required:['path','replacement'],
  properties:{path:{type:'string'},replacement:{type:'string'}} };
const options = ['--prompt','-','--format','result-json','--prompt-permission-mode','fail-on-ask','--access','manual',
  '--deny-tool','*','--no-subagents','--ephemeral','--no-memory-auto-save','--max-model-requests','1',
  '--max-output-tokens','1000','--output-schema',JSON.stringify(shape),'--output-schema-retries','0','--timeout','45',
  '--build-provider-profile','openai','--shell-sandbox','required'];

function disposable<T>(fn:(cwd:string,env:NodeJS.ProcessEnv)=>T) {
  const uid = process.getuid?.();
  if (uid === undefined) throw Error('Missing worker identity');
  const root = join('/run/user',String(uid));
  const info = lstatSync(root);
  if (!info.isDirectory() || info.uid !== uid || (info.mode & 0o777) !== 0o700 || realpathSync(root) !== root)
    throw Error('Private worker runtime unavailable');
  for (const parent of ['/','/run','/run/user',root]) for (const name of ['.git','.tirion','.agents','AGENTS.md','tirion-settings.toml','.env']) {
    if (existsSync(join(parent,name))) throw Error('Unsafe worker ancestor');
  }
  const cwd = mkdtempSync(join(root,'daybreak-worker-'));
  try {
    const env = {PATH:'/usr/bin:/bin',HOME:cwd,TIRION_HOME:join(cwd,'state'),TMPDIR:cwd};
    return fn(cwd,env);
  } finally { rmSync(cwd,{recursive:true,force:true}); }
}
export async function preflight() {
  const stat = lstatSync(binary);
  if (!stat.isFile() || realpathSync(binary) !== binary || stat.mode & 0o022 || stat.uid !== process.getuid?.()) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(binary)) hash.update(chunk);
  if (hash.digest('hex') !== digest) return false;
  return disposable((cwd,env) => {
    const help = spawnSync(binary,['--help'],{cwd,env,encoding:'utf8',timeout:5000,killSignal:'SIGKILL',maxBuffer:65536});
    return help.status === 0 && [...options.filter(a => a.startsWith('--')),'--build-base-model','fail-on-ask','result-json','--prompt -','deny wins']
      .every(flag => help.stdout.includes(flag));
  });
}
export function decode(raw:string):Answer {
  if (Buffer.byteLength(raw) > limit) throw Error('Output limit');
  const result = z.object({ schema_version:z.literal(1),exit_code:z.literal(0),exit_classification:z.literal('success'),
    outcome:z.object({status:z.literal('completed')}),final_text:z.string(),usage:z.unknown().optional() }).parse(JSON.parse(raw));
  return {text:result.final_text,usage:usage.safeParse(result.usage).data};
}
export function tirion():Worker {
  const model = process.env.DAYBREAK_REPAIR_MODEL ?? '';
  const key = process.env.DAYBREAK_REPAIR_KEY;
  const authorized = process.env.DAYBREAK_ALLOW_REPAIR === 'yes' && !!key?.trim() && /^gpt-[a-z0-9.-]{1,60}$/.test(model);
  return {mode:'tirion',provenance:`openai/${authorized ? model : 'unconfigured'}@${digest}`,
    ready:async () => authorized && await preflight(),
    async run(original) {
      if (!authorized || !await preflight()) throw Error('Denied');
      return disposable((cwd,env) => {
        writeFileSync(join(cwd,'settings.toml'),'[provider_profiles.openai]\nauthentication.primary = { source = "environment", name = "DAYBREAK_REPAIR_KEY" }\n[hooks]\nenabled = false\n',{mode:0o600});
        const input = `Return JSON with path ${target} and full replacement. A parser now defaults missing quantity to 1. Checkout permits defaults; batch requires explicit positive integers. Preserve parsing and every line except the return expression beginning parsed.success. Add only && checks on raw row using typeof row === 'object', row !== null, 'quantity' in row and row.quantity !== undefined or typeof row.quantity === 'number'. Keep one line and single quotes. No tools.\n${original}`;
        const result = spawnSync(binary,[...options,'--build-base-model',model],{cwd,shell:false,input,encoding:'utf8',
          env:{...env,TIRION_SETTINGS_PATH:join(cwd,'settings.toml'),DAYBREAK_REPAIR_KEY:key},timeout:50000,killSignal:'SIGKILL',maxBuffer:limit});
        if (result.error || result.status !== 0) throw Error('Worker did not complete');
        return decode(result.stdout);
      });
    }};
}

// A tiny expression grammar, not a blacklist. No user-controlled identifiers,
// literals, calls, comments, new lines or arbitrary TypeScript enter the sandbox.
export function validate(text:string,original:string) {
  if (Buffer.byteLength(text) > limit) throw Error('Output limit');
  const {replacement} = z.strictObject({path:z.literal(target),replacement:z.string().max(2048)}).parse(JSON.parse(text));
  const lines = original.split('\n');
  const i = lines.indexOf('    return parsed.success && parsed.data.quantity !== undefined;');
  const line = replacement.split('\n')[i];
  if (i < 0 || !line?.startsWith('    return parsed.success && ') || !line.endsWith(';')) throw Error('Invalid edit');
  const terms = line.slice('    return parsed.success && '.length,-1).split(' && ');
  const allowed = ["typeof row === 'object'",'row !== null',"'quantity' in row",'row.quantity !== undefined',"typeof row.quantity === 'number'",'parsed.data.quantity !== undefined'];
  if (terms.length > allowed.length || terms.some(t => !allowed.includes(t)) || new Set(terms).size !== terms.length ||
      terms.indexOf("'quantity' in row") !== 2 || !terms.slice(0,2).includes('row !== null') || !terms.slice(0,2).includes(allowed[0]) ||
      !terms.some(t => t === allowed[3] || t === allowed[4])) throw Error('Unsafe guard');
  const old = lines[i];
  lines[i] = line;
  if (lines.join('\n') !== replacement) throw Error('Scope violation');
  const diff = `--- a/${target}\n+++ b/${target}\n@@ -${i},3 +${i},3 @@\n ${lines[i-1]}\n-${old}\n+${line}\n ${lines[i+1]}\n`;
  return {replacement,diff};
}
