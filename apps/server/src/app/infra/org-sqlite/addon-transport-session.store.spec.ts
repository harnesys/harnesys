import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, it } from 'bun:test';
import type { Kysely } from 'kysely';
import type { TransportSessionRow } from '../../domain/addons/transport-session.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { AddonTransportSessionStore } from './addon-transport-session.store.ts';
import {
  ensureAddonsPlatformSchema,
  migrateAddonTriggerOrgIdentity,
  migrateTriggerFireJournalColumns,
} from './org-sql-addons-platform.ts';

let open: { db: Kysely<OrgDB>; sqlite: Database } | null = null;

afterEach(async () => {
  if (open !== null) {
    await open.db.destroy();
    open.sqlite.close();
    open = null;
  }
});

function store(): AddonTransportSessionStore {
  const sqlite = new Database(':memory:');
  const all = (sql: string) => sqlite.query(sql).all() as { name: string }[];
  ensureAddonsPlatformSchema((sql) => sqlite.exec(sql));
  migrateTriggerFireJournalColumns((sql) => sqlite.exec(sql), all);
  migrateAddonTriggerOrgIdentity((sql) => sqlite.exec(sql), all);
  open = { db: createBunSqliteKysely<OrgDB>(sqlite), sqlite };
  return new AddonTransportSessionStore(open.db);
}

function row(overrides: Partial<TransportSessionRow> = {}): TransportSessionRow {
  return {
    orgId: 'org',
    addonId: 'addon',
    provider: 'demo',
    externalChatId: 'chat',
    threadId: 'thread',
    runId: 'run',
    draft: 'hi',
    lastSeq: 2,
    messageId: null,
    status: 'streaming' as const,
    askId: null,
    askOptionsJson: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('AddonTransportSessionStore', () => {
  it('opens, finds, patches, and closes a session', async () => {
    const sessions = store();
    await sessions.open(row());
    expect((await sessions.find('org', 'thread', 'run', 'addon'))?.draft).toBe('hi');

    await sessions.patch('org', 'thread', 'run', 'addon', {
      draft: 'hello',
      lastSeq: 4,
      messageId: 'm1',
      status: 'parked',
      askId: 'ask',
      askOptionsJson: '["approve","deny"]',
    });
    const patched = await sessions.find('org', 'thread', 'run', 'addon');
    expect(patched?.draft).toBe('hello');
    expect(patched?.lastSeq).toBe(4);
    expect(patched?.messageId).toBe('m1');
    expect(patched?.askId).toBe('ask');
    expect((await sessions.findParked('org', 'addon', 'chat'))?.runId).toBe('run');
    expect(await sessions.listOpen('org')).toHaveLength(1);

    await sessions.patch('org', 'thread', 'run', 'addon', { status: 'closed' });
    expect(await sessions.listOpen('org')).toHaveLength(0);
  });

  it('remembers outbound message ids and forgets an addon', async () => {
    const sessions = store();
    await sessions.rememberOutbound('org', 'addon', 'm1');
    expect(await sessions.isOutbound('org', 'addon', 'm1')).toBe(true);
    expect(await sessions.isOutbound('org', 'addon', 'm2')).toBe(false);

    await sessions.open(row());
    await sessions.removeAddon('org', 'addon');
    expect(await sessions.find('org', 'thread', 'run', 'addon')).toBeNull();
    expect(await sessions.isOutbound('org', 'addon', 'm1')).toBe(false);
  });
});
