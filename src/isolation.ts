import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Artifact } from './replay-inputs.ts';

// Reviewed local linux/amd64 node:24-slim. Never pull or resolve a mutable tag.
export const image = 'sha256:9564952982df837e05d23c77e319715650fafc77b1abce39a504b920fda46a44';
const docker = '/usr/bin/docker';
const env = { PATH:'/usr/bin:/bin', HOME:'/nonexistent', DOCKER_HOST:'unix:///var/run/docker.sock' };
function inspect(args: string[]) {
  const r = spawnSync(docker,args,{ env, timeout:4000, maxBuffer:4096, encoding:'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}
export function prerequisite(): string | undefined {
  if (inspect(['info','--format','{{.OSType}} {{.MemoryLimit}} {{.PidsLimit}} {{.CPUCfsQuota}}']) !== 'linux true true true')
    return 'Local Linux Docker engine or enforced memory, process and CPU controls unavailable';
  if (inspect(['image','inspect',image,'--format','{{.Id}}']) !== image) return 'Pinned local Node image unavailable';
}

// Only this static bootstrap runs in the container. stdin holds the verified
// local source snapshot and a single digest-checked, cached dependency tarball.
const bootstrap = `
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const data = JSON.parse(fs.readFileSync(0,'utf8'));
const mkdir = p => fs.mkdirSync(p,{recursive:true});
for (const [path,source] of Object.entries(data.sources)) {
  mkdir(require('node:path').dirname(path));
  fs.writeFileSync(path,source);
}
mkdir('node_modules/@daybreak');
fs.symlinkSync('/work/sample/validation','node_modules/@daybreak/validation');
mkdir('node_modules/zod');
execFileSync('/bin/tar',['-xzf','-','--strip-components=1','-C','node_modules/zod','--no-same-owner'],{
  input:Buffer.from(data.tar,'base64'),env:{PATH:'/usr/bin:/bin'},timeout:4000
});
if (JSON.parse(fs.readFileSync('node_modules/zod/package.json')).version !== data.version) process.exit(2);
fs.appendFileSync('sample/contracts.ts','\\nexport { cases };\\n');
fs.writeFileSync('package.json',JSON.stringify({type:'module'}));
import('./sample/contracts.ts').then(async ({cases}) => {
  const {order} = await import('./sample/validation/index.ts');
  const digest = value => require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const observations = cases.map(({row,orders,importer},index) => {
    const result = order.safeParse(row);
    return {id:'case-'+index,fingerprint:digest({row,orders,importer}),orders,importer,
      quantity: result.success ? result.data.quantity ?? 'absent' : 'rejected'};
  });
  console.log(JSON.stringify(observations));
});`;

const observation = z.strictObject({ id:z.string().regex(/^case-\d+$/),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),
  orders:z.boolean(), importer:z.boolean(), quantity:z.union([z.number(),z.literal('absent'),z.literal('rejected')]) });
const assertion = z.strictObject({ service:z.enum(['orders','importer']), expected:z.boolean(), accepted:z.boolean(), pass:z.boolean(),
  input:z.strictObject({ sku:z.literal('[redacted]'), quantity:z.number().optional() }) });
export const output = z.strictObject({ tests:z.array(assertion).min(2).max(100), observations:z.array(observation).min(1).max(50) });
export type Output = z.infer<typeof output>;
export type Execution = { status:'completed'; data:Output } | { status:'timeout'|'failed' };
export function execute(sources: Record<string,string>, pin: Artifact, bytes: Buffer): Execution {
  const name = `daybreak-${randomUUID()}`;
  const args = ['run','--rm','-i','--pull=never','--name',name,'--network=none','--read-only','--cap-drop=ALL',
    '--security-opt=no-new-privileges','--user=65534:65534','--memory=256m','--memory-swap=256m','--cpus=1',
    '--pids-limit=32','--ulimit','nofile=128:128','--log-driver=none','--tmpfs','/work:rw,noexec,nosuid,nodev,size=64m,mode=1777',
    '--workdir=/work','--entrypoint=/usr/bin/timeout',image,'10','/usr/local/bin/node','-e',bootstrap];
  const run = spawnSync(docker,args,{ env, timeout:16000, killSignal:'SIGKILL', maxBuffer:32768, encoding:'utf8',
    input:JSON.stringify({ sources, version:pin.version, tar:bytes.toString('base64') }) });
  if (run.status === null) {
    inspect(['kill',name]);
    return { status:(run.error as NodeJS.ErrnoException)?.code === 'ETIMEDOUT' ? 'timeout' : 'failed' };
  }
  if (run.status === 124) return { status:'timeout' };
  if (![0,1].includes(run.status)) return { status:'failed' };
  try {
    const lines = run.stdout.trim().split('\n');
    if (lines.length !== 2) return { status:'failed' };
    const data = output.parse({ tests:JSON.parse(lines[0]), observations:JSON.parse(lines[1]) });
    if (run.status !== Number(data.tests.some(t => !t.pass))) return { status:'failed' };
    return { status:'completed', data };
  } catch { return { status:'failed' }; }
}
