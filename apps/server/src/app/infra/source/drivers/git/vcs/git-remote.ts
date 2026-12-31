import { execGit, execGitTrim } from './git-exec.ts';

const REMOTE_PROTOCOL_ARGS = ['-c', 'protocol.file.allow=never'] as const;

function requireSafeRef(ref: string): string {
  const trimmed = ref.trim();
  if (
    !trimmed ||
    trimmed.startsWith('-') ||
    trimmed.startsWith('/') ||
    trimmed.includes('..') ||
    /[\0\r\n\s]/.test(trimmed)
  ) {
    throw new Error(`invalid ref: ${ref}`);
  }
  return trimmed;
}

function requireSafeRemote(remote: string): string {
  const trimmed = remote.trim();
  if (!/^[A-Za-z0-9._-]+$/.test(trimmed) || trimmed === '.' || trimmed === '..') {
    throw new Error(`invalid remote: ${remote}`);
  }
  return trimmed;
}

export async function pushRemote(cwd: string): Promise<void> {
  const res = await execGit(cwd, [...REMOTE_PROTOCOL_ARGS, 'push']);
  if (res.code === 0) {
    return;
  }
  const err = (res.stderr + res.stdout).trim();
  if (/has no upstream|set-upstream|unknown.*upstream/i.test(err)) {
    const retry = await execGit(cwd, [...REMOTE_PROTOCOL_ARGS, 'push', '-u', 'origin', 'HEAD']);
    if (retry.code === 0) {
      return;
    }
    const retryErr = (retry.stderr + retry.stdout).trim();
    throw new Error(retryErr || err || `git push failed (${retry.code})`);
  }
  throw new Error(err || `git push failed (${res.code})`);
}

export async function pushRef(cwd: string, input: { ref: string; tag?: boolean }): Promise<void> {
  const ref = requireSafeRef(input.ref);
  if (input.tag === true) {
    const res = await execGit(cwd, [...REMOTE_PROTOCOL_ARGS, 'push', 'origin', `refs/tags/${ref}`]);
    if (res.code !== 0) {
      throw new Error((res.stderr + res.stdout).trim() || `git push tag failed (${res.code})`);
    }
    return;
  }
  const configured = await execGitTrim(cwd, ['config', '--get', `branch.${ref}.remote`]).catch(
    () => '',
  );
  const remote = requireSafeRemote(configured && configured !== '.' ? configured : 'origin');
  const res = await execGit(cwd, [
    ...REMOTE_PROTOCOL_ARGS,
    'push',
    '-u',
    remote,
    `refs/heads/${ref}:refs/heads/${ref}`,
  ]);
  if (res.code !== 0) {
    throw new Error((res.stderr + res.stdout).trim() || `git push failed (${res.code})`);
  }
}

export async function deleteRemoteBranch(
  cwd: string,
  remote: string,
  branch: string,
): Promise<void> {
  const safeRemote = requireSafeRemote(remote);
  const safeBranch = requireSafeRef(branch);
  const res = await execGit(cwd, [
    ...REMOTE_PROTOCOL_ARGS,
    'push',
    safeRemote,
    '--delete',
    `refs/heads/${safeBranch}`,
  ]);
  if (res.code !== 0) {
    throw new Error((res.stderr + res.stdout).trim() || `git push --delete failed (${res.code})`);
  }
}

export async function updateLocalBranch(cwd: string, branch: string): Promise<void> {
  const name = requireSafeRef(branch);
  const current = await execGitTrim(cwd, ['symbolic-ref', '--short', 'HEAD']).catch(() => '');
  if (current === name) {
    throw new Error(`branch is currently checked out: ${name}`);
  }
  const worktrees = await execGitTrim(cwd, ['worktree', 'list', '--porcelain']).catch(() => '');
  if (worktrees.split('\n').some((line) => line.trim() === `branch refs/heads/${name}`)) {
    throw new Error(`branch is checked out in another worktree: ${name}`);
  }
  const upstream = await execGitTrim(cwd, [
    'for-each-ref',
    '--format=%(upstream:short)',
    `refs/heads/${name}`,
  ]).catch(() => '');
  if (!upstream) {
    throw new Error(`branch has no upstream: ${name}`);
  }
  const slash = upstream.indexOf('/');
  if (slash <= 0 || slash === upstream.length - 1) {
    throw new Error(`invalid upstream for '${name}': ${upstream}`);
  }
  const remote = requireSafeRemote(upstream.slice(0, slash));
  const remoteBranch = requireSafeRef(upstream.slice(slash + 1));
  const fetched = await execGit(cwd, [
    ...REMOTE_PROTOCOL_ARGS,
    'fetch',
    remote,
    `refs/heads/${remoteBranch}`,
  ]);
  if (fetched.code !== 0) {
    throw new Error(
      (fetched.stderr + fetched.stdout).trim() || `git fetch failed (${fetched.code})`,
    );
  }
  const oldSha = await execGitTrim(cwd, ['rev-parse', `refs/heads/${name}`]);
  const newSha = await execGitTrim(cwd, ['rev-parse', 'FETCH_HEAD']);
  if (!oldSha || !newSha) {
    throw new Error(`could not resolve '${name}' or '${upstream}'`);
  }
  if (oldSha === newSha) {
    return;
  }
  const ancestor = await execGit(cwd, ['merge-base', '--is-ancestor', oldSha, newSha]);
  if (ancestor.code !== 0) {
    throw new Error(`cannot fast-forward '${name}' to '${upstream}'`);
  }
  const updated = await execGit(cwd, ['update-ref', `refs/heads/${name}`, newSha, oldSha]);
  if (updated.code !== 0) {
    throw new Error(
      (updated.stderr + updated.stdout).trim() || `git update-ref failed (${updated.code})`,
    );
  }
}

export async function pullRemote(cwd: string): Promise<void> {
  const res = await execGit(cwd, [...REMOTE_PROTOCOL_ARGS, 'pull', '--rebase']);
  if (res.code === 0) {
    return;
  }
  const err = (res.stderr + res.stdout).trim();
  if (/conflict|needs merge|would be overwritten/i.test(err)) {
    throw new Error(err);
  }
  const retry = await execGit(cwd, [...REMOTE_PROTOCOL_ARGS, 'pull']);
  if (retry.code === 0) {
    return;
  }
  const retryErr = (retry.stderr + retry.stdout).trim();
  throw new Error(retryErr || err || `git pull failed (${retry.code})`);
}

export async function fetchRemote(cwd: string): Promise<void> {
  const res = await execGit(cwd, [...REMOTE_PROTOCOL_ARGS, 'fetch', '--prune']);
  if (res.code === 0) {
    return;
  }
  const err = (res.stderr + res.stdout).trim();
  throw new Error(err || `git fetch failed (${res.code})`);
}
