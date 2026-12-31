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
      <section className="flex flex-col gap-2">
        <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
          Run history
        </h2>
        <div className="flex flex-col gap-2" data-testid="trigger-fires-loading">
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
        </div>
      </section>
    );
  }
  if (fires.isError) {
    return (
      <section className="flex flex-col gap-2">
        <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
          Run history
        </h2>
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
      <section className="flex flex-col gap-2">
        <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
          Run history
        </h2>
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
    <section className="flex flex-col gap-2">
      <h2 className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
        Run history
      </h2>
      <div className="flex flex-col gap-4" data-testid="trigger-fires">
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
  return (
    <article
      className="flex min-w-0 items-start gap-3 rounded-xl bg-card/50 px-4 py-3.5 transition-colors hover:bg-card/70"
      data-testid={`trigger-fire-${fire.runKey}`}
    >
      <span className="mt-1 flex size-3 shrink-0 items-center justify-center">
        <StatusDot tone={fireOutcomeTone(fire.outcome)} label={label} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="shrink-0 font-medium text-sm leading-5">{label}</span>
              {fire.reason ? (
                <span className="min-w-0 truncate text-muted-foreground text-sm leading-5">
                  {fireReasonLabel(fire.reason)}
                </span>
              ) : null}
            </div>
            {title ? <div className="mt-1 break-words text-sm leading-snug">{title}</div> : null}
            {summary ? (
              <p className="mt-0.5 line-clamp-2 break-words text-muted-foreground text-xs leading-relaxed">
                {summary}
              </p>
            ) : null}
          </div>
          {destination ? (
            <Button
              variant="ghost"
              size="icon-xs"
              nativeButton={false}
              render={<Link to={destination.to} />}
              aria-label={destination.label}
              title={destination.label}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <ArrowUpRightIcon aria-hidden />
            </Button>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground text-xs">
          <time
            className="shrink-0 tabular-nums"
            dateTime={new Date(fire.firedAt).toISOString()}
            title={new Date(fire.firedAt).toLocaleString()}
          >
            {formatDayTime(fire.firedAt, timeZone)}
          </time>
          <span className="shrink-0">{relativeTimeText(fire.firedAt)}</span>
          {fire.runId ? (
            <CopyIdButton label="Run ID" value={fire.runId} display={fire.runId.slice(0, 8)} />
          ) : null}
          <CopyIdButton label="Event key" value={fire.runKey} />
        </div>
      </div>
    </article>
  );
}
