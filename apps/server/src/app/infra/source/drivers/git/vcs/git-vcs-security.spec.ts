import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GitBranchInvalidError } from '../../../../../domain/source/git-vcs.error.ts';
import { GitOperationException } from '../../../../../domain/source/source.error.ts';
import { gitEnv } from '../git-env.ts';
import { checkoutBranch, createBranch, mergeBranch, validateBranchName } from './git-branches.ts';
import { GitCliAdapter } from './git-cli.adapter.ts';

const dirs: string[] = [];

afterAll(() => {
  for (const dir of dirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function makeRepo(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-git-vcs-sec-'));
  dirs.push(dir);
  const env = gitEnv({
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  });
  for (const args of [
    ['init', '-b', 'main'],
    ['config', 'user.email', 'test@example.com'],
    ['config', 'user.name', 'test'],
  ]) {
    Bun.spawnSync(['git', ...args], { cwd: dir, env });
  }
  writeFileSync(join(dir, 'a.txt'), 'init\n');
  Bun.spawnSync(['git', 'add', 'a.txt'], { cwd: dir, env });
  Bun.spawnSync(['git', 'commit', '-m', 'init'], { cwd: dir, env });
  return dir;
}

describe('git-vcs security hardening', () => {
  test('GitCliAdapter.setRemote rejects unsafe URLs and leading-dash remote names', async () => {
    const repo = await makeRepo();
    const adapter = new GitCliAdapter();
    await expect(adapter.setRemote(repo, 'origin', 'file:///etc/passwd')).rejects.toBeInstanceOf(
      GitOperationException,
    );
    await expect(adapter.setRemote(repo, 'origin', 'ext::sh -c id')).rejects.toBeInstanceOf(
      GitOperationException,
    );
    await expect(
      adapter.setRemote(repo, 'origin', 'http://127.0.0.1/repo.git'),
    ).rejects.toBeInstanceOf(GitOperationException);
    await expect(adapter.setRemote(repo, 'origin', '--upload-pack=sh')).rejects.toBeInstanceOf(
      GitOperationException,
    );
    await expect(
      adapter.setRemote(repo, '-f', 'https://github.com/org/repo.git'),
    ).rejects.toBeInstanceOf(GitOperationException);

    await adapter.setRemote(repo, 'origin', 'https://github.com/org/repo.git');
    const probed = await adapter.probe(repo);
    expect(probed.remoteUrl).toBe('https://github.com/org/repo.git');
  });

  test('git-branches rejects leading-dash branch names and start points', async () => {
    const repo = await makeRepo();
    expect(await validateBranchName(repo, '--detach')).toBe(false);
    expect(await validateBranchName(repo, '-b')).toBe(false);
    await expect(checkoutBranch(repo, '--detach')).rejects.toBeInstanceOf(GitBranchInvalidError);
    await expect(mergeBranch(repo, '--abort')).rejects.toBeInstanceOf(GitBranchInvalidError);
    await expect(createBranch(repo, '--orphan', true)).rejects.toBeInstanceOf(
      GitBranchInvalidError,
    );
    await expect(createBranch(repo, 'good-branch', false, '--track')).rejects.toBeInstanceOf(
      GitBranchInvalidError,
    );
    await createBranch(repo, 'good-branch', false, 'main');
    await checkoutBranch(repo, 'good-branch');
    const probed = await new GitCliAdapter().probe(repo);
    expect(probed.defaultBranch).toBe('good-branch');
  });
});
