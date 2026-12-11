import { resolve } from 'node:path';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  GitOperationException,
  WorktreeSwitchConflictException,
} from '../../domain/source/source.error.ts';
import type { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { mapGitVcsError } from './map-git-vcs-error.ts';

const CONFLICT_PATTERN = /would be overwritten|untracked working tree|local changes|needs merge/i;

export async function switchTarget(
  driver: SourceDriverPort,
  worktreePath: string,
  repoPath: string,
  branch: string,
  createFrom: string | undefined,
) {
  try {
    return await driver.switchBranch({
      repoPath,
      worktreePath,
      branch,
      ...(createFrom ? { createFrom } : {}),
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
