import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  assertSafeBranch,
  createBranchRef,
  ensureMaterialized,
  observeWorktreeGit,
  refreshWorktree,
  resolveStartPoint,
  switchWorktreeBranch,
} from './git-engine.ts';
import { gitEnv } from './git-env.ts';
import { assertSafeGitRemoteUrl, sanitizeGitText } from './git-run.ts';
import { createStandaloneWorktree, removeStandaloneWorktree } from './git-standalone-worktree.ts';

const roots: string[] = [];

afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

async function run(args: string[], cwd: string): Promise<void> {
  const proc = Bun.spawn(['git', ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    env: gitEnv({
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    }),
  });
  const [stderr, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${stderr}`);
  }
}

async function createRemoteFixture(): Promise<{ remoteUrl: string; remoteDir: string }> {
  const remoteDir = tempDir('harnesys-git-remote-');
  await run(['init', '-b', 'main'], remoteDir);
  await run(['config', 'user.email', 'test@example.com'], remoteDir);
  await run(['config', 'user.name', 'test'], remoteDir);
  writeFileSync(join(remoteDir, 'readme.md'), 'main-v1\n');
  await run(['add', 'readme.md'], remoteDir);
  await run(['commit', '-m', 'main v1'], remoteDir);
  await run(['checkout', '-b', 'feature'], remoteDir);
  writeFileSync(join(remoteDir, 'feature.txt'), 'feature-only\n');
  await run(['add', 'feature.txt'], remoteDir);
  await run(['commit', '-m', 'feature'], remoteDir);
  await run(['checkout', 'main'], remoteDir);
  return { remoteUrl: remoteDir, remoteDir };
}

describe('git-engine', () => {
  test('clones into a pre-created empty directory and reports the checkout', async () => {
    const { remoteUrl } = await createRemoteFixture();
    const root = tempDir('harnesys-git-precreate-');
    const sourcePath = join(root, 'my-repo');
    const result = await ensureMaterialized(
      {
        sourcePath,
        url: remoteUrl,
        operationId: 'op-1',
      },
      { allowLocalFileProtocol: true },
    );
    expect(result.branch).toBe('main');
    expect(result.head).toHaveLength(40);
    expect(existsSync(join(sourcePath, '.git'))).toBe(true);
    expect(readFileSync(join(sourcePath, 'readme.md'), 'utf8')).toBe('main-v1\n');
    expect(existsSync(`${sourcePath}.harnesys-partial-op-1`)).toBe(false);
  }, 20_000);

  test('returns the observed checkout for an existing clone', async () => {
    const { remoteUrl } = await createRemoteFixture();
    const root = tempDir('harnesys-git-existing-');
    const sourcePath = join(root, 'my-repo');
    const first = await ensureMaterialized(
      { sourcePath, url: remoteUrl, operationId: 'op-1' },
      { allowLocalFileProtocol: true },
    );
    const second = await ensureMaterialized(
      { sourcePath, url: remoteUrl, operationId: 'op-2' },
      { allowLocalFileProtocol: true },
    );
    expect(second).toEqual(first);
  }, 20_000);

  test('refuses a non-empty directory that is not a working tree', async () => {
    const { remoteUrl } = await createRemoteFixture();
    const root = tempDir('harnesys-git-blocked-');
    const sourcePath = join(root, 'my-repo');
    writeFileSync(join(root, 'my-repo'), 'occupied\n');
    await expect(
      ensureMaterialized(
        { sourcePath, url: remoteUrl, operationId: 'op-1' },
        { allowLocalFileProtocol: true },
      ),
    ).rejects.toThrow(/not a git working tree/);
  }, 20_000);

  test('sanitizeGitText strips credentials from urls', () => {
    expect(
      sanitizeGitText('git clone https://x-access-token:s3cret@github.com/org/repo.git failed'),
    ).toBe('git clone https://github.com/org/repo.git failed');
  }, 20_000);

  test('switchBranch tracks a remote-only branch', async () => {
    const { remoteUrl } = await createRemoteFixture();
    const root = tempDir('harnesys-git-switch-');
    const sourcePath = join(root, 'my-repo');
    await ensureMaterialized(
      { sourcePath, url: remoteUrl, operationId: 'op-1' },
      { allowLocalFileProtocol: true },
    );
    const switched = await switchWorktreeBranch({
      repoPath: sourcePath,
      worktreePath: sourcePath,
      branch: 'feature',
    });
    expect(switched.branch).toBe('feature');
    expect(readFileSync(join(sourcePath, 'feature.txt'), 'utf8')).toBe('feature-only\n');
  }, 20_000);

  test('switchBranch refuses a dirty tracked worktree', async () => {
    const { remoteUrl } = await createRemoteFixture();
    const root = tempDir('harnesys-git-dirty-');
    const sourcePath = join(root, 'my-repo');
    await ensureMaterialized(
      { sourcePath, url: remoteUrl, operationId: 'op-1' },
      { allowLocalFileProtocol: true },
    );
    writeFileSync(join(sourcePath, 'readme.md'), 'dirty\n');
    await expect(
      switchWorktreeBranch({ repoPath: sourcePath, worktreePath: sourcePath, branch: 'feature' }),
    ).rejects.toThrow(/tracked changes/);
  }, 20_000);

  test('refresh fast-forwards after remote update', async () => {
    const { remoteUrl, remoteDir } = await createRemoteFixture();
    const root = tempDir('harnesys-git-refresh-');
    const sourcePath = join(root, 'my-repo');
    const materialized = await ensureMaterialized(
      {
        sourcePath,
        url: remoteUrl,
        operationId: 'op-1',
      },
      { allowLocalFileProtocol: true },
    );
    writeFileSync(join(remoteDir, 'readme.md'), 'main-v2\n');
    await run(['add', 'readme.md'], remoteDir);
    await run(['commit', '-m', 'main v2'], remoteDir);
    await refreshWorktree(
      {
        repoPath: sourcePath,
        worktreePath: sourcePath,
        branch: materialized.branch,
      },
      { allowLocalFileProtocol: true },
    );
    expect(readFileSync(join(sourcePath, 'readme.md'), 'utf8')).toBe('main-v2\n');
  }, 20_000);

  test('creates and removes a standalone worktree sibling', async () => {
    const { remoteUrl } = await createRemoteFixture();
    const root = tempDir('harnesys-git-worktree-');
    const sourcePath = join(root, 'my-repo');
    const worktreePath = join(root, 'my-repo.feature');
    await ensureMaterialized(
      { sourcePath, url: remoteUrl, operationId: 'op-1' },
      { allowLocalFileProtocol: true },
    );
    const created = await createStandaloneWorktree({
      repoPath: sourcePath,
      worktreePath,
      branch: 'feature',
    });
    expect(created.path).toBe(worktreePath);
    expect(created.branch).toBe('feature');
    expect(readFileSync(join(worktreePath, 'feature.txt'), 'utf8')).toBe('feature-only\n');
    const observation = await observeWorktreeGit(worktreePath);
    expect(observation.dirty).toBe(false);
    expect(observation.branch).toBe('feature');
    await removeStandaloneWorktree({ repoPath: sourcePath, worktreePath });
    expect(existsSync(worktreePath)).toBe(false);
  }, 20_000);

  test('refuses a worktree path that already exists', async () => {
    const { remoteUrl } = await createRemoteFixture();
    const root = tempDir('harnesys-git-taken-');
    const sourcePath = join(root, 'my-repo');
    const worktreePath = join(root, 'my-repo.feature');
    await ensureMaterialized(
      { sourcePath, url: remoteUrl, operationId: 'op-1' },
      { allowLocalFileProtocol: true },
    );
    writeFileSync(worktreePath, 'occupied\n');
    await expect(
      createStandaloneWorktree({ repoPath: sourcePath, worktreePath, branch: 'feature' }),
    ).rejects.toThrow(/already taken/);
  }, 20_000);

  test('assertSafeGitRemoteUrl allows safe remotes and blocks file://, ext::, private http, flags, and control chars', async () => {
    for (const safe of [
      'https://github.com/org/repo.git',
      'ssh://git@github.com/org/repo.git',
      'git@github.com:org/repo.git',
      'http://example.com/org/repo.git',
    ]) {
      expect(() => assertSafeGitRemoteUrl(safe)).not.toThrow();
    }
    const root = tempDir('harnesys-git-reject-');
    for (const bad of [
      'file:///etc/passwd',
      '/tmp/local-repo',
      'ext::sh -c id',
      'EXT::sh -c id',
      '--upload-pack=sh',
      '-u/bin/sh',
      'http://127.0.0.1/repo.git',
      'http://localhost/repo.git',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/repo.git',
      'http://[::1]/repo.git',
      'http://[::ffff:127.0.0.1]/repo.git',
      '-evil@github.com:org/repo.git',
      'git@-evil.com:org/repo.git',
      'https://github.com/org/repo.git\n--upload-pack=id',
    ]) {
      expect(() => assertSafeGitRemoteUrl(bad)).toThrow(/unsafe git remote URL/);
      await expect(
        ensureMaterialized({
          sourcePath: join(root, 'repo'),
          url: bad,
          operationId: 'op-sec',
        }),
      ).rejects.toThrow(/unsafe git remote URL/);
    }
  });

  test('rejects leading-dash branches and start points', async () => {
    const { remoteUrl } = await createRemoteFixture();
    const root = tempDir('harnesys-git-branch-sec-');
    const sourcePath = join(root, 'my-repo');
    await ensureMaterialized(
      { sourcePath, url: remoteUrl, operationId: 'op-1' },
      { allowLocalFileProtocol: true },
    );
    expect(() => assertSafeBranch('--orphan')).toThrow(/invalid branch name/);
    expect(() => assertSafeBranch('main\nfoo')).toThrow(/invalid branch name/);
    await expect(resolveStartPoint(sourcePath, '--all')).rejects.toThrow(/invalid start point/);
    await expect(
      createBranchRef({ repoPath: sourcePath, name: '-D', from: 'main' }),
    ).rejects.toThrow(/invalid branch name/);
    await expect(
      createBranchRef({ repoPath: sourcePath, name: 'safe-branch', from: '--track' }),
    ).rejects.toThrow(/invalid start point/);
  }, 20_000);
});
