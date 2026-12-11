import type { MaterializationState } from '@harnesys/contracts';
import type { RepositoryWorktreeState } from './repository-worktree.ts';

export type SourcePathEntryKind = 'source' | 'worktree';

export interface SourcePathEntry {
  path: string;
  pathKey: string;
  kind: SourcePathEntryKind;
  sourceId: string;
  worktreeId: string | null;
  state: MaterializationState | RepositoryWorktreeState;
}

export interface AssertSourcePathAvailableOptions {
  allowEqualSourceId?: string;
}

export abstract class SourcePathRegistryPort {
  abstract listPaths(orgId: string, hostId: string): Promise<SourcePathEntry[]>;
  abstract assertAvailable(
    orgId: string,
    hostId: string,
    path: string,
    options?: AssertSourcePathAvailableOptions,
  ): Promise<void>;
}
