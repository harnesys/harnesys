import type { IssueBoardRecord } from '@harnesys/studio-shared';
import { ListFilterIcon } from 'lucide-react';
import { useIssueBoardStore } from '@/entities/issue';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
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
import { Spinner } from '@/shared/ui/spinner';
import {
  boardScopeOf,
  ISSUE_THREADS_SCOPE_ALL,
  ISSUE_THREADS_SCOPE_CURRENT,
  useIssueThreadsFilter,
} from '../model/issue-threads-filter.store';

const STATUS_COLOR_FALLBACK = '#94a3b8';

interface IssueThreadsFilterMenuProps {
  allowCurrentBoard: boolean;
  testId: string;
  boards?: readonly IssueBoardRecord[];
  loading?: boolean;
}

export function IssueThreadsFilterMenu({
  allowCurrentBoard,
  testId,
  boards: boardsProp,
  loading = false,
}: IssueThreadsFilterMenuProps) {
  const storedBoards = useIssueBoardStore((state) => state.boards);
  const boards = boardsProp ?? storedBoards;
  const boardScope = useIssueThreadsFilter((state) => state.boardScope);
  const hiddenStatuses = useIssueThreadsFilter((state) => state.hiddenStatuses);
  const onlyActive = useIssueThreadsFilter((state) => state.onlyActive);
  const showFinished = useIssueThreadsFilter((state) => state.showFinished);
  const setBoardScope = useIssueThreadsFilter((state) => state.setBoardScope);
  const toggleStatus = useIssueThreadsFilter((state) => state.toggleStatus);
  const toggleOnlyActive = useIssueThreadsFilter((state) => state.toggleOnlyActive);
  const toggleShowFinished = useIssueThreadsFilter((state) => state.toggleShowFinished);
  const reset = useIssueThreadsFilter((state) => state.reset);
  const statusOptions = collectStatusOptions(boards);
  const filtersActive =
    boardScope !== ISSUE_THREADS_SCOPE_CURRENT ||
    hiddenStatuses.length > 0 ||
    onlyActive ||
    showFinished;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Filter issue threads"
            aria-label="Filter issue threads"
            aria-busy={loading}
            data-testid={testId}
            className="relative text-muted-foreground"
          />
        }
      >
        {loading ? (
          <Spinner className="size-3.5 text-sidebar-foreground/50" />
        ) : (
          <ListFilterIcon
            className={cn(
              'size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground',
              filtersActive && 'text-sidebar-foreground/70',
            )}
          />
        )}
        {filtersActive ? (
          <span className="absolute top-1 right-1 size-1.5 rounded-full bg-sidebar-foreground/60">
            <span className="sr-only">Filter active</span>
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Board</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={boardScope}
            onValueChange={(value) => setBoardScope(String(value))}
          >
            {allowCurrentBoard ? (
              <DropdownMenuRadioItem
                value={ISSUE_THREADS_SCOPE_CURRENT}
                data-testid="issue-threads-scope-current"
              >
                Current board
              </DropdownMenuRadioItem>
            ) : null}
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
        {statusOptions.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>Status</DropdownMenuLabel>
              {statusOptions.map((option) => (
                <DropdownMenuCheckboxItem
                  key={option.key}
                  checked={!hiddenStatuses.includes(option.key)}
                  onCheckedChange={() => toggleStatus(option.key)}
                  data-testid={`issue-threads-status-${option.key}`}
                >
                  <span
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: option.color ?? STATUS_COLOR_FALLBACK }}
                  />
                  <span className="truncate">{option.label}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuGroup>
          </>
        ) : null}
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
  );
}

function collectStatusOptions(
  boards: readonly IssueBoardRecord[],
): { key: string; label: string; color: string | null }[] {
  const options: { key: string; label: string; color: string | null }[] = [];
  const seen = new Set<string>();
  for (const board of boards) {
    for (const status of [...board.statuses].sort((a, b) => a.order - b.order)) {
      if (seen.has(status.key)) {
        continue;
      }
      seen.add(status.key);
      options.push({ key: status.key, label: status.label, color: status.color ?? null });
    }
  }
  return options;
}
