import {
  GitBranchExistsError,
  GitBranchInvalidError,
  GitDirtyError,
} from '../../../../../domain/source/git-vcs.error.ts';
import type {
  GitBranch,
  GitBranches,
  GitRemoteBranches,
  GitTag,
} from '../../../../../domain/source/git-vcs.types.ts';
import { assertSafeBranch } from '../git-engine.ts';
import { execGit, execGitTrim } from './git-exec.ts';

interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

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

function parseTrack(track: string): Pick<GitBranch, 'ahead' | 'behind' | 'gone'> {
  if (!track) {
    return {};
  }
  if (track.includes('gone')) {
    return { gone: true };
  }
  const ahead = track.match(/ahead (\d+)/);
  const behind = track.match(/behind (\d+)/);
  return {
    ...(ahead ? { ahead: Number(ahead[1]) } : {}),
    ...(behind ? { behind: Number(behind[1]) } : {}),
  };
}

async function listRecentNames(
  cwd: string,
  current: string,
  localNames: string[],
): Promise<string[]> {
  const raw = await execGit(cwd, ['reflog', 'show', '--format=%gs', '-n', '120', 'HEAD'])
    .then((res) => (res.code === 0 ? res.stdout : ''))
    .catch(() => '');
  const existing = new Set(localNames);
  const ordered: string[] = [];
  const push = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed || !existing.has(trimmed) || ordered.includes(trimmed)) {
      return;
    }
    ordered.push(trimmed);
  };
  push(current);
  for (const line of raw.split('\n')) {
    const match = line.match(/^checkout: moving from \S+ to (\S+)/);
    if (match?.[1]) {
      push(match[1]);
    }
  }
  for (const name of localNames) {
    push(name);
  }
  return ordered.slice(0, 8);
}

function parseLocalBranches(
  result: GitResult,
  current: string,
): { branches: GitBranch[]; names: string[] } {
  const branches: GitBranch[] = [];
  const names: string[] = [];
  if (result.code !== 0) {
    return { branches, names };
  }
  for (const line of result.stdout.split('\n')) {
    if (!line) {
      continue;
    }
    const [rawName = '', rawUpstream = '', rawTrack = ''] = line.split('\0');
    const name = rawName.trim();
    if (!name) {
      continue;
    }
    names.push(name);
    branches.push({
      name,
      current: name === current,
      upstream: rawUpstream.trim() || null,
      ...parseTrack(rawTrack.trim()),
    });
  }
  return { branches, names };
}

function parseRemoteBranches(result: GitResult): GitRemoteBranches[] {
  const remoteGroups = new Map<string, GitBranch[]>();
  if (result.code === 0) {
    for (const line of result.stdout.split('\n')) {
      if (!line) {
        continue;
      }
      const [rawFull = '', rawSymref = ''] = line.split('\0');
      const full = rawFull.trim();
      const slash = full.indexOf('/');
      if (!full || rawSymref.trim() || full.endsWith('/HEAD') || slash <= 0) {
        continue;
      }
      if (slash === full.length - 1) {
        continue;
      }
      const remote = full.slice(0, slash);
      const list = remoteGroups.get(remote) ?? [];
      list.push({ name: full.slice(slash + 1), current: false });
      remoteGroups.set(remote, list);
    }
  }
  return [...remoteGroups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, branches]) => ({
      name,
      branches: branches.sort((a, b) => a.name.localeCompare(b.name)),
    }));
}

function parseTags(result: GitResult): GitTag[] {
  if (result.code !== 0) {
    return [];
  }
  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name }));
}

export async function listBranches(cwd: string): Promise<GitBranches> {
  const [currentRaw, localResult, remoteResult, tagResult] = await Promise.all([
    execGitTrim(cwd, ['symbolic-ref', '--short', 'HEAD']).catch(() => ''),
    execGit(cwd, [
      'for-each-ref',
      '--format=%(refname:short)%00%(upstream:short)%00%(upstream:track,nobracket)',
      'refs/heads',
    ]).catch((): GitResult => ({ code: 1, stdout: '', stderr: '' })),
    execGit(cwd, ['for-each-ref', '--format=%(refname:short)%00%(symref)', 'refs/remotes']).catch(
      (): GitResult => ({ code: 1, stdout: '', stderr: '' }),
    ),
    execGit(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/tags']).catch(
      (): GitResult => ({ code: 1, stdout: '', stderr: '' }),
    ),
  ]);
  const current = currentRaw.trim();
  const parsed = parseLocalBranches(localResult, current);
  if (parsed.branches.length === 0 && current) {
    parsed.names.push(current);
    parsed.branches.push({ name: current, current: true, upstream: null });
  }
  const localByName = new Map(parsed.branches.map((entry) => [entry.name, entry]));
  const recentNames = await listRecentNames(cwd, current, parsed.names);
  const recent = recentNames
    .map((name) => localByName.get(name))
    .filter((entry): entry is GitBranch => entry !== undefined);
  return {
    local: parsed.branches,
    recent,
    remotes: parseRemoteBranches(remoteResult),
    tags: parseTags(tagResult),
  };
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
