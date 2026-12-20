import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { sha, type Get } from './github-api.ts';
import { parseLock } from './manifests.ts';
import { hash, json, read } from './sample.ts';

const validator = 'sample/validation/package.json';
const lock = 'package-lock.json';
const supported = [lock,validator];
const harness = ['sample/contracts.ts', ...['orders','importer','validation'].flatMap(w =>
  [`sample/${w}/index.ts`,`sample/${w}/package.json`])];
const trusted = [...harness, lock, 'tsconfig.json'];
const entry = z.object({ path: z.string(), type: z.enum(['blob','tree']), mode: z.string(), sha });
type Entries = Map<string,z.infer<typeof entry>>;

function git(args: string[], input?: string) {
  return execFileSync('/usr/bin/git',args,{ input, encoding:'utf8', stdio:'pipe', timeout:3000,
    env: { GIT_NO_REPLACE_OBJECTS:'1', GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null' } }).trim();
}
export async function fullTree(get: Get, ref: string, parent?: string) {
  const commit = z.object({ sha, tree: z.object({ sha }), parents: z.unknown().optional() }).parse(await get(`git/commits/${sha.parse(ref)}`));
  if (parent) z.tuple([z.object({ sha: z.literal(parent) })]).parse(commit.parents);
  if (commit.sha !== ref) throw Error('Commit mismatch');
  const result = z.object({ sha, truncated: z.literal(false), tree: z.array(entry).max(2000) })
    .parse(await get(`git/trees/${commit.tree.sha}?recursive=1`));
  if (result.sha !== commit.tree.sha) throw Error('Tree mismatch');
  const files: Entries = new Map();
  for (const item of result.tree) {
    const validMode = item.type === 'tree' ? item.mode === '040000' : ['100644','100755'].includes(item.mode);
    if (files.has(item.path) || !validMode) throw Error('Unsupported tree');
    files.set(item.path,item);
  }
  return files;
}
async function tree(get: Get, ref: string) {
  const entries = await fullTree(get, ref);
  return new Map([...entries].filter(([, item]) => item.type === 'blob'));
}
export function exactFiles(before: Entries, after: Entries, files: string[]) {
  const diff = [...new Set([...before.keys(),...after.keys()])].filter(p => !isDeepStrictEqual(before.get(p),after.get(p)));
  const matches = (paths: string[]) => paths.length === supported.length && supported.every(path => paths.includes(path));
  return matches(diff) && matches(files) &&
    supported.every(path => before.get(path)?.mode === '100644' && after.get(path)?.mode === '100644');
}
export async function blobText(get: Get, id: string) {
  const data = z.object({ sha, encoding: z.literal('base64'), content:z.string().max(1_100_000), size:z.number().int().positive().max(750000) })
    .parse(await get(`git/blobs/${sha.parse(id)}`));
  const encoded = data.content.replaceAll('\n','').replaceAll('\r','');
  const bytes = Buffer.from(encoded,'base64');
  if (bytes.toString('base64') !== encoded) throw Error('Invalid blob encoding');
  const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  if (id !== data.sha || Buffer.byteLength(text) !== data.size || git(['hash-object','--stdin'],text) !== id) throw Error('Invalid blob');
  return text;
}

// Only the sample's single leaf can move from a private install to an already
// reviewed root install. No package URL, executable or install script is used.
export function validateTransition(oldLock: unknown, newLock: unknown, oldPkg: unknown, newPkg: unknown) {
  const before = parseLock(oldLock), after = parseLock(newLock);
  const nested = 'sample/validation/node_modules/zod';
  const root = 'node_modules/zod';
  const a = before[nested], b = after[root];
  const expected = structuredClone(oldLock) as { packages: Record<string,{dependencies:Record<string,string>}> };
  const manifest = structuredClone(oldPkg) as { dependencies: Record<string,string> };
  if (!a?.version || !b?.version || a.version === b.version || a.version !== manifest.dependencies.zod ||
      a.version !== before['sample/validation']?.dependencies?.zod || after[nested] || before['sample/node_modules/zod']) throw Error('Unsupported binding');
  delete expected.packages[nested];
  expected.packages['sample/validation'].dependencies.zod = b.version;
  manifest.dependencies.zod = b.version;
  if (!isDeepStrictEqual(expected,newLock) || !isDeepStrictEqual(manifest,newPkg)) throw Error('Unexpected manifest or lock delta');
  return [a,b].map(node => {
    if (!node.integrity || !/^sha512-[\w+/]{86}==$/.test(node.integrity) || !node.version || node.link || node.dependencies ||
      node.resolved !== `https://registry.npmjs.org/zod/-/zod-${node.version}.tgz`) throw Error('Unsupported artifact');
    return { version: node.version, integrity: node.integrity };
  });
}
export type Artifact = ReturnType<typeof validateTransition>[number];
export function artifactBytes(pin: Artifact) {
  const digest = Buffer.from(pin.integrity.slice(7),'base64').toString('hex');
  const path = join(process.env.npm_config_cache || join(homedir(),'.npm'),'_cacache/content-v2/sha512',digest.slice(0,2),digest.slice(2,4),digest.slice(4));
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 5_000_000) throw Error('Unsupported cache entry');
  const bytes = readFileSync(path);
  if (`sha512-${createHash('sha512').update(bytes).digest('base64')}` !== pin.integrity) throw Error('Artifact mismatch');
  return bytes;
}
export async function prepare(get: Get, base: string, head: string, files: string[], refs: string[] = []) {
  // Require a locally reviewed ancestor. Match its entire tracked tree including
  // historical root scripts, not the possibly newer CLI on today's branch.
  git(['merge-base','--is-ancestor',sha.parse(base),'HEAD']);
  const [before,after] = await Promise.all([tree(get,base),tree(get,head)]);
  if (!exactFiles(before,after,files)) throw Error('Unsupported file list');
  const tracked = git(['ls-tree','-r',base]).split('\n');
  if (tracked.length !== before.size || !tracked.every(line => {
    const [meta,path] = line.split('\t');
    const item = before.get(path);
    return item && meta === `${item.mode} blob ${item.sha}`;
  })) throw Error('Base is not trusted');
  for (const ref of new Set(refs)) {
    if (ref === base) continue;
    const current = await tree(get,ref);
    if (trusted.some(p => !isDeepStrictEqual(before.get(p),current.get(p)))) throw Error('Branch input drift');
  }
  if (trusted.some(p => realpathSync(p) !== resolve(p))) throw Error('Symlinked input');
  const local = Object.fromEntries(trusted.map(p => [p,read(p)]));
  for (const path of trusted) {
    if (git(['hash-object','--stdin'],local[path]) !== before.get(path)?.sha) throw Error('Trusted input drift');
  }
  const [candidateLock,candidateManifest] = await Promise.all(supported.map(async p => JSON.parse(await blobText(get,after.get(p)!.sha))));
  const pins = validateTransition(JSON.parse(local[lock]),candidateLock,JSON.parse(local[validator]),candidateManifest);
  const sources = Object.fromEntries(harness.map(path => [path,local[path]]));
  const content = { base, head, harness:hash(json(sources)), lock:hash(local[lock]),
    candidateBlobs: supported.map(p => after.get(p)!.sha), pins };
  return { sources, content };
}
