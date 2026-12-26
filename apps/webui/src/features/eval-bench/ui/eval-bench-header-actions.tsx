import type { EvalBenchSnapshot } from '@harnesys/contracts';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CopyIcon,
  LinkIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SquareIcon,
  Trash2Icon,
} from 'lucide-react';
import type { PageHeaderAction } from '@/shared/ui/page-header';

export interface EvalBenchHeaderActionsInput {
  snapshot: EvalBenchSnapshot;
  isFetching: boolean;
  starting: boolean;
  rerunning: boolean;
  cancelling: boolean;
  archiving: boolean;
  onRefresh: () => void;
  onCopyLink: () => void;
  onStart: () => void;
  onRerun: () => void;
  onCancel: () => void;
  onDuplicate: () => void;
  onReset: () => void;
  onDelete: () => void;
  onArchive: () => void;
  onRestore: () => void;
}

export function evalBenchHeaderActions(input: EvalBenchHeaderActionsInput): PageHeaderAction[] {
  return [...primaryAction(input), ...secondaryActions(input), ...dangerActions(input)];
}

function primaryAction({
  snapshot,
  starting,
  rerunning,
  cancelling,
  archiving,
  onStart,
  onRerun,
  onCancel,
  onRestore,
}: EvalBenchHeaderActionsInput): PageHeaderAction[] {
  const { bench, participants } = snapshot;
  const archived = (bench.archivedAt ?? null) !== null;
  if (archived) {
    return [
      {
        id: 'restore',
        label: archiving ? 'Restoring…' : 'Restore eval',
        icon: <ArchiveRestoreIcon />,
        testId: 'eval-restore-bench',
        section: 'primary',
        toolbar: 'button',
        variant: 'outline',
        disabled: archiving,
        onClick: onRestore,
      },
    ];
  }
  if (bench.status === 'running') {
    return [
      {
        id: 'cancel-all',
        label: cancelling ? 'Cancelling…' : 'Cancel all',
        icon: <SquareIcon />,
        testId: 'eval-cancel-bench',
        section: 'primary',
        toolbar: 'button',
        variant: 'outline',
        disabled: cancelling,
        onClick: onCancel,
      },
    ];
  }
  if (participants.length === 0) {
    return [];
  }
  const hasUnrunParticipant = participants.some((participant) => participant.runs.length === 0);
  if (hasUnrunParticipant) {
    return [
      {
        id: 'start-all',
        label: starting ? 'Starting…' : 'Run all',
        icon: <PlayIcon />,
        testId: 'eval-start-all',
        section: 'primary',
        toolbar: 'button',
        variant: 'default',
        disabled: starting,
        onClick: onStart,
      },
    ];
  }
  return [
    {
      id: 'start-all',
      label: rerunning ? 'Starting…' : 'Run all again',
      icon: <PlayIcon />,
      testId: 'eval-start-all',
      section: 'primary',
      toolbar: 'button',
      variant: 'default',
      disabled: rerunning,
      onClick: onRerun,
    },
  ];
}

function secondaryActions({
  snapshot,
  isFetching,
  onRefresh,
  onCopyLink,
  onDuplicate,
  onReset,
  onArchive,
  onRestore,
}: EvalBenchHeaderActionsInput): PageHeaderAction[] {
  const { bench, participants, experiment } = snapshot;
  const running = bench.status === 'running';
  const archived = (bench.archivedAt ?? null) !== null;
  const items: PageHeaderAction[] = [];
  if (!running) {
    items.push({
      id: 'duplicate',
      label: 'Duplicate eval',
      icon: <CopyIcon className="size-3.5" />,
      section: 'secondary',
      onClick: onDuplicate,
    });
  }
  if (!archived && !running) {
    items.push({
      id: 'archive',
      label: 'Archive eval',
      icon: <ArchiveIcon className="size-3.5" />,
      testId: 'eval-archive-bench',
      section: 'secondary',
      onClick: onArchive,
    });
  }
  if (archived) {
    items.push({
      id: 'restore-menu',
      label: 'Restore eval',
      icon: <ArchiveRestoreIcon className="size-3.5" />,
      testId: 'eval-restore-bench-menu',
      section: 'secondary',
      onClick: onRestore,
    });
  }
  items.push(
    {
      id: 'copy-link',
      label: 'Copy results link',
      icon: <LinkIcon className="size-3.5" />,
      section: 'secondary',
      onClick: onCopyLink,
    },
    {
      id: 'refresh',
      label: isFetching ? 'Refreshing…' : 'Refresh',
      icon: <RefreshCwIcon className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`} />,
      section: 'secondary',
      disabled: isFetching,
      onClick: onRefresh,
    },
  );
  const hasRuns =
    participants.some((participant) => participant.runs.length > 0) ||
    (experiment?.trialCount ?? 0) > 0;
  if (hasRuns && !running && !archived) {
    items.push({
      id: 'reset',
      label: 'Clear runs…',
      icon: <RotateCcwIcon className="size-3.5" />,
      testId: 'eval-reset-open',
      section: 'secondary',
      onClick: onReset,
    });
  }
  return items;
}

function dangerActions({ snapshot, onDelete }: EvalBenchHeaderActionsInput): PageHeaderAction[] {
  if (snapshot.bench.status === 'running') {
    return [];
  }
  return [
    {
      id: 'delete',
      label: 'Delete eval…',
      icon: <Trash2Icon className="size-3.5" />,
      testId: 'eval-delete-open',
      section: 'danger',
      onClick: onDelete,
    },
  ];
}
