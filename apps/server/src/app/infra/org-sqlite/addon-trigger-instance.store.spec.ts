import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { AddonTriggerInstanceStore } from './addon-trigger-instance.store.ts';
import { ensureAddonsPlatformSchema } from './org-sql-addons-platform.ts';

function openDb(): Database {
  const sqlite = new Database(':memory:');
  ensureAddonsPlatformSchema((sql) => sqlite.exec(sql));
  return sqlite;
}

describe('AddonTriggerInstanceStore fire journal', () => {
  test('completeFire writes outcome, reason and run_id on the recorded row', () => {
    const db = openDb();
    try {
      const store = new AddonTriggerInstanceStore(db);
      expect(store.recordFire('org-1/inst-1', 'run-1', 1000)).toBe(true);
      store.completeFire({
        orgId: 'org-1',
        instanceId: 'org-1/inst-1',
        runKey: 'run-1',
        outcome: 'fired',
        runId: 'run-7',
      });
      store.recordFire('org-1/inst-1', 'run-2', 2000);
      store.completeFire({
        orgId: 'org-1',
        instanceId: 'inst-1',
        runKey: 'run-2',
        outcome: 'suppressed',
        reason: 'limits',
      });
      const fires = store.listFires('org-1');
      expect(fires).toEqual([
        {
          instanceId: 'org-1/inst-1',
          runKey: 'run-2',
          outcome: 'suppressed',
          reason: 'limits',
          runId: null,
          firedAt: 2000,
        },
        {
          instanceId: 'org-1/inst-1',
          runKey: 'run-1',
          outcome: 'fired',
          reason: null,
          runId: 'run-7',
          firedAt: 1000,
        },
      ]);
    } finally {
      db.close();
    }
  });

  test('completeFire on a missing row changes nothing', () => {
    const db = openDb();
    try {
      const store = new AddonTriggerInstanceStore(db);
      store.completeFire({
        orgId: 'org-1',
        instanceId: 'org-1/inst-x',
        runKey: 'run-1',
        outcome: 'fired',
      });
      expect(store.listFires('org-1')).toEqual([]);
    } finally {
      db.close();
    }
  });

  test('listFires orders by fired_at desc, filters by instance and applies the limit', () => {
    const db = openDb();
    try {
      const store = new AddonTriggerInstanceStore(db);
      store.recordFire('org-1/inst-1', 'a', 1000);
      store.recordFire('org-1/inst-1', 'b', 2000);
      store.recordFire('org-1/inst-1', 'c', 3000);
      store.recordFire('org-1/inst-2', 'd', 2500);
      expect(store.listFires('org-1', 'org-1/inst-1').map((fire) => fire.runKey)).toEqual([
        'c',
        'b',
        'a',
      ]);
      expect(store.listFires('org-1', 'inst-1', 2).map((fire) => fire.runKey)).toEqual(['c', 'b']);
      expect(store.listFires('org-1', undefined, 2).map((fire) => fire.instanceId)).toEqual([
        'org-1/inst-1',
        'org-1/inst-2',
      ]);
    } finally {
      db.close();
    }
  });
});
