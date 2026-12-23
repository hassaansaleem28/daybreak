export type Verdict = 'BLOCKED' | 'INCOMPLETE' | 'HUMAN REVIEW' | 'READY FOR REVIEW';
export type Side = 'baseline' | 'candidate' | 'proposal';
export type Row = {
  id: string; service: 'orders' | 'importer'; quantity: number | 'missing';
  expected: boolean; baseline: boolean; candidate: boolean; proposal: boolean | null;
};
export type Item = {
  number: number; ref: string; head: string; base: string; mergeBase: string | null; tip: string | null; at: string;
  stale: boolean; regression: boolean; fixture: boolean; rows: Row[]; replay: string; versions: string[];
  original: Verdict; proposal: string; build: string; githubSonar: string; published: string | null; ci: string; gate: string;
  diff: string; workerSummary?: string; mode?: string; elapsedMs?: number;
  usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
};
export type ShiftEvent = {
  at: string; elapsedMs?: number; cycle: number; stage: string; outcome: string;
  pr?: number; input?: string; ref?: string; workerSummary?: string;
};
export type View = {
  id: string; repo: string; mode: 'live' | 'rehearsal' | 'fixture' | 'verification';
  status: 'running' | 'complete' | 'stopped' | 'failed' | 'snapshot';
  started: string; updated: string; elapsedMs: number; longestMs: number; gaps: number;
  tip: string | null; main: string; workerSummary: string; partial: boolean;
  items: Item[]; earlier: ShiftEvent[]; events: ShiftEvent[]; markdown: string;
};
export type Entry = { id: string; updated: string; mode: string; status: string };
