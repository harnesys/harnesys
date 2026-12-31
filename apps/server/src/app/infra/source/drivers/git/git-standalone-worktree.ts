import { mkdir, realpath, stat } from 'node:fs/promises';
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
  observeWorktreeGit,
  refExists,
  resolveStartPoint,
} from './git-engine.ts';
import { runGit } from './git-run.ts';
import { listCheckedOutBranches } from './vcs/git-worktree-ops.ts';

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function canonicalPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch {
    return resolve(path);
  }
}

type WorktreeEntry = Awaited<ReturnType<typeof listCheckedOutBranches>>[number];

async function findWorktreeEntry(
  entries: readonly WorktreeEntry[],
  path: string,
): Promise<WorktreeEntry | undefined> {
  const target = await canonicalPath(path);
  for (const entry of entries) {
    if ((await canonicalPath(entry.path)) === target) {
      return entry;
    }
  }
  return undefined;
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
  const existing = await findWorktreeEntry(entries, input.worktreePath);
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
  const worktreePath = await canonicalPath(input.worktreePath);
  if (worktreePath === (await canonicalPath(input.repoPath))) {
    throw new GitOperationException('the source checkout cannot be removed as a worktree');
  }
  const entries = await listCheckedOutBranches(input.repoPath);
  const entry = await findWorktreeEntry(entries, input.worktreePath);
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
