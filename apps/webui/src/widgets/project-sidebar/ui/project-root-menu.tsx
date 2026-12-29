import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BrainCircuitIcon,
  ClipboardIcon,
  CloudUploadIcon,
  EyeIcon,
  EyeOffIcon,
  FileIcon,
  FolderIcon,
  LinkIcon,
  RefreshCwIcon,
  ReplaceIcon,
  ScanSearchIcon,
  SearchIcon,
  SettingsIcon,
  SquareTerminalIcon,
} from 'lucide-react';
import { openFindInFilesDialog, openReplaceInFilesDialog } from '@/features/find-in-files';
import { useOpenNewTerminal } from '@/features/ide';
import { openProjectSettingsDialog } from '@/features/manage-project-settings';
import { openSemanticSearchDialog } from '@/features/semantic-search';
import { useGitActions } from '@/features/source-control';
import { getActiveOrgId } from '@/shared/api/active-org';
import { refreshOrgAddonSource } from '@/shared/api/addon-sources';
import { revealProjectEntry, sourceFilesTreeQueryKey } from '@/shared/api/files';
import { selfNodeCached } from '@/shared/api/fleet';
import { type BridgedProject, projectQueryKey } from '@/shared/api/projects';
import { getSourceHostStatus, refreshGitSource } from '@/shared/api/sources';
import { shortcutLabel } from '@/shared/config/shortcuts';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/shared/ui/dropdown-menu';
import { IconRef } from '@/shared/ui/icon';
import { toast } from '@/shared/ui/toast';
import { useExplorerDraftStore } from '../model/explorer-draft.store';
import { useViewerCreates } from '../model/viewer-creates';
import {
  useWorktreesHidden,
  useWorktreesVisibilityStore,
} from '../model/worktrees-visibility.store';
import { GitRepoMenuItems } from './git-menu';

export interface ProjectRootMenuProps {
  projectId: string;
  dirPath: string;
  project?: BridgedProject;
  onAddRemote: () => void;
}

