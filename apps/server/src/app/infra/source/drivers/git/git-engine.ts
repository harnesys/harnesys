import { mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import type { WorktreeGitObservation } from '../../../../domain/source/repository-worktree.ts';
import {
  BranchNotFoundException,
  GitOperationException,
} from '../../../../domain/source/source.error.ts';
import type {
  EnsureMaterializedInput,
  EnsureMaterializedResult,
  GitCheckedOutBranch,
  GitCreateBranchInput,
  GitCreateBranchResult,
  GitRefreshInput,
  GitSwitchBranchInput,
  GitSwitchBranchResult,
} from '../../../../domain/source/source-driver.port.ts';
import { credentialHelperScript } from './git-credential-helper.ts';
import { parseWorktreePorcelain } from './git-porcelain.ts';
import { runGit } from './git-run.ts';

const PARTIAL_SUFFIX = '.harnesys-partial-';
const INSIDE_WORK_TREE = 'true';

async function pathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function isEmptyDirectory(path: string): Promise<boolean> {
  if (!(await isDirectory(path))) {
    return false;
  }
  return (await readdir(path)).length === 0;
}

export function assertSafeBranch(branch: string): void {
  const trimmed = branch.trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    trimmed.includes('..') ||
    trimmed.startsWith('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0')
  ) {
    throw new GitOperationException(`invalid branch name: ${branch}`);
  }
}

export async function refExists(cwd: string, ref: string): Promise<boolean> {
  try {
    await runGit(['show-ref', '--verify', '--quiet', ref], cwd);
    return true;
  } catch {
    return false;
  }
}

async function readHead(repoPath: string): Promise<string> {
  return await runGit(['rev-parse', 'HEAD'], repoPath);
}

async function currentBranch(repoPath: string): Promise<string | null> {
  const branch = await runGit(['symbolic-ref', '--short', 'HEAD'], repoPath).catch(() => '');
  return branch || null;
}

async function isWorkingTree(path: string): Promise<boolean> {
  if (!(await isDirectory(path))) {
    return false;
  }
  const inside = await runGit(['rev-parse', '--is-inside-work-tree'], path).catch(() => '');
  return inside === INSIDE_WORK_TREE;
}

async function assertWorkingTree(path: string): Promise<void> {
  if (!(await isWorkingTree(path))) {
    throw new GitOperationException(`not a git working tree: ${path}`);
  }
}

export async function assertCloneRoot(repoPath: string): Promise<void> {
  if (!(await isDirectory(join(repoPath, '.git')))) {
    throw new GitOperationException(`not a git clone root: ${repoPath}`);
  }
  await assertWorkingTree(repoPath);
}

async function observeClone(repoPath: string): Promise<EnsureMaterializedResult> {
  const branch = await currentBranch(repoPath);
  if (!branch) {
    throw new GitOperationException(`repository is on a detached HEAD: ${repoPath}`);
  }
  return { branch, head: await readHead(repoPath) };
}

async function tryObserveClone(repoPath: string): Promise<EnsureMaterializedResult | null> {
  const gitEntry = join(repoPath, '.git');
  if (!(await pathExists(gitEntry))) {
    return null;
  }
  if (!(await isDirectory(gitEntry))) {
    throw new GitOperationException(
      `source path is a linked worktree, not a clone root: ${repoPath}`,
    );
  }
  await assertCloneRoot(repoPath);
  return await observeClone(repoPath);
}

export async function ensureMaterialized(
  input: EnsureMaterializedInput,
): Promise<EnsureMaterializedResult> {
  const sourcePath = resolve(input.sourcePath);
  if (input.branch) {
    assertSafeBranch(input.branch);
  }
  if (!input.operationId.trim()) {
    throw new GitOperationException('operation id is required to materialize a source');
  }
  const existing = await tryObserveClone(sourcePath);
  if (existing) {
    return existing;
  }
  if (await pathExists(sourcePath)) {
    if (!(await isEmptyDirectory(sourcePath))) {
      throw new GitOperationException(`source path is not a git working tree: ${sourcePath}`);
    }
    await rm(sourcePath, { recursive: true, force: true });
  }
  const partialPath = `${sourcePath}${PARTIAL_SUFFIX}${input.operationId}`;
  await rm(partialPath, { recursive: true, force: true });
  await mkdir(dirname(sourcePath), { recursive: true });
  try {
    const args = input.credentialUrl
      ? ['-c', `credential.helper=${credentialHelperScript(input.credentialUrl)}`, 'clone']
      : ['clone'];
    if (input.branch) {
      args.push('--branch', input.branch);
    }
    args.push(input.url, partialPath);
    await runGit(args);
    await rename(partialPath, sourcePath);
  } catch (err) {
    await rm(partialPath, { recursive: true, force: true });
    throw err;
  }
  return await observeClone(sourcePath);
}

async function hasOriginRemote(repoPath: string): Promise<boolean> {
  const out = await runGit(['remote'], repoPath).catch(() => '');
  return out
    .split('\n')
    .map((line) => line.trim())
    .includes('origin');
}

