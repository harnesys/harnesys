import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import { bindStorageMode, unbindStorageMode } from '../../domain/persistence/storage-mode.ts';
import { DeploymentStorageAdapter } from '../../infra/persistence/deployment-storage.adapter.ts';
import { EnsureWorkspaceUseCase } from './ensure-workspace.use-case.ts';

class CapturingLogger extends Logger {
  readonly entries: Array<{ obj: object; msg: string }> = [];

  child(): Logger {
    return this;
  }

  info(obj: object, msg: string): void {
    this.entries.push({ obj, msg });
  }

  debug(): void {}

  warn(): void {}

  error(): void {}
}

describe('EnsureWorkspaceUseCase on postgres', () => {
  beforeEach(() => {
    bindStorageMode('postgres');
  });

  afterEach(unbindStorageMode);

  test('skips the default workspace and logs the SQLite/Postgres choice', async () => {
    const calls: string[] = [];
    const sources = {
      findManagedWorkspace: () => {
        calls.push('findManagedWorkspace');
        return null;
      },
      insert: () => {
        calls.push('insert');
      },
    } as never;
    const materializations = {
      upsert: () => {
        calls.push('upsert');
      },
      upsertProjection: () => {
        calls.push('upsertProjection');
      },
    } as never;
    const machineConfig = {
      get: () => {
        calls.push('get');
        return { id: 'host-1' };
      },
    } as never;
    const logger = new CapturingLogger();
    const useCase = new EnsureWorkspaceUseCase(
      {} as never,
      sources,
      materializations,
      machineConfig,
      new DeploymentStorageAdapter(),
      {
        runInTransaction: async (_orgId: string, work: () => boolean | Promise<boolean>) => work(),
      } as never,
      logger,
    );

    const ready = await useCase.execute('org-1', { localPath: '/workspace' });

    expect(ready).toBe(false);
    expect(calls).toEqual([]);
    expect(logger.entries).toHaveLength(1);
    expect(logger.entries[0]?.obj).toMatchObject({ orgId: 'org-1', storageMode: 'postgres' });
    expect(logger.entries[0]?.msg).toContain('STORAGE=sqlite');
  });
});
