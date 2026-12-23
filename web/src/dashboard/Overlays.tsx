import { Search, X } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { stageName, workerText } from '../lib/shift';
import type { ShiftEvent, View } from '../lib/types';

/** Native dialog: focus trap, Escape and inert background come from the browser. */
function Dialog({ label, className, onClose, children }: { label: string; className: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-label={label} onClose={onClose} onClick={e => e.target === ref.current && ref.current?.close()} className={`text-ink backdrop:bg-[#08080c]/55 ${className}`}>{children}</dialog>;
}

export function EventDrawer({ event, view, onClose }: { event: ShiftEvent; view: View; onClose: () => void }) {
  const facts: [string, string | number | undefined][] = [['Time, UTC', event.at], ['Poll', view.status === 'snapshot' ? undefined : event.cycle], ['Pull request', event.pr && `#${event.pr}`], ['Revision', event.input], ['Evidence', event.ref], ['Run', view.id]];
  return (
    <Dialog label={stageName[event.stage]} onClose={onClose} className="m-0 ml-auto h-dvh max-h-none w-[min(440px,100vw)] max-w-none border-l border-line bg-panel p-7">
      <form method="dialog" className="flex justify-end"><button type="submit" aria-label="Close" className="grid size-10 place-items-center rounded-lg hover:bg-sunk"><X className="size-5" /></button></form>
      <h2 className="wide-sm text-[26px]">{stageName[event.stage]}</h2>
      <p className="mt-2 text-[16px] text-muted">{event.workerSummary ? workerText(event.workerSummary) : `Result: ${event.outcome.toLowerCase()}`}</p>
      <dl className="mt-7 space-y-4 text-[14px]">{facts.map(([k, v]) => v !== undefined && <div key={k}><dt className="text-muted">{k}</dt><dd className="mt-0.5"><code className="break-all">{v}</code></dd></div>)}</dl>
    </Dialog>
  );
}

export type Command = { name: string; hint?: string; run: () => void };
export function Palette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter(c => words.every(w => `${c.name} ${c.hint ?? ''}`.toLowerCase().includes(w))).slice(0, 9);
  }, [commands, query]);
  const choose = (c?: Command) => { if (c) { onClose(); c.run(); } };
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [active]);
  return (
    <Dialog label="Search and commands" onClose={onClose} className="mx-auto mt-[14vh] w-[min(600px,calc(100vw-32px))] rounded-[14px] border border-line bg-panel p-0 shadow-2xl">
      <label className="flex items-center gap-3 border-b border-line px-5">
        <Search className="size-5 text-muted" aria-hidden="true" />
        <input value={query} onChange={e => { setQuery(e.target.value); setActive(0); }} placeholder="Find a pull request, poll or action" role="combobox" aria-expanded="true" aria-controls="commands" aria-activedescendant={found[active] ? `command-${active}` : undefined}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(i + 1, found.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
            if (e.key === 'Enter') { e.preventDefault(); choose(found[active]); }
          }}
          className="h-14 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted" />
      </label>
      <ul id="commands" role="listbox" ref={list} className="max-h-[50vh] overflow-y-auto p-2">
        {found.map((c, i) => (
          <li key={c.name} id={`command-${i}`} role="option" aria-selected={i === active} onMouseMove={() => setActive(i)} onClick={() => choose(c)}
            className="flex cursor-pointer items-center justify-between gap-4 rounded-lg px-3 py-2.5 text-[15px] aria-selected:bg-open-soft"><span className="font-medium">{c.name}</span><span className="truncate text-[13px] text-muted">{c.hint}</span></li>
        ))}
        {!found.length && <li className="px-3 py-6 text-center text-muted">Nothing matches “{query}”</li>}
      </ul>
    </Dialog>
  );
}
