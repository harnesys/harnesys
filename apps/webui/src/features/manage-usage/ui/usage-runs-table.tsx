import { Link } from 'react-router';
import { formatCount, formatDuration, formatTokenCount } from '@/entities/session';
import type { UsagePricingSource, UsageRunRow, UsageRunsReport } from '@/entities/usage';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { studioPath } from '@/shared/config/routes';
import { formatDayTime } from '@/shared/lib/format-clock';
import { formatUsd } from '@/shared/lib/format-price';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { toast } from '@/shared/ui/toast';

const PRICING_SOURCE_LABEL: Record<UsagePricingSource, string> = {
  catalog: 'catalog',
  manual: 'manual',
  provider: 'provider',
  mixed: 'mixed',
  none: 'no price',
};

export interface UsageRunsTableProps {
  orgId: string;
  report: UsageRunsReport;
  agentNames: Record<string, string>;
  canLoadMore: boolean;
  onLoadMore: () => void;
}

export function UsageRunsTable({
  orgId,
  report,
  agentNames,
  canLoadMore,
  onLoadMore,
}: UsageRunsTableProps) {
  const rows = report.rows;
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="usage-runs-table">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[64rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left text-muted-foreground text-xs">
              <th className="px-3 py-2 font-medium">Run</th>
              <th className="px-3 py-2 font-medium">Workflow</th>
              <th className="px-3 py-2 font-medium">Thread</th>
              <th className="px-3 py-2 font-medium">Agent</th>
              <th className="px-3 py-2 font-medium">Model</th>
              <th className="px-3 py-2 font-medium">Purpose</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 text-right font-medium">Tokens</th>
              <th className="px-3 py-2 text-right font-medium">Calls</th>
              <th className="px-3 py-2 text-right font-medium">Cost</th>
              <th className="px-3 py-2 font-medium">Price source</th>
              <th className="px-3 py-2 text-right font-medium">Model time</th>
              <th className="px-3 py-2 text-right font-medium">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <RunRow
                key={`${row.runId}:${row.model}`}
                orgId={orgId}
                row={row}
                agentNames={agentNames}
              />
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/50 font-medium">
              <td className="px-3 py-2" colSpan={7}>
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
              <td />
              <td colSpan={2} className="px-3 py-2 text-right font-mono text-xs">
                {formatCount(report.totals.runs)} runs
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
        <span className="text-muted-foreground text-xs">
          Showing {report.rows.length} of {report.rowsTotal} run/model rows, most recent first.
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

function RunRow({
  orgId,
  row,
  agentNames,
}: {
  orgId: string;
  row: UsageRunRow;
  agentNames: Record<string, string>;
}) {
  const timeZone = useOrgTimeZone();
  return (
    <tr className="border-b last:border-b-0" data-testid="usage-run-row">
      <td className="px-3 py-2">
        {row.workflowId === null ? (
          <button
            type="button"
            className="font-mono text-xs hover:underline"
            title={row.runId}
            onClick={() => {
              void navigator.clipboard
                .writeText(row.runId)
                .then(() => toast.add({ title: 'Run id copied', description: row.runId }))
                .catch(() => toast.add({ title: 'Could not copy run id' }));
            }}
          >
            {row.runId.slice(0, 8)}
          </button>
        ) : (
          <Link
            className="font-mono text-xs hover:underline"
            title={row.runId}
            to={studioPath.workflowRun(orgId, row.workflowId, row.runId)}
          >
            {row.runId.slice(0, 8)}
          </Link>
        )}
      </td>
      <td className="px-3 py-2 text-xs">
        {row.workflowId === null ? (
          '—'
        ) : (
          <Link className="hover:underline" to={studioPath.workflow(orgId, row.workflowId)}>
            {row.workflowName ?? row.workflowId.slice(0, 8)}
          </Link>
        )}
      </td>
      <td className="px-3 py-2 text-xs">
        {row.threadId === null ? (
          '—'
        ) : (
          <Link className="hover:underline" to={studioPath.thread(orgId, orgId, row.threadId)}>
            {row.threadId.slice(0, 8)}...
          </Link>
        )}
      </td>
      <td className="px-3 py-2 text-xs">{agentLabel(row, agentNames)}</td>
      <td className="px-3 py-2 font-mono text-xs">{row.model || '—'}</td>
      <td className="px-3 py-2 text-xs">{row.purpose ?? '—'}</td>
      <td className="px-3 py-2 text-xs">
        <Badge variant="outline">{row.outcome ?? row.status ?? '—'}</Badge>
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs">
        {formatTokenCount(row.totalTokens)}
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatCount(row.calls)}</td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatUsd(row.costUsd)}</td>
      <td className="px-3 py-2">
        <Badge variant="outline">{PRICING_SOURCE_LABEL[row.pricingSource]}</Badge>
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatDuration(row.durationMs)}</td>
      <td className="px-3 py-2 text-right text-muted-foreground text-xs">
        {formatDayTime(row.ts, timeZone)}
      </td>
    </tr>
  );
}

function agentLabel(row: UsageRunRow, agentNames: Record<string, string>): string {
  if (row.agentId === null) {
    return '—';
  }
  return agentNames[row.agentId] ?? row.agentId.slice(0, 8);
}
