import { afterEach, describe, expect, test } from 'bun:test';
import type { AddonContext } from '@harnesys/sdk';
import { gmailPoller } from './gmail-poller.ts';
import { pollAccount } from './gmail-sync.ts';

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
      get: async () => ({ poll_sec: 60, poll_disabled: false }),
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

const workerParams = (ctx: AddonContext) => ({ workerId: 'gmail-mail-poller', _meta: ctx.meta });

afterEach(async () => {
  while (activeContexts.length > 0) {
    const ctx = activeContexts.pop();
    if (ctx) {
      await gmailPoller.stop(workerParams(ctx), ctx);
    }
  }
});

describe('gmailPoller multi-org isolation', () => {
  test('runs Org A and Org B concurrently and stopping Org A leaves Org B running', async () => {
    const orgA = makeHarness('org-a');
    const orgB = makeHarness('org-b');
    activeContexts.push(orgA.ctx, orgB.ctx);

    await gmailPoller.start(workerParams(orgA.ctx), orgA.ctx);
    await gmailPoller.start(workerParams(orgB.ctx), orgB.ctx);
    await orgA.waitForLeaseCall(1);
    await orgB.waitForLeaseCall(1);

    expect(orgA.reports.map((r) => r.state)).toEqual(['running']);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);

    // Repeat start on Org B is a no-op.
    await gmailPoller.start(workerParams(orgB.ctx), orgB.ctx);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);

    // Stop Org A only.
    await gmailPoller.stop(workerParams(orgA.ctx), orgA.ctx);
    orgA.releaseLeaseGate();
    expect(orgA.releases).toEqual(['gmail-mail-poller']);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running', 'stopped']);

    // Org B continues running and advances to a second lease iteration once released.
    orgB.releaseLeaseGate();
    await orgB.waitForLeaseCall(2);
    expect(orgB.releases).toEqual([]);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running']);

    // Org A can restart cleanly while Org B is still active.
    await gmailPoller.start(workerParams(orgA.ctx), orgA.ctx);
    await orgA.waitForLeaseCall(2);
    expect(orgA.reports.map((r) => r.state)).toEqual(['running', 'stopped', 'running']);

    await gmailPoller.stop(workerParams(orgA.ctx), orgA.ctx);
    await gmailPoller.stop(workerParams(orgB.ctx), orgB.ctx);
    orgA.releaseLeaseGate();
    orgB.releaseLeaseGate();
    activeContexts.length = 0;

    expect(orgB.releases).toEqual(['gmail-mail-poller']);
    expect(orgB.reports.map((r) => r.state)).toEqual(['running', 'stopped']);
  });
});

describe('gmail poller access filters', () => {
  test('skips a blocked account before touching Gmail or the watermark', async () => {
    let fetched = 0;
    let readDb = 0;
    const partial: Partial<AddonContext> = {
      config: {
        get: async (keys?: string[]) => {
          expect(keys).toEqual([
            'blocked_accounts',
            'blocked_labels',
            'blocked_senders',
            'blocked_terms',
          ]);
          return { blocked_accounts: 'acct-1' };
        },
      },
      http: {
        fetch: async () => {
          fetched += 1;
          throw new Error('unexpected Gmail request');
        },
      },
      db: {
        get: async () => {
          readDb += 1;
          return null;
        },
        all: async () => [],
        run: async () => ({ changes: 0, lastInsertRowid: 0 }),
        exec: async () => undefined,
        batch: async () => [],
      },
      log: {
        debug: async () => undefined,
        info: async () => undefined,
        warn: async () => undefined,
        error: async () => undefined,
      },
    };
    await pollAccount(partial as AddonContext, 'acct-1', [
      { instanceId: 'i1', config: {}, startedAt: new Date(0).toISOString() },
    ]);
    expect(fetched).toBe(0);
    expect(readDb).toBe(0);
  });
});
