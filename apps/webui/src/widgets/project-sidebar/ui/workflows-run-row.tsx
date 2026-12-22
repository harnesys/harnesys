import type { WorkflowRun } from '@harnesys/contracts';
import { ArchiveIcon, ArchiveRestoreIcon, PlayIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { workflowRunLabel, workflowRunOriginLabel } from '@/features/workflows/library';
import { formatRunDurationBetween } from '@/features/workflows/runs/model/run-format';
import { formatDayTime } from '@/shared/lib/format-clock';
import { RowActivityTrailing, workflowRunActivity } from '../model/row-status';
import { isWorkflowRunArchived } from '../model/workflows-section-view';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';

export function WorkflowSidebarRunRow({
  run,
  testId,
  onOpen,
  onToggleArchive,
}: {
  run: WorkflowRun;
  testId: string;
  onOpen: () => void;
  onToggleArchive?: () => void;
}) {
  const timeZone = useOrgTimeZone();
  const duration = formatRunDurationBetween(run.startedAt, run.settledAt, Date.now());
  const version = run.versionNumber === undefined ? null : `v${run.versionNumber}`;
  const archived = isWorkflowRunArchived(run);
  return (
    <SidebarCardRow
      testId={testId}
      archived={archived}
      actionsCount={1}
      dataAttributes={{
        'data-run-id': run.id,
        'data-run-status': run.status,
        'data-archived': archived ? 'true' : 'false',
      }}
      tooltip={`${workflowRunLabel(run)} · ${workflowRunOriginLabel(run.origin)} · ${run.id}`}
      leading={
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_oklab,var(--sidebar-ring)_16%,transparent)] text-[color:var(--sidebar-ring)]">
          <PlayIcon className="size-3.5" aria-hidden="true" />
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
      }
      onClick={onOpen}
    />
  );
}
