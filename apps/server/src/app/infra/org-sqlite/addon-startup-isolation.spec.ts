import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Logger } from '@harnesys/brix';
import type { MachineOrgEntry } from '@harnesys/contracts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { sqliteHarness, sqliteLayout, tempHome } from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { AddonJobStateRepositoryAdapter } from './addon-job-state-repository.adapter.ts';
import { OrgAddonRepositoryAdapter } from './org-addon-repository.adapter.ts';

class TestOrgStore extends OrgMachineStore {
  entries: MachineOrgEntry[] = [];

  list(): MachineOrgEntry[] {
    return this.entries;
  }

  upsert(entry: MachineOrgEntry): void {
    this.entries = [...this.entries.filter((row) => row.orgId !== entry.orgId), entry];
  }

  remove(orgId: string): void {
    this.entries = this.entries.filter((row) => row.orgId !== orgId);
  }

  getActive(): string | null {
    return null;
  }

  setActive(): void {}

  get(orgId: string): MachineOrgEntry | undefined {
    return this.entries.find((row) => row.orgId === orgId);
  }
}

class CapturingLogger extends Logger {
  readonly warnings: Array<{ obj: object; msg: string }> = [];

  child(): Logger {
    return this;
  }

  info(): void {}
  debug(): void {}

  warn(obj: object, msg: string): void {
    this.warnings.push({ obj, msg });
  }

  error(): void {}
}

describe('addon startup org isolation', () => {
  test('skips a newer-version org and still reads healthy orgs', async () => {
    const home = tempHome('addon-startup-isolation');
    const harness = sqliteHarness(home);
    const healthyOrg = 'healthy-org';
    const badOrg = 'bad-org';
    try {
      const healthy = await harness.provider.openOrg(healthyOrg);
      bindOrgTransactions(new OrgTransactionStore(harness.provider, new RecordingLogger()));
      const store = new TestOrgStore();
      store.upsert({ orgId: healthyOrg, name: 'Healthy', description: '', role: 'relay' });
      store.upsert({ orgId: badOrg, name: 'Bad', description: '', role: 'relay' });

      const badPath = sqliteLayout(home).orgDbPath(badOrg);
      mkdirSync(dirname(badPath), { recursive: true });
      const bad = new Database(badPath, { create: true });
      try {
        bad.exec(`
CREATE TABLE org_schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
INSERT INTO org_schema_migrations (version, applied_at)
VALUES ('9999_future_schema', '2026-12-03T00:00:00.000Z');
`);
      } finally {
        bad.close();
      }

      const logger = new CapturingLogger();
      const orgAddons = new OrgAddonRepositoryAdapter(harness.provider, store, logger);
      await orgAddons.upsert({
        orgId: healthyOrg,
        addonId: 'acme.tool',
        version: '1.0.0',
        enabled: true,
        grantsJson: '[]',
        grantsDigest: 'digest',
        configJson: '{}',
        health: 'stopped',
        lastError: null,
        createdAt: '2026-12-03T00:00:00.000Z',
        updatedAt: '2026-12-03T00:00:00.000Z',
      });
      const jobs = new AddonJobStateRepositoryAdapter(harness.provider, store, logger);
      await jobs.upsert({
        orgId: healthyOrg,
        addonId: 'acme.tool',
        jobId: 'tick',
        nextRunAt: null,
        lastRunAt: null,
        lastStatus: null,
        enabled: true,
      });

      expect((await orgAddons.listAll()).map((row) => row.orgId)).toEqual([healthyOrg]);
      expect((await jobs.listAll()).map((row) => row.orgId)).toEqual([healthyOrg]);
      expect(
        logger.warnings.some((warning) => (warning.obj as { orgId?: string }).orgId === badOrg),
      ).toBe(true);
      expect(await healthy.kysely.selectFrom('org_addons').selectAll().execute()).toHaveLength(1);
    } finally {
      unbindOrgTransactions();
      await harness.close();
    }
  });
});
