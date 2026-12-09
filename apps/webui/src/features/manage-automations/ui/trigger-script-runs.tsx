import type { TriggerScriptRunStatus } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { orgAddonTriggerScriptRunsQuery } from '@/shared/api/addon-trigger-scripts';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';

const VISIBLE_RUNS = 5;

function statusClass(status: TriggerScriptRunStatus): string {
  if (status === 'ok') {
    return 'text-muted-foreground';
  }
  return status === 'running' ? 'text-live' : 'text-destructive';
}

export function TriggerScriptRunsList({
  orgId,
  addonId,
  instanceId,
}: {
  orgId: string;
  addonId: string;
  instanceId: string | undefined;
}) {
  const runs = useQuery(orgAddonTriggerScriptRunsQuery(orgId, addonId, instanceId ?? ''));
  const items = runs.data?.items.slice(0, VISIBLE_RUNS) ?? [];
  if (items.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
          Recent script runs
        </p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="Refresh script runs"
          disabled={runs.isFetching}
          onClick={() => void runs.refetch()}
        >
          <RefreshCw className={runs.isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
        </Button>
      </div>
      {items.map((run) => (
        <div key={run.id} className="flex items-center gap-2 text-xs">
          <Badge variant="outline">{run.stage}</Badge>
          <span className={statusClass(run.status)}>{run.summary ?? run.status}</span>
          <span className="text-muted-foreground">
            {run.status === 'running' ? 'running…' : `${run.durationMs} ms`}
          </span>
        </div>
      ))}
    </div>
  );
}
