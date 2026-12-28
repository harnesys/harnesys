import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { OrgSettingsAdapter } from './org-settings.adapter.ts';

const ORG = 'org-settings-cache-test';

describe('OrgSettingsAdapter cache and version', () => {
  let home = '';

  afterEach(() => {
    unbindOrgTransactions();
    if (home) {
      rmSync(home, { recursive: true, force: true });
      home = '';
    }
  });

  test('returns cached settings on load() hit and bumps version on set() and evict()', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-org-settings-cache-'));
    const layout = createTestLayout(home);
    layout.ensureOrgDir(ORG);
    const provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    unbindOrgTransactions();
    bindOrgTransactions(transactions);

    let openCount = 0;
    const originalOpen = provider.openOrg.bind(provider);
    provider.openOrg = async (orgId: string) => {
      openCount += 1;
      return originalOpen(orgId);
    };

    const adapter = new OrgSettingsAdapter(layout, provider, transactions, new RecordingLogger());
    expect(adapter.version(ORG)).toBe(0);

    const first = await adapter.load(ORG);
    const opensAfterFirstLoad = openCount;
    const versionAfterLoad = adapter.version(ORG);
    expect(versionAfterLoad).toBeGreaterThan(0);

    // Second load() hits cache without touching persistence.
    const second = await adapter.load(ORG);
    expect(second).toBe(first);
    expect(openCount).toBe(opensAfterFirstLoad);
    expect(adapter.version(ORG)).toBe(versionAfterLoad);

    // set() updates cache and increments version.
    const updated = await adapter.set(ORG, { timezone: 'UTC' });
    const versionAfterSet = adapter.version(ORG);
    expect(updated.timezone).toBe('UTC');
    expect(versionAfterSet).toBeGreaterThan(versionAfterLoad);
    expect(adapter.get(ORG).timezone).toBe('UTC');

    const opensAfterSet = openCount;
    expect(await adapter.load(ORG)).toBe(updated);
    expect(openCount).toBe(opensAfterSet);

    // evict() clears cache and increments version monotonically.
    adapter.evict(ORG);
    const versionAfterEvict = adapter.version(ORG);
    expect(versionAfterEvict).toBeGreaterThan(versionAfterSet);
    expect(() => adapter.get(ORG)).toThrow();

    // Subsequent load() misses cache and reads persisted value from DB.
    const reloaded = await adapter.load(ORG);
    expect(reloaded.timezone).toBe('UTC');
    expect(openCount).toBeGreaterThan(opensAfterSet);
    expect(adapter.version(ORG)).toBeGreaterThan(versionAfterEvict);
  });
});
