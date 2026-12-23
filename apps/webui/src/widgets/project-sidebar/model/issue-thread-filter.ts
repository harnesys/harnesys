import type { IssueBoardRecord, IssueRecord } from '@harnesys/studio-shared';
import type { Thread } from '@/entities/thread';
import { finishedIssueThreadIds } from './finished-issue-threads';
import {
  boardIdOfScope,
  ISSUE_THREADS_SCOPE_ALL,
  ISSUE_THREADS_SCOPE_CURRENT,
} from './issue-threads-filter.store';

export interface IssueThreadFilterState {
  boardScope: string;
  hiddenStatuses: readonly string[];
  onlyActive: boolean;
  archivedView: boolean;
}

export interface IssueThreadFilterInput {
  threads: readonly Thread[];
  issues: readonly IssueRecord[];
  boards: readonly IssueBoardRecord[];
  state: IssueThreadFilterState;
  activeBoardId: string | null;
  isActive: (thread: Thread) => boolean;
}

export interface IssueThreadFilter {
  boardId: string | null;
  finishedIds: ReadonlySet<string>;
  matches: (thread: Thread) => boolean;
}

export function createIssueThreadFilter(input: IssueThreadFilterInput): IssueThreadFilter {
  const boardId = resolveBoardId(input.state.boardScope, input.activeBoardId, input.boards);
  const issueById = new Map(input.issues.map((issue) => [issue.id, issue]));
  const issueOf = (thread: Thread): IssueRecord | null =>
    thread.issueId ? (issueById.get(thread.issueId) ?? null) : null;
  const isArchived = (thread: Thread): boolean => {
    if ((thread.archivedAt ?? null) !== null) {
      return true;
    }
    return (issueOf(thread)?.archivedAt ?? null) !== null;
  };
  const scoped = input.threads.filter((thread) => {
    const issue = issueOf(thread);
    if (issue === null || (boardId !== null && issue.boardId !== boardId)) {
      return false;
    }
    return input.state.archivedView ? isArchived(thread) : !isArchived(thread);
  });
  const finishedIds = finishedIssueThreadIds(scoped, {
    issues: input.issues,
    boards: input.boards,
  });
  const matches = (thread: Thread): boolean => {
    const archived = isArchived(thread);
    if (input.state.archivedView ? !archived : archived) {
      return false;
    }
    const issue = issueOf(thread);
    if (issue === null) {
      return !input.state.archivedView && thread.issueId == null;
    }
    if (boardId !== null && issue.boardId !== boardId) {
      return false;
    }
    if (input.state.hiddenStatuses.includes(issue.statusKey)) {
      return false;
    }
    if (input.state.onlyActive && !input.isActive(thread)) {
      return false;
    }
    return true;
  };
  return { boardId, finishedIds, matches };
}

export function resolveBoardId(
  scope: string,
  activeBoardId: string | null,
  boards: readonly IssueBoardRecord[],
): string | null {
  if (scope === ISSUE_THREADS_SCOPE_ALL) {
    return null;
  }
  const requested = scope === ISSUE_THREADS_SCOPE_CURRENT ? activeBoardId : boardIdOfScope(scope);
  return requested !== null && boards.some((board) => board.id === requested) ? requested : null;
}
