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
import { SIDEBAR_FILE_ROW_HEIGHT, SIDEBAR_ROW_INDENT, SidebarRow } from '@/shared/ui/sidebar-row';
import { Spinner } from '@/shared/ui/spinner';
import { useAddonFileIcon } from '../model/addon-file-icon';
import { useExplorerExpandStore } from '../model/explorer-expand.store';
import { useExplorerHiddenStore } from '../model/explorer-hidden.store';
import { createLazyChildrenState, ensurePrunedChildren } from '../model/explorer-lazy-children';
import { useFileSelectionStore } from '../model/file-selection.store';
import { type FlatTreeRow, flattenFileTree, indexFileTree } from '../model/file-tree-index';
import { useWorktreeFileActions, type WorktreeDraft } from '../model/use-worktree-file-actions';
import { BranchFolderLabel } from './branch-folder-label';
import { worktreeBranchKey } from './branch-keys';
import { type FileTreeRowHandlers, renderFileTreeRow } from './file-row-render';
import { FileTreeWindow } from './file-tree-window';
import { InlineCreateInput } from './inline-create-input';
import { WorktreeRootMenu, WorktreeRootMenuItems } from './worktree-root-menu';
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
      moveFiles(moved);
    }
  };
  const rowHandlers = useMemo<FileTreeRowHandlers>(
    () => ({
      projectId,
      worktreeId: worktree.id,
      expandedDirs,
      renamePath,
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
      expandedDirs,
      renamePath,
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
        <div className="flex min-h-full flex-col gap-0.5">
          {treeQuery.isPending ? (
            <div
              className="flex items-center gap-1.5 text-muted-foreground"
              style={{
                paddingLeft: `${(depthOffset + 1) * SIDEBAR_ROW_INDENT + 22}px`,
                height: SIDEBAR_FILE_ROW_HEIGHT,
              }}
            >
              <Spinner className="size-4" />
              <span className="text-[11px]">Loading tree…</span>
            </div>
          ) : null}
          {draft && draft.parentPath === '' ? (
            <InlineCreateInput kind={draft.kind} onFinish={finishCreate} depth={depthOffset + 1} />
          ) : null}
          <FileTreeWindow
            rows={rows}
            renderRow={renderRow}
            testId={`explorer-rows-${worktree.id}`}
          />
          {!treeQuery.isPending && rows.length === 0 ? (
            <p
              className="flex items-center text-[11px] text-muted-foreground"
              style={{
                paddingLeft: `${(depthOffset + 1) * SIDEBAR_ROW_INDENT + 6}px`,
                height: SIDEBAR_FILE_ROW_HEIGHT,
              }}
            >
              Empty worktree.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
