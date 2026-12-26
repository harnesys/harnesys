import type {
  TriggerScriptRunStatus,
  TriggerScriptRunView,
  TriggerScriptStage,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { orgAddonTriggerScriptRunsQuery } from '@/shared/api/addon-trigger-scripts';
import { formatDayTime } from '@/shared/lib/format-clock';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Skeleton } from '@/shared/ui/skeleton';

const HISTORY_LIMIT = 50;

function statusTone(status: TriggerScriptRunStatus): string {
  if (status === 'ok') {
    return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
  }
  if (status === 'running') {
    return 'border-live/30 bg-live/10 text-live';
  }
  return 'border-destructive/30 bg-destructive/10 text-destructive';
}

const STAGE_LABELS: Record<TriggerScriptStage, string> = {
  pre: 'Pre',
  post: 'Post',
};

export function TriggerScriptRunsHistory({
  orgId,
  addonId,
  instanceId,
}: {
  orgId: string;
  addonId: string;
  instanceId: string;
}) {
  const timeZone = useOrgTimeZone();
  const runs = useQuery(orgAddonTriggerScriptRunsQuery(orgId, addonId, instanceId, HISTORY_LIMIT));
  const items = runs.data?.items ?? [];
  if (runs.isPending) {
    return (
      <section className="flex flex-col gap-2">
        <Skeleton className="h-16 w-full rounded-xl" />
      </section>
    );
  }
  if (runs.isError) {
    return (
      <section className="flex flex-col gap-2">
        <ErrorNotice
          title="Could not load script runs"
          message={runs.error instanceof Error ? runs.error.message : 'Request failed'}
          testId="trigger-script-runs-error"
        />
      </section>
    );
  }
  if (items.length === 0) {
    return null;
  }
  return (
    <section className="flex flex-col gap-2" data-testid="trigger-script-runs">
      <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
        Script runs
      </h2>
      {items.map((run) => (
        <TriggerScriptRunCard key={run.id} run={run} timeZone={timeZone} />
      ))}
    </section>
  );
}

function TriggerScriptRunCard({ run, timeZone }: { run: TriggerScriptRunView; timeZone: string }) {
  const output = [run.stdout.trim(), run.stderr.trim()]
    .filter((part) => part.length > 0)
    .join('\n');
  return (
    <article
      className="dashboard-glass flex min-w-0 flex-col gap-2 px-3.5 py-3"
      data-testid={`trigger-script-run-${run.id}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Badge variant="outline" className="text-muted-foreground">
          {STAGE_LABELS[run.stage]}
        </Badge>
        <Badge variant="outline" className={cn('font-medium', statusTone(run.status))}>
          {run.status}
        </Badge>
        <span
          className="min-w-0 flex-1 truncate text-sm leading-5"
          title={run.summary ?? undefined}
        >
          {run.summary ?? (run.status === 'running' ? 'Running…' : run.status)}
        </span>
        <time
          className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
          dateTime={run.createdAt}
          title={formatDayTime(run.createdAt, timeZone)}
        >
          {formatDayTime(run.createdAt, timeZone)}
        </time>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span>{relativeTimeText(run.createdAt)}</span>
        {run.exitCode !== null ? <span>exit {run.exitCode}</span> : null}
        <span>{run.status === 'running' ? 'running…' : `${run.durationMs} ms`}</span>
        {run.gateVerdict ? <span>gate {run.gateVerdict}</span> : null}
        <span className="min-w-0 truncate font-mono opacity-70" title={run.cwd}>
          {run.cwd}
        </span>
      </div>
      {output.length > 0 ? (
        <pre className="max-h-32 overflow-auto rounded-md bg-muted/60 p-2 font-mono text-[11px] leading-4">
          {output}
        </pre>
      ) : null}
    </article>
  );
}
