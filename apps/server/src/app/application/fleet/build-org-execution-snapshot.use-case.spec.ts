import { describe, expect, spyOn, test } from 'bun:test';
import { OrgExecutionSnapshotSchema, OrgSettingsSchema } from '@harnesys/contracts';
import { BuildOrgExecutionSnapshotUseCase } from './build-org-execution-snapshot.use-case.ts';

function buildUseCase(syncResult: () => { revision: number; bumped: boolean }) {
  const broadcasts: string[] = [];
  const useCase = new BuildOrgExecutionSnapshotUseCase(
    { list: async () => [] } as never,
    { list: async () => [] } as never,
    { list: async () => [] } as never,
    { listByProvider: async () => [] } as never,
    { load: async () => OrgSettingsSchema.parse({}) } as never,
    { sync: async () => syncResult() } as never,
    {
      broadcastToOrg: (_orgId: string, payload: string) => {
        broadcasts.push(payload);
      },
      sendToPeer: () => {},
    } as never,
    { list: async () => [] } as never,
    { listByIds: async () => [] } as never,
    { list: async () => [] } as never,
    { list: async () => [] } as never,
    { listForSource: async () => [] } as never,
  );
  return { useCase, broadcasts };
}

describe('BuildOrgExecutionSnapshotUseCase', () => {
  test('pushIfChanged skips OrgExecutionSnapshotSchema.parse when revision did not bump', async () => {
    let bumped = false;
    const { useCase, broadcasts } = buildUseCase(() => ({ revision: 3, bumped }));
    const parseSpy = spyOn(OrgExecutionSnapshotSchema, 'parse');

    try {
      expect(await useCase.pushIfChanged('org-1')).toBe(false);
      expect(parseSpy).not.toHaveBeenCalled();
      expect(broadcasts).toHaveLength(0);

      bumped = true;
      expect(await useCase.pushIfChanged('org-1')).toBe(true);
      expect(parseSpy).toHaveBeenCalledTimes(1);
      expect(broadcasts).toHaveLength(1);

      // Subsequent execute() with unchanged revision reuses cached parsed snapshot.
      bumped = false;
      const snap = await useCase.execute('org-1');
      expect(snap.revision).toBe(3);
      expect(parseSpy).toHaveBeenCalledTimes(1);
    } finally {
      parseSpy.mockRestore();
    }
  });
});
