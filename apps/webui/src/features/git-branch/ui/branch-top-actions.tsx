import {
  DownloadIcon,
  GitBranchPlusIcon,
  GitCommitHorizontalIcon,
  GitCommitVerticalIcon,
  GitForkIcon,
  Loader2Icon,
  RefreshCwIcon,
  UploadIcon,
} from 'lucide-react';
import type { GitCheckoutScope } from '@/shared/api/git';
import {
  openCheckoutRefDialog,
  openNewBranchDialog,
  openNewWorktreeDialog,
} from '../model/branch-action-dialogs';
import type { PendingState } from '../model/branch-menu-types';

interface BranchTopActionsProps {
  sourceId: string;
  worktreeId?: string;
  scope?: GitCheckoutScope;
  query: string;
  hasRemote: boolean;
  hasTarget: boolean;
  pending: PendingState | null;
  onBeforeAction: () => void;
  onUpdate: () => void;
  onPush: () => void;
  onFetch: () => void;
  onCommit?: () => void;
}

interface TopActionItem {
  id: string;
  label: string;
  icon: typeof DownloadIcon;
  disabled: boolean;
  reason?: string;
  onSelect: () => void;
}

const NO_REMOTE = 'No remote configured';
const NO_TARGET = 'Checkout is not ready';

export function BranchTopActions({
  sourceId,
  worktreeId,
  scope,
  query,
  hasRemote,
  hasTarget,
  pending,
  onBeforeAction,
  onUpdate,
  onPush,
  onFetch,
  onCommit,
}: BranchTopActionsProps) {
  const groups = buildGroups({
    sourceId,
    ...(worktreeId ? { worktreeId } : {}),
    ...(scope ? { scope } : {}),
    hasRemote,
    hasTarget,
    busy: pending !== null,
    onBeforeAction,
    onUpdate,
    onPush,
    onFetch,
    ...(onCommit ? { onCommit } : {}),
  });
  const normalized = query.trim().toLowerCase();
  const filtered = groups
    .map((group) =>
      group.filter((item) => !normalized || item.label.toLowerCase().includes(normalized)),
    )
    .filter((group) => group.length > 0);
  if (filtered.length === 0) {
    return null;
  }
  return (
    <div className="shrink-0 border-border/60 border-b p-1">
      {filtered.map((group, groupIndex) => (
        <div key={`top-action-group-${groupIndex}`} className="flex flex-col">
          {groupIndex > 0 ? <div className="my-1 h-px bg-border/60" /> : null}
          {group.map((item) => (
            <TopActionButton
              key={item.id}
              item={item}
              pending={pending?.refKey === 'top' && pending.actionId === item.id}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

function TopActionButton({ item, pending }: { item: TopActionItem; pending: boolean }) {
  const Icon = item.icon;
  return (
    <button
      type="button"
      data-git-menu-item="true"
      disabled={item.disabled}
      title={item.reason ?? item.label}
      onClick={() => {
        if (!item.disabled) {
          item.onSelect();
        }
      }}
      className="flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] outline-none transition-colors hover:bg-muted/60 focus:bg-muted/70 focus-visible:bg-muted/70 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {pending ? <Loader2Icon className="size-3 shrink-0 animate-spin" /> : null}
    </button>
  );
}

function buildGroups(input: {
  sourceId: string;
  worktreeId?: string;
  scope?: GitCheckoutScope;
  hasRemote: boolean;
  hasTarget: boolean;
  busy: boolean;
  onBeforeAction: () => void;
  onUpdate: () => void;
  onPush: () => void;
  onFetch: () => void;
  onCommit?: () => void;
}): TopActionItem[][] {
  const {
    sourceId,
    worktreeId,
    scope,
    hasRemote,
    hasTarget,
    busy,
    onBeforeAction,
    onUpdate,
    onPush,
    onFetch,
    onCommit,
  } = input;
  const update = actionUnavailable(hasTarget, hasRemote);
  const push = actionUnavailable(hasTarget, hasRemote);
  const targetReason = hasTarget ? undefined : NO_TARGET;
  const commitDisabled = busy || onCommit === undefined;
  return [
    [
      {
        id: 'update-project',
        label: 'Update Project...',
        icon: DownloadIcon,
        disabled: busy || update !== undefined,
        ...(update ? { reason: update } : {}),
        onSelect: onUpdate,
      },
      {
        id: 'commit',
        label: 'Commit...',
        icon: GitCommitVerticalIcon,
        disabled: commitDisabled,
        ...(onCommit ? {} : { reason: 'Commit is available in the source control panel' }),
        onSelect: () => onCommit?.(),
      },
      {
        id: 'push',
        label: 'Push...',
        icon: UploadIcon,
        disabled: busy || push !== undefined,
        ...(push ? { reason: push } : {}),
        onSelect: onPush,
      },
      {
        id: 'fetch',
        label: 'Fetch',
        icon: RefreshCwIcon,
        disabled: busy || push !== undefined,
        ...(push ? { reason: push } : {}),
        onSelect: onFetch,
      },
    ],
    [
      {
        id: 'new-branch',
        label: 'New Branch...',
        icon: GitBranchPlusIcon,
        disabled: busy,
        onSelect: () => {
          onBeforeAction();
          void openNewBranchDialog({
            sourceId,
            ...(worktreeId ? { worktreeId } : {}),
          });
        },
      },
      {
        id: 'new-worktree',
        label: 'New Worktree...',
        icon: GitForkIcon,
        disabled: busy,
        onSelect: () => {
          onBeforeAction();
          void openNewWorktreeDialog({
            sourceId,
            ...(worktreeId ? { worktreeId } : {}),
            ...(scope ? { scope } : {}),
          });
        },
      },
      {
        id: 'checkout-ref',
        label: 'Checkout Tag or Revision...',
        icon: GitCommitHorizontalIcon,
        disabled: busy || !hasTarget,
        ...(targetReason ? { reason: targetReason } : {}),
        onSelect: () => {
          onBeforeAction();
          void openCheckoutRefDialog({
            sourceId,
            ...(worktreeId ? { worktreeId } : {}),
          });
        },
      },
    ],
  ];
}

function actionUnavailable(hasTarget: boolean, hasRemote: boolean): string | undefined {
  if (!hasTarget) {
    return NO_TARGET;
  }
  if (!hasRemote) {
    return NO_REMOTE;
  }
  return undefined;
}
