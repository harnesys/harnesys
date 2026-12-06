import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import type { Kysely } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import { createBunSqliteKysely } from '../persistence/sqlite/bun-sqlite-dialect.ts';
import { AddonBindingStore } from './addon-binding.store.ts';
import { AddonJobStateStore } from './addon-job-state.store.ts';
import { AddonTriggerInstanceStore } from './addon-trigger-instance.store.ts';
import { OrgAddonStore } from './org-addon.store.ts';
import {
  ensureAddonsPlatformSchema,
  migrateAddonTriggerOrgIdentity,
  migrateTriggerFireJournalColumns,
} from './org-sql-addons-platform.ts';
import { triggerInstanceKey } from './trigger-instance-key.ts';
import { TriggerScriptRunStore } from './trigger-script-run.store.ts';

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

function orgAddonRow(overrides: Record<string, unknown> = {}) {
  return {
    orgId: 'org-1',
    addonId: 'harnesys.test-addon',
    version: '1.0.0',
    enabled: false,
    grantsJson: '[]',
    grantsDigest: 'abc',
    configJson: '{}',
    health: 'stopped' as const,
    lastError: null,
    createdAt: '2026-11-10T00:00:00.000Z',
    updatedAt: '2026-11-10T00:00:00.000Z',
    ...overrides,
  };
}

describe('schema migration', () => {
  test('backfills org_id on legacy fire and deferred tables', async () => {
    const sqlite = new Database(':memory:');
    sqlite.exec(`CREATE TABLE addon_trigger_fires (
      instance_id TEXT NOT NULL,
      run_key TEXT NOT NULL,
      fired_at INTEGER NOT NULL,
      outcome TEXT,
      reason TEXT,
      run_id TEXT,
      PRIMARY KEY (instance_id, run_key)
    )`);
    sqlite.exec(`CREATE TABLE addon_trigger_deferred_posts (
      item_id TEXT PRIMARY KEY NOT NULL,
      input_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`);
    sqlite
      .query('INSERT INTO addon_trigger_fires (instance_id, run_key, fired_at) VALUES (?, ?, ?)')
      .run('org-1/inst-1', 'legacy', 1000);
    sqlite
      .query(
        'INSERT INTO addon_trigger_deferred_posts (item_id, input_json, created_at) VALUES (?, ?, ?)',
      )
      .run('item-1', '{"context":{"orgId":"org-1"}}', '2026-01-01T00:00:00.000Z');
    const all = (sql: string) => sqlite.query(sql).all() as { name: string }[];
    ensureAddonsPlatformSchema((sql) => sqlite.exec(sql), all);
    const db = createBunSqliteKysely<OrgDB>(sqlite);
    try {
      const store = new AddonTriggerInstanceStore(db);
      expect(await store.recordFire('org-1/inst-1', 'legacy', 2000)).toBe(false);
      expect((await store.listFires('org-1', 'org-1/inst-1')).map((fire) => fire.runKey)).toEqual([
        'legacy',
      ]);
      const runs = new TriggerScriptRunStore(db);
      expect(await runs.peekDeferred('org-1', 'item-1')).toBe('{"context":{"orgId":"org-1"}}');
    } finally {
      await db.destroy();
      sqlite.close();
    }
  });
});

describe('OrgAddonStore', () => {
  test('upsert and find round-trip with grants and config', async () => {
    const { db } = openDb();
    const store = new OrgAddonStore(db);
    await store.upsert(orgAddonRow({ grantsJson: '[{"id":"db"}]' }));
    const found = await store.find('org-1', 'harnesys.test-addon');
    expect(found?.version).toBe('1.0.0');
    expect(found?.grantsJson).toBe('[{"id":"db"}]');
    expect(found?.enabled).toBe(false);
    expect(found?.health).toBe('stopped');
  });

  test('setEnabled, grants, config, health and remove update single row', async () => {
    const { db } = openDb();
    const store = new OrgAddonStore(db);
    await store.upsert(orgAddonRow());
    await store.setEnabled('org-1', 'harnesys.test-addon', true);
    await store.updateGrants('org-1', 'harnesys.test-addon', '[{"id":"log"}]', 'digest-2');
    await store.updateConfig('org-1', 'harnesys.test-addon', '{"a":1}');
    await store.updateHealth('org-1', 'harnesys.test-addon', 'failed', 'timeout');
    const row = await store.find('org-1', 'harnesys.test-addon');
    expect(row?.enabled).toBe(true);
    expect(row?.grantsDigest).toBe('digest-2');
    expect(row?.configJson).toBe('{"a":1}');
    expect(row?.health).toBe('failed');
    expect(row?.lastError).toBe('timeout');
    await store.remove('org-1', 'harnesys.test-addon');
    expect(await store.find('org-1', 'harnesys.test-addon')).toBeNull();
  });

  test('rejects health outside the CHECK constraint', async () => {
    const { db } = openDb();
    await expect(
      new OrgAddonStore(db).upsert(orgAddonRow({ health: 'deleted' })),
    ).rejects.toThrow();
  });

  test('keeps equal addon ids apart across organizations', async () => {
    const { db } = openDb();
    const store = new OrgAddonStore(db);
    await store.upsert(orgAddonRow());
    await store.upsert(orgAddonRow({ orgId: 'org-2', version: '2.0.0' }));
    expect((await store.find('org-1', 'harnesys.test-addon'))?.version).toBe('1.0.0');
    expect((await store.find('org-2', 'harnesys.test-addon'))?.version).toBe('2.0.0');
  });
});

