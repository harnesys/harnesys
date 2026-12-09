import type { BoardStatus } from '@harnesys/studio-shared';
import { ChevronRightIcon, CogIcon, PlusIcon, SquareKanbanIcon } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useIssueBoardStore, useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { useThreadStore } from '@/entities/thread';
import { useIdeStore } from '@/features/ide';
import {
  createBoardFromTemplate,
  openBoardPresetDialog,
  openBoardSettingsDialog,
  resolveBoardIcon,
} from '@/features/manage-issues';
import {
  countIssuesByCategory,
  STATUS_CATEGORY_LABELS,
} from '@/features/manage-issues/model/board-columns';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { setEntityRefDrag } from '@/shared/lib/entity-ref-drag';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { SIDEBAR_SELECTED_ROW } from '@/shared/ui/sidebar-row';
import { Skeleton } from '@/shared/ui/skeleton';
import { StatusDot } from '@/shared/ui/status-dot';
import { useIssueBoardsFold } from '../model/issue-boards-fold.store';
import { matchesSectionSearch, useSectionSearchStore } from '../model/section-search.store';
import { IssueThreadsSection } from './issue-threads-section';
import { SectionSearch, SectionSearchEmpty } from './section-search';
import { SidebarEmpty } from './sidebar-empty';

export function IssuesSection({
  activeBoardId,
  activeThreadId,
  onSelectDone,
  loading = false,
}: {
  activeBoardId: string | null;
  activeThreadId: string | null;
  onSelectDone: () => void;
  loading?: boolean;
}) {
  const orgId = useOrgId() ?? '';
  const boards = useIssueBoardStore((state) => state.boards);
  const issueCount = useIssueStore(
    (state) =>
      state.items.filter((item) => item.parentIssueId === null && item.archivedAt === null).length,
  );
  const { openBoard, openDesk } = useStudioNavigation();
  const startCreation = useStartBoardCreation();
  const query = useSectionSearchStore((state) => state.queries.issues);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const sorted = [...boards].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const visibleBoards = sorted.filter((board) => matchesSectionSearch(query, board.name));
  const boardsExpanded = useIssueBoardsFold((state) => state.expanded);
  const toggleBoardsExpanded = useIssueBoardsFold((state) => state.toggleExpanded);
  return (
    <div className="flex flex-col gap-0.5">
      <SectionSearch
        value={query}
        onValueChange={(value) => setQuery('issues', value)}
        label="Search issues"
        testId="issues-search"
      />
      <div data-testid="issues-boards-section">
        <div className="flex items-center">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
            aria-expanded={boardsExpanded}
            data-testid="issues-boards-toggle"
            onClick={toggleBoardsExpanded}
          >
            <ChevronRightIcon
              className={cn(
                'size-3.5 shrink-0 text-muted-foreground transition-transform',
                boardsExpanded && 'rotate-90',
              )}
            />
            <SquareKanbanIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate font-semibold text-[11px]">Boards</span>
            {sorted.length > 0 ? (
              <span className="font-mono text-[10px] text-muted-foreground/70">
                {sorted.length}
              </span>
            ) : null}
          </button>
        </div>
        {boardsExpanded ? (
          <div className="flex flex-col gap-0.5">
            {visibleBoards.map((board) => (
              <IssueBoardRow
                key={board.id}
                boardId={board.id}
                name={board.name}
                icon={board.icon}
                color={board.color}
                selected={activeBoardId === board.id}
                onSelect={() => {
                  openBoard(board.id);
                  onSelectDone();
                }}
                onSettings={() => {
                  void openBoardSettingsDialog(orgId, board.id).then((result) => {
                    if (result === 'removed') {
                      const wasActive = activeBoardId === board.id;
                      useIdeStore.getState().closeByEntity(orgId, 'board', board.id);
                      if (wasActive) {
                        openDesk();
                      }
                    }
                  });
                }}
              />
            ))}
            {sorted.length === 0 ? (
              <BoardsEmptyState loading={loading} onCreate={startCreation} />
            ) : null}
            {isSearchableQuery(query) && sorted.length > 0 && visibleBoards.length === 0 ? (
              <SectionSearchEmpty
                variant="inline"
                onClear={() => setQuery('issues', '')}
                testId="issues-boards-search-empty"
              />
            ) : null}
          </div>
        ) : null}
      </div>
      <IssueThreadsSection
        boards={sorted}
        activeBoardId={activeBoardId}
        activeThreadId={activeThreadId}
        onSelectDone={onSelectDone}
      />
      <span className="sr-only" data-issue-count={issueCount} />
    </div>
  );
}

