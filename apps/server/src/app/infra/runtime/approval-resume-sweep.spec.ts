import { afterAll, afterEach, expect, setSystemTime, test } from 'bun:test';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import { StubFleetHub } from '../../application/approvals/fleet-hub-fakes.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import {
  createApprovalSweepFixture,
  RecordingApprovalEvents,
} from './approval-resume-sweep.fixture.ts';

class LiveClaims extends EventClaimPort {
  constructor(private readonly nodeId: string) {
    super();
  }

  async grant(): Promise<never> {
    throw new Error('not used');
  }
  async findByRun() {
    return {
      runId: 'run',
      nodeId: this.nodeId,
      leaseEpoch: 1,
      leaseUntil: new Date(Date.now() + 60_000).toISOString(),
      token: 'token',
      doneAt: null,
    };
  }
  async findActiveByNode(): Promise<[]> {
    return [];
  }
  async countActiveByNode(): Promise<0> {
    return 0;
  }
  async renew(): Promise<false> {
    return false;
  }
  async markDone(): Promise<false> {
    return false;
  }
  async findExpired(): Promise<[]> {
    return [];
  }
  async releaseExpired(): Promise<0> {
    return 0;
  }
}

class RecordingCommands extends NodeCommandQueuePort {
  readonly enqueued: WorkerCommand[] = [];
  readonly queued: Array<{ id: string; command: WorkerCommand }> = [];

  async enqueue(_orgId: string, _nodeId: string, command: WorkerCommand): Promise<void> {
    this.enqueued.push(command);
  }
  async list(): Promise<Array<{ id: string; command: WorkerCommand }>> {
    return this.queued;
  }
  async claim(): Promise<null> {
    return null;
  }
  async complete(): Promise<void> {}
  async release(): Promise<void> {}
  async remove(): Promise<void> {}
  async removeByRunPlace(): Promise<void> {}
  async drain(): Promise<void> {}
}

const fixture = createApprovalSweepFixture();
const { approvals, seedRun, seedDecidedApproval, seedRunningLifecycle, sweepOf } = fixture;

afterAll(() => {
  fixture.dispose();
});

afterEach(() => {
  setSystemTime();
});

test('a decided approval on a running run is applied when the answer is already recorded', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/1';
  await seedRun(orgId, runId, threadId, 'running', { interruptId });
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const events = new RecordingApprovalEvents();
  let sessionCalls = 0;

  await sweepOf(
    orgId,
    lifecycle,
    async () => {
      sessionCalls += 1;
      throw new ThreadNotFoundException(threadId);
    },
    events,
  ).sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.resumeState).toBe('applied');
  expect(approval?.status).toBe('approved');
  expect(sessionCalls).toBe(0);
});

test('a queued remote decision is re-routed until the sweep marks it applied', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/queued';
  await seedRun(orgId, runId, threadId, 'needs_input');
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const commands = new RecordingCommands();
  const hub = new StubFleetHub();
  const queued: WorkerCommand = {
    type: 'APPROVAL_RESUME',
    approvalId,
    runId,
    interruptId,
    decision: 'approve',
  };
  commands.queued.push({ id: 'queue-row-1', command: queued });
  const sweep = sweepOf(
    orgId,
    new InMemoryRunLifecycleStore(new InMemoryRunEventStore()),
    async () => {
      throw new ThreadNotFoundException(threadId);
    },
    new RecordingApprovalEvents(),
    { claims: new LiveClaims('node-1'), commands, hub },
  );

  await sweep.sweep();
  expect(hub.routed).toHaveLength(1);
  expect(hub.routed[0]?.command).toBe(queued);

  await approvals.markResumeApplied(orgId, approvalId);
  await sweep.sweep();
  expect(hub.routed).toHaveLength(1);
  expect(commands.enqueued).toHaveLength(0);
});

