import { Link } from 'react-router';
import { formatCount, formatTokenCount } from '@/entities/session';
import type { UsageIssueRow, UsageIssuesReport } from '@/entities/usage';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { studioPath } from '@/shared/config/routes';
import { formatDayTime } from '@/shared/lib/format-clock';
import { formatUsd } from '@/shared/lib/format-price';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';

export interface UsageIssuesTableProps {
  orgId: string;
  report: UsageIssuesReport;
  agentNames: Record<string, string>;
  canLoadMore: boolean;
  onLoadMore: () => void;
}

export function UsageIssuesTable({
  orgId,
  report,
  agentNames,
  canLoadMore,
  onLoadMore,
}: UsageIssuesTableProps) {
  const rows = [...report.rows].sort((left, right) => right.costUsd - left.costUsd);
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="usage-issues-table">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[52rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left text-muted-foreground text-xs">
              <th className="px-3 py-2 font-medium">Issue</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Agents</th>
              <th className="px-3 py-2 text-right font-medium">Tokens</th>
              <th className="px-3 py-2 text-right font-medium">Calls</th>
              <th className="px-3 py-2 text-right font-medium">Cost</th>
              <th className="px-3 py-2 text-right font-medium">Runs</th>
              <th className="px-3 py-2 text-right font-medium">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <IssueRow key={row.issueId} orgId={orgId} row={row} agentNames={agentNames} />
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/50 font-medium">
              <td className="px-3 py-2" colSpan={3}>
                Totals (whole range)
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatTokenCount(report.totals.totalTokens)}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatCount(report.totals.calls)}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatUsd(report.totals.costUsd)}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatCount(report.totals.runs)}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
        <span className="text-muted-foreground text-xs">
          Showing {report.rows.length} of {report.rowsTotal} issues, most expensive first.
        </span>
        {canLoadMore ? (
          <Button variant="outline" size="sm" onClick={onLoadMore}>
            Load more
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function agentNamesOf(row: UsageIssueRow, agentNames: Record<string, string>): string {
  if (row.agents.length === 0) {
    return '—';
  }
  return row.agents.map((agentId) => agentNames[agentId] ?? agentId.slice(0, 8)).join(', ');
}

function IssueRow({
  orgId,
  row,
  agentNames,
}: {
  orgId: string;
  row: UsageIssueRow;
  agentNames: Record<string, string>;
}) {
  const timeZone = useOrgTimeZone();
  return (
    <tr className="border-b last:border-b-0" data-testid="usage-issue-row">
      <td className="px-3 py-2">
        <span className="flex items-center gap-2">
          {row.boardId === null ? (
            <span className="max-w-[24rem] truncate text-left" title={row.title}>
              {row.title}
            </span>
          ) : (
            <Link
              className="max-w-[24rem] truncate text-left hover:underline"
              title={row.title}
              to={studioPath.board(orgId, row.boardId)}
            >
              {row.title}
            </Link>
          )}
          {row.unpriced > 0 ? (
            <Badge variant="outline" title={`${row.unpriced} calls without a price`}>
              unpriced
            </Badge>
          ) : null}
        </span>
      </td>
      <td className="px-3 py-2">
        <Badge variant="outline">{row.statusKey}</Badge>
      </td>
      <td className="px-3 py-2 text-xs">{agentNamesOf(row, agentNames)}</td>
      <td className="px-3 py-2 text-right font-mono text-xs">
        {formatTokenCount(row.totalTokens)}
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatCount(row.calls)}</td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatUsd(row.costUsd)}</td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatCount(row.runs)}</td>
      <td className="px-3 py-2 text-right text-muted-foreground text-xs">
        {formatDayTime(row.lastTs, timeZone)}
      </td>
    </tr>
  );
}
