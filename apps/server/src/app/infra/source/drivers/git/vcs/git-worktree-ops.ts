import { stat } from 'node:fs/promises';
import {
  BranchNotFoundException,
  GitOperationException,
} from '../../../../../domain/source/source.error.ts';
import type { GitCheckedOutBranch } from '../../../../../domain/source/source-driver.port.ts';
import { assertCloneRoot, assertWorkingTree, refExists, resolveCommit } from '../git-engine.ts';
import { parseWorktreePorcelain } from '../git-porcelain.ts';
import { assertSafeBranch, hasControlChar, runGit } from '../git-run.ts';

export async function checkoutDetachedRef(input: {
  repoPath: string;
  worktreePath: string;
  ref: string;
}): Promise<{ head: string }> {
  const ref = input.ref.trim();
  if (!ref || ref.startsWith('-') || hasControlChar(ref) || /\s/.test(ref)) {
    throw new GitOperationException(`invalid ref: ${input.ref}`);
  }
  await assertCloneRoot(input.repoPath);
  await assertWorkingTree(input.worktreePath);
  const commit = await resolveCommit(input.repoPath, ref);
  const dirty = await runGit(
    ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=no'],
    input.worktreePath,
  );
  if (dirty.trim()) {
    throw new GitOperationException(
      `checkout forbidden: worktree has tracked changes: ${input.worktreePath}`,
    );
  }
  await runGit(['switch', '--detach', commit], input.worktreePath);
  return { head: await runGit(['rev-parse', 'HEAD'], input.worktreePath) };
}

export async function listLocalBranches(repoPath: string): Promise<string[]> {
  await assertCloneRoot(repoPath);
  const out = await runGit(['for-each-ref', '--format=%(refname:short)', 'refs/heads'], repoPath);
  return out
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .sort();
}

export async function listCheckedOutBranches(repoPath: string): Promise<GitCheckedOutBranch[]> {
  const isDirectory = await stat(repoPath).then(
    (entry) => entry.isDirectory(),
    () => false,
  );
  if (!isDirectory) {
    return [];
  }
  const out = await runGit(['worktree', 'list', '--porcelain'], repoPath);
  return parseWorktreePorcelain(out);
}

export async function deleteLocalBranch(repoPath: string, branch: string): Promise<void> {
  assertSafeBranch(branch);
  await assertCloneRoot(repoPath);
  if (!(await refExists(repoPath, `refs/heads/${branch}`))) {
    throw new BranchNotFoundException(branch);
  }
  const checkedOut = await listCheckedOutBranches(repoPath);
  const occupied = checkedOut.find((entry) => entry.branch === branch);
  if (occupied) {
    throw new GitOperationException(`branch is checked out at ${occupied.path}: ${branch}`);
  }
  await runGit(['branch', '-D', '--', branch], repoPath);
}
