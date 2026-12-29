import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitEnv } from '../git-env.ts';
import { commitChanges } from './git-changes.ts';
import { execGit } from './git-exec.ts';
import { deleteHook, getHook, getHooks, putHook, setHooksConfig } from './git-hooks.ts';

const roots: string[] = [];

afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

async function run(args: string[], cwd: string): Promise<string> {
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
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${stderr}`);
  }
  return stdout;
}

async function initRepo(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-git-hooks-'));
  roots.push(dir);
  await run(['init', '-b', 'main'], dir);
  await run(['config', 'user.email', 'test@example.com'], dir);
  await run(['config', 'user.name', 'test'], dir);
  writeFileSync(join(dir, 'tracked.txt'), 'v1\n');
  await run(['add', 'tracked.txt'], dir);
  await run(['commit', '-m', 'init'], dir);
  return dir;
}

describe('git hooks', () => {
  test('creates, reads, toggles, and deletes hooks in the default hooks directory', async () => {
    const repo = await initRepo();
    const preCommit = '#!/bin/sh\nexit 1\n';
    await putHook(repo, 'pre-commit', { content: preCommit });
    const loaded = await getHook(repo, 'pre-commit');
    expect(loaded).toEqual({ name: 'pre-commit', content: preCommit, enabled: true });

    const state = await getHooks(repo);
    expect(state.mode).toBe('default');
    expect(state.hooksDir).toBe('.git/hooks');
    expect(state.hooks.map((hook) => hook.name)).toEqual(['pre-commit']);
    expect(state.hooks[0]?.enabled).toBe(true);

    writeFileSync(join(repo, 'tracked.txt'), 'v2\n');
    await expect(commitChanges(repo, 'blocked', [], false)).rejects.toThrow();

    await putHook(repo, 'pre-commit', { enabled: false });
    const disabled = await getHook(repo, 'pre-commit');
    expect(disabled.enabled).toBe(false);
    await commitChanges(repo, 'allowed', [], false);

    await deleteHook(repo, 'pre-commit');
    expect((await getHooks(repo)).hooks).toEqual([]);
    await expect(getHook(repo, 'pre-commit')).rejects.toThrow('hook not found');
  });

  test('uses a custom repository hooks directory and disables/restores it', async () => {
    const repo = await initRepo();
    await setHooksConfig(repo, { mode: 'custom', path: '.githooks' });
    const custom = await getHooks(repo);
    expect(custom.mode).toBe('custom');
    expect(custom.customPath).toBe('.githooks');
    expect(custom.hooksDir).toBe('.githooks');

    await putHook(repo, 'commit-msg', { content: '#!/bin/sh\nexit 0\n' });
    expect((await getHooks(repo)).hooks.map((hook) => hook.name)).toEqual(['commit-msg']);

    await setHooksConfig(repo, { mode: 'disabled' });
    const disabled = await getHooks(repo);
    expect(disabled.mode).toBe('disabled');
    expect(disabled.customPath).toBeNull();
    expect(disabled.savedCustomPath).toBe('.githooks');
    expect(disabled.hooksDir).toBe('.githooks');
    expect(await run(['config', '--get', 'core.hooksPath'], repo)).toBe('/dev/null\n');

    await setHooksConfig(repo, { mode: 'custom', path: '.githooks' });
    expect((await getHooks(repo)).mode).toBe('custom');

    await setHooksConfig(repo, { mode: 'default' });
    const back = await getHooks(repo);
    expect(back.mode).toBe('default');
    expect(back.hooksDir).toBe('.git/hooks');
  });

  test('rejects invalid hook names, content, and custom paths', async () => {
    const repo = await initRepo();
    await expect(putHook(repo, '../pre-commit', { content: '#!/bin/sh\n' })).rejects.toThrow(
      'invalid hook name',
    );
    await expect(putHook(repo, 'pre-commit.sample', { content: '#!/bin/sh\n' })).rejects.toThrow(
      'invalid hook name',
    );
    await expect(putHook(repo, 'pre-commit', { content: '   ' })).rejects.toThrow(
      'hook content is required',
    );
    await expect(putHook(repo, 'pre-commit', { content: 'x'.repeat(70 * 1024) })).rejects.toThrow(
      'hook content exceeds',
    );
    await expect(setHooksConfig(repo, { mode: 'custom', path: '../outside' })).rejects.toThrow(
      'invalid hooks path',
    );
    await expect(setHooksConfig(repo, { mode: 'custom', path: '/tmp/hooks' })).rejects.toThrow(
      'invalid hooks path',
    );
    await expect(setHooksConfig(repo, { mode: 'custom', path: '/dev/null' })).rejects.toThrow(
      'invalid hooks path',
    );
    await expect(setHooksConfig(repo, { mode: 'custom', path: '.' })).rejects.toThrow(
      'invalid hooks path',
    );
  });

  test('hook files are executable by default and toggle keeps content', async () => {
    const repo = await initRepo();
    await putHook(repo, 'pre-push', { content: '#!/bin/sh\necho hi\n' });
    await putHook(repo, 'pre-push', { enabled: false });
    expect((await getHooks(repo)).hooks.find((hook) => hook.name === 'pre-push')?.enabled).toBe(
      false,
    );
    expect((await getHook(repo, 'pre-push')).content).toBe('#!/bin/sh\necho hi\n');
    const guarded = await execGit(repo, ['config', '--get', 'core.hooksPath']);
    expect(guarded.stdout.trim()).toBe('');
    const file = await execGit(repo, ['rev-parse', '--git-path', 'hooks/pre-push']);
    const hookPath = join(repo, file.stdout.trim());
    chmodSync(hookPath, 0o755);
    await putHook(repo, 'pre-push', { enabled: true });
    expect((await getHooks(repo)).hooks.find((hook) => hook.name === 'pre-push')?.enabled).toBe(
      true,
    );
  });
});
