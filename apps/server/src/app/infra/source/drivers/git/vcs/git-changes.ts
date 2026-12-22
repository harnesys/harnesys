import { existsSync } from 'node:fs';
import path from 'node:path';
import { execGit } from './git-exec.ts';
import { sanitizePaths } from './git-helpers.ts';

export async function stagePaths(cwd: string, paths: string[]): Promise<void> {
  const clean = sanitizePaths(paths);
  if (clean.length === 0) {
    const res = await execGit(cwd, ['add', '-A']);
    if (res.code !== 0) {
      throw new Error((res.stderr || res.stdout).trim() || `git add failed (${res.code})`);
    }
    return;
  }
  await stageSelectedPaths(cwd, clean);
}

/**
 * `git add -- <path>` fails with "pathspec did not match any files" when the
 * path is a deletion already staged in the index (the file is gone from both
 * the worktree and the index). Such a deletion is already staged, so skip the
 * add for that path while still staging the rest of the selection.
 */
async function stageSelectedPaths(cwd: string, paths: string[]): Promise<void> {
  const stageable: string[] = [];
  for (const filePath of paths) {
    if (await needsStaging(cwd, filePath)) {
      stageable.push(filePath);
    }
  }
  if (stageable.length === 0) {
    return;
  }
  await stageOrFail(cwd, ['add', '--', ...stageable]);
}

async function needsStaging(cwd: string, filePath: string): Promise<boolean> {
  if (existsSync(path.join(cwd, filePath))) {
    return true;
  }
  const inIndex = await execGit(cwd, ['ls-files', '--error-unmatch', '--', filePath]);
  if (inIndex.code === 0) {
    return true;
  }
  const inHead = await execGit(cwd, ['cat-file', '-e', `HEAD:${filePath}`]);
  return inHead.code !== 0;
}

export async function unstagePaths(cwd: string, paths: string[]): Promise<void> {
  const clean = sanitizePaths(paths);
  const args =
    clean.length === 0
      ? ['restore', '--staged', '--', '.']
      : ['restore', '--staged', '--', ...clean];
  const res = await execGit(cwd, args);
  if (res.code !== 0) {
    throw new Error((res.stderr || res.stdout).trim() || `git restore failed (${res.code})`);
  }
}

export async function discardPaths(
  cwd: string,
  paths: string[],
  untrackedPaths: string[],
): Promise<void> {
  const clean = sanitizePaths(paths);
  const cleanUntracked = sanitizePaths(untrackedPaths);
  if (clean.length === 0 && cleanUntracked.length === 0) {
    throw new Error('paths are required');
  }
  if (clean.length > 0) {
    const indexed = await filterIndexed(cwd, clean);
    if (indexed.length > 0) {
      const res = await execGit(cwd, ['restore', '--staged', '--', ...indexed]);
      if (res.code !== 0) {
        throw new Error((res.stderr || res.stdout).trim() || `git restore failed (${res.code})`);
      }
    }
    await restoreTracked(cwd, clean);
  }
  if (cleanUntracked.length > 0) {
    await cleanUntrackedPaths(cwd, cleanUntracked);
  }
}

async function filterIndexed(cwd: string, paths: string[]): Promise<string[]> {
  const indexed: string[] = [];
  for (const path of paths) {
    const res = await execGit(cwd, ['ls-files', '--error-unmatch', '--', path]);
    if (res.code === 0) {
      indexed.push(path);
    }
  }
  return indexed;
}

async function restoreTracked(cwd: string, paths: string[]): Promise<void> {
  const tracked = await filterIndexed(cwd, paths);
  if (tracked.length === 0) {
    return;
  }
  const res = await execGit(cwd, ['restore', '--source=HEAD', '--worktree', '--', ...tracked]);
  if (res.code !== 0) {
    throw new Error((res.stderr || res.stdout).trim() || `git restore failed (${res.code})`);
  }
}

async function cleanUntrackedPaths(cwd: string, paths: string[]): Promise<void> {
  const res = await execGit(cwd, ['clean', '-fd', '--', ...paths]);
  if (res.code !== 0) {
    throw new Error((res.stderr || res.stdout).trim() || `git clean failed (${res.code})`);
  }
}

export async function commitChanges(
  cwd: string,
  message: string,
  paths?: string[],
  amend?: boolean,
): Promise<void> {
  const msg = message.trim();
  if (!msg) {
    throw new Error('commit message is required');
  }
  if (msg.includes('\0')) {
    throw new Error('invalid commit message');
  }
  const clean = sanitizePaths(paths ?? []);
  if (clean.length > 0) {
    await stageSelectedPaths(cwd, clean);
  } else if (!amend) {
    await stageOrFail(cwd, ['add', '-A']);
  }
  const args = amend
    ? ['commit', '--amend', '-m', msg]
    : ['commit', '-m', msg, ...(clean.length > 0 ? ['--', ...clean] : [])];
  await runCommit(cwd, args);
}

async function stageOrFail(cwd: string, args: string[]): Promise<void> {
  const res = await execGit(cwd, args);
  if (res.code !== 0) {
    throw new Error((res.stderr || res.stdout).trim() || `git add failed (${res.code})`);
  }
}

async function runCommit(cwd: string, args: string[]): Promise<void> {
  const res = await execGit(cwd, args);
  if (res.code === 0) {
    return;
  }
  const err = (res.stderr + res.stdout).trim();
  if (/nothing to commit|no changes added/i.test(err)) {
    throw new Error('nothing to commit');
  }
  throw new Error(err || `git commit failed (${res.code})`);
}
