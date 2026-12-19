import type { EvalBenchSnapshot } from '@harnesys/contracts';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CopyIcon,
  LinkIcon,
  MoreHorizontalIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

export function EvalBenchPrimaryAction({
  snapshot,
  starting,
  rerunning,
  cancelling,
  archiving,
  onStart,
  onRerun,
  onCancel,
  onRestore,
}: {
  snapshot: EvalBenchSnapshot;
  starting: boolean;
  rerunning: boolean;
  cancelling: boolean;
  archiving: boolean;
  onStart: () => void;
  onRerun: () => void;
  onCancel: () => void;
  onRestore: () => void;
}): ReactNode {
  const { bench, participants } = snapshot;
  const running = bench.status === 'running';
  const archived = (bench.archivedAt ?? null) !== null;
  if (archived) {
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={archiving}
        title="Restore this eval"
        data-testid="eval-restore-bench"
        onClick={onRestore}
      >
        <ArchiveRestoreIcon />
        {archiving ? 'Restoring…' : 'Restore eval'}
      </Button>
    );
  }
  if (running) {
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={cancelling}
        title="Cancel all active runs"
        data-testid="eval-cancel-bench"
        onClick={onCancel}
      >
        <SquareIcon />
        {cancelling ? 'Cancelling…' : 'Cancel all'}
      </Button>
    );
  }
  if (participants.length === 0) {
    return null;
  }
  const hasUnrunParticipant = participants.some((participant) => participant.runs.length === 0);
  if (hasUnrunParticipant) {
    return (
      <Button
        size="sm"
        disabled={starting}
        title="Run every participant that has no run yet"
        data-testid="eval-start-all"
        onClick={onStart}
      >
        <PlayIcon />
        {starting ? 'Starting…' : 'Run all'}
      </Button>
    );
  }
  return (
    <Button
      size="sm"
      disabled={rerunning}
      title="Run every participant again"
      data-testid="eval-start-all"
      onClick={onRerun}
    >
      <PlayIcon />
      {rerunning ? 'Starting…' : 'Run all again'}
    </Button>
  );
}

export function EvalBenchMenu({
  snapshot,
  isFetching,
  onRefresh,
  onCopyLink,
  onDuplicate,
  onReset,
  onDelete,
  onArchive,
  onRestore,
}: {
  snapshot: EvalBenchSnapshot;
  isFetching: boolean;
  onRefresh: () => void;
  onCopyLink: () => void;
  onDuplicate: () => void;
  onReset: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onRestore: () => void;
}) {
  const { bench, participants, experiment } = snapshot;
  const running = bench.status === 'running';
  const archived = (bench.archivedAt ?? null) !== null;
  const hasRuns =
    participants.some((participant) => participant.runs.length > 0) ||
    (experiment?.trialCount ?? 0) > 0;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            title="Eval actions"
            aria-label="Eval actions"
            data-testid="eval-bench-menu"
          />
        }
      >
        <MoreHorizontalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {!running ? (
          <DropdownMenuItem onClick={onDuplicate}>
            <CopyIcon className="size-3.5" />
            Duplicate eval
          </DropdownMenuItem>
        ) : null}
        {!archived && !running ? (
          <DropdownMenuItem onClick={onArchive} data-testid="eval-archive-bench">
            <ArchiveIcon className="size-3.5" />
            Archive eval
          </DropdownMenuItem>
        ) : null}
        {archived ? (
          <DropdownMenuItem onClick={onRestore} data-testid="eval-restore-bench-menu">
            <ArchiveRestoreIcon className="size-3.5" />
            Restore eval
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={onCopyLink}>
          <LinkIcon className="size-3.5" />
          Copy results link
        </DropdownMenuItem>
        <DropdownMenuItem disabled={isFetching} onClick={onRefresh}>
          <RefreshCwIcon className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          {isFetching ? 'Refreshing…' : 'Refresh'}
        </DropdownMenuItem>
        {hasRuns && !running && !archived ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" data-testid="eval-reset-open" onClick={onReset}>
              <RotateCcwIcon className="size-3.5" />
              Clear runs…
            </DropdownMenuItem>
          </>
        ) : null}
        {!running ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              data-testid="eval-delete-open"
              onClick={onDelete}
            >
              <Trash2Icon className="size-3.5" />
              Delete eval…
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
