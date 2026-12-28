import { describe, expect, test } from 'bun:test';
import { createKeyedSingleFlight, createSingleFlight } from './single-flight.ts';

describe('single flight', () => {
  test('coalesces concurrent calls into one run and resolves both callers', async () => {
    let runs = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const run = createSingleFlight(async (value: string) => {
      runs += 1;
      await gate;
      return value;
    });
    const first = run('first');
    const second = run('second');
    expect(runs).toBe(1);
    release();
    expect(await first).toBe('first');
    expect(await second).toBe('first');
    expect(runs).toBe(1);
  });

  test('starts a new run after the previous one settles, including a failure', async () => {
    let runs = 0;
    const run = createSingleFlight(async () => {
      runs += 1;
      if (runs === 1) {
        throw new Error('boom');
      }
      return runs;
    });
    await expect(run()).rejects.toThrow('boom');
    await expect(run()).resolves.toBe(2);
    expect(runs).toBe(2);
  });

  test('keyed single flight coalesces per key while allowing distinct keys concurrently', async () => {
    const runsByKey = new Map<string, number>();
    let releaseA: () => void = () => undefined;
    const gateA = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    const run = createKeyedSingleFlight(
      (key: string) => key,
      async (key: string) => {
        runsByKey.set(key, (runsByKey.get(key) ?? 0) + 1);
        if (key === 'org-a') {
          await gateA;
        }
        return `${key}:${runsByKey.get(key)}`;
      },
    );

    const a1 = run('org-a');
    const a2 = run('org-a');
    const b1 = await run('org-b');
    expect(b1).toBe('org-b:1');
    expect(runsByKey.get('org-a')).toBe(1);

    releaseA();
    expect(await a1).toBe('org-a:1');
    expect(await a2).toBe('org-a:1');
    expect(await run('org-a')).toBe('org-a:2');
  });
});
