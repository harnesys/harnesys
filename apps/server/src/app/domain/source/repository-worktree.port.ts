import type { RepositoryWorktree, RepositoryWorktreeState } from './repository-worktree.ts';

export interface UpsertRepositoryWorktreeInput {
  id: string;
  orgId: string;
  sourceId: string;
  hostId: string;
  branch: string;
  baseCommit?: string | null;
  path: string;
  pathKey: string;
  isPrimary: boolean;
  layoutVersion: 2;
  state: RepositoryWorktreeState;
  activeRunId?: string | null;
  operationId: string;
  issueId?: string | null;
  lastErrorCode?: string | null;
  createdAt: string;
  updatedAt: string;
}

export abstract class RepositoryWorktreePort {
  abstract findById(orgId: string, worktreeId: string): Promise<RepositoryWorktree | null>;
  abstract findByIdForCleanup(
    orgId: string,
    worktreeId: string,
  ): Promise<RepositoryWorktree | null>;
  abstract findByOperationId(
    orgId: string,
    operationId: string,
  ): Promise<RepositoryWorktree | null>;
  abstract findPrimary(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<RepositoryWorktree | null>;
  abstract findActiveByBranch(
    orgId: string,
    sourceId: string,
    hostId: string,
    branch: string,
  ): Promise<RepositoryWorktree | null>;
  abstract listCreating(orgId: string): Promise<RepositoryWorktree[]>;
  abstract listForSource(orgId: string, sourceId: string): Promise<RepositoryWorktree[]>;
  abstract listForHost(
    orgId: string,
    sourceId: string,
    hostId: string,
  ): Promise<RepositoryWorktree[]>;
  abstract listForOrgHost(orgId: string, hostId: string): Promise<RepositoryWorktree[]>;
  abstract listForIssue(orgId: string, issueId: string): Promise<RepositoryWorktree[]>;
  abstract upsert(input: UpsertRepositoryWorktreeInput): Promise<RepositoryWorktree>;
  abstract setState(
    orgId: string,
    worktreeId: string,
    patch: {
      state: RepositoryWorktreeState;
      baseCommit?: string | null;
      lastErrorCode?: string | null;
      updatedAt: string;
    },
  ): Promise<void>;
  abstract setActiveRunId(
    orgId: string,
    worktreeId: string,
    activeRunId: string | null,
    updatedAt: string,
  ): Promise<void>;
  abstract clearActiveRun(orgId: string, runId: string, updatedAt: string): Promise<void>;
  abstract remove(orgId: string, worktreeId: string): Promise<void>;
}
