import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AddonContext, RouteRequest } from '@harnesys/sdk';
import { createFakeDb } from '@harnesys/sdk/testing';
import { type HookConfig, parseHookConfig } from './config.ts';
import { executeDelivery } from './hook-route.ts';
import type { WebhookRecord } from './store.ts';

function applyMigrations(db: ReturnType<typeof createFakeDb>): void {
  const dir = join(import.meta.dir, '..', 'migrations');
  for (const file of ['0001_init.sql', '0002_instance_label.sql', '0003_webhooks_v2.sql']) {
    db.exec(readFileSync(join(dir, file), 'utf8'));
  }
}

function makeHarness(fireImpl: () => Promise<{ outcome: 'fired' | 'failed'; runId?: string }>) {
  const db = createFakeDb();
  applyMigrations(db);
  let fireCalls = 0;

  const ctx = {
    db: {
      exec: async (sql: string) => db.exec(sql),
      all: async (sql: string, params?: unknown[]) => db.all(sql, params as never),
      get: async (sql: string, params?: unknown[]) => db.get(sql, params as never),
      run: async (sql: string, params?: unknown[]) => db.run(sql, params as never),
      batch: async (stmts: Array<{ sql: string; params?: unknown[] }>) => db.batch(stmts as never),
    },
    triggers: {
      fire: async () => {
        fireCalls += 1;
        return await fireImpl();
      },
    },
    secrets: {
      get: async () => null,
    },
  } as never;

  return {
    ctx: ctx as AddonContext,
    db,
    getFireCalls: () => fireCalls,
  };
}

function makeWebhook(overrides: Partial<HookConfig> = {}): WebhookRecord {
  return {
    instanceId: 'inst-1',
    token: 'tok-1',
    name: 'Test Hook',
    config: parseHookConfig({
      honorIdempotencyKey: true,
      dedupeWindowSec: 60,
      throttleSec: 0,
      ...overrides,
    }),
    status: 'active',
    lastFiredAt: null,
    fires: 0,
    lastError: '',
  };
}

function makeRequest(overrides: Partial<RouteRequest> = {}): RouteRequest {
  return {
    method: 'POST',
    path: 'hook/tok-1',
    query: {},
    headers: { 'idempotency-key': 'idem-123' },
    body: { event: 'deploy' },
    rawBody: '{"event":"deploy"}',
    ...overrides,
  };
}

describe('harnesys.webhook atomic dedupe', () => {
  test('concurrent identical deliveries with same Idempotency-Key fire trigger exactly once', async () => {
    let releaseFire = (): void => {};
    const fireGate = new Promise<void>((resolve) => {
      releaseFire = resolve;
    });
    const h = makeHarness(async () => {
      await fireGate;
      return { outcome: 'fired', runId: 'run-1' };
    });

    const webhook = makeWebhook();
    h.db.run(
      "insert into webhooks (instance_id, label, config, status, updated_at) values (?, ?, ?, 'active', ?)",
      [webhook.instanceId, webhook.name, '{}', new Date().toISOString()],
    );
    const req = makeRequest();

    const p1 = executeDelivery(h.ctx, webhook, req, 'hook');
    const p2 = executeDelivery(h.ctx, webhook, req, 'hook');
    const p3 = executeDelivery(h.ctx, webhook, req, 'hook');

    // Allow all three concurrent callers to hit claimDedupe before fire finishes.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.getFireCalls()).toBe(1);

    releaseFire();
    const results = await Promise.all([p1, p2, p3]);
    expect(h.getFireCalls()).toBe(1);

    const fired = results.filter((r) => r.outcome === 'fired');
    const deduped = results.filter((r) => r.outcome === 'deduped');
    expect(fired).toHaveLength(1);
    expect(deduped).toHaveLength(2);
    expect(deduped.every((r) => r.status === 200)).toBe(true);

    // A later retry sees the finalized 'fired' outcome and does not re-fire.
    const later = await executeDelivery(h.ctx, webhook, req, 'hook');
    expect(later.outcome).toBe('deduped');
    expect(later.body).toEqual({ status: 'fired' });
    expect(h.getFireCalls()).toBe(1);
    h.db.close();
  });

  test('concurrent throttled deliveries only fire once and throttle concurrent callers with 429', async () => {
    let releaseFire = (): void => {};
    const fireGate = new Promise<void>((resolve) => {
      releaseFire = resolve;
    });
    const h = makeHarness(async () => {
      await fireGate;
      return { outcome: 'fired', runId: 'run-2' };
    });

    const webhook = makeWebhook({
      honorIdempotencyKey: false,
      dedupeWindowSec: 0,
      throttleSec: 30,
    });
    h.db.run(
      "insert into webhooks (instance_id, label, config, status, updated_at) values (?, ?, ?, 'active', ?)",
      [webhook.instanceId, webhook.name, '{}', new Date().toISOString()],
    );

    const p1 = executeDelivery(
      h.ctx,
      webhook,
      makeRequest({ headers: {}, rawBody: '{"n":1}', body: { n: 1 } }),
      'hook',
    );
    const p2 = executeDelivery(
      h.ctx,
      webhook,
      makeRequest({ headers: {}, rawBody: '{"n":2}', body: { n: 2 } }),
      'hook',
    );

    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.getFireCalls()).toBe(1);
    releaseFire();

    const results = await Promise.all([p1, p2]);
    expect(results.filter((r) => r.outcome === 'fired')).toHaveLength(1);
    expect(results.filter((r) => r.outcome === 'throttled' && r.status === 429)).toHaveLength(1);
    h.db.close();
  });

  test('rolls back earlier idemKey claim when a subsequent throttle key rejects', async () => {
    const h = makeHarness(async () => ({ outcome: 'fired', runId: 'run-3' }));
    const webhook = makeWebhook({
      honorIdempotencyKey: true,
      dedupeWindowSec: 0,
      throttleSec: 60,
    });
    h.db.run(
      "insert into webhooks (instance_id, label, config, status, updated_at) values (?, ?, ?, 'active', ?)",
      [webhook.instanceId, webhook.name, '{}', new Date().toISOString()],
    );

    const first = await executeDelivery(
      h.ctx,
      webhook,
      makeRequest({ headers: { 'idempotency-key': 'k1' } }),
      'hook',
    );
    expect(first.outcome).toBe('fired');

    const throttled = await executeDelivery(
      h.ctx,
      webhook,
      makeRequest({ headers: { 'idempotency-key': 'k2' } }),
      'hook',
    );
    expect(throttled.outcome).toBe('throttled');

    // k2 must not remain stuck in dedup table after throttle rejection.
    const row = h.db.get('select key from dedup where key = ?', ['idem:inst-1:k2']);
    expect(row).toBeNull();
    h.db.close();
  });
});
