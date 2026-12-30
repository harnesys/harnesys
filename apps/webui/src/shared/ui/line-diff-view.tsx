export interface LineDiffRow {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

const MAX_LCS_LINES = 500;

function lcsTable(before: readonly string[], after: readonly string[]): number[][] {
  const rows = before.length + 1;
  const cols = after.length + 1;
  const table: number[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => 0),
  );
  for (let i = before.length - 1; i >= 0; i -= 1) {
    const row = table[i];
    const nextRow = table[i + 1];
    if (!row || !nextRow) {
      continue;
    }
    for (let j = after.length - 1; j >= 0; j -= 1) {
      if (before[i] === after[j]) {
        row[j] = (nextRow[j + 1] ?? 0) + 1;
      } else {
        row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
      }
    }
  }
  return table;
}

export function diffLines(before: string, after: string): LineDiffRow[] {
  const left = before.split('\n');
  const right = after.split('\n');
  if (left.length > MAX_LCS_LINES || right.length > MAX_LCS_LINES) {
    return [
      ...left.map((text): LineDiffRow => ({ kind: 'removed', text })),
      ...right.map((text): LineDiffRow => ({ kind: 'added', text })),
    ];
  }
  const table = lcsTable(left, right);
  const rows: LineDiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) {
      rows.push({ kind: 'same', text: left[i] ?? '' });
      i += 1;
      j += 1;
    } else if ((table[i + 1]?.[j] ?? 0) >= (table[i]?.[j + 1] ?? 0)) {
      rows.push({ kind: 'removed', text: left[i] ?? '' });
      i += 1;
    } else {
      rows.push({ kind: 'added', text: right[j] ?? '' });
      j += 1;
    }
  }
  while (i < left.length) {
    rows.push({ kind: 'removed', text: left[i] ?? '' });
    i += 1;
  }
  while (j < right.length) {
    rows.push({ kind: 'added', text: right[j] ?? '' });
    j += 1;
  }
  return rows;
}

export function LineDiffView({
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
    'overflow-auto rounded-lg border bg-muted/20 font-mono text-xs leading-relaxed',
    className ?? 'max-h-72',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={classes} data-testid="line-diff-view">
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
