import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import type { Kysely } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { AddonTriggerInstanceStore } from './addon-trigger-instance.store.ts';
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

function openDb(): { db: Kysely<OrgDB>; sqlite: Database } {
  const sqlite = new Database(':memory:');
  const all = (sql: string) => sqlite.query(sql).all() as { name: string }[];
  ensureAddonsPlatformSchema((sql) => sqlite.exec(sql));
  migrateTriggerFireJournalColumns((sql) => sqlite.exec(sql), all);
  migrateAddonTriggerOrgIdentity((sql) => sqlite.exec(sql), all);
  open = { db: createBunSqliteKysely<OrgDB>(sqlite), sqlite };
  return open;
}

describe('AddonTriggerInstanceStore fire journal', () => {
  test('completeFire writes outcome, reason and run_id on the recorded row', async () => {
    const { db } = openDb();
    const store = new AddonTriggerInstanceStore(db);
    expect(
      await store.recordFire('org-1/inst-1', 'run-1', 1000, {
        title: 'New mail',
        summary: 'From: Alice · Hello',
      }),
    ).toBe(true);
    await store.completeFire({
      orgId: 'org-1',
      instanceId: 'org-1/inst-1',
      runKey: 'run-1',
      outcome: 'fired',
      runId: 'run-7',
    });
    await store.recordFire('org-1/inst-1', 'run-2', 2000);
    await store.completeFire({
      orgId: 'org-1',
      instanceId: 'inst-1',
      runKey: 'run-2',
      outcome: 'suppressed',
      reason: 'limits',
    });
    const fires = await store.listFires('org-1');
    expect(fires).toEqual([
      {
        instanceId: 'org-1/inst-1',
        runKey: 'run-2',
        outcome: 'suppressed',
        reason: 'limits',
        runId: null,
        title: null,
        summary: null,
        firedAt: 2000,
      },
      {
        instanceId: 'org-1/inst-1',
        runKey: 'run-1',
        outcome: 'fired',
        reason: null,
        runId: 'run-7',
        title: 'New mail',
        summary: 'From: Alice · Hello',
        firedAt: 1000,
      },
    ]);
  });

  test('completeFire on a missing row changes nothing', async () => {
    const { db } = openDb();
    const store = new AddonTriggerInstanceStore(db);
    await store.completeFire({
      orgId: 'org-1',
      instanceId: 'org-1/inst-x',
      runKey: 'run-1',
      outcome: 'fired',
    });
    expect(await store.listFires('org-1')).toEqual([]);
  });

  test('listFires orders by fired_at desc, filters by instance and applies the limit', async () => {
    const { db } = openDb();
    const store = new AddonTriggerInstanceStore(db);
    await store.recordFire('org-1/inst-1', 'a', 1000);
    await store.recordFire('org-1/inst-1', 'b', 2000);
    await store.recordFire('org-1/inst-1', 'c', 3000);
    await store.recordFire('org-1/inst-2', 'd', 2500);
    expect((await store.listFires('org-1', 'org-1/inst-1')).map((fire) => fire.runKey)).toEqual([
      'c',
      'b',
      'a',
    ]);
    expect((await store.listFires('org-1', 'inst-1', 2)).map((fire) => fire.runKey)).toEqual([
      'c',
      'b',
    ]);
    expect((await store.listFires('org-1', undefined, 2)).map((fire) => fire.instanceId)).toEqual([
      'org-1/inst-1',
      'org-1/inst-2',
    ]);
  });
});
