import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitEnv } from '../git-env.ts';
import { listBranches } from './git-branches.ts';
import { compareRefs, deleteTag, renameBranch } from './git-ref-actions.ts';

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

async function fixture(): Promise<string> {
  const remote = tempDir('harnesys-ref-remote-');
  await run(['init', '--bare', '-b', 'main'], remote);
  const repo = tempDir('harnesys-ref-repo-');
  await run(['init', '-b', 'main'], repo);
  await run(['config', 'user.email', 'test@example.com'], repo);
  await run(['config', 'user.name', 'test'], repo);
  writeFileSync(join(repo, 'readme.md'), 'main\n');
  await run(['add', 'readme.md'], repo);
  await run(['commit', '-m', 'main'], repo);
  await run(['tag', 'v1.0.0'], repo);
  await run(['checkout', '-b', 'feat/harness-hub'], repo);
  writeFileSync(join(repo, 'feature.txt'), 'feature\n');
  await run(['add', 'feature.txt'], repo);
  await run(['commit', '-m', 'feature'], repo);
  await run(['checkout', 'main'], repo);
  await run(['remote', 'add', 'origin', remote], repo);
  await run(['push', '-u', 'origin', 'main'], repo);
  await run(['push', 'origin', 'feat/harness-hub'], repo);
  await run(['push', 'origin', 'v1.0.0'], repo);
  await run(['fetch', 'origin'], repo);
  return repo;
}

describe('git ref actions', () => {
  test('lists local, remote and tag refs with upstream tracking', async () => {
    const repo = await fixture();
    const branches = await listBranches(repo);
    expect(branches.local.find((entry) => entry.name === 'main')).toMatchObject({
      current: true,
      upstream: 'origin/main',
    });
    expect(branches.recent[0]?.name).toBe('main');
    expect(branches.remotes).toEqual([
      {
        name: 'origin',
        branches: [
          { name: 'feat/harness-hub', current: false },
          { name: 'main', current: false },
        ],
      },
    ]);
    expect(branches.tags).toEqual([{ name: 'v1.0.0' }]);
  }, 20_000);

  test('compares refs, renames branches and deletes tags', async () => {
    const repo = await fixture();
    const compared = await compareRefs(repo, 'feat/harness-hub', 'main');
    expect(compared.against).toBe('main');
    expect(compared.patch).toContain('+++ b/feature.txt');
    expect(compared.patch).toContain('+feature');
    writeFileSync(join(repo, 'readme.md'), 'main changed\n');
    const working = await compareRefs(repo, 'main');
    expect(working.against).toBeNull();
    expect(working.patch).toContain('-main');
    expect(working.patch).toContain('+main changed');
    await renameBranch(repo, 'feat/harness-hub', 'feat/renamed');
    const afterRename = await listBranches(repo);
    expect(afterRename.local.map((entry) => entry.name)).toContain('feat/renamed');
    expect(afterRename.local.map((entry) => entry.name)).not.toContain('feat/harness-hub');
    await deleteTag(repo, 'v1.0.0');
    const afterDelete = await listBranches(repo);
    expect(afterDelete.tags).toEqual([]);
  }, 20_000);
});
