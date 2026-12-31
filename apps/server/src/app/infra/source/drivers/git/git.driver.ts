import { Injectable } from '@harnesys/brix';
import type { WorktreeGitObservation } from '../../../../domain/source/repository-worktree.ts';
import {
  type ConfigureCredentialHelperInput,
  type EnsureMaterializedInput,
  type EnsureMaterializedResult,
  type GitCheckedOutBranch,
  type GitCheckoutDetachedInput,
  type GitCreateBranchInput,
  type GitCreateBranchResult,
  type GitCreateStandaloneWorktreeInput,
  type GitCreateStandaloneWorktreeResult,
  type GitDeleteLocalBranchInput,
  type GitRefreshInput,
  type GitRemoveStandaloneWorktreeInput,
  type GitRepairWorktreesInput,
  type GitSwitchBranchInput,
  type GitSwitchBranchResult,
  SourceDriverPort,
} from '../../../../domain/source/source-driver.port.ts';
import { applyCredentialHelper } from './git-credential-helper.ts';
import {
  createBranchRef,
  ensureMaterialized,
  observeWorktreeGit,
  refreshWorktree,
  switchWorktreeBranch,
} from './git-engine.ts';
import { createStandaloneWorktree, removeStandaloneWorktree } from './git-standalone-worktree.ts';
import { repairWorktrees } from './git-worktree-repair.ts';
import {
  checkoutDetachedRef,
  deleteLocalBranch,
  listCheckedOutBranches,
  listLocalBranches,
} from './vcs/git-worktree-ops.ts';

@Injectable()
export class GitDriver extends SourceDriverPort {
  readonly kind = 'git' as const;

  ensureMaterialized(input: EnsureMaterializedInput): Promise<EnsureMaterializedResult> {
    return ensureMaterialized(input);
  }

  configureCredentialHelper(input: ConfigureCredentialHelperInput): Promise<void> {
    return applyCredentialHelper(input.repoPath, input.remoteUrl, input.credentialUrl);
  }

  refresh(input: GitRefreshInput): Promise<void> {
    return refreshWorktree(input);
  }

  switchBranch(input: GitSwitchBranchInput): Promise<GitSwitchBranchResult> {
    return switchWorktreeBranch(input);
  }

  checkoutDetached(input: GitCheckoutDetachedInput): Promise<{ head: string }> {
    return checkoutDetachedRef(input);
  }

  createBranch(input: GitCreateBranchInput): Promise<GitCreateBranchResult> {
    return createBranchRef(input);
  }

  listLocalBranches(repoPath: string): Promise<string[]> {
    return listLocalBranches(repoPath);
  }

  createStandaloneWorktree(
    input: GitCreateStandaloneWorktreeInput,
  ): Promise<GitCreateStandaloneWorktreeResult> {
    return createStandaloneWorktree(input);
  }

  removeStandaloneWorktree(input: GitRemoveStandaloneWorktreeInput): Promise<void> {
    return removeStandaloneWorktree(input);
  }

  deleteLocalBranch(input: GitDeleteLocalBranchInput): Promise<void> {
    return deleteLocalBranch(input.repoPath, input.branch);
  }

  repairWorktrees(input: GitRepairWorktreesInput): Promise<void> {
    return repairWorktrees(input.repoPath);
  }

  listCheckedOutBranches(repoPath: string): Promise<GitCheckedOutBranch[]> {
    return listCheckedOutBranches(repoPath);
  }

  observeWorktree(worktreePath: string): Promise<WorktreeGitObservation> {
    return observeWorktreeGit(worktreePath);
  }
}