export function ProjectRootMenuItems({
  projectId,
  dirPath,
  project,
  onAddRemote,
}: ProjectRootMenuProps) {
  const start = useExplorerDraftStore((state) => state.start);
  const viewerCreates = useViewerCreates();
  const queryClient = useQueryClient();
  const openNewTerminal = useOpenNewTerminal();
  const isRoot = dirPath === '';
  const hasGit = project?.hasGit === true;
  const hasRemote = project?.gitRemote != null;
  const mayHaveGit = project
    ? project.capabilities.git && (project.driver === 'host-bound' || hasGit)
    : false;
  const canRefreshManually = project
    ? project.capabilities.files && !project.capabilities.watch
    : false;
  const isCloud = project?.driver === 'addon-cloud';
  const refreshMutation = useMutation({
    mutationFn: async (): Promise<{ conflicts?: string[] } | undefined> => {
      const orgId = getActiveOrgId();
      if (!orgId) {
        throw new Error('No active org');
      }
      const hostId = selfNodeCached();
      if (!hostId) {
        throw new Error('Host id is required');
      }
      if (isCloud && project?.addonId) {
        return refreshOrgAddonSource(orgId, project.addonId, projectId);
      }
      const status = await getSourceHostStatus(orgId, projectId);
      const row = status.statuses.find((item) => item.hostId === hostId) ?? status.statuses[0];
      await refreshGitSource(
        orgId,
        projectId,
        row?.hostId ?? hostId,
        row?.defaultWorktreeId ?? undefined,
      );
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: projectQueryKey });
      await queryClient.invalidateQueries({ queryKey: sourceFilesTreeQueryKey(projectId) });
      await queryClient.invalidateQueries({
        queryKey: ['source-file-content', projectId],
      });
      const conflicts =
        result && typeof result === 'object' && 'conflicts' in result
          ? (result.conflicts as string[]).length
          : 0;
      if (isCloud && conflicts > 0) {
        toast.add({
          title: 'Synced with conflicts',
          description: `${conflicts} conflict copies saved next to the originals (both versions kept).`,
        });
        return;
      }
      toast.add({ title: 'Refreshed' });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'Refresh failed';
      toast.add({ title: 'Refresh failed', description: msg });
    },
  });
  const copyPath = async () => {
    const text = dirPath || '.';
    try {
      await navigator.clipboard.writeText(text);
      toast.add({ title: 'Path copied' });
    } catch {
      toast.add({ title: 'Could not copy path' });
    }
  };
  const refreshTree = () => {
    void Promise.all([
      queryClient.invalidateQueries({ queryKey: sourceFilesTreeQueryKey(projectId) }),
      queryClient.invalidateQueries({ queryKey: ['source-file-content', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['source-files', projectId] }),
    ]).then(() => {
      toast.add({ title: 'Refreshed' });
    });
  };
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => start('file', dirPath, projectId)}>
          <FileIcon className="size-3.5" />
          New file
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => start('dir', dirPath, projectId)}>
          <FolderIcon className="size-3.5" />
          New folder
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          data-testid="project-find-in-files"
          onClick={() => {
            void openFindInFilesDialog({
              sourceId: projectId,
              ...(isRoot ? {} : { dir: dirPath }),
            });
          }}
        >
          <SearchIcon className="size-3.5" />
          Find in Files
          <DropdownMenuShortcut>{shortcutLabel('files.find')}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="project-replace-in-files"
          onClick={() => {
            void openReplaceInFilesDialog({
              sourceId: projectId,
              ...(isRoot ? {} : { dir: dirPath }),
            });
          }}
        >
          <ReplaceIcon className="size-3.5" />
          Replace in Files
          <DropdownMenuShortcut>{shortcutLabel('files.replace')}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid={isRoot ? 'project-semantic-search' : 'folder-project-semantic-search'}
          onClick={() => {
            void openSemanticSearchDialog({
              sourceId: projectId,
              ...(isRoot ? {} : { dir: dirPath }),
            });
          }}
        >
          <BrainCircuitIcon className="size-3.5" />
          Semantic Search
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          data-testid="project-open-terminal"
          onClick={() => {
            void openNewTerminal(projectId, isRoot ? undefined : dirPath).catch(
              (error: unknown) => {
                toast.add({
                  title: 'Failed to open terminal',
                  description: error instanceof Error ? error.message : undefined,
                });
              },
            );
          }}
        >
          <SquareTerminalIcon className="size-3.5" />
          Terminal
        </DropdownMenuItem>
        {viewerCreates.length > 0 ? <DropdownMenuSeparator /> : null}
        {viewerCreates.map((template) => (
          <DropdownMenuItem
            key={template.viewerId}
            onClick={() => start('file', dirPath, projectId, template)}
          >
            {template.icon === undefined ? (
              <FileIcon className="size-3.5" />
            ) : (
              <IconRef icon={template.icon} className="size-3.5" />
            )}
            {template.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => void copyPath()}>
          <ClipboardIcon className="size-3.5" />
          Copy path
        </DropdownMenuItem>
        <DropdownMenuItem
          data-testid="project-reveal-in-finder"
          onClick={() => {
            revealProjectEntry(projectId, dirPath || '.').catch((error: unknown) => {
              toast.add({
                title: 'Reveal failed',
                description: error instanceof Error ? error.message : undefined,
              });
            });
          }}
        >
          <ScanSearchIcon className="size-3.5" />
          Reveal in Finder
        </DropdownMenuItem>
        {canRefreshManually ? (
          <DropdownMenuItem data-testid="project-tree-refresh" onClick={refreshTree}>
            <RefreshCwIcon className="size-3.5" />
            Refresh
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuGroup>
      {isRoot && mayHaveGit ? (
        <>
          <DropdownMenuSeparator />
          <GitRepoMenuItems
            projectId={projectId}
            sourceName={project?.name}
            includeRemoteRefresh={hasGit && hasRemote}
            remoteRefreshPending={refreshMutation.isPending}
            onRemoteRefresh={hasGit && hasRemote ? () => refreshMutation.mutate() : undefined}
          />
          {hasGit && !hasRemote ? (
            <DropdownMenuItem
              data-testid="project-add-remote"
              onClick={(event) => {
                event.stopPropagation();
                onAddRemote();
              }}
            >
              <LinkIcon className="size-3.5" />
              Add remote…
            </DropdownMenuItem>
          ) : null}
          {hasGit && hasRemote ? <PublishMenuItem projectId={projectId} /> : null}
          {hasGit ? <WorktreesToggleItem projectId={projectId} /> : null}
        </>
      ) : null}
      {isRoot && isCloud ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem
              data-testid="project-cloud-refresh"
              disabled={refreshMutation.isPending}
              onClick={() => refreshMutation.mutate()}
            >
              <RefreshCwIcon className="size-3.5" />
              Refresh
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </>
      ) : null}
      {isRoot ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem
              data-testid="project-settings"
              onClick={() => {
                void openProjectSettingsDialog(projectId);
              }}
            >
              <SettingsIcon className="size-3.5" />
              Settings…
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </>
      ) : null}
    </>
  );
}

function WorktreesToggleItem({ projectId }: { projectId: string }) {
  const worktreesHidden = useWorktreesHidden(projectId);
  const toggleWorktrees = useWorktreesVisibilityStore((state) => state.toggle);
  return (
    <DropdownMenuItem
      data-testid="project-toggle-worktrees"
      onClick={(event) => {
        event.stopPropagation();
        toggleWorktrees(projectId);
      }}
    >
      {worktreesHidden ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
      {worktreesHidden ? 'Show worktrees' : 'Hide worktrees'}
    </DropdownMenuItem>
  );
}

function PublishMenuItem({ projectId }: { projectId: string }) {
  const { pushMutation } = useGitActions(projectId);
  return (
    <DropdownMenuItem
      data-testid="project-publish"
      disabled={pushMutation.isPending}
      onClick={(event) => {
        event.stopPropagation();
        pushMutation.mutate();
      }}
    >
      <CloudUploadIcon className="size-3.5" />
      Publish
    </DropdownMenuItem>
  );
}
