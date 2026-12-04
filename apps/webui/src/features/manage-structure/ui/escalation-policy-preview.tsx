import { useQuery } from '@tanstack/react-query';
import { RefreshCwIcon } from 'lucide-react';
import { ActorAvatar } from '@/entities/actor';
import {
  escalationPolicyPreviewQuery,
  escalationStepActionLabel,
  formatEscalationOffset,
} from '@/entities/escalation';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';

export function EscalationPolicyPreview({ orgId, policyId }: { orgId: string; policyId: string }) {
  const preview = useQuery({
    ...escalationPolicyPreviewQuery(orgId, policyId),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  return (
    <div className="flex flex-col gap-2" data-testid="escalation-policy-preview">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <p className="font-medium text-sm">Resolved targets</p>
          <p className="text-[11px] text-muted-foreground leading-snug">
            Resolved against the current structure for the saved policy.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={preview.isFetching}
          onClick={() => void preview.refetch()}
        >
          <RefreshCwIcon />
          Refresh
        </Button>
      </div>
      {preview.isPending ? (
        <p className="text-muted-foreground text-xs">Resolving targets...</p>
      ) : null}
      {preview.isError ? (
        <SettingsErrorBanner
          message={
            preview.error instanceof Error ? preview.error.message : 'Could not resolve targets'
          }
          onRetry={() => void preview.refetch()}
          testId="escalation-policy-preview-error"
        />
      ) : null}
      {preview.data ? (
        <ol className="flex flex-col gap-1.5">
          {preview.data.steps.map((row) => (
            <li
              key={row.step.id}
              className="flex min-w-0 flex-col gap-1 rounded-md border border-border/40 px-2.5 py-2"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] text-muted-foreground">
                  STEP {row.step.position + 1}
                </span>
                <span className="font-medium text-xs">{escalationStepActionLabel(row.step)}</span>
                <RowChip tone="neutral">{formatEscalationOffset(row.step.afterMinutes)}</RowChip>
              </div>
              {row.status === 'subject-required' ? (
                <p className="text-muted-foreground text-xs leading-snug">
                  Needs an issue subject{row.reason ? `: ${row.reason}` : '.'}
                </p>
              ) : null}
              {row.status !== 'subject-required' && row.targets.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  {row.targets.map((actor) => (
                    <span key={actor.id} className="flex min-w-0 items-center gap-1.5">
                      <ActorAvatar actor={actor} size="xs" />
                      <span className="truncate text-xs">{actor.displayName}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {actor.kind === 'agent' ? 'agent' : 'person'}
                      </span>
                    </span>
                  ))}
                </div>
              ) : null}
              {row.status === 'unresolved' ? (
                <p className="text-status-warn text-xs leading-snug">
                  No target resolves now{row.reason ? `: ${row.reason}` : '.'} Later steps still
                  run.
                </p>
              ) : null}
              {row.status === 'resolved' && row.targets.length === 0 ? (
                <p className="text-muted-foreground text-xs leading-snug">
                  This step changes status only; no recipient is needed.
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
