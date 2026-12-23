import { ArrowRight } from 'lucide-react';
import { useMemo } from 'react';
import { ContractGauge } from '../lib/ContractGauge';
import { clock, day, duration, plural, zone } from '../lib/format';
import { isReview, itemKey, itemLabel, passed, pick, polls as toPolls, reason, uniqueItems, verdictName } from '../lib/shift';
import type { Item, View } from '../lib/types';
import { OutcomeFlow, ShiftGrid, WorkBars } from './charts';
import { ImpactFlow, Panel, primary, VerdictBadge } from './parts';
import type { Route } from './store';

type Go = (next: Partial<Route>) => void;

function headline(view: View, prs: Item[]) {
  if (view.status === 'snapshot') return 'Saved verification';
  if (!prs.length) {
    const discovery = view.events.findLast(e => e.stage === 'discovery' && e.outcome !== 'backoff');
    if (discovery?.outcome === 'failed') return 'GitHub could not be reached';
    if (discovery?.outcome === 'empty') return 'No dependency updates to review';
    return view.status === 'running' ? 'Waiting for the first review' : 'No current review available';
  }
  const count = (v: string) => prs.filter(p => p.original === v).length;
  const blocked = count('BLOCKED'), open = count('INCOMPLETE'), yours = count('HUMAN REVIEW'), ready = count('READY FOR REVIEW');
  const parts = [];
  if (blocked) parts.push(`${plural(blocked, 'upgrade')} ${blocked === 1 ? 'is' : 'are'} blocked.`);
  if (yours) parts.push(`${yours} ${yours === 1 ? 'needs' : 'need'} your review.`);
  if (ready) parts.push(`${ready} ready for review.`);
  if (open) parts.push(`${open} ${open === 1 ? 'needs' : 'need'} more evidence.`);
  return parts.join(' ');
}
export function notes(view: View) {
  const list: string[] = [];
  const poll = view.events.findLast(e => e.stage === 'discovery' && e.outcome !== 'backoff');
  if (view.status === 'running') {
    const age = Math.max(0, Math.round((Date.now() - Date.parse(view.updated)) / 1000));
    list.push(age > 120 ? 'No update for over two minutes. Check that the shift is still running.' : `Shift running. Last update ${age} seconds ago.`);
  }
  if (view.status === 'failed') list.push('The shift failed. Check the activity before acting.');
  if (view.status === 'stopped') list.push('The shift was stopped early.');
  if (poll?.outcome === 'truncated') list.push('Each poll covers up to three pull requests in rotation, so others may still be waiting.');
  else if (poll?.outcome === 'failed') list.push('The last poll could not list pull requests.');
  else if (view.partial) list.push('Some evidence is missing. See the activity for what could not be observed.');
  if (view.status === 'snapshot') list.push('This is saved evidence. Check the current revision before acting on it.');
  return list;
}

