import type {
  TriggerScriptRunStatus,
  TriggerScriptRunView,
  TriggerScriptStage,
} from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { TerminalIcon } from 'lucide-react';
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

function ScriptRunsHeading() {
  return (
    <div className="flex items-center gap-3">
      <span className="shrink-0 rounded-full border border-border/70 bg-card px-2.5 py-0.5 font-medium text-[11px] text-muted-foreground leading-4">
        Script runs
      </span>
      <span className="h-px flex-1 bg-border/70" />
    </div>
  );
}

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
      <section className="flex flex-col gap-3">
        <ScriptRunsHeading />
        <Skeleton className="h-24 w-full rounded-xl" />
      </section>
    );
  }
  if (runs.isError) {
    return (
      <section className="flex flex-col gap-3">
        <ScriptRunsHeading />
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
    <section className="flex flex-col gap-3" data-testid="trigger-script-runs">
      <ScriptRunsHeading />
      <div className="flex flex-col gap-3">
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
  const summary = run.summary?.trim() || null;
  const statusLabel = STATUS_LABELS[run.status];
  const metaParts = [`${STAGE_LABELS[run.stage]} script`];
  if (run.exitCode !== null) {
    metaParts.push(`exit ${run.exitCode}`);
  }
  metaParts.push(run.status === 'running' ? 'running…' : `${run.durationMs} ms`);
  if (run.gateVerdict) {
    metaParts.push(`gate ${run.gateVerdict}`);
  }
  return (
    <article
      className="group min-w-0 overflow-hidden rounded-xl border border-border/70 bg-card transition-colors hover:border-border"
      data-testid={`trigger-script-run-${run.id}`}
    >
      <header className="flex items-start gap-3 px-4 py-3.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/30 text-muted-foreground transition-colors group-hover:text-foreground/80">
          <TerminalIcon className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className="flex min-w-0 flex-1 items-start gap-2 break-words font-semibold text-foreground text-sm leading-5 tracking-[-0.005em]">
              <StatusDot className="mt-1.5" tone={statusTone(run.status)} label={statusLabel} />
              <span className="min-w-0">{statusLabel}</span>
            </h3>
            <time
              className="flex shrink-0 flex-col items-end gap-0.5 text-right"
              dateTime={run.createdAt}
              title={new Date(run.createdAt).toLocaleString()}
            >
              <span className="font-medium text-[11px] text-foreground/75 tabular-nums leading-4">
                {relativeTimeText(run.createdAt)}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums leading-3">
                {formatDayTime(run.createdAt, timeZone)}
              </span>
            </time>
          </div>
          <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground leading-4">
            {metaParts.map((part, index) => (
              <span key={`${part}:${index}`} className="inline-flex items-center gap-1.5">
                {index > 0 ? (
                  <span className="text-muted-foreground/40" aria-hidden>
                    ·
                  </span>
                ) : null}
                <span>{part}</span>
              </span>
            ))}
          </div>
        </div>
      </header>
      {summary || output.length > 0 ? (
        <div className="flex flex-col gap-3 border-border/50 border-t px-4 py-3.5">
          {summary ? (
            <p className="break-words text-foreground/90 text-sm leading-relaxed">{summary}</p>
          ) : null}
          {output.length > 0 ? (
            <pre className="max-h-40 overflow-auto rounded-lg border border-border/60 bg-background/40 p-3 font-mono text-[11px] leading-4">
              {output}
            </pre>
          ) : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1 border-border/60 border-t px-2 py-1.5">
        <CopyIdButton
          label="Script run ID"
          value={run.id}
          display={run.id.slice(0, 8)}
          className="mx-0 h-6 px-2 text-muted-foreground hover:bg-muted hover:text-foreground"
        />
        {run.cwd ? (
          <span
            className="min-w-0 max-w-full truncate px-2 font-mono text-[10px] text-muted-foreground/70"
            title={run.cwd}
          >
            {run.cwd}
          </span>
        ) : null}
      </div>
    </article>
  );
}
