import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import type { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type { WaitTickerGatePort } from '../../domain/thread/wait-ticker-gate.port.ts';
import { TickWaitTimersUseCase } from './tick-wait-timers.use-case.ts';

class NullLogger extends Logger {
  child(): Logger {
    return this;
  }
  info(): void {}
  debug(): void {}
  warn(): void {}
  error(): void {}
}

describe('TickWaitTimersUseCase', () => {
  test('skips overlapping tick() invocations while a previous tick is running', async () => {
    let release!: () => void;
    const gatePromise = new Promise<void>((resolve) => {
      release = resolve;
    });
    let tickCalls = 0;

    const orgs: OrgMachineStore = { list: () => [] } as never;
    const executor: LocalExecutorPort = {
      tickWaitTimers: async () => {
        tickCalls += 1;
        await gatePromise;
      },
      countWaitingTimers: async () => 1,
    } as never;
    const gate: WaitTickerGatePort = {
      active: () => ['org-1'],
      hold: () => {},
      release: () => {},
    } as never;

    const useCase = new TickWaitTimersUseCase(orgs, executor, gate, new NullLogger());

    const first = useCase.tick();
    await useCase.tick();
    expect(tickCalls).toBe(1);

    release();
    await first;

    await useCase.tick();
    expect(tickCalls).toBe(2);
  });
});
