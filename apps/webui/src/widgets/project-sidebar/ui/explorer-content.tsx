import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProjects } from '@/entities/project';
import { useOpenFile } from '@/features/ide';
import { watchMaterializationChanged } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { sourceFilesTreeQueryKey } from '@/shared/api/files';
import { getGitFileStatus, gitFileStatusQueryKey } from '@/shared/api/git';
import { sourceFilesTreeQueryOptions } from '@/shared/api/source-tree-cache';
import { sourceHostStatusQuery, sourceHostStatusQueryKey } from '@/shared/api/sources';
import {
  gitDecorationsEnabled,
  recordGitStatusDuration,
  useGitDecorationsMode,
} from '@/shared/lib/git-decorations';
import { useSidebar } from '@/shared/ui/sidebar';
import { SIDEBAR_FILE_ROW_HEIGHT, SIDEBAR_ROW_INDENT } from '@/shared/ui/sidebar-row';
import { Spinner } from '@/shared/ui/spinner';
import { useAddonFileIcon } from '../model/addon-file-icon';
import { useExplorerDraftStore } from '../model/explorer-draft.store';
import { useExplorerExpandStore } from '../model/explorer-expand.store';
import { useExplorerHiddenStore } from '../model/explorer-hidden.store';
import { createLazyChildrenState, ensurePrunedChildren } from '../model/explorer-lazy-children';
import { useFileSelectionStore } from '../model/file-selection.store';
import type { FlatTreeRow } from '../model/file-tree-index';
import { flattenFileTree, indexFileTree } from '../model/file-tree-index';
import { useExplorerFileActions } from '../model/use-explorer-file-actions';
import { useFilesCopyPaste } from '../model/use-files-copy-paste';
import { useFilesHotkey } from '../model/use-files-hotkey';
import { useRootDragDrop } from '../model/use-root-drag-drop';
import { type FileTreeRowHandlers, renderFileTreeRow } from './file-row-render';
import { FileTreeWindow } from './file-tree-window';
import { InlineCreateInput } from './inline-create-input';
import { SourceTreeStatus } from './source-tree-status';

const EMPTY_DIRS: string[] = [];

