import { describe, expect, test } from 'bun:test';
import type { GitBranch } from '@harnesys/studio-shared';
import {
  buildRefTree,
  splitRemoteRef,
  visibleLocalRefs,
  visibleRemoteRefs,
  visibleTagTree,
} from './branch-tree';

function branch(name: string, patch: Partial<GitBranch> = {}): GitBranch {
  return { name, current: false, ...patch };
}

describe('branch-tree', () => {
  test('builds nested folders and pins the current branch first', () => {
    const tree = buildRefTree('local', [
      { key: 'feat/x', name: 'feat/x', rowKey: 'local:feat/x', value: 'feat/x' },
      { key: 'feat/y', name: 'feat/y', rowKey: 'local:feat/y', value: 'feat/y' },
      { key: 'main', name: 'main', rowKey: 'local:main', value: 'main', pin: true },
      { key: 'alpha', name: 'alpha', rowKey: 'local:alpha', value: 'alpha' },
    ]);
    expect(tree.map((node) => node.name)).toEqual(['main', 'alpha', 'feat']);
    const folder = tree.find((node) => node.kind === 'folder');
    expect(folder?.kind === 'folder' ? folder.children.map((node) => node.name) : []).toEqual([
      'x',
      'y',
    ]);
  });

  test('filters local and recent branches by query', () => {
    const local = [
      branch('main', { current: true, upstream: 'origin/main', ahead: 2 }),
      branch('feat/x'),
    ];
    const recent = [branch('feat/x'), branch('main', { current: true })];
    const view = visibleLocalRefs(local, recent, 'feat');
    expect(view.local.map((item) => item.name)).toEqual(['feat/x']);
    expect(view.recent.map((item) => item.name)).toEqual(['feat/x']);
    expect(view.tree.map((node) => node.name)).toEqual(['feat']);
  });

  test('groups remote branches and pins the current upstream', () => {
    const view = visibleRemoteRefs(
      [
        {
          name: 'origin',
          branches: [branch('feat/x'), branch('main')],
        },
      ],
      '',
      'origin/main',
    );
    const origin = view.remotes[0];
    expect(origin?.remote).toBe('origin');
    expect(origin?.tree.map((node) => node.name)).toEqual(['main', 'feat']);
  });

  test('nests tags and splits remote refs', () => {
    const tree = visibleTagTree([{ name: 'backup/telegram' }, { name: 'v1.0.0' }], '');
    expect(tree[0]).toMatchObject({ kind: 'folder', name: 'backup' });
    expect(tree[1]).toMatchObject({ kind: 'leaf', name: 'v1.0.0' });
    expect(splitRemoteRef('origin/feat/x')).toEqual({ remote: 'origin', branch: 'feat/x' });
    expect(splitRemoteRef('refs/remotes/upstream/main')).toEqual({
      remote: 'upstream',
      branch: 'main',
    });
  });
});
