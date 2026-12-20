import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InMemoryRunLifecycleStore } from 'harnesys';
import { StubEventClaims, StubNodeCommands } from '../../application/approvals/approval-fakes.ts';
import type { ApprovalResumePlan } from '../../domain/approval/approval.ts';
import {
  type ApprovalEvent,
  ApprovalEventsPort,
} from '../../domain/approval/approval-events.port.ts';
import type { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import type { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import type { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { ApprovalStoreAdapter } from '../approvals/approval-store.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { type ApprovalResumeSweep, createApprovalResumeSweep } from './approval-resume-sweep.ts';

export class RecordingApprovalEvents extends ApprovalEventsPort {
  readonly events: ApprovalEvent[] = [];

  subscribe(): () => void {
    return () => {};
  }

  emit(_orgId: string, event: ApprovalEvent): void {
    this.events.push(event);
  }
}

export interface ApprovalSweepFixture {
  readonly approvals: ApprovalStoreAdapter;
  seedRun(
    orgId: string,
    runId: string,
    threadId: string,
    status: string,
    answer?: { interruptId: string },
  ): Promise<void>;
  seedDecidedApproval(
    orgId: string,
    runId: string,
    threadId: string,
    interruptId: string,
  ): Promise<string>;
  seedParkedLifecycle(
    lifecycle: InMemoryRunLifecycleStore,
    runId: string,
    threadId: string,
  ): Promise<void>;
  seedRunningLifecycle(
    lifecycle: InMemoryRunLifecycleStore,
    runId: string,
    threadId: string,
  ): Promise<void>;
  sweepOf(
    orgId: string,
    lifecycle: InMemoryRunLifecycleStore,
    sessionFor: () => Promise<never>,
    events: RecordingApprovalEvents,
    overrides?: {
      claims?: EventClaimPort;
      commands?: NodeCommandQueuePort;
      hub?: FleetHubPort;
      resolveDelegated?: (
        runId: string,
        interruptId: string,
        plan: ApprovalResumePlan,
        note?: string,
      ) => boolean;
    },
  ): ApprovalResumeSweep;
  dispose(): void;
}

export function createApprovalSweepFixture(): ApprovalSweepFixture {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-approval-resume-sweep-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const approvals = new ApprovalStoreAdapter(provider, transactions);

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
    if (answer === undefined) {
      return;
    }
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
      targetActorId: null,
    });
    await approvals.decide(orgId, {
      approvalId: id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: null,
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

  async function seedParkedLifecycle(
    lifecycle: InMemoryRunLifecycleStore,
    runId: string,
    threadId: string,
  ): Promise<void> {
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
  }

  async function seedRunningLifecycle(
    lifecycle: InMemoryRunLifecycleStore,
    runId: string,
    threadId: string,
  ): Promise<void> {
    const record = await lifecycle.create({
      runId,
      threadId,
      agentId: 'agent-1',
      agentName: 'Agent',
    });
    await lifecycle.transition(runId, record.leaseEpoch, {
      from: 'queued',
      to: 'running',
    });
  }

  return {
    approvals,
    seedRun,
    seedDecidedApproval,
    seedParkedLifecycle,
    seedRunningLifecycle,
    sweepOf(orgId, lifecycle, sessionFor, events, overrides) {
      return createApprovalResumeSweep({
        provider,
        orgId,
        approvals,
        claims: overrides?.claims ?? new StubEventClaims(),
        commands: overrides?.commands ?? new StubNodeCommands(),
        ...(overrides?.hub === undefined ? {} : { hub: overrides.hub }),
        lifecycle,
        sessionFor,
        ...(overrides?.resolveDelegated === undefined
          ? {}
          : { resolveDelegated: overrides.resolveDelegated }),
        approvalEvents: events,
        logger: new RecordingLogger(),
      });
    },
    dispose() {
      rmSync(home, { recursive: true, force: true });
    },
  };
}
