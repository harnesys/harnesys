import {
  ArrowDownToLineIcon,
  DownloadIcon,
  GitBranchIcon,
  GitCommitVerticalIcon,
  HistoryIcon,
  LinkIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Undo2Icon,
  UploadIcon,
  WebhookIcon,
} from 'lucide-react';
import { useState } from 'react';
import { openBranchSwitcherDialog } from '@/features/git-branch';
import { openGitHooksDialog } from '@/features/git-hooks';
import {
  type GitStatus,
  useGitActions,
  useGitDiscard,
  useGitFileChanges,
  useOpenGitHistory,
} from '@/features/source-control';
import type { GitCheckoutScope } from '@/shared/api/git';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/shared/ui/dropdown-menu';
import { Input } from '@/shared/ui/input';
import { useFileSelectionStore } from '../model/file-selection.store';
import { focusGitComposer } from '../model/focus-git';
import { BranchRow } from './branch-row';
import { formatCountsShort } from './git-counts';
import { openAddRemoteDialog } from './project-root-add-remote-dialog';

function BranchSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative px-1 pb-1">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search branches"
        aria-label="Search branches"
        className="h-7 pl-7 text-xs"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => event.stopPropagation()}
      />
    </div>
  );
}

function BranchLists({
  filteredRecent,
  filteredLocal,
  query,
  onCheckout,
  onNewBranch,
  onMerge,
  onDelete,
  deletePending,
}: {
  filteredRecent: { name: string; current?: boolean }[];
  filteredLocal: { name: string; current?: boolean }[];
  query: string;
  onCheckout: (name: string) => void;
  onNewBranch: (from?: string) => void;
  onMerge: (name: string) => void;
  onDelete: (name: string) => void;
  deletePending: boolean;
}) {
  return (
    <>
      {filteredRecent.length > 0 ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Recent</DropdownMenuLabel>
            {filteredRecent.map((b) => (
              <BranchRow
                key={`recent-${b.name}`}
                name={b.name}
                current={Boolean(b.current)}
                onCheckout={() => onCheckout(b.name)}
                onNewBranch={() => onNewBranch(b.name)}
                onMerge={() => onMerge(b.name)}
                onDelete={() => onDelete(b.name)}
                deletePending={deletePending}
              />
            ))}
          </DropdownMenuGroup>
        </>
      ) : null}
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuLabel>Local</DropdownMenuLabel>
        {filteredLocal.length === 0 ? (
          <div className="px-2 py-1 text-muted-foreground text-xs">No branches</div>
        ) : (
          filteredLocal.map((b) => (
            <BranchRow
              key={`local-${b.name}`}
              name={b.name}
              current={Boolean(b.current)}
              onCheckout={() => onCheckout(b.name)}
              onNewBranch={() => onNewBranch(b.name)}
              onMerge={() => onMerge(b.name)}
              onDelete={() => onDelete(b.name)}
              deletePending={deletePending}
            />
          ))
        )}
      </DropdownMenuGroup>
      {query.length > 0 &&
      !filteredLocal.some((b) => b.name.toLowerCase() === query.toLowerCase()) &&
      !filteredRecent.some((b) => b.name.toLowerCase() === query.toLowerCase()) ? (
        <DropdownMenuItem onClick={() => onCheckout(query)}>
          <GitBranchIcon className="size-3" />
          Checkout &apos;{query}&apos;
        </DropdownMenuItem>
      ) : null}
    </>
  );
}

