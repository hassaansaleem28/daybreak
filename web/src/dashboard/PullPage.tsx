import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { ContractGauge } from '../lib/ContractGauge';
import { Diff } from '../lib/Diff';
import { clock, day, short } from '../lib/format';
import { isChanged, isReview, isTrouble, itemKey, itemLabel, passed, reason, scopeName, serviceName, stageName, workerText } from '../lib/shift';
import type { Item, Row, ShiftEvent, Side, View } from '../lib/types';
import AITestResults, { type TestSuite } from '../vendor/kokonut/ai-test-results';
import { ImpactFlow, Panel, quiet, Segments, VerdictBadge } from './parts';
import type { Route } from './store';

const say = (v: boolean | null) => (v === null ? 'Not measured' : v ? 'Accepted' : 'Rejected');
const caseName = (r: Row, rows: Row[]) => {
  const twin = rows.some(o => o !== r && o.service === r.service && o.quantity === r.quantity && Number(o.id.slice(5)) < Number(r.id.slice(5)));
  // The harness repeats a missing quantity with a second SKU, and tests one row with an invalid SKU.
  const extra = twin ? ', second SKU' : r.id === 'case-7' ? ', invalid SKU' : '';
  return `Quantity ${String(r.quantity).replace('-', '−')}${extra}`;
};
function suites(rows: Row[], side: Side): TestSuite[] {
  return (['orders', 'importer'] as const).map(service => ({
    id: `${side}-${service}`, name: serviceName[service],
    tests: rows.filter(r => r.service === service).map(r => ({
      name: caseName(r, rows),
      status: r[side] === null ? 'skip' as const : r[side] === r.expected ? 'pass' as const : 'fail' as const,
      error: r[side] === r.expected ? undefined : { message: 'This answer does not match the contract', expected: say(r.expected), received: say(r[side]) },
    })),
  })).filter(s => s.tests.length);
}
const proposalText: Record<string, string> = {
  'LOCAL ONLY': 'Passed here, not published', 'NOT PROPOSED': 'No repair proposed', 'ELIGIBLE FOR HUMAN REVIEW': 'Eligible for your review', BLOCKED: 'Repair blocked', INCOMPLETE: 'Repair needs evidence',
};

