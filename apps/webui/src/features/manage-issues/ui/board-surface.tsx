import { useQuery } from '@tanstack/react-query';
import { ChartGanttIcon, KanbanIcon, ListIcon, NetworkIcon, WorkflowIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAgentStore } from '@/entities/agent';
import { useDepartmentStore } from '@/entities/department';
import { useIssueBoardStore, useIssueLabelStore, useIssueStore } from '@/entities/issue';
import { useIdeStore } from '@/features/ide';
import { orgActorsQuery } from '@/shared/api';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { entityColorTintClass } from '@/shared/lib/entity-colors';
import { Button } from '@/shared/ui/button';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { toast } from '@/shared/ui/toast';
import { resolveBoardIcon } from '../model/board-icons';
import { exportBoardIssuesJson } from '../model/export-issues-json';
import { applyIssueFilters, sortIssues } from '../model/issue-filters';
import type { EpicOption } from '../model/issue-hierarchy';
import { childTypeFor, epicOptions, filterToEpic } from '../model/issue-hierarchy';
import { issueMatchesSearch } from '../model/issue-search';
import type { IssueViewMode } from '../model/issue-view.store';
import { useBoardViewSettings, useIssueViewStore } from '../model/issue-view.store';
import { startCreateIssue } from '../model/issues';
import { BoardDiagram } from './board-diagram';
import { BoardFilterPanel } from './board-filter-popover';
import { BoardFlowDiagram } from './board-flow-page';
import { boardHeaderActions } from './board-header-actions';
import { BoardKanban } from './board-kanban';
import { BoardList } from './board-list';
import { BoardSearchInput } from './board-search';
import { openBoardSettingsDialog } from './board-settings-dialog';
import { IssueDrawer } from './issue-drawer';
import { BoardRoadmap } from './roadmap/board-roadmap';

function reportMissingEntryStatus(boardId: string): void {
  toast.add({
    title: 'No entry column',
    description: 'Open Automation flow and turn on Entry for a column before creating issues.',
    type: 'error',
    data: {
      onClick: () => useIssueViewStore.getState().patch(boardId, { mode: 'flow' }),
    },
  });
}

