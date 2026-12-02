import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InMemoryRunEventStore, InMemoryRunLifecycleStore } from 'harnesys';
import { StubEventClaims, StubNodeCommands } from '../../application/approvals/approval-fakes.ts';
import {
  type ApprovalEvent,
  ApprovalEventsPort,
} from '../../domain/approval/approval-events.port.ts';
import { ThreadNotFoundException } from '../../domain/thread/thread.error.ts';
import { ApprovalStoreAdapter } from '../approvals/approval-store.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createApprovalResumeSweep } from './approval-resume-sweep.ts';

const home = mkdtempSync(join(tmpdir(), 'harnesys-approval-resume-sweep-'));
const provider = new SqlitePersistenceProvider(createTestLayout(home));
const transactions = new OrgTransactionStore(provider, new RecordingLogger());
const approvals = new ApprovalStoreAdapter(provider, transactions);

class RecordingApprovalEvents extends ApprovalEventsPort {
  readonly events: ApprovalEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  emit(_orgId: string, event: ApprovalEvent): void {
    this.events.push(event);
  }
}

afterAll(() => {
  rmSync(home, { recursive: true, force: true });
});

async function seedRun(
  orgId: string,
  runId: string,
  threadId: string,
  status: string,
  answer?: { interruptId: string },
): Promise<void> {
  const now = new Date().toISOString();
  const session = await provider.openOrg(orgId);
  await session.kysely
    .insertInto('threads')
    .values({
      id: threadId,
      org_id: orgId,
      title: 'Thread',
      created_at: now,
      updated_at: now,
      last_read_at: now,
    })
    .execute();
  await session.kysely
    .insertInto('runs')
    .values({
      run_id: runId,
      org_id: orgId,
      thread_id: threadId,
      agent_id: null,
      agent_name: 'Agent',
      status,
      created_at: now,
      updated_at: now,
    })
    .execute();
  if (answer !== undefined) {
    await session.kysely
      .insertInto('run_events')
      .values({
        org_id: orgId,
        thread_id: threadId,
        thread_seq: 1,
        run_id: runId,
        seq: 1,
        type: 'hitl.answer',
        timestamp: 1,
        metadata: JSON.stringify({ interruptId: answer.interruptId, payload: { approved: true } }),
      })
      .execute();
  }
}

async function seedDecidedApproval(
  orgId: string,
  runId: string,
  threadId: string,
  interruptId: string,
): Promise<string> {
  const { id } = await approvals.request(orgId, {
    runId,
    agentId: 'agent-1',
    threadId,
    interruptId,
    kind: 'spend',
    question: 'continue?',
    options: ['approve', 'deny'],
    context: { source: 'budget' },
  });
  await approvals.decide(orgId, {
    approvalId: id,
    decision: 'approve',
    surface: 'web',
    resume: { decision: 'approve' },
  });
  const session = await provider.openOrg(orgId);
  await session.kysely
    .updateTable('approvals')
    .set({ decided_at: new Date(Date.now() - 60_000).toISOString() })
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .execute();
  return id;
}

function sweepOf(
  orgId: string,
  lifecycle: InMemoryRunLifecycleStore,
  sessionFor: () => Promise<never>,
  events: RecordingApprovalEvents,
) {
  return createApprovalResumeSweep({
    provider,
    orgId,
    approvals,
    claims: new StubEventClaims(),
    commands: new StubNodeCommands(),
    lifecycle,
    sessionFor,
    approvalEvents: events,
    logger: new RecordingLogger(),
  });
}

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

test('a decided approval on a running run without an answer is terminalized once', async () => {
  const orgId = crypto.randomUUID();
  const runId = crypto.randomUUID();
  const threadId = crypto.randomUUID();
  const interruptId = 'budget/run/start/2';
  await seedRun(orgId, runId, threadId, 'running');
  const approvalId = await seedDecidedApproval(orgId, runId, threadId, interruptId);
  const lifecycle = new InMemoryRunLifecycleStore(new InMemoryRunEventStore());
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
  expect(sessionCalls).toBe(0);
  expect(events.events.filter((event) => event.type === 'cancelled')).toHaveLength(1);
});

test('a decided approval with no local session stops retrying and is terminalized', async () => {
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
  await sweep.sweep();
  await sweep.sweep();

  const approval = await approvals.get(orgId, approvalId);
  expect(approval?.status).toBe('cancelled');
  expect(approval?.resumeState).toBe('applied');
  expect(sessionCalls).toBe(3);
});
