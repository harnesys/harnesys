import { ChevronRightIcon, FolderPlusIcon, HardDriveIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useProjects } from '@/entities/project';
import { openAddSourceDialog } from '@/features/attach-source';
import {
  buildMoveItems,
  canDropInto,
  moveDrag,
  sameMoveScope,
  setMoveDrag,
  useMoveProjectFiles,
} from '@/features/move-project-files';
import { useOrgGitSummaries } from '@/features/source-control';
import { selfNodeCached } from '@/shared/api/fleet';
import type { BridgedProject } from '@/shared/api/projects';
import { useOrgId } from '@/shared/config/location';
import { setEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/shared/ui/context-menu';
import { SIDEBAR_FILE_ROW_HEIGHT, SidebarRow, SidebarRowTitle } from '@/shared/ui/sidebar-row';
import { useExplorerExpandStore } from '../model/explorer-expand.store';
import { useFileSelectionStore } from '../model/file-selection.store';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { useHiddenSourceIds, useSourceVisibilityStore } from '../model/source-visibility.store';
import { useSourceIndexStatus } from '../model/use-source-index-status';
import { AddRemoteDialog } from './project-root-add-remote-dialog';
import { ProjectRootMenuItems } from './project-root-menu';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';
import { SourceBranches } from './source-branches';
import { SourceIndexIndicator } from './source-index-indicator';
import { SourceRootIcon } from './source-root-icon';

type RootDropState = 'valid' | 'invalid' | null;

function syncLabel(summary: { remote?: boolean; ahead?: number }): string {
  if (!summary.remote) {
    return 'no remote';
  }
  const ahead = summary.ahead ?? 0;
  return ahead > 0 ? `↑${ahead}` : 'synced';
}

function canMoveToProjectRoot(paths: string[]): boolean {
  return canDropInto(paths, '') && buildMoveItems(paths, '').length > 0;
}
function ProjectRoot({
  projectId,
  name,
  open,
  selected,
  onToggle,
  onSelect,
  project,
  indexingEnabled,
  watchEnabled,
  indexing,
}: {
  projectId: string;
  name: string;
  open: boolean;
  selected: boolean;
  onToggle: () => void;
  onSelect: () => void;
  project?: BridgedProject;
  indexingEnabled: boolean;
  watchEnabled: boolean;
  indexing: boolean;
}) {
  const moveMutation = useMoveProjectFiles(projectId);
  const [addRemoteOpen, setAddRemoteOpen] = useState(false);
  const summaries = useOrgGitSummaries();
  const summary = project ? summaries?.find((row) => row.sourceId === project.id) : undefined;
  const [dropState, setDropState] = useState<RootDropState>(null);
  const handleDragOver = (event: React.DragEvent) => {
    const drag = moveDrag();
    if (!drag || !sameMoveScope(drag, projectId)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (!canMoveToProjectRoot(drag.paths)) {
      setDropState('invalid');
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.dataTransfer.dropEffect = 'move';
    setDropState('valid');
  };
  const handleDragLeave = (event: React.DragEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDropState(null);
    }
  };
  const handleDrop = (event: React.DragEvent) => {
    setDropState(null);
    const drag = moveDrag();
    if (!drag || !sameMoveScope(drag, projectId) || !canMoveToProjectRoot(drag.paths)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setMoveDrag(null);
    const items = buildMoveItems(drag.paths, '');
    if (items.length > 0) {
      moveMutation.moveFiles(items, { confirmReplace: true });
    }
  };
  const openAddRemote = () => {
    setAddRemoteOpen(true);
  };
  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger className="block" onContextMenu={onSelect}>
          <SidebarRow
            height={SIDEBAR_FILE_ROW_HEIGHT}
            hover="text"
            className={cn(
              dropState === 'valid' && 'bg-live/15 ring-1 ring-live ring-inset',
              dropState === 'invalid' && 'cursor-not-allowed opacity-60',
            )}
            selected={selected}
            aria-expanded={open}
            data-drop={dropState ?? undefined}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = 'copy';
              setEntityRefDrag(event.dataTransfer, { kind: 'source', id: projectId, name });
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onPointerDown={(event) => {
              if (event.button !== 0) {
                return;
              }
              if ((event.target as Element | null)?.closest?.('[data-root-chevron]')) {
                onToggle();
                return;
              }
              onSelect();
            }}
            onClick={(event) => {
              if (event.detail !== 0) {
                return;
              }
              if ((event.target as Element | null)?.closest?.('[data-root-chevron]')) {
                onToggle();
                return;
              }
              onSelect();
            }}
            onDoubleClick={(event) => {
              if (!(event.target as Element | null)?.closest?.('[data-root-chevron]')) {
                onToggle();
              }
            }}
            trailing={
              indexingEnabled || summary?.isGit ? (
                <>
                  {summary?.isGit ? (
                    <span
                      className={cn(
                        'text-[9px]',
                        summary.remote ? 'text-status-live' : 'text-muted-foreground',
                      )}
                    >
                      {syncLabel(summary)}
                    </span>
                  ) : null}
                  <SourceIndexIndicator
                    indexingEnabled={indexingEnabled}
                    watchEnabled={watchEnabled}
                    indexing={indexing}
                  />
                </>
              ) : null
            }
          >
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                data-root-chevron={projectId}
                className="flex size-4 shrink-0 cursor-pointer items-center justify-center"
              >
                <ChevronRightIcon
                  className={cn(
                    'size-3.5 text-sidebar-foreground/50 transition-transform',
                    open && 'rotate-90',
                  )}
                />
              </span>
              <SourceRootIcon
                driver={project?.driver}
                hasGit={project?.hasGit === true}
                hasRemote={project?.gitRemote != null}
                isDefault={project?.isDefault === true}
                isLocal={project?.hostId != null && project.hostId === selfNodeCached()}
                open={open}
              />
              <SidebarRowTitle>{name}</SidebarRowTitle>
            </span>
          </SidebarRow>
        </ContextMenuTrigger>
        <ContextMenuContent onClick={(event) => event.stopPropagation()}>
          <ProjectRootMenuItems
            projectId={projectId}
            dirPath=""
            project={project}
            onAddRemote={openAddRemote}
          />
        </ContextMenuContent>
      </ContextMenu>
      <AddRemoteDialog
        projectId={projectId}
        open={addRemoteOpen}
        onClose={() => {
          setAddRemoteOpen(false);
        }}
      />
    </>
  );
}
export function ProjectsTrees({ projectIds }: { projectIds: string[] }) {
  const orgId = useOrgId() ?? '';
  const projectQuery = useProjects();
  const projects = projectQuery.data ?? [];
  const sourceIndexStatus = useSourceIndexStatus(orgId);
  const toggleRoot = useExplorerExpandStore((s) => s.toggleRoot);
  const pruneRoots = useExplorerExpandStore((s) => s.pruneRoots);
  const roots = useExplorerExpandStore((s) => s.roots);
  const hidden = useHiddenSourceIds(orgId);
  const showAll = useSourceVisibilityStore((s) => s.showAll);
  const selectionProjectId = useFileSelectionStore((s) => s.projectId);
  const selectionScope = useFileSelectionStore((s) => s.scopeWorktreeId);
  const selectionActive = useFileSelectionStore((s) => s.filesActive);
  const selectedPathCount = useFileSelectionStore((s) => s.selectedPaths.length);
  const query = useSectionSearchStore((state) => state.queries.projects);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const visibleIds = projectIds.filter((id) => !hidden.includes(id));
  const searchedIds = visibleIds.filter((id) =>
    matchesSectionSearch(query, projects.find((project) => project.id === id)?.name),
  );
  useEffect(() => {
    pruneRoots(visibleIds);
  }, [visibleIds, pruneRoots]);
  const rootSelected =
    selectionActive &&
    selectionScope === null &&
    selectedPathCount === 0 &&
    projectIds.some((id) => id === selectionProjectId);
  const selectRoot = (id: string) => {
    const store = useFileSelectionStore.getState();
    store.setScope(id, null);
    store.clear();
    store.setFilesActive(true);
  };
  if (projectIds.length === 0) {
    return (
      <SidebarEmpty
        title="No sources yet"
        hint="Connect a repository to browse and edit its files."
        icon={HardDriveIcon}
        actionLabel="Add source"
        onAction={() => {
          void openAddSourceDialog({ tab: 'folder' });
        }}
        testId="projects-empty-add"
      />
    );
  }
  if (visibleIds.length === 0) {
    return (
      <SidebarEmpty
        title="All sources are hidden"
        hint="Sources stay connected, only the list is filtered."
        icon={FolderPlusIcon}
        actionLabel="Show all"
        onAction={() => {
          showAll(orgId);
        }}
        testId="projects-show-all"
      />
    );
  }
  return (
    <div className="flex flex-col gap-0.5 pb-1 group-data-[collapsible=icon]:items-center">
      <SectionSearch
        section="projects"
        value={query}
        onValueChange={(value) => setQuery('projects', value)}
        label="Search sources"
        testId="projects-search"
      />
      {isSearchableQuery(query) && searchedIds.length === 0 ? (
        <SectionSearchEmpty
          onClear={() => setQuery('projects', '')}
          testId="projects-search-empty"
        />
      ) : null}
      {searchedIds.map((id) => {
        const project = projects.find((item) => item.id === id);
        if (!project) {
          return null;
        }
        const open = roots[id] === true;
        const { indexingEnabled, watchEnabled, indexing } = sourceIndexStatus(id);
        return (
          <div key={id} data-testid={`explorer-project-${id}`}>
            <ProjectRoot
              projectId={id}
              name={project.name}
              open={open}
              selected={rootSelected && selectionProjectId === id}
              project={project}
              indexingEnabled={indexingEnabled}
              watchEnabled={watchEnabled}
              indexing={indexing}
              onToggle={() => {
                toggleRoot(id);
              }}
              onSelect={() => {
                selectRoot(id);
              }}
            />
            {open ? (
              <SourceBranches
                projectId={id}
                project={project}
                sourceName={project.name}
                hasGit={project.hasGit === true}
                depthOffset={1}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
