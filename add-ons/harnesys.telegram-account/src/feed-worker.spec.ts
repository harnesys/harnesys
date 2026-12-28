import { afterEach, describe, expect, test } from 'bun:test';
import type { AddonContext } from '@harnesys/sdk';
import { feedWorker, syncSourcesOnce } from './feed-worker.ts';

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

function makeHarness(
  orgId: string,
  configGet?: () => Promise<Record<string, unknown>>,
): WorkerHarness {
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
    config: {
      get: configGet ?? (async () => ({ channels: '' })),
    },
    log: {
      debug: async () => undefined,
      info: async () => undefined,
      warn: async () => undefined,
      error: async () => undefined,
    },
    db: {
      all: async () => [],
      get: async () => null,
      run: async () => ({ changes: 0, lastInsertRowid: 0 }),
      exec: async () => undefined,
      batch: async () => [],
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

const workerParams = (ctx: AddonContext) => ({ workerId: 'feed-poller', _meta: ctx.meta });

afterEach(async () => {
  while (activeContexts.length > 0) {
    const ctx = activeContexts.pop();
    if (ctx) {
      await feedWorker.stop(workerParams(ctx), ctx);
    }
  }
});

describe('telegram-account feedWorker multi-org isolation', () => {
  test('runs Org A and Org B concurrently and stopping Org A leaves Org B running', async () => {
    const orgA = makeHarness('org-a');
    const orgB = makeHarness('org-b');
    activeContexts.push(orgA.ctx, orgB.ctx);

    await feedWorker.start(workerParams(orgA.ctx), orgA.ctx);
    await feedWorker.start(workerParams(orgB.ctx), orgB.ctx);
    await orgA.waitForLeaseCall(1);
    await orgB.waitForLeaseCall(1);

    expect(orgA.reports.map((r) => r.state)).toEqual(['running']);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);

    // Stop Org A only.
    await feedWorker.stop(workerParams(orgA.ctx), orgA.ctx);
    orgA.releaseLeaseGate();
    expect(orgA.releases).toEqual(['feed-poller']);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running', 'stopped']);

    // Org B is still active and ignores duplicate start calls.
    await feedWorker.start(workerParams(orgB.ctx), orgB.ctx);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);
    expect(orgB.releases).toEqual([]);

    // Org A can restart cleanly while Org B stays running.
    await feedWorker.start(workerParams(orgA.ctx), orgA.ctx);
    await orgA.waitForLeaseCall(2);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running', 'stopped', 'running']);

    await feedWorker.stop(workerParams(orgA.ctx), orgA.ctx);
    await feedWorker.stop(workerParams(orgB.ctx), orgB.ctx);
    orgA.releaseLeaseGate();
    orgB.releaseLeaseGate();
    activeContexts.length = 0;

    expect(orgB.releases).toEqual(['feed-poller']);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running', 'stopped']);
  });

  test('syncSourcesOnce coalesces per orgId without blocking or sharing across orgs', async () => {
    const gateA = deferred<Record<string, unknown>>();
    let callsA = 0;
    let callsB = 0;

    const orgA = makeHarness('org-sync-a', async () => {
      callsA += 1;
      return gateA.promise;
    });
    const orgB = makeHarness('org-sync-b', async () => {
      callsB += 1;
      return { channels: '' };
    });

    const firstA = syncSourcesOnce(orgA.ctx);
    const secondA = syncSourcesOnce(orgA.ctx);

    // Org B completes immediately even while Org A's single-flight is pending.
    await syncSourcesOnce(orgB.ctx);
    expect(callsA).toBe(1);
    expect(callsB).toBe(1);

    gateA.resolve({ channels: '' });
    await Promise.all([firstA, secondA]);
    expect(callsA).toBe(1);
  });
});
