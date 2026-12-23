import { animate, type JSAnimation } from 'animejs';
import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { duration } from '../lib/format';
import { Lead, Say, updates, wrap } from './parts';
import { recorded, type RecordedPoll } from './record';

const { polls, elapsedMs, investigations } = recorded;
const longest = Math.max(...polls.map(p => p.work));
const names = (p: RecordedPoll, verdict: string) => new Intl.ListFormat('en-GB').format(Object.keys(p.verdicts).filter(k => p.verdicts[k] === verdict).map(k => updates[k]));
function describe(p: RecordedPoll, next?: RecordedPoll) {
  if (p.failed) return `GitHub could not be reached.${next ? ` Daybreak waited and picked up again ${Math.round((next.at - p.at) / 60000)} minutes later.` : ''}`;
  const blocked = names(p, 'BLOCKED'), open = names(p, 'INCOMPLETE'), moved = names(p, 'changed');
  return [blocked && `${blocked} blocked.`, open && `More evidence needed on ${open}.`, moved && `${moved} changed mid-review, so nothing was concluded.`].filter(Boolean).join(' ');
}

export function Shift() {
  const box = useRef<HTMLDivElement>(null);
  const run = useRef<JSAnimation | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const pause = () => { run.current?.pause(); setPlaying(false); };
  const play = (from: number) => {
    run.current?.pause();
    const state = { t: from };
    setPlaying(true);
    run.current = animate(state, { t: elapsedMs, duration: 11000 * (1 - from / elapsedMs), ease: 'inOutSine', onUpdate: () => setTime(state.t), onComplete: () => setPlaying(false) });
  };
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setTime(elapsedMs); return; }
    const seen = new IntersectionObserver(([e]) => { if (e.isIntersecting) { seen.disconnect(); play(0); } }, { threshold: 0.6 });
    seen.observe(box.current!);
    return () => { seen.disconnect(); run.current?.pause(); };
  }, []);
  const index = Math.max(0, polls.findLastIndex(p => p.at <= time));
  const poll = polls[index];

  return (
    <section id="shift" className={`${wrap} scroll-mt-10 pt-28 md:pt-40`}>
      <Say first="Six hours on its own." then="Not one gap." />
      <Lead>This is a real shift with nobody at the keyboard. Press play, or drag to any moment.</Lead>
      <div ref={box} className="panel mt-12 !rounded-[22px] p-5 md:p-10">
        <div className="flex flex-col items-center text-center">
          <p className="wide text-[clamp(60px,10vw,124px)] tabular-nums">{time < 60000 ? '0m' : duration(Math.floor(time / 60000) * 60000)}</p>
          <p className="mt-3 min-h-[3.2em] max-w-[52ch] text-[16px] text-muted md:text-[18px]">{describe(poll, polls[index + 1])}</p>
        </div>
        <div className="relative mt-6 h-[130px] md:h-[170px]">
          {polls.map((p, i) => {
            const blocked = Object.values(p.verdicts).includes('BLOCKED');
            return <span key={p.at} aria-hidden="true" className="absolute bottom-3 w-[2.1%] rounded-t-[4px] transition-colors duration-200"
              style={{ left: `${(p.at / elapsedMs) * 97.9}%`, height: `${12 + (p.work / longest) * 78}%`, opacity: i === index || p.at > time ? 1 : 0.82,
                backgroundColor: p.at > time ? 'var(--idle)' : p.failed ? 'var(--amber)' : blocked ? 'var(--ember)' : 'var(--open)' }} />;
          })}
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 rounded bg-idle" />
          <span aria-hidden="true" className="absolute bottom-0 left-0 h-1 rounded bg-sun" style={{ width: `${(time / elapsedMs) * 100}%` }} />
          <span aria-hidden="true" className="absolute -bottom-1.5 size-4 -translate-x-1/2 rounded-full bg-sun ring-4 ring-panel" style={{ left: `${(time / elapsedMs) * 100}%` }} />
          <input type="range" min={0} max={elapsedMs} step={60000} value={time} aria-label="Position in the recorded shift" aria-valuetext={`${duration(time)}. ${describe(poll, polls[index + 1])}`}
            onChange={e => { pause(); setTime(Number(e.target.value)); }} className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0 focus-visible:opacity-20" />
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-[14px] text-muted">
          <button type="button" onClick={() => (playing ? pause() : play(time >= elapsedMs ? 0 : time))} className="key key-quiet">{playing ? <Pause className="size-4" fill="currentColor" strokeWidth={0} /> : <Play className="size-4" fill="currentColor" strokeWidth={0} />}{playing ? 'Pause' : 'Play the shift'}</button>
          {[['var(--ember)', 'Blocked an update'], ['var(--open)', 'Needs more evidence'], ['var(--amber)', 'GitHub was down']].map(([c, t]) => <span key={t} className="flex items-center gap-2"><i className="size-2.5 rounded-[3px]" style={{ backgroundColor: c }} />{t}</span>)}
          <span className="md:ml-auto">Taller bars took longer</span>
        </div>
      </div>
      <dl className="mt-4 grid gap-4 sm:grid-cols-3">
        {[[String(investigations), 'reviews finished'], [String(polls.length), 'times it checked in'], ['1', 'outage it recovered from by itself']].map(([n, t]) => (
          <div key={t} className="flex flex-col-reverse items-center rounded-[18px] border border-line py-7 text-center"><dt className="mt-1 text-[15px] text-muted">{t}</dt><dd className="wide-sm text-[34px]">{n}</dd></div>
        ))}
      </dl>
      <p className="mt-5 text-center text-[13px] text-muted">Recorded on Daybreak’s own project, 23 December 2026.</p>
    </section>
  );
}
