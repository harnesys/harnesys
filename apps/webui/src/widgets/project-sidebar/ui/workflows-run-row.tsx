import {
  isTerminalWorkflowRunStatus,
  type WorkflowRun,
  type WorkflowRunStatus,
} from '@harnesys/contracts';
import { ArchiveIcon, ArchiveRestoreIcon, PlayIcon, Trash2Icon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import {
  workflowRunLabel,
  workflowRunOriginLabel,
} from '@/features/workflows/library/model/workflow-library';
import { formatRunDurationBetween } from '@/features/workflows/runs/model/run-format';
import { useRunNow } from '@/features/workflows/runs/ui/use-run-now';
import { formatDayTime } from '@/shared/lib/format-clock';
import { RowActivityTrailing, workflowRunActivity } from '../model/row-status';
import { isWorkflowRunArchived } from '../model/workflows-section-view';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';

function runStatusAvatarClass(status: WorkflowRunStatus): string {
  switch (status) {
    case 'running':
      return 'bg-live/15 text-live';
    case 'waiting':
    case 'waiting_capacity':
      return 'bg-status-warn/15 text-status-warn';
    case 'failed':
    case 'timeout':
      return 'bg-destructive/15 text-destructive';
    case 'paused':
    case 'queued':
      return 'bg-muted text-muted-foreground';
    case 'completed':
    case 'cancelled':
      return 'bg-muted/60 text-muted-foreground';
  }
}

export function WorkflowSidebarRunRow({
  run,
  testId,
  selected = false,
  onOpen,
  onToggleArchive,
  onDelete,
}: {
  run: WorkflowRun;
  testId: string;
  selected?: boolean;
  onOpen: () => void;
  onToggleArchive?: () => void;
  onDelete?: () => void;
}) {
  const timeZone = useOrgTimeZone();
  const now = useRunNow(!isTerminalWorkflowRunStatus(run.status));
  const duration = formatRunDurationBetween(run.startedAt, run.settledAt, now);
  const version = run.versionNumber === undefined ? null : `v${run.versionNumber}`;
  const archived = isWorkflowRunArchived(run);
  return (
    <SidebarCardRow
      testId={testId}
      archived={archived}
      selected={selected}
      actionsCount={onDelete !== undefined && archived ? 2 : 1}
      dataAttributes={{
        'data-run-id': run.id,
        'data-run-status': run.status,
        'data-archived': archived ? 'true' : 'false',
      }}
      tooltip={`${workflowRunLabel(run)} · ${workflowRunOriginLabel(run.origin)} · ${run.id}`}
      buttonClassName="gap-x-2 py-1"
      leading={
        <span
          className={`inline-flex size-7 shrink-0 items-center justify-center rounded-full ${runStatusAvatarClass(run.status)}`}
        >
          <PlayIcon className="size-3 fill-current" aria-hidden="true" />
        </span>
      }
      title={workflowRunLabel(run)}
      meta={formatDayTime(run.createdAt, timeZone)}
      metaRight={
        <span className="flex shrink-0 items-center gap-1.5">
          <RowActivityTrailing activity={workflowRunActivity(run)} />
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
            {version === null ? duration : `${version} · ${duration}`}
          </span>
        </span>
      }
      actions={
        <>
          <SidebarCardAction
            label={archived ? 'Restore workflow run' : 'Archive workflow run'}
            icon={archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            data-testid={
              archived ? `workflow-run-restore-${run.id}` : `workflow-run-archive-${run.id}`
            }
            onClick={(event) => {
              event.stopPropagation();
              onToggleArchive?.();
            }}
          />
          {onDelete !== undefined && archived ? (
            <SidebarCardAction
              label="Delete workflow run permanently"
              icon={<Trash2Icon />}
              destructive
              data-testid={`workflow-run-delete-permanent-${run.id}`}
              onClick={(event) => {
                event.stopPropagation();
                onDelete();
              }}
            />
          ) : null}
        </>
      }
      onClick={onOpen}
    />
  );
}
