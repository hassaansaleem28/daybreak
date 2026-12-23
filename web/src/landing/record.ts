import type { Row } from '../lib/types';
import data from './recorded.json';

export type RecordedPoll = { at: number; work: number; failed: boolean; verdicts: Record<string, string> };
export const recorded = data as unknown as {
  started: string; elapsedMs: number; gaps: number; investigations: number; polls: RecordedPoll[];
  trace: { at: string; stage: string; outcome: string }[];
  upgrade: { number: number; versions: [string, string]; rows: Row[]; diff: string; generationMs: number; tokens: number };
};
