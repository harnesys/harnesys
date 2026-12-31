import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOpenFile } from '@/features/ide';
import {
  buildMoveItems,
  canDropInto,
  moveDrag,
  sameMoveScope,
  setMoveDrag,
} from '@/features/move-project-files';
import {
  type RepositoryWorktree,
  repositoryWorktreesQueryKey,
} from '@/shared/api/repository-worktrees';
import { sourceFilesTreeQueryOptions } from '@/shared/api/source-tree-cache';
import { cn } from '@/shared/lib/utils';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/shared/ui/context-menu';
import { useSidebar } from '@/shared/ui/sidebar';
import { SidebarRow } from '@/shared/ui/sidebar-row';
import { useAddonFileIcon } from '../model/addon-file-icon';
import { useExplorerExpandStore } from '../model/explorer-expand.store';
import { useExplorerHiddenStore } from '../model/explorer-hidden.store';
import { createLazyChildrenState, ensurePrunedChildren } from '../model/explorer-lazy-children';
import { useFileSelectionStore } from '../model/file-selection.store';
import { type FlatTreeRow, flattenFileTree, indexFileTree } from '../model/file-tree-index';
import { useWorktreeFileActions, type WorktreeDraft } from '../model/use-worktree-file-actions';
import { useWorktreeGitDecorations } from '../model/use-worktree-git-decorations';
import { BranchFolderLabel } from './branch-folder-label';
import { worktreeBranchKey } from './branch-keys';
import { type FileTreeRowHandlers, renderFileTreeRow } from './file-row-render';
import { WorktreeRootMenu, WorktreeRootMenuItems } from './worktree-root-menu';
import { WorktreeTreeContent } from './worktree-tree-content';
import { worktreeFilesTreeQueryKey } from './worktree-tree-key';

