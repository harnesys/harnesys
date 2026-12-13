import { describe, expect, test } from 'bun:test';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import {
  RunAdmissionPort,
  type RunAdmissionRequest,
  type RunAdmissionUsage,
} from '../../domain/fleet/run-admission.port.ts';
import { evaluateRunCapacity, type RunCapacityUsage } from '../../domain/fleet/run-capacity.ts';
import { MaterializationEventsPort } from '../../domain/source/materialization-events.port.ts';
import type { ThreadRunEvent } from '../../domain/thread/thread-events.port.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { SilentLogger } from '../issues/dispatch-issue-execution.fakes.ts';
import { PlacementQueueWatcher } from './placement-queue-watcher.ts';

const ORG = 'org-1';

class MemoryThreadEvents extends ThreadEventsPort {
  private readonly listeners: Array<(orgId: string, event: ThreadRunEvent) => void> = [];

  subscribe(listener: (orgId: string, event: ThreadRunEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners.splice(this.listeners.indexOf(listener), 1);
    };
  }

  emit(orgId: string, event: ThreadRunEvent): void {
    for (const listener of [...this.listeners]) {
      listener(orgId, event);
    }
  }
}

class NoopFleetEvents extends FleetEventsPort {
  subscribe(): () => void {
    return () => {};
  }

  emit(): void {}
}

class NoopMaterializationEvents extends MaterializationEventsPort {
  subscribe(): () => void {
    return () => {};
  }

  emit(): void {}
}

class SeatAdmission extends RunAdmissionPort {
  private readonly leases = new Set<string>();

  constructor(
    readonly log: string[],
    private readonly orgLimit: number,
  ) {
    super();
  }

  held(): number {
    return this.leases.size;
  }

  async admit(input: RunAdmissionRequest) {
    const decision = evaluateRunCapacity({ limits: [...input.scopes], usage: this.usageOf(input) });
    this.log.push(`admit:${input.runId}:${decision.kind}`);
    if (decision.kind === 'allowed') {
      this.leases.add(input.runId);
    }
    return decision;
  }

  async release(_orgId: string, runId: string): Promise<void> {
    this.leases.delete(runId);
    this.log.push(`release:${runId}`);
  }

  async usage(): Promise<RunAdmissionUsage> {
    return { organization: 0, boards: new Map(), columns: new Map(), agents: new Map(), queued: 0 };
  }

  async reconcile(): Promise<void> {}

  request(runId: string): RunAdmissionRequest {
    return {
      orgId: ORG,
      runId,
      agentId: 'agent-1',
      boardId: null,
      statusKey: null,
      scopes: [
        { kind: 'organization', id: ORG, label: 'Acme', limit: this.orgLimit },
        { kind: 'agent', id: 'agent-1', label: 'Builder', limit: this.orgLimit },
      ],
    };
  }

  private usageOf(input: RunAdmissionRequest): RunCapacityUsage {
    const busy = [...this.leases].filter((runId) => runId !== input.runId).length;
    return {
      organization: { busy, queued: 0 },
      board: { busy: 0, queued: 0 },
      column: { busy: 0, queued: 0 },
      agent: { busy: 0, queued: 0 },
    };
  }
}

class WakeLog {
  readonly orgs: string[] = [];
  private readonly pending: Array<() => void> = [];

  onWake = (orgId: string): void => {
    this.orgs.push(orgId);
    this.pending.shift()?.();
  };

  next(): Promise<void> {
    return new Promise((resolve) => {
      this.pending.push(resolve);
    });
  }
}

function watch(
  admission: RunAdmissionPort,
  wake: WakeLog,
): { threadEvents: MemoryThreadEvents; watcher: PlacementQueueWatcher } {
  const threadEvents = new MemoryThreadEvents();
  const watcher = new PlacementQueueWatcher(
    new NoopFleetEvents(),
    new NoopMaterializationEvents(),
    threadEvents,
    admission,
    {
      execute: async (input: { orgId: string }) => {
        wake.onWake(input.orgId);
      },
      reconcileAll: async () => {},
    } as never,
    new SilentLogger(),
  );
  watcher.onModuleInit();
  return { threadEvents, watcher };
}

describe('placement wake', () => {
  test('a settled run of any thread kind wakes the placement queue', async () => {
    const wake = new WakeLog();
    const { threadEvents } = watch(new SeatAdmission([], 1), wake);

    const finished = wake.next();
    threadEvents.emit(ORG, {
      type: 'finished',
      threadId: 'thread-chat',
      runId: 'run-chat',
      status: 'completed',
    });
    await finished;

    const failed = wake.next();
    threadEvents.emit(ORG, {
      type: 'failed',
      threadId: 'thread-automation',
      runId: 'run-automation',
      message: 'boom',
      at: '2026-01-01T00:00:00.000Z',
    });
    await failed;

    threadEvents.emit(ORG, { type: 'cleared', threadId: 'thread-chat', runId: 'run-chat' });
    expect(wake.orgs).toEqual([ORG, ORG]);
  });
});

describe('capacity release', () => {
  test('a settled run frees its slot before the queue wakes', async () => {
    const admission = new SeatAdmission([], 1);
    const wake = new WakeLog();
    const { threadEvents } = watch(admission, wake);

    expect((await admission.admit(admission.request('run-a'))).kind).toBe('allowed');
    expect(admission.held()).toBe(1);
    expect((await admission.admit(admission.request('run-b'))).kind).toBe('queued');

    const released = wake.next();
    threadEvents.emit(ORG, {
      type: 'finished',
      threadId: 'thread-1',
      runId: 'run-a',
      status: 'completed',
    });
    await released;

    expect(admission.held()).toBe(0);
    expect(admission.log).toEqual(['admit:run-a:allowed', 'admit:run-b:queued', 'release:run-a']);
    expect(wake.orgs).toEqual([ORG]);
    expect((await admission.admit(admission.request('run-b'))).kind).toBe('allowed');

    threadEvents.emit(ORG, {
      type: 'finished',
      threadId: 'thread-1',
      runId: 'run-a',
      status: 'completed',
    });
    await wake.next();
    expect(admission.log.filter((entry) => entry === 'release:run-a')).toHaveLength(2);
    expect(admission.held()).toBe(1);
  });
});
