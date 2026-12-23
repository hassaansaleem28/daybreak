import { Pause, Play } from 'lucide-react';
import { useState } from 'react';
import { duration } from '../lib/format';
import { updates } from './parts';
import { recorded, type RecordedPoll } from './record';

const { polls, elapsedMs } = recorded;
const sky = ['#171a3d', '#2b2760', '#573a7c', '#9a4c81', '#dc6b6a', '#f39a62', '#f8c47c', '#f6dfae'];
const land = ['#0d0f28', '#17163d', '#30224f', '#552d58', '#7d3d55', '#8c5150', '#95684f', '#9b7f5c'];
const channel = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
function at(stops: string[], p: number) {
  const x = Math.min(p, 0.9999) * (stops.length - 1), i = Math.floor(x), t = x - i;
  return `rgb(${[0, 1, 2].map(c => Math.round(channel(stops[i], c) * (1 - t) + channel(stops[i + 1], c) * t)).join(' ')})`;
}
function result(p: RecordedPoll) {
  if (p.failed) return ['GitHub was down', 'Waited, then carried on'];
  const blocked = Object.keys(p.verdicts).filter(k => p.verdicts[k] === 'BLOCKED').map(k => updates[k]);
  const rest = Object.keys(p.verdicts).filter(k => p.verdicts[k] !== 'BLOCKED').map(k => updates[k]);
  return blocked.length ? [`${blocked.join(', ')} blocked`, `Also checked ${rest.join(', ')}`] : ['Needs more evidence', `Checked ${rest.join(', ')}`];
}

/** One window per poll. The sky brightens as the shift goes on, and the sun turns red when something was blocked. */
function Window({ poll, index }: { poll: RecordedPoll; index: number }) {
  const p = poll.at / elapsedMs;
  const blocked = Object.values(poll.verdicts).includes('BLOCKED');
  const [title, note] = result(poll);
  const y = 222 - p * 128;
  return (
    <li className="w-[196px] shrink-0 overflow-hidden rounded-[18px] border border-line bg-panel md:w-[218px]">
      <svg viewBox="0 0 200 250" className="block w-full" aria-hidden="true">
        <rect width="200" height="250" style={{ fill: at(sky, p) }} />
        {!poll.failed && [74, 54].map((r, i) => <circle key={r} cx="100" cy={y} r={r} fill={blocked ? '#ff6a45' : '#fff3cf'} opacity={0.12 + i * 0.12} />)}
        <circle cx="100" cy={y} r="35" fill={poll.failed ? '#8c8fb4' : blocked ? '#ef4a26' : '#fff3cf'} />
        {poll.failed && <g fill="#c9cbe3"><rect x="34" y="150" width="112" height="26" rx="13" /><rect x="66" y="130" width="62" height="34" rx="17" /><rect x="84" y="182" width="86" height="20" rx="10" opacity="0.6" /></g>}
        <path d={`M0 ${206 + (index % 3) * 5}C50 ${184 + (index % 4) * 6} 90 ${222 - (index % 3) * 6} 200 ${196 + (index % 5) * 4}V250H0Z`} style={{ fill: at(land, p) }} />
      </svg>
      <div className="px-4 py-3.5">
        <p className="flex items-center gap-2 text-[15px] font-semibold"><span className={`size-2 rounded-full ${poll.failed ? 'bg-amber' : blocked ? 'bg-ember' : 'bg-open'}`} />{title}</p>
        <p className="mt-1 min-h-[3em] text-[13px] text-muted">{note}</p>
        <p className="mt-2 text-[13px] text-muted tabular-nums">{index ? `${duration(Math.floor(poll.at / 60000) * 60000)} in` : 'Shift starts'}</p>
      </div>
    </li>
  );
}

export function Reel() {
  const [still, setStill] = useState(false);
  return (
    <section aria-label="Every check in one shift" className="pt-24 md:pt-32">
      <div className="reel-box overflow-x-auto [mask-image:linear-gradient(90deg,transparent,#000_7%,#000_93%,transparent)] [scrollbar-width:none]" data-still={still || undefined}>
        <div className="reel flex w-max">
          {[0, 1].map(copy => <ul key={copy} aria-hidden={copy === 1} className="flex gap-3.5 pr-3.5">{polls.map((p, i) => <Window key={p.at} poll={p} index={i} />)}</ul>)}
        </div>
      </div>
      <div className="mt-6 flex items-center justify-center gap-3 px-5 text-[14px] text-muted">
        <button type="button" onClick={() => setStill(s => !s)} aria-label={still ? 'Play the reel' : 'Pause the reel'} className="grid size-9 shrink-0 place-items-center rounded-full border border-line hover:text-ink">{still ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}</button>
        <p>All 29 checks from one real shift. A red sun means an update was blocked.</p>
      </div>
    </section>
  );
}
