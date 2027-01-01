import type { TriggerFireLogEntry } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRightIcon, ZapIcon } from 'lucide-react';
import { Link } from 'react-router';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { orgAddonTriggerFiresQuery } from '@/shared/api/addon-trigger-fires';
import { orgAddonTriggersQuery } from '@/shared/api/addon-triggers';
import { AROUND_RUN_ID_PARAM, studioPath } from '@/shared/config/routes';
import { formatDayTime } from '@/shared/lib/format-clock';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/empty';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Skeleton } from '@/shared/ui/skeleton';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';
import { CopyIdButton } from './copy-id-button';

type AutomationTargetKind = 'thread' | 'script' | 'notify' | 'workflow';

const OUTCOME_TONES: Record<string, StatusDotTone> = {
  fired: 'ok',
  queued: 'info',
  notified: 'ok',
  'script-running': 'live',
  'script-only': 'idle',
  busy: 'idle',
  suppressed: 'warn',
  failed: 'danger',
};

const OUTCOME_LABELS: Record<string, string> = {
  fired: 'Fired',
  queued: 'Queued',
  notified: 'Notified',
  'script-running': 'Script running',
  'script-only': 'Script only',
  busy: 'Busy',
  suppressed: 'Suppressed',
  failed: 'Failed',
};

const REASON_LABELS: Record<string, string> = {
  limits: 'Rate limit reached',
  archived_thread: 'Thread archived',
  'already-fired': 'Already fired',
  no_target: 'No target configured',
  'no-scripts': 'No scripts configured',
  'script-blocked': 'Pre-script blocked',
  'script-failed': 'Pre-script failed',
  'script-timeout': 'Pre-script timed out',
  'script-unavailable': 'Pre-script unavailable',
  'workspace-unavailable': 'Workspace unavailable',
  'gate-unmatched': 'Gate not matched',
  denied: 'Denied',
  content_guard: 'Blocked by content guard',
};

function fireReasonLabel(reason: string): string {
  return REASON_LABELS[reason] ?? reason.replaceAll(/[_-]/g, ' ');
}

export function fireOutcomeTone(outcome: string | null): StatusDotTone {
  if (outcome === null) {
    return 'idle';
  }
  return OUTCOME_TONES[outcome] ?? 'idle';
}

