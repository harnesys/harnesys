import { describe, expect, test } from 'bun:test';
import { threadRuntimeContextOf } from './thread-runtime-context.ts';

describe('threadRuntimeContextOf', () => {
  test('derives primary directory and kind for every variant and passes shared sources through', () => {
    const sharedSources = [
      { id: 'src-1', name: 'repo', description: 'main repository' },
      { id: 'src-2', name: 'docs', description: null },
    ];

    const threadDirRun = threadRuntimeContextOf({
      hostId: 'host-1',
      runtime: 'host',
      threadDir: '/tmp/threads/t1',
      sharedSources,
    });
    expect(threadDirRun.primaryDirectory).toBe('/tmp/threads/t1');
    expect(threadDirRun.primaryKind).toBe('thread');
    expect(threadDirRun.activeWorktree).toBeUndefined();
    expect(threadDirRun.sharedSources).toBe(sharedSources);
    expect(sharedSources[0]?.description).toBe('main repository');
    expect(sharedSources[1]?.description).toBeNull();

    const primary = threadRuntimeContextOf({
      hostId: 'host-1',
      runtime: 'host',
      threadDir: '/tmp/threads/t1',
      primary: { directory: '/srv/project', kind: 'directory' },
      sharedSources: [],
    });
    expect(primary.primaryDirectory).toBe('/srv/project');
    expect(primary.primaryKind).toBe('directory');
    const allowed = threadRuntimeContextOf({
      hostId: 'host-1',
      runtime: 'host',
      threadDir: '/tmp/threads/t1',
      primary: { directory: '/srv/project', kind: 'directory', primaryAllows: true },
      sharedSources,
    });
    expect(allowed.primaryAllows).toBe(true);
    expect(primary.activeWorktree).toBeUndefined();

    const worktreeInput = {
      worktreeId: 'wt-1',
      sourceId: 'src-1',
      hostId: 'host-1',
      root: '/tmp/sources/src-1.worktrees/wt-1',
    };
    const worktree = threadRuntimeContextOf({
      hostId: 'host-1',
      runtime: 'container',
      threadDir: '/tmp/threads/t1',
      worktree: worktreeInput,
      sharedSources: [],
    });
    expect(worktree.primaryDirectory).toBe(worktreeInput.root);
    expect(worktree.primaryKind).toBe('worktree');
    expect(worktree.activeWorktree).toBe(worktreeInput);
    expect(worktree.runtime).toBe('container');

    const fallback = threadRuntimeContextOf({
      hostId: 'host-1',
      runtime: 'host',
      threadDir: '/tmp/threads/t1',
      sharedSources: [],
    });
    expect(fallback.primaryKind).toBe('thread');
    expect(fallback.primaryDirectory).toBe('/tmp/threads/t1');
  });

  test('bound source material becomes source primary and keeps the context ref without root', () => {
    const source = threadRuntimeContextOf({
      hostId: 'host-1',
      runtime: 'host',
      threadDir: '/tmp/threads/t1',
      primarySource: { sourceId: 'src-1', name: 'repo', kind: 'git', root: '/sources/repo' },
      sharedSources: [],
    });
    expect(source.primaryDirectory).toBe('/sources/repo');
    expect(source.primaryKind).toBe('source');
    expect(source.primarySource).toEqual({ sourceId: 'src-1', name: 'repo', kind: 'git' });
    expect(source.activeWorktree).toBeUndefined();
  });
});
