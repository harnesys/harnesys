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

const ORG = 'org-settings-archive-retention';

describe('OrgSettingsAdapter archiveRetention', () => {
  let home = '';

  afterEach(() => {
    unbindOrgTransactions();
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  });

  test('persists nested archiveRetention in the general settings JSON', async () => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-org-settings-archive-'));
    const layout = createTestLayout(home);
    layout.ensureOrgDir(ORG);
    const provider = new SqlitePersistenceProvider(layout);
    const transactions = new OrgTransactionStore(provider, new RecordingLogger());
    unbindOrgTransactions();
    bindOrgTransactions(transactions);
    const adapter = new OrgSettingsAdapter(layout, provider, transactions, new RecordingLogger());

    const defaults = await adapter.load(ORG);
    expect(defaults.archiveRetention).toEqual({
      enabled: false,
      retentionDays: 30,
      schedule: '0 3 * * *',
      excludedKinds: [],
    });

    const configured = await adapter.set(ORG, {
      archiveRetention: { enabled: true, retentionDays: 14, excludedKinds: ['terminals'] },
    });
    expect(configured.archiveRetention).toEqual({
      enabled: true,
      retentionDays: 14,
      schedule: '0 3 * * *',
      excludedKinds: ['terminals'],
    });

    const patched = await adapter.set(ORG, {
      archiveRetention: { schedule: '0 4 * * 1' },
    });
    expect(patched.archiveRetention).toEqual({
      enabled: true,
      retentionDays: 14,
      schedule: '0 4 * * 1',
      excludedKinds: ['terminals'],
    });

    const session = await provider.openOrg(ORG);
    const row = await session.kysely
      .selectFrom('org_settings')
      .select('general')
      .where('org_id', '=', ORG)
      .executeTakeFirstOrThrow();
    expect(JSON.parse(row.general).archiveRetention).toEqual(patched.archiveRetention);

    const fresh = new OrgSettingsAdapter(layout, provider, transactions, new RecordingLogger());
    expect((await fresh.load(ORG)).archiveRetention).toEqual(patched.archiveRetention);
  });
});
