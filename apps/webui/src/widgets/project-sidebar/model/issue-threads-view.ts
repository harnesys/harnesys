import type { IssueBoardRecord, IssueRecord } from '@harnesys/studio-shared';
import type { Thread } from '@/entities/thread';
import { finishedIssueThreadIds } from './finished-issue-threads';
import {
  boardIdOfScope,
  ISSUE_THREADS_SCOPE_ALL,
  ISSUE_THREADS_SCOPE_CURRENT,
} from './issue-threads-filter.store';
import { sortThreadsByActivity } from './thread-order';

export interface IssueThreadsViewInput {
  threads: readonly Thread[];
  issues: readonly IssueRecord[];
  boards: readonly IssueBoardRecord[];
  boardScope: string;
  activeBoardId: string | null;
  activeThreadId: string | null;
  onlyActive: boolean;
  showFinished: boolean;
  isActive: (thread: Thread) => boolean;
}

export interface IssueThreadsView {
  boardId: string | null;
  total: number;
  visible: Thread[];
  finishedShown: number;
  hiddenFinished: number;
}

export function issueThreadsView(input: IssueThreadsViewInput): IssueThreadsView {
  const boardId = resolveBoardId(input.boardScope, input.activeBoardId, input.boards);
  const issueById = new Map(input.issues.map((issue) => [issue.id, issue]));
  const scoped = input.threads.filter((thread) => {
    const issue = thread.issueId ? issueById.get(thread.issueId) : undefined;
    if (!issue || issue.archivedAt !== null) {
      return false;
    }
    return boardId === null || issue.boardId === boardId;
  });
  const finishedIds = finishedIssueThreadIds(scoped, {
    issues: input.issues,
    boards: input.boards,
  });
  const filtered = input.onlyActive ? scoped.filter(input.isActive) : scoped;
  const finishedShown = filtered.filter((thread) => finishedIds.has(thread.id)).length;
  const visible = input.showFinished
    ? filtered
    : filtered.filter(
        (thread) => !finishedIds.has(thread.id) || thread.id === input.activeThreadId,
      );
  const hiddenFinished = input.showFinished
    ? 0
    : filtered.filter((thread) => finishedIds.has(thread.id) && thread.id !== input.activeThreadId)
        .length;
  return {
    boardId,
    total: scoped.length,
    visible: sortThreadsByActivity(visible, input.isActive),
    finishedShown,
    hiddenFinished,
  };
}

function resolveBoardId(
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
