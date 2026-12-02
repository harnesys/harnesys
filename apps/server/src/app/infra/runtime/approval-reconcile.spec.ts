import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunRecord } from 'harnesys';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStoreAdapter } from '../approvals/approval-store.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createApprovalReconcile } from './approval-reconcile.ts';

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
    emit(_orgId: string, event: { type: string }): void {
      emitted.push(event.type);
    }
  })();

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
    });

    const reconcile = createApprovalReconcile({
      provider,
      orgId,
      approvals,
      approvalEvents: events,
    });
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
    const reconcile = createApprovalReconcile({ provider, orgId, approvals });
    await reconcile.reconcile();
    const shouldReap = await reconcile.shouldReap({ runId, threadId } as RunRecord);
    expect(shouldReap).toBe(false);
  });
});
