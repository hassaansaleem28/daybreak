import semver from 'semver';
import { dirname } from 'node:path/posix';

export type Tree = Record<string, { version?: string; name?: string; dependencies?: Record<string,string>; link?: boolean; resolved?: string }>;

// Resolve each edge from its actual parent, not from a global name-to-version map.
function paths(tree: Tree, target: string) {
  const found: string[][] = [];
  function visit(path: string, chain: string[]) {
    if (chain.includes(path)) return;
    const next = [...chain, path];
    if (path === target) return void found.push(next);
    for (const name of Object.keys(tree[path]?.dependencies ?? {})) {
      let parent = path;
      while (true) {
        const key = (parent ? parent + '/' : '') + 'node_modules/' + name;
        const dep = tree[key];
        if (dep) {
          visit(dep.link ? dep.resolved! : key, next);
          break;
        }
        if (!parent) break;
        parent = dirname(parent) === '.' ? '' : dirname(parent);
      }
    }
  }
  for (const key of Object.keys(tree)) {
    if (!key.includes('node_modules/') && (key || tree[key].dependencies)) visit(key, []);
  }
  return found;
}

export function compare(base: Tree, candidate: Tree) {
  return [...new Set([...Object.keys(base), ...Object.keys(candidate)])].flatMap(path => {
    if (!path.includes('node_modules/') || base[path]?.link || candidate[path]?.link) return [];
    const name = path.split('node_modules/').at(-1)!;
    const oldName = base[path]?.name ?? name;
    const newName = candidate[path]?.name ?? name;
    return [...new Set([oldName, newName])].flatMap(pkg => {
      const from = pkg === oldName ? base[path]?.version : undefined;
      const to = pkg === newName ? candidate[path]?.version : undefined;
      if (from === to) return [];
      const chains = [...(from ? paths(base, path) : []), ...(to ? paths(candidate, path) : [])];
      const routes = [...new Map(chains.map(chain => [JSON.stringify(chain), chain])).values()];
      const kind = !from ? 'added' : !to ? 'removed' : !semver.valid(from) || !semver.valid(to) ? 'unknown'
        : semver.lt(to, from) ? 'downgrade' : 'changed';
      return [{ pkg, path, from, to, kind, routes, direct: routes.some(r => r.length === 2) }];
    });
  });
}

export type Change = ReturnType<typeof compare>[number];
export type Job = { name: string; revision: string; status: 'passed'|'failed'|'pending'|'skipped'|'unknown' };
export type Contract = { service: string; input: Record<string,unknown>; expected: boolean; accepted: boolean; pass: boolean };
export type Revert = {
  repo: string; workspace: string; pkg: string; from: string; to: string;
  pr: string; issue: string; failure: string; reproduce: string; fixed: boolean; targetedCheck: string;
};
export type Evidence = {
  repo: string; candidate: string; changes: Change[]; jobs: Job[]; history: Revert[] | null;
  baseTests: Contract[]; candidateTests: Contract[]; policyChange: boolean;
};
const checks: Record<string,string[]> = {
  'sample/orders': ['orders'], 'sample/importer': ['importer'], 'sample/validation': ['orders','importer'],
};

export function decide(e: Evidence) {
  const affected = e.changes.flatMap(c => c.routes.map(r => r[0]));
  const required = new Set(['build','Sonar', ...affected.flatMap(w => checks[w] ?? [])]);
  function status(name: string) {
    const jobs = e.jobs.filter(j => j.name === name);
    const current = jobs.filter(j => j.revision === e.candidate);
    if (!current.length) return jobs.length ? 'stale' : 'missing';
    return current.find(j => j.status !== 'passed')?.status ?? 'passed';
  }
  const coverage = Array.from(required, name => ({ name, status: status(name) }));
  const reasons = coverage.filter(j => j.status !== 'passed').map(j => `${j.name}: ${j.status}`);
  const incomplete = !e.changes.length || affected.some(w => !checks[w]) || e.changes.some(c => !c.routes.length || c.kind === 'unknown');
  if (incomplete) reasons.push('Incomplete dependency mapping');
  if (!e.history) reasons.push('Prior reversions: unknown');
  const matches = e.history?.filter(h => h.repo === e.repo && e.changes.some(c =>
    c.pkg === h.pkg && c.from === h.from && c.to === h.to && c.routes.some(r => r[0] === h.workspace))) ?? [];
  const unresolved = matches.filter(h => !h.fixed || status(h.targetedCheck) !== 'passed');
  for (const h of unresolved) reasons.push(`Review revert ${h.pr} / ${h.issue}: ${h.failure}; ${h.reproduce}`);
  const backwards = e.changes.filter(c => c.kind === 'downgrade');
  for (const c of backwards) reasons.push(`Review downgrade: ${c.pkg} ${c.from} → ${c.to}`);
  for (const service of ['orders', 'importer'].filter(s => required.has(s))) {
    const before = e.baseTests.filter(t => t.service === service);
    const after = e.candidateTests.filter(t => t.service === service);
    const signature = (rows: Contract[]) => JSON.stringify(rows.map(t => [t.input, t.expected]));
    if (!before.length || signature(before) !== signature(after)) reasons.push(`${service}: incomplete paired contracts`);
  }
  const failures = e.candidateTests.filter(t => !t.pass).map(t => {
    const old = e.baseTests.find(b => b.service === t.service && JSON.stringify(b.input) === JSON.stringify(t.input) && b.expected === t.expected);
    return { ...t, classification: !old ? 'unknown baseline' : old.pass ? 'regression' : 'pre-existing' };
  });
  for (const f of failures) reasons.push(`${f.service}: ${f.classification}`);
  const regression = failures.some(f => f.classification === 'regression');
  const human = regression || e.policyChange || !!unresolved.length || !!backwards.length;
  if (regression || e.policyChange) reasons.push('Behavior policy requires a human decision');
  const blocked = failures.length || coverage.some(j => j.status === 'failed');
  const decision = blocked ? 'BLOCKED' : human ? 'HUMAN REVIEW' : reasons.length ? 'INCOMPLETE' : 'READY FOR REVIEW';
  return { decision, reasons, human, coverage, failures, matches };
}
