import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { formatCount, formatTokenCount } from '@/entities/session';
import {
  type UsageGroupRow,
  type UsageTotals,
  usageKindLabel,
  usagePurposeDescription,
  usagePurposeLabel,
} from '@/entities/usage';
import { studioPath } from '@/shared/config/routes';
import { formatUsd } from '@/shared/lib/format-price';
import { Badge } from '@/shared/ui/badge';
import { type BudgetLevel, budgetStatus, formatBudgetPercent } from '../model/budget';
import type { AgentBudgetInfo } from '../model/use-usage';

export type UsageTableBreakdown = 'agent' | 'model' | 'purpose' | 'kind' | 'thread' | 'workflow';

const BUDGET_BADGE_CLASS: Record<BudgetLevel, string> = {
  ok: 'text-muted-foreground',
  warn: 'bg-status-warn/15 text-status-warn',
  critical: 'bg-orange-500/15 text-orange-500',
  exhausted: 'bg-destructive/10 text-destructive',
};

export interface UsageTableProps {
  orgId: string;
  breakdown: UsageTableBreakdown;
  rows: UsageGroupRow[];
  totals: UsageTotals;
  agentBudgets: Record<string, AgentBudgetInfo>;
  todaySpend: Record<string, number>;
  agentNames: Record<string, string>;
}

export function UsageTable({
  orgId,
  breakdown,
  rows,
  totals,
  agentBudgets,
  todaySpend,
  agentNames,
}: UsageTableProps) {
  const withBudget = breakdown === 'agent';
  const totalCost = totals.costUsd;
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="usage-table">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[46rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left text-muted-foreground text-xs">
              <th className="px-3 py-2 font-medium">{labelOf(breakdown)}</th>
              <th className="px-3 py-2 text-right font-medium">Cost</th>
              <th className="px-3 py-2 text-right font-medium">Tokens</th>
              <th className="px-3 py-2 text-right font-medium">Cache</th>
              <th className="px-3 py-2 text-right font-medium">Calls</th>
              <th className="px-3 py-2 text-right font-medium">Runs</th>
              <th className="px-3 py-2 text-right font-medium">Avg $/call</th>
              <th className="w-32 px-3 py-2 font-medium">Share</th>
              {withBudget ? (
                <>
                  <th className="px-3 py-2 text-right font-medium">Budget/day</th>
                  <th className="px-3 py-2 font-medium">Today</th>
                </>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <UsageRow
                key={row.key ?? 'none'}
                orgId={orgId}
                breakdown={breakdown}
                row={row}
                totalCost={totalCost}
                agentName={row.key === null ? null : (agentNames[row.key] ?? null)}
                budget={withBudget && row.key !== null ? agentBudgets[row.key] : undefined}
                todayCost={withBudget && row.key !== null ? (todaySpend[row.key] ?? 0) : 0}
                withBudget={withBudget}
              />
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t bg-muted/50 font-medium">
              <td className="px-3 py-2">Totals</td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatUsd(totals.costUsd)}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatTokenCount(totals.totalTokens)}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {cacheShareOf(totals.cachedInputTokens, totals.inputTokens)}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatCount(totals.calls)}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs">{formatCount(totals.runs)}</td>
              <td className="px-3 py-2 text-right font-mono text-xs">
                {formatUsd(totals.calls > 0 ? totals.costUsd / totals.calls : 0)}
              </td>
              <td />
              {withBudget ? (
                <>
                  <td />
                  <td />
                </>
              ) : null}
            </tr>
          </tfoot>
        </table>
      </div>
      {withBudget ? (
        <p className="border-t px-3 py-2 text-muted-foreground text-xs">
          Today counts spend since the organization day boundary. Budgets are tracked on this page;
          enforcement currently applies to direct agent messages.
        </p>
      ) : null}
    </div>
  );
}

