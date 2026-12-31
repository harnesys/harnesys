import { resolve } from 'node:path';
import type { SwitchWorktreeBranchResponse } from '@harnesys/contracts';
import type { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import type { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import type { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import type { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import type { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  BranchHasNoCommitsException,
  GitOperationException,
  WorktreeBusyException,
  WorktreeNotCleanException,
  WorktreeReservedException,
  WorktreeSwitchConflictException,
} from '../../domain/source/source.error.ts';
import type { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

const CONFLICT_PATTERN = /would be overwritten|untracked working tree|local changes|needs merge/i;

export async function switchTarget(
  driver: SourceDriverPort,
  input: {
    worktreePath: string;
    repoPath: string;
    branch: string;
    createFrom?: string;
    track?: string;
  },
) {
  const { worktreePath, repoPath, branch, createFrom, track } = input;
  try {
    return await driver.switchBranch({
      repoPath,
      worktreePath,
      branch,
      ...(createFrom ? { createFrom } : {}),
      ...(track ? { track } : {}),
    });
  } catch (err) {
    if (err instanceof GitOperationException && CONFLICT_PATTERN.test(err.message)) {
      throw new WorktreeSwitchConflictException(worktreePath, sanitize(err.message));
    }
    throw mapGitVcsError(err);
  }
}

export interface CheckoutEntry {
  path: string;
  branch: string | null;
  head: string | null;
}

export function rowPatchFor(
  row: RepositoryWorktree,
  targetId: string,
  checkedOut: readonly CheckoutEntry[],
  target: { branch: string; head: string; issueId: string | null },
): { branch: string; baseCommit: string | null; issueId: string | null } | null {
  const entry = checkedOut.find((candidate) => resolve(candidate.path) === resolve(row.path));
  const nextBranch = row.id === targetId ? target.branch : (entry?.branch ?? null);
  if (!nextBranch) {
    return null;
  }
  const nextBase = row.id === targetId ? target.head : (entry?.head ?? row.baseCommit);
  const nextIssue = row.id === targetId ? target.issueId : row.issueId;
  if (nextBranch === row.branch && nextBase === row.baseCommit && nextIssue === row.issueId) {
    return null;
  }
  return { branch: nextBranch, baseCommit: nextBase, issueId: nextIssue };
}

export function sanitize(message: string): string {
  return message
    .replace(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, 1000);
}

export async function dispatchRemoteSwitch(params: {
  input: { orgId: string; sourceId: string; worktreeId: string; createFrom?: string };
  row: RepositoryWorktree;
  repoPath: string;
  branch: string;
  operationId: string;
  commands: NodeCommandQueuePort;
  hub: FleetHubPort;
  locks: SourcePathLockPort;
}): Promise<SwitchWorktreeBranchResponse> {
  const { input, row, repoPath, branch, operationId, commands, hub, locks } = params;
  if (!row.baseCommit) {
    await locks.release(input.orgId, row.hostId, operationId).catch(() => undefined);
    throw new BranchHasNoCommitsException(repoPath, branch);
  }
  const command: WorkerCommand = {
    type: 'SOURCE_SWITCH_BRANCH',
    operationId,
    repoPath,
    worktreePath: row.path,
    branch,
    ...(input.createFrom ? { createFrom: input.createFrom } : {}),
  };
  try {
    await commands.enqueue(input.orgId, row.hostId, command);
    await hub.routeCommand(input.orgId, row.hostId, command);
  } catch (err) {
    await locks.release(input.orgId, row.hostId, operationId).catch(() => undefined);
    throw err;
  }
  return { branch, head: row.baseCommit, path: row.path };
}

export async function assertSwitchAllowed(params: {
  input: { orgId: string; worktreeId: string; releaseIssue?: boolean };
  row: RepositoryWorktree;
  executions: IssueExecutionPort;
  issues: IssueRepositoryPort;
}): Promise<void> {
  const { input, row, executions, issues } = params;
  const active = (await executions.listActive(input.orgId)).find(
    (execution) => execution.worktreeId === input.worktreeId,
  );
  if (row.activeRunId || active) {
    throw new WorktreeBusyException(input.worktreeId, row.activeRunId ?? 'active issue execution');
  }
  if (row.issueId && input.releaseIssue !== true) {
    const issue = await issues.findById(input.orgId, row.issueId);
    throw new WorktreeReservedException(input.worktreeId, issue?.title ?? null);
  }
}

export async function assertCleanWorktree(
  worktreeId: string,
  path: string,
  dirty: boolean,
  git: GitVcsPort,
): Promise<void> {
  if (!dirty) {
    return;
  }
  const status = await git.getFileStatus(path);
  const files = [...(status.stagedPaths ?? []), ...(status.unstagedPaths ?? [])];
  throw new WorktreeNotCleanException(
    worktreeId,
    `tracked changes${files.length > 0 ? `: ${files.join(', ')}` : ''}`,
  );
}
