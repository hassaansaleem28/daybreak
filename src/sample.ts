import { createHash, randomUUID } from 'node:crypto';
import { realpathSync, statSync, readFileSync, writeFileSync, mkdirSync, renameSync, copyFileSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import type { Contract, Job, Tree } from './policy.ts';

export function atomic(path: string, data: string) {
  const tmp = `${path}.${randomUUID()}.tmp`;
  writeFileSync(tmp, data, { mode: 0o600, flush: true });
  renameSync(tmp, path);
}
export const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
export const read = (path: string) => readFileSync(path, 'utf8');
export const hash = (data: string) => createHash('sha256').update(data).digest('hex');
const workspaces = ['sample/orders','sample/importer','sample/validation'];
const sources = ['sample/contracts.ts', ...workspaces.map(w => `${w}/index.ts`)];

// A minimal npm lock v3 for the sample only. Both leaf tarballs are pinned by root npm ci.
export function snapshot(side: 'base'|'candidate') {
  const root: Tree = JSON.parse(read('package-lock.json')).packages;
  const leaf = root[side === 'base' ? 'sample/validation/node_modules/zod' : 'node_modules/zod'];
  if (!leaf?.version || leaf.dependencies) throw Error('Expected a locked, standalone Zod package');
  const manifest = { name: 'daybreak-sample', private: true, type: 'module', workspaces };
  const tree: Tree = { '': manifest, 'node_modules/zod': leaf };
  for (const w of workspaces) {
    const pkg = JSON.parse(read(`${w}/package.json`));
    if (w === 'sample/validation') pkg.dependencies.zod = leaf.version;
    tree[w] = pkg;
    tree[`node_modules/${pkg.name}`] = { resolved: w, link: true };
  }
  const lock = { name: manifest.name, lockfileVersion: 3, requires: true, packages: tree };
  const revision = hash(json(lock) + sources.map(read).join('\n'));
  return { lock, tree, revision };
}

// Trust the active Node distribution, not PATH or npm_execpath supplied by the caller.
function bundledNpm() {
  const prefix = resolve(dirname(realpathSync(process.execPath)), '..');
  for (const layout of ['lib/node_modules/npm', 'share/nodejs/npm']) {
    const root = resolve(prefix, layout);
    const cli = resolve(root, 'bin/npm-cli.js');
    const manifest = resolve(root, 'package.json');
    try {
      if (realpathSync(cli) !== cli || realpathSync(manifest) !== manifest || !statSync(cli).isFile()) continue;
      const pkg = JSON.parse(read(manifest));
      if (pkg.name === 'npm' && pkg.bin?.npm === 'bin/npm-cli.js') return cli;
    } catch { /* Try only the other known distribution layout. */ }
  }
  throw Error('No trusted npm CLI in Node installation');
}

export function verify(cwd: string, data: ReturnType<typeof snapshot>) {
  const { tree, lock, revision } = data;
  if (hash(json(lock) + sources.map(read).join('\n')) !== revision) throw Error('Sample changed before verification');
  mkdirSync(cwd, { recursive: true });
  for (const w of ['', ...workspaces]) {
    mkdirSync(`${cwd}/${w}`, { recursive: true });
    atomic(`${cwd}/${w}/package.json`, json(tree[w]));
  }
  for (const file of sources) copyFileSync(file, `${cwd}/${file}`);
  atomic(`${cwd}/package-lock.json`, json(lock));
  const env = { PATH: dirname(process.execPath), HOME: process.env.HOME, npm_config_cache: process.env.npm_config_cache };
  execFileSync(process.execPath, [bundledNpm(),'ci','--offline','--ignore-scripts','--no-fund','--no-audit'], { cwd, env, stdio: 'pipe' });
  const installed = JSON.parse(read(`${cwd}/node_modules/zod/package.json`));
  if (installed.version !== tree['node_modules/zod'].version) throw Error('Installed version mismatch');
  const build = spawnSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '--strict', '--skipLibCheck',
    '--module', 'NodeNext', '--target', 'es2023', '--rewriteRelativeImportExtensions', '--outDir', 'dist', 'sample/contracts.ts'], { cwd, env });
  if (build.status === null) throw build.error ?? Error('Compiler interrupted');
  const jobs: Job[] = [{ name: 'build', revision, status: build.status === 0 ? 'passed' : 'failed' }];
  const result = spawnSync(process.execPath, ['sample/contracts.ts'], { cwd, env, encoding: 'utf8' });
  if (result.status !== 0 && result.status !== 1) throw Error('Contract runner interrupted');
  const tests: Contract[] = JSON.parse(result.stdout);
  if (!tests.length || result.status !== Number(tests.some(t => !t.pass))) throw Error('Invalid contract result');
  for (const name of new Set(tests.map(t => t.service))) {
    jobs.push({ name, revision, status: tests.some(t => t.service === name && !t.pass) ? 'failed' : 'passed' });
  }
  return { tests, jobs };
}
