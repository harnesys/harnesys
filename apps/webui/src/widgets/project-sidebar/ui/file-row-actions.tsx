import type { GitFileStatus, ProjectFileEntry } from '@harnesys/studio-shared';
import {
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  BrainCircuitIcon,
  ClipboardIcon,
  CopyIcon,
  DownloadIcon,
  FileDiffIcon,
  FileIcon,
  FolderIcon,
  PenLineIcon,
  ReplaceIcon,
  ScanSearchIcon,
  SearchIcon,
  ShieldCheckIcon,
  SquareTerminalIcon,
  Trash2Icon,
  Undo2Icon,
} from 'lucide-react';
import { openFindInFilesDialog, openReplaceInFilesDialog } from '@/features/find-in-files';
import type { useOpenNewTerminal } from '@/features/ide';
import { openGuardFileCheckDialog } from '@/features/manage-content-guard';
import { openSemanticSearchDialog } from '@/features/semantic-search';
import { useGitActions, useGitDiscard, useOpenGitDiff } from '@/features/source-control';
import { getActiveOrgId } from '@/shared/api/active-org';
import { shortcutLabel } from '@/shared/config/shortcuts';
import { projectDirname } from '@/shared/lib/project-path.ts';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from '@/shared/ui/dropdown-menu';
import { IconRef } from '@/shared/ui/icon';
import { useExplorerDraftStore } from '../model/explorer-draft.store';
import type { useEntryActions } from '../model/use-entry-actions';
import { useViewerCreates } from '../model/viewer-creates';

type OpenNewTerminal = ReturnType<typeof useOpenNewTerminal>;
type EntryActions = ReturnType<typeof useEntryActions>;

export interface FileRowMenuProps {
  projectId: string;
  worktreeId?: string;
  worktreeHostId?: string;
  entry: ProjectFileEntry;
  fullPath: string;
  isDir: boolean;
  gitEnabled?: boolean;
  gitStatus?: GitFileStatus;
  gitStaged?: boolean;
  openNewTerminal: OpenNewTerminal;
  entryActions: EntryActions;
  onOpen: (fullPath: string) => void;
  onStartCreate: (kind: 'file' | 'dir', parentPath: string) => void;
  onStartRename: (fullPath: string) => void;
  onDelete: (fullPath: string) => void;
}

