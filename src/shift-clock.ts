const initialClock = Object.freeze({elapsedMs:0,longestMs:0,gaps:0});
// A gap invalidates the whole sample. Never bridge two processes or credit suspend time.
export function shiftClock(previous:Readonly<{elapsedMs:number;longestMs:number;gaps:number}> = initialClock, wall = Date.now(), mono = performance.now()) {
  let elapsed = previous.elapsedMs, longest = previous.longestMs, gaps = previous.gaps, streak = 0;
  return (now = Date.now(), tick = performance.now()) => {
    const delta = tick - mono;
    const gap = delta < 0 || delta > 60_000 || now < wall || Math.abs(now - wall - delta) > 2000;
    wall = now;
    mono = tick;
    if (gap) { gaps++; streak = 0; }
    else {
      elapsed += delta;
      streak += delta;
      longest = Math.max(longest,streak);
    }
    return {gap, elapsedMs:Math.floor(elapsed), longestMs:Math.floor(longest), gaps};
  };
}
