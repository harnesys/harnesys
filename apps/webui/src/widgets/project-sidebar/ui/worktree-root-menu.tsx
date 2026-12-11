import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ClipboardIcon,
  GitBranchIcon,
  MoreHorizontalIcon,
  PlusIcon,
  RefreshCwIcon,
  ScanSearchIcon,
  TrashIcon,
} from 'lucide-react';
import { useState } from 'react';
import { openBranchSwitcherDialog, openNewBranchDialog } from '@/features/git-branch';
import { useIdeStore } from '@/features/ide';
import { revealProjectEntry } from '@/shared/api/files';
import { invalidateGitCheckout } from '@/shared/api/git';
import {
  deleteRepositoryWorktree,
  type RepositoryWorktree,
  repositoryWorktreeDeleteFailureText,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { toast } from '@/shared/ui/toast';
import { worktreeFilesTreeQueryKey } from './worktree-tree-key';

export interface WorktreeRootMenuProps {
  projectId: string;
  orgId: string;
  worktree: RepositoryWorktree;
  onRefresh: () => void;
}

interface WorktreeRootMenuItemsProps extends WorktreeRootMenuProps {
  onDone?: () => void;
}

export function WorktreeRootMenu({ projectId, orgId, worktree, onRefresh }: WorktreeRootMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Worktree actions · ${worktree.branch}`}
            className="opacity-0 group-hover/ws:opacity-100 data-open:opacity-100"
          />
        }
        onClick={(event) => event.stopPropagation()}
      >
        <MoreHorizontalIcon className="text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
        <span className="sr-only">Worktree actions</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
        <WorktreeRootMenuItems
          projectId={projectId}
          orgId={orgId}
          worktree={worktree}
          onRefresh={onRefresh}
          onDone={() => setMenuOpen(false)}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function WorktreeRootMenuItems({
  projectId,
  orgId,
  worktree,
  onRefresh,
  onDone,
}: WorktreeRootMenuItemsProps) {
  const qc = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await deleteRepositoryWorktree(orgId, projectId, worktree.id);
      if (response.result !== 'removed') {
        throw new Error(
          `${repositoryWorktreeDeleteFailureText(response.errorCode)}: ${worktree.path}`,
        );
      }
      return response;
    },
    onSuccess: async () => {
      for (const tab of useIdeStore.getState().workspace.tabs) {
        if (tab.projectId === projectId && tab.worktreeId === worktree.id) {
          useIdeStore.getState().closeTab(tab.id);
        }
      }
      invalidateGitCheckout(qc, projectId);
      await qc.invalidateQueries({ queryKey: repositoryWorktreesQueryKey(orgId, projectId) });
      await qc.invalidateQueries({
        queryKey: worktreeFilesTreeQueryKey(projectId, worktree.id),
      });
      toast.add({ title: 'Worktree deleted' });
    },
    onError: (error: unknown) => {
      toast.add({
        title: 'Delete worktree failed',
        description: error instanceof Error ? error.message : undefined,
      });
    },
  });
  const copyText = async (text: string, okTitle: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.add({ title: okTitle });
    } catch {
      toast.add({ title: 'Could not copy' });
    }
  };
  if (confirming) {
    return (
      <DropdownMenuGroup>
        <DropdownMenuItem
          variant="destructive"
          data-testid={`worktree-delete-confirm-${worktree.id}`}
          disabled={deleteMutation.isPending}
          onClick={() => {
            deleteMutation.mutate();
            setConfirming(false);
            onDone?.();
          }}
        >
          <TrashIcon className="size-3.5" />
          Confirm delete
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setConfirming(false)}>Cancel</DropdownMenuItem>
      </DropdownMenuGroup>
    );
  }
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem data-testid={`worktree-refresh-${worktree.id}`} onClick={onRefresh}>
          <RefreshCwIcon className="size-3.5" />
          Refresh
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void revealProjectEntry(projectId, '', worktree.id)}>
          <ScanSearchIcon className="size-3.5" />
          Reveal in Finder
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void copyText(worktree.branch, 'Branch copied')}>
          <ClipboardIcon className="size-3.5" />
          Copy branch
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem
          onClick={() =>
            void openBranchSwitcherDialog({
              sourceId: projectId,
              worktreeId: worktree.id,
              currentBranch: worktree.branch,
            })
          }
        >
          <GitBranchIcon className="size-3.5" />
          Switch branch...
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() =>
            void openNewBranchDialog({
              sourceId: projectId,
              worktreeId: worktree.id,
            })
          }
        >
          <PlusIcon className="size-3.5" />
          New branch...
        </DropdownMenuItem>
      </DropdownMenuGroup>
      {worktree.isPrimary ? null : (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            data-testid={`worktree-delete-${worktree.id}`}
            closeOnClick={false}
            onClick={() => setConfirming(true)}
          >
            <TrashIcon className="size-3.5" />
            Delete worktree...
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}
