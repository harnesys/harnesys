import type {
  MemoryOverviewAgentRow,
  MemoryPassAgentRow,
  MemoryPassAgentStatus,
  MemoryPassProgress,
} from '@harnesys/contracts';
import { DEFAULT_MEMORY_POLICY } from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  isAgentMemoryQuery,
  isAgentSemanticListQuery,
  memoryOverviewQuery,
  memoryRunPassStream,
  memoryStatusQuery,
  memoryStatusQueryKey,
} from '@/shared/api';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsEmpty, SettingsErrorBanner, SettingsSection } from '@/shared/ui/settings-kit';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';

const PASS_STATUS_TONES: Record<MemoryPassAgentStatus, 'ok' | 'danger' | 'neutral'> = {
  done: 'ok',
  failed: 'danger',
  skipped: 'neutral',
};

export function MemoryBackgroundPassSection({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const status = useQuery(memoryStatusQuery(orgId));
  const overview = useQuery(memoryOverviewQuery(orgId));
  const [passRows, setPassRows] = useState<MemoryPassAgentRow[]>([]);
  const [passTotal, setPassTotal] = useState<number | null>(null);
  function trackProgress(progress: MemoryPassProgress) {
    if (progress.phase === 'start') {
      setPassRows([]);
      setPassTotal(progress.total ?? null);
      return;
    }
    const agent = progress.agent;
    if (agent) {
      setPassRows((rows) => [...rows, agent]);
    }
  }
  const run = useMutation({
    mutationFn: () => memoryRunPassStream(orgId, trackProgress),
    onMutate: () => {
      setPassRows([]);
      setPassTotal(null);
    },
    onSuccess: async (result) => {
      setPassRows(result.agents);
      setPassTotal(null);
      toast.add({ title: 'Memory pass finished', description: result.summary });
      await queryClient.invalidateQueries({ queryKey: memoryStatusQueryKey(orgId) });
      await queryClient.invalidateQueries({
        predicate: (query) => isAgentMemoryQuery(orgId)(query.queryKey),
      });
      await queryClient.invalidateQueries({
        predicate: (query) => isAgentSemanticListQuery(orgId)(query.queryKey),
      });
    },
    onError: () => {
      setPassRows([]);
      setPassTotal(null);
    },
  });
  const lastPass = status.data?.lastPass ?? null;
  const rows = overview.data ?? [];
  const doneCount = passRows.length;
  return (
    <SettingsSection
      label="Background pass"
      description="Every few hours memory is consolidated, reflected, and triaged for all agents in this organization."
      testId="org-memory-background"
      actions={
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={run.isPending}
          onClick={() => run.mutate()}
          data-testid="org-memory-run-now"
        >
          {run.isPending ? <Spinner /> : null}
          {run.isPending ? 'Running...' : 'Run now'}
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {lastPass ? (
          <p className="text-[11px] text-muted-foreground leading-snug">
            Last pass: {formatPassDate(lastPass.at)} — {lastPass.summary}
          </p>
        ) : (
          <p className="text-[11px] text-muted-foreground leading-snug">
            No background memory pass yet.
          </p>
        )}
        {run.isPending ? (
          <p
            className="flex items-center gap-2 text-[11px] text-muted-foreground leading-snug"
            data-testid="org-memory-pass-running"
          >
            Memory pass is running — consolidating, reflecting, promoting
            {passTotal !== null ? ` (${doneCount} of ${passTotal} agents done)` : ''}. This can take
            a few minutes.
          </p>
        ) : null}
        {run.isError ? (
          <SettingsErrorBanner
            testId="org-memory-pass-error"
            message={run.error instanceof Error ? run.error.message : 'Memory pass failed'}
          />
        ) : null}
        {passRows.length > 0 ? (
          <div className="flex flex-col gap-2" data-testid="org-memory-pass-rows">
            {passRows.map((row) => (
              <PassAgentRow key={row.agentId} row={row} />
            ))}
          </div>
        ) : null}
        {!overview.isPending && !overview.isError && rows.length === 0 ? (
          <SettingsEmpty
            testId="org-memory-overview-empty"
            title="No agents yet"
            description="Background passes pick up agents in this organization once they exist."
          />
        ) : null}
        {!overview.isPending && rows.length > 0 ? <MemoryOverviewTable rows={rows} /> : null}
        {overview.isError ? (
          <SettingsErrorBanner
            testId="org-memory-overview-error"
            message={
              overview.error instanceof Error
                ? overview.error.message
                : 'Memory overview request failed'
            }
            onRetry={() => {
              void overview.refetch();
            }}
          />
        ) : null}
      </div>
    </SettingsSection>
  );
}

function PassAgentRow({ row }: { row: MemoryPassAgentRow }) {
  return (
    <div
      className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2"
      data-testid="org-memory-pass-agent-row"
    >
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-2">
          <RowChip tone={PASS_STATUS_TONES[row.status]}>{row.status}</RowChip>
          <span className="truncate text-sm">{row.agentName}</span>
        </div>
        {row.error ? (
          <p className="text-[11px] text-destructive leading-snug">{row.error}</p>
        ) : null}
      </div>
      <p className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
        {row.threads} threads · {row.facts} facts · {row.reflections} reflections · {row.promotions}{' '}
        promotions
      </p>
    </div>
  );
}

function MemoryOverviewTable({ rows }: { rows: MemoryOverviewAgentRow[] }) {
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="org-memory-overview-table">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground uppercase tracking-wide">
              <th className="px-3 py-2 font-medium">Agent</th>
              <th className="w-28 px-3 py-2 font-medium">Included</th>
              <th className="px-3 py-2 font-medium">Steps</th>
              <th className="w-24 px-3 py-2 font-medium">Facts</th>
              <th className="w-24 px-3 py-2 font-medium">Pending</th>
              <th className="w-32 px-3 py-2 font-medium">Last triage</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <OverviewRow key={row.agentId} row={row} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function OverviewRow({ row }: { row: MemoryOverviewAgentRow }) {
  return (
    <tr
      className="border-b transition-colors last:border-b-0 hover:bg-muted/30"
      data-testid="org-memory-overview-row"
    >
      <td className="max-w-52 px-3 py-2 align-top">
        <span className="block truncate text-sm" title={row.agentName}>
          {row.agentName}
        </span>
      </td>
      <td className="px-3 py-2 align-top">
        <Tooltip>
          <TooltipTrigger
            render={<span className="inline-flex" />}
            aria-label={row.crawled ? 'Included in background passes' : 'Not included'}
          >
            <Badge
              variant="outline"
              className={
                row.crawled
                  ? 'border-status-ok/30 bg-status-ok/10 text-status-ok'
                  : 'border-border bg-muted/60 text-muted-foreground'
              }
            >
              {row.crawled ? 'In pass' : 'Out'}
            </Badge>
          </TooltipTrigger>
          <TooltipContent>
            Runs in background passes when the agent has the semantic-memory pack and Consolidate on
            in its Memory settings.
          </TooltipContent>
        </Tooltip>
      </td>
      <td className="px-3 py-2 align-top">
        <div className="flex flex-wrap items-center gap-1">
          <RowChip tone={row.consolidate ? 'ok' : 'neutral'}>Consolidate</RowChip>
          <RowChip tone={row.promote ? 'ok' : 'neutral'}>
            Promote ≥{row.promoteThreshold ?? DEFAULT_MEMORY_POLICY.promoteThreshold}
          </RowChip>
          <RowChip tone={row.reflect ? 'ok' : 'neutral'}>Reflect</RowChip>
        </div>
      </td>
      <td className="px-3 py-2 align-top font-mono text-xs tabular-nums">
        {row.longFacts} / {row.sessionFacts}
      </td>
      <td className="px-3 py-2 align-top font-mono text-xs tabular-nums">
        {row.pendingPromotions}
      </td>
      <td className="whitespace-nowrap px-3 py-2 align-top text-muted-foreground text-xs">
        {row.lastTriageAt ? relativeTimeText(row.lastTriageAt) : '—'}
      </td>
    </tr>
  );
}

function formatPassDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}
