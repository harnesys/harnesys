import type { RepositoryWorktreeState } from './repository-worktree.ts';

export interface WorktreeSettledEvent {
  orgId: string;
  worktreeId: string;
  sourceId: string;
  branch: string;
  issueId: string | null;
  state: RepositoryWorktreeState;
  lastErrorCode: string | null;
}

export type WorktreeSettledListener = (event: WorktreeSettledEvent) => void;

export abstract class WorktreeEventsPort {
  abstract subscribe(listener: WorktreeSettledListener): () => void;
  abstract emit(event: WorktreeSettledEvent): void;
}
