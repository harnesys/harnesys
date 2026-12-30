import type { GitFileStatus, GitFileStatusMap, ProjectFileEntry } from '@harnesys/studio-shared';
import { ChevronRightIcon } from 'lucide-react';
import { memo } from 'react';
import { useOpenNewTerminal } from '@/features/ide';
import { isStagedStatus } from '@/features/source-control';
import { gitStatusColorClass, useGitStatusColors } from '@/shared/lib/git-status-colors';
import { useIsMobile } from '@/shared/lib/use-mobile';
import { cn } from '@/shared/lib/utils';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/shared/ui/context-menu';
import { IconRef } from '@/shared/ui/icon';
import { FileTypeIcon, FolderTypeIcon } from '@/shared/ui/icons';
import { SIDEBAR_FILE_ROW_HEIGHT, SidebarRow } from '@/shared/ui/sidebar-row';
import { useFileSelectionStore } from '../model/file-selection.store';
import { useEntryActions } from '../model/use-entry-actions';
import type { FileRowMenuProps } from './file-row-actions';
import { FileRowMenuItems } from './file-row-actions';
import { getDirAggregatedStatus } from './git-file-decorations';
import { InlineCreateInput } from './inline-create-input';
import { useFileRowDrag } from './use-file-row-drag';

function EntryTypeIcon({
  isDir,
  isExpanded,
  name,
  addonIcon,
}: {
  isDir: boolean;
  isExpanded: boolean;
  name: string;
  addonIcon?: string;
}) {
  if (isDir) {
    return <FolderTypeIcon open={isExpanded} size="md" />;
  }
  if (addonIcon !== undefined) {
    return <IconRef icon={addonIcon} className="size-[22px]" />;
  }
  return <FileTypeIcon name={name} size="md" />;
}

function FileRowLabel({
  entry,
  isDir,
  isExpanded,
  selected,
  git,
  addonIcon,
}: {
  entry: ProjectFileEntry;
  isDir: boolean;
  isExpanded: boolean;
  selected: boolean;
  git: {
    status: GitFileStatus | undefined;
    color: string | undefined;
    decorationClass: string | undefined;
  };
  addonIcon?: string;
}) {
  return (
    <span data-drag-label className="flex min-w-0 items-center gap-0.5">
      {isDir ? (
        <span
          data-dir-chevron={entry.name}
          className="flex size-4 shrink-0 cursor-pointer items-center justify-center"
        >
          <ChevronRightIcon
            className={cn(
              'size-3.5 text-sidebar-foreground/50 transition-transform',
              isExpanded && 'rotate-90',
            )}
          />
        </span>
      ) : (
        <span className="flex size-4 shrink-0 items-center justify-center" />
      )}
      <span className="flex size-[22px] shrink-0 items-center justify-center [&>svg]:size-[22px]">
        <EntryTypeIcon
          isDir={isDir}
          isExpanded={isExpanded}
          name={entry.name}
          {...(addonIcon === undefined ? {} : { addonIcon })}
        />
      </span>
      <span
        className={cn(
          'ml-0.5 truncate font-medium text-[14px] leading-[18px]',
          selected ? 'text-sidebar-foreground/95' : 'text-sidebar-foreground/80',
          git.status === 'ignored' ? undefined : git.decorationClass,
        )}
        style={git.color ? { color: git.color } : undefined}
        title={git.status ? `git: ${git.status}` : undefined}
      >
        {entry.name}
      </span>
    </span>
  );
}

function resolveGitDecoration({
  isDir,
  fullPath,
  gitMap,
  colors,
  ignored,
  enabled,
}: {
  isDir: boolean;
  fullPath: string;
  gitMap: GitFileStatusMap | undefined;
  colors: Record<string, string>;
  ignored: boolean;
  enabled: boolean;
}): {
  status: GitFileStatus | undefined;
  color: string | undefined;
  decorationClass: string | undefined;
} {
  let status: GitFileStatus | undefined;
  if (ignored) {
    status = 'ignored';
  } else if (isDir) {
    status = getDirAggregatedStatus(fullPath, gitMap);
  } else {
    status = gitMap?.[fullPath];
  }
  if (!enabled || !status) {
    return { status, color: undefined, decorationClass: undefined };
  }
  return {
    status,
    color: colors[status],
    decorationClass: gitStatusColorClass(status),
  };
}

