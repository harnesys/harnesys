import type { WorkspaceRef } from '@harnesys/contracts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';

export type ThreadWorkspaceOwner = 'issue' | 'thread';
export type ThreadWorkspaceLockReason = 'active_run' | 'issue_worktree';

export interface ThreadWorkspaceSnapshot {
  owner: ThreadWorkspaceOwner;
  ref: WorkspaceRef | null;
  branch: string | null;
  locked: boolean;
  lockedReason: ThreadWorkspaceLockReason | null;
  issueId: string | null;
  worktreeId: string | null;
}

export interface ThreadWorkspaceWriteOptions {
  allowActiveRun?: boolean;
  actorAgentId?: string | null;
  branch?: string | null;
  now?: string;
}

export interface ThreadWorkspaceWriteResult {
  owner: ThreadWorkspaceOwner;
  ref: WorkspaceRef | null;
  branch: string | null;
  thread: ThreadRecord | null;
  issue: IssueRecord | null;
}
