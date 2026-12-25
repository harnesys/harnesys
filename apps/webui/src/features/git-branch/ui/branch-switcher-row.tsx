import { ChevronRightIcon, GitBranchIcon, Loader2Icon, Trash2Icon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';

export interface BranchSwitcherRowProps {
  branch: string;
  current: boolean;
  elsewhere: { id: string; path: string } | null;
  checkoutPending: boolean;
  checkoutDisabled: boolean;
  expanded: boolean;
  confirmingDelete: boolean;
  deletePending: boolean;
  mergePending: boolean;
  onToggle: () => void;
  onCheckout: () => void;
  onOpenElsewhere: () => void;
  onMerge: () => void;
  onNewBranch: () => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
}

export function BranchSwitcherRowItem({
  branch,
  current,
  elsewhere,
  checkoutPending,
  checkoutDisabled,
  expanded,
  confirmingDelete,
  deletePending,
  mergePending,
  onToggle,
  onCheckout,
  onOpenElsewhere,
  onMerge,
  onNewBranch,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
}: BranchSwitcherRowProps) {
  let main: ReactNode;
  if (current) {
    main = (
      <div className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-xs">
        <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{branch}</span>
        <span className="shrink-0 text-[10px] text-muted-foreground">Current</span>
      </div>
    );
  } else if (elsewhere) {
    main = (
      <div className="flex min-w-0 flex-1 flex-col gap-1 px-2 py-1.5">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{branch}</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 pl-5">
          <span className="min-w-0 break-all text-[10px] text-muted-foreground">
            Open in {elsewhere.path}
          </span>
          <Button type="button" size="xs" variant="ghost" onClick={onOpenElsewhere}>
            Open
          </Button>
        </div>
      </div>
    );
  } else {
    main = (
      <button
        type="button"
        disabled={checkoutDisabled}
        onClick={onCheckout}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
      >
        <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{branch}</span>
        {checkoutPending ? <Loader2Icon className="size-3 shrink-0 animate-spin" /> : null}
      </button>
    );
  }
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-start gap-0.5 rounded-md transition-colors hover:bg-muted/60">
        {main}
        <button
          type="button"
          aria-label={`Actions for ${branch}`}
          aria-expanded={expanded}
          onClick={onToggle}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted/80 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRightIcon
            className={cn('size-3.5 transition-transform', expanded && 'rotate-90')}
          />
        </button>
      </div>
      {expanded ? (
        <div className="mx-1 mt-0.5 mb-1 ml-5 flex min-w-0 flex-col gap-0.5 rounded-md border border-border/60 bg-muted/30 p-1">
          {current ? (
            <ActionItem disabled>Current branch</ActionItem>
          ) : (
            <ActionItem disabled={checkoutDisabled || checkoutPending} onClick={onCheckout}>
              {checkoutPending ? <Loader2Icon className="size-3 shrink-0 animate-spin" /> : null}
              Checkout
            </ActionItem>
          )}
          {current ? null : (
            <ActionItem disabled={mergePending} onClick={onMerge}>
              Merge into current
            </ActionItem>
          )}
          <ActionItem onClick={onNewBranch}>New Branch from &apos;{branch}&apos;...</ActionItem>
          {!current && confirmingDelete ? (
            <>
              <ActionItem variant="destructive" disabled={deletePending} onClick={onConfirmDelete}>
                <Trash2Icon className="size-3 shrink-0" />
                Confirm delete &apos;{branch}&apos;
              </ActionItem>
              <ActionItem onClick={onCancelDelete}>Cancel</ActionItem>
            </>
          ) : null}
          {!current && !confirmingDelete ? (
            <ActionItem variant="destructive" onClick={onRequestDelete}>
              <Trash2Icon className="size-3 shrink-0" />
              Delete &apos;{branch}&apos;...
            </ActionItem>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ActionItem({
  children,
  disabled,
  variant,
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  variant?: 'destructive';
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex w-full min-w-0 items-center gap-1.5 break-all rounded-md px-2 py-1.5 text-left text-xs outline-none transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        variant === 'destructive' && 'text-destructive',
      )}
    >
      {children}
    </button>
  );
}
