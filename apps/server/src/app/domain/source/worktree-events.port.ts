export type WorktreeSettledState = 'ready' | 'failed';

export interface WorktreeSettledEvent {
  orgId: string;
  worktreeId: string;
  sourceId: string;
  branch: string;
  issueId: string | null;
  state: WorktreeSettledState;
  lastErrorCode: string | null;
}

export type WorktreeSettledListener = (event: WorktreeSettledEvent) => void;

export abstract class WorktreeEventsPort {
  abstract subscribe(listener: WorktreeSettledListener): () => void;
  abstract emit(event: WorktreeSettledEvent): void;
}
