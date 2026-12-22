import { workerSummary } from './dashboard/worker.ts';
import type { Morning } from './verify.ts';
import type { Gate } from './sonar.ts';

export function gateText(gate:Gate|null) {
  if (!gate) return 'unknown — no verified remote identity';
  return [`${gate.status} — ${gate.reason}`,gate.evidenceUrl ? `[analysis gate](${gate.evidenceUrl})` : '',
    ...gate.metrics.map(m=>`${m.metric}: ${m.actual} (threshold ${m.threshold})`)].filter(Boolean).join(' · ');
}
export function markdown(r:Morning) {
  const {id,contracts:c,last} = r;
  const build = last.original.jobs.find(j=>j.name === 'build');
  const sonar = last.original.records.filter(j=>j.name.startsWith('Sonar')).map(j=>j.status);
  const rows = c.known ? [
    'Missing quantity: validation now supplies 1. Checkout permits that default. Batch requires an explicit positive integer.',
    '', '| Contract | Baseline | Upgrade | Proposal |','|---|---:|---:|---:|',
    `| Passing assertions | ${c.baseline}/${c.total} | ${c.upgrade}/${c.total} | ${c.proposal}/${c.total} |`,
    `| Checkout, omitted | accept | accept | ${c.restored ? 'accept' : 'inspect'} |`,
    `| Batch, omitted | reject | accept | ${c.restored ? 'reject' : 'inspect'} |`,
  ] : ['Unexpected contract observations; investigate the comparison.'];
  return [r.decision,'',`**Next:** ${r.action}`,'',...rows,'',
    `PR base ${id.base} · merge base ${r.mergeBase} · head ${id.head}`,
    `Original CI: build ${build?.status ?? 'unknown'}; GitHub Sonar observations only: ${sonar.join(', ') || 'none'}.`,
    workerSummary(r),
    `Local SHA-256 ${r.local.fingerprint} (not a commit), ${r.mode} attempt ${r.attempt} at ${r.created}.`,
    r.link ? '[Inspect local importer patch](proposal.diff)' : 'Patch withheld.',
    `Published candidate requested: ${r.published ?? 'none'}. Identity rechecked: ${r.published && r.first.matched && last.matched ? 'matched' : 'not established'}.`,
    `Candidate CI: ${last.checks?.reason ?? 'unknown — no verified remote identity'}.`,
    `Candidate Sonar: ${gateText(last.quality)}.`,
    `Observations: ${r.first.at} → ${last.at}. ${!last.matched || !r.first.matched ? 'Identity changed or unavailable; do not rely on earlier evidence.' : ''}`,
    'Scoped contracts only; no synthetic merge, publication, approval or merge.',
    id.tip !== r.mergeBase ? 'Main has diverged from the tested baseline; current-main compatibility is unverified.' : '',
    '',`## Project main only · ${id.tip}`,gateText(last.main),'Main health never substitutes for candidate evidence.',
    ...(r.link ? ['',`## Local draft only · ${r.mode}`,'Preserve explicit batch quantity on the Zod upgrade',
      'Check raw quantity in the batch importer after parsing. Leave checkout defaults unchanged. Review the scoped contracts and exact-commit gates above.'] : []),''].join('\n');
}
