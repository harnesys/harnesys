import type { EscalationIssuePreview } from '@harnesys/contracts';
import { ChevronRightIcon, TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { ActorAvatar } from '@/entities/actor';
import {
  escalationEventLabel,
  escalationStepActionLabel,
  escalationStepDueAt,
  formatEscalationOffset,
} from '@/entities/escalation';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { useCurrentUserQuery } from '@/shared/api/sessions';
import { studioPath } from '@/shared/config/routes';
import { formatDateTime } from '@/shared/lib/format-clock';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/ui/collapsible';
import { SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { Skeleton } from '@/shared/ui/skeleton';
import { useIssueEscalationPreview } from '../model/use-issue-escalation';
import { IssueEscalationDialog } from './issue-escalation-dialog';
import { IssueEscalationHistory } from './issue-escalation-history';

export interface IssueEscalationBannerProps {
  orgId: string;
  issueId: string;
  onReassign?: () => void;
  onEscalated?: () => void;
}

export function IssueEscalationBanner({
  orgId,
  issueId,
  onReassign,
  onEscalated,
}: IssueEscalationBannerProps) {
  const me = useCurrentUserQuery({ orgId });
  const canRead = me.data?.capabilities.includes('desk.read') ?? false;
  const canEscalate = me.data?.capabilities.includes('desk.write') ?? false;
  const preview = useIssueEscalationPreview(orgId, issueId, canEscalate);
  const [dialogOpen, setDialogOpen] = useState(false);
  const openDialog = () => {
    void preview.refetch();
    setDialogOpen(true);
  };

  if (me.isPending) {
    return <Skeleton className="h-16 rounded-lg" />;
  }
  if (me.isError) {
    return (
      <SettingsErrorBanner
        message={me.error instanceof Error ? me.error.message : 'Could not load your capabilities'}
        onRetry={() => void me.refetch()}
        testId="issue-escalation-capabilities-error"
      />
    );
  }
  if (!canRead) {
    return (
      <p className="rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-muted-foreground text-xs leading-snug">
        Escalation details need the desk.read capability.
      </p>
    );
  }

  const data = preview.data ?? null;
  const showReassign =
    canEscalate &&
    data !== null &&
    data.step === null &&
    data.options.includes('reassign') &&
    onReassign !== undefined;

  return (
    <section
      className="flex flex-col gap-2 rounded-lg border border-status-warn/40 bg-status-warn/5 px-3 py-3"
      data-testid="issue-escalation-banner"
    >
      <header className="flex items-center gap-2">
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-status-warn/15 text-status-warn">
          <TriangleAlertIcon className="size-3.5" />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium text-sm">Escalation</span>
        {canEscalate && data?.event ? (
          <RowChip tone="neutral">{escalationEventLabel(data.event)}</RowChip>
        ) : null}
        {showReassign ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="bg-background"
            data-testid="issue-escalation-reassign"
            onClick={onReassign}
          >
            Reassign
          </Button>
        ) : null}
        {canEscalate && !showReassign ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="bg-background"
            data-testid="issue-escalation-open"
            onClick={openDialog}
          >
            Escalate
          </Button>
        ) : null}
      </header>
      {canEscalate ? (
        <BannerContent
          data={data}
          isPending={preview.isPending}
          error={preview.isError ? preview.error : null}
          onRetry={() => void preview.refetch()}
          orgId={orgId}
          canEscalate={canEscalate}
          onPreview={openDialog}
        />
      ) : (
        <p className="text-[11px] text-muted-foreground leading-snug">
          Escalation preview needs the desk.write capability. Fired escalation history is still
          visible below.
        </p>
      )}
      <IssueEscalationHistory orgId={orgId} issueId={issueId} />
      {dialogOpen && canEscalate ? (
        <IssueEscalationDialog
          orgId={orgId}
          issueId={issueId}
          onOpenChange={(open) => {
            if (!open) {
              setDialogOpen(false);
            }
          }}
          onReassign={onReassign}
          onEscalated={onEscalated}
        />
      ) : null}
    </section>
  );
}

