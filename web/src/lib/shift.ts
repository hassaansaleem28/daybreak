import { changed, key, label, matches, score, select, unique, worker } from '../../../dashboard/selection.js';
import type { Item, Row, ShiftEvent, Side, View } from './types';

// The tested selection rules stay in dashboard/selection.js. This file only adds types and derived counts.
export const itemKey = key as (p: Item) => string;
export const itemLabel = label as (p: Item) => string;
export const uniqueItems = unique as (items: Item[]) => Item[];
export const matchesItem = matches as (p: Item, status: string, query: string) => boolean;
export const passed = score as (rows: Row[], side: Side) => number | null;
export const isChanged = changed as (r: Row) => boolean;
export const pick = select as (options: Item[], wanted?: string) => Item | undefined;
export const workerText = worker as (text: string) => string;

export const isReview = (p: Item) => p.ref.startsWith('gh-');
export const scopeName = (p: Item) => (isReview(p) ? 'Review' : 'Verification');
export const serviceName = { orders: 'Checkout', importer: 'Batch importer' } as const;

export const stageName: Record<string, string> = {
  shift: 'Shift runner', discovery: 'Find open updates', main: 'Check main', selection: 'Pick pull request',
  impact: 'Trace impact', contracts: 'Replay contracts', checks: 'Refresh checks', review: 'Review', handoff: 'Hand off evidence',
  verification: 'Verify repair', idle: 'Wait', clock: 'Clock check', cerebras: 'Cerebras repair', groq: 'Groq repair',
};
const trouble = ['failed', 'unavailable', 'rejected', 'payment required', 'quota', 'timeout', 'denied', 'uncertain', 'changed', 'gap', 'missing consent'];
export const isTrouble = (e: ShiftEvent) => trouble.includes(e.outcome);

export type Poll = {
  cycle: number; at: string; start: number; workMs: number; failed: boolean; events: ShiftEvent[];
  verdicts: Map<number, string>;
};
export function polls(view: View): Poll[] {
  const byCycle = new Map<number, Poll>();
  const origin = Date.parse(view.started);
  for (const e of view.events) {
    if (!e.cycle) continue;
    let poll = byCycle.get(e.cycle);
    if (!poll) {
      poll = { cycle: e.cycle, at: e.at, start: Date.parse(e.at) - origin, workMs: 0, failed: false, events: [], verdicts: new Map() };
      byCycle.set(e.cycle, poll);
    }
    poll.events.push(e);
    if (e.stage === 'review' && e.pr) poll.verdicts.set(e.pr, e.outcome);
    if (e.stage === 'discovery' && e.outcome === 'failed') poll.failed = true;
    if (e.stage !== 'idle' && e.stage !== 'shift') poll.workMs = Date.parse(e.at) - Date.parse(poll.at);
  }
  return [...byCycle.values()].sort((a, b) => a.cycle - b.cycle);
}

/** Where every investigation went: pull request, then contract replay, then verdict. */
export function flow(all: Poll[]) {
  const links = new Map<string, number>();
  let total = 0;
  const add = (a: string, b: string) => links.set(`${a}|${b}`, (links.get(`${a}|${b}`) ?? 0) + 1);
  for (const poll of all) for (const [pr, verdict] of poll.verdicts) {
    const replay = poll.events.find(e => e.stage === 'contracts' && e.pr === pr)?.outcome;
    const measured = replay === 'reused' || replay === 'measured';
    const middle = measured ? 'Contracts replayed' : 'Review only';
    add(`PR #${pr}`, middle);
    add(middle, verdictName(verdict));
    total++;
  }
  const pairs = [...links].map(([pair, value]) => [...pair.split('|'), value] as [string, string, number]);
  const names = [...new Set(pairs.flatMap(([a, b]) => [a, b]))].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return { total, nodes: names.map(name => ({ name })), links: pairs.map(([a, b, value]) => ({ source: names.indexOf(a), target: names.indexOf(b), value })) };
}

export function verdictName(verdict: string) {
  return ({ BLOCKED: 'Blocked', INCOMPLETE: 'Needs evidence', 'HUMAN REVIEW': 'Your review', 'READY FOR REVIEW': 'Ready for review',
    changed: 'Revision moved', failed: 'Failed' } as Record<string, string>)[verdict] ?? verdict;
}
export function reason(p: Item) {
  if (p.stale) return 'The revision moved after this review. Refresh before acting.';
  if (p.regression) return 'The batch importer now accepts a row with no quantity.';
  if (!p.rows.length) return p.replay === 'completed' ? 'No comparable contract cases.' : `Contract replay ${p.replay} for this kind of upgrade.`;
  const n = p.rows.filter(isChanged).length;
  return n ? `${n} contract results changed.` : 'No contract result changed in the sampled cases.';
}