export function WorktreeSection({
  projectId,
  orgId,
  sourceName,
  worktree,
  depthOffset,
}: {
  projectId: string;
  orgId: string;
  sourceName: string;
  worktree: RepositoryWorktree;
  depthOffset: number;
}) {
  const openFile = useOpenFile();
  const { setOpenMobile } = useSidebar();
  const qc = useQueryClient();
  const showHidden = useExplorerHiddenStore((store) => store.showHidden);
  const addonIconFor = useAddonFileIcon();
  const branchKey = worktreeBranchKey(worktree.id);
  const expanded = useExplorerExpandStore((s) =>
    Boolean(s.branches[projectId]?.includes(branchKey)),
  );
  const toggleBranch = useExplorerExpandStore((s) => s.toggleBranch);
  const [dirs, setDirs] = useState<string[]>([]);
  const [draft, setDraft] = useState<WorktreeDraft | null>(null);
  const [renamePath, setRenamePath] = useState<string | null>(null);
  const treeKey = worktreeFilesTreeQueryKey(projectId, worktree.id, showHidden);
  const treeQuery = useQuery({
    ...sourceFilesTreeQueryOptions(projectId, {
      includeHidden: showHidden,
      worktreeId: worktree.id,
    }),
    enabled: expanded,
  });
  const { gitMap, gitStagedPaths, showGitDecorations } = useWorktreeGitDecorations(
    projectId,
    worktree,
    expanded,
  );
  const selectionProjectId = useFileSelectionStore((s) => s.projectId);
  const selectionScope = useFileSelectionStore((s) => s.scopeWorktreeId);
  const setVisiblePaths = useFileSelectionStore((s) => s.setVisiblePaths);
  const lazyState = useRef(createLazyChildrenState());
  const treeIndex = useMemo(() => indexFileTree(treeQuery.data ?? []), [treeQuery.data]);
  const expandedDirs = useMemo(() => new Set(dirs), [dirs]);
  const rows = useMemo(
    () =>
      flattenFileTree({
        index: treeIndex,
        showHidden,
        expandedDirs,
        depthOffset: depthOffset + 1,
        createDraft: draft,
      }),
    [treeIndex, showHidden, expandedDirs, depthOffset, draft],
  );
  const visiblePaths = useMemo(
    () => rows.filter((row) => row.kind === 'entry').map((row) => row.fullPath),
    [rows],
  );
  const rootLabel = worktree.branch;
  const rootTitle = `${sourceName} · ${worktree.branch} · ${worktree.path}`;
  const [rootDrop, setRootDrop] = useState<'valid' | 'invalid' | null>(null);
  useEffect(() => {
    if (selectionProjectId !== projectId || selectionScope !== worktree.id) {
      return;
    }
    setVisiblePaths(visiblePaths);
  }, [visiblePaths, selectionProjectId, selectionScope, projectId, worktree.id, setVisiblePaths]);
  const invalidateTree = useCallback(() => {
    void qc.invalidateQueries({ queryKey: worktreeFilesTreeQueryKey(projectId, worktree.id) });
    void qc.invalidateQueries({ queryKey: repositoryWorktreesQueryKey(orgId, projectId) });
  }, [qc, projectId, worktree.id, orgId]);
  const ensureLazyChildren = useCallback(
    (dirPath: string) => {
      ensurePrunedChildren({
        qc,
        treeKey,
        projectId,
        dirPath,
        state: lazyState.current,
        worktreeId: worktree.id,
      });
    },
    [qc, treeKey, projectId, worktree.id],
  );
  const toggleDir = useCallback(
    (dirPath: string) => {
      setDirs((prev) =>
        prev.includes(dirPath) ? prev.filter((p) => p !== dirPath) : [...prev, dirPath],
      );
      if (!expandedDirs.has(dirPath)) {
        ensureLazyChildren(dirPath);
      }
    },
    [expandedDirs, ensureLazyChildren],
  );
  const handleSelect = useCallback(
    (path: string) => {
      const store = useFileSelectionStore.getState();
      if (store.projectId !== projectId || store.scopeWorktreeId !== worktree.id) {
        store.setScope(projectId, worktree.id);
      }
      store.setFilesActive(true);
      store.selectSingle(path);
    },
    [projectId, worktree.id],
  );
  const handleOpen = useCallback(
    (path: string) => {
      openFile({
        source: 'project',
        projectId,
        path,
        worktreeId: worktree.id,
        worktreeBranch: worktree.branch,
      });
      setOpenMobile(false);
    },
    [openFile, projectId, worktree.id, worktree.branch, setOpenMobile],
  );
  const { finishCreate, handleDelete, handleMoveInto, handleRenameFinish, moveFiles } =
    useWorktreeFileActions({
      projectId,
      worktreeId: worktree.id,
      worktreeBranch: worktree.branch,
      draft,
      setDraft,
      setRenamePath,
    });
  const handleStartCreate = useCallback((kind: 'file' | 'dir', parentPath: string) => {
    setDraft({ kind, parentPath });
  }, []);
  const handleRootPointerDown = (event: React.PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    if ((event.target as Element | null)?.closest?.('[data-branch-chevron]')) {
      toggleBranch(projectId, branchKey);
    }
  };
  const handleRootClick = (event: React.MouseEvent) => {
    if (event.detail !== 0) {
      return;
    }
    if ((event.target as Element | null)?.closest?.('[data-branch-chevron]')) {
      toggleBranch(projectId, branchKey);
    }
  };
  const handleRootDoubleClick = (event: React.MouseEvent) => {
    if (!(event.target as Element | null)?.closest?.('[data-branch-chevron]')) {
      toggleBranch(projectId, branchKey);
    }
  };
  const handleRootDragOver = (event: React.DragEvent) => {
    const drag = moveDrag();
    if (!drag || !sameMoveScope(drag, projectId, worktree.id)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!canDropInto(drag.paths, '')) {
      setRootDrop('invalid');
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.dataTransfer.dropEffect = 'move';
    setRootDrop('valid');
  };
  const handleRootDragLeave = (event: React.DragEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setRootDrop(null);
    }
  };
  const handleRootDrop = (event: React.DragEvent) => {
    setRootDrop(null);
    const drag = moveDrag();
    if (!drag || !sameMoveScope(drag, projectId, worktree.id) || !canDropInto(drag.paths, '')) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setMoveDrag(null);
    const moved = buildMoveItems(drag.paths, '');
    if (moved.length > 0) {
      moveFiles(moved, { confirmReplace: true });
    }
  };
  const rowHandlers = useMemo<FileTreeRowHandlers>(
    () => ({
      projectId,
      worktreeId: worktree.id,
      worktreeHostId: worktree.hostId,
      expandedDirs,
      renamePath,
      gitMap,
      gitEnabled: true,
      gitDecorationsEnabled: showGitDecorations,
      gitStagedPaths,
      resolveAddonIcon: addonIconFor,
      onToggle: toggleDir,
      onSelect: handleSelect,
      onOpen: handleOpen,
      onStartCreate: handleStartCreate,
      onStartRename: setRenamePath,
      onRenameFinish: handleRenameFinish,
      onMoveInto: handleMoveInto,
      onDelete: handleDelete,
      onCreateFinish: finishCreate,
      onPrefetch: ensureLazyChildren,
    }),
    [
      projectId,
      worktree.id,
      worktree.hostId,
      expandedDirs,
      renamePath,
      gitMap,
      showGitDecorations,
      gitStagedPaths,
      addonIconFor,
      toggleDir,
      handleSelect,
      handleOpen,
      handleStartCreate,
      handleRenameFinish,
      handleMoveInto,
      handleDelete,
      finishCreate,
      ensureLazyChildren,
    ],
  );
  const renderRow = useCallback(
    (row: FlatTreeRow) => renderFileTreeRow(row, rowHandlers),
    [rowHandlers],
  );
  return (
    <div
      className="opacity-70 group-data-[collapsible=icon]:hidden"
      data-testid={`explorer-worktree-${worktree.id}`}
    >
      <ContextMenu>
        <ContextMenuTrigger className="block">
          <SidebarRow
            depth={depthOffset}
            variant="card"
            hover="text"
            actions={
              <WorktreeRootMenu
                projectId={projectId}
                orgId={orgId}
                worktree={worktree}
                onRefresh={invalidateTree}
              />
            }
            className={cn(
              rootDrop === 'valid' && 'bg-live/15 ring-1 ring-live ring-inset',
              rootDrop === 'invalid' && 'cursor-not-allowed opacity-60',
            )}
            aria-expanded={expanded}
            title={rootTitle}
            data-path={rootLabel}
            data-drop={rootDrop ?? undefined}
            onDragOver={handleRootDragOver}
            onDragLeave={handleRootDragLeave}
            onDrop={handleRootDrop}
            onPointerDown={handleRootPointerDown}
            onClick={handleRootClick}
            onDoubleClick={handleRootDoubleClick}
          >
            <BranchFolderLabel
              open={expanded}
              label={rootLabel}
              titleClassName="text-sidebar-foreground/70 group-data-[hover=text]/row:text-sidebar-foreground"
            />
            <span className="truncate pl-11 text-[10px] text-muted-foreground">
              {worktree.path}
            </span>
          </SidebarRow>
        </ContextMenuTrigger>
        <ContextMenuContent onClick={(event) => event.stopPropagation()}>
          <WorktreeRootMenuItems
            projectId={projectId}
            orgId={orgId}
            worktree={worktree}
            onRefresh={invalidateTree}
          />
        </ContextMenuContent>
      </ContextMenu>
      {expanded ? (
        <WorktreeTreeContent
          worktreeId={worktree.id}
          depthOffset={depthOffset}
          pending={treeQuery.isPending}
          draft={draft}
          rows={rows}
          renderRow={renderRow}
          onCreateFinish={finishCreate}
        />
      ) : null}
    </div>
  );
}
