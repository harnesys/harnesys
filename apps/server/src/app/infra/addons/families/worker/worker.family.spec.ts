import { afterEach, describe, expect, test } from 'bun:test';
import { NullLogger } from '../../../../application/addons/addons.fakes.ts';
import type { OwnerKey } from '../../../../domain/addons/owner.ts';
import { FakeAddonCallPort } from '../testing/fakes.ts';
import {
  WORKER_MAX_RESTART_ATTEMPTS,
  WORKER_RESTART_INITIAL_MS,
  WORKER_RESTART_MAX_MS,
  WorkerDescriptorStore,
  WorkerReportService,
  workerRestartDelayMs,
} from './worker.family.ts';

const OWNER_A: OwnerKey = { orgId: 'org-1', addonId: 'acme.worker', version: '1.2.3' };
const OWNER_B: OwnerKey = { orgId: 'org-2', addonId: 'acme.worker', version: '1.2.3' };

describe('WorkerReportService', () => {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;

  afterEach(() => {
    Reflect.set(globalThis, 'setTimeout', originalSetTimeout);
    Reflect.set(globalThis, 'clearTimeout', originalClearTimeout);
  });

  function installFakeTimers() {
    let nextId = 1;
    const scheduled = new Map<number, { fn: () => void; ms: number }>();
    const cleared: number[] = [];
    Reflect.set(globalThis, 'setTimeout', (fn: () => void, ms?: number) => {
      const id = nextId++;
      scheduled.set(id, { fn, ms: ms ?? 0 });
      return id;
    });
    Reflect.set(globalThis, 'clearTimeout', (id?: number) => {
      if (id !== undefined && scheduled.delete(id)) {
        cleared.push(id);
      }
    });
    return { scheduled, cleared };
  }

  test('disposeOwner cancels timers matching orgId/addonId prefix regardless of @version', async () => {
    const timers = installFakeTimers();
    const store = new WorkerDescriptorStore();
    const calls = new FakeAddonCallPort();
    const service = new WorkerReportService(store, calls, new NullLogger());

    store.add(OWNER_A, { id: 'poller', title: 'Poller', autostart: true, restart: 'on-failure' });
    store.add(OWNER_B, { id: 'poller', title: 'Poller', autostart: true, restart: 'on-failure' });

    await service.report({
      orgId: OWNER_A.orgId,
      addonId: OWNER_A.addonId,
      workerId: 'poller',
      state: 'failed',
    });
    await service.report({
      orgId: OWNER_B.orgId,
      addonId: OWNER_B.addonId,
      workerId: 'poller',
      state: 'failed',
    });
    expect(timers.scheduled.size).toBe(2);

    service.disposeOwner(OWNER_A);
    expect(timers.scheduled.size).toBe(1);
    expect(timers.cleared).toHaveLength(1);

    service.onModuleDestroy();
    expect(timers.scheduled.size).toBe(0);
  });

  test('applies bounded exponential backoff and stops after max restart attempts', async () => {
    expect(workerRestartDelayMs(1)).toBe(WORKER_RESTART_INITIAL_MS);
    expect(workerRestartDelayMs(2)).toBe(WORKER_RESTART_INITIAL_MS * 2);
    expect(workerRestartDelayMs(3)).toBe(WORKER_RESTART_INITIAL_MS * 4);
    expect(workerRestartDelayMs(4)).toBe(WORKER_RESTART_INITIAL_MS * 8);
    expect(workerRestartDelayMs(5)).toBe(WORKER_RESTART_MAX_MS);
    expect(workerRestartDelayMs(10)).toBe(WORKER_RESTART_MAX_MS);

    const timers = installFakeTimers();
    const store = new WorkerDescriptorStore();
    const calls = new FakeAddonCallPort();
    const service = new WorkerReportService(store, calls, new NullLogger());
    store.add(OWNER_A, { id: 'poller', title: 'Poller', autostart: true, restart: 'on-failure' });

    const observedDelays: number[] = [];
    for (let i = 0; i < WORKER_MAX_RESTART_ATTEMPTS + 2; i += 1) {
      await service.report({
        orgId: OWNER_A.orgId,
        addonId: OWNER_A.addonId,
        workerId: 'poller',
        state: 'failed',
      });
      const entry = [...timers.scheduled.entries()][0];
      if (entry !== undefined) {
        observedDelays.push(entry[1].ms);
        timers.scheduled.delete(entry[0]);
        entry[1].fn();
      }
    }

    expect(observedDelays).toEqual([5_000, 10_000, 20_000, 40_000, 60_000]);
    expect(calls.calls.filter((call) => call.method === 'worker.start')).toHaveLength(
      WORKER_MAX_RESTART_ATTEMPTS,
    );

    // Reporting running resets the failure streak.
    await service.report({
      orgId: OWNER_A.orgId,
      addonId: OWNER_A.addonId,
      workerId: 'poller',
      state: 'running',
    });
    await service.report({
      orgId: OWNER_A.orgId,
      addonId: OWNER_A.addonId,
      workerId: 'poller',
      state: 'failed',
    });
    expect(timers.scheduled.size).toBe(1);
    expect([...timers.scheduled.values()][0]?.ms).toBe(WORKER_RESTART_INITIAL_MS);

    service.onModuleDestroy();
    expect(timers.scheduled.size).toBe(0);

    // No new timers are scheduled after module destroy.
    await service.report({
      orgId: OWNER_A.orgId,
      addonId: OWNER_A.addonId,
      workerId: 'poller',
      state: 'failed',
    });
    expect(timers.scheduled.size).toBe(0);
  });
});
