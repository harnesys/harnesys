import type { IssueBoardRecord } from '@harnesys/studio-shared';
import { ChevronRightIcon, FilterIcon, ListFilterIcon, MessageSquareIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { type Department, useDepartmentStore } from '@/entities/department';
import { useIssueStore } from '@/entities/issue';
import { useSessionStore } from '@/entities/session';
import { type Thread, useThreadStore } from '@/entities/thread';
import { useWaitingThreads } from '@/features/desk';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { threadDepartments, useActorDepartments } from '../model/department-lookup';
import {
  boardScopeOf,
  ISSUE_THREADS_SCOPE_ALL,
  ISSUE_THREADS_SCOPE_CURRENT,
  useIssueThreadsFilter,
} from '../model/issue-threads-filter.store';
import { issueThreadsView } from '../model/issue-threads-view';
import { isThreadActive } from '../model/thread-order';
import { type ConversationDepartment, ConversationRow } from './conversations-row';
import { SidebarEmpty } from './sidebar-empty';

interface IssueThreadsSectionProps {
  boards: readonly IssueBoardRecord[];
  activeBoardId: string | null;
  activeThreadId: string | null;
  onSelectDone: () => void;
}

export function IssueThreadsSection({
  boards,
  activeBoardId,
  activeThreadId,
  onSelectDone,
}: IssueThreadsSectionProps) {
  const orgId = useOrgId() ?? '';
  const issues = useIssueStore((state) => state.items);
  const threads = useThreadStore(
    useShallow((state) =>
      orgId
        ? state.items.filter(
            (item) => item.orgId === orgId && item.kind === 'issue' && item.issueId != null,
          )
        : [],
    ),
  );
  const departments = useDepartmentStore(
    useShallow((state) => (orgId ? state.items.filter((item) => item.orgId === orgId) : [])),
  );
  const actorDepartments = useActorDepartments();
  const viewerActorId = useThreadStore((state) => state.viewerActorId);
  const runningIds = useSessionStore(useShallow((state) => Object.keys(state.activeRuns)));
  const waitingIds = new Set(useWaitingThreads(orgId ? [orgId] : []).map((thread) => thread.id));
  const boardScope = useIssueThreadsFilter((state) => state.boardScope);
  const onlyActive = useIssueThreadsFilter((state) => state.onlyActive);
  const showFinished = useIssueThreadsFilter((state) => state.showFinished);
  const expanded = useIssueThreadsFilter((state) => state.expanded);
  const setBoardScope = useIssueThreadsFilter((state) => state.setBoardScope);
  const toggleOnlyActive = useIssueThreadsFilter((state) => state.toggleOnlyActive);
  const toggleShowFinished = useIssueThreadsFilter((state) => state.toggleShowFinished);
  const toggleExpanded = useIssueThreadsFilter((state) => state.toggleExpanded);
  const reset = useIssueThreadsFilter((state) => state.reset);
  if (boards.length === 0) {
    return null;
  }
  const isActive = (thread: Thread): boolean =>
    isThreadActive(thread, runningIds) || waitingIds.has(thread.id);
  const view = issueThreadsView({
    threads,
    issues,
    boards,
    boardScope,
    activeBoardId,
    activeThreadId,
    onlyActive,
    showFinished,
    isActive,
  });
  const { boardId, total, visible, finishedShown, hiddenFinished } = view;
  const departmentById = new Map(departments.map((department) => [department.id, department]));
  const departmentsOf = (thread: Thread): ConversationDepartment[] =>
    threadDepartments(thread, actorDepartments)
      .map((id) => departmentById.get(id))
      .filter((department): department is Department => department !== undefined)
      .map((department) => ({ id: department.id, name: department.name }));
  const filtersActive = boardScope !== ISSUE_THREADS_SCOPE_CURRENT || onlyActive || showFinished;
  let listContent: ReactNode;
  if (total === 0) {
    listContent = (
      <SidebarEmpty
        variant="inline"
        icon={MessageSquareIcon}
        title="No issue threads"
        hint={
          boardId
            ? 'A thread appears when an issue on this board starts working.'
            : 'A thread appears when an issue starts working.'
        }
        testId="issue-threads-empty"
      />
    );
  } else if (visible.length === 0) {
    listContent = (
      <div className="flex flex-col gap-0.5">
        <SidebarEmpty
          variant="inline"
          icon={FilterIcon}
          title="Nothing matches"
          hint="Adjust the board scope or thread filter."
          testId="issue-threads-no-match"
        />
        <button
          type="button"
          className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
          data-testid="issue-threads-reset"
          onClick={reset}
        >
          Reset
        </button>
      </div>
    );
  } else {
    listContent = visible.map((thread) => (
      <ConversationRow
        key={thread.id}
        thread={thread}
        viewerActorId={viewerActorId}
        selected={activeThreadId === thread.id}
        onSelectDone={onSelectDone}
        departments={departmentsOf(thread)}
      />
    ));
  }
  return (
    <div className="mt-1 flex flex-col gap-0.5" data-testid="issue-threads-section">
      <div className="flex items-center gap-0.5 rounded-md pr-1 text-sidebar-foreground/60">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
          aria-expanded={expanded}
          data-testid="issue-threads-toggle"
          onClick={toggleExpanded}
        >
          <ChevronRightIcon
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform',
              expanded && 'rotate-90',
            )}
          />
          <span className="truncate font-semibold text-[11px]">Issue threads</span>
          {visible.length > 0 ? (
            <span className="font-mono text-[10px] text-muted-foreground/70">{visible.length}</span>
          ) : null}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                title="Filter issue threads"
                data-testid="issue-threads-filter"
                className="relative"
              />
            }
          >
            <ListFilterIcon
              className={cn(
                'text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground',
                filtersActive && 'text-sidebar-foreground',
              )}
            />
            {filtersActive ? (
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-live">
                <span className="sr-only">Filter active</span>
              </span>
            ) : null}
            <span className="sr-only">Filter issue threads</span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Board</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={boardScope}
                onValueChange={(value) => setBoardScope(String(value))}
              >
                <DropdownMenuRadioItem
                  value={ISSUE_THREADS_SCOPE_CURRENT}
                  data-testid="issue-threads-scope-current"
                >
                  Current board
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem
                  value={ISSUE_THREADS_SCOPE_ALL}
                  data-testid="issue-threads-scope-all"
                >
                  All boards
                </DropdownMenuRadioItem>
                {boards.map((board) => (
                  <DropdownMenuRadioItem
                    key={board.id}
                    value={boardScopeOf(board.id)}
                    data-testid={`issue-threads-scope-${board.id}`}
                  >
                    {board.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Show</DropdownMenuLabel>
              <DropdownMenuSwitchItem
                checked={onlyActive}
                onCheckedChange={toggleOnlyActive}
                data-testid="issue-threads-only-active"
              >
                Only active
              </DropdownMenuSwitchItem>
              <DropdownMenuSwitchItem
                checked={showFinished}
                onCheckedChange={toggleShowFinished}
                data-testid="issue-threads-show-finished"
              >
                Finished threads
              </DropdownMenuSwitchItem>
            </DropdownMenuGroup>
            {filtersActive ? (
              <DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={reset} data-testid="issue-threads-filter-reset">
                  Reset filters
                </DropdownMenuItem>
              </DropdownMenuGroup>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {expanded ? (
        <div className="flex flex-col gap-0.5" data-testid="issue-threads-list">
          {listContent}
          {hiddenFinished > 0 ? (
            <button
              type="button"
              className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
              data-testid="issue-threads-show-finished-hidden"
              onClick={toggleShowFinished}
            >
              {hiddenFinished} finished hidden
            </button>
          ) : null}
          {showFinished && finishedShown > 0 ? (
            <button
              type="button"
              className="rounded-md px-1.5 py-0.5 text-left text-[11px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground"
              data-testid="issue-threads-hide-finished"
              onClick={toggleShowFinished}
            >
              Hide finished
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
