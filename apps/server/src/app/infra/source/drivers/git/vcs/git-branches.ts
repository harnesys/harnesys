import {
  GitBranchExistsError,
  GitBranchInvalidError,
  GitDirtyError,
} from '../../../../../domain/source/git-vcs.error.ts';
import type { GitBranch } from '../../../../../domain/source/git-vcs.types.ts';
import { assertSafeBranch } from '../git-engine.ts';
import { execGit, execGitTrim } from './git-exec.ts';

function requireSafeBranch(branch: string): void {
  try {
    assertSafeBranch(branch);
  } catch {
    throw new GitBranchInvalidError(`invalid branch name: ${branch}`);
  }
}

function requireSafeStartPoint(from: string): void {
  const trimmed = from.trim();
  if (!trimmed || trimmed.startsWith('-') || /[\0\r\n\s]/.test(trimmed)) {
    throw new GitBranchInvalidError(`invalid start point: ${from}`);
  }
}

export async function listBranches(cwd: string): Promise<{
  local: GitBranch[];
  recent: GitBranch[];
}> {
  const current = await execGitTrim(cwd, ['branch', '--show-current']).catch(() => '');
  const raw = await execGitTrim(cwd, [
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname:short)',
    'refs/heads',
  ]).catch(() => '');
  let names = raw ? raw.split('\n').filter(Boolean) : [];
  if (names.length === 0) {
    const fb = await execGitTrim(cwd, ['branch', '--format=%(refname:short)']).catch(() => '');
    names = fb ? fb.split('\n').filter(Boolean) : [];
  }
  if (names.length === 0 && current) {
    names = [current];
  }
  const local: GitBranch[] = names.map((n) => ({
    name: n.trim(),
    current: n.trim() === current,
  }));
  return { local, recent: local.slice(0, 5) };
}

export async function checkoutBranch(cwd: string, branch: string): Promise<void> {
  requireSafeBranch(branch);
  const res = await execGit(cwd, ['checkout', branch]);
  if (res.code === 0) {
    return;
  }
  const err = res.stderr + res.stdout;
  if (/already exists/i.test(err)) {
    throw new GitBranchExistsError(err.trim());
  }
  if (/would be overwritten|local changes|needs merge|overwritten by checkout/i.test(err)) {
    throw new GitDirtyError(err.trim());
  }
  throw new Error(err.trim() || `git checkout failed (${res.code})`);
}

export async function mergeBranch(cwd: string, branch: string): Promise<void> {
  requireSafeBranch(branch);
  const res = await execGit(cwd, ['merge', '--', branch]);
  if (res.code === 0) {
    return;
  }
  const err = (res.stderr + res.stdout).trim();
  if (/would be overwritten|local changes/i.test(err)) {
    throw new GitDirtyError(err);
  }
  throw new Error(err || `git merge failed (${res.code})`);
}

export async function createBranch(
  cwd: string,
  name: string,
  checkout: boolean,
  from?: string,
): Promise<void> {
  requireSafeBranch(name);
  if (from !== undefined && from !== '') {
    requireSafeStartPoint(from);
  }
  const ok = await validateBranchName(cwd, name);
  if (!ok) {
    throw new GitBranchInvalidError(`invalid branch name: ${name}`);
  }
  const args = checkout ? ['checkout', '-b', name] : ['branch', '--', name];
  if (from) {
    args.push(from);
  }
  const res = await execGit(cwd, args);
  if (res.code === 0) {
    return;
  }
  const err = (res.stderr + res.stdout).trim();
  if (/already exists/i.test(err)) {
    throw new GitBranchExistsError(err);
  }
  throw new Error(err || `git branch failed (${res.code})`);
}

export async function validateBranchName(cwd: string, name: string): Promise<boolean> {
  try {
    assertSafeBranch(name);
  } catch {
    return false;
  }
  const res = await execGit(cwd, ['check-ref-format', '--branch', name]);
  return res.code === 0;
}
