import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_STALL_MAX_RESTARTS,
  DEFAULT_STALL_WINDOW_MS,
  ModelPhaseWatchdog,
  ModelStalledError,
  StallRestartBudget,
  stallMaxRestartsOf,
  stallWindowMsOf,
} from './llm-stall-watchdog.ts';

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('model phase stall watchdog', () => {
  test('does not fire while the model phase has not started (quota/tool/approval waits)', async () => {
    const fires: string[] = [];
    const watchdog = new ModelPhaseWatchdog({
      windowMs: 15,
      onStall: (reason) => fires.push(reason),
    });
    await wait(40);
    expect(fires).toEqual([]);
    expect(watchdog.isActive).toBe(false);
  });

  test('fires stalled when the active model phase produces no activity', async () => {
    const fires: string[] = [];
    const watchdog = new ModelPhaseWatchdog({
      windowMs: 15,
      onStall: (reason) => fires.push(reason),
    });
    watchdog.start();
    await wait(45);
    expect(fires).toEqual(['stalled']);
    expect(watchdog.isActive).toBe(false);
  });

  test('fires lost_reply when output started and then the stream went silent', async () => {
    const fires: string[] = [];
    const watchdog = new ModelPhaseWatchdog({
      windowMs: 25,
      onStall: (reason) => fires.push(reason),
    });
    watchdog.start();
    watchdog.activity(true);
    await wait(10);
    watchdog.activity(true);
    expect(fires).toEqual([]);
    await wait(45);
    expect(fires).toEqual(['lost_reply']);
  });

  test('stop disarms without firing and abandon reports abandoned', async () => {
    const fires: string[] = [];
    const watchdog = new ModelPhaseWatchdog({
      windowMs: 15,
      onStall: (reason) => fires.push(reason),
    });
    watchdog.start();
    watchdog.stop();
    await wait(35);
    expect(fires).toEqual([]);
    watchdog.start();
    watchdog.abandon();
    expect(fires).toEqual(['abandoned']);
  });

  test('restart budget caps automatic restarts at 5 by default', () => {
    expect(DEFAULT_STALL_MAX_RESTARTS).toBe(5);
    expect(DEFAULT_STALL_WINDOW_MS).toBe(120_000);
    expect(stallWindowMsOf(undefined)).toBeUndefined();
    expect(stallWindowMsOf(50)).toBe(50);
    expect(stallMaxRestartsOf(undefined)).toBe(5);
    expect(stallMaxRestartsOf(0)).toBe(0);
    const budget = new StallRestartBudget(DEFAULT_STALL_MAX_RESTARTS);
    expect([budget.next(), budget.next(), budget.next(), budget.next(), budget.next()]).toEqual([
      0, 1, 2, 3, 4,
    ]);
    expect(budget.next()).toBeNull();
    expect(budget.remaining).toBe(0);
  });

  test('stall error carries code, reason and restart count', () => {
    const err = new ModelStalledError('lost_reply', 5, 30_000);
    expect(err.code).toBe('model_stalled');
    expect(err.reason).toBe('lost_reply');
    expect(err.restarts).toBe(5);
    expect(err.message).toContain('lost_reply');
  });
});
