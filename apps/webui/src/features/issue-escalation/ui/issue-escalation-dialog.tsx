import type { EscalationIssuePreview } from '@harnesys/contracts';
import { TriangleAlertIcon } from 'lucide-react';
import { useState } from 'react';
import { ActorAvatar } from '@/entities/actor';
import {
  escalationActionKindLabel,
  escalationEventLabel,
  escalationStepActionLabel,
  escalationStepDueAt,
  formatEscalationOffset,
} from '@/entities/escalation';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDateTime } from '@/shared/lib/format-clock';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { SettingsErrorBanner, SettingsWarnBanner } from '@/shared/ui/settings-kit';
import { useEscalateIssue, useIssueEscalationPreview } from '../model/use-issue-escalation';

export function IssueEscalationDialog({
  orgId,
  issueId,
  onOpenChange,
  onReassign,
  onEscalated,
}: {
  orgId: string;
  issueId: string;
  onOpenChange: (open: boolean) => void;
  onReassign?: () => void;
  onEscalated?: () => void;
}) {
  const preview = useIssueEscalationPreview(orgId, issueId);
  const escalate = useEscalateIssue(orgId, issueId, onEscalated);
  const [error, setError] = useState<string | null>(null);
  const data = preview.data ?? null;
  const advance = data?.advance ?? null;
  const targetBlocked =
    data !== null &&
    data.step !== null &&
    data.step.action.kind !== 'set_status' &&
    data.targets.length === 0;
  const fire = () => {
    if (!data || data.step === null || targetBlocked) {
      return;
    }
    setError(null);
    escalate.mutate(undefined, {
      onSuccess: () => onOpenChange(false),
      onError: (err: unknown) => {
        setError(err instanceof Error ? err.message : 'Could not fire the escalation step');
      },
    });
  };
  const advanceFire = () => {
    if (!data || advance === null) {
      return;
    }
    setError(null);
    escalate.mutate(
      { advance: true },
      {
        onSuccess: () => onOpenChange(false),
        onError: (err: unknown) => {
          setError(err instanceof Error ? err.message : 'Could not advance the escalation step');
        },
      },
    );
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="issue-escalation-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TriangleAlertIcon className="size-4 text-status-warn" />
            Escalate issue
          </DialogTitle>
          <DialogDescription>
            Preview the next escalation step. Nothing fires until you confirm.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <DialogPreview
            data={data}
            isPending={preview.isPending}
            error={preview.isError ? preview.error : null}
            onRetry={() => void preview.refetch()}
          />
          {error ? (
            <SettingsErrorBanner message={error} testId="issue-escalation-dialog-error" />
          ) : null}
        </DialogBody>
        <DialogFooter>
          {onReassign && data && data.step === null ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                onOpenChange(false);
                onReassign();
              }}
            >
              Reassign
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {advance ? (
            <Button
              type="button"
              variant="secondary"
              disabled={escalate.isPending || preview.isFetching || preview.isError}
              data-testid="issue-escalation-advance"
              onClick={advanceFire}
            >
              {escalate.isPending ? 'Advancing...' : `Advance to step ${advance.step.position + 1}`}
            </Button>
          ) : null}
          <Button
            type="button"
            disabled={
              !data ||
              data.step === null ||
              targetBlocked ||
              escalate.isPending ||
              preview.isFetching ||
              preview.isError
            }
            data-testid="issue-escalation-confirm"
            onClick={fire}
          >
            {escalate.isPending ? 'Firing...' : 'Fire next step'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DialogPreview({
  data,
  isPending,
  error,
  onRetry,
}: {
  data: EscalationIssuePreview | null;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (isPending) {
    return <p className="text-muted-foreground text-sm">Resolving the next step...</p>;
  }
  if (error) {
    return (
      <SettingsErrorBanner
        message={error instanceof Error ? error.message : 'Could not preview the escalation'}
        onRetry={onRetry}
        testId="issue-escalation-dialog-preview-error"
      />
    );
  }
  if (!data) {
    return null;
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-medium text-sm">{data.policy?.name ?? 'No applicable policy'}</span>
        {data.event ? <RowChip tone="neutral">{escalationEventLabel(data.event)}</RowChip> : null}
      </div>
      {data.step ? <DialogStepCard data={data} /> : <DialogNoStep data={data} />}
    </div>
  );
}

function DialogStepCard({ data }: { data: EscalationIssuePreview }) {
  const timeZone = useOrgTimeZone();
  const step = data.step;
  if (!step) {
    return null;
  }
  const dueAt = escalationStepDueAt(data.anchorAt, step);
  const targetBlocked = step.action.kind !== 'set_status' && data.targets.length === 0;
  return (
    <div className="flex flex-col gap-2 rounded-lg border px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-[10px] text-muted-foreground">
          STEP {step.position + 1}
        </span>
        <span className="font-medium text-sm">{escalationStepActionLabel(step)}</span>
        <RowChip tone="neutral">{formatEscalationOffset(step.afterMinutes)}</RowChip>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground text-xs">Targets</p>
        {data.targets.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {data.targets.map((actor) => (
              <span key={actor.id} className="flex items-center gap-1.5">
                <ActorAvatar actor={actor} size="xs" />
                <span className="text-xs">{actor.displayName}</span>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-status-warn text-xs">
            {targetBlocked
              ? (data.reason ?? 'No target resolves right now.')
              : 'This step changes status only.'}
          </p>
        )}
      </div>
      {dueAt ? (
        <p className="text-[11px] text-muted-foreground">
          {escalationActionKindLabel(step.action.kind)} is due{' '}
          {relativeTimeText(dueAt.toISOString())} ({formatDateTime(dueAt.toISOString(), timeZone)}).
          Firing now ignores the due time.
        </p>
      ) : null}
      {data.reason && data.targets.length > 0 ? (
        <p className="text-[11px] text-muted-foreground">{data.reason}</p>
      ) : null}
      {targetBlocked ? (
        <p className="text-destructive text-xs">
          This step resolves to nobody. {data.advance ? 'Advance past it, or edit' : 'Edit'} the
          policy or reassign the issue instead.
        </p>
      ) : null}
      {data.advance ? (
        <div className="flex flex-col gap-1 rounded-md border border-status-warn/40 bg-status-warn/5 px-2 py-1.5">
          <p className="text-status-warn text-xs leading-snug">
            Step {data.advance.step.position + 1} can fire now by skipping{' '}
            {data.advance.skippedStepPositions.map((position) => `step ${position + 1}`).join(', ')}
            . Skipped steps are recorded in the audit trail and never fire for this anchor.
          </p>
          {data.advance.targets.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {data.advance.targets.map((actor) => (
                <span key={actor.id} className="flex items-center gap-1.5">
                  <ActorAvatar actor={actor} size="xs" />
                  <span className="text-xs">{actor.displayName}</span>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function DialogNoStep({ data }: { data: EscalationIssuePreview }) {
  return (
    <SettingsWarnBanner title="No pending escalation step" testId="issue-escalation-dialog-no-step">
      <p>{data.reason ?? 'Every step for the current anchor has already fired.'}</p>
      <p className="mt-1">Reassign the issue or edit the policy to re-arm escalation.</p>
    </SettingsWarnBanner>
  );
}