function BannerContent({
  data,
  isPending,
  error,
  onRetry,
  orgId,
  canEscalate,
  onPreview,
}: {
  data: EscalationIssuePreview | null;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  orgId: string;
  canEscalate: boolean;
  onPreview: () => void;
}) {
  const timeZone = useOrgTimeZone();
  if (isPending) {
    return <Skeleton className="h-10 rounded-md" />;
  }
  if (error) {
    return (
      <SettingsErrorBanner
        message={error instanceof Error ? error.message : 'Could not preview the escalation'}
        onRetry={onRetry}
        testId="issue-escalation-preview-error"
      />
    );
  }
  if (!data) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      {data.step ? (
        <NextStepCard data={data} timeZone={timeZone} />
      ) : (
        <p className="text-status-warn text-xs" data-testid="issue-escalation-status">
          {data.event === null ? 'No escalation applies right now' : 'No pending escalation step'}
        </p>
      )}
      {data.step && !data.anchorAt ? (
        <p className="text-[11px] text-muted-foreground">
          Policy · {data.policy ? data.policy.name : 'No applicable policy'}
        </p>
      ) : (
        <Collapsible className="group/policy">
          <CollapsibleTrigger
            className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            data-testid="issue-escalation-policy-trigger"
          >
            <ChevronRightIcon
              className="size-3 shrink-0 transition-transform group-data-[open]/policy:rotate-90"
              aria-hidden="true"
            />
            <span className="shrink-0">Policy details</span>
            <span className="truncate">
              · {data.policy ? data.policy.name : 'No applicable policy'}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-1.5 flex flex-col gap-2">
              {data.anchorAt ? (
                <p className="text-[11px] text-muted-foreground">
                  anchor {relativeTimeText(data.anchorAt)}
                </p>
              ) : null}
              {data.step ? null : (
                <NoStepNotice
                  data={data}
                  orgId={orgId}
                  canEscalate={canEscalate}
                  onPreview={onPreview}
                />
              )}
            </div>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}

function NextStepCard({ data, timeZone }: { data: EscalationIssuePreview; timeZone: string }) {
  const step = data.step;
  if (!step) {
    return null;
  }
  const dueAt = escalationStepDueAt(data.anchorAt, step);
  const targetBlocked = step.action.kind !== 'set_status' && data.targets.length === 0;
  return (
    <div
      className="flex flex-col gap-1.5 rounded-md border border-border/50 bg-background/60 px-2.5 py-2"
      data-testid="issue-escalation-next-step"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-[10px] text-muted-foreground">
          STEP {step.position + 1}
        </span>
        <span className="font-medium text-xs">{escalationStepActionLabel(step)}</span>
        <RowChip tone="neutral">{formatEscalationOffset(step.afterMinutes)}</RowChip>
        {dueAt ? (
          <span className="text-[10px] text-muted-foreground">
            due {relativeTimeText(dueAt.toISOString())} ·{' '}
            {formatDateTime(dueAt.toISOString(), timeZone)}
          </span>
        ) : null}
      </div>
      {data.targets.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {data.targets.map((actor) => (
            <span key={actor.id} className="flex min-w-0 items-center gap-1.5">
              <ActorAvatar actor={actor} size="xs" />
              <span className="truncate text-xs">{actor.displayName}</span>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-[11px] text-status-warn leading-snug">
          {targetBlocked
            ? (data.reason ?? 'No target resolves for this step right now.')
            : 'This step changes status only.'}
        </p>
      )}
      {data.reason && data.targets.length > 0 ? (
        <p className="text-[11px] text-muted-foreground leading-snug">{data.reason}</p>
      ) : null}
      {data.advance ? (
        <p className="text-[11px] text-status-warn leading-snug">
          Advance available: step {data.advance.step.position + 1} can fire by skipping{' '}
          {data.advance.skippedStepPositions.map((position) => `step ${position + 1}`).join(', ')}.
        </p>
      ) : null}
    </div>
  );
}

function NoStepNotice({
  data,
  orgId,
  canEscalate,
  onPreview,
}: {
  data: EscalationIssuePreview;
  orgId: string;
  canEscalate: boolean;
  onPreview: () => void;
}) {
  return (
    <SettingsWarnBanner
      title={data.event === null ? 'No escalation applies right now' : 'No pending escalation step'}
      testId="issue-escalation-no-step"
    >
      <p>{data.reason ?? 'No escalation step is pending for this issue.'}</p>
      {data.options.includes('reassign') ? (
        <p className="mt-1">Reassign the issue or wait for new activity to re-arm escalation.</p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {canEscalate ? (
          <Button type="button" variant="ghost" size="xs" onClick={onPreview}>
            Preview escalation
          </Button>
        ) : null}
        <Link
          to={studioPath.settings(orgId, 'escalations')}
          className="text-[11px] text-muted-foreground underline-offset-2 hover:underline"
        >
          Open escalation policies
        </Link>
      </div>
    </SettingsWarnBanner>
  );
}
