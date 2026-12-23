/** Read-only on purpose: Daybreak never applies or approves a change. */
export function Diff({ diff, label }: { diff: string; label: string }) {
  const lines = diff.trimEnd().split('\n').filter(l => !l.startsWith('---') && !l.startsWith('+++') && !l.startsWith('@@'));
  return (
    <div role="region" aria-label={label} tabIndex={0} className="overflow-x-auto rounded-[10px] bg-[#15151d] py-3 text-[13px] leading-6 text-[#dcdce4]">
      {lines.map((line, i) => {
        const added = line.startsWith('+'), removed = line.startsWith('-');
        return (
          <div key={i} className={added ? 'bg-[#1d9a78]/22 text-[#a9efd6]' : removed ? 'bg-[#f0623c]/22 text-[#ffc4b2]' : ''}>
            <code className="grid grid-cols-[2.2em_1fr] pr-4"><span className="text-center select-none" aria-hidden="true">{added ? '+' : removed ? '−' : ''}</span>
              <span className="whitespace-pre-wrap"><span className="sr-only">{added ? 'Added: ' : removed ? 'Removed: ' : ''}</span>{line.slice(1)}</span></code>
          </div>
        );
      })}
    </div>
  );
}