test('a re-enqueued remote decision is routed to the live peer', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/live';
  await seedRun(orgId, runId, threadId, 'needs_input');
  await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const commands = new RecordingCommands();
  const hub = new StubFleetHub();

  await sweepOf(
    orgId,
    new InMemoryRunLifecycleStore(new InMemoryRunEventStore()),
    async () => {
      throw new ThreadNotFoundException(threadId);
    },
    new RecordingApprovalEvents(),
    { claims: new LiveClaims('node-1'), commands, hub },
  ).sweep();

  expect(commands.enqueued).toHaveLength(1);
  expect(hub.routed).toHaveLength(1);
  expect(hub.routed[0]?.nodeId).toBe('node-1');
  expect(hub.routed[0]?.command).toBe(commands.enqueued[0]);
  expect(commands.enqueued[0]).toMatchObject({ type: 'APPROVAL_RESUME' });
});

test('a decided approval on a running run without an answer terminalizes run and approval once', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/2';
  await seedRun(orgId, runId, threadId, 'running');
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  await seedRunningLifecycle(lifecycle, runId, threadId);
  const events = new RecordingApprovalEvents();
  let sessionCalls = 0;
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      sessionCalls += 1;
      throw new ThreadNotFoundException(threadId);
    },
    events,
  );

  await sweep.sweep();
  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('cancelled');
  expect(approval?.resumeState).toBe('applied');
  expect((await lifecycle.get(runId))?.status).toBe('failed');
  expect(sessionCalls).toBe(0);
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(1);
});

test('a permanent local resume failure terminalizes the run and cancels the decision', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/3';
  await seedRun(orgId, runId, threadId, 'needs_input');
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const record = await lifecycle.create({
    runId,
    threadId,
    agentId: 'agent-1',
    agentName: 'Agent',
  });
  await lifecycle.transition(runId, record.leaseEpoch, {
    from: 'queued',
    to: 'needs_input',
  });
  const events = new RecordingApprovalEvents();
  let sessionCalls = 0;
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      sessionCalls += 1;
      throw new ThreadNotFoundException(threadId);
    },
    events,
  );

  await sweep.sweep();
  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('cancelled');
  expect(approval?.resumeState).toBe('applied');
  expect(sessionCalls).toBe(1);
  expect((await lifecycle.get(runId))?.status).toBe('failed');
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(1);
});

test('a transient local resume failure keeps the decision and retries with backoff', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/4';
  await seedRun(orgId, runId, threadId, 'needs_input');
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const record = await lifecycle.create({
    runId,
    threadId,
    agentId: 'agent-1',
    agentName: 'Agent',
  });
  await lifecycle.transition(runId, record.leaseEpoch, {
    from: 'queued',
    to: 'needs_input',
  });
  const events = new RecordingApprovalEvents();
  let sessionCalls = 0;
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      sessionCalls += 1;
      throw Object.assign(new Error('plugin reload in progress'), { code: 'plugin_reload' });
    },
    events,
  );

  await sweep.sweep();
  expect(sessionCalls).toBe(1);
  expect((await approvals.get(orgId, approvalId))?.resumeState).toBe('decided');

  await sweep.sweep();
  expect(sessionCalls).toBe(1);

  setSystemTime(new Date(Date.now() + 16_000));
  await sweep.sweep();
  expect(sessionCalls).toBe(2);

  setSystemTime(new Date(Date.now() + 31_000));
  await sweep.sweep();
  expect(sessionCalls).toBe(3);

  setSystemTime(new Date(Date.now() + 61_000));
  await sweep.sweep();
  expect(sessionCalls).toBe(4);

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('approved');
  expect(approval?.resumeState).toBe('decided');
  expect((await lifecycle.get(runId))?.status).toBe('needs_input');
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(0);
});

test('a run without an agent is left decided for inline HITL and never terminalized', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/5';
  await seedRun(orgId, runId, threadId, 'needs_input');
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const record = await lifecycle.create({
    runId,
    threadId,
    agentId: '',
    agentName: 'Plugin',
  });
  await lifecycle.transition(runId, record.leaseEpoch, {
    from: 'queued',
    to: 'needs_input',
  });
  const events = new RecordingApprovalEvents();
  let sessionCalls = 0;
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      sessionCalls += 1;
      throw new Error('local session must not be requested for an agentless run');
    },
    events,
  );

  await sweep.sweep();
  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('approved');
  expect(approval?.resumeState).toBe('decided');
  expect((await lifecycle.get(runId))?.status).toBe('needs_input');
  expect(sessionCalls).toBe(0);
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(0);
});
