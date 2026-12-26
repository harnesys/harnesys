import type { TriggerFireLogEntry } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { ZapIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { orgAddonTriggerFiresQuery } from '@/shared/api/addon-trigger-fires';
import { formatDayTime } from '@/shared/lib/format-clock';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/empty';
import { ErrorNotice } from '@/shared/ui/error-notice';
import { Skeleton } from '@/shared/ui/skeleton';

const OUTCOME_TONES: Record<string, string> = {
  fired: 'border-live/30 bg-live/10 text-live',
  queued: 'border-status-info/30 bg-status-info/10 text-status-info',
  notified: 'border-live/30 bg-live/10 text-live',
  'script-running': 'border-live/30 bg-live/10 text-live',
  'script-only': 'border-border bg-muted text-muted-foreground',
  busy: 'border-border bg-muted text-muted-foreground',
  suppressed: 'border-status-warn/30 bg-status-warn/10 text-status-warn',
  failed: 'border-destructive/30 bg-destructive/10 text-destructive',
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

export function fireOutcomeTone(outcome: string | null): string {
  if (outcome === null) {
    return 'border-border bg-muted text-muted-foreground';
  }
  return OUTCOME_TONES[outcome] ?? 'border-border bg-muted text-muted-foreground';
}

function fireOutcomeLabel(outcome: string | null): string {
  if (outcome === null) {
    return 'Unknown';
  }
  return OUTCOME_LABELS[outcome] ?? outcome;
}

const HISTORY_LIMIT = 50;

/** Run history cards for a trigger instance; legacy rows carry a NULL outcome. */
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
      <div className="flex flex-col gap-2" data-testid="trigger-fires">
        {items.map((fire) => (
          <TriggerFireCard key={fire.runKey} fire={fire} timeZone={timeZone} />
        ))}
      </div>
    </section>
  );
}

function TriggerFireCard({ fire, timeZone }: { fire: TriggerFireLogEntry; timeZone: string }) {
  return (
    <article
      className="dashboard-glass flex min-w-0 flex-col gap-2 px-3.5 py-3"
      data-testid={`trigger-fire-${fire.runKey}`}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Badge variant="outline" className={cn('font-medium', fireOutcomeTone(fire.outcome))}>
          {fireOutcomeLabel(fire.outcome)}
        </Badge>
        {fire.reason ? (
          <span className="min-w-0 flex-1 truncate text-sm leading-5" title={fire.reason}>
            {fire.reason}
          </span>
        ) : (
          <span className="min-w-0 flex-1 truncate text-muted-foreground text-sm leading-5">
            {fireOutcomeLabel(fire.outcome)}
          </span>
        )}
        <time
          className="shrink-0 text-[11px] text-muted-foreground tabular-nums"
          dateTime={new Date(fire.firedAt).toISOString()}
          title={formatDayTime(fire.firedAt, timeZone)}
        >
          {formatDayTime(fire.firedAt, timeZone)}
        </time>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span>{relativeTimeText(fire.firedAt)}</span>
        {fire.runId ? (
          <span className="min-w-0 truncate font-mono" title={fire.runId}>
            run {fire.runId.slice(0, 8)}
          </span>
        ) : null}
        <span className="min-w-0 truncate font-mono opacity-70" title={fire.runKey}>
          {fire.runKey}
        </span>
      </div>
    </article>
  );
}
