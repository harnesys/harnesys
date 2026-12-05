import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TeamBootstrapResult } from '@harnesys/contracts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { TeamBootstrapRunStore } from './team-bootstrap-run.store.ts';

const NOW = '2026-01-01T00:00:00.000Z';
const KEY = 'bootstrap-key';

function result(): TeamBootstrapResult {
  return {
    idempotencyKey: KEY,
    teamName: 'Alpha',
    mode: 'applied',
    units: [],
    agents: [],
    board: { id: '6f1e3a0e-1c1e-4d1e-9a4e-1e0f0a0b0c0d', name: 'Alpha board' },
    policies: [],
    warnings: [],
    createdAt: NOW,
  };
}

describe('TeamBootstrapRunStore', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-team-bootstrap-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const store = new TeamBootstrapRunStore(provider);
  let orgId = '';

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(async () => {
    bindOrgTransactions(transactions);
    orgId = crypto.randomUUID();
    layout.ensureOrgDir(orgId);
    await provider.openOrg(orgId);
  });

  afterEach(() => {
    unbindOrgTransactions();
  });

  test('claims once and replays the stored result', async () => {
    expect(await store.claim(orgId, KEY, NOW)).toEqual({ status: 'claimed' });
    await store.complete(orgId, KEY, result(), NOW);
    expect(await store.claim(orgId, KEY, NOW)).toEqual({ status: 'stored', result: result() });
  });

  test('keeps a pending claim from being claimed twice', async () => {
    expect(await store.claim(orgId, KEY, NOW)).toEqual({ status: 'claimed' });
    await expect(store.claim(orgId, KEY, NOW)).rejects.toThrow('still in progress');
  });

  test('rolls the claim marker back with the surrounding transaction', async () => {
    await expect(
      transactions.runInTransaction(orgId, async () => {
        expect(await store.claim(orgId, KEY, NOW)).toEqual({ status: 'claimed' });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await store.claim(orgId, KEY, NOW)).toEqual({ status: 'claimed' });
  });
});
