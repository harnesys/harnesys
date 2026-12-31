import type { WorktreeGitObservation } from './repository-worktree.ts';

export type { GitRepoPaths } from './git-repo-paths.ts';

export interface EnsureMaterializedInput {
  sourcePath: string;
  url: string;
  branch?: string;
  operationId: string;
  credentialUrl?: string;
}

export interface EnsureMaterializedResult {
  branch: string;
  head: string;
}

export interface ConfigureCredentialHelperInput {
  repoPath: string;
  remoteUrl: string;
  credentialUrl: string;
}

export interface GitRefreshInput {
  repoPath: string;
  worktreePath: string;
  branch: string;
}

export interface GitSwitchBranchInput {
  repoPath: string;
  worktreePath: string;
  branch: string;
  createFrom?: string;
  track?: string;
}

export interface GitSwitchBranchResult {
  branch: string;
  head: string;
}

export interface GitCheckoutDetachedInput {
  repoPath: string;
  worktreePath: string;
  ref: string;
}

export interface GitCreateBranchInput {
  repoPath: string;
  name: string;
  from?: string;
}

export interface GitCreateBranchResult {
  branch: string;
  baseCommit: string;
}

export interface GitCreateStandaloneWorktreeInput {
  repoPath: string;
  worktreePath: string;
  branch: string;
  createBranch?: boolean;
  from?: string;
}

export interface GitCreateStandaloneWorktreeResult {
  path: string;
  branch: string;
  baseCommit: string;
}

export interface GitRemoveStandaloneWorktreeInput {
  repoPath: string;
  worktreePath: string;
}

export interface GitDeleteLocalBranchInput {
  repoPath: string;
  branch: string;
}

export interface GitRepairWorktreesInput {
  repoPath: string;
}

export interface GitCheckedOutBranch {
  path: string;
  branch: string | null;
  head: string | null;
}

export abstract class SourceDriverPort {
  abstract readonly kind: 'git';

  abstract ensureMaterialized(input: EnsureMaterializedInput): Promise<EnsureMaterializedResult>;

  abstract configureCredentialHelper(input: ConfigureCredentialHelperInput): Promise<void>;

  abstract refresh(input: GitRefreshInput): Promise<void>;

  abstract switchBranch(input: GitSwitchBranchInput): Promise<GitSwitchBranchResult>;

  abstract checkoutDetached(input: GitCheckoutDetachedInput): Promise<{ head: string }>;

  abstract createBranch(input: GitCreateBranchInput): Promise<GitCreateBranchResult>;

  abstract listLocalBranches?(repoPath: string): Promise<string[]>;

  abstract createStandaloneWorktree(
    input: GitCreateStandaloneWorktreeInput,
  ): Promise<GitCreateStandaloneWorktreeResult>;

  abstract removeStandaloneWorktree(input: GitRemoveStandaloneWorktreeInput): Promise<void>;

  abstract deleteLocalBranch(input: GitDeleteLocalBranchInput): Promise<void>;

  abstract repairWorktrees(input: GitRepairWorktreesInput): Promise<void>;

  abstract listCheckedOutBranches(repoPath: string): Promise<GitCheckedOutBranch[]>;

  abstract observeWorktree(worktreePath: string): Promise<WorktreeGitObservation>;
}
