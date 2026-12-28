import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ClipboardIcon, MoreHorizontalIcon, ScanSearchIcon, Trash2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useIdeStore } from '@/features/ide';
import { openWorktreeCommitDialog, useGitStatus } from '@/features/source-control';
import { revealProjectEntry } from '@/shared/api/files';
import { invalidateGitQueries } from '@/shared/api/git';
import {
  deleteRepositoryWorktree,
  type RepositoryWorktree,
  repositoryWorktreeDeleteFailureText,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { toast } from '@/shared/ui/toast';
import { GitActiveRepoMenuItems } from './git-active-menu';
import { SidebarCardAction } from './sidebar-card-action';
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
          <SidebarCardAction
            label={`Worktree actions · ${worktree.branch}`}
            icon={<MoreHorizontalIcon />}
            className="opacity-0 group-hover/ws:opacity-100 data-open:opacity-100"
          />
        }
        onClick={(event) => event.stopPropagation()}
      />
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
  const scope = useMemo(
    () => ({ hostId: worktree.hostId, worktreeId: worktree.id }),
    [worktree.hostId, worktree.id],
  );
  const status = useGitStatus(projectId, scope);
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
      invalidateGitQueries(qc, projectId);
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
  const refresh = () => {
    invalidateGitQueries(qc, projectId);
    onRefresh();
  };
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
          <Trash2Icon className="size-3.5" />
          Confirm delete
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setConfirming(false)}>Cancel</DropdownMenuItem>
      </DropdownMenuGroup>
    );
  }
  return (
    <>
      {status ? (
        <GitActiveRepoMenuItems
          projectId={projectId}
          status={status}
          refresh={refresh}
          scope={scope}
          onCommit={() =>
            void openWorktreeCommitDialog({
              sourceId: projectId,
              scope,
              canPush: Boolean(status.remote),
            }).then((committed) => {
              if (committed) {
                onDone?.();
              }
            })
          }
        />
      ) : (
        <DropdownMenuItem disabled>Loading git status...</DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => void revealProjectEntry(projectId, '', worktree.id)}>
          <ScanSearchIcon className="size-3.5" />
          Reveal in Finder
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => void copyText(worktree.branch, 'Branch copied')}>
          <ClipboardIcon className="size-3.5" />
          Copy branch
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
            <Trash2Icon className="size-3.5" />
            Delete worktree...
          </DropdownMenuItem>
        </>
      )}
    </>
  );
}
