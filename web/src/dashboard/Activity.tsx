import { ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { clock, clockSeconds, duration, plural, zone } from '../lib/format';
import { isTrouble, polls as toPolls, stageName, verdictName, workerText } from '../lib/shift';
import type { ShiftEvent, View } from '../lib/types';
import { Segments, VerdictBadge } from './parts';

export function Activity({ view, open, onOpen, onEvent }: { view: View; open: string; onOpen: (poll: string) => void; onEvent: (e: ShiftEvent) => void }) {
  const [only, setOnly] = useState<'all' | 'trouble'>('all');
  const all = useMemo(() => toPolls(view), [view]);
  const shown = only === 'all' ? all : all.filter(p => p.failed || p.events.some(e => isTrouble(e) && !(e.stage === 'contracts' && e.outcome === 'unavailable')));
  const snapshot = view.status === 'snapshot';
  useEffect(() => {
    if (open) document.getElementById(`poll-${open}`)?.scrollIntoView({ block: 'center' });
  }, [view.id]);
  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 tabIndex={-1} className="wide text-[clamp(28px,3.4vw,44px)]">{snapshot ? 'Verification activity' : 'Shift activity'}</h1>
          <p className="mt-3 max-w-[74ch] text-[16px] text-muted">
            {snapshot ? 'Saved evidence, not a measured shift.' : `${plural(view.events.length, 'recorded step')} across ${plural(all.length, 'poll')}. ${duration(view.elapsedMs)} measured, ${duration(view.longestMs)} the longest stretch without a break, ${plural(view.gaps, 'gap')}.`} Times are {zone}.
          </p>
          <p className="mt-1.5 max-w-[90ch] text-[14px] text-muted">{workerText(view.workerSummary)}</p>
        </div>
        {all.length > 1 && <Segments label="Show polls" value={only} onChange={setOnly} options={[['all', 'All polls'], ['trouble', 'Only interruptions']]} />}
      </header>
      {!shown.length && <p className="mt-8 text-[16px] text-muted">{all.length ? 'No interruptions in this shift.' : 'No polls recorded yet.'}</p>}
      <ol className="mt-7 space-y-2.5">
        {shown.map(p => {
          const isOpen = open === String(p.cycle) || snapshot;
          return (
            <li key={p.cycle} id={`poll-${p.cycle}`} className="panel overflow-hidden">
              <button type="button" aria-expanded={isOpen} onClick={() => onOpen(isOpen ? '' : String(p.cycle))} className="flex w-full flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 text-left hover:bg-sunk md:px-5">
                <ChevronRight className={`size-4 text-muted transition-transform ${isOpen ? 'rotate-90' : ''}`} aria-hidden="true" />
                <b className="w-16 text-[15px] font-semibold">{snapshot ? 'Record' : `Poll ${p.cycle}`}</b>
                <time className="w-12 text-[14px] text-muted tabular-nums">{clock(p.at)}</time>
                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5 text-[14px]">
                  {p.failed ? <span className="rounded-full bg-amber-soft px-3 py-1 text-[13px] font-semibold">GitHub unreachable, backed off</span>
                    : [...p.verdicts].map(([pr, v]) => <span key={pr} className="flex items-center gap-1.5"><span className="text-muted">#{pr}</span><VerdictBadge verdict={v} /></span>)}
                </span>
                {!snapshot && <span className="text-[14px] text-muted tabular-nums">{duration(p.workMs)} at work</span>}
              </button>
              {isOpen && (
                <ol className="border-t border-line px-2 py-2 md:px-3">
                  {p.events.map((e, i) => (
                    <li key={i}><button type="button" onClick={() => onEvent(e)} className="grid w-full grid-cols-[72px_44px_1fr_auto] items-center gap-3 rounded-lg px-2 py-1.5 text-left text-[14px] hover:bg-sunk">
                      <time className="text-muted tabular-nums">{clockSeconds(e.at)}</time><span className="text-muted">{e.pr ? `#${e.pr}` : ''}</span><span className="font-medium">{stageName[e.stage]}</span>
                      <span className={e.outcome === 'BLOCKED' || isTrouble(e) ? 'font-semibold text-ember' : 'text-muted'}>{e.stage === 'review' ? verdictName(e.outcome) : e.outcome}</span></button></li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ol>
    </>
  );
}