export async function refreshWorktree(input: GitRefreshInput): Promise<void> {
  assertSafeBranch(input.branch);
  await assertCloneRoot(input.repoPath);
  await assertWorkingTree(input.worktreePath);
  const branch = await currentBranch(input.worktreePath);
  if (branch !== input.branch) {
    throw new GitOperationException(
      `worktree ${input.worktreePath} is on ${branch ?? 'a detached HEAD'}, ` +
        `expected ${input.branch}`,
    );
  }
  if (!(await hasOriginRemote(input.repoPath))) {
    throw new GitOperationException(`origin remote is missing: ${input.repoPath}`);
  }
  await runGit(['fetch', 'origin', '--prune'], input.repoPath);
  try {
    await runGit(['merge', '--ff-only', `refs/remotes/origin/${input.branch}`], input.worktreePath);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new GitOperationException(
      `fast-forward failed for branch ${input.branch}: ${message}. ` +
        'Resolve diverged history manually.',
    );
  }
}

async function resolveCommit(repoPath: string, ref: string): Promise<string> {
  if (ref.startsWith('-')) {
    throw new GitOperationException(`invalid start point: ${ref}`);
  }
  const resolved = await runGit(
    ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
    repoPath,
  ).catch(() => '');
  if (!resolved) {
    throw new GitOperationException(`start point not found: ${ref}`);
  }
  return resolved;
}

export async function resolveStartPoint(repoPath: string, from?: string): Promise<string | null> {
  const trimmed = from?.trim();
  if (!trimmed) {
    return null;
  }
  if (await refExists(repoPath, `refs/heads/${trimmed}`)) {
    return trimmed;
  }
  if (await refExists(repoPath, `refs/remotes/origin/${trimmed}`)) {
    return `origin/${trimmed}`;
  }
  return await resolveCommit(repoPath, trimmed);
}

export async function switchWorktreeBranch(
  input: GitSwitchBranchInput,
): Promise<GitSwitchBranchResult> {
  assertSafeBranch(input.branch);
  await assertCloneRoot(input.repoPath);
  await assertWorkingTree(input.worktreePath);
  const createFrom = input.createFrom?.trim();
  const current = await currentBranch(input.worktreePath);
  if (!createFrom && current === input.branch) {
    return { branch: input.branch, head: await readHead(input.worktreePath) };
  }
  const dirty = await runGit(
    ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=no'],
    input.worktreePath,
  );
  if (dirty.trim()) {
    throw new GitOperationException(
      `checkout forbidden: worktree has tracked changes: ${input.worktreePath}`,
    );
  }
  if (createFrom) {
    const startPoint = await resolveCommit(input.repoPath, createFrom);
    await runGit(['switch', '-c', input.branch, startPoint], input.worktreePath);
  } else if (await refExists(input.repoPath, `refs/heads/${input.branch}`)) {
    await runGit(['switch', input.branch], input.worktreePath);
  } else if (await refExists(input.repoPath, `refs/remotes/origin/${input.branch}`)) {
    await runGit(
      ['switch', '-c', input.branch, '--track', `origin/${input.branch}`],
      input.worktreePath,
    );
  } else {
    throw new BranchNotFoundException(input.branch);
  }
  return { branch: input.branch, head: await readHead(input.worktreePath) };
}

export async function createBranchRef(input: GitCreateBranchInput): Promise<GitCreateBranchResult> {
  assertSafeBranch(input.name);
  await assertCloneRoot(input.repoPath);
  try {
    await runGit(['check-ref-format', '--branch', input.name], input.repoPath);
  } catch {
    throw new GitOperationException(`invalid branch name: ${input.name}`);
  }
  if (await refExists(input.repoPath, `refs/heads/${input.name}`)) {
    throw new GitOperationException(`branch already exists: ${input.name}`);
  }
  const startPoint = await resolveStartPoint(input.repoPath, input.from);
  const args = ['branch', input.name];
  if (startPoint) {
    args.push(startPoint);
  }
  await runGit(args, input.repoPath);
  return {
    branch: input.name,
    baseCommit: await runGit(['rev-parse', input.name], input.repoPath),
  };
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
  if (!(await isDirectory(repoPath))) {
    return [];
  }
  const out = await runGit(['worktree', 'list', '--porcelain'], repoPath);
  return parseWorktreePorcelain(out);
}

async function countUnpushed(worktreePath: string): Promise<number> {
  try {
    const counts = await runGit(
      ['rev-list', '--left-right', '--count', '@{upstream}...HEAD'],
      worktreePath,
    );
    const parts = counts.trim().split(/\s+/);
    const ahead = Number(parts[1] ?? 0);
    return Number.isFinite(ahead) ? ahead : 0;
  } catch {
    return 0;
  }
}

export async function observeWorktreeGit(worktreePath: string): Promise<WorktreeGitObservation> {
  if (!(await pathExists(worktreePath))) {
    return { dirty: false, unpushed: false, branch: null, head: null };
  }
  const status = await runGit(
    ['--no-optional-locks', 'status', '--porcelain', '--untracked-files=no'],
    worktreePath,
  ).catch(() => '');
  const branch = await currentBranch(worktreePath);
  const head = await readHead(worktreePath).catch(() => '');
  return {
    dirty: status.trim().length > 0,
    unpushed: (await countUnpushed(worktreePath)) > 0,
    branch,
    head: head || null,
  };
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
  await runGit(['branch', '-D', branch], repoPath);
}
