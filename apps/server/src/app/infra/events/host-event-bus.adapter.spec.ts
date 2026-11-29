import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { HostEventEnvelope } from '../../domain/events/event-bus.port.ts';
import { InMemoryDynamicEventCatalog } from './dynamic-event-catalog.adapter.ts';
import { InProcessEventBus } from './host-event-bus.adapter.ts';

const ORG = 'org-1';

class RecordingLogger extends Logger {
  readonly warnings: Array<{ obj: object; msg: string }> = [];

  override child(): RecordingLogger {
    return this;
  }

  override info(): void {}

  override debug(): void {}

  override warn(obj: object, msg: string): void {
    this.warnings.push({ obj, msg });
  }

  override error(): void {}
}

function warned(logger: RecordingLogger, msg: string): boolean {
  return logger.warnings.some((entry) => entry.msg === msg);
}

describe('InProcessEventBus subscriber isolation', () => {
  test('a throwing subscriber does not break the publisher and other subscribers still run', () => {
    const logger = new RecordingLogger();
    const bus = new InProcessEventBus(logger);
    const seen: HostEventEnvelope[] = [];
    bus.subscribe(ORG, ['platform:dashboards:changed'], () => {
      throw new Error('boom');
    });
    bus.subscribe(ORG, ['platform:dashboards:changed'], (envelope) => {
      seen.push(envelope);
    });
    expect(() => {
      bus.publish(ORG, 'platform:dashboards:changed', { dashboardId: 'd1', reason: 'test' });
    }).not.toThrow();
    expect(seen).toHaveLength(1);
    expect(seen[0]?.payload).toEqual({ dashboardId: 'd1', reason: 'test' });
    expect(warned(logger, 'event subscriber failed')).toBe(true);
  });
});

describe('InProcessEventBus dynamic catalog', () => {
  test('dynamic names are accepted as objects and dropped again after removal', () => {
    const logger = new RecordingLogger();
    const catalog = new InMemoryDynamicEventCatalog();
    const bus = new InProcessEventBus(logger, catalog);
    const seen: HostEventEnvelope[] = [];
    bus.subscribe(ORG, ['acme.test.tick'], (envelope) => {
      seen.push(envelope);
    });
    catalog.add('acme.test.tick');
    bus.publish(ORG, 'acme.test.tick', { count: 1 });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.version).toBe(1);
    expect(seen[0]?.payload).toEqual({ count: 1 });
    catalog.remove('acme.test.tick');
    bus.publish(ORG, 'acme.test.tick', { count: 2 });
    expect(seen).toHaveLength(1);
    expect(warned(logger, 'dropped event outside the host event catalog')).toBe(true);
  });

  test('dynamic payloads that are not objects are dropped', () => {
    const logger = new RecordingLogger();
    const catalog = new InMemoryDynamicEventCatalog();
    const bus = new InProcessEventBus(logger, catalog);
    const seen: HostEventEnvelope[] = [];
    bus.subscribe(ORG, ['acme.test.tick'], (envelope) => {
      seen.push(envelope);
    });
    catalog.add('acme.test.tick');
    bus.publish(ORG, 'acme.test.tick', 'not-an-object');
    expect(seen).toHaveLength(0);
    expect(warned(logger, 'dropped host event with invalid payload')).toBe(true);
  });

  test('static catalog names keep precedence and invalid static payloads are dropped', () => {
    const logger = new RecordingLogger();
    const bus = new InProcessEventBus(logger, new InMemoryDynamicEventCatalog());
    const seen: HostEventEnvelope[] = [];
    bus.subscribe(ORG, ['platform:runs:cleared'], (envelope) => {
      seen.push(envelope);
    });
    bus.publish(ORG, 'platform:runs:cleared', { orgId: ORG, threadId: 't1', runId: 'r1' });
    expect(seen).toHaveLength(1);
    bus.publish(ORG, 'platform:runs:cleared', { nope: true });
    expect(seen).toHaveLength(1);
    expect(warned(logger, 'dropped host event with invalid payload')).toBe(true);
  });
});
