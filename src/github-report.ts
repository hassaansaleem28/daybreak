import type { GithubReport } from './github-review.ts';
import { web } from './github-api.ts';

const escape = (s: string) => s.replace(/[\\`*_{}[\]()<>#|!~]/g, '\\$&');
export function markdown(r: GithubReport) {
  const { pull, memory, evidence, checks } = r;
  const affected = new Set(evidence.changes.flatMap(c => c.routes.map(route => route[0] || '(root)')));
  const lines = [
    `# ${r.decision} — ${r.source} PR #${pull.number}`, '', escape(r.reasons[0] ?? r.risk), '', `**Next:** ${escape(r.action)}`, '',
    `Source: ${r.source} · [PR #${pull.number}](${pull.url}) · verified ${escape(pull.author)} (Bot), open at selection · ${r.checkedAt}`,
    '', `Base: ${pull.base}  `, `Head: ${pull.head}  `, `Merge base: ${r.mergeBase ?? 'unknown'}  `,
    `Independent branch ${escape(pull.baseRef ?? 'unknown')} (start → finish): ${r.initialTip ?? 'unknown'} → ${r.final?.tip ?? 'unknown'}  `,
    `Final recheck (base / head): ${r.final ? `${r.final.base} / ${r.final.head}` : 'unavailable'}`, '',
    '## Resolved dependency evidence',
    r.mergeBase ? `Merge base → head: [comparison](${web}/compare/${r.mergeBase}...${pull.head}) · [before lock](${web}/blob/${r.mergeBase}/package-lock.json) · [after lock](${web}/blob/${pull.head}/package-lock.json)` : 'Comparison unavailable.',
    '', `Affected: ${[...affected].map(escape).join(', ') || 'unknown'}`, '',
  ];
  for (const d of r.declarations) lines.push(`- [${escape(d.workspace || '(root)')}](${web}/blob/${pull.head}/${d.workspace ? d.workspace + '/' : ''}package.json): ${d.field} · ${escape(d.pkg)}`);
  for (const c of evidence.changes) {
    const path = c.previousPath ? `binding: ${c.previousPath} → ${c.path}` : `installation: ${c.path}`;
    lines.push(`- **${escape(c.pkg)}** ${escape(c.from ?? 'absent')} → ${escape(c.to ?? 'absent')} (${c.kind}; ${escape(path)})`);
    for (const route of c.routes) lines.push(`  - ${route.length === 2 ? 'direct' : 'indirect'}: ${route.map(s => escape(s || '(root)')).join(' → ')}`);
  }
  const { replay, planning } = r;
  lines.push('', `## Scoped dependency replay — ${replay.status}`, '', replay.reason,
    'Scope: merge base → head only. No synthetic merge, checkout or PR build.');
  if (replay.content) {
    lines.push(`Harness SHA-256: ${replay.content.harness}`, `Pinned image: ${replay.image}`,
      ...replay.content.pins.map((p,i) => `- ${i ? 'Head' : 'Merge base'}: ${escape(p.version)} · ${p.integrity}`),
      `Reused receipts: ${replay.reused?.join(', ') || 'none'}`);
  }
  const paired = replay.paired;
  if (paired) {
    lines.push('', '| Case | Consumer | Redacted input | Expected | Before | After | Result |', '|---|---|---|---|---|---|---|');
    const label = (ok:boolean) => ok ? 'accept' : 'reject';
    paired.candidate.forEach((row,i) => {
      const result = row.pass ? 'passed' : paired.base[i].pass ? 'regression' : 'pre-existing';
      lines.push(`| ${row.id} | ${row.service} | \`${JSON.stringify(row.input)}\` | ${label(row.expected)} | ${label(paired.base[i].accepted)} | ${label(row.accepted)} | ${result} |`);
    });
    lines.push('', ...paired.validation.map(v => `- ${v.id} · shared validator quantity: ${v.before} → ${v.after}`));
  }
  lines.push('', `## Migration Planner — ${planning.mode}`, '', 'Advisory only. Notes cannot authorize an upgrade or change the verdict.');
  const plan = planning.plan;
  if (plan) lines.push('',escape(plan.change),escape(plan.impact),`Consumers: ${plan.consumers.join(', ')}`,
    `Evidence: ${plan.references.join(', ')} (resolved dependency and available consumer cases)`,
    ...plan.options.map(o => `- ${escape(o.proposal)} **Verify:** ${escape(o.verification)}`),`**Maintainer:** ${escape(plan.question)}`);
  else lines.push(escape(planning.reason ?? 'Unavailable'));
  lines.push('', '## Exact-head checks', '', ...r.coverage.map(j => `- ${escape(j.name)}: ${j.status}`), '',
    `GitHub-reported records: ${checks.records.length}. Only mapped sources count. No PR code executed. Scoped replay is not CI evidence.`,
    ...checks.records.map(j => `- ${escape(j.source)} / ${escape(j.name)}: ${j.status} (${j.conclusion}), ${j.timestamp ?? 'time unknown'}, ${j.revision}, ${j.trusted ? 'mapped' : 'report only'} ${j.url ?? ''}`),
    '', '## Repository memory', '', memory.scope, '', `${memory.status}; ${memory.scanned} closed PRs scanned, ${memory.inspected} merged diffs inspected.`,
    `Verified reversions: ${memory.verified.length} in inspected evidence.`,
    ...memory.upgrades.map(u => `- Prior upgrade: ${u.url} ${escape(u.workspace || '(root)')} ${escape(u.pkg)} ${escape(u.from)} → ${escape(u.to)} (${u.commit})`),
    ...memory.verified.map(v => `- Unresolved: ${v.pr} reverted by ${v.revert}`),
    ...memory.issues.map(i => `- ${i.url} (${i.state}) linked from ${i.linkedFrom}; closure alone is not remediation.`),
    ...memory.tentative.map(url => `- Tentative only: ${url}`),
    '', '## Reasons and gaps', ...r.reasons.map(reason => `- ${escape(reason)}`), '',
    `Recovery: ${r.recovery}; mutable evidence refreshed. See events.jsonl and report.json.`,
    `Review ID: ${r.reviewId} · policy ${r.policy} · deterministic Omega review.`, '');
  return lines.join('\n');
}
