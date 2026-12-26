import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { ORG_SCHEMA_MIGRATIONS } from '../persistence/postgres/postgres-migrations.ts';
import {
  applyFeedsUserPrefsMigration,
  FEEDS_USER_PREFS_MIGRATION_VERSION,
} from './org-migrations.feeds-user-prefs.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS } from './org-migrations.ts';

describe('0099_feeds_user_prefs', () => {
  test('is the last SQLite migration and exists in Postgres', () => {
    expect(FEEDS_USER_PREFS_MIGRATION_VERSION).toBe('0099_feeds_user_prefs');
    expect(ORG_SQLITE_MIGRATION_VERSIONS.at(-1)).toBe('0100_thread_message_ratings');
    expect(ORG_SCHEMA_MIGRATIONS.map((migration) => migration.version)).toContain(
      '0099_feeds_user_prefs',
    );
  });

  test('creates feed_user_prefs idempotently with the expected columns', () => {
    const sqlite = new Database(':memory:');
    try {
      applyFeedsUserPrefsMigration(sqlite);
      applyFeedsUserPrefsMigration(sqlite);
      const columns = sqlite.query('PRAGMA table_info(feed_user_prefs)').all() as Array<{
        name: string;
        type: string;
        dflt_value: string | null;
        pk: number;
      }>;
      expect(columns.map((column) => column.name)).toEqual([
        'org_id',
        'actor_id',
        'hidden_feed_ids_json',
        'order_json',
        'updated_at',
      ]);
      expect(columns.find((column) => column.name === 'hidden_feed_ids_json')).toMatchObject({
        type: 'TEXT',
        dflt_value: "'[]'",
      });
      expect(columns.find((column) => column.name === 'order_json')).toMatchObject({
        type: 'TEXT',
        dflt_value: "'[]'",
      });
      expect(columns.filter((column) => column.pk > 0).map((column) => column.name)).toEqual([
        'org_id',
        'actor_id',
      ]);
    } finally {
      sqlite.close();
    }
  });
});
