import { useQuery } from '@tanstack/react-query';
import {
  ChartGanttIcon,
  CogIcon,
  DownloadIcon,
  KanbanIcon,
  LayersIcon,
  ListIcon,
  NetworkIcon,
  PlusIcon,
  WorkflowIcon,
  XIcon,
} from 'lucide-react';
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
import { toast } from '@/shared/ui/toast';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import { resolveBoardIcon } from '../model/board-icons';
import { exportBoardIssuesJson } from '../model/export-issues-json';
import { applyIssueFilters, sortIssues } from '../model/issue-filters';
import type { EpicOption } from '../model/issue-hierarchy';
import { childTypeFor, epicOptions, filterToEpic } from '../model/issue-hierarchy';
import type { IssueViewMode } from '../model/issue-view.store';
import { useBoardViewSettings, useIssueViewStore } from '../model/issue-view.store';
import { startCreateIssue } from '../model/issues';
import { BoardColumnsPopover } from './board-columns-popover';
import { BoardDiagram } from './board-diagram';
import { BoardFilterPopover } from './board-filter-popover';
import { BoardFlowDiagram } from './board-flow-page';
import { BoardKanban } from './board-kanban';
import { BoardList } from './board-list';
import { openBoardSettingsDialog } from './board-settings-dialog';
import { BoardSortPopover } from './board-sort-popover';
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
  const filtered = applyIssueFilters(scoped, settings.filters);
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
          <>
            {selectedEpic ? (
              <Button
                size="sm"
                variant="outline"
                className="max-w-64 gap-1.5"
                data-testid="epic-filter-chip"
                title="Clear epic filter"
                onClick={() => setEpicId(null)}
              >
                <span className="truncate">Epic: {selectedEpic.title}</span>
                <XIcon className="size-3.5 shrink-0" />
              </Button>
            ) : null}
            <ToggleGroup
              size="sm"
              variant="segment"
              value={[settings.mode]}
              onValueChange={(value) => {
                const next = value[0];
                if (
                  next === 'kanban' ||
                  next === 'list' ||
                  next === 'diagram' ||
                  next === 'flow' ||
                  next === 'roadmap'
                ) {
                  setViewMode(next);
                }
              }}
              aria-label="Board view"
            >
              <ToggleGroupItem value="kanban" title="Board" data-testid="issue-view-kanban">
                <KanbanIcon className="size-3.5" />
              </ToggleGroupItem>
              <ToggleGroupItem value="list" title="List" data-testid="issue-view-list">
                <ListIcon className="size-3.5" />
              </ToggleGroupItem>
              <ToggleGroupItem
                value="diagram"
                title="Dependency graph — cards, blockers and relations"
                data-testid="issue-view-diagram"
              >
                <NetworkIcon className="size-3.5" />
              </ToggleGroupItem>
              <ToggleGroupItem
                value="flow"
                title="Automation flow — columns, settle edges, rules and warnings"
                data-testid="issue-view-flow"
              >
                <WorkflowIcon className="size-3.5" />
              </ToggleGroupItem>
              <ToggleGroupItem
                value="roadmap"
                title="Roadmap — schedule, duration and deadlines"
                data-testid="issue-view-roadmap"
              >
                <ChartGanttIcon className="size-3.5" />
              </ToggleGroupItem>
            </ToggleGroup>
            {settings.mode === 'roadmap' ? null : (
              <BoardSortPopover
                sort={settings.sort}
                onToggle={(field) => useIssueViewStore.getState().setSort(boardId, field)}
              />
            )}
            {epics.length === 0 ? null : (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                data-testid="epic-rail-toggle"
                title={settings.epicRail.open ? 'Hide epics' : 'Show epics'}
                onClick={() =>
                  useIssueViewStore.getState().patch(boardId, {
                    epicRail: { ...settings.epicRail, open: !settings.epicRail.open },
                  })
                }
              >
                <LayersIcon className="size-3.5" />
                Epics
              </Button>
            )}
            <BoardColumnsPopover
              statuses={statuses}
              hiddenStatuses={settings.hiddenStatuses}
              onPatch={(hiddenStatuses) =>
                useIssueViewStore.getState().patch(boardId, { hiddenStatuses })
              }
              onManage={() => setViewMode('flow')}
            />
            <BoardFilterPopover
              orgId={orgId}
              filters={settings.filters}
              statuses={statuses}
              onPatch={(patch) => useIssueViewStore.getState().setFilters(boardId, patch)}
            />
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              data-testid="issue-export-json"
              title="Download all board issues as a JSON file"
              onClick={() => exportBoardIssuesJson(board, boardIssues)}
            >
              <DownloadIcon className="size-3.5" />
              JSON
            </Button>
            {!archived ? (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                data-testid="issue-create-open"
                onClick={() => {
                  if (!entryStatus) {
                    reportMissingEntryStatus(boardId);
                    return;
                  }
                  void startCreateIssue(orgId, {
                    boardId,
                    statusKey: entryStatus.key,
                    ...(epicId === null
                      ? {}
                      : { parentIssueId: epicId, type: childTypeFor('epic') }),
                  });
                }}
              >
                <PlusIcon className="size-3.5" />
                New issue
              </Button>
            ) : null}
            <Button
              size="icon-sm"
              variant="outline"
              title="Board settings"
              aria-label="Board settings"
              data-testid="board-settings-open"
              onClick={() => {
                void openBoardSettingsDialog(orgId, boardId).then((result) => {
                  if (result !== 'removed') {
                    return;
                  }
                  useIdeStore.getState().closeByEntity(orgId, 'board', boardId);
                  openDesk();
                });
              }}
            >
              <CogIcon className="size-3.5" />
            </Button>
          </>
        }
      />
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