export function FileRowMenuItems({
  projectId,
  worktreeId,
  worktreeHostId,
  entry,
  fullPath,
  isDir,
  gitEnabled = false,
  gitStatus,
  gitStaged = false,
  openNewTerminal,
  entryActions,
  onOpen,
  onStartCreate,
  onStartRename,
  onDelete,
}: FileRowMenuProps) {
  const start = useExplorerDraftStore((state) => state.start);
  const viewerCreates = useViewerCreates();
  const scope = worktreeId && worktreeHostId ? { hostId: worktreeHostId, worktreeId } : undefined;
  const { stageMutation, unstageMutation } = useGitActions(projectId, scope);
  const { discard, isPending: discardPending } = useGitDiscard(scope);
  const openDiff = useOpenGitDiff();
  const showGitActions = Boolean(gitEnabled && gitStatus && gitStatus !== 'ignored');
  const createParent = isDir ? fullPath : projectDirname(fullPath);
  const templateItems = viewerCreates.map((template) => (
    <DropdownMenuItem
      key={template.viewerId}
      onClick={() => start('file', createParent, projectId, template)}
    >
      {template.icon === undefined ? (
        <FileIcon className="size-3.5" />
      ) : (
        <IconRef icon={template.icon} className="size-3.5" />
      )}
      {template.label}
    </DropdownMenuItem>
  ));
  return (
    <>
      <DropdownMenuGroup>
        {!isDir ? (
          <>
            <DropdownMenuItem onClick={() => onOpen(fullPath)}>
              <FileIcon className="size-3.5" />
              Open
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              data-testid="file-content-guard-check"
              onClick={() => {
                const orgId = getActiveOrgId();
                if (orgId === null) {
                  return;
                }
                void openGuardFileCheckDialog({
                  orgId,
                  projectId,
                  filePath: fullPath,
                  ...(worktreeId === undefined ? {} : { worktreeId }),
                });
              }}
            >
              <ShieldCheckIcon className="size-3.5" />
              Check with Content guard
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem onClick={() => onStartCreate('file', createParent)}>
          <FileIcon className="size-3.5" />
          New file
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onStartCreate('dir', createParent)}>
          <FolderIcon className="size-3.5" />
          New folder
        </DropdownMenuItem>
        {isDir ? (
          <>
            {!worktreeId ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  data-testid="folder-find-in-files"
                  onClick={() => {
                    void openFindInFilesDialog({ sourceId: projectId, dir: fullPath });
                  }}
                >
                  <SearchIcon className="size-3.5" />
                  Find in Folder
                  <DropdownMenuShortcut>{shortcutLabel('files.find')}</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem
                  data-testid="folder-replace-in-files"
                  onClick={() => {
                    void openReplaceInFilesDialog({ sourceId: projectId, dir: fullPath });
                  }}
                >
                  <ReplaceIcon className="size-3.5" />
                  Replace in Folder
                  <DropdownMenuShortcut>{shortcutLabel('files.replace')}</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem
                  data-testid="folder-semantic-search"
                  onClick={() => {
                    void openSemanticSearchDialog({ sourceId: projectId, dir: fullPath });
                  }}
                >
                  <BrainCircuitIcon className="size-3.5" />
                  Semantic Search in Folder
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  data-testid="folder-open-terminal"
                  onClick={() => {
                    void openNewTerminal(projectId, fullPath).catch(() => undefined);
                  }}
                >
                  <SquareTerminalIcon className="size-3.5" />
                  Terminal
                </DropdownMenuItem>
              </>
            ) : null}
          </>
        ) : null}
        {templateItems.length > 0 ? <DropdownMenuSeparator /> : null}
        {templateItems}
      </DropdownMenuGroup>
      {showGitActions && gitStatus ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            {!isDir ? (
              <DropdownMenuItem onClick={() => openDiff(projectId, fullPath, scope)}>
                <FileDiffIcon className="size-3.5" />
                Show Diff
              </DropdownMenuItem>
            ) : null}
            {gitStaged ? (
              <DropdownMenuItem
                disabled={unstageMutation.isPending}
                onClick={() => unstageMutation.mutate([fullPath])}
              >
                <ArrowDownToLineIcon className="size-3.5" />
                Unstage
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={stageMutation.isPending}
                onClick={() => stageMutation.mutate([fullPath])}
              >
                <ArrowUpFromLineIcon className="size-3.5" />
                Stage
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              variant="destructive"
              disabled={discardPending}
              onClick={() => {
                void discard([
                  {
                    projectId,
                    files: [
                      {
                        path: fullPath,
                        status: gitStatus,
                        staged: gitStaged,
                        unstaged: !gitStaged,
                      },
                    ],
                  },
                ]);
              }}
            >
              <Undo2Icon className="size-3.5" />
              Discard changes…
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </>
      ) : null}
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem onClick={() => onStartRename(fullPath)}>
          <PenLineIcon className="size-3.5" />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            void navigator.clipboard.writeText(fullPath).catch(() => undefined);
          }}
        >
          <ClipboardIcon className="size-3.5" />
          Copy path
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => entryActions.duplicate(fullPath)}>
          <CopyIcon className="size-3.5" />
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => entryActions.reveal(fullPath)}>
          <ScanSearchIcon className="size-3.5" />
          Reveal in Finder
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => entryActions.download(fullPath, entry.name, isDir)}>
          <DownloadIcon className="size-3.5" />
          Download
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" onClick={() => onDelete(fullPath)}>
        <Trash2Icon className="size-3.5" />
        Delete
      </DropdownMenuItem>
    </>
  );
}

export type { GitFileStatus };
