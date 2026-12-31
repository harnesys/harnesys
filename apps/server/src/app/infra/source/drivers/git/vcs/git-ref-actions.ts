import {
  GitBranchExistsError,
  GitBranchInvalidError,
} from '../../../../../domain/source/git-vcs.error.ts';
import type { GitCompareResponse } from '../../../../../domain/source/git-vcs.types.ts';
import { validateBranchName } from './git-branches.ts';
import { execGit, execGitTrim } from './git-exec.ts';

const MAX_COMPARE_PATCH_CHARS = 400_000;

function requireSafeRef(ref: string): void {
  const trimmed = ref.trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('/') ||
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    /[\0\r\n\s]/.test(trimmed)
  ) {
    throw new GitBranchInvalidError(`invalid ref: ${ref}`);
  }
}

export async function renameBranch(cwd: string, oldName: string, newName: string): Promise<void> {
  const from = oldName.trim();
  const to = newName.trim();
  requireSafeRef(from);
  requireSafeRef(to);
  if (!(await validateBranchName(cwd, to))) {
    throw new GitBranchInvalidError(`invalid branch name: ${to}`);
  }
  const exists = await execGit(cwd, ['show-ref', '--verify', '--quiet', `refs/heads/${from}`]);
  if (exists.code !== 0) {
    throw new Error(`branch not found: ${from}`);
  }
  const occupied = await execGit(cwd, ['show-ref', '--verify', '--quiet', `refs/heads/${to}`]);
  if (occupied.code === 0) {
    throw new GitBranchExistsError(`branch already exists: ${to}`);
  }
  const res = await execGit(cwd, ['branch', '-m', from, to]);
  if (res.code === 0) {
    return;
  }
  const err = (res.stderr + res.stdout).trim();
  if (/already exists/i.test(err)) {
    throw new GitBranchExistsError(err);
  }
  throw new Error(err || `git branch rename failed (${res.code})`);
}

export async function deleteTag(cwd: string, tag: string): Promise<void> {
  const name = tag.trim();
  requireSafeRef(name);
  const exists = await execGit(cwd, ['show-ref', '--verify', '--quiet', `refs/tags/${name}`]);
  if (exists.code !== 0) {
    throw new Error(`tag not found: ${name}`);
  }
  const res = await execGit(cwd, ['tag', '-d', name]);
  if (res.code !== 0) {
    throw new Error((res.stderr + res.stdout).trim() || `git tag delete failed (${res.code})`);
  }
}

export async function rebaseBranch(cwd: string, onto: string): Promise<void> {
  const target = onto.trim();
  requireSafeRef(target);
  const commit = await execGitTrim(cwd, ['rev-parse', '--verify', '--quiet', `${target}^{commit}`]);
  if (!commit) {
    throw new Error(`cannot rebase onto missing ref: ${target}`);
  }
  const res = await execGit(cwd, ['rebase', commit]);
  if (res.code === 0) {
    return;
  }
  const err = (res.stderr + res.stdout).trim();
  throw new Error(err || `git rebase failed (${res.code})`);
}

export async function compareRefs(
  cwd: string,
  ref: string,
  against?: string,
): Promise<GitCompareResponse> {
  const target = ref.trim();
  requireSafeRef(target);
  const againstRef = against?.trim();
  if (againstRef) {
    requireSafeRef(againstRef);
  }
  const refCommit = await resolveCommitOrThrow(cwd, target);
  const args = ['diff', '--no-color', '--no-ext-diff', '-U3'];
  if (againstRef) {
    const againstCommit = await resolveCommitOrThrow(cwd, againstRef);
    args.push(`${againstCommit}...${refCommit}`);
  } else {
    args.push(refCommit);
  }
  const res = await execGit(cwd, args);
  if (res.code !== 0) {
    throw new Error((res.stderr + res.stdout).trim() || `git diff failed (${res.code})`);
  }
  const patch = res.stdout;
  const truncated = patch.length > MAX_COMPARE_PATCH_CHARS;
  return {
    ref: target,
    against: againstRef || null,
    patch: truncated ? patch.slice(0, MAX_COMPARE_PATCH_CHARS) : patch,
    truncated,
  };
}

async function resolveCommitOrThrow(cwd: string, ref: string): Promise<string> {
  const commit = await execGitTrim(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
  if (!commit) {
    throw new Error(`ref not found: ${ref}`);
  }
  return commit;
}