export function ExplorerContent({
  projectId,
  depthOffset = 0,
}: {
  projectId: string;
  depthOffset?: number;
}) {
  const openFile = useOpenFile();
  const { setOpenMobile } = useSidebar();
  const qc = useQueryClient();
  const projects = useProjects().data ?? [];
  const project = projects.find((row) => row.id === projectId);
  const mayHaveGit = project
    ? project.capabilities.git && (project.driver === 'host-bound' || project.hasGit)
    : false;
  const draft = useExplorerDraftStore((store) => store.draft);
  const createDraft = draft?.projectId === projectId ? draft : null;
  const startCreate = useExplorerDraftStore((store) => store.start);
  const cancelCreate = useExplorerDraftStore((store) => store.cancel);
  const dirPaths = useExplorerExpandStore((s) => s.dirs[projectId] ?? EMPTY_DIRS);
  const toggleDirStore = useExplorerExpandStore((s) => s.toggleDir);
  const expandedDirs = useMemo(() => new Set(dirPaths), [dirPaths]);
  const [renamePath, setRenamePath] = useState<string | null>(null);
  const selectionProjectId = useFileSelectionStore((s) => s.projectId);
  const selectionScope = useFileSelectionStore((s) => s.scopeWorktreeId);
  const setScope = useFileSelectionStore((s) => s.setScope);
  const setFilesActive = useFileSelectionStore((s) => s.setFilesActive);
  const setSelectedDir = useFileSelectionStore((s) => s.setSelectedDir);
  const selectSingle = useFileSelectionStore((s) => s.selectSingle);
  const togglePath = useFileSelectionStore((s) => s.togglePath);
  const selectRange = useFileSelectionStore((s) => s.selectRange);
  const showHidden = useExplorerHiddenStore((store) => store.showHidden);
  const addonIconFor = useAddonFileIcon();
  const treeKey = sourceFilesTreeQueryKey(projectId, showHidden);
  const lazyState = useRef(createLazyChildrenState());
  const treeQuery = useQuery(sourceFilesTreeQueryOptions(projectId, { includeHidden: showHidden }));
  const orgId = getActiveOrgId() ?? '';
  const statusQuery = useQuery(sourceHostStatusQuery(orgId, projectId));
  const statuses = statusQuery.data?.statuses ?? [];
  const sourceTracked = Boolean(orgId && projectId);
  const sourceReady = !sourceTracked || statuses.some((row) => row.materialization === 'ready');
  const sourceFailed = statuses.some((row) => row.materialization === 'failed');
  const preparingSource = sourceTracked && !sourceReady && !sourceFailed;
  useEffect(() => {
    if (!orgId || !projectId) {
      return;
    }
    return watchMaterializationChanged(orgId, (frame) => {
      if (frame.sourceId !== projectId) {
        return;
      }
      void qc.invalidateQueries({ queryKey: sourceFilesTreeQueryKey(projectId) });
      void qc.invalidateQueries({ queryKey: sourceHostStatusQueryKey(orgId, projectId) });
    });
  }, [orgId, projectId, qc]);
  const [decorationsMode] = useGitDecorationsMode();
  const gitFileStatusQuery = useQuery({
    queryKey: gitFileStatusQueryKey(projectId),
    queryFn: async () => {
      const startedAt = performance.now();
      const result = await getGitFileStatus(projectId);
      recordGitStatusDuration(projectId, performance.now() - startedAt);
      return result;
    },
    enabled: Boolean(projectId) && mayHaveGit,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const showGitDecorations = mayHaveGit && gitDecorationsEnabled(projectId, decorationsMode);
  const gitMap = useMemo(() => gitFileStatusQuery.data?.map ?? {}, [gitFileStatusQuery.data?.map]);
  const gitStagedPaths = useMemo(
    () => new Set(gitFileStatusQuery.data?.stagedPaths ?? []),
    [gitFileStatusQuery.data?.stagedPaths],
  );
  const treeIndex = useMemo(() => indexFileTree(treeQuery.data ?? []), [treeQuery.data]);
  const rows = useMemo(
    () =>
      flattenFileTree({
        index: treeIndex,
        showHidden,
        expandedDirs,
        depthOffset,
        createDraft,
      }),
    [treeIndex, showHidden, expandedDirs, depthOffset, createDraft],
  );
  const visiblePaths = useMemo(
    () => rows.filter((row) => row.kind === 'entry').map((row) => row.fullPath),
    [rows],
  );
  const setVisiblePaths = useFileSelectionStore((s) => s.setVisiblePaths);
  useEffect(() => {
    if (selectionProjectId === projectId && !selectionScope) {
      setVisiblePaths(visiblePaths);
    }
  }, [visiblePaths, setVisiblePaths, selectionProjectId, selectionScope, projectId]);
  const ensureLazyChildren = useCallback(
    (dirPath: string) => {
      ensurePrunedChildren({
        qc,
        treeKey,
        projectId,
        dirPath,
        state: lazyState.current,
      });
    },
    [qc, treeKey, projectId],
  );
  const toggleDir = useCallback(
    (dirPath: string) => {
      toggleDirStore(projectId, dirPath);
      if (!expandedDirs.has(dirPath)) {
        ensureLazyChildren(dirPath);
      }
    },
    [toggleDirStore, projectId, expandedDirs, ensureLazyChildren],
  );
  useEffect(() => {
    if (!treeQuery.data) {
      return;
    }
    for (const dirPath of dirPaths) {
      ensurePrunedChildren({
        qc,
        treeKey,
        projectId,
        dirPath,
        state: lazyState.current,
      });
    }
  }, [treeQuery.data, dirPaths, qc, treeKey, projectId]);
  const ensureDirOpen = useCallback(
    (dirPath: string) => {
      if (dirPath && !expandedDirs.has(dirPath)) {
        toggleDirStore(projectId, dirPath);
      }
      ensureLazyChildren(dirPath);
    },
    [expandedDirs, toggleDirStore, projectId, ensureLazyChildren],
  );
  const { finishCreate, handleDelete, handleMoveInto, handleRenameFinish, moveFiles } =
    useExplorerFileActions({
      projectId,
      createDraft,
      cancelCreate,
      ensureDirOpen,
      setRenamePath,
    });
  const { handleRootDrop, handleRootDragOver } = useRootDragDrop({
    projectId,
    mutate: (items) => moveFiles(items, { confirmReplace: true }),
  });
  const activateProject = useCallback(() => {
    setScope(projectId, null);
  }, [setScope, projectId]);
  const handleSelect = useCallback(
    (path: string, event?: React.MouseEvent, isDir?: boolean) => {
      activateProject();
      setFilesActive(true);
      setSelectedDir(
        isDir === true && !event?.shiftKey && !event?.metaKey && !event?.ctrlKey ? path : null,
      );
      if (event?.shiftKey) {
        const anchor = useFileSelectionStore.getState().anchorPath;
        if (!anchor) {
          selectSingle(path);
        } else {
          selectRange(path);
        }
        return;
      }
      if (event?.metaKey || event?.ctrlKey) {
        togglePath(path);
        return;
      }
      selectSingle(path);
    },
    [activateProject, setFilesActive, setSelectedDir, selectSingle, togglePath, selectRange],
  );
  const handleOpen = useCallback(
    (path: string) => {
      activateProject();
      openFile({ source: 'project', projectId, path });
      setOpenMobile(false);
    },
    [activateProject, openFile, projectId, setOpenMobile],
  );
  const handleStartCreate = useCallback(
    (kind: 'file' | 'dir', parentPath: string) => {
      startCreate(kind, parentPath, projectId);
    },
    [startCreate, projectId],
  );
  useFilesHotkey(selectionProjectId === projectId ? projectId : '');
  useFilesCopyPaste(projectId, qc);
  const rowHandlers = useMemo<FileTreeRowHandlers>(
    () => ({
      projectId,
      expandedDirs,
      renamePath,
      gitMap,
      gitEnabled: mayHaveGit,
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
      expandedDirs,
      renamePath,
      gitMap,
      mayHaveGit,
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
      role="tree"
      className="flex min-h-full flex-col gap-0.5"
      onDragOver={handleRootDragOver}
      onDrop={handleRootDrop}
      data-testid={`explorer-content-${projectId}`}
    >
      {treeQuery.isPending ? (
        <div
          className="flex items-center gap-1.5 text-muted-foreground"
          style={{
            paddingLeft: `${depthOffset * SIDEBAR_ROW_INDENT + 22}px`,
            height: SIDEBAR_FILE_ROW_HEIGHT,
          }}
        >
          <Spinner className="size-4" />
          <span className="text-[11px]">Loading tree…</span>
        </div>
      ) : null}
      {createDraft && createDraft.parentPath === '' ? (
        <InlineCreateInput kind={createDraft.kind} onFinish={finishCreate} depth={depthOffset} />
      ) : null}
      <FileTreeWindow rows={rows} renderRow={renderRow} testId={`explorer-rows-${projectId}`} />
      {!treeQuery.isPending && rows.length === 0 ? (
        <SourceTreeStatus
          preparing={preparingSource}
          failed={sourceFailed}
          depthOffset={depthOffset}
        />
      ) : null}
    </div>
  );
}
