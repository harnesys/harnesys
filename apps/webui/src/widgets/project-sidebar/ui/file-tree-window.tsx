import { memo, type ReactNode } from 'react';
import type { FlatTreeRow } from '../model/file-tree-index';

export const FileTreeWindow = memo(function FileTreeWindow({
  rows,
  renderRow,
  testId,
}: {
  rows: FlatTreeRow[];
  renderRow: (row: FlatTreeRow) => ReactNode;
  testId?: string;
}) {
  return (
    <div className="relative" data-testid={testId}>
      {rows.map((row) => (
        <div
          key={row.kind === 'entry' ? row.fullPath : `${row.kind}:${row.fullPath}`}
          style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 24px' }}
        >
          {renderRow(row)}
        </div>
      ))}
    </div>
  );
});
