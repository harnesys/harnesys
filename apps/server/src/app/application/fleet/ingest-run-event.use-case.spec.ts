import { describe, expect, test } from 'bun:test';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import { EventClaimPort, type EventClaimRecord } from '../../domain/fleet/event-claim.port.ts';
import { FleetEventsPort } from '../../domain/fleet/fleet-events.port.ts';
import { RunAdmissionPort, type RunAdmissionUsage } from '../../domain/fleet/run-admission.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { SilentLogger } from '../issues/dispatch-issue-execution.fakes.ts';
import { IngestRunEventUseCase } from './ingest-run-event.use-case.ts';

const ORG = 'org-1';
const THREAD = 'thread-1';
const RUN = 'run-1';
const NODE = 'node-1';

function unused(): never {
  throw new Error('not used');
}

class Claim extends EventClaimPort {
  constructor(private readonly record: EventClaimRecord) {
    super();
  }

  async findByRun(): Promise<EventClaimRecord | null> {
    return this.record;
  }

  async renew(): Promise<boolean> {
    return true;
  }

  async markDone(): Promise<boolean> {
    return true;
  }

  grant(): never {
    return unused();
  }
  findActiveByNode(): never {
    return unused();
  }
  findExpired(): never {
    return unused();
  }
  countActiveByNode(): never {
    return unused();
  }
  releaseExpired(): never {
    return unused();
  }
}

class RecordingFleetEvents extends FleetEventsPort {
  constructor(private readonly log: string[]) {
    super();
  }

  subscribe(): () => void {
    return () => {};
  }

  emit(): void {
    this.log.push('wake');
  }
}

class RecordingAdmission extends RunAdmissionPort {
  constructor(private readonly log: string[]) {
    super();
  }

  async admit(): Promise<never> {
    return unused();
  }

  async release(_orgId: string, runId: string): Promise<void> {
    this.log.push(`release:${runId}`);
  }

  async usage(): Promise<RunAdmissionUsage> {
    return { organization: 0, boards: new Map(), columns: new Map(), agents: new Map(), queued: 0 };
  }

  async reconcile(): Promise<void> {}
}

class PassthroughTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    void work();
  }
}

class MemoryExecutor extends LocalExecutorPort {
  constructor(
    private readonly lifecycleStore: InMemoryRunLifecycleStore,
    private readonly eventStore: InMemoryRunEventStore,
  ) {
    super();
  }

  lifecycle(): Promise<InMemoryRunLifecycleStore> {
    return Promise.resolve(this.lifecycleStore);
  }

  events(): Promise<InMemoryRunEventStore> {
    return Promise.resolve(this.eventStore);
  }

  sessionFor(): never {
    return unused();
  }
  send(): never {
    return unused();
  }
  enqueueThreadMessage(): never {
    return unused();
  }
  compact(): never {
    return unused();
  }
  undoThreadCompact(): never {
    return unused();
  }
  drainMessageQueue(): never {
    return unused();
  }
  cancel(): never {
    return unused();
  }
  retry(): never {
    return unused();
  }
  truncateThreadFrom(): never {
    return unused();
  }
  removeThreadEvent(): never {
    return unused();
  }
  stream(): never {
    return unused();
  }
  tickWaitTimers(): never {
    return unused();
  }
  wakeRuns(): never {
    return unused();
  }
  countWaitingTimers(): never {
    return unused();
  }
  listMcpServers(): never {
    return unused();
  }
  invalidateRuntime(): Promise<void> {
    return Promise.resolve();
  }
}

async function fixture() {
  const log: string[] = [];
  const eventStore = new InMemoryRunEventStore();
  const lifecycle = new InMemoryRunLifecycleStore(eventStore);
  const created = await lifecycle.create({
    runId: RUN,
    threadId: THREAD,
    agentId: 'agent-1',
    agentName: 'Builder',
  });
  await lifecycle.transition(RUN, created.leaseEpoch, { from: 'queued', to: 'running' });
  const running = await lifecycle.get(RUN);
  const leaseEpoch = running?.leaseEpoch ?? created.leaseEpoch;
  const useCase = new IngestRunEventUseCase(
    new Claim({
      runId: RUN,
      nodeId: NODE,
      leaseEpoch,
      leaseUntil: new Date(Date.now() + 60_000).toISOString(),
      token: 'token',
      doneAt: null,
    }),
    new MemoryExecutor(lifecycle, eventStore),
    { request: async () => {} } as never,
    new RecordingFleetEvents(log),
    { clearActiveRun: async () => {} } as never,
    { releaseByRunId: async () => null } as never,
    { emit: () => {}, subscribe: () => () => {} } as never,
    { findById: async () => undefined } as never,
    { findById: async () => undefined } as never,
    { settleByRunId: async () => null, listByIssue: async () => [] } as never,
    new RecordingAdmission(log),
    new PassthroughTransactions(),
    new SilentLogger(),
  );
  return { useCase, log, leaseEpoch, lifecycle };
}

describe('IngestRunEventUseCase terminal outcome', () => {
  test('a terminal remote run releases its admission lease before the placement wake', async () => {
    const parts = await fixture();

    const result = await parts.useCase.execute({
      orgId: ORG,
      nodeId: NODE,
      runId: RUN,
      fromSeq: 0,
      leaseEpoch: parts.leaseEpoch,
      events: [{ type: 'run.completed', text: 'done', seq: 1 }],
    });

    expect(result.accepted).toBe(1);
    expect(parts.log).toEqual([`release:${RUN}`, 'wake']);
    expect((await parts.lifecycle.get(RUN))?.status).toBe('completed');
  });
});