function UsageRow({
  orgId,
  breakdown,
  row,
  totalCost,
  agentName,
  budget,
  todayCost,
  withBudget,
}: {
  orgId: string;
  breakdown: UsageTableBreakdown;
  row: UsageGroupRow;
  totalCost: number;
  agentName: string | null;
  budget: AgentBudgetInfo | undefined;
  todayCost: number;
  withBudget: boolean;
}) {
  const share = totalCost > 0 ? Math.min(100, (row.costUsd / totalCost) * 100) : 0;
  const status = budget ? budgetStatus(todayCost, budget.budgetUsdDaily) : null;
  const label = labelFor(row, breakdown, agentName);
  const detail = breakdown === 'purpose' ? usagePurposeDescription(row.key) : '';
  let labelNode: ReactNode = (
    <span className="flex min-w-0 flex-col">
      <span className="truncate" title={row.key ?? label}>
        {label}
      </span>
      {detail.length > 0 ? (
        <span className="truncate text-muted-foreground text-xs" title={detail}>
          {detail}
        </span>
      ) : null}
    </span>
  );
  if (row.key !== null && breakdown === 'thread') {
    labelNode = (
      <Link className="truncate hover:underline" to={studioPath.thread(orgId, orgId, row.key)}>
        {label}
      </Link>
    );
  } else if (row.key !== null && breakdown === 'workflow') {
    labelNode = (
      <Link className="truncate hover:underline" to={studioPath.workflow(orgId, row.key)}>
        {label}
      </Link>
    );
  }
  return (
    <tr className="border-b last:border-b-0" data-testid="usage-row">
      <td className="px-3 py-2">
        <span className="flex items-center gap-2">
          {labelNode}
          {row.unpriced > 0 && (
            <Badge variant="outline" title={`${row.unpriced} calls without a price`}>
              unpriced
            </Badge>
          )}
        </span>
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatUsd(row.costUsd)}</td>
      <td className="px-3 py-2 text-right font-mono text-xs">
        {formatTokenCount(row.totalTokens)}
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs">
        {cacheShareOf(row.cachedInputTokens, row.inputTokens)}
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatCount(row.calls)}</td>
      <td className="px-3 py-2 text-right font-mono text-xs">{formatCount(row.runs)}</td>
      <td className="px-3 py-2 text-right font-mono text-xs">
        {formatUsd(row.calls > 0 ? row.costUsd / row.calls : 0)}
      </td>
      <td className="px-3 py-2">
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary" style={{ width: `${share}%` }} />
        </div>
      </td>
      {withBudget ? (
        <>
          <td className="px-3 py-2 text-right font-mono text-xs">
            {budget?.budgetUsdDaily === null || budget === undefined
              ? '—'
              : formatUsd(budget.budgetUsdDaily)}
          </td>
          <td className="px-3 py-2">
            {status ? (
              <Badge variant="outline" className={BUDGET_BADGE_CLASS[status.level]}>
                {formatBudgetPercent(status.percent)}
              </Badge>
            ) : (
              <span className="text-muted-foreground text-xs">—</span>
            )}
          </td>
        </>
      ) : null}
    </tr>
  );
}

function labelOf(breakdown: UsageTableBreakdown): string {
  if (breakdown === 'agent') {
    return 'Agent';
  }
  if (breakdown === 'model') {
    return 'Model';
  }
  if (breakdown === 'purpose') {
    return 'Purpose';
  }
  if (breakdown === 'kind') {
    return 'Kind';
  }
  if (breakdown === 'workflow') {
    return 'Workflow';
  }
  return 'Thread';
}

function labelFor(
  row: UsageGroupRow,
  breakdown: UsageTableBreakdown,
  agentName: string | null,
): string {
  if (row.key === null) {
    return breakdown === 'agent' || breakdown === 'thread' ? 'Unattributed' : '—';
  }
  if (breakdown === 'agent') {
    return agentName ?? `${row.key.slice(0, 8)}...`;
  }
  if (breakdown === 'model') {
    return row.key || 'Unknown model';
  }
  if (breakdown === 'purpose') {
    return usagePurposeLabel(row.key);
  }
  if (breakdown === 'kind') {
    return usageKindLabel(row.key);
  }
  if (breakdown === 'workflow') {
    return row.label ?? `${row.key.slice(0, 8)}...`;
  }
  return row.label ?? `${row.key.slice(0, 8)}...`;
}

function cacheShareOf(cached: number, input: number): string {
  if (input <= 0) {
    return '—';
  }
  const percent = (cached / input) * 100;
  return `${percent.toFixed(percent >= 10 ? 0 : 1)}%`;
}
