import { describe, expect, test } from 'bun:test';
import { Logger } from '@harnesys/brix';
import type { HostEventEnvelope } from '../../domain/events/event-bus.port.ts';
import type { EventCatalogEntry } from '../../domain/events/event-catalog.port.ts';
import { EventCatalogPort } from '../../domain/events/event-catalog.port.ts';
import { InProcessEventBus } from './host-event-bus.adapter.ts';

const ORG = 'org-1';

const RUN_FAILED_PAYLOAD = {
  orgId: ORG,
  threadId: 't1',
  runId: 'r1',
  message: 'boom',
  at: '2026-01-01T00:00:00.000Z',
};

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

class FakeEventCatalog extends EventCatalogPort {
  readonly declared = new Set<string>();
  readonly enabled = new Set<string>();

  override async list(): Promise<EventCatalogEntry[]> {
    return [];
  }

  override accepts(_orgId: string, name: string): boolean {
    return this.declared.has(name) && this.enabled.has(name);
  }
}

function collect(patterns: readonly string[]): {
  bus: InProcessEventBus;
  seen: HostEventEnvelope[];
  catalog: FakeEventCatalog;
} {
  const catalog = new FakeEventCatalog();
  const bus = new InProcessEventBus(new RecordingLogger(), catalog);
  const seen: HostEventEnvelope[] = [];
  bus.subscribe(ORG, patterns, (envelope) => {
    seen.push(envelope);
  });
  return { bus, seen, catalog };
}

describe('InProcessEventBus subscriber isolation', () => {
  test('a throwing subscriber does not break the publisher and other subscribers still run', () => {
    const logger = new RecordingLogger();
    const bus = new InProcessEventBus(logger, new FakeEventCatalog());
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

describe('InProcessEventBus glob patterns', () => {
  test('exact pattern matches only its own event name', () => {
    const { bus, seen } = collect(['platform:runs:failed']);
    bus.publish(ORG, 'platform:runs:failed', RUN_FAILED_PAYLOAD);
    bus.publish(ORG, 'platform:runs:cleared', { orgId: ORG, threadId: 't1', runId: 'r1' });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.name).toBe('platform:runs:failed');
  });

  test('prefix-star pattern matches every event under the namespace and domain', () => {
    const { bus, seen } = collect(['platform:runs:*']);
    bus.publish(ORG, 'platform:runs:failed', RUN_FAILED_PAYLOAD);
    bus.publish(ORG, 'platform:runs:started', {
      orgId: ORG,
      threadId: 't1',
      runId: 'r1',
      agentId: 'a1',
      trigger: { kind: 'chat', id: 't1' },
    });
    bus.publish(ORG, 'platform:issues:deleted', { orgId: ORG, issueId: 'i1', boardId: 'b1' });
    expect(seen.map((envelope) => envelope.name)).toEqual([
      'platform:runs:failed',
      'platform:runs:started',
    ]);
  });

  test('mid-star pattern matches any domain in the segment', () => {
    const { bus, seen } = collect(['platform:*:changed']);
    bus.publish(ORG, 'platform:dashboards:changed', { dashboardId: 'd1', reason: 'test' });
    bus.publish(ORG, 'platform:config:changed', { orgId: ORG, addonId: 'acme.x', keys: [] });
    bus.publish(ORG, 'platform:issues:deleted', { orgId: ORG, issueId: 'i1', boardId: 'b1' });
    expect(seen.map((envelope) => envelope.name)).toEqual([
      'platform:dashboards:changed',
      'platform:config:changed',
    ]);
  });

  test('non-matching and stale dot-style patterns deliver nothing', () => {
    const { bus, seen } = collect(['platform:issues:*', 'platform:runs.*']);
    bus.publish(ORG, 'platform:runs:failed', RUN_FAILED_PAYLOAD);
    expect(seen).toHaveLength(0);
  });
});

describe('InProcessEventBus declaration-only acceptance', () => {
  test('declared and enabled add-on events are accepted with a permissive payload', () => {
    const { bus, seen, catalog } = collect(['acme.tools:*']);
    catalog.declared.add('acme.tools:schedules:tick');
    catalog.enabled.add('acme.tools:schedules:tick');
    bus.publish(ORG, 'acme.tools:schedules:tick', { count: 1, note: 'ok' });
    expect(seen).toHaveLength(1);
    expect(seen[0]?.version).toBe(1);
    expect(seen[0]?.payload).toEqual({ count: 1, note: 'ok' });
  });

  test('declared but disabled add-on events are rejected at publish', () => {
    const logger = new RecordingLogger();
    const catalog = new FakeEventCatalog();
    const bus = new InProcessEventBus(logger, catalog);
    const seen: HostEventEnvelope[] = [];
    bus.subscribe(ORG, ['acme.tools:*'], (envelope) => {
      seen.push(envelope);
    });
    catalog.declared.add('acme.tools:schedules:tick');
    bus.publish(ORG, 'acme.tools:schedules:tick', { count: 1 });
    expect(seen).toHaveLength(0);
    expect(warned(logger, 'dropped event outside the host event catalog')).toBe(true);
  });

  test('undeclared add-on events are dropped with a warn', () => {
    const logger = new RecordingLogger();
    const catalog = new FakeEventCatalog();
    const bus = new InProcessEventBus(logger, catalog);
    const seen: HostEventEnvelope[] = [];
    bus.subscribe(ORG, ['acme.tools:*'], (envelope) => {
      seen.push(envelope);
    });
    bus.publish(ORG, 'acme.tools:schedules:undeclared', { count: 1 });
    expect(seen).toHaveLength(0);
    expect(warned(logger, 'dropped event outside the host event catalog')).toBe(true);
  });

  test('accepted add-on events with non-object payloads are dropped', () => {
    const logger = new RecordingLogger();
    const catalog = new FakeEventCatalog();
    const bus = new InProcessEventBus(logger, catalog);
    catalog.declared.add('acme.tools:schedules:tick');
    catalog.enabled.add('acme.tools:schedules:tick');
    const seen: HostEventEnvelope[] = [];
    bus.subscribe(ORG, ['acme.tools:*'], (envelope) => {
      seen.push(envelope);
    });
    bus.publish(ORG, 'acme.tools:schedules:tick', 'not-an-object');
    expect(seen).toHaveLength(0);
    expect(warned(logger, 'dropped host event with invalid payload')).toBe(true);
  });

  test('static catalog names keep precedence and invalid static payloads are dropped', () => {
    const logger = new RecordingLogger();
    const bus = new InProcessEventBus(logger, new FakeEventCatalog());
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
