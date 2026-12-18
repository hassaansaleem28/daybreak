import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { file, validPath, type Get } from './github-api.ts';
import type { Tree, Change } from './dependencies.ts';

const name = z.string().refine(validPath).refine(s => /^(?:@[\w.-]+\/)?[\w.-]+$/.test(s));
const deps = z.record(name, z.string().max(500)).optional();
const version = z.string().max(100).regex(/^[\w.+-]+$/).refine(validPath);
const node = z.object({ name: name.optional(), version: version.optional(), dependencies: deps, devDependencies: deps,
  optionalDependencies: deps, peerDependencies: deps,
  peerDependenciesMeta: z.record(name,z.object({ optional: z.boolean().optional() })).optional(), link: z.boolean().optional(), resolved: z.string().optional(), integrity: z.string().optional() });
const fields = ['dependencies','devDependencies','optionalDependencies','peerDependencies'] as const;
const manifest = node.passthrough();
type Manifest = z.infer<typeof manifest>;
export function parseLock(value: unknown) {
  const lock = z.object({ lockfileVersion: z.union([z.literal(2),z.literal(3)]), packages: z.record(z.string(),z.unknown()) }).parse(value);
  const entries = Object.entries(lock.packages);
  if (!Object.hasOwn(lock.packages,'') || entries.length > 3000) throw Error('Unsupported lock');
  const tree: Tree = Object.create(null);
  for (const [path, raw] of entries) {
    if (path && !validPath(path)) throw Error('Invalid package path');
    const entry = node.parse(raw);
    if (entry.link && (!entry.resolved || !validPath(entry.resolved) || entry.resolved.includes('node_modules/') || !Object.hasOwn(lock.packages, entry.resolved))) throw Error('Invalid link');
    if (path.includes('node_modules/') && !entry.link && !entry.version) throw Error('Missing version');
    tree[path] = entry;
  }
  return tree;
}

async function snapshot(get: Get, ref: string, gaps: Set<string>) {
  const tree = parseLock(await file(get, ref, 'package-lock.json'));
  const workspaces = Object.keys(tree).filter(p => !p.includes('node_modules/'));
  if (workspaces.length > 12) throw Error('Workspace limit');
  const manifests = new Map<string,Manifest>();
  for (const workspace of workspaces) {
    const path = workspace ? `${workspace}/package.json` : 'package.json';
    try {
      const pkg = manifest.parse(await file(get,ref,path));
      manifests.set(path,pkg);
      const entry = tree[workspace];
      if (fields.some(f => !isDeepStrictEqual(pkg[f] ?? {},entry[f] ?? {})) || (entry.name && entry.name !== pkg.name)) gaps.add('Manifest disagrees with lockfile');
    } catch { gaps.add('Missing or unsupported workspace manifest'); }
  }
  return { tree, manifests };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;
export async function snapshots(get: Get, base: string, head: string, files: string[] | undefined, gaps: Set<string>) {
  const [before,after] = await Promise.all([snapshot(get,base,gaps),snapshot(get,head,gaps)]);
  if (!files || files.length >= 300) gaps.add('Changed file list incomplete');
  if (files?.some(f => f !== 'package-lock.json' && (!before.manifests.has(f) || !after.manifests.has(f)))) gaps.add('Changes outside compared npm manifests');
  return { before, after };
}
export function explainManifests(before: Snapshot, after: Snapshot, changes: Change[], gaps: Set<string>) {
  const declarations: { workspace: string; field: string; pkg: string }[] = [];
  for (const path of new Set([...before.manifests.keys(),...after.manifests.keys()])) {
    const a = before.manifests.get(path), b = after.manifests.get(path);
    if (!a || !b) { gaps.add('Workspace added or removed'); continue; }
    const workspace = path === 'package.json' ? '' : path.slice(0,-'/package.json'.length);
    for (const field of fields) {
      for (const pkg of new Set([...Object.keys(a[field] ?? {}),...Object.keys(b[field] ?? {})])) {
        if (a[field]?.[pkg] === b[field]?.[pkg]) continue;
        declarations.push({ workspace, field, pkg });
        if (!changes.some(c => c.pkg === pkg && c.routes.some(r => r[0] === workspace && r.length === 2))) gaps.add('Unexplained dependency declaration');
      }
    }
    const metadata = (m: Manifest) => Object.fromEntries(Object.entries(m).filter(([k]) => !fields.some(f => f === k)));
    if (!isDeepStrictEqual(metadata(a),metadata(b))) gaps.add('Non-dependency manifest change');
  }
  return declarations;
}