describe('AddonBindingStore', () => {
  test('add, accountsFor, byAccount and setBindings reconcile', async () => {
    const { db } = openDb();
    const store = new AddonBindingStore(db);
    await store.add({
      orgId: 'org-1',
      addonId: 'a',
      connectionId: 'cal',
      accountId: 'acc-1',
      createdAt: '2026-11-10T00:00:00.000Z',
    });
    await store.add({
      orgId: 'org-1',
      addonId: 'a',
      connectionId: 'cal',
      accountId: 'acc-2',
      createdAt: '2026-11-10T00:00:00.000Z',
    });
    await store.add({
      orgId: 'org-1',
      addonId: 'a',
      connectionId: 'mail',
      accountId: 'acc-1',
      createdAt: '2026-11-10T00:00:00.000Z',
    });
    expect((await store.accountsFor('org-1', 'a', 'cal')).length).toBe(2);
    expect((await store.byAccount('org-1', 'acc-1')).length).toBe(2);
    await store.setBindings('org-1', 'a', 'cal', ['acc-2']);
    expect((await store.accountsFor('org-1', 'a', 'cal')).map((row) => row.accountId)).toEqual([
      'acc-2',
    ]);
    expect((await store.byAccount('org-1', 'acc-1')).length).toBe(1);
    await store.removeAddon('org-1', 'a');
    expect((await store.list('org-1')).length).toBe(0);
  });
});

