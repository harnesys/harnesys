import type { Logger } from '@harnesys/brix';
import type { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import type { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import type { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';

export interface PeerLink {
  get(): { orgId: string; nodeId: string } | null;
}

export interface SourceFrameDeps {
  materializations: SourceMaterializationPort;
  materializationEvents: MaterializationEventsPort;
  worktrees: RepositoryWorktreePort;
  worktreeEvents: WorktreeEventsPort;
  locks: SourcePathLockPort;
  log: Logger;
}
