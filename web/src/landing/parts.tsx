import type { ReactNode } from 'react';

export const repo = 'https://github.com/hassaansaleem28/daybreak';
export const wrap = 'mx-auto max-w-[1160px] px-5 md:px-8';
/** The four real pull requests in the recorded shift, by what they update. */
export const updates: Record<string, string> = { 1: 'Node types', 2: 'Zod', 3: 'TypeScript', 4: 'Semver types' };

/** A statement and its answer. The answer is quieter. */
export function Say({ first, then, as: Tag = 'h2', className = '' }: { first: string; then: string; as?: 'h1' | 'h2'; className?: string }) {
  return (
    <Tag className={`wide text-center ${Tag === 'h1' ? 'text-[clamp(38px,5.6vw,74px)]' : 'text-[clamp(33px,4.7vw,60px)]'} ${className}`}>
      <span className="block text-balance">{first}</span> <span className="block text-balance text-faint">{then}</span>
    </Tag>
  );
}
export const Lead = ({ children }: { children: ReactNode }) => <p className="mx-auto mt-6 max-w-[56ch] text-center text-[17px] leading-relaxed text-muted text-balance md:text-[18px]">{children}</p>;

// Flat rings around the sun, inside out. Each fades towards the page, so both themes work.
const rings: [string, number][] = [['#ffb02e', 88], ['#ff9440', 74], ['#f9744f', 60], ['#e65a66', 46], ['#c24b80', 35], ['#8f479a', 26], ['#6448a5', 18], ['#4b4aa8', 11], ['#4b4aa8', 5]];
export function Sun({ className }: { className?: string }) {
  return (
    <svg viewBox="-400 -400 800 800" className={className} aria-hidden="true">
      {rings.map(([hue, share], i) => ({ hue, share, r: 128 + i * 33 })).reverse().map(({ hue, share, r }) => <circle key={r} r={r} style={{ fill: `color-mix(in oklab, ${hue} ${share}%, var(--page))` }} />)}
      <circle r="92" fill="#fff0c4" />
    </svg>
  );
}