export function BoardSurface({ projectId, boardId }: { projectId: string; boardId: string }) {
  const orgId = useOrgId() ?? projectId;
  const { openDesk } = useStudioNavigation();
  const board = useIssueBoardStore((state) => state.boardById(boardId));
  const items = useIssueStore((state) => state.items);
  const labels = useIssueLabelStore((state) => state.items);
  const agents = useAgentStore(
    useShallow((state) => state.items.filter((agent) => agent.orgId === orgId)),
  );
  const actorsQuery = useQuery(orgActorsQuery(orgId));
  const actors = actorsQuery.data?.items ?? [];
  const departments = useDepartmentStore(useShallow((state) => state.inOrg(orgId)));
  const settings = useBoardViewSettings(boardId);
  const setViewMode = (mode: IssueViewMode) =>
    useIssueViewStore.getState().patch(boardId, { mode });
  const [epicId, setEpicId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const boardIssues = items.filter((issue) => issue.boardId === boardId);
  const epics = epicOptions(boardIssues);
  useEffect(() => {
    if (epicId === null || epics.some((epic) => epic.id === epicId)) {
      return;
    }
    setEpicId(null);
  }, [epicId, epics]);
  if (!board) {
    return (
      <div className="flex flex-1 items-center justify-center text-muted-foreground text-sm">
        Board not found
      </div>
    );
  }
  const statuses = board.statuses;
  const archived = board.status === 'archived';
  const owningUnit = departments.find((department) => department.id === board.departmentId);
  const subtitle = [board.description, owningUnit ? `Unit: ${owningUnit.name}` : null]
    .filter((part) => part !== undefined && part !== '')
    .join(' · ');
  const scoped = epicId === null ? boardIssues : filterToEpic(boardIssues, epicId);
  const filtered = applyIssueFilters(scoped, settings.filters).filter((issue) =>
    issueMatchesSearch(issue, searchQuery),
  );
  const selectedEpic = epics.find((epic) => epic.id === epicId);
  const entryStatus = statuses.find((status) => status.isEntry);
  const IssueIcon = resolveBoardIcon(board.icon);
  const colorClass = entityColorTintClass(board.color ?? null);
  const createEpicChild = (epic: EpicOption): void => {
    if (!entryStatus) {
      reportMissingEntryStatus(boardId);
      return;
    }
    void startCreateIssue(orgId, {
      boardId,
      statusKey: entryStatus.key,
      parentIssueId: epic.id,
      type: childTypeFor('epic'),
    });
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-board">
      <PageHeader
        icon={
          <PageHeaderIcon className={colorClass}>
            <IssueIcon className="size-4" />
          </PageHeaderIcon>
        }
        title={board.name}
        badge={
          archived ? (
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[9px] text-muted-foreground uppercase">
              Archived
            </span>
          ) : undefined
        }
        subtitle={subtitle || undefined}
        actions={
          <BoardSearchInput value={searchQuery} onChange={setSearchQuery} className="w-44" />
        }
        segments={[
          {
            id: 'board-view',
            ariaLabel: 'Board view',
            value: settings.mode,
            onChange: (value) => {
              if (
                value === 'kanban' ||
                value === 'list' ||
                value === 'diagram' ||
                value === 'flow' ||
                value === 'roadmap'
              ) {
                setViewMode(value);
              }
            },
            options: [
              {
                value: 'kanban',
                label: 'Board',
                iconOnly: true,
                title: 'Board',
                icon: <KanbanIcon className="size-4" />,
                testId: 'issue-view-kanban',
              },
              {
                value: 'list',
                label: 'List',
                iconOnly: true,
                title: 'List',
                icon: <ListIcon className="size-4" />,
                testId: 'issue-view-list',
              },
              {
                value: 'diagram',
                label: 'Dependency graph',
                iconOnly: true,
                title: 'Dependency graph — cards, blockers and relations',
                icon: <NetworkIcon className="size-4" />,
                testId: 'issue-view-diagram',
              },
              {
                value: 'flow',
                label: 'Automation flow',
                iconOnly: true,
                title: 'Automation flow — columns, settle edges, rules and warnings',
                icon: <WorkflowIcon className="size-4" />,
                testId: 'issue-view-flow',
              },
              {
                value: 'roadmap',
                label: 'Roadmap',
                iconOnly: true,
                title: 'Roadmap — schedule, duration and deadlines',
                icon: <ChartGanttIcon className="size-4" />,
                testId: 'issue-view-roadmap',
              },
            ],
          },
        ]}
        menu={boardHeaderActions({
          archived,
          statuses,
          epics,
          selectedEpic,
          filters: settings.filters,
          hiddenStatuses: settings.hiddenStatuses,
          epicRailOpen: settings.epicRail.open,
          sortField: settings.sort.field,
          onClearEpic: () => setEpicId(null),
          onToggleEpics: () =>
            useIssueViewStore.getState().patch(boardId, {
              epicRail: { ...settings.epicRail, open: !settings.epicRail.open },
            }),
          onCreateIssue: () => {
            if (!entryStatus) {
              reportMissingEntryStatus(boardId);
              return;
            }
            void startCreateIssue(orgId, {
              boardId,
              statusKey: entryStatus.key,
              ...(epicId === null ? {} : { parentIssueId: epicId, type: childTypeFor('epic') }),
            });
          },
          onExportJson: () => exportBoardIssuesJson(board, boardIssues),
          onOpenFilters: () => setFiltersOpen(true),
          onToggleColumn: (key) =>
            useIssueViewStore.getState().patch(boardId, {
              hiddenStatuses: settings.hiddenStatuses.includes(key)
                ? settings.hiddenStatuses.filter((item) => item !== key)
                : [...settings.hiddenStatuses, key],
            }),
          onSort: (field) => useIssueViewStore.getState().setSort(boardId, field),
          onOpenSettings: () => {
            void openBoardSettingsDialog(orgId, boardId).then((result) => {
              if (result !== 'removed') {
                return;
              }
              useIdeStore.getState().closeByEntity(orgId, 'board', boardId);
              openDesk();
            });
          },
        })}
      />
      <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="max-h-[80vh] gap-0 rounded-t-xl p-0"
          data-testid="board-filters-sheet"
        >
          <SheetHeader className="flex-row items-center justify-between gap-2 border-b px-4 py-3">
            <SheetTitle className="text-sm">Filters</SheetTitle>
            <Button type="button" variant="ghost" size="xs" onClick={() => setFiltersOpen(false)}>
              Done
            </Button>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <BoardFilterPanel
              orgId={orgId}
              filters={settings.filters}
              statuses={statuses}
              onPatch={(patch) => useIssueViewStore.getState().setFilters(boardId, patch)}
            />
          </div>
        </SheetContent>
      </Sheet>
      {settings.mode === 'kanban' ? (
        <BoardKanban
          boardId={boardId}
          issues={filtered}
          statuses={statuses}
          rules={board.rules}
          agents={agents}
          actors={actors}
          departments={departments}
          orgId={orgId}
          hiddenStatuses={settings.hiddenStatuses}
          epics={epics}
          selectedEpicId={epicId}
          onSelect={setEpicId}
          onCreateChild={createEpicChild}
          archived={archived}
          scopedParentId={epicId}
          epicRail={settings.epicRail}
          onEpicRailChange={(patch) =>
            useIssueViewStore.getState().patch(boardId, {
              epicRail: { ...settings.epicRail, ...patch },
            })
          }
        />
      ) : null}
      {settings.mode === 'diagram' ? (
        <BoardDiagram
          boardId={boardId}
          orgId={orgId}
          agents={agents}
          actors={actors}
          departments={departments}
          issues={scoped}
        />
      ) : null}
      {settings.mode === 'flow' ? (
        <BoardFlowDiagram
          boardId={boardId}
          orgId={orgId}
          rules={board.rules}
          statuses={statuses}
          agents={agents}
          actors={actors}
          departments={departments}
          labels={labels}
          issues={boardIssues}
        />
      ) : null}
      {settings.mode === 'roadmap' ? (
        <BoardRoadmap
          boardId={boardId}
          orgId={orgId}
          issues={filtered}
          statuses={statuses}
          hiddenStatuses={settings.hiddenStatuses}
          settings={settings.roadmap}
          onSettingsChange={(patch) => useIssueViewStore.getState().setRoadmap(boardId, patch)}
        />
      ) : null}
      {settings.mode === 'list' ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          <BoardList
            issues={sortIssues(
              filtered.filter((issue) => !settings.hiddenStatuses.includes(issue.statusKey)),
              settings.sort,
              statuses,
            )}
            statuses={statuses}
            labels={labels}
            orgId={orgId}
            sortField={settings.sort.field}
            sortOrder={settings.sort.order}
            onToggleSort={(field) => useIssueViewStore.getState().setSort(boardId, field)}
          />
        </div>
      ) : null}
      <IssueDrawer orgId={orgId} />
    </div>
  );
}
