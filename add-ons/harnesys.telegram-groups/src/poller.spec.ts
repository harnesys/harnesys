import { afterEach, describe, expect, test } from 'bun:test';
import type { AddonContext } from '@harnesys/sdk';
import { poller } from './poller.ts';

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface WorkerHarness {
  ctx: AddonContext;
  reports: Array<{ workerId: string; state: string; code?: string }>;
  releases: string[];
  waitForLeaseCall(count: number): Promise<void>;
  releaseLeaseGate(): void;
}

function makeHarness(orgId: string): WorkerHarness {
  const reports: Array<{ workerId: string; state: string; code?: string }> = [];
  const releases: string[] = [];
  let leaseCalls = 0;
  let leaseGate: Deferred<void> | null = deferred<void>();
  const leaseWaiters: Array<{ target: number; resolve: () => void }> = [];

  function notifyLeaseWaiters(): void {
    for (let i = leaseWaiters.length - 1; i >= 0; i -= 1) {
      const waiter = leaseWaiters[i];
      if (waiter && leaseCalls >= waiter.target) {
        leaseWaiters.splice(i, 1);
        waiter.resolve();
      }
    }
  }

  const partial: Partial<AddonContext> = {
    meta: {
      orgId,
      correlationId: `corr-${orgId}`,
      deadline: null,
      principal: { type: 'system' as const },
      locale: 'en',
    },
    signal: new AbortController().signal,
    workers: {
      report: async (workerId: string, state: string, code?: string) => {
        reports.push({ workerId, state, code });
      },
      lease: async () => {
        leaseCalls += 1;
        notifyLeaseWaiters();
        if (leaseGate !== null) {
          await leaseGate.promise;
        }
        return { held: true, epoch: leaseCalls, expiresAt: null };
      },
      release: async (workerId: string) => {
        releases.push(workerId);
      },
    },
    db: {
      all: async () => [],
      get: async (sql: string) => {
        if (sql.includes('bot_state')) {
          return { value: '0' };
        }
        return null;
      },
      run: async () => ({ changes: 0, lastInsertRowid: 0 }),
      exec: async () => undefined,
      batch: async () => [],
    },
    http: {
      fetch: async (params: { url: string }) => {
        if (params.url.endsWith('/getMe')) {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({
              ok: true,
              result: { id: 202, username: `groups_bot_${orgId}` },
            }),
          };
        }
        if (params.url.endsWith('/getUpdates')) {
          return {
            status: 200,
            headers: {},
            body: JSON.stringify({ ok: true, result: [] }),
          };
        }
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({ ok: true, result: true }),
        };
      },
    },
    log: {
      debug: async () => undefined,
      info: async () => undefined,
      warn: async () => undefined,
      error: async () => undefined,
    },
  };
  const ctx = partial as AddonContext;

  return {
    ctx,
    reports,
    releases,
    waitForLeaseCall(target: number): Promise<void> {
      if (leaseCalls >= target) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        leaseWaiters.push({ target, resolve });
      });
    },
    releaseLeaseGate(): void {
      const current = leaseGate;
      leaseGate = deferred<void>();
      current?.resolve();
    },
  };
}

const activeContexts: AddonContext[] = [];

const workerParams = (ctx: AddonContext) => ({ workerId: 'poller', _meta: ctx.meta });

afterEach(async () => {
  while (activeContexts.length > 0) {
    const ctx = activeContexts.pop();
    if (ctx) {
      await poller.stop(workerParams(ctx), ctx);
    }
  }
});

describe('telegram-groups poller multi-org isolation', () => {
  test('runs Org A and Org B concurrently and stopping Org A leaves Org B running', async () => {
    const orgA = makeHarness('org-a');
    const orgB = makeHarness('org-b');
    activeContexts.push(orgA.ctx, orgB.ctx);

    await poller.start(workerParams(orgA.ctx), orgA.ctx);
    await poller.start(workerParams(orgB.ctx), orgB.ctx);
    await orgA.waitForLeaseCall(1);
    await orgB.waitForLeaseCall(1);

    expect(orgA.reports.map((r) => r.state)).toEqual(['running']);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);

    // Stop Org A only.
    await poller.stop(workerParams(orgA.ctx), orgA.ctx);
    orgA.releaseLeaseGate();
    expect(orgA.releases).toEqual(['poller']);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running', 'stopped']);

    // Org B continues polling independently.
    orgB.releaseLeaseGate();
    await orgB.waitForLeaseCall(2);
    expect(orgB.releases).toEqual([]);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);

    // Org A restarts cleanly while Org B remains running.
    await poller.start(workerParams(orgA.ctx), orgA.ctx);
    await orgA.waitForLeaseCall(2);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running', 'stopped', 'running']);

    await poller.stop(workerParams(orgA.ctx), orgA.ctx);
    await poller.stop(workerParams(orgB.ctx), orgB.ctx);
    orgA.releaseLeaseGate();
    orgB.releaseLeaseGate();
    activeContexts.length = 0;

    expect(orgB.releases).toEqual(['poller']);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running', 'stopped']);
  });
});
