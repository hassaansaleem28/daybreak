import { useCallback, useEffect, useRef, useState } from 'react';
import type { Entry, View } from '../lib/types';

export type Page = 'brief' | 'pr' | 'activity';
export type Route = { id: string; page: Page; pr: string; poll: string };
const idPattern = /^(shift|verify)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function readRoute(): Route {
  const hash = new URLSearchParams(location.hash.slice(1));
  const page = hash.get('page');
  return { id: hash.get('id') ?? '', page: page === 'pr' || page === 'activity' ? page : 'brief', pr: hash.get('pr') ?? '', poll: hash.get('poll') ?? '' };
}
/** The URL fragment holds the selection, so refresh, back and shared local links all work. */
export function useRoute() {
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const sync = () => setRoute(readRoute());
    addEventListener('popstate', sync);
    return () => removeEventListener('popstate', sync);
  }, []);
  const go = useCallback((next: Partial<Route>, replace = false) => {
    const merged = { ...readRoute(), ...next };
    const hash = new URLSearchParams(Object.entries(merged).filter(([, v]) => v));
    history[replace ? 'replaceState' : 'pushState'](null, '', `#${hash}`);
    setRoute(merged);
    if (!replace) scrollTo(0, 0);
  }, []);
  return [route, go] as const;
}

async function read<T>(path: '/api/index' | `/api/view/${string}`): Promise<T> {
  const res = await fetch(new URL(path, location.origin), { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw Error('Unavailable');
  return res.json() as Promise<T>;
}

export type Loaded = { entries: Entry[]; view?: View; problem?: 'index' | 'unknown' | 'read' | 'refresh'; retry: () => void };
export function useEvidence(id: string, choose: (id: string) => void): Loaded {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [view, setView] = useState<View>();
  const [problem, setProblem] = useState<Loaded['problem']>();
  const [attempt, setAttempt] = useState(0);
  const current = useRef<View>(undefined);
  current.current = view;

  useEffect(() => {
    let live = true;
    read<{ selected: string; entries: Entry[] }>('/api/index').then(index => {
      if (!live) return;
      setEntries(index.entries.filter(e => idPattern.test(e.id)));
      if (!id) choose(index.selected);
    }, () => live && setProblem('index'));
    return () => { live = false; };
  }, [attempt]);

  // Only an id the server listed is ever requested, never the text in the address bar.
  const listed = entries.find(e => e.id === id)?.id;
  useEffect(() => {
    if (!id || !entries.length) return;
    if (!listed) { setView(undefined); setProblem('unknown'); return; }
    let live = true;
    setProblem(undefined);
    if (current.current?.id !== id) setView(undefined);
    const load = (refresh: boolean) => read<View>(`/api/view/${encodeURIComponent(listed)}`).then(next => {
      if (!live) return;
      if (next.id !== listed) throw Error('Unexpected run');
      setProblem(undefined);
      setView(old => (old?.id === next.id && old.updated === next.updated && old.status === next.status ? old : next));
    }).catch(() => { if (live) setProblem(refresh ? 'refresh' : 'read'); });
    void load(false);
    // Only a running shift changes, so only a running shift is read again.
    const timer = setInterval(() => {
      if (current.current?.status === 'running' && !document.hidden) void load(true);
    }, 15000);
    return () => { live = false; clearInterval(timer); };
  }, [id, listed, entries.length, attempt]);

  return { entries, view, problem, retry: () => { setProblem(undefined); setAttempt(n => n + 1); } };
}
