import { Gauge } from '../vendor/bklit/charts/gauge';
import { passed } from './shift';
import type { Row, Side } from './types';

/** One notch per contract case, so a missing notch is a failed case. */
export function ContractGauge({ rows, side, name, size = 170 }: { rows: Row[]; side: Side; name: string; size?: number }) {
  const count = passed(rows, side);
  const failed = count === null ? 0 : rows.length - count;
  return (
    <figure className="flex min-w-0 flex-col items-center text-center" aria-label={count === null ? `${name}: not measured` : `${name}: ${count} of ${rows.length} cases passed`}>
      <div className="relative" style={{ width: size, height: size * 0.66 }} aria-hidden="true">
        <div className="absolute inset-x-0 top-0">
          <Gauge value={count === null ? 0 : (count / rows.length) * 100} totalNotches={rows.length || 16} width={size} height={size} startAngle={168} endAngle={372}
            notchCornerRadius={3} spacing={18} notchLengthPercent={90} minWidth={80}
            activeFill="var(--pass)" inactiveFill={failed ? 'var(--ember)' : 'var(--idle)'} inactiveFillOpacity={1} />
        </div>
        <p className="absolute inset-x-0 bottom-0 leading-none">
          <b className="wide-sm text-[30px] tabular-nums">{count ?? '–'}</b>
          {count !== null && <span className="text-[15px] text-muted"> of {rows.length}</span>}
        </p>
      </div>
      <figcaption className="mt-2 text-[14px]">
        <b className="block font-semibold">{name}</b>
        <span className={failed ? 'font-medium text-ember' : 'text-muted'}>{count === null ? 'Not measured' : failed ? `${failed} wrong ${failed === 1 ? 'answer' : 'answers'}` : 'All correct'}</span>
      </figcaption>
    </figure>
  );
}
