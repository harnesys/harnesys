import { describe, expect, test } from 'bun:test';
import {
  ManualClock,
  nullLogger,
} from '../../../application/workflows/runs/workflow-runtime.fakes.ts';
import type {
  HostEventHandler,
  HostEventSubscription,
} from '../../../domain/events/event-bus.port.ts';
import { EventBusPort } from '../../../domain/events/event-bus.port.ts';
import { EventBusWorkflowWaitAdapter } from './event-bus-workflow-wait.adapter.ts';

class FakeBus extends EventBusPort {
  handlers: Array<{ patterns: readonly string[]; handler: HostEventHandler }> = [];

  override publish(): void {}

  override subscribe(
    _orgId: string,
    patterns: readonly string[],
    handler: HostEventHandler,
  ): HostEventSubscription {
    this.handlers.push({ patterns, handler });
    return {
      close: () => {
        this.handlers = this.handlers.filter((entry) => entry.handler !== handler);
      },
    };
  }

  emit(name: string, payload: unknown): void {
    for (const entry of [...this.handlers]) {
      if (entry.patterns.includes(name) || entry.patterns.includes('*')) {
        entry.handler({
          name,
          version: 1,
          orgId: 'org-1',
          occurredAt: '2026-01-01T00:00:00.000Z',
          payload,
        });
      }
    }
  }
}

describe('EventBusWorkflowWaitAdapter', () => {
  test('matches filtered events and times out by durable start time', async () => {
    const clock = new ManualClock();
    const bus = new FakeBus();
    const adapter = new EventBusWorkflowWaitAdapter(bus, clock, nullLogger());
    await adapter.start({
      orgId: 'org-1',
      runId: 'run-1',
      stepPathKey: 'root/wait:signal',
      eventName: 'platform:test:done',
      filter: { ok: true },
      timeoutMs: 10_000,
      startedAt: new Date(clock.nowMs()).toISOString(),
    });
    expect(
      await adapter.poll({ orgId: 'org-1', runId: 'run-1', stepPathKey: 'root/wait:signal' }),
    ).toEqual({
      status: 'pending',
    });
    bus.emit('platform:test:done', { ok: false });
    expect(
      await adapter.poll({ orgId: 'org-1', runId: 'run-1', stepPathKey: 'root/wait:signal' }),
    ).toEqual({
      status: 'pending',
    });
    bus.emit('platform:test:done', { ok: true, value: 7 });
    expect(
      await adapter.poll({ orgId: 'org-1', runId: 'run-1', stepPathKey: 'root/wait:signal' }),
    ).toEqual({
      status: 'matched',
      payload: { ok: true, value: 7 },
    });

    await adapter.start({
      orgId: 'org-1',
      runId: 'run-1',
      stepPathKey: 'root/wait:timeout',
      eventName: 'platform:test:done',
      timeoutMs: 1_000,
      startedAt: new Date(clock.nowMs()).toISOString(),
    });
    expect(bus.handlers).toHaveLength(1);
    clock.advance(1_000);
    expect(
      await adapter.poll({ orgId: 'org-1', runId: 'run-1', stepPathKey: 'root/wait:timeout' }),
    ).toEqual({
      status: 'timeout',
    });
    await adapter.cancel({ orgId: 'org-1', runId: 'run-1', stepPathKey: 'root/wait:timeout' });
    expect(bus.handlers).toHaveLength(0);
  });
});
