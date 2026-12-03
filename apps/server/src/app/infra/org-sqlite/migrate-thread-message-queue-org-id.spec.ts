import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { openOrgSqlite, teardownOrgSqlite } from './org-sqlite-session.ts';

const ORG_ID = 'org-queue-migration';
const AT = '2026-01-01T00:00:00.000Z';

const LEGACY_QUEUE_SQL = `
CREATE TABLE thread_message_queue (
  item_id TEXT PRIMARY KEY NOT NULL,
  thread_id TEXT NOT NULL,
  thread_seq INTEGER,
  target_agent_id TEXT,
  text TEXT,
  attachments TEXT,
  origin TEXT,
  client_event_id TEXT,
  mode TEXT,
  quote TEXT,
  target_run_id TEXT,
  queued_at TEXT NOT NULL,
  delivered_at TEXT
);
CREATE INDEX thread_message_queue_thread_idx
  ON thread_message_queue(thread_id, queued_at);
CREATE UNIQUE INDEX thread_message_queue_target_idx
  ON thread_message_queue(thread_id, thread_seq, target_agent_id)
  WHERE thread_seq IS NOT NULL AND target_agent_id IS NOT NULL;
INSERT INTO thread_message_queue (item_id, thread_id, text, queued_at)
  VALUES ('item-1', 'thread-1', 'legacy', '${AT}');
`;

function layoutAt(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    identityDbPath: () => join(home, 'identity.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function columnNames(sqlite: Database, table: string): string[] {
  const rows = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

function indexColumns(sqlite: Database, index: string): string[] {
  const rows = sqlite.query(`PRAGMA index_info(${index})`).all() as Array<{ name: string }>;
  return rows.map((row) => row.name);
}

function orgIds(sqlite: Database): string[] {
  const rows = sqlite.query('SELECT org_id FROM thread_message_queue').all() as Array<{
    org_id: string;
  }>;
  return rows.map((row) => row.org_id);
}

describe('thread message queue org_id migration', () => {
  let home: string;
  let layout: HostFsLayoutPort;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'harnesys-queue-org-'));
    layout = layoutAt(home);
  });

  afterEach(async () => {
    await teardownOrgSqlite(layout, ORG_ID);
    rmSync(home, { recursive: true, force: true });
  });

  function writeLegacyDatabase(): void {
    layout.ensureOrgDir(ORG_ID);
    const legacy = new Database(layout.orgDbPath(ORG_ID), { create: true });
    legacy.exec(LEGACY_QUEUE_SQL);
    legacy.close();
  }

  test('a legacy database gains org_id and org-prefixed indexes on open', () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);

    expect(columnNames(first.sqlite, 'thread_message_queue')).toContain('org_id');
    expect(orgIds(first.sqlite)).toEqual([ORG_ID]);
    expect(indexColumns(first.sqlite, 'thread_message_queue_thread_idx')).toEqual([
      'org_id',
      'thread_id',
      'queued_at',
    ]);
    expect(indexColumns(first.sqlite, 'thread_message_queue_target_idx')).toEqual([
      'org_id',
      'thread_id',
      'thread_seq',
      'target_agent_id',
    ]);
  });

  test('reopening a migrated database is a no-op', async () => {
    writeLegacyDatabase();
    const first = openOrgSqlite(layout, ORG_ID);
    const columns = columnNames(first.sqlite, 'thread_message_queue');
    const ids = orgIds(first.sqlite);
    await teardownOrgSqlite(layout, ORG_ID);

    const second = openOrgSqlite(layout, ORG_ID);

    expect(
      columnNames(second.sqlite, 'thread_message_queue').filter((name) => name === 'org_id'),
    ).toHaveLength(1);
    expect(orgIds(second.sqlite)).toEqual(ids);
    expect(columnNames(second.sqlite, 'thread_message_queue')).toEqual(columns);
  });
});
