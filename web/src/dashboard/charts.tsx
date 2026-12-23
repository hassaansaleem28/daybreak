import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clock, duration } from '../lib/format';
import { flow, type Poll, verdictName } from '../lib/shift';
import { Bar } from '../vendor/bklit/charts/bar';
import { BarChart } from '../vendor/bklit/charts/bar-chart';
import { BarXAxis } from '../vendor/bklit/charts/bar-x-axis';
import { Grid } from '../vendor/bklit/charts/grid';
import { HeatmapCells } from '../vendor/bklit/charts/heatmap/heatmap-cells';
import { HeatmapChart } from '../vendor/bklit/charts/heatmap/heatmap-chart';
import { HeatmapInteractionBoundary, HeatmapInteractionProvider, useHeatmap, useHeatmapInteraction } from '../vendor/bklit/charts/heatmap/heatmap-context';
import { SankeyChart } from '../vendor/bklit/charts/sankey/sankey-chart';
import { SankeyLink } from '../vendor/bklit/charts/sankey/sankey-link';
import { SankeyNode } from '../vendor/bklit/charts/sankey/sankey-node';
import { SankeyTooltip } from '../vendor/bklit/charts/sankey/sankey-tooltip';
import { ChartTooltip } from '../vendor/bklit/charts/tooltip/chart-tooltip';

// bklit colours heatmap cells by level 0 to 4. Here each level is a verdict, not an amount.
const levels = ['Not in this poll', 'Needs evidence', 'Revision moved or failed', 'Ready or your review', 'Blocked'];
const colours = ['var(--idle)', 'var(--open)', 'var(--amber)', 'var(--pass)', 'var(--ember)'] as const;
const levelOf = (verdict?: string) => (!verdict ? 0 : verdict === 'BLOCKED' ? 4 : verdict === 'INCOMPLETE' ? 1 : verdict === 'HUMAN REVIEW' || verdict === 'READY FOR REVIEW' ? 3 : 2);

function GridLabels({ polls, prs, onOpen }: { polls: Poll[]; prs: number[]; onOpen: (cycle: number) => void }) {
  const { containerRef, margin, binHeight, binWidth, gap, xScale, yScale } = useHeatmap();
  const { tooltipData } = useHeatmapInteraction();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!ready || !containerRef.current) return null;
  const every = Math.max(1, Math.ceil(64 / Math.max(binWidth, 1)));
  const poll = tooltipData && polls[tooltipData.column];
  const pr = tooltipData && prs[tooltipData.row];
  const verdict = poll && pr ? poll.verdicts.get(pr) : undefined;
  return createPortal(<>
    {prs.map((n, row) => <span key={n} className="pointer-events-none absolute left-0 -translate-y-1/2 text-[13px] text-muted" style={{ top: margin.top + yScale(row) + (binHeight - gap) / 2 }}>#{n}</span>)}
    {polls.map((p, i) => i % every === 0 && (
      <span key={p.cycle} className="pointer-events-none absolute text-[12px] whitespace-nowrap text-muted tabular-nums" style={{ left: margin.left + xScale(i), top: margin.top + yScale(prs.length) + 6 }}>{clock(p.at)}</span>
    ))}
    {/* The cells answer to a mouse. These answer to the keyboard, one per poll. */}
    {polls.map((p, i) => <button key={p.cycle} type="button" onClick={() => onOpen(p.cycle)} aria-label={`Open poll ${p.cycle}, ${clock(p.at)}`} className="pointer-events-none absolute"
      style={{ left: margin.left + xScale(i), top: margin.top, width: binWidth - gap, height: yScale(prs.length) - gap }} />)}
    {poll && pr && (
      <div className="pointer-events-none absolute z-10 w-max max-w-60 -translate-x-1/2 -translate-y-full rounded-lg bg-chart-tooltip-background px-3 py-2 text-[13px] leading-snug text-white shadow-lg"
        style={{ left: Math.min(Math.max(margin.left + xScale(tooltipData.column) + binWidth / 2, 90), containerRef.current.clientWidth - 90), top: margin.top + yScale(tooltipData.row) - 6 }}>
        <b className="block font-semibold">{poll.failed ? 'GitHub could not be reached' : verdict ? `#${pr} ${verdictName(verdict).toLowerCase()}` : `#${pr} was not in this poll`}</b>
        <span className="text-chart-tooltip-muted">Poll {poll.cycle} at {clock(poll.at)}</span>
      </div>
    )}
  </>, containerRef.current);
}
function Clicks({ polls, onOpen, children }: { polls: Poll[]; onOpen: (cycle: number) => void; children: React.ReactNode }) {
  const { hoveredCell } = useHeatmapInteraction();
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = grid.current;
    const open = () => { if (hoveredCell) onOpen(polls[hoveredCell.column].cycle); };
    el?.addEventListener('click', open);
    return () => el?.removeEventListener('click', open);
  }, [hoveredCell, polls, onOpen]);
  return <div ref={grid} className={hoveredCell ? 'cursor-pointer' : ''}>{children}</div>;
}
export function ShiftGrid({ polls, onOpen }: { polls: Poll[]; onOpen: (cycle: number) => void }) {
  const prs = useMemo(() => [...new Set(polls.flatMap(p => [...p.verdicts.keys()]))].sort((a, b) => a - b), [polls]);
  const data = useMemo(() => polls.map((poll, column) => ({
    bin: column,
    bins: prs.map((pr, row) => ({ bin: row, count: poll.failed ? 2 : levelOf(poll.verdicts.get(pr)), date: new Date(poll.at) })),
  })), [polls, prs]);
  const used = new Set(data.flatMap(c => c.bins.map(b => b.count)));
  if (!prs.length) return <p className="mt-4 text-muted">No pull request was reviewed in this shift yet.</p>;
  return (
    <HeatmapInteractionProvider>
      <HeatmapInteractionBoundary>
        <div className="mt-5 overflow-x-auto pb-1">
          <div className={polls.length > 15 ? 'min-w-[640px]' : ''}>
            <Clicks polls={polls} onOpen={onOpen}>
              <HeatmapChart data={data} layout="fluid" gap={3} binSize={polls.length > 15 ? 0 : 36} margin={{ top: 4, right: 0, bottom: 28, left: 34 }} levelColors={colours}>
                <HeatmapCells hideGhostCells={false} cornerRadius={5} inactiveOpacity={0.45} />
                <GridLabels polls={polls} prs={prs} onOpen={onOpen} />
              </HeatmapChart>
            </Clicks>
          </div>
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-muted">
          {[4, 1, 2, 3, 0].filter(l => used.has(l)).map(l => <li key={l} className="flex items-center gap-2"><span className="size-3 rounded-[4px]" style={{ backgroundColor: colours[l] }} />{levels[l]}</li>)}
        </ul>
      </HeatmapInteractionBoundary>
    </HeatmapInteractionProvider>
  );
}

