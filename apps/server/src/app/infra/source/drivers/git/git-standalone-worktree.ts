import { mkdir, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  BranchNotFoundException,
  GitOperationException,
  SourcePathTakenException,
  WorktreeBranchInUseException,
} from '../../../../domain/source/source.error.ts';
import type {
  GitCreateStandaloneWorktreeInput,
  GitCreateStandaloneWorktreeResult,
  GitRemoveStandaloneWorktreeInput,
} from '../../../../domain/source/source-driver.port.ts';
import {
  assertCloneRoot,
  assertSafeBranch,
  listCheckedOutBranches,
  observeWorktreeGit,
  refExists,
  resolveStartPoint,
} from './git-engine.ts';
import { runGit } from './git-run.ts';

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function readHead(worktreePath: string): Promise<string> {
  return await runGit(['rev-parse', 'HEAD'], worktreePath);
}

export async function createStandaloneWorktree(
  input: GitCreateStandaloneWorktreeInput,
): Promise<GitCreateStandaloneWorktreeResult> {
  assertSafeBranch(input.branch);
  await assertCloneRoot(input.repoPath);
  const worktreePath = resolve(input.worktreePath);
  if (worktreePath === resolve(input.repoPath)) {
    throw new GitOperationException('worktree path must differ from the source root');
  }
  const entries = await listCheckedOutBranches(input.repoPath);
  const existing = entries.find((entry) => resolve(entry.path) === worktreePath);
  if (existing) {
    if (existing.branch !== input.branch) {
      throw new SourcePathTakenException(worktreePath);
    }
    return { path: worktreePath, branch: input.branch, baseCommit: await readHead(worktreePath) };
  }
  if (await pathExists(worktreePath)) {
    throw new SourcePathTakenException(worktreePath);
  }
  const occupied = entries.find((entry) => entry.branch === input.branch);
  if (occupied) {
    throw new WorktreeBranchInUseException(input.branch, occupied.path);
  }
  await mkdir(dirname(worktreePath), { recursive: true });
  if (input.createBranch) {
    if (await refExists(input.repoPath, `refs/heads/${input.branch}`)) {
      throw new GitOperationException(`branch already exists: ${input.branch}`);
    }
    const startPoint = await resolveStartPoint(input.repoPath, input.from);
    const args = ['worktree', 'add', '-b', input.branch, worktreePath];
    if (startPoint) {
      args.push(startPoint);
    }
    await runGit(args, input.repoPath);
  } else if (await refExists(input.repoPath, `refs/heads/${input.branch}`)) {
    await runGit(['worktree', 'add', worktreePath, input.branch], input.repoPath);
  } else if (await refExists(input.repoPath, `refs/remotes/origin/${input.branch}`)) {
    await runGit(
      ['worktree', 'add', '--track', '-b', input.branch, worktreePath, `origin/${input.branch}`],
      input.repoPath,
    );
  } else {
    throw new BranchNotFoundException(input.branch);
  }
  return {
    path: worktreePath,
    branch: input.branch,
    baseCommit: await readHead(worktreePath),
  };
}

export async function removeStandaloneWorktree(
  input: GitRemoveStandaloneWorktreeInput,
): Promise<void> {
  await assertCloneRoot(input.repoPath);
  const worktreePath = resolve(input.worktreePath);
  if (worktreePath === resolve(input.repoPath)) {
    throw new GitOperationException('the source checkout cannot be removed as a worktree');
  }
  const entries = await listCheckedOutBranches(input.repoPath);
  const entry = entries.find((candidate) => resolve(candidate.path) === worktreePath);
  if (!entry) {
    await runGit(['worktree', 'prune'], input.repoPath).catch(() => undefined);
    return;
  }
  const observation = await observeWorktreeGit(worktreePath);
  if (observation.dirty) {
    throw new GitOperationException(`worktree has tracked changes: ${worktreePath}`);
  }
  if (observation.unpushed) {
    throw new GitOperationException(`worktree has unpushed commits: ${worktreePath}`);
  }
  await runGit(['worktree', 'remove', worktreePath], input.repoPath);
  await runGit(['worktree', 'prune'], input.repoPath).catch(() => undefined);
}
