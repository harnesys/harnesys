import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitEnv } from '../git-env.ts';
import { commitChanges } from './git-changes.ts';
import { getHeadCommitMessage } from './git-log.ts';

const roots: string[] = [];

afterAll(() => {
  for (const root of roots) {
    rmSync(root, { recursive: true, force: true });
  }
});

function tempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-git-changes-'));
  roots.push(dir);
  return dir;
}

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
  const dir = tempRepo();
  await run(['init', '-b', 'main'], dir);
  await run(['config', 'user.email', 'test@example.com'], dir);
  await run(['config', 'user.name', 'test'], dir);
  writeFileSync(join(dir, 'tracked.txt'), 'v1\n');
  await run(['add', 'tracked.txt'], dir);
  await run(['commit', '-m', 'old message'], dir);
  return dir;
}

describe('commitChanges', () => {
  test('amend replaces the HEAD commit message without creating a new commit', async () => {
    const repo = await initRepo();
    const before = await run(['rev-parse', 'HEAD'], repo);
    await commitChanges(repo, 'new subject\n\nnew body', [], true);
    const message = await run(['log', '-1', '--format=%B'], repo);
    const commitCount = await run(['rev-list', '--count', 'HEAD'], repo);
    const after = await run(['rev-parse', 'HEAD'], repo);
    expect(message.trim()).toBe('new subject\n\nnew body');
    expect(commitCount.trim()).toBe('1');
    expect(after.trim()).not.toBe(before.trim());
  });

  test('message-only amend does not stage unrelated working tree changes', async () => {
    const repo = await initRepo();
    writeFileSync(join(repo, 'tracked.txt'), 'v2\n');
    writeFileSync(join(repo, 'untracked.txt'), 'new\n');
    await commitChanges(repo, 'message only', [], true);
    const message = await run(['log', '-1', '--format=%B'], repo);
    const committed = await run(['show', 'HEAD:tracked.txt'], repo);
    const status = await run(['status', '--porcelain'], repo);
    expect(message.trim()).toBe('message only');
    expect(committed).toBe('v1\n');
    expect(status).toContain(' M tracked.txt');
    expect(status).toContain('?? untracked.txt');
    expect(readFileSync(join(repo, 'untracked.txt'), 'utf8')).toBe('new\n');
  });

  test('regular commit with no paths still stages every change', async () => {
    const repo = await initRepo();
    writeFileSync(join(repo, 'tracked.txt'), 'v2\n');
    writeFileSync(join(repo, 'added.txt'), 'added\n');
    await commitChanges(repo, 'commit all', [], false);
    const committed = await run(['show', 'HEAD:tracked.txt'], repo);
    const added = await run(['show', 'HEAD:added.txt'], repo);
    expect(committed).toBe('v2\n');
    expect(added).toBe('added\n');
  });

  test('commits a selected staged deletion together with other selected changes', async () => {
    const repo = await initRepo();
    writeFileSync(join(repo, 'second.txt'), 'keep\n');
    await run(['add', 'second.txt'], repo);
    await run(['commit', '-m', 'add second'], repo);
    unlinkSync(join(repo, 'tracked.txt'));
    await run(['add', '-A', '--', 'tracked.txt'], repo);
    writeFileSync(join(repo, 'second.txt'), 'updated\n');
    await commitChanges(
      repo,
      'delete first and update second',
      ['tracked.txt', 'second.txt'],
      false,
    );
    const status = await run(['status', '--porcelain'], repo);
    expect(status.trim()).toBe('');
    await expect(run(['show', 'HEAD:tracked.txt'], repo)).rejects.toThrow();
    expect(await run(['show', 'HEAD:second.txt'], repo)).toBe('updated\n');
  });

  test('stages a selected staged deletion without a pathspec error', async () => {
    const repo = await initRepo();
    unlinkSync(join(repo, 'tracked.txt'));
    await run(['add', '-A', '--', 'tracked.txt'], repo);
    const res = await run(['status', '--porcelain'], repo);
    expect(res.trim()).toBe('D  tracked.txt');
    await commitChanges(repo, 'delete tracked', ['tracked.txt'], false);
    expect((await run(['status', '--porcelain'], repo)).trim()).toBe('');
  });
});

describe('getHeadCommitMessage', () => {
  test('returns the full HEAD commit message', async () => {
    const repo = await initRepo();
    await commitChanges(repo, 'subject\n\nbody line', [], true);
    const head = await getHeadCommitMessage(repo);
    expect(head?.message).toBe('subject\n\nbody line');
    expect(head?.sha).toBe((await run(['rev-parse', 'HEAD'], repo)).trim());
  });
});