export const FileRow = memo(function FileRow({
  entry,
  fullPath,
  depth,
  projectId,
  worktreeId,
  worktreeHostId,
  isExpanded,
  renamePath,
  gitMap,
  gitEnabled,
  gitDecorationsEnabled = true,
  gitStagedPaths,
  onToggle,
  onSelect,
  onOpen,
  onStartCreate,
  onStartRename,
  onRenameFinish,
  onMoveInto,
  onDelete,
  onPrefetch,
  addonIcon,
}: {
  entry: ProjectFileEntry;
  fullPath: string;
  depth: number;
  projectId: string;
  worktreeId?: string;
  worktreeHostId?: string;
  isExpanded: boolean;
  renamePath: string | null;
  gitMap?: GitFileStatusMap;
  gitEnabled?: boolean;
  gitDecorationsEnabled?: boolean;
  gitStagedPaths?: Set<string>;
  onToggle: (fullPath: string) => void;
  onSelect: (fullPath: string, event?: React.MouseEvent, isDir?: boolean) => void;
  onOpen: (fullPath: string) => void;
  onStartCreate: (kind: 'file' | 'dir', parentPath: string) => void;
  onStartRename: (fullPath: string) => void;
  onRenameFinish: (fullPath: string, name: string) => void;
  onMoveInto: (targetDir: string, paths: string[]) => void;
  onDelete: (fullPath: string) => void;
  onPrefetch?: (fullPath: string) => void;
  addonIcon?: string;
}) {
  const isMobile = useIsMobile();
  const isDir = entry.kind === 'dir';
  const selected = useFileSelectionStore(
    (s) =>
      s.projectId === projectId &&
      s.scopeWorktreeId === (worktreeId ?? null) &&
      s.selectedPaths.includes(fullPath),
  );
  const gitColors = useGitStatusColors((state) => state.colors);
  const git = resolveGitDecoration({
    isDir,
    fullPath,
    gitMap,
    colors: gitColors,
    ignored: entry.ignored === true,
    enabled: gitDecorationsEnabled,
  });
  const openNewTerminal = useOpenNewTerminal();
  const entryActions = useEntryActions(projectId, worktreeId);
  const resolvedAddonIcon = isDir ? undefined : addonIcon;
  const { dropState, dragProps } = useFileRowDrag({
    projectId,
    worktreeId,
    fullPath,
    isDir,
    selected,
    onMoveInto,
  });
  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) {
      return;
    }
    handlePrefetch();
    if (isDir && (event.target as Element | null)?.closest?.('[data-dir-chevron]')) {
      onToggle(fullPath);
      return;
    }
    onSelect(fullPath, event, isDir);
  };
  const handleClick = (event: React.MouseEvent) => {
    if (isMobile) {
      if (isDir) {
        onToggle(fullPath);
      } else {
        onOpen(fullPath);
      }
      return;
    }
    if (event.detail !== 0) {
      return;
    }
    if (isDir && (event.target as Element | null)?.closest?.('[data-dir-chevron]')) {
      onToggle(fullPath);
      return;
    }
    onSelect(fullPath, event, isDir);
  };
  const handleDoubleClick = (event: React.MouseEvent) => {
    if ((event.target as Element | null)?.closest?.('[data-dir-chevron]')) {
      return;
    }
    if (isDir) {
      onToggle(fullPath);
      return;
    }
    onOpen(fullPath);
  };
  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return;
    }
    event.preventDefault();
    if (isDir) {
      onToggle(fullPath);
    }
    onSelect(fullPath, undefined, isDir);
  };
  const handleContextMenu = () => {
    if (!selected) {
      onSelect(fullPath, undefined, isDir);
    }
  };
  const handlePrefetch = () => {
    if (isDir && entry.pruned === true) {
      onPrefetch?.(fullPath);
    }
  };
  const menuProps: FileRowMenuProps = {
    projectId,
    worktreeId,
    worktreeHostId,
    entry,
    fullPath,
    isDir,
    gitEnabled: Boolean(gitEnabled && git.status !== 'ignored'),
    gitStatus: git.status,
    gitStaged: Boolean(git.status && (gitStagedPaths?.has(fullPath) || isStagedStatus(git.status))),
    openNewTerminal,
    entryActions,
    onOpen,
    onStartCreate,
    onStartRename,
    onDelete,
  };
  return (
    <ContextMenu>
      <ContextMenuTrigger className="block">
        {renamePath === fullPath ? (
          <InlineCreateInput
            kind={isDir ? 'dir' : 'file'}
            initialValue={entry.name}
            depth={depth}
            onFinish={(name) => onRenameFinish(fullPath, name)}
          />
        ) : (
          <SidebarRow
            selected={selected}
            hover="text"
            depth={depth}
            height={SIDEBAR_FILE_ROW_HEIGHT}
            testId={`file-${fullPath}`}
            className={cn(
              entry.ignored === true && 'opacity-50',
              dropState === 'valid' && 'bg-live/15 ring-1 ring-live ring-inset',
              dropState === 'invalid' && 'cursor-not-allowed opacity-60',
            )}
            role="treeitem"
            tabIndex={0}
            aria-expanded={isDir ? isExpanded : undefined}
            aria-selected={selected}
            data-path={fullPath}
            data-drop={dropState ?? undefined}
            draggable={dragProps.draggable}
            onDragStart={dragProps.onDragStart}
            onDragEnd={dragProps.onDragEnd}
            onDragOver={dragProps.onDragOver}
            onDragLeave={dragProps.onDragLeave}
            onDrop={dragProps.onDrop}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
            onKeyDown={handleKeyDown}
            onContextMenu={handleContextMenu}
            onPointerEnter={handlePrefetch}
            onPointerDown={handlePointerDown}
            onFocus={handlePrefetch}
          >
            <FileRowLabel
              entry={entry}
              isDir={isDir}
              isExpanded={isExpanded}
              selected={selected}
              git={git}
              {...(resolvedAddonIcon === undefined ? {} : { addonIcon: resolvedAddonIcon })}
            />
          </SidebarRow>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent onClick={(event) => event.stopPropagation()}>
        <FileRowMenuItems {...menuProps} />
      </ContextMenuContent>
    </ContextMenu>
  );
});