const NO_STATUSES: BoardStatus[] = [];

function useBoardCategoryStats(boardId: string) {
  const statuses = useIssueBoardStore(
    (state) => state.boards.find((board) => board.id === boardId)?.statuses ?? NO_STATUSES,
  );
  const issues = useIssueStore(
    useShallow((state) =>
      state.items.filter((item) => item.boardId === boardId && item.archivedAt === null),
    ),
  );
  return countIssuesByCategory(statuses, issues);
}

function useBoardHasActiveIssue(boardId: string): boolean {
  const issueIds = useIssueStore(
    useShallow((state) =>
      state.items.filter((item) => item.boardId === boardId).map((item) => item.id),
    ),
  );
  const threads = useThreadStore(useShallow((state) => state.items));
  return useSessionStore(
    useShallow((state) =>
      threads.some(
        (thread) =>
          thread.issueId !== undefined &&
          thread.issueId !== null &&
          issueIds.includes(thread.issueId) &&
          Boolean(state.activeRuns[thread.id]),
      ),
    ),
  );
}

function IssueBoardRow({
  boardId,
  name,
  icon,
  color,
  selected,
  onSelect,
  onSettings,
}: {
  boardId: string;
  name: string;
  icon: string;
  color: string | null;
  selected: boolean;
  onSelect: () => void;
  onSettings: () => void;
}) {
  const stats = useBoardCategoryStats(boardId);
  const active = useBoardHasActiveIssue(boardId);
  const BoardIcon = resolveBoardIcon(icon);
  return (
    <div
      className={cn(
        'group/board relative flex items-start rounded-md transition-colors hover:bg-sidebar-accent/70',
        selected && SIDEBAR_SELECTED_ROW,
      )}
      data-testid={`issue-board-${boardId}`}
      data-selected={selected ? 'true' : 'false'}
      data-active-issue={active ? 'true' : 'false'}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-start gap-2 px-2 py-2 text-left"
        draggable
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'copy';
          setEntityRefDrag(event.dataTransfer, { kind: 'board', id: boardId, name });
        }}
        onClick={onSelect}
      >
        <span
          className={cn(
            'relative inline-flex size-6 shrink-0 items-center justify-center rounded-md',
            entityColorTintClass(color),
          )}
          style={entityColorTintStyle(color)}
        >
          <BoardIcon className="size-4" />
          {active ? (
            <span
              className="absolute -top-0.5 -left-0.5 flex"
              data-testid={`issue-board-active-${boardId}`}
            >
              <StatusDot
                tone="live"
                label="Issue threads running"
                className="size-2 ring-2 ring-sidebar"
              />
            </span>
          ) : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-4">{name}</span>
          <span className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground leading-4">
              {stats.length === 0
                ? 'no issues'
                : stats
                    .map(
                      (item) =>
                        `${item.count} ${STATUS_CATEGORY_LABELS[item.category].toLowerCase()}`,
                    )
                    .join(' · ')}
            </span>
          </span>
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="absolute top-1 right-1 opacity-0 group-hover/board:opacity-100"
        title="Configure board"
        data-testid={`issue-board-config-${boardId}`}
        onClick={(event) => {
          event.stopPropagation();
          onSettings();
        }}
      >
        <CogIcon className="text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
        <span className="sr-only">Configure board</span>
      </Button>
    </div>
  );
}

function BoardsEmptyState({ loading, onCreate }: { loading: boolean; onCreate: () => void }) {
  if (loading) {
    return (
      <div className="flex flex-col gap-1 px-1">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
    );
  }
  return (
    <SidebarEmpty
      title="No boards yet"
      hint="Group issues into a board and track them."
      icon={SquareKanbanIcon}
      actionLabel="New board"
      onAction={onCreate}
      testId="issue-board-empty"
    />
  );
}

export function IssuesSectionActions() {
  const startCreation = useStartBoardCreation();
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      data-testid="issue-board-create"
      title="New board"
      onClick={startCreation}
    >
      <PlusIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
      <span className="sr-only">New board</span>
    </Button>
  );
}

function useStartBoardCreation(): () => void {
  const orgId = useOrgId() ?? '';
  const { openBoard } = useStudioNavigation();
  return () => {
    if (!orgId) {
      return;
    }
    void openBoardPresetDialog(orgId).then((template) => {
      if (!template) {
        return;
      }
      return createBoardFromTemplate(orgId, template).then((boardId) => {
        if (boardId) {
          openBoard(boardId);
        }
      });
    });
  };
}
