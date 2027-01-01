import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  GitBranchIcon,
  HistoryIcon,
  RefreshCwIcon,
  WebhookIcon,
} from 'lucide-react';
import { BranchSwitcherPopover } from '@/features/git-branch';
import { Button } from '@/shared/ui/button';

interface SourceControlHeaderProps {
  sourceId: string;
  sourceName?: string;
  worktreeId?: string;
  branch: string | null;
  detached: boolean;
  ahead: number;
  behind: number;
  hasRemote: boolean;
  isFetching: boolean;
  onFetch: () => void;
  onPull: () => void;
  onPush: () => void;
  onHistory?: () => void;
  onHooks?: () => void;
  onCommit?: () => void;
}

export function SourceControlHeader({
  sourceId,
  sourceName,
  worktreeId,
  branch,
  detached,
  ahead,
  behind,
  hasRemote,
  isFetching,
  onFetch,
  onPull,
  onPush,
  onHistory,
  onHooks,
  onCommit,
}: SourceControlHeaderProps) {
  return (
    <div className="flex min-w-0 max-w-full items-center gap-0.5 py-1">
      <BranchSwitcherPopover
        sourceId={sourceId}
        worktreeId={worktreeId}
        currentBranch={branch}
        {...(sourceName ? { sourceName } : {})}
        {...(onCommit ? { onCommit } : {})}
        {...(onHistory ? { onHistory } : {})}
      >
        <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate font-mono text-[12px]">
          {branch ?? (detached ? 'HEAD' : 'No branch')}
        </span>
        <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
      </BranchSwitcherPopover>
      <div className="flex shrink-0 items-center">
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
          onClick={onFetch}
          disabled={!hasRemote || isFetching}
          title="Fetch"
          aria-label="Fetch"
        >
          <RefreshCwIcon className={isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="relative text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
          onClick={onPull}
          disabled={!hasRemote}
          title="Pull"
          aria-label="Pull"
        >
          <ArrowDownIcon className="size-3.5" />
          {behind > 0 ? <SyncBadge value={behind} /> : null}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="relative text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
          onClick={onPush}
          disabled={!hasRemote}
          title="Push"
          aria-label="Push"
        >
          <ArrowUpIcon className="size-3.5" />
          {ahead > 0 ? <SyncBadge value={ahead} /> : null}
        </Button>
        {onHistory ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            onClick={onHistory}
            title="Show history"
            aria-label="Show history"
          >
            <HistoryIcon className="size-3.5" />
          </Button>
        ) : null}
        {onHooks ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            onClick={onHooks}
            title="Git hooks"
            aria-label="Git hooks"
            data-testid={`git-hooks-button-${worktreeId ?? sourceId}`}
          >
            <WebhookIcon className="size-3.5" />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function SyncBadge({ value }: { value: number }) {
  return (
    <span className="absolute -top-0.5 -right-0.5 flex min-w-3 items-center justify-center rounded-full bg-sidebar px-0.5 font-mono text-[8px] text-sidebar-foreground/80 leading-tight">
      {value > 99 ? '99+' : value}
    </span>
  );
}
