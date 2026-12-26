import { formatCount, formatTokenCount } from '@/entities/session';
import type { UsageMemberRow } from '@/entities/usage';
import { formatUsd } from '@/shared/lib/format-price';

export function UsageMemberTable({
  byMember,
  totalsFrom = byMember,
}: {
  byMember: UsageMemberRow[];
  totalsFrom?: UsageMemberRow[];
}) {
  const totalCost = totalsFrom.reduce((sum, row) => sum + row.costUsd, 0);
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="usage-member-table">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[38rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left text-muted-foreground text-xs">
              <th className="px-3 py-2 font-medium">Member</th>
              <th className="px-3 py-2 text-right font-medium">Cost</th>
              <th className="px-3 py-2 text-right font-medium">Tokens</th>
              <th className="px-3 py-2 text-right font-medium">Calls</th>
              <th className="px-3 py-2 text-right font-medium">Runs</th>
              <th className="w-32 px-3 py-2 font-medium">Share</th>
            </tr>
          </thead>
          <tbody>
            {byMember.map((row) => {
              const share = totalCost > 0 ? Math.min(100, (row.costUsd / totalCost) * 100) : 0;
              return (
                <tr
                  key={row.userId ?? 'none'}
                  className="border-b last:border-b-0"
                  data-testid="usage-member-row"
                >
                  <td className="px-3 py-2">{memberLabel(row)}</td>
                  <td className="px-3 py-2 text-right font-mono text-xs">
                    {formatUsd(row.costUsd)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs">
                    {formatTokenCount(row.totalTokens)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs">
                    {formatCount(row.calls)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-xs">
                    {formatCount(row.runs)}
                  </td>
                  <td className="px-3 py-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div className="h-full bg-primary" style={{ width: `${share}%` }} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/50 font-medium">
              <td className="px-3 py-2">Totals</td>
              <td className="px-3 py-2 text-right font-mono text-xs">{formatUsd(totalCost)}</td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatTokenCount(totalsFrom.reduce((sum, row) => sum + row.totalTokens, 0))}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatCount(totalsFrom.reduce((sum, row) => sum + row.calls, 0))}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatCount(totalsFrom.reduce((sum, row) => sum + row.runs, 0))}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function memberLabel(row: UsageMemberRow): string {
  if (row.name) {
    return row.name;
  }
  if (row.userId) {
    return `${row.userId.slice(0, 8)}...`;
  }
  return 'Unattributed';
}
