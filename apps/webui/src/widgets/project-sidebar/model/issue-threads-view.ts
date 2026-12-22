import type { IssueBoardRecord, IssueRecord } from '@harnesys/studio-shared';
import type { Thread } from '@/entities/thread';
import type { IssueThreadFilterState } from './issue-thread-filter';
import { createIssueThreadFilter } from './issue-thread-filter';
import { sortThreadsByActivity } from './thread-order';

export interface IssueThreadsViewInput {
  threads: readonly Thread[];
  issues: readonly IssueRecord[];
  boards: readonly IssueBoardRecord[];
  state: IssueThreadFilterState;
  activeBoardId: string | null;
  activeThreadId: string | null;
  showFinished: boolean;
  isActive: (thread: Thread) => boolean;
}

export interface IssueThreadsView {
  boardId: string | null;
  total: number;
  visible: Thread[];
  archivedVisible: Thread[];
  finishedShown: number;
  hiddenFinished: number;
}

export function issueThreadsView(input: IssueThreadsViewInput): IssueThreadsView {
  const filter = createIssueThreadFilter({
    threads: input.threads,
    issues: input.issues,
    boards: input.boards,
    state: input.state,
    activeBoardId: input.activeBoardId,
    isActive: input.isActive,
  });
  const issueById = new Map(input.issues.map((issue) => [issue.id, issue] as const));
  const isArchived = (thread: Thread): boolean =>
    (thread.archivedAt ?? null) !== null ||
    (thread.issueId ? issueById.get(thread.issueId)?.archivedAt != null : false);
  const scoped = input.threads.filter((thread) => {
    const issue = thread.issueId
      ? input.issues.find((item) => item.id === thread.issueId)
      : undefined;
    return (
      issue !== undefined &&
      (filter.boardId === null || issue.boardId === filter.boardId) &&
      (input.state.archivedView ? isArchived(thread) : !isArchived(thread))
    );
  });
  const filtered = scoped.filter(filter.matches);
  const activeFiltered = input.state.archivedView
    ? []
    : filtered.filter((thread) => !isArchived(thread));
  const archivedFiltered = input.state.archivedView ? filtered : [];
  const finishedShown = activeFiltered.filter((thread) => filter.finishedIds.has(thread.id)).length;
  const visible = input.showFinished
    ? activeFiltered
    : activeFiltered.filter(
        (thread) => !filter.finishedIds.has(thread.id) || thread.id === input.activeThreadId,
      );
  const hiddenFinished = input.showFinished
    ? 0
    : activeFiltered.filter(
        (thread) => filter.finishedIds.has(thread.id) && thread.id !== input.activeThreadId,
      ).length;
  return {
    boardId: filter.boardId,
    total: scoped.length,
    visible: sortThreadsByActivity(visible, input.isActive),
    archivedVisible: sortThreadsByActivity(archivedFiltered, input.isActive),
    finishedShown,
    hiddenFinished,
  };
}
