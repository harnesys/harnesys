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
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Skeleton } from '@/shared/ui/skeleton';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import { CopyIdButton } from './copy-id-button';

const HISTORY_LIMIT = 50;

function statusTone(status: TriggerScriptRunStatus): StatusDotTone {
  if (status === 'ok') {
    return 'ok';
  }
  if (status === 'running') {
    return 'live';
  }
  if (status === 'blocked') {
    return 'warn';
  }
  if (status === 'skipped') {
    return 'idle';
  }
  return 'danger';
}

const STATUS_LABELS: Record<TriggerScriptRunStatus, string> = {
  ok: 'OK',
  blocked: 'Blocked',
  failed: 'Failed',
  timeout: 'Timed out',
  skipped: 'Skipped',
  denied: 'Denied',
  running: 'Running',
};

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
      <div className="flex flex-col gap-4">
        {items.map((run) => (
          <TriggerScriptRunRow key={run.id} run={run} timeZone={timeZone} />
        ))}
      </div>
    </section>
  );
}

function TriggerScriptRunRow({ run, timeZone }: { run: TriggerScriptRunView; timeZone: string }) {
  const output = [run.stdout.trim(), run.stderr.trim()]
    .filter((part) => part.length > 0)
    .join('\n');
  const statusLabel = STATUS_LABELS[run.status];
  return (
    <article
      className="flex min-w-0 items-start gap-3 rounded-xl bg-card/50 px-4 py-3.5 transition-colors hover:bg-card/70"
      data-testid={`trigger-script-run-${run.id}`}
    >
      <span className="mt-1 flex size-3 shrink-0 items-center justify-center">
        <StatusDot tone={statusTone(run.status)} label={statusLabel} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 font-medium text-sm leading-5">{statusLabel}</span>
          <span
            className="min-w-0 truncate text-muted-foreground text-sm leading-5"
            title={run.summary ?? undefined}
          >
            {run.summary ?? (run.status === 'running' ? 'Running…' : '')}
          </span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-muted-foreground text-xs">
          <span className="shrink-0">{STAGE_LABELS[run.stage]} script</span>
          <span className="shrink-0">{relativeTimeText(run.createdAt)}</span>
          {run.exitCode !== null ? <span>exit {run.exitCode}</span> : null}
          <span>{run.status === 'running' ? 'running…' : `${run.durationMs} ms`}</span>
          {run.gateVerdict ? <span>gate {run.gateVerdict}</span> : null}
          <span className="min-w-0 truncate font-mono text-[11px] opacity-70" title={run.cwd}>
            {run.cwd}
          </span>
          <CopyIdButton label="Script run ID" value={run.id} display={run.id.slice(0, 8)} />
        </div>
        {output.length > 0 ? (
          <pre className="mt-1.5 max-h-32 overflow-auto rounded-md bg-muted/50 p-2 font-mono text-[11px] leading-4">
            {output}
          </pre>
        ) : null}
      </div>
      <time
        className="mt-0.5 shrink-0 whitespace-nowrap text-muted-foreground text-xs tabular-nums"
        dateTime={run.createdAt}
        title={new Date(run.createdAt).toLocaleString()}
      >
        {formatDayTime(run.createdAt, timeZone)}
      </time>
    </article>
  );
}
