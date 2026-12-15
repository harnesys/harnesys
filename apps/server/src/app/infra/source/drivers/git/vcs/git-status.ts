import { countGitFileStatuses } from '@harnesys/studio-shared';
import type {
  GitBranch,
  GitFileStatusMap,
  GitFileStatusResponse,
  GitStatusResponse,
} from '../../../../../domain/source/git-vcs.types.ts';
import { execGit, execGitTrim } from './git-exec.ts';
import { parsePorcelain, parsePorcelainSides } from './git-helpers.ts';

const STATUS_ARGS = [
  '--no-optional-locks',
  'status',
  '--porcelain=v1',
  '-z',
  '--no-renames',
  '--untracked-files=all',
];
const MAX_INCREMENTAL_PATHS = 128;

export interface GitStatusState {
  map: GitFileStatusMap;
  staged: Set<string>;
  unstaged: Set<string>;
}

export type GitStatusCache = Map<string, GitStatusState>;

export async function getStatus(
  safeCwd: string,
  getAheadBehind: (cwd: string) => Promise<{
    ahead: number;
    behind: number;
  }>,
  getVersion: () => Promise<string | null>,
  listBranches: (cwd: string) => Promise<{
    local: GitBranch[];
    recent: GitBranch[];
  }>,
): Promise<GitStatusResponse> {
  const inside = await execGitTrim(safeCwd, ['rev-parse', '--is-inside-work-tree']).catch(() => '');
  if (inside !== 'true') {
    return { isGit: false, gitVersion: await getVersion().catch(() => null) };
  }
  const [branchRaw, head, porcelain, aheadBehind, version, userName, userEmail, remote] =
    await Promise.all([
      execGitTrim(safeCwd, ['symbolic-ref', '--short', 'HEAD']).catch(() => ''),
      execGitTrim(safeCwd, ['rev-parse', '--short', 'HEAD']).catch(() => ''),
      execGit(safeCwd, STATUS_ARGS)
        .then((r) => (r.code === 0 ? r.stdout : ''))
        .catch(() => ''),
      getAheadBehind(safeCwd),
      getVersion().catch(() => null),
      execGitTrim(safeCwd, ['config', '--get', 'user.name']).catch(() => ''),
      execGitTrim(safeCwd, ['config', '--get', 'user.email']).catch(() => ''),
      execGitTrim(safeCwd, ['config', '--get', 'remote.origin.url']).catch(() => ''),
    ]);
  const headState = await resolveHeadState(safeCwd, branchRaw, head);
  const counts = countGitFileStatuses(parsePorcelain(porcelain));
  const dirtyCount = Object.values(counts).reduce((a, b) => a + b, 0);
  const branches = await listBranches(safeCwd).catch(() => ({
    local: [] as GitBranch[],
    recent: [] as GitBranch[],
  }));
  return {
    isGit: true,
    branch: headState.branch,
    detached: headState.detached,
    head: headState.headShort,
    ahead: aheadBehind.ahead,
    behind: aheadBehind.behind,
    dirty: dirtyCount > 0,
    dirtyCount,
    counts: dirtyCount > 0 ? counts : undefined,
    noCommits: headState.noCommits,
    gitVersion: version,
    gitUser: userName || userEmail ? { name: userName || null, email: userEmail || null } : null,
    remote: remote || null,
    branches,
  };
}

async function resolveHeadState(
  safeCwd: string,
  branchRaw: string,
  head: string,
): Promise<{
  branch: string | null;
  detached: boolean;
  headShort: string | null;
  noCommits: boolean;
}> {
  if (branchRaw) {
    return { branch: branchRaw, detached: false, headShort: head || null, noCommits: false };
  }
  const verify = await execGitTrim(safeCwd, ['rev-parse', '--verify', 'HEAD']).catch(() => '');
  if (!verify) {
    const headRef = await execGitTrim(safeCwd, ['symbolic-ref', 'HEAD']).catch(() => '');
    const branch = headRef.startsWith('refs/heads/') ? headRef.replace('refs/heads/', '') : null;
    return { branch, detached: false, headShort: null, noCommits: true };
  }
  return { branch: null, detached: true, headShort: head || null, noCommits: false };
}