export function Brief({ view, go }: { view: View; go: Go }) {
  const prs = uniqueItems(view.items);
  const polls = useMemo(() => toPolls(view), [view]);
  const shift = view.status !== 'snapshot';
  const lead = pick(prs);
  const verified = lead && view.items.find(p => p.number === lead.number && !isReview(p));
  const measured = verified ?? lead;
  const failures = polls.filter(p => p.failed);
  const slowest = polls.toSorted((a, b) => b.workMs - a.workMs)[0];
  const others = prs.filter(p => p !== lead);

  return (
    <>
      <header>
        <h1 tabIndex={-1} className="wide text-[clamp(28px,3.4vw,44px)]">{headline(view, prs)}</h1>
        <p className="mt-3 max-w-[80ch] text-[16px] text-muted">
          {shift
            ? <>The shift ran for {duration(view.elapsedMs)} {view.gaps ? `with ${plural(view.gaps, 'gap')}` : 'without a gap'}, from {clock(view.started)} to {clock(view.updated)} on {day(view.updated)} ({zone}). </>
            : <>Recorded {day(view.updated)} at {clock(view.updated)} ({zone}). </>}
          {notes(view).join(' ')}
        </p>
      </header>

      {lead && measured && (
        <section className="panel mt-7 overflow-hidden">
          <div className="grid lg:grid-cols-[7fr_5fr]">
            <div className="min-w-0 p-5 md:p-7">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px]"><VerdictBadge verdict={lead.original} /><b className="font-semibold">{itemLabel(lead)}</b>{lead.versions.length > 0 && <span className="text-muted">PR #{lead.number}</span>}</div>
              <h2 className="wide-sm mt-4 max-w-[24ch] text-[clamp(22px,2.2vw,29px)]">{lead.regression ? 'Should batch imports still require an explicit quantity?' : reason(lead)}</h2>
              <p className="mt-2 max-w-[58ch] text-[15px] text-muted">{lead.regression ? 'A missing quantity now becomes 1 before the importer checks it, so a row it used to reject is accepted. Only you can say if that is right.' : 'Review the original checks before you decide.'}</p>
              <ImpactFlow item={lead} />
              <button type="button" className={`${primary} mt-6`} onClick={() => go({ page: 'pr', pr: itemKey(measured) })}>Review the evidence<ArrowRight className="size-4" aria-hidden="true" /></button>
            </div>
            <div className="flex min-w-0 flex-col justify-center border-t border-line bg-sunk p-5 md:p-7 lg:border-t-0 lg:border-l">
              <h3 className="text-[15px] font-semibold">Contract cases answered correctly</h3>
              {measured.rows.length ? <>
                <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-6">
                  <ContractGauge rows={measured.rows} side="baseline" name="Before the upgrade" size={150} />
                  <ContractGauge rows={measured.rows} side="candidate" name="After the upgrade" size={150} />
                  {passed(measured.rows, 'proposal') !== null && <div className="col-span-2"><ContractGauge rows={measured.rows} side="proposal" name={measured.fixture ? 'With the sample repair' : 'With the proposed repair'} size={150} /></div>}
                </div>
                {verified && <p className="mt-5 text-[13px] text-muted">The repair exists only on this machine. The original upgrade stays blocked.</p>}
              </> : <p className="mt-3 text-[15px] text-muted">{reason(measured)}</p>}
            </div>
          </div>
        </section>
      )}

      {shift && polls.length > 0 && <>
        <Panel className="mt-5" title="The shift, poll by poll"
          note={<>{polls.length > 1 ? `${polls.length} polls` : '1 poll'}. {failures.length ? `GitHub was unreachable in ${failures.length === 1 ? `poll ${failures[0].cycle}` : plural(failures.length, 'poll')}, and the shift recovered on its own. ` : ''}Select a square to see what happened.</>}>
          <ShiftGrid polls={polls} onOpen={cycle => go({ page: 'activity', poll: String(cycle) })} />
        </Panel>
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Panel title="Where every review ended up" note="Upgrades that cannot be replayed yet are reviewed on impact, checks and history."><OutcomeFlow polls={polls} /></Panel>
          <Panel title="Time at work in each poll" note={slowest && `The longest was poll ${slowest.cycle}, at ${duration(slowest.workMs)}. The rest of the shift is waiting.`}><WorkBars polls={polls} /></Panel>
        </div>
      </>}

      {others.length > 0 && (
        <Panel className="mt-5" title="Still open">
          <ul className="mt-3 divide-y divide-line">
            {others.map(p => (
              <li key={itemKey(p)}><button type="button" onClick={() => go({ page: 'pr', pr: itemKey(p) })} className="group flex w-full flex-wrap items-center gap-x-5 gap-y-1 py-3.5 text-left">
                <b className="w-24 text-[15px] font-semibold">{itemLabel(p)}</b><VerdictBadge verdict={p.original} />
                <span className="min-w-0 flex-1 basis-60 text-[15px] text-muted">{reason(p)}</span><ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </button></li>
            ))}
          </ul>
        </Panel>
      )}
      {view.earlier.length > 0 && (
        <Panel className="mt-5" title="Reviewed earlier in the shift" note="These rotated out of the last poll. Refresh them before acting.">
          <ul className="mt-3 divide-y divide-line text-[15px]">
            {view.earlier.map(e => <li key={e.ref} className="flex flex-wrap items-center gap-x-5 gap-y-1 py-3"><b className="w-24 font-semibold">PR #{e.pr}</b><VerdictBadge verdict={e.outcome} /><span className="text-muted">Last {verdictName(e.outcome).toLowerCase()} at {clock(e.at)}, poll {e.cycle}</span></li>)}
          </ul>
        </Panel>
      )}
    </>
  );
}
