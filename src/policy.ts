import type { Change } from './dependencies.ts';
export { compare, type Tree, type Change } from './dependencies.ts';
export type Job = { name: string; revision: string; status: 'passed'|'failed'|'pending'|'skipped'|'unknown' };
export type Contract = { id?: string; fingerprint?: string; service: string; input: Record<string,unknown>; expected: boolean; accepted: boolean; pass: boolean };
export type Revert = {
  repo: string; workspace: string; pkg: string; from: string; to: string;
  pr: string; revert?: string; issue?: string; failure?: string; reproduce?: string; fixed: boolean; targetedCheck?: string;
};
export type Evidence = {
  repo: string; candidate: string; changes: Change[]; jobs: Job[]; history: Revert[] | null;
  github?: { required: string[]; gaps: string[]; stale: boolean };
  baseTests: Contract[]; candidateTests: Contract[]; policyChange: boolean;
};
const checks: Record<string,string[]> = {
  'sample/orders': ['orders'], 'sample/importer': ['importer'], 'sample/validation': ['orders','importer'],
};

function paired(e: Evidence) {
  const rows = e.baseTests;
  if (!rows.length || rows.length % 2 || rows.length !== e.candidateTests.length) return false;
  return rows.every((a,i) => {
    const b = e.candidateTests[i];
    const first = rows[i - i%2];
    return a.id === `case-${Math.floor(i/2)}` && a.id === b.id && a.service === (i%2 ? 'importer' : 'orders') &&
      a.service === b.service && a.expected === b.expected && /^[a-f0-9]{64}$/.test(a.fingerprint ?? '') &&
      a.fingerprint === b.fingerprint && first.fingerprint === a.fingerprint &&
      JSON.stringify(a.input) === JSON.stringify(b.input) && JSON.stringify(first.input) === JSON.stringify(a.input) &&
      a.pass === (a.accepted === a.expected) && b.pass === (b.accepted === b.expected);
  });
}
export function decide(e: Evidence) {
  const valid = !e.github || paired(e);
  const affected = e.changes.flatMap(c => c.routes.map(r => r[0]));
  const required = new Set(e.github?.required ?? ['build','Sonar', ...affected.flatMap(w => checks[w] ?? [])]);
  function status(name: string) {
    const jobs = e.jobs.filter(j => j.name === name);
    const current = jobs.filter(j => j.revision === e.candidate);
    if (!current.length) return jobs.length ? 'stale' : 'missing';
    return current.find(j => j.status !== 'passed')?.status ?? 'passed';
  }
  const coverage = Array.from(required, name => ({ name, status: status(name) }));
  const reasons = coverage.filter(j => j.status !== 'passed').map(j => `${j.name}: ${j.status}`);
  if (e.github) {
    reasons.push(...e.github.gaps, 'Independent Sonar verification unknown; GitHub reports only');
    if (!valid) reasons.push('Paired contracts unavailable');
    if (!required.size) reasons.push('Required checks unknown');
    if (e.github.stale) reasons.unshift('STALE: PR revisions moved or could not be revalidated');
  }
  const incomplete = !e.changes.length || (!e.github && affected.some(w => !checks[w])) || e.changes.some(c => !c.routes.length || c.kind === 'unknown');
  if (incomplete) reasons.push('Incomplete dependency mapping');
  if (!e.history) reasons.push('Prior reversions: unknown');
  const matches = e.history?.filter(h => h.repo === e.repo && e.changes.some(c =>
    c.pkg === h.pkg && c.from === h.from && c.to === h.to && c.routes.some(r => r[0] === h.workspace))) ?? [];
  const unresolved = matches.filter(h => !h.fixed || !h.targetedCheck || status(h.targetedCheck) !== 'passed');
  for (const h of unresolved) reasons.push(['Review unresolved revert', h.pr, h.revert, h.issue, h.failure, h.reproduce].filter(Boolean).join(' '));
  const backwards = e.changes.filter(c => c.kind === 'downgrade');
  for (const c of backwards) reasons.push(`Review downgrade: ${c.pkg} ${c.from} → ${c.to}`);
  for (const service of ['orders', 'importer'].filter(s => required.has(s))) {
    const before = e.baseTests.filter(t => t.service === service);
    const after = e.candidateTests.filter(t => t.service === service);
    const signature = (rows: Contract[]) => JSON.stringify(rows.map(t => [t.input, t.expected]));
    if (!before.length || signature(before) !== signature(after)) reasons.push(`${service}: incomplete paired contracts`);
  }
  const failures = e.candidateTests.filter(t => valid && !t.pass).map(t => {
    const old = e.baseTests.find(b => b.id === t.id && b.service === t.service && JSON.stringify(b.input) === JSON.stringify(t.input) && b.expected === t.expected);
    return { ...t, classification: !old ? 'unknown baseline' : old.pass ? 'regression' : 'pre-existing' };
  });
  for (const f of failures) reasons.unshift(`${f.service}: ${f.classification}`);
  const regression = failures.some(f => f.classification === 'regression');
  const human = regression || e.policyChange || !!unresolved.length || !!backwards.length;
  if (regression || e.policyChange) reasons.push('Behavior policy requires a human decision');
  const blocked = failures.length || coverage.some(j => j.status === 'failed');
  const decision = e.github?.stale ? 'INCOMPLETE' : blocked ? 'BLOCKED' : human ? 'HUMAN REVIEW' : reasons.length ? 'INCOMPLETE' : 'READY FOR REVIEW';
  return { decision, reasons, human, coverage, failures, matches };
}
