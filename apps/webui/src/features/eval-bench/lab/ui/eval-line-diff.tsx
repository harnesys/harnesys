import { diffLines } from '../model/line-diff';

export function EvalLineDiff({
  before,
  after,
  className,
}: {
  before: string;
  after: string;
  className?: string;
}) {
  const rows = diffLines(before, after);
  const classes = [
    'max-h-72 overflow-auto rounded-lg border bg-muted/20 font-mono text-xs leading-relaxed',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes}>
      {rows.map((row, index) => {
        let rowClass = 'px-2 text-muted-foreground';
        let prefix = ' ';
        if (row.kind === 'added') {
          rowClass = 'bg-status-ok/10 px-2 text-status-ok';
          prefix = '+';
        } else if (row.kind === 'removed') {
          rowClass = 'bg-destructive/10 px-2 text-destructive';
          prefix = '-';
        }
        return (
          <div key={`${row.kind}-${index}`} className={rowClass}>
            <span className="inline-block w-4 shrink-0 select-none">{prefix}</span>
            <span className="whitespace-pre-wrap break-words">{row.text || ' '}</span>
          </div>
        );
      })}
    </div>
  );
}
