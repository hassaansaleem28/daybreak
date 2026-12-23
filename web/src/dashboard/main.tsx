import { ClipboardCopy, Download, ListTree, Search, Sunrise } from 'lucide-react';
import { StrictMode, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { clock, day } from '../lib/format';
import { Mark } from '../lib/Mark';
import { isReview, itemKey, itemLabel, pick, polls, uniqueItems, verdictName } from '../lib/shift';
import type { Entry, ShiftEvent, View } from '../lib/types';
import '../styles.css';
import { ThemeSwitch } from '../lib/ThemeSwitch';
import { Activity } from './Activity';
import { Brief } from './Brief';
import { type Command, EventDrawer, Palette } from './Overlays';
import { quiet } from './parts';
import { PullPage } from './PullPage';
import { type Page, useEvidence, useRoute } from './store';


const modeName: Record<string, string> = { live: 'Live shift', rehearsal: 'Rehearsal', fixture: 'Sample', verification: 'Verification' };
const entryName = (e: Entry) => `${modeName[e.mode] ?? e.mode}, ${day(e.updated).replace(/ \d{4}$/, '')} ${clock(e.updated)}`;
const dot: Record<string, string> = { BLOCKED: 'bg-ember', INCOMPLETE: 'bg-open', 'HUMAN REVIEW': 'bg-amber', 'READY FOR REVIEW': 'bg-pass' };
const problems = {
  index: ['The local evidence server did not answer', 'Start it with npm run dashboard, then try again.'],
  unknown: ['That run is not in the local list', 'Choose another run from the menu, or start the dashboard with its ID.'],
  read: ['This run could not be read', 'Its report may be incomplete. Choose another run or try again.'],
  refresh: ['Showing the last good copy', 'The latest refresh failed.'],
} as const;

function useCopy(view?: View) {
  const [state, setState] = useState('Copy brief');
  const copy = async () => {
    if (!view) return;
    try { await navigator.clipboard.writeText(view.markdown); setState('Copied'); } catch { setState('Use download instead'); }
    setTimeout(() => setState('Copy brief'), 2200);
  };
  return [state, copy] as const;
}

function App() {
  const [route, go] = useRoute();
  const { entries, view, problem, retry } = useEvidence(route.id, id => go({ id }, true));
  const [event, setEvent] = useState<ShiftEvent>();
  const [palette, setPalette] = useState(false);
  const [copyText, copy] = useCopy(view);
  const prs = useMemo(() => (view ? uniqueItems(view.items) : []), [view]);
  const selected = view && route.page === 'pr' ? pick(view.items, route.pr || undefined) : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(open => !open); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { document.querySelector<HTMLElement>('main h1')?.focus({ preventScroll: true }); }, [route.page, route.pr]);

  const switchTheme = () => document.querySelector<HTMLButtonElement>('[data-theme-switch]')?.click();
  const download = view && `/export/${view.id}`;
  const commands: Command[] = useMemo(() => !view ? [] : [
    { name: 'Morning brief', run: () => go({ page: 'brief' }) },
    ...view.items.map(p => ({ name: `${itemLabel(p)}${isReview(p) ? '' : ', verified repair'}`, hint: `#${p.number} ${verdictName(p.original)}`, run: () => go({ page: 'pr', pr: itemKey(p) }) })),
    { name: 'Shift activity', run: () => go({ page: 'activity', poll: '' }) },
    { name: 'Copy brief', hint: 'Markdown', run: () => void copy() },
    { name: 'Switch between day and night', run: switchTheme },
    ...(view.status === 'snapshot' ? [] : polls(view).map(p => ({ name: `Poll ${p.cycle}`, hint: `${clock(p.at)}${p.failed ? ', GitHub unreachable' : ''}`, run: () => go({ page: 'activity', poll: String(p.cycle) }) }))),
    ...entries.map(e => ({ name: entryName(e), hint: e.id.slice(0, 15), run: () => go({ id: e.id, page: 'brief', pr: '', poll: '' }) })),
  ], [view, entries, go]);

  const link = (page: Page, name: string, Icon: typeof Sunrise) => (
    <button type="button" aria-current={route.page === page ? 'page' : undefined} onClick={() => go({ page, poll: '' })}
      className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-left text-[15px] font-medium whitespace-nowrap text-muted hover:text-ink aria-[current=page]:bg-open-soft aria-[current=page]:text-ink"><Icon className="size-4.5" aria-hidden="true" />{name}</button>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[268px_minmax(0,1fr)]">
      <aside className="border-line bg-panel max-lg:border-b lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto lg:border-r">
        <div className="flex items-center gap-3 px-5 pt-5 pb-4">
          <a href="/" className="flex items-center gap-2.5 text-[19px] font-semibold tracking-tight"><span className="grid size-9 place-items-center rounded-[10px] bg-[#15151d] dark:bg-[#262630]"><Mark className="h-5" /></span>Daybreak</a>
          <span className="ml-auto" ><ThemeSwitch className="border-line bg-panel dark:border-line dark:bg-panel" /></span>
        </div>
        <div className="px-4 pb-3">
          <label className="block"><span className="sr-only">Run</span>
            <select value={view || problem === 'read' ? route.id : ''} onChange={e => go({ id: e.target.value, page: 'brief', pr: '', poll: '' })} className="h-10 w-full rounded-lg border border-line bg-sunk px-2.5 text-[14px] font-medium">
              {!view && problem !== 'read' && <option value="">Choose a run</option>}
              {entries.map(e => <option key={e.id} value={e.id}>{entryName(e)}</option>)}
            </select></label>
          <button type="button" onClick={() => setPalette(true)} disabled={!view} className="mt-2 flex h-10 w-full items-center gap-2.5 rounded-lg border border-line px-2.5 text-[14px] text-muted hover:text-ink"><Search className="size-4" aria-hidden="true" />Search<kbd className="ml-auto font-sans text-[12px]">Ctrl K</kbd></button>
        </div>
        <nav aria-label="Dashboard" className="flex gap-1 overflow-x-auto px-4 pb-3 lg:flex-col lg:overflow-visible">
          {link('brief', 'Morning brief', Sunrise)}{link('activity', 'Shift activity', ListTree)}
          {prs.length > 0 && <p className="mt-5 mb-1 hidden px-3 text-[14px] text-muted lg:block">Pull requests</p>}
          {prs.map(p => (
            <button key={p.number} type="button" aria-current={route.page === 'pr' && selected?.number === p.number ? 'page' : undefined} onClick={() => go({ page: 'pr', pr: itemKey(p) })}
              className="flex min-h-10 items-center gap-3 rounded-lg px-3 py-1.5 text-left hover:bg-sunk aria-[current=page]:bg-open-soft">
              <span className={`size-2.5 shrink-0 rounded-full ${dot[p.original]}`} aria-hidden="true" />
              <span className="min-w-0 text-[15px] leading-tight font-medium whitespace-nowrap">{p.versions.length ? `Zod ${p.versions[1]}` : itemLabel(p)}<small className="mt-0.5 hidden text-[13px] font-normal text-muted lg:block">{p.versions.length ? `#${p.number}, ` : ''}{verdictName(p.original).toLowerCase()}</small></span>
            </button>
          ))}
        </nav>
        {view && <div className="mt-auto hidden gap-2 border-t border-line p-4 lg:grid">
          <p className="px-1 pb-1 text-[13px] leading-snug text-muted">{view.repo}<br />{view.mode === 'live' ? 'Read-only access to GitHub' : view.mode === 'verification' ? 'Saved verification' : 'Sample data'}</p>
          <button type="button" className={quiet} onClick={copy}><ClipboardCopy className="size-4" aria-hidden="true" />{copyText}</button>
          <a className={quiet} href={download} download><Download className="size-4" aria-hidden="true" />Download brief</a>
        </div>}
      </aside>
      <main className="mx-auto w-full max-w-[1240px] min-w-0 px-4 py-8 md:px-9 md:py-10">
        {(view?.mode === 'fixture' || view?.mode === 'rehearsal') && <p className="mb-6 rounded-[10px] bg-amber-soft px-4 py-3 text-[15px]"><b className="font-semibold">Sample data.</b> This is not a live review, and no AI was used.</p>}
        {selected?.stale && <p role="status" className="mb-6 rounded-[10px] bg-amber-soft px-4 py-3 text-[15px]"><b className="font-semibold">Out of date.</b> The revision moved, so do not act on these results.</p>}
        {problem && <div role="alert" className="mb-6 flex flex-wrap items-center gap-4 rounded-[10px] bg-ember-soft px-4 py-3"><p className="flex-1 basis-60 text-[15px]"><b className="font-semibold">{problems[problem][0]}.</b> {problems[problem][1]}</p><button type="button" className={quiet} onClick={retry}>Try again</button></div>}
        {!view && !problem && <p role="status" className="text-[16px] text-muted">Reading local evidence…</p>}
        {view && route.page === 'brief' && <Brief key={view.id} view={view} go={go} />}
        {view && route.page === 'pr' && <PullPage key={`${view.id}-${selected?.number}`} view={view} item={selected} go={go} onEvent={setEvent} />}
        {view && route.page === 'activity' && <Activity view={view} open={route.poll} onOpen={poll => go({ poll }, true)} onEvent={setEvent} />}
      </main>
      {event && view && <EventDrawer event={event} view={view} onClose={() => setEvent(undefined)} />}
      {palette && <Palette commands={commands} onClose={() => setPalette(false)} />}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
