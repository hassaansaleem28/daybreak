import { Ban, Check, CircleDashed, Eye, Import, Layers, type LucideIcon, Package, RefreshCw, ShoppingCart } from 'lucide-react';
import { createDrawable, createTimeline, stagger } from 'animejs';
import { type ReactNode, useEffect, useRef } from 'react';
import { serviceName, verdictName } from '../lib/shift';
import type { Item } from '../lib/types';

const looks: Record<string, [LucideIcon, string]> = {
  BLOCKED: [Ban, 'bg-ember-soft text-ember'],
  INCOMPLETE: [CircleDashed, 'bg-open-soft text-open-ink'],
  'HUMAN REVIEW': [Eye, 'bg-amber-soft text-ink'],
  'READY FOR REVIEW': [Check, 'bg-pass-soft text-pass'],
  changed: [RefreshCw, 'bg-amber-soft text-ink'],
};
export function VerdictBadge({ verdict }: { verdict: string }) {
  const [Icon, look] = looks[verdict] ?? looks.INCOMPLETE;
  return <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full py-1 pr-3 pl-2 text-[13px] font-semibold whitespace-nowrap ${look}`}><Icon className="size-3.5" strokeWidth={2.4} aria-hidden="true" />{verdictName(verdict)}</span>;
}
export function Panel({ title, note, action, children, className = '' }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel min-w-0 p-5 md:p-6 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h2 className="wide-sm text-[18px]">{title}</h2>{note && <p className="mt-1 max-w-[68ch] text-[14px] text-muted">{note}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}
export const button = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-[14px] font-semibold whitespace-nowrap';
export const primary = `${button} bg-action text-action-ink hover:brightness-110`;
export const quiet = `${button} border border-line bg-panel hover:bg-sunk`;

export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-sunk p-1 text-[14px] font-medium ring-1 ring-line ring-inset">
      {options.map(([id, name]) => (
        <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}
          className="min-h-8 rounded-md px-3 text-muted aria-pressed:bg-panel aria-pressed:text-ink aria-pressed:shadow-[0_0_0_1px_var(--line)]">{name}</button>
      ))}
    </div>
  );
}

function Node({ icon: Icon, name, detail, bad }: { icon: LucideIcon; name: string; detail?: string; bad?: boolean }) {
  return (
    <div data-node className={`relative flex items-center gap-3 rounded-[10px] border px-3.5 py-3 ${bad ? 'border-ember bg-ember-soft' : 'border-line bg-sunk'}`}>
      <Icon className={`size-5 shrink-0 ${bad ? 'text-ember' : 'text-muted'}`} aria-hidden="true" />
      <span className="min-w-0 text-[15px] leading-tight font-semibold">{name}{detail && <small className={`mt-0.5 block text-[13px] font-normal ${bad ? 'text-ink' : 'text-muted'}`}>{detail}</small>}</span>
    </div>
  );
}
/** Follows one package to the services it reaches. The lines draw once, in dependency order. */
export function ImpactFlow({ item }: { item: Item }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!root.current || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lines = createDrawable(root.current.querySelectorAll('path'));
    const nodes = root.current.querySelectorAll('[data-node]');
    const timeline = createTimeline({ defaults: { ease: 'outQuart' } })
      .add(nodes, { opacity: [0, 1], duration: 350, delay: stagger(170) }, 0)
      .add(lines, { draw: ['0 0', '0 1'], duration: 520, delay: stagger(170) }, 140);
    return () => { timeline.revert(); };
  }, [item.ref]);
  if (!item.rows.length) return <p className="mt-4 text-[15px] text-muted">No dependency path was measured for this upgrade.</p>;
  const outcome = (service: 'orders' | 'importer') => {
    const n = item.rows.filter(r => r.service === service && r.baseline !== r.candidate).length;
    if (service === 'importer' && item.regression) return ['Accepts a missing quantity', true] as const;
    return n ? [`${n} results changed`, true] as const : ['No change in the sample', false] as const;
  };
  const line = (d: string, bad = false) => <path d={d} fill="none" stroke={bad ? 'var(--ember)' : 'var(--open)'} strokeWidth="2" vectorEffect="non-scaling-stroke" />;
  return (
    <div ref={root} className="mt-5 grid items-center md:grid-cols-[minmax(0,.8fr)_36px_minmax(0,1fr)_44px_minmax(0,1.25fr)]">
      <Node icon={Package} name="Zod" detail={item.versions.join(' to ') || 'Version unknown'} />
      <svg viewBox="0 0 10 10" preserveAspectRatio="none" className="mx-auto h-5 w-9 max-md:rotate-90 md:mx-0" aria-hidden="true">{line('M0 5H10')}</svg>
      <Node icon={Layers} name="Shared validation" />
      <div className="relative hidden self-stretch md:block"><svg viewBox="0 0 10 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
        {line('M0 50C6 50 4 24 10 24', outcome('orders')[1])}{line('M0 50C6 50 4 76 10 76', outcome('importer')[1])}
      </svg></div>
      <div className="grid gap-3 max-md:mt-5">
        <Node icon={ShoppingCart} name={serviceName.orders} detail={outcome('orders')[0]} bad={outcome('orders')[1]} />
        <Node icon={Import} name={serviceName.importer} detail={outcome('importer')[0]} bad={outcome('importer')[1]} />
      </div>
    </div>
  );
}