export function WorkBars({ polls }: { polls: Poll[] }) {
  const data = useMemo(() => polls.map(p => ({ poll: String(p.cycle), seconds: Math.round(p.workMs / 1000), at: p.at, failed: p.failed, fill: p.failed ? 'var(--amber)' : 'var(--action)' })), [polls]);
  return (
    <div className="mt-4">
      <BarChart data={data} xDataKey="poll" aspectRatio="2.3 / 1" barGap={0.28} margin={{ top: 8, right: 4, bottom: 30, left: 4 }}>
        <Grid horizontal />
        <Bar dataKey="seconds" colorKey="fill" lineCap={3} />
        <BarXAxis maxLabels={10} />
        <ChartTooltip showDatePill={false} showDots={false} content={({ point }) => (
          <div className="px-3 py-2 text-[13px] leading-snug text-white">
            <b className="block font-semibold">{duration(Number(point.seconds) * 1000)} at work</b>
            <span className="text-chart-tooltip-muted">Poll {String(point.poll)} at {clock(String(point.at))}{point.failed ? ', GitHub unreachable' : ''}</span>
          </div>
        )} />
      </BarChart>
    </div>
  );
}

const nodeColour = (name: string) => ({ Blocked: 'var(--ember)', 'Needs evidence': 'var(--open)', 'Revision moved': 'var(--amber)', 'Contracts replayed': 'var(--action)' } as Record<string, string>)[name] ?? 'var(--muted)';
export function OutcomeFlow({ polls }: { polls: Poll[] }) {
  const data = useMemo(() => flow(polls), [polls]);
  if (!data.total) return <p className="mt-4 text-muted">No reviews to show yet.</p>;
  return (
    <div className="mt-4 overflow-x-auto"><div className="min-w-[440px]">
      <SankeyChart data={data} aspectRatio="2.3 / 1" nodeWidth={10} nodePadding={18} margin={{ top: 10, right: 118, bottom: 10, left: 62 }}>
        <SankeyLink strokeOpacity={0.32} getNodeColor={node => nodeColour(node.name)} />
        <SankeyNode lineCap={3} getNodeColor={node => nodeColour(node.name)} />
        <SankeyTooltip formatValue={v => `${v} ${v === 1 ? 'review' : 'reviews'}`} />
      </SankeyChart>
    </div></div>
  );
}
