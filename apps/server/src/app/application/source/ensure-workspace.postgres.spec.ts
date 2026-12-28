import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bindStorageMode, unbindStorageMode } from '../../domain/persistence/storage-mode.ts';
import { SourceAlreadyExistsException } from '../../domain/source/source.error.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { EnsureWorkspaceUseCase } from './ensure-workspace.use-case.ts';

const dirs: string[] = [];

afterEach(() => {
  unbindStorageMode();
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function tempWorkspace(): string {
  const workspace = mkdtempSync(join(tmpdir(), 'harnesys-workspace-'));
  dirs.push(workspace);
  return workspace;
}

describe('EnsureWorkspaceUseCase on postgres', () => {
  test('seeds the default workspace through the Kysely source ports outside nested machine tx', async () => {
    bindStorageMode('postgres');
    const calls: string[] = [];
    let inOrgTx = false;
    let claimedInsideOrgTx = false;

    const sources = {
      findDefaultSource: async () => {
        calls.push('findDefaultSource');
        return null;
      },
      insert: async () => {
        calls.push('insert');
      },
    } as never;
    const materializations = {
      upsert: async () => {
        calls.push('upsert');
      },
      upsertProjection: async () => {
        calls.push('upsertProjection');
      },
    } as never;
    const machineConfig = {
      get: () => ({ id: 'host-1' }),
    } as never;
    const workspace = tempWorkspace();
    const layout = {
      ensureOrgWorkspaceSource: () => workspace,
      orgWorkspaceSourcePath: () => workspace,
    } as never;
    const locks = {
      acquire: async () => undefined,
      release: async () => undefined,
    } as never;
    const pathOwners = {
      claim: async () => {
        if (inOrgTx) {
          claimedInsideOrgTx = true;
        }
      },
      release: async () => undefined,
    } as never;
    const useCase = new EnsureWorkspaceUseCase(
      layout,
      sources,
      materializations,
      machineConfig,
      {
        runInTransaction: async (_orgId: string, work: () => unknown) => {
          inOrgTx = true;
          try {
            return await work();
          } finally {
            inOrgTx = false;
          }
        },
      } as never,
      locks,
      pathOwners,
    );

    const ready = await useCase.execute('org-1');

    expect(ready).toBe(true);
    expect(claimedInsideOrgTx).toBe(false);
    expect(calls).toEqual(['findDefaultSource', 'insert', 'upsert', 'upsertProjection']);
  });

  test('releases claimed path owner when the org transaction fails', async () => {
    bindStorageMode('postgres');
    const workspace = tempWorkspace();
    const expectedPathKey = sourcePathKey(workspace);
    const events: string[] = [];

    const useCase = new EnsureWorkspaceUseCase(
      {
        ensureOrgWorkspaceSource: () => workspace,
        orgWorkspaceSourcePath: () => workspace,
      } as never,
      {
        findDefaultSource: async () => null,
        insert: async () => {
          events.push('insert');
          throw new Error('org tx boom');
        },
      } as never,
      {
        upsert: async () => undefined,
        upsertProjection: async () => undefined,
      } as never,
      { get: () => ({ id: 'host-1' }) } as never,
      {
        runInTransaction: async (_orgId: string, work: () => unknown) => work(),
      } as never,
      {
        acquire: async () => undefined,
        release: async () => undefined,
      } as never,
      {
        claim: async (pathKey: string, orgId: string, _sourceId: string, hostId: string) => {
          events.push(`claim:${pathKey}:${orgId}:${hostId}`);
        },
        release: async (pathKey: string, hostId: string) => {
          events.push(`release:${pathKey}:${hostId}`);
        },
      } as never,
    );

    await expect(useCase.execute('org-1')).rejects.toThrow('org tx boom');
    expect(events).toEqual([
      `claim:${expectedPathKey}:org-1:host-1`,
      'insert',
      `release:${expectedPathKey}:host-1`,
    ]);
  });

  test('re-claims path owner for the winning default source on SourceAlreadyExistsException', async () => {
    bindStorageMode('postgres');
    const workspace = tempWorkspace();
    const expectedPathKey = sourcePathKey(workspace);
    const claimedSources: string[] = [];
    let released = false;
    let findCalls = 0;

    const useCase = new EnsureWorkspaceUseCase(
      {
        ensureOrgWorkspaceSource: () => workspace,
        orgWorkspaceSourcePath: () => workspace,
      } as never,
      {
        findDefaultSource: async () => {
          findCalls += 1;
          return findCalls === 1 ? null : { id: 'winner-source' };
        },
        insert: async () => {
          throw new SourceAlreadyExistsException('Workspace');
        },
      } as never,
      {
        upsert: async () => undefined,
        upsertProjection: async () => undefined,
      } as never,
      { get: () => ({ id: 'host-1' }) } as never,
      {
        runInTransaction: async (_orgId: string, work: () => unknown) => work(),
      } as never,
      {
        acquire: async () => undefined,
        release: async () => undefined,
      } as never,
      {
        claim: async (pathKey: string, _orgId: string, sourceId: string) => {
          expect(pathKey).toBe(expectedPathKey);
          claimedSources.push(sourceId);
        },
        release: async () => {
          released = true;
        },
      } as never,
    );

    expect(await useCase.execute('org-1')).toBe(true);
    expect(released).toBe(false);
    expect(claimedSources).toHaveLength(2);
    expect(claimedSources[1]).toBe('winner-source');
  });

  test('healExisting claims path owner only after the org transaction finishes', async () => {
    bindStorageMode('postgres');
    const workspace = tempWorkspace();
    let inOrgTx = false;
    const events: string[] = [];

    const useCase = new EnsureWorkspaceUseCase(
      {
        ensureOrgWorkspaceSource: () => workspace,
        orgWorkspaceSourcePath: () => workspace,
      } as never,
      {
        findDefaultSource: async () => ({ id: 'existing-source' }),
      } as never,
      {
        find: async () => null,
        findProjection: async () => null,
        upsert: async () => {
          events.push(`upsert:tx=${inOrgTx}`);
        },
        upsertProjection: async () => {
          events.push(`upsertProjection:tx=${inOrgTx}`);
        },
      } as never,
      { get: () => ({ id: 'host-1' }) } as never,
      {
        runInTransaction: async (_orgId: string, work: () => unknown) => {
          inOrgTx = true;
          try {
            return await work();
          } finally {
            inOrgTx = false;
          }
        },
      } as never,
      {
        acquire: async () => undefined,
        release: async () => undefined,
      } as never,
      {
        claim: async () => {
          events.push(`claim:tx=${inOrgTx}`);
        },
        release: async () => undefined,
      } as never,
    );

    expect(await useCase.execute('org-1')).toBe(true);
    expect(events).toEqual(['upsert:tx=true', 'upsertProjection:tx=true', 'claim:tx=false']);
  });
});