function parseState(raw: string): GitStatusState {
  const { stagedPaths, unstagedPaths } = parsePorcelainSides(raw);
  return {
    map: parsePorcelain(raw),
    staged: new Set(stagedPaths),
    unstaged: new Set(unstagedPaths),
  };
}

function toResponse(state: GitStatusState): GitFileStatusResponse {
  return {
    map: { ...state.map },
    stagedPaths: [...state.staged],
    unstagedPaths: [...state.unstaged],
  };
}

function emptyResponse(): GitFileStatusResponse {
  return { map: {}, stagedPaths: [], unstagedPaths: [] };
}

async function runStatus(cwd: string, paths: string[]): Promise<string | null> {
  const args = paths.length > 0 ? [...STATUS_ARGS, '--', ...paths] : STATUS_ARGS;
  const result = await execGit(cwd, args);
  return result.code === 0 ? result.stdout : null;
}

export async function getFileStatus(
  safeCwd: string,
  cache: GitStatusCache,
): Promise<GitFileStatusResponse> {
  const raw = await runStatus(safeCwd, []);
  if (raw === null) {
    cache.delete(safeCwd);
    return emptyResponse();
  }
  const state = parseState(raw);
  cache.set(safeCwd, state);
  return toResponse(state);
}

export async function refreshFileStatus(
  safeCwd: string,
  cache: GitStatusCache,
  changedPaths: string[],
): Promise<GitFileStatusResponse | null> {
  const paths = normalizeChangedPaths(changedPaths);
  if (paths.length === 0) {
    return null;
  }
  const state = cache.get(safeCwd);
  if (!state || shouldFullRefresh(paths)) {
    return getFileStatus(safeCwd, cache);
  }
  const raw = await runStatus(safeCwd, paths);
  if (raw === null) {
    return getFileStatus(safeCwd, cache);
  }
  const patched = parseState(raw);
  const affected = affectedPaths(state, paths, patched);
  if (!hasStatusChanges(state, affected, patched)) {
    return null;
  }
  applyStatusPatch(state, affected, patched);
  return toResponse(state);
}

function shouldFullRefresh(paths: string[]): boolean {
  return paths.length > MAX_INCREMENTAL_PATHS || paths.some(isIgnoreFile);
}

function affectedPaths(
  state: GitStatusState,
  paths: string[],
  patched: GitStatusState,
): Set<string> {
  const affected = new Set<string>();
  for (const key of Object.keys(state.map)) {
    if (matchesAny(key, paths)) {
      affected.add(key);
    }
  }
  for (const key of Object.keys(patched.map)) {
    affected.add(key);
  }
  return affected;
}

function hasStatusChanges(
  state: GitStatusState,
  affected: Set<string>,
  patched: GitStatusState,
): boolean {
  for (const path of affected) {
    if (
      state.map[path] !== patched.map[path] ||
      state.staged.has(path) !== patched.staged.has(path) ||
      state.unstaged.has(path) !== patched.unstaged.has(path)
    ) {
      return true;
    }
  }
  return false;
}

function applyStatusPatch(
  state: GitStatusState,
  affected: Set<string>,
  patched: GitStatusState,
): void {
  for (const path of affected) {
    delete state.map[path];
    state.staged.delete(path);
    state.unstaged.delete(path);
  }
  for (const [path, status] of Object.entries(patched.map)) {
    state.map[path] = status;
    if (patched.staged.has(path)) {
      state.staged.add(path);
    }
    if (patched.unstaged.has(path)) {
      state.unstaged.add(path);
    }
  }
}

function normalizeChangedPaths(paths: string[]): string[] {
  const unique = new Set<string>();
  for (const raw of paths) {
    const path = raw.replace(/\\/g, '/').replace(/^\.\//, '');
    if (
      !path ||
      path.includes('\0') ||
      path.includes('\n') ||
      path.startsWith('/') ||
      path.split('/').includes('..')
    ) {
      continue;
    }
    unique.add(path);
  }
  return [...unique];
}

function matchesAny(path: string, prefixes: string[]): boolean {
  for (const prefix of prefixes) {
    if (path === prefix || path.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

function isIgnoreFile(path: string): boolean {
  return path === '.gitignore' || path.endsWith('/.gitignore');
}
