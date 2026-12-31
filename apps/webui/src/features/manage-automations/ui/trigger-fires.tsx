import type { TriggerFireLogEntry } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ZapIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { orgAddonTriggerFiresQuery } from '@/shared/api/addon-trigger-fires';
import { formatDayTime } from '@/shared/lib/format-clock';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/empty';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Skeleton } from '@/shared/ui/skeleton';
import { StatusDot, type StatusDotTone } from '@/shared/ui/status-dot';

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

const HISTORY_LIMIT = 50;

/** Run history rows for a trigger instance; legacy rows carry a NULL outcome. */
export function TriggerFiresHistory({
  orgId,
  addonId,
  instanceId,
}: {
  orgId: string;
  addonId: string;
  instanceId: string;
}) {
  const timeZone = useOrgTimeZone();
  const fires = useQuery(orgAddonTriggerFiresQuery(orgId, addonId, instanceId, HISTORY_LIMIT));
  const items = fires.data?.items ?? [];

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
      <Card size="sm" className="gap-0 divide-y divide-border/50 py-0" data-testid="trigger-fires">
        {items.map((fire) => (
          <TriggerFireRow key={fire.runKey} fire={fire} timeZone={timeZone} />
        ))}
      </Card>
    </section>
  );
}

function TriggerFireRow({ fire, timeZone }: { fire: TriggerFireLogEntry; timeZone: string }) {
  const label = fireOutcomeLabel(fire.outcome);
  return (
    <article
      className="flex min-w-0 items-start gap-3 px-3.5 py-2.5"
      data-testid={`trigger-fire-${fire.runKey}`}
    >
      <span className="mt-1 flex size-3 shrink-0 items-center justify-center">
        <StatusDot tone={fireOutcomeTone(fire.outcome)} label={label} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 font-medium text-sm leading-5">{label}</span>
          {fire.reason ? (
            <span className="min-w-0 truncate text-muted-foreground text-sm leading-5">
              {fireReasonLabel(fire.reason)}
            </span>
          ) : null}
        </div>
        <div className="text-muted-foreground text-xs">{relativeTimeText(fire.firedAt)}</div>
      </div>
      <time
        className="mt-0.5 shrink-0 whitespace-nowrap text-muted-foreground text-xs tabular-nums"
        dateTime={new Date(fire.firedAt).toISOString()}
        title={new Date(fire.firedAt).toLocaleString()}
      >
        {formatDayTime(fire.firedAt, timeZone)}
      </time>
    </article>
  );
}
