import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  invalidateOrgSqliteCache,
  openOrgSqlite,
  teardownOrgSqlite,
} from '../org-sqlite/org-sqlite-session.ts';
import { SqliteModelQuotaFactory } from './model-quota-factory.adapter.ts';

const ORG_ID = 'org-quota';

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

describe('SqliteModelQuotaFactory teardown', () => {
  let home = '';
  let layout: HostFsLayoutPort;

  afterEach(() => {
    if (home) {
      invalidateOrgSqliteCache(layout, ORG_ID);
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('evicts the cached quota so a stale handle cannot write and a new one reopens', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-quota-teardown-'));
    layout = layoutAt(home);
    const factory = new SqliteModelQuotaFactory(layout);
    const quota = factory.forOrg(ORG_ID);

    expect((await quota.admit('model-1', { rpm: 10 }, 5)).granted).toBe(true);
    expect(factory.forOrg(ORG_ID)).toBe(quota);

    await teardownOrgSqlite(layout, ORG_ID, () => {
      rmSync(layout.orgDir(ORG_ID), { recursive: true, force: true });
    });

    await expect(quota.admit('model-1', { rpm: 10 }, 5)).rejects.toThrow();
    const fresh = factory.forOrg(ORG_ID);
    expect(fresh).not.toBe(quota);
    expect((await fresh.admit('model-2', { rpm: 10 }, 5)).granted).toBe(true);
    const rows = openOrgSqlite(layout, ORG_ID)
      .sqlite.query('SELECT model_key FROM model_quota_windows ORDER BY model_key')
      .all() as Array<{ model_key: string }>;
    expect(rows).toEqual([{ model_key: 'model-2' }]);
  });
});
