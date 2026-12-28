import { afterEach, describe, expect, test } from 'bun:test';
import type { AddonContext } from '@harnesys/sdk';
import { repoEventsWorker } from './repo-events-worker.ts';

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
  leaseCalls: number;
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
      get: async () => null,
      run: async () => ({ changes: 0, lastInsertRowid: 0 }),
      exec: async () => undefined,
      batch: async () => [],
    },
    config: {
      get: async () => ({ poll_sec: 300 }),
    },
    log: {
      debug: async () => undefined,
      info: async () => undefined,
      warn: async () => undefined,
      error: async () => undefined,
    },
    accounts: {
      list: async () => [],
      report: async () => undefined,
      access: async () => ({ credentials: {} }),
    },
  };
  const ctx = partial as AddonContext;

  return {
    ctx,
    reports,
    releases,
    get leaseCalls() {
      return leaseCalls;
    },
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

const workerParams = (ctx: AddonContext) => ({ workerId: 'repo-poller', _meta: ctx.meta });

afterEach(async () => {
  while (activeContexts.length > 0) {
    const ctx = activeContexts.pop();
    if (ctx) {
      await repoEventsWorker.stop(workerParams(ctx), ctx);
    }
  }
});

describe('github repoEventsWorker multi-org isolation', () => {
  test('runs Org A and Org B concurrently and stopping Org A leaves Org B running', async () => {
    const orgA = makeHarness('org-a');
    const orgB = makeHarness('org-b');
    activeContexts.push(orgA.ctx, orgB.ctx);

    await repoEventsWorker.start(workerParams(orgA.ctx), orgA.ctx);
    await repoEventsWorker.start(workerParams(orgB.ctx), orgB.ctx);
    await orgA.waitForLeaseCall(1);
    await orgB.waitForLeaseCall(1);

    expect(orgA.reports.map((r) => r.state)).toEqual(['running']);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);

    // Repeat start on same org is a no-op.
    await repoEventsWorker.start(workerParams(orgA.ctx), orgA.ctx);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running']);

    // Stop Org A only.
    await repoEventsWorker.stop(workerParams(orgA.ctx), orgA.ctx);
    orgA.releaseLeaseGate();
    expect(orgA.releases).toEqual(['repo-poller']);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running', 'stopped']);

    // Org B is still active: another start is a no-op and it has not been stopped.
    await repoEventsWorker.start(workerParams(orgB.ctx), orgB.ctx);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);
    expect(orgB.releases).toEqual([]);

    // Org A can restart independently while Org B continues running.
    await repoEventsWorker.start(workerParams(orgA.ctx), orgA.ctx);
    await orgA.waitForLeaseCall(2);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running', 'stopped', 'running']);

    await repoEventsWorker.stop(workerParams(orgA.ctx), orgA.ctx);
    await repoEventsWorker.stop(workerParams(orgB.ctx), orgB.ctx);
    orgA.releaseLeaseGate();
    orgB.releaseLeaseGate();
    activeContexts.length = 0;

    expect(orgB.releases).toEqual(['repo-poller']);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running', 'stopped']);
  });
});