describe('AddonTriggerInstanceStore', () => {
  test('create scopes instance id by org, update and removeAddon work', async () => {
    const { db } = openDb();
    const store = new AddonTriggerInstanceStore(db);
    const created = await store.create({
      id: 'inst-1',
      orgId: 'org-1',
      addonId: 'a',
      triggerId: 'trg',
      label: 'L',
      configJson: '{}',
      instructions: '',
      targetJson: '{}',
      enabled: true,
      once: false,
      archivedAt: null,
      archivedFromEnabled: true,
      createdByUserId: null,
      createdAt: '2026-11-10T00:00:00.000Z',
      updatedAt: '2026-11-10T00:00:00.000Z',
    });
    expect(created.id).toBe(triggerInstanceKey('org-1', 'inst-1'));
    expect((await store.find('org-1', created.id))?.label).toBe('L');
    expect((await store.find('org-1', 'inst-1'))?.id).toBe(created.id);
    await store.update('org-1', 'inst-1', { label: 'L2', enabled: false });
    const updated = await store.find('org-1', created.id);
    expect(updated?.label).toBe('L2');
    expect(updated?.enabled).toBe(false);
    expect(updated?.createdAt).toBe('2026-11-10T00:00:00.000Z');
    await store.remove('org-1', 'inst-1');
    expect(await store.find('org-1', created.id)).toBeNull();
    await store.create(created);
    await store.removeAddon('org-1', 'a');
    expect((await store.list('org-1')).length).toBe(0);
  });

  test('claimOnce archives a one-shot row once and filters it from the live list', async () => {
    const { db } = openDb();
    const store = new AddonTriggerInstanceStore(db);
    await store.create({
      id: 'inst-once',
      orgId: 'org-1',
      addonId: 'a',
      triggerId: 'trg',
      label: 'Once',
      configJson: '{}',
      instructions: '',
      targetJson: '{}',
      enabled: true,
      once: true,
      archivedAt: null,
      archivedFromEnabled: true,
      createdByUserId: null,
      createdAt: '2026-11-10T00:00:00.000Z',
      updatedAt: '2026-11-10T00:00:00.000Z',
    });
    expect(await store.claimOnce('org-1', 'inst-once', '2026-11-11T00:00:00.000Z')).toBe(true);
    expect(await store.claimOnce('org-1', 'inst-once', '2026-11-12T00:00:00.000Z')).toBe(false);
    expect(await store.list('org-1')).toHaveLength(0);
    const archived = await store.list('org-1', undefined, { archived: true });
    expect(archived).toHaveLength(1);
    expect(archived[0]?.enabled).toBe(false);
    expect(archived[0]?.archivedAt).toBe('2026-11-11T00:00:00.000Z');
  });

  test('script runs accept the canonical key and the bare id', async () => {
    const { db } = openDb();
    const runs = new TriggerScriptRunStore(db);
    await runs.record({
      orgId: 'org-1',
      instanceId: 'inst-1',
      addonId: 'harnesys.webhook',
      stage: 'pre',
      runId: null,
      status: 'ok',
      exitCode: 0,
      durationMs: 5,
      cwd: '/tmp',
      gateVerdict: 'not-applied',
      summary: 'ok',
      stdout: '',
      stderr: '',
      createdAt: '2026-12-02T00:00:00.000Z',
    });
    const bare = await runs.list('org-1', 'inst-1', 10);
    const canonical = await runs.list('org-1', 'org-1/inst-1', 10);
    expect(bare.map((row) => row.instanceId)).toEqual(['org-1/inst-1']);
    expect(canonical.map((row) => row.instanceId)).toEqual(['org-1/inst-1']);
  });

  test('recordFire deduplicates on (instance, runKey) and cleanupFires removes by TTL', async () => {
    const { db } = openDb();
    const store = new AddonTriggerInstanceStore(db);
    expect(await store.recordFire('org-1/inst-1', 'run-1', 1000)).toBe(true);
    expect(await store.recordFire('org-1/inst-1', 'run-1', 2000)).toBe(false);
    expect(await store.recordFire('org-1/inst-1', 'run-2', 2000)).toBe(true);
    await store.cleanupFires('org-1', 1500);
    expect((await store.listFires('org-1', 'org-1/inst-1')).map((fire) => fire.runKey)).toEqual([
      'run-2',
    ]);
  });

  test('completeFire is conditional: the first completion wins', async () => {
    const { db } = openDb();
    const store = new AddonTriggerInstanceStore(db);
    expect(await store.recordFire('org-1/inst-1', 'run-1', 1000)).toBe(true);
    await store.completeFire({
      orgId: 'org-1',
      instanceId: 'org-1/inst-1',
      runKey: 'run-1',
      outcome: 'fired',
      runId: 'run-7',
    });
    await store.completeFire({
      orgId: 'org-1',
      instanceId: 'org-1/inst-1',
      runKey: 'run-1',
      outcome: 'suppressed',
      reason: 'late',
    });
    expect((await store.listFires('org-1', 'org-1/inst-1'))[0]?.outcome).toBe('fired');
  });
});

describe('AddonJobStateStore', () => {
  test('upsert, recordRun and setEnabled round-trip epoch-ms integers', async () => {
    const { db } = openDb();
    const store = new AddonJobStateStore(db);
    await store.upsert({
      orgId: 'org-1',
      addonId: 'a',
      jobId: 'job-1',
      nextRunAt: 5000,
      lastRunAt: null,
      lastStatus: null,
      enabled: true,
    });
    await store.recordRun('org-1', 'a', 'job-1', 9000, 'ok');
    const row = await store.find('org-1', 'a', 'job-1');
    expect(row?.nextRunAt).toBeNull();
    expect(row?.lastRunAt).toBe(9000);
    expect(row?.lastStatus).toBe('ok');
    await store.setEnabled('org-1', 'a', 'job-1', false);
    expect((await store.find('org-1', 'a', 'job-1'))?.enabled).toBe(false);
    await store.removeAddon('org-1', 'a');
    expect((await store.list('org-1')).length).toBe(0);
  });

  test('a stale upsert cannot resurrect run fields or enabled', async () => {
    const { db } = openDb();
    const store = new AddonJobStateStore(db);
    const stale = {
      orgId: 'org-1',
      addonId: 'a',
      jobId: 'job-1',
      nextRunAt: 5000,
      lastRunAt: null,
      lastStatus: null,
      enabled: true,
    };
    await store.upsert(stale);
    await store.recordRun('org-1', 'a', 'job-1', 9000, 'ok');
    await store.setEnabled('org-1', 'a', 'job-1', false);
    await store.upsert(stale);
    const row = await store.find('org-1', 'a', 'job-1');
    expect(row?.lastRunAt).toBe(9000);
    expect(row?.lastStatus).toBe('ok');
    expect(row?.enabled).toBe(false);
    expect(row?.nextRunAt).toBe(5000);
  });
});
