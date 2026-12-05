import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { WorktreeSettledEvent } from '../../domain/source/worktree-events.port.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';

export interface SettleWorktreeDeps {
  worktrees: RepositoryWorktreePort;
  worktreeEvents: WorktreeEventsPort;
}

export interface SettleWorktreePatch {
  baseCommit?: string | null;
}

export async function settleWorktree(
  deps: SettleWorktreeDeps,
  event: WorktreeSettledEvent,
  patch: SettleWorktreePatch,
  now: string,
): Promise<void> {
  await deps.worktrees.setState(event.orgId, event.worktreeId, {
    state: event.state,
    lastErrorCode: event.lastErrorCode,
    ...(patch.baseCommit === undefined ? {} : { baseCommit: patch.baseCommit }),
    updatedAt: now,
  });
  deps.worktreeEvents.emit(event);
}
