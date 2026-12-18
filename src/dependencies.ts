import semver from 'semver';
import { dirname } from 'node:path/posix';

type Dependencies = Record<string,string>;
export type Tree = Record<string, { version?: string; name?: string; dependencies?: Dependencies;
  devDependencies?: Dependencies; optionalDependencies?: Dependencies; peerDependencies?: Dependencies;
  peerDependenciesMeta?: Record<string,{ optional?: boolean }>;
  link?: boolean; resolved?: string; integrity?: string }>;
export type Change = { pkg: string; path: string; previousPath?: string; from?: string; to?: string;
  kind: string; routes: string[][]; direct: boolean };

function resolveEdge(tree: Tree, parent: string, name: string) {
  for (;;) {
    const key = (parent ? parent + '/' : '') + 'node_modules/' + name;
    const node = tree[key];
    if (node) return node.link ? node.resolved : key;
    if (!parent) return;
    const up = dirname(parent);
    if (up === parent) return;
    parent = up === '.' ? '' : up;
  }
}

// Keep both physical installation paths and logical consumer edges. A deleted
// nested package can bind to an unchanged ancestor without a new installation.
function index(tree: Tree, gaps: Set<string>) {
  const routes = new Map<string,string[][]>();
  const edges = new Map<string,{ target: string; name: string; routes: string[][] }>();
  let remaining = 5000;
  function visit(path: string, chain: string[]) {
    if (chain.includes(path)) return;
    if (chain.length >= 24 || remaining <= 0) { gaps.add('Dependency traversal capped'); return; }
    const node = tree[path];
    if (!node) { gaps.add('Unresolved workspace link'); return; }
    const next = [...chain, path];
    const deps = { ...node.dependencies, ...node.devDependencies, ...node.optionalDependencies, ...node.peerDependencies };
    for (const name of Object.keys(deps)) {
      if (--remaining < 0) { gaps.add('Dependency traversal capped'); return; }
      const target = resolveEdge(tree, path, name);
      if (!target || !tree[target]) {
        const optional = node.optionalDependencies?.[name] !== undefined ||
          (node.peerDependencies?.[name] !== undefined && node.peerDependenciesMeta?.[name]?.optional && !node.dependencies?.[name] && !node.devDependencies?.[name]);
        if (!optional) gaps.add('Unresolved dependency edge');
        continue;
      }
      const route = [...next, target];
      const list = routes.get(target) ?? [];
      list.push(route);
      routes.set(target, list);
      const key = JSON.stringify([path, name]);
      const edge = edges.get(key) ?? { target, name, routes: [] };
      edge.routes.push(route);
      edges.set(key, edge);
      visit(target, next);
    }
  }
  for (const path of Object.keys(tree)) if (!path.includes('node_modules/')) visit(path, []);
  return { routes, edges };
}
function kind(from?: string, to?: string) {
  if (!from) return 'added';
  if (!to) return 'removed';
  if (!semver.valid(from) || !semver.valid(to)) return 'unknown';
  return semver.lt(to, from) ? 'downgrade' : 'changed';
}
export function compare(base: Tree, candidate: Tree, gaps = new Set<string>()): Change[] {
  const before = index(base, gaps);
  const after = index(candidate, gaps);
  const changes: Change[] = [];
  for (const path of new Set([...Object.keys(base), ...Object.keys(candidate)])) {
    if (!path.includes('node_modules/')) continue;
    const a = base[path], b = candidate[path];
    if (a?.link || b?.link) {
      if (a?.resolved !== b?.resolved) gaps.add('Workspace link changed');
      continue;
    }
    const name = path.split('node_modules/').at(-1)!;
    for (const pkg of new Set([a?.name ?? name, b?.name ?? name])) {
      const from = (a?.name ?? name) === pkg ? a?.version : undefined;
      const to = (b?.name ?? name) === pkg ? b?.version : undefined;
      if (from === to) {
        if (from && (a?.integrity !== b?.integrity || a?.resolved !== b?.resolved)) gaps.add('Artifact changed without version change');
        continue;
      }
      const all = [...(before.routes.get(path) ?? []), ...(after.routes.get(path) ?? [])];
      const routes = [...new Map(all.map(r => [JSON.stringify(r),r])).values()];
      changes.push({ pkg, path, from, to, kind: kind(from,to), routes, direct: routes.some(r => r.length === 2) });
    }
  }
  for (const [key, edge] of before.edges) {
    const current = after.edges.get(key);
    if (!current || current.target === edge.target) continue;
    const from = base[edge.target].version, to = candidate[current.target].version;
    if (!from || !to) { gaps.add('Unknown binding transition'); continue; }
    changes.push({ pkg: edge.name, previousPath: edge.target, path: current.target, from, to,
      kind: kind(from,to), routes: current.routes, direct: current.routes.some(r => r.length === 2) });
  }
  return changes;
}
