import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { invalidateOrgSqliteCache, openOrgSqlite } from './org-sqlite-session.ts';
import { TicketKeyStoreAdapter } from './ticket-key.adapter.ts';

const ORG_1 = 'org-1';
const ORG_2 = 'org-2';
const KEY_PATTERN = /^[0-9a-f]{64}$/;

interface TicketKeyRow {
  org_id: string;
  key: string;
  created_at: string;
  rotated_at: string | null;
}

let home = '';
let layout: HostFsLayoutPort;

function createLayout(): HostFsLayoutPort {
  home = mkdtempSync(join(tmpdir(), 'harnesys-ticket-keys-'));
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    orgDir: (orgId: string) => join(home, 'orgs', orgId),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function readRow(orgId: string): TicketKeyRow | null {
  return (
    (openOrgSqlite(layout, orgId)
      .sqlite.query(
        'SELECT org_id, key, created_at, rotated_at FROM org_ticket_keys WHERE org_id = ?',
      )
      .get(orgId) as TicketKeyRow | null) ?? null
  );
}

function createKeys(): TicketKeyStoreAdapter {
  const provider = new SqlitePersistenceProvider(layout);
  bindOrgTransactions(new OrgTransactionStore(provider, new RecordingLogger()));
  return new TicketKeyStoreAdapter(provider);
}

afterEach(() => {
  unbindOrgTransactions();
  if (home) {
    invalidateOrgSqliteCache(layout, ORG_1);
    invalidateOrgSqliteCache(layout, ORG_2);
    rmSync(home, { recursive: true, force: true });
    home = '';
  }
});

describe('TicketKeyStoreAdapter', () => {
  test('ensure mints one key per org and get reads the persisted row', async () => {
    layout = createLayout();
    const keys = createKeys();

    expect(await keys.get(ORG_1)).toBeNull();
    const before = Date.now();
    const key = await keys.ensure(ORG_1);
    const after = Date.now();

    expect(key).toMatch(KEY_PATTERN);
    expect(await keys.get(ORG_1)).toBe(key);
    expect(await keys.ensure(ORG_1)).toBe(key);

    const row = readRow(ORG_1);
    expect(row?.org_id).toBe(ORG_1);
    expect(row?.key).toBe(key);
    expect(row?.rotated_at).toBeNull();
    expect(typeof row?.created_at).toBe('string');
    const createdAt = Date.parse(row?.created_at ?? '');
    expect(createdAt).toBeGreaterThanOrEqual(before);
    expect(createdAt).toBeLessThanOrEqual(after);
  });

  test('rotate replaces the key, keeps createdAt and records rotatedAt', async () => {
    layout = createLayout();
    const keys = createKeys();
    const originalKey = await keys.ensure(ORG_1);
    const originalRow = readRow(ORG_1);

    const before = Date.now();
    const rotatedKey = await keys.rotate(ORG_1);
    const after = Date.now();

    expect(rotatedKey).toMatch(KEY_PATTERN);
    expect(rotatedKey).not.toBe(originalKey);
    expect(await keys.get(ORG_1)).toBe(rotatedKey);
    expect(await keys.ensure(ORG_1)).toBe(rotatedKey);

    const row = readRow(ORG_1);
    expect(row?.org_id).toBe(ORG_1);
    expect(row?.key).toBe(rotatedKey);
    expect(row?.created_at).toBe(originalRow?.created_at ?? '');
    expect(typeof row?.rotated_at).toBe('string');
    const rotatedAt = Date.parse(row?.rotated_at ?? '');
    expect(rotatedAt).toBeGreaterThanOrEqual(before);
    expect(rotatedAt).toBeLessThanOrEqual(after);
  });

  test('keys are scoped per org', async () => {
    layout = createLayout();
    const keys = createKeys();

    const first = await keys.ensure(ORG_1);
    const second = await keys.ensure(ORG_2);

    expect(first).not.toBe(second);
    expect(await keys.get(ORG_1)).toBe(first);
    expect(await keys.get(ORG_2)).toBe(second);
    expect(readRow(ORG_1)?.key).toBe(first);
    expect(readRow(ORG_2)?.key).toBe(second);
  });
});
