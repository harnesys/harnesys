import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import { type MachineOrgEntry, OrgSettingsSchema } from '@harnesys/contracts';
import { ArchiveRetentionWorker } from './archive-retention-worker.adapter.ts';

class NullLogger extends Logger {
  child(): Logger {
    return this;
  }
  debug(): void {}
  info(): void {}
  warn(): void {}
  error(): void {}
}

function build(options: {
  settingsByOrg: Record<string, ReturnType<typeof OrgSettingsSchema.parse>>;
  failLoad?: string[];
  failPurge?: string[];
}) {
  const purges: Array<{ orgId: string; cutoff: string; excludedKinds?: readonly string[] }> = [];
  const settings = {
    load: async (orgId: string) => {
      if (options.failLoad?.includes(orgId)) {
        throw new Error('settings unavailable');
      }
      const value = options.settingsByOrg[orgId];
      if (value === undefined) {
        throw new Error(`missing org settings ${orgId}`);
      }
      return value;
    },
  } as never;
  const orgIds = Object.keys(options.settingsByOrg);
  const orgs = {
    list: () => orgIds.map((orgId) => ({ orgId }) as MachineOrgEntry),
  } as never;
  const purge = {
    execute: async (request: {
      orgId: string;
      cutoff: string;
      excludedKinds?: readonly string[];
    }) => {
      if (options.failPurge?.includes(request.orgId)) {
        throw new Error('purge failed');
      }
      purges.push(request);
      return {
        orgId: request.orgId,
        cutoff: request.cutoff,
        deleted: {},
        total: 0,
      };
    },
  } as never;
  return {
    worker: new ArchiveRetentionWorker(settings, orgs, purge, new NullLogger()),
    purges,
  };
}

const NOW = new Date('2026-03-10T03:00:00.000Z');

describe('ArchiveRetentionWorker', () => {
  test('skips orgs with archive retention disabled (default)', async () => {
    const { worker, purges } = build({
      settingsByOrg: { 'org-1': OrgSettingsSchema.parse({}) },
    });
    await worker.sweepAll(NOW);
    expect(purges).toEqual([]);
  });

  test('skips enabled orgs when the schedule is not due', async () => {
    const { worker, purges } = build({
      settingsByOrg: {
        'org-1': OrgSettingsSchema.parse({
          archiveRetention: { enabled: true, schedule: '0 3 * * *' },
        }),
      },
    });
    await worker.sweepAll(new Date('2026-03-10T03:05:00.000Z'));
    expect(purges).toEqual([]);
  });

  test('runs due orgs with the computed cutoff and excluded kinds', async () => {
    const { worker, purges } = build({
      settingsByOrg: {
        'org-1': OrgSettingsSchema.parse({
          timezone: 'UTC',
          archiveRetention: {
            enabled: true,
            retentionDays: 10,
            schedule: '0 3 * * *',
            excludedKinds: ['terminals', 'workflows'],
          },
        }),
      },
    });
    await worker.sweepAll(NOW);
    expect(purges).toEqual([
      {
        orgId: 'org-1',
        cutoff: '2026-02-28T03:00:00.000Z',
        excludedKinds: ['terminals', 'workflows'],
      },
    ]);
  });

  test('isolates org errors so remaining orgs still run', async () => {
    const due = OrgSettingsSchema.parse({
      archiveRetention: { enabled: true, schedule: '0 3 * * *' },
    });
    const { worker, purges } = build({
      settingsByOrg: { 'org-1': due, 'org-2': due, 'org-3': due },
      failLoad: ['org-1'],
      failPurge: ['org-2'],
    });
    await worker.sweepAll(NOW);
    expect(purges.map((request) => request.orgId)).toEqual(['org-3']);
  });
});
