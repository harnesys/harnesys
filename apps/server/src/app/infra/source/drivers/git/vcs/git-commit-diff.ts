import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { execGit } from './git-exec.ts';
import { sanitizePaths } from './git-helpers.ts';

const MAX_UNTRACKED_FILE_BYTES = 500_000;

export async function getCommitDiff(cwd: string, paths: string[]): Promise<string> {
  const clean = sanitizePaths(paths);
  if (clean.length === 0) {
    return '';
  }
  const tracked = await trackedDiff(cwd, clean);
  const untracked = await untrackedDiff(cwd, clean);
  return [tracked, untracked].filter((part) => part.length > 0).join('\n');
}

async function trackedDiff(cwd: string, paths: string[]): Promise<string> {
  const againstHead = await execGit(cwd, [
    'diff',
    '--no-color',
    '--no-ext-diff',
    '-U3',
    'HEAD',
    '--',
    ...paths,
  ]);
  if (againstHead.code === 0) {
    return againstHead.stdout;
  }
  const [staged, worktree] = await Promise.all([
    execGit(cwd, ['diff', '--no-color', '--no-ext-diff', '--cached', '-U3', '--', ...paths]),
    execGit(cwd, ['diff', '--no-color', '--no-ext-diff', '-U3', '--', ...paths]),
  ]);
  return [staged, worktree]
    .filter((res) => res.code === 0 && res.stdout.length > 0)
    .map((res) => res.stdout)
    .join('\n');
}

async function untrackedDiff(cwd: string, paths: string[]): Promise<string> {
  const listed = await execGit(cwd, ['ls-files', '--others', '--exclude-standard', '--', ...paths]);
  if (listed.code !== 0) {
    return '';
  }
  const entries = listed.stdout.split('\n').filter((entry) => entry.length > 0);
  const blocks: string[] = [];
  for (const entry of entries) {
    const block = await untrackedBlock(cwd, entry);
    if (block) {
      blocks.push(block);
    }
  }
  return blocks.join('\n\n');
}

async function untrackedBlock(cwd: string, path: string): Promise<string | null> {
  try {
    const abs = join(cwd, path);
    const info = await stat(abs);
    if (!info.isFile() || info.size > MAX_UNTRACKED_FILE_BYTES) {
      return null;
    }
    const buf = await readFile(abs);
    if (buf.includes(0)) {
      return null;
    }
    const plus = buf
      .toString('utf8')
      .split('\n')
      .map((line) => `+${line}`)
      .join('\n');
    return `--- /dev/null\n+++ b/${path}\n${plus}`;
  } catch {
    return null;
  }
}
