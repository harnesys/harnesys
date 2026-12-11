import { describe, expect, test } from 'bun:test';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
} from '../../domain/source/source-materialization.port.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { resolveSourceLocation } from './source-location.adapter.ts';

function hostBoundSource(hostId: string): SourceRecord {
  return {
    id: 'source-1',
    orgId: 'org-1',
    name: 'Test',
    description: null,
    distribution: { kind: 'host-bound', hostId },
    uiVisibility: 'org',
    isDefault: false,
    vcs: null,
    availability: { hostIds: [] },
    lspJson: null,
    fingerprintJson: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function materialization(
  partial: Partial<MaterializationRecord> & Pick<MaterializationRecord, 'state' | 'origin'>,
): MaterializationRecord {
  return {
    orgId: 'org-1',
    sourceId: 'source-1',
    hostId: 'host-a',
    localPath: null,
    pathKey: null,
    layoutVersion: 2,
    operationId: 'op-1',
    lastError: null,
    revision: 1,
    updatedAt: new Date().toISOString(),
    lastConflictPaths: [],
    refreshRequired: false,
    ...partial,
  };
}

function projection(
  partial: Partial<MaterializationProjectionRecord> &
    Pick<MaterializationProjectionRecord, 'state'>,
): MaterializationProjectionRecord {
  return {
    orgId: 'org-1',
    sourceId: 'source-1',
    hostId: 'host-a',
    localPath: null,
    pathKey: null,
    layoutVersion: 2,
    operationId: 'op-1',
    revision: 1,
    lastConfirmedAt: new Date().toISOString(),
    lastErrorCode: null,
    lastConflictPaths: [],
    refreshRequired: false,
    ...partial,
  };
}

function worktree(partial: Partial<RepositoryWorktree> = {}): RepositoryWorktree {
  return {
    id: 'wt-1',
    orgId: 'org-1',
    sourceId: 'source-1',
    hostId: 'host-a',
    branch: 'main',
    baseCommit: null,
    path: '/data/worktree',
    pathKey: '/data/worktree',
    isPrimary: false,
    layoutVersion: 2,
    state: 'ready',
    activeRunId: null,
    operationId: 'op-1',
    issueId: null,
    lastErrorCode: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...partial,
  };
}

const noProjection = async () => null;

describe('resolveSourceLocation', () => {
  test('resolves an attached ready materialization from its stored path', async () => {
    const result = await resolveSourceLocation(
      {
        findSource: async () => hostBoundSource('host-a'),
        findMaterialization: async () =>
          materialization({ state: 'ready', origin: 'attached', localPath: '/data/source' }),
        findProjection: noProjection,
        findWorktree: async () => null,
      },
      { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a' },
    );
    expect(result).toEqual({
      sourceId: 'source-1',
      hostId: 'host-a',
      absoluteRoot: '/data/source',
      pathKind: 'source',
      worktreeId: null,
    });
  });

  test('throws SOURCE_HOST_MISMATCH for host-bound on another host', async () => {
    await expect(
      resolveSourceLocation(
        {
          findSource: async () => hostBoundSource('host-a'),
          findMaterialization: async () => null,
          findProjection: noProjection,
          findWorktree: async () => null,
        },
        { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-b' },
      ),
    ).rejects.toThrow(/bound to host/);
  });

  test('throws SOURCE_MATERIALIZATION_ABSENT when nothing is materialized', async () => {
    await expect(
      resolveSourceLocation(
        {
          findSource: async () => hostBoundSource('host-a'),
          findMaterialization: async () => null,
          findProjection: noProjection,
          findWorktree: async () => null,
        },
        { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a' },
      ),
    ).rejects.toThrow(/no materialization/);
  });

  test('falls back to the remote projection when the source registry misses', async () => {
    const result = await resolveSourceLocation(
      {
        findSource: async () => null,
        findMaterialization: async () => null,
        findProjection: async () => projection({ state: 'ready', localPath: '/Users/me/ws' }),
        findWorktree: async () => null,
      },
      { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a' },
    );
    expect(result.absoluteRoot).toBe('/Users/me/ws');
  });

  test('throws SOURCE_MATERIALIZATION_FAILED when state is failed', async () => {
    await expect(
      resolveSourceLocation(
        {
          findSource: async () => hostBoundSource('host-a'),
          findMaterialization: async () =>
            materialization({ state: 'failed', origin: 'managed', lastError: 'clone failed' }),
          findProjection: noProjection,
          findWorktree: async () => null,
        },
        { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a' },
      ),
    ).rejects.toThrow(/materialization failed/);
  });

  test('refuses a legacy layout materialization', async () => {
    await expect(
      resolveSourceLocation(
        {
          findSource: async () => hostBoundSource('host-a'),
          findMaterialization: async () =>
            materialization({
              state: 'ready',
              origin: 'managed',
              localPath: '/data/source',
              layoutVersion: 1,
            }),
          findProjection: noProjection,
          findWorktree: async () => null,
        },
        { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a' },
      ),
    ).rejects.toThrow(/Legacy source layout/);
  });

  test('refuses a ready materialization without a stored path', async () => {
    await expect(
      resolveSourceLocation(
        {
          findSource: async () => hostBoundSource('host-a'),
          findMaterialization: async () =>
            materialization({ state: 'ready', origin: 'managed', localPath: null }),
          findProjection: noProjection,
          findWorktree: async () => null,
        },
        { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a' },
      ),
    ).rejects.toThrow(/no materialization/);
  });

  test('resolves a worktree from its stored path', async () => {
    const result = await resolveSourceLocation(
      {
        findSource: async () => hostBoundSource('host-a'),
        findMaterialization: async () =>
          materialization({ state: 'ready', origin: 'managed', localPath: '/data/source' }),
        findProjection: noProjection,
        findWorktree: async () => worktree(),
      },
      { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a', worktreeId: 'wt-1' },
    );
    expect(result).toEqual({
      sourceId: 'source-1',
      hostId: 'host-a',
      absoluteRoot: '/data/worktree',
      pathKind: 'worktree',
      worktreeId: 'wt-1',
    });
  });

  test('refuses a worktree whose source materialization is absent', async () => {
    await expect(
      resolveSourceLocation(
        {
          findSource: async () => hostBoundSource('host-a'),
          findMaterialization: async () => null,
          findProjection: noProjection,
          findWorktree: async () => worktree(),
        },
        { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a', worktreeId: 'wt-1' },
      ),
    ).rejects.toThrow(/no materialization/);
  });

  test('refuses a worktree on another host', async () => {
    await expect(
      resolveSourceLocation(
        {
          findSource: async () => hostBoundSource('host-a'),
          findMaterialization: async () =>
            materialization({ state: 'ready', origin: 'managed', localPath: '/data/source' }),
          findProjection: noProjection,
          findWorktree: async () => worktree({ hostId: 'host-b' }),
        },
        { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a', worktreeId: 'wt-1' },
      ),
    ).rejects.toThrow(/bound to host/);
  });

  test('refuses a worktree of a legacy layout', async () => {
    await expect(
      resolveSourceLocation(
        {
          findSource: async () => hostBoundSource('host-a'),
          findMaterialization: async () =>
            materialization({ state: 'ready', origin: 'managed', localPath: '/data/source' }),
          findProjection: noProjection,
          findWorktree: async () => worktree({ layoutVersion: 1 }),
        },
        { orgId: 'org-1', sourceId: 'source-1', hostId: 'host-a', worktreeId: 'wt-1' },
      ),
    ).rejects.toThrow(/Legacy source layout/);
  });
});
