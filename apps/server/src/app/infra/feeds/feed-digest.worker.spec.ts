import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import { type MachineOrgEntry, OrgSettingsSchema } from '@harnesys/contracts';
import { FeedDigestWorkerAdapter } from './feed-digest.worker.ts';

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
  failDigest?: string[];
}) {
  const calls: Array<{ orgId: string; now?: Date }> = [];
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
  const digest = {
    ensureDailyDigest: async (input: { orgId: string; now?: Date }) => {
      if (options.failDigest?.includes(input.orgId)) {
        throw new Error('digest failed');
      }
      calls.push({ orgId: input.orgId, now: input.now });
      const localDate = input.now?.toISOString().slice(0, 10) ?? 'unknown';
      return { created: true, entryId: `entry-${input.orgId}`, localDate };
    },
  } as never;
  return {
    worker: new FeedDigestWorkerAdapter(settings, orgs, digest, new NullLogger()),
    calls,
  };
}

const DUE_NOW = new Date('2026-03-10T09:00:00.000Z');

describe('FeedDigestWorkerAdapter', () => {
  test('sweeps only orgs whose local hour is due', async () => {
    const { worker, calls } = build({
      settingsByOrg: {
        'org-utc': OrgSettingsSchema.parse({ timezone: 'UTC' }),
        'org-ny': OrgSettingsSchema.parse({ timezone: 'America/New_York' }),
        'org-moscow': OrgSettingsSchema.parse({ timezone: 'Europe/Moscow' }),
      },
    });
    await worker.sweepAll(DUE_NOW);
    expect(calls.map((call) => call.orgId)).toEqual(['org-utc', 'org-moscow']);
  });

  test('isolates org errors so remaining orgs still run', async () => {
    const { worker, calls } = build({
      settingsByOrg: {
        'org-1': OrgSettingsSchema.parse({ timezone: 'UTC' }),
        'org-2': OrgSettingsSchema.parse({ timezone: 'UTC' }),
        'org-3': OrgSettingsSchema.parse({ timezone: 'UTC' }),
      },
      failLoad: ['org-1'],
      failDigest: ['org-2'],
    });
    await worker.sweepAll(DUE_NOW);
    expect(calls.map((call) => call.orgId)).toEqual(['org-3']);
  });

  test('does not regenerate in the same local date and resumes the next day', async () => {
    const { worker, calls } = build({
      settingsByOrg: {
        'org-utc': OrgSettingsSchema.parse({ timezone: 'UTC' }),
      },
    });
    await worker.sweepAll(new Date('2026-03-10T09:00:00.000Z'));
    await worker.sweepAll(new Date('2026-03-10T12:00:00.000Z'));
    expect(calls).toHaveLength(1);
    await worker.sweepAll(new Date('2026-03-11T09:00:00.000Z'));
    expect(calls).toHaveLength(2);
  });
});