function fireOutcomeLabel(outcome: string | null): string {
  if (outcome === null) {
    return 'Unknown';
  }
  return OUTCOME_LABELS[outcome] ?? outcome;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function workflowIdOfTarget(target: unknown): string | null {
  const record = asRecord(target);
  return typeof record?.workflowId === 'string' ? record.workflowId : null;
}

function fireDestination(input: {
  orgId: string;
  projectId: string;
  threadId: string | null;
  targetKind: AutomationTargetKind;
  workflowId: string | null;
  runId: string | null;
}): { to: string; label: string } | null {
  if (input.targetKind === 'workflow' && input.workflowId !== null) {
    return input.runId !== null
      ? {
          to: studioPath.workflowRun(input.orgId, input.workflowId, input.runId),
          label: 'Open run',
        }
      : { to: studioPath.workflow(input.orgId, input.workflowId), label: 'Open workflow' };
  }
  if (input.threadId !== null) {
    const base = studioPath.thread(input.orgId, input.projectId, input.threadId);
    return {
      to:
        input.runId === null
          ? base
          : `${base}?${AROUND_RUN_ID_PARAM}=${encodeURIComponent(input.runId)}`,
      label: 'Open thread',
    };
  }
  return null;
}

const HISTORY_LIMIT = 50;

function HistoryHeading({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="shrink-0 rounded-full border border-border/70 bg-card px-2.5 py-0.5 font-medium text-[11px] text-muted-foreground leading-4">
        {label}
      </span>
      <span className="h-px flex-1 bg-border/70" />
    </div>
  );
}

/** Run history rows for a trigger instance; legacy rows carry a NULL outcome. */
export function TriggerFiresHistory({
  orgId,
  addonId,
  instanceId,
  projectId,
  threadId,
  targetKind,
}: {
  orgId: string;
  addonId: string;
  instanceId: string;
  projectId: string;
  threadId: string | null;
  targetKind: AutomationTargetKind;
}) {
  const timeZone = useOrgTimeZone();
  const fires = useQuery(orgAddonTriggerFiresQuery(orgId, addonId, instanceId, HISTORY_LIMIT));
  const triggers = useQuery({
    ...orgAddonTriggersQuery(orgId, addonId),
    enabled: Boolean(orgId && addonId) && targetKind === 'workflow',
  });
  const items = fires.data?.items ?? [];
  const targetView = triggers.data?.items.find((item) => item.instanceId === instanceId);
  const workflowId = targetKind === 'workflow' ? workflowIdOfTarget(targetView?.target) : null;

  if (fires.isPending) {
    return (
      <section className="flex flex-col gap-3">
        <HistoryHeading label="Run history" />
        <div className="flex flex-col gap-3" data-testid="trigger-fires-loading">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      </section>
    );
  }
  if (fires.isError) {
    return (
      <section className="flex flex-col gap-3">
        <HistoryHeading label="Run history" />
        <ErrorNotice
          title="Could not load run history"
          message={fires.error instanceof Error ? fires.error.message : 'Request failed'}
          actions={
            <Button type="button" size="xs" variant="outline" onClick={() => void fires.refetch()}>
              Retry
            </Button>
          }
          testId="trigger-fires-error"
        />
      </section>
    );
  }
  if (items.length === 0) {
    return (
      <section className="flex flex-col gap-3">
        <HistoryHeading label="Run history" />
        <Empty className="border border-border border-dashed" data-testid="trigger-fires-empty">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ZapIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No runs yet</EmptyTitle>
            <EmptyDescription>This automation has not fired yet.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-3">
      <HistoryHeading label="Run history" />
      <div className="flex flex-col gap-3" data-testid="trigger-fires">
        {items.map((fire) => (
          <TriggerFireRow
            key={fire.runKey}
            fire={fire}
            timeZone={timeZone}
            destination={fireDestination({
              orgId,
              projectId,
              threadId,
              targetKind,
              workflowId,
              runId: fire.runId,
            })}
          />
        ))}
      </div>
    </section>
  );
}

function TriggerFireRow({
  fire,
  timeZone,
  destination,
}: {
  fire: TriggerFireLogEntry;
  timeZone: string;
  destination: { to: string; label: string } | null;
}) {
  const label = fireOutcomeLabel(fire.outcome);
  const title = fire.title?.trim() || null;
  const summary = fire.summary?.trim() || null;
  const reason = fire.reason ? fireReasonLabel(fire.reason) : null;
  const hasCustomTitle = title !== null && title !== label;
  const headline = title ?? label;
  return (
    <article
      className="group min-w-0 overflow-hidden rounded-xl border border-border/70 bg-card transition-colors hover:border-border"
      data-testid={`trigger-fire-${fire.runKey}`}
    >
      <header className="flex items-start gap-3 px-4 py-3.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/30 text-muted-foreground transition-colors group-hover:text-foreground/80">
          <ZapIcon className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-3">
            <h3 className="flex min-w-0 flex-1 items-start gap-2 break-words font-semibold text-foreground text-sm leading-5 tracking-[-0.005em]">
              <StatusDot className="mt-1.5" tone={fireOutcomeTone(fire.outcome)} label={label} />
              <span className="min-w-0">{headline}</span>
            </h3>
            <time
              className="flex shrink-0 flex-col items-end gap-0.5 text-right"
              dateTime={new Date(fire.firedAt).toISOString()}
              title={new Date(fire.firedAt).toLocaleString()}
            >
              <span className="font-medium text-[11px] text-foreground/75 tabular-nums leading-4">
                {relativeTimeText(fire.firedAt)}
              </span>
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums leading-3">
                {formatDayTime(fire.firedAt, timeZone)}
              </span>
            </time>
          </div>
          {hasCustomTitle || reason ? (
            <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground leading-4">
              {hasCustomTitle ? (
                <span className="font-medium text-foreground/80">{label}</span>
              ) : null}
              {hasCustomTitle && reason ? (
                <span className="text-muted-foreground/40" aria-hidden>
                  ·
                </span>
              ) : null}
              {reason ? <span className="min-w-0">{reason}</span> : null}
            </div>
          ) : null}
        </div>
      </header>
      {summary ? (
        <div className="border-border/50 border-t px-4 py-3.5">
          <p className="break-words text-foreground/90 text-sm leading-relaxed">{summary}</p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1 border-border/60 border-t px-2 py-1.5">
        {destination ? (
          <Button
            variant="ghost"
            size="xs"
            nativeButton={false}
            render={<Link to={destination.to} />}
            className="text-muted-foreground hover:text-foreground"
          >
            <ArrowUpRightIcon aria-hidden />
            {destination.label}
          </Button>
        ) : null}
        {fire.runId ? (
          <CopyIdButton
            label="Run ID"
            value={fire.runId}
            display={fire.runId.slice(0, 8)}
            className="mx-0 h-6 px-2 text-muted-foreground hover:bg-muted hover:text-foreground"
          />
        ) : null}
        <CopyIdButton
          label="Event key"
          value={fire.runKey}
          className="mx-0 h-6 px-2 text-muted-foreground hover:bg-muted hover:text-foreground"
        />
      </div>
    </article>
  );
}
