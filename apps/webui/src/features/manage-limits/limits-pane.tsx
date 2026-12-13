import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCwIcon } from 'lucide-react';
import { useEffect } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { watchDeskEvents } from '@/shared/api';
import { capacityMatrixQuery, capacityMatrixQueryKey } from '@/shared/api/capacity';
import { watchThreadEvents } from '@/shared/api/events';
import { formatClockSeconds } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { RowListSkeleton, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { SettingsPageHead, SettingsPanel } from '@/shared/ui/settings-page';
import { hasConfiguredLimit, limitTables } from './model/limit-groups';
import { LimitsTable } from './ui/limits-table';

const RUN_LIFECYCLE_EVENTS = new Set([
  'run.started',
  'run.completed',
  'run.failed',
  'run.cancelled',
]);

export function LimitsPane({ orgId }: { orgId: string }) {
  const queryClient = useQueryClient();
  const timeZone = useOrgTimeZone();
  const matrix = useQuery(capacityMatrixQuery(orgId));
  useEffect(() => {
    const invalidate = () => {
      void queryClient.invalidateQueries({ queryKey: capacityMatrixQueryKey(orgId) });
    };
    const stopDesk = watchDeskEvents(orgId, (event) => {
      if (event.type === 'issue') {
        if (event.change !== 'comment' && event.change !== 'attachment') {
          invalidate();
        }
        return;
      }
      if (
        event.type === 'agent' ||
        event.type === 'agent-deleted' ||
        event.type === 'issue-board' ||
        event.type === 'issue-board-deleted'
      ) {
        invalidate();
      }
    });
    const stopThreads = watchThreadEvents(orgId, (frame) => {
      if (frame.events.some((event) => RUN_LIFECYCLE_EVENTS.has(event.type))) {
        invalidate();
      }
    });
    return () => {
      stopDesk();
      stopThreads();
    };
  }, [orgId, queryClient]);
  const items = matrix.data?.items ?? [];
  const tables = limitTables(items);
  const refresh = (
    <div className="flex items-center gap-3">
      {matrix.data === undefined ? null : (
        <span className="text-muted-foreground text-xs" data-testid="limits-as-of">
          as of {formatClockSeconds(matrix.dataUpdatedAt, timeZone)}
        </span>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        disabled={matrix.isFetching}
        data-testid="limits-refresh"
        onClick={() => void matrix.refetch()}
      >
        <RotateCwIcon className="size-3.5" />
        {matrix.isFetching ? 'Refreshing...' : 'Refresh'}
      </Button>
    </div>
  );
  return (
    <div className="flex w-full flex-col gap-6" data-testid="limits-pane">
      <SettingsPageHead
        title="Limits"
        description="The effective run limit is the lowest of the organization, board, column and agent limits. The effective LLM limit is the lower of the provider and model limits, and LLM counts are concurrent completion requests only."
        actions={refresh}
      />
      {matrix.isLoading ? <RowListSkeleton rows={5} testId="limits-loading" /> : null}
      {matrix.isError ? (
        <SettingsErrorBanner
          message={
            matrix.error instanceof Error
              ? matrix.error.message
              : 'Could not load the limits matrix'
          }
          onRetry={() => void matrix.refetch()}
          testId="limits-error"
        />
      ) : null}
      {matrix.data !== undefined ? (
        <>
          {hasConfiguredLimit(items) ? null : (
            <div
              className="rounded-md border bg-muted/30 px-3 py-2 text-muted-foreground text-sm"
              data-testid="limits-none-configured"
            >
              No limits configured — run starts are never queued on capacity.
            </div>
          )}
          <SettingsPanel
            title="Runs"
            description="One slot per admitted root run — card runs, chats, automations and retries — from admission until it reaches a terminal status; child, compaction and resume runs take no slot, and a run waiting for input keeps its slot."
            testId="limits-runs"
          >
            <LimitsTable
              orgId={orgId}
              groups={tables.runs}
              withQueued={true}
              testId="limits-table-runs"
            />
          </SettingsPanel>
          <SettingsPanel
            title="LLM calls"
            description="Concurrent completion requests per provider and per model. Embeddings, image, speech and transcription calls are not counted."
            testId="limits-llm"
          >
            <LimitsTable
              orgId={orgId}
              groups={tables.llm}
              withQueued={false}
              testId="limits-table-llm"
            />
          </SettingsPanel>
        </>
      ) : null}
    </div>
  );
}