export function PullPage({ view, item, go, onEvent }: { view: View; item?: Item; go: (next: Partial<Route>, replace?: boolean) => void; onEvent: (e: ShiftEvent) => void }) {
  const [side, setSide] = useState<Side>('candidate');
  const back = <button type="button" onClick={() => go({ page: 'brief', pr: '' })} className="-ml-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-[14px] font-medium text-muted hover:text-ink"><ArrowLeft className="size-4" aria-hidden="true" />Morning brief</button>;
  if (!item) return <>{back}<h1 tabIndex={-1} className="wide mt-3 text-[34px]">This review is no longer current</h1><p className="mt-3 max-w-[60ch] text-[16px] text-muted">The pull request rotated out of the latest poll or its evidence is unavailable. Pick another from the list, or check the activity for its last result.</p></>;
  const scopes = view.items.filter(p => p.number === item.number);
  const verified = scopes.find(p => !isReview(p));
  const shown: Side = side === 'proposal' && passed(item.rows, 'proposal') === null ? 'candidate' : side;
  const changes = item.rows.filter(isChanged).length;
  const reviewed = view.events.findLast(e => e.stage === 'review' && e.pr === item.number);
  const trail = reviewed ? view.events.filter(e => e.cycle === reviewed.cycle && e.pr === item.number) : view.events.filter(e => e.pr === item.number);
  const signals: [string, string, string | null][] = [
    ['CI on the pull request', item.build, item.head], ['SonarQube result on GitHub', item.githubSonar, item.head],
    ['CI on a published repair', item.ci, item.published], ['Quality gate on a published repair', item.gate, item.published],
    ['Quality gate on main', view.main, view.tip],
  ];

  return (
    <>
      {back}
      <header className="mt-2">
        <div className="flex flex-wrap items-center gap-3"><h1 tabIndex={-1} className="wide text-[clamp(28px,3.4vw,44px)]">{item.versions.length ? `Zod ${item.versions.join(' to ')}` : itemLabel(item)}</h1><VerdictBadge verdict={item.original} /></div>
        <p className="mt-3 max-w-[70ch] text-[17px] text-muted">{reason(item)} {item.regression && <b className="font-semibold text-ink">Should batch imports still require an explicit quantity?</b>}</p>
        <p className="mt-2 text-[14px] text-muted">Pull request #{item.number} at <code>{short(item.head)}</code>, checked {day(item.at)} at {clock(item.at)}</p>
      </header>

      {scopes.length > 1 && (
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <Segments label="Evidence" value={itemKey(item)} options={scopes.map(p => [itemKey(p), `${scopeName(p)}, ${p.rows.length} cases`])} onChange={pr => go({ pr }, true)} />
          <p className="text-[14px] text-muted">{isReview(item) ? 'The shift’s own check of the upgrade.' : 'A separate, wider check that includes the repair.'}</p>
        </div>
      )}

      <Panel className="mt-5" title="What the upgrade reaches"><ImpactFlow item={item} /></Panel>

      <Panel className="mt-5" title="Contract results" note={item.rows.length ? `${changes ? `${changes} of ${item.rows.length} answers changed.` : 'No answer changed.'} Every case ran in an isolated container.` : reason(item)}
        action={item.rows.length > 0 && <Segments label="Version" value={shown} onChange={setSide}
          options={[['baseline', 'Before'], ['candidate', 'Upgrade'], ...(passed(item.rows, 'proposal') !== null ? [['proposal', 'With repair'] as [Side, string]] : [])]} />}>
        {item.rows.length > 0 && <>
          <div className="mt-5 grid items-start gap-6 lg:grid-cols-[1fr_240px]">
            <AITestResults key={`${item.ref}-${shown}`} className="max-w-none" suites={suites(item.rows, shown)} command={shown === 'baseline' ? `zod ${item.versions[0] ?? 'before'}` : shown === 'candidate' ? `zod ${item.versions[1] ?? 'upgrade'}` : `zod ${item.versions[1] ?? 'upgrade'} + repair`} />
            <ContractGauge rows={item.rows} side={shown} name={shown === 'baseline' ? 'Before the upgrade' : shown === 'candidate' ? 'After the upgrade' : 'With the repair'} size={200} />
          </div>
          <details className="mt-5">
            <summary className="inline-flex min-h-10 items-center text-[14px] font-semibold text-action">Compare all {item.rows.length} cases side by side</summary>
            <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-[14px]">
              <thead><tr className="border-b border-line text-muted">{['Service', 'Case', 'Expected', 'Before', 'Upgrade', 'With repair'].map(h => <th key={h} scope="col" className="py-2 pr-4 font-medium">{h}</th>)}</tr></thead>
              <tbody>{item.rows.toSorted((a, b) => Number(isChanged(b)) - Number(isChanged(a))).map(r => (
                <tr key={r.id + r.service} className="border-b border-line last:border-0">
                  <td className="py-2.5 pr-4">{serviceName[r.service]}</td><td className="py-2.5 pr-4">{caseName(r, item.rows)}</td><td className="py-2.5 pr-4 text-muted">{say(r.expected)}</td>
                  {(['baseline', 'candidate', 'proposal'] as const).map(s => <td key={s} className={`py-2.5 pr-4 ${r[s] !== null && r[s] !== r.expected ? 'font-semibold text-ember' : r[s] === null ? 'text-muted' : ''}`}>{say(r[s])}{r[s] !== null && r[s] !== r.expected && ' (wrong)'}</td>)}
                </tr>
              ))}</tbody>
            </table></div>
          </details>
        </>}
      </Panel>

      <Panel className="mt-5" title="Repair" action={<span className="rounded-full bg-sunk px-3 py-1 text-[13px] font-semibold ring-1 ring-line ring-inset">{proposalText[item.proposal] ?? item.proposal}</span>}
        note={item.fixture ? 'A sample repair with fixed logic. No AI was used.' : undefined}>
        {item.diff ? <div className="mt-4"><Diff diff={item.diff} label="Local repair, not applied" /></div> : (
          <p className="mt-3 text-[15px] text-muted">{verified && verified !== item ? <>This review does not include a repair. <button type="button" className="font-semibold text-action underline underline-offset-4" onClick={() => go({ pr: itemKey(verified) }, true)}>See the verified repair</button></> : 'There is no repair to show for this upgrade.'}</p>
        )}
        {item.workerSummary && !item.fixture && (
          <dl className="mt-5 grid gap-x-8 gap-y-3 text-[14px] sm:grid-cols-4">
            {[['Proposed by', item.mode === 'groq' ? 'gpt-oss-120b on Groq' : item.mode === 'cerebras' ? 'gpt-oss-120b on Cerebras' : 'Tirion'], ['Generation', item.elapsedMs === undefined ? 'Unknown' : `${(item.elapsedMs / 1000).toFixed(1)} seconds`], ['Tokens', item.usage?.total_tokens ?? 'Unknown'], ['Applied', 'No. Daybreak never applies a repair.']].map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="mt-0.5 font-semibold">{v}</dd></div>)}
          </dl>
        )}
        {item.workerSummary && <details className="mt-4 text-[14px] text-muted"><summary className="inline-flex min-h-8 items-center font-medium">Full repair record</summary><p className="mt-1 max-w-[90ch]">{workerText(item.workerSummary)}</p></details>}
      </Panel>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Panel title="Checks" note="Unknown means nobody has proof yet. It never counts as a pass.">
          <ul className="mt-3 divide-y divide-line text-[15px]">
            {signals.map(([name, value, ref]) => (
              <li key={name} className="flex items-center justify-between gap-4 py-2.5"><span>{name}<small className="block text-[13px] text-muted">{ref ? <code>{short(ref)}</code> : name.includes('published') ? 'Nothing published' : 'Revision unknown'}</small></span>
                <b className={`font-semibold capitalize ${value === 'passed' ? 'text-pass' : value === 'failed' ? 'text-ember' : 'text-muted'}`}>{value}</b></li>
            ))}
          </ul>
        </Panel>
        <Panel title="Steps in the last review" note="Select a step to see its record.">
          <ol className="mt-3">
            {trail.map((e, i) => (
              <li key={i}><button type="button" onClick={() => onEvent(e)} className="flex w-full items-center gap-4 rounded-lg px-2 py-2 text-left text-[15px] hover:bg-sunk">
                <time className="text-[13px] text-muted tabular-nums">{new Date(e.at).toLocaleTimeString('en-GB')}</time><span className="min-w-0 flex-1 font-medium">{stageName[e.stage]}</span>
                <span className={`text-[14px] ${e.outcome === 'BLOCKED' || isTrouble(e) ? 'font-semibold text-ember' : 'text-muted'}`}>{e.outcome.toLowerCase()}</span></button></li>
            ))}
          </ol>
        </Panel>
      </div>
      <details className="mt-5 text-[14px] text-muted"><summary className={quiet}>Full revisions and record IDs</summary>
        <dl className="mt-4 grid gap-x-6 gap-y-2 sm:grid-cols-[150px_1fr]">
          {[['Head', item.head], ['Base', item.base], ['Merge base', item.mergeBase ?? 'Unknown'], ['Main', view.tip ?? 'Unknown'], ['Published repair', item.published ?? 'None'], ['Evidence', item.ref], ['Run', view.id], ['Observed, UTC', item.at]].map(([k, v]) => <div key={k} className="contents"><dt>{k}</dt><dd className="mb-2 text-ink sm:mb-0"><code className="break-all">{v}</code></dd></div>)}
        </dl>
      </details>
    </>
  );
}
