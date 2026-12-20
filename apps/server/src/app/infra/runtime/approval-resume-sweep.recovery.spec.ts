import { afterAll, expect, test } from 'bun:test';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import { EventClaimPort, type EventClaimRecord } from '../../domain/fleet/event-claim.port.ts';
import {
  createApprovalSweepFixture,
  RecordingApprovalEvents,
} from './approval-resume-sweep.fixture.ts';

class LiveClaimStub extends EventClaimPort {
  constructor(private readonly claim: EventClaimRecord) {
    super();
  }

  async grant(): Promise<never> {
    throw new Error('not used');
  }

  async findByRun(): Promise<EventClaimRecord> {
    return this.claim;
  }

  async findActiveByNode(): Promise<[]> {
    return [];
  }

  async findExpired(): Promise<[]> {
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

  async releaseExpired(): Promise<0> {
    return 0;
  }
}

const fixture = createApprovalSweepFixture();
const {
  approvals,
  seedRun,
  seedDecidedApproval,
  seedParkedLifecycle,
  seedRunningLifecycle,
  sweepOf,
} = fixture;

afterAll(() => {
  fixture.dispose();
});

test('a live claim with a delivered answer is applied without re-enqueue or cancel', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/8';
  await seedRun(orgId, runId, threadId, 'running', { interruptId });
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const claim: EventClaimRecord = {
    runId,
    nodeId: 'node-1',
    leaseEpoch: 0,
    leaseUntil: new Date(Date.now() + 60_000).toISOString(),
    token: 'token',
    doneAt: null,
  };
  const events = new RecordingApprovalEvents();
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      throw new Error('a delivered answer must not be resumed locally');
    },
    events,
    { claims: new LiveClaimStub(claim) },
  );

  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('approved');
  expect(approval?.resumeState).toBe('applied');
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(0);
});

test('a terminal run with a delivered answer is applied, not cancelled', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/9';
  await seedRun(orgId, runId, threadId, 'completed', { interruptId });
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const events = new RecordingApprovalEvents();
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      throw new Error('a delivered answer must not be resumed locally');
    },
    events,
  );

  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('approved');
  expect(approval?.resumeState).toBe('applied');
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(0);
});

test('a delivered answer on a re-parked needs_input run is applied, not failed', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/6';
  await seedRun(orgId, runId, threadId, 'needs_input', { interruptId });
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  await seedParkedLifecycle(lifecycle, runId, threadId);
  const events = new RecordingApprovalEvents();
  let sessionCalls = 0;
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      sessionCalls += 1;
      throw new Error('a delivered answer must not be resumed again');
    },
    events,
  );

  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('approved');
  expect(approval?.resumeState).toBe('applied');
  expect((await lifecycle.get(runId))?.status).toBe('needs_input');
  expect(sessionCalls).toBe(0);
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(0);
});

test('an unknown interrupt for an undelivered answer cancels the stale approval without failing the run', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/7';
  await seedRun(orgId, runId, threadId, 'needs_input');
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  await seedParkedLifecycle(lifecycle, runId, threadId);
  const events = new RecordingApprovalEvents();
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      throw Object.assign(new Error('run has no such interrupt'), { code: 'unknown_interrupt' });
    },
    events,
  );

  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('cancelled');
  expect(approval?.resumeState).toBe('applied');
  expect((await lifecycle.get(runId))?.status).toBe('needs_input');
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(1);
});

test('a live local delegated waiter still receives a decided approval', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'perm/run/act/0';
  await seedRun(orgId, runId, threadId, 'running');
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  await seedRunningLifecycle(lifecycle, runId, threadId);
  const events = new RecordingApprovalEvents();
  const delegated: Array<{ runId: string; interruptId: string }> = [];
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      throw new Error('a delegated waiter must be resolved without a session');
    },
    events,
    {
      resolveDelegated: (resolvedRunId, resolvedInterruptId) => {
        delegated.push({ runId: resolvedRunId, interruptId: resolvedInterruptId });
        return true;
      },
    },
  );

  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('approved');
  expect(approval?.resumeState).toBe('applied');
  expect(delegated).toEqual([{ runId, interruptId }]);
  expect((await lifecycle.get(runId))?.status).toBe('running');
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(0);
});

test('the sweep processes every resumable page, not only the first 25', async () => {
  const orgId = crypto.randomUUID();
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
  const events = new RecordingApprovalEvents();
  let sessionCalls = 0;
  for (let index = 0; index < 30; index += 1) {
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    await seedRun(orgId, runId, threadId, 'needs_input');
    await seedDecidedApproval(orgId, runId, threadId, `budget/run/page/${index}`);
    await seedParkedLifecycle(lifecycle, runId, threadId);
  }
  const sweep = sweepOf(
    orgId,
    lifecycle,
    async () => {
      sessionCalls += 1;
      throw Object.assign(new Error('plugin reload'), { code: 'plugin_reload' });
    },
    events,
  );

  await sweep.sweep();

  expect(sessionCalls).toBe(30);
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(0);
});
