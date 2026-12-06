import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunRecord } from 'harnesys';
import type { ApprovalRequester } from '../../application/approvals/approval-request.service.ts';
import type { ApprovalEvent } from '../../domain/approval/approval-events.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStoreAdapter } from '../approvals/approval-store.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createApprovalReconcile } from './approval-reconcile.ts';
import { openRunStoreSession } from './org-run-stores.ts';
import { PendingCheckpointStore } from './pending-checkpoint.store.ts';
import { requestRunParkApprovals } from './request-approval-for-park.ts';
import { appendAfterPark } from './run-append-after-park.ts';
import { SqliteRunEventStore } from './sqlite-run-events.adapter.ts';
import { SqliteRunLifecycleStore } from './sqlite-run-lifecycle.adapter.ts';

describe('createApprovalReconcile', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-approval-reconcile-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const approvals = new ApprovalStoreAdapter(provider, transactions);
  const emitted: string[] = [];
  const events = new (class extends ApprovalEventsPort {
    subscribe(): () => void {
      return () => {};
    }
    emit(_orgId: string, event: ApprovalEvent): void {
      emitted.push(event.type);
    }
  })();
  const requests: ApprovalRequester = {
    request: async (orgId, draft) => {
      const result = await approvals.request(orgId, { ...draft, targetActorId: null });
      const approval = await approvals.get(orgId, result.id);
      if (approval === null) {
        throw new Error(`approval ${result.id} missing after request`);
      }
      if (result.created) {
        events.emit(orgId, { type: 'requested', approval });
      }
      return { approval, created: result.created };
    },
  };
  function reconcileFor(orgId: string) {
    return createApprovalReconcile({
      provider,
      orgId,
      approvals,
      approvalRequests: requests,
      approvalEvents: events,
    });
  }

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });
  async function seedRun(
    orgId: string,
    runId: string,
    threadId: string,
    status: string,
    ask?: { askId: string; source: string },
  ): Promise<void> {
    const now = new Date().toISOString();
    const session = await provider.openOrg(orgId);
    const agentId = `agent-${runId}`;
    await session.kysely
      .insertInto('agents')
      .values({
        id: agentId,
        org_id: orgId,
        name: agentId,
        role: 'worker',
        instructions: '',
        created_at: now,
        updated_at: now,
      })
      .execute();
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
        agent_id: agentId,
        agent_name: 'Agent',
        status,
        created_at: now,
        updated_at: now,
      })
      .execute();
    if (ask === undefined) {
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
        type: 'ask',
        timestamp: 1,
        metadata: JSON.stringify({ askId: ask.askId, source: ask.source, prompt: 'allow?' }),
      })
      .execute();
  }

  async function setRunUpdatedAt(orgId: string, runId: string, updatedAt: string): Promise<void> {
    const session = await provider.openOrg(orgId);
    await session.kysely
      .updateTable('runs')
      .set({ updated_at: updatedAt })
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .execute();
  }

  async function setRunAgent(orgId: string, runId: string, agentId: string | null): Promise<void> {
    const session = await provider.openOrg(orgId);
    await session.kysely
      .updateTable('runs')
      .set({ agent_id: agentId })
      .where('org_id', '=', orgId)
      .where('run_id', '=', runId)
      .execute();
  }
  test('restores missing park approvals and cancels approvals of terminal runs', async () => {
    const orgId = crypto.randomUUID();
    const parkedRun = crypto.randomUUID();
    const parkedThread = crypto.randomUUID();
    const terminalRun = crypto.randomUUID();
    const terminalThread = crypto.randomUUID();
    await seedRun(orgId, parkedRun, parkedThread, 'needs_input', {
      askId: 'perm/1/0',
      source: 'permission',
    });
    await seedRun(orgId, terminalRun, terminalThread, 'completed');
    const stale = await approvals.request(orgId, {
      runId: terminalRun,
      agentId: 'agent-1',
      threadId: terminalThread,
      interruptId: 'perm/9/0',
      kind: 'tool',
      question: 'allow?',
      options: ['approve', 'deny'],
      context: { source: 'permission' },
      targetActorId: null,
    });

    const reconcile = reconcileFor(orgId);
    await reconcile.reconcile();

    const restored = await approvals.getByRunInterrupt(orgId, parkedRun, 'perm/1/0');
    expect(restored?.status).toBe('pending');
    expect((await approvals.get(orgId, stale.id))?.status).toBe('cancelled');
    expect(emitted).toContain('requested');
    expect(emitted).toContain('cancelled');
  });
  test('shouldReap keeps a parked run whose approval exists', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    await seedRun(orgId, runId, threadId, 'needs_input', {
      askId: 'perm/2/0',
      source: 'permission',
    });
    const reconcile = reconcileFor(orgId);
    await reconcile.reconcile();
    const shouldReap = await reconcile.shouldReap({ runId, threadId } as RunRecord);
    expect(shouldReap).toBe(false);
  });
  test('reconcile pages through all parked runs with a keyset cursor', async () => {
    const orgId = crypto.randomUUID();
    const base = Date.parse('2026-01-01T00:00:00.000Z');
    const runs = Array.from({ length: 55 }, (_, index) => ({
      runId: crypto.randomUUID(),
      threadId: crypto.randomUUID(),
      askId: `perm/pg/${index}`,
      updatedAt: new Date(base + index * 1000).toISOString(),
    }));
    for (const run of runs) {
      await seedRun(orgId, run.runId, run.threadId, 'needs_input', {
        askId: run.askId,
        source: 'permission',
      });
      await setRunUpdatedAt(orgId, run.runId, run.updatedAt);
    }
    const oldest = runs[0];
    if (oldest === undefined) {
      throw new Error('missing oldest run');
    }
    const reconcile = reconcileFor(orgId);
    await reconcile.reconcile();
    expect(await approvals.getByRunInterrupt(orgId, oldest.runId, oldest.askId)).toBeNull();
    await reconcile.reconcile();
    expect((await approvals.getByRunInterrupt(orgId, oldest.runId, oldest.askId))?.status).toBe(
      'pending',
    );
  });
  test('a cancelled park approval is replaced once and not re-announced', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const askId = 'perm/3/0';
    await seedRun(orgId, runId, threadId, 'needs_input', { askId, source: 'permission' });
    const stale = await approvals.request(orgId, {
      runId,
      agentId: 'agent-1',
      threadId,
      interruptId: askId,
      kind: 'tool',
      question: 'allow?',
      options: ['approve', 'deny'],
      context: { source: 'permission' },
      targetActorId: null,
    });
    await approvals.markRunCancelled(orgId, runId);
    const reconcile = reconcileFor(orgId);
    const before = emitted.filter((type) => type === 'requested').length;

    await reconcile.reconcile();
    const fresh = await approvals.getByRunInterrupt(orgId, runId, askId);
    expect(fresh?.id).not.toBe(stale.id);
    expect((await approvals.get(orgId, stale.id))?.status).toBe('superseded');
    expect(emitted.filter((type) => type === 'requested').length).toBe(before + 1);

    await reconcile.reconcile();
    expect(emitted.filter((type) => type === 'requested').length).toBe(before + 1);
  });
  test('a run without an agent gets no inbox approval', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const askId = 'perm/4/0';
    await seedRun(orgId, runId, threadId, 'needs_input', { askId, source: 'permission' });
    await setRunAgent(orgId, runId, null);
    const before = emitted.filter((type) => type === 'requested').length;
    const reconcile = reconcileFor(orgId);

    await reconcile.reconcile();

    expect(await approvals.getByRunInterrupt(orgId, runId, askId)).toBeNull();
    expect(emitted.filter((type) => type === 'requested').length).toBe(before);
  });

  test('the local park path creates no inbox approval for an agentless run', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const askId = 'perm/5/0';
    await seedRun(orgId, runId, threadId, 'needs_input');
    await setRunAgent(orgId, runId, null);
    const before = emitted.filter((type) => type === 'requested').length;

    await requestRunParkApprovals({
      orgId,
      provider,
      requests,
      runId,
      threadId,
      events: [
        {
          type: 'ask',
          askId,
          schema: {},
          source: 'permission',
          prompt: 'allow?',
        },
      ],
    });

    expect(await approvals.getByRunInterrupt(orgId, runId, askId)).toBeNull();
    expect(emitted.filter((type) => type === 'requested').length).toBe(before);
  });

  test('a local park creates its approval right after the needs_input commit', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    await seedRun(orgId, runId, threadId, 'queued');
    const session = await openRunStoreSession(provider, orgId);
    const checkpoints = new PendingCheckpointStore(orgId);
    const runEvents = new SqliteRunEventStore({ session, orgId, transactions, checkpoints });
    let resolveDispatched = (): void => {};
    const dispatched = new Promise<void>((resolve) => {
      resolveDispatched = resolve;
    });
    const lifecycle = new SqliteRunLifecycleStore({
      session,
      orgId,
      transactions,
      checkpoints,
      appendWithinTx: appendAfterPark(
        transactions,
        orgId,
        (tx, parkedRunId, parkedThreadId, parkedEvents) =>
          runEvents.appendWithinTx(tx, parkedRunId, parkedThreadId, parkedEvents),
        (parkedRunId, parkedThreadId, parkedEvents) => {
          void requestRunParkApprovals({
            orgId,
            provider,
            requests,
            runId: parkedRunId,
            threadId: parkedThreadId,
            events: parkedEvents,
          }).finally(resolveDispatched);
        },
      ),
    });

    const record = await lifecycle.get(runId);
    await lifecycle.transition(runId, record?.leaseEpoch ?? 0, {
      from: 'queued',
      to: 'needs_input',
      interruptId: 'perm/park/0',
      events: [
        {
          type: 'ask',
          askId: 'perm/park/0',
          schema: {},
          source: 'permission',
          prompt: 'allow?',
        },
      ],
    });
    await dispatched;

    expect((await approvals.getByRunInterrupt(orgId, runId, 'perm/park/0'))?.status).toBe(
      'pending',
    );
    await runEvents.close();
  });
});
