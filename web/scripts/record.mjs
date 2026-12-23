// Turns one saved shift view into the small, sanitised record the landing page replays.
//   curl -s http://127.0.0.1:4173/api/view/shift-<uuid> | node scripts/record.mjs > src/landing/recorded.json
import { readFileSync } from 'node:fs';

const view = JSON.parse(readFileSync(0, 'utf8'));
if (view.mode !== 'live' || view.status !== 'complete') throw Error('Record a completed live shift');
const start = Date.parse(view.started);
const polls = [];
for (const e of view.events.filter(e => e.cycle > 0)) {
  const poll = polls[e.cycle - 1] ??= { at: Date.parse(e.at) - start, work: 0, failed: false, verdicts: {} };
  if (e.stage === 'review') poll.verdicts[e.pr] = e.outcome;
  if (e.stage === 'discovery' && e.outcome === 'failed') poll.failed = true;
  if (!['idle', 'shift'].includes(e.stage)) poll.work = Date.parse(e.at) - start - poll.at;
}
const check = view.items.find(p => p.ref.startsWith('verify-'));
const last = view.events.findLast(e => e.stage === 'verification').cycle;
process.stdout.write(JSON.stringify({
  started: view.started, elapsedMs: view.elapsedMs, gaps: view.gaps,
  investigations: view.events.filter(e => e.stage === 'impact').length,
  polls,
  trace: view.events.filter(e => e.cycle === last && e.pr === check.number).map(({ at, stage, outcome }) => ({ at, stage, outcome })),
  upgrade: { number: check.number, versions: check.versions, rows: check.rows, diff: check.diff,
    generationMs: check.elapsedMs, tokens: check.usage?.total_tokens },
}, null, 1) + '\n');