export function GitActiveRepoMenuItems({
  projectId,
  status,
  refresh,
  includeRemoteRefresh,
  onRemoteRefresh,
  remoteRefreshPending,
  scope,
  sourceName,
}: {
  projectId: string;
  status: GitStatus;
  refresh: () => void;
  includeRemoteRefresh?: boolean;
  onRemoteRefresh?: () => void;
  remoteRefreshPending?: boolean;
  scope?: GitCheckoutScope | undefined;
  sourceName?: string | undefined;
}) {
  const [filter, setFilter] = useState('');
  const selectionProjectId = useFileSelectionStore((s) => s.projectId);
  const selectionScope = useFileSelectionStore((s) => s.scopeWorktreeId);
  const rawSelectedPaths = useFileSelectionStore((s) => s.selectedPaths);
  const selectionMatches =
    selectionProjectId === projectId && (selectionScope ?? null) === (scope?.worktreeId ?? null);
  const selectedPaths = selectionMatches ? rawSelectedPaths : [];
  const { files: changedFiles, counts: changeCounts } = useGitFileChanges(projectId, scope);
  const selectedEntries = changedFiles.filter((file) => selectedPaths.includes(file.path));
  const dirty = changedFiles.length > 0;
  const openHistory = useOpenGitHistory();
  const { discard, isPending: discardPending } = useGitDiscard(scope);
  const {
    mergeMutation,
    pushMutation,
    pullMutation,
    fetchMutation,
    stageMutation,
    unstageMutation,
    deleteMutation,
    handlePush,
    handlePull,
    handleFetch,
    handleAddAll,
    handleAddSelected,
    handleNewBranch,
  } = useGitActions(projectId, scope);
  const currentBranch = status.branch ?? null;
  const localBranches = (status.branches?.local ?? []).map((b) => ({
    ...b,
    current: b.name === currentBranch,
  }));
  const recentBranches = (status.branches?.recent ?? []).map((b) => ({
    ...b,
    current: b.name === currentBranch,
  }));
  const filterQuery = filter.trim().toLowerCase();
  const filteredLocal = filterQuery
    ? localBranches.filter((b) => b.name.toLowerCase().includes(filterQuery))
    : localBranches;
  const filteredRecent = filterQuery
    ? recentBranches.filter((b) => b.name.toLowerCase().includes(filterQuery))
    : recentBranches;
  let commitSuffix = '';
  if (dirty) {
    commitSuffix = ` • ${formatCountsShort(changeCounts)}`;
  }
  const hasRemote = Boolean(status.remote);
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem
          onClick={() => focusGitComposer(projectId, scope?.worktreeId)}
          disabled={!dirty}
        >
          <GitCommitVerticalIcon className="size-3" />
          Commit{commitSuffix}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handlePush} disabled={!hasRemote || pushMutation.isPending}>
          <UploadIcon className="size-3" />
          Push
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handlePull} disabled={!hasRemote || pullMutation.isPending}>
          <DownloadIcon className="size-3" />
          Update
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleFetch} disabled={!hasRemote || fetchMutation.isPending}>
          <RefreshCwIcon className="size-3" />
          Fetch
        </DropdownMenuItem>
        {!hasRemote ? (
          <DropdownMenuItem
            data-testid="git-menu-add-remote"
            onClick={() => void openAddRemoteDialog(projectId)}
          >
            <LinkIcon className="size-3" />
            Add remote…
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => openHistory(projectId, scope)}>
          <HistoryIcon className="size-3" />
          Show History
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="git-menu-hooks"
          onClick={() =>
            openGitHooksDialog({
              sourceId: projectId,
              sourceName,
              branch: currentBranch,
              worktreeId: scope?.worktreeId,
              scope,
            })
          }
        >
          <WebhookIcon className="size-3" />
          Git hooks…
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={stageMutation.isPending}>
            <PlusIcon className="size-3" />
            Add
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem onClick={handleAddAll} disabled={stageMutation.isPending}>
              All
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => handleAddSelected(selectedPaths)}
              disabled={selectedPaths.length === 0 || stageMutation.isPending}
            >
              Selected{selectedPaths.length ? ` (${selectedPaths.length})` : ''}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={unstageMutation.isPending}>
            <ArrowDownToLineIcon className="size-3" />
            Unstage
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem
              onClick={() => unstageMutation.mutate([])}
              disabled={unstageMutation.isPending}
            >
              All
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => unstageMutation.mutate(selectedPaths)}
              disabled={selectedPaths.length === 0 || unstageMutation.isPending}
            >
              Selected{selectedPaths.length ? ` (${selectedPaths.length})` : ''}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {selectedEntries.length > 0 ? (
          <DropdownMenuItem
            variant="destructive"
            disabled={discardPending}
            onClick={() => {
              void discard([{ projectId, files: selectedEntries }]);
            }}
          >
            <Undo2Icon className="size-3" />
            Discard Selected…
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => handleNewBranch()}>
          <PlusIcon className="size-3" />
          New Branch...
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="project-git-refresh"
          onClick={() => {
            if (includeRemoteRefresh && onRemoteRefresh) {
              onRemoteRefresh();
              return;
            }
            refresh();
          }}
          disabled={remoteRefreshPending}
        >
          <RefreshCwIcon className="size-3" />
          Refresh
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <BranchSearch value={filter} onChange={setFilter} />
      <BranchLists
        filteredRecent={filteredRecent}
        filteredLocal={filteredLocal}
        query={filter.trim()}
        onCheckout={(name) =>
          void openBranchSwitcherDialog({
            sourceId: projectId,
            ...(scope ? { worktreeId: scope.worktreeId } : {}),
            currentBranch: status.branch,
            initialBranch: name,
            onCommit: () => focusGitComposer(projectId, scope?.worktreeId),
          })
        }
        onNewBranch={handleNewBranch}
        onMerge={(name) => mergeMutation.mutate(name)}
        onDelete={(name) => deleteMutation.mutate(name)}
        deletePending={deleteMutation.isPending}
      />
    </>
  );
}
