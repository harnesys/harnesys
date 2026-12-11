import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bindStorageMode, unbindStorageMode } from '../../domain/persistence/storage-mode.ts';
import { EnsureWorkspaceUseCase } from './ensure-workspace.use-case.ts';

describe('EnsureWorkspaceUseCase on postgres', () => {
  test('seeds the default workspace through the Kysely source ports', async () => {
    bindStorageMode('postgres');
    try {
      const calls: string[] = [];
      const sources = {
        findManagedWorkspace: async () => {
          calls.push('findManagedWorkspace');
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
      const workspace = mkdtempSync(join(tmpdir(), 'harnesys-workspace-'));
      const layout = {
        ensureOrgWorkspaceSource: () => workspace,
        orgWorkspaceSourcePath: () => workspace,
      } as never;
      const locks = {
        acquire: async () => undefined,
        release: async () => undefined,
      } as never;
      const pathOwners = {
        claim: async () => undefined,
      } as never;
      const useCase = new EnsureWorkspaceUseCase(
        layout,
        sources,
        materializations,
        machineConfig,
        {
          runInTransaction: async (_orgId: string, work: () => unknown) => work(),
        } as never,
        locks,
        pathOwners,
      );

      const ready = await useCase.execute('org-1');

      expect(ready).toBe(true);
      expect(calls).toEqual(['findManagedWorkspace', 'insert', 'upsert', 'upsertProjection']);
    } finally {
      unbindStorageMode();
    }
  });
});
