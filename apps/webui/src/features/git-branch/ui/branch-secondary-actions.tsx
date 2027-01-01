import {
  ArrowDownToLineIcon,
  HistoryIcon,
  LinkIcon,
  Loader2Icon,
  PlusIcon,
  RefreshCwIcon,
  WebhookIcon,
} from 'lucide-react';
import type { PendingState } from '../model/branch-menu-types';

interface BranchSecondaryActionsProps {
  query: string;
  pending: PendingState | null;
  hasRemote: boolean;
  hasTarget: boolean;
  onHistory?: () => void;
  onOpenHooks: () => void;
  onStageAll: () => void;
  onUnstageAll: () => void;
  onRefresh: () => void;
  onAddRemote: () => void;
}

interface SecondaryAction {
  id: string;
  label: string;
  icon: typeof HistoryIcon;
  disabled?: boolean;
  reason?: string;
  onSelect: () => void;
}

export function BranchSecondaryActions({
  query,
  pending,
  hasRemote,
  hasTarget,
  onHistory,
  onOpenHooks,
  onStageAll,
  onUnstageAll,
  onRefresh,
  onAddRemote,
}: BranchSecondaryActionsProps) {
  const busy = pending !== null;
  const targetReason = hasTarget ? undefined : 'Checkout is not ready';
  const actions: SecondaryAction[] = [];
  if (onHistory) {
    actions.push({
      id: 'history',
      label: 'Show History',
      icon: HistoryIcon,
      ...(targetReason ? { disabled: true, reason: targetReason } : {}),
      onSelect: onHistory,
    });
  }
  actions.push(
    {
      id: 'hooks',
      label: 'Git hooks…',
      icon: WebhookIcon,
      disabled: busy || !hasTarget,
      ...(targetReason ? { reason: targetReason } : {}),
      onSelect: onOpenHooks,
    },
    {
      id: 'stage-all',
      label: 'Stage all changes',
      icon: PlusIcon,
      disabled: busy || !hasTarget,
      ...(targetReason ? { reason: targetReason } : {}),
      onSelect: onStageAll,
    },
    {
      id: 'unstage-all',
      label: 'Unstage all changes',
      icon: ArrowDownToLineIcon,
      disabled: busy || !hasTarget,
      ...(targetReason ? { reason: targetReason } : {}),
      onSelect: onUnstageAll,
    },
    {
      id: 'refresh',
      label: 'Refresh',
      icon: RefreshCwIcon,
      disabled: busy,
      onSelect: onRefresh,
    },
  );
  if (!hasRemote) {
    actions.push({
      id: 'add-remote',
      label: 'Add remote…',
      icon: LinkIcon,
      disabled: busy || !hasTarget,
      ...(targetReason ? { reason: targetReason } : {}),
      onSelect: onAddRemote,
    });
  }
  const normalized = query.trim().toLowerCase();
  const visible = actions.filter(
    (action) => !normalized || action.label.toLowerCase().includes(normalized),
  );
  if (visible.length === 0) {
    return null;
  }
  return (
    <>
      <div className="flex flex-col">
        {visible.map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              data-git-menu-item="true"
              disabled={action.disabled === true}
              title={action.reason ?? action.label}
              onClick={() => {
                if (!action.disabled) {
                  action.onSelect();
                }
              }}
              className="flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] outline-none transition-colors hover:bg-muted/60 focus:bg-muted/70 focus-visible:bg-muted/70 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
            >
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{action.label}</span>
              {pending?.refKey === 'top' && pending.actionId === action.id ? (
                <Loader2Icon className="size-3 shrink-0 animate-spin" />
              ) : null}
            </button>
          );
        })}
      </div>
      <div className="my-1 h-px bg-border/60" />
    </>
  );
}
