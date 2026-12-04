import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStoreAdapter } from '../approvals/approval-store.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createApprovalReconcile } from './approval-reconcile.ts';

const home = mkdtempSync(join(tmpdir(), 'harnesys-approval-reconcile-terminal-'));
const provider = new SqlitePersistenceProvider(createTestLayout(home));
const transactions = new OrgTransactionStore(provider, new RecordingLogger());
const approvals = new ApprovalStoreAdapter(provider, transactions);
const events = new (class extends ApprovalEventsPort {
  subscribe(): () => void {
    return () => {};
  }
  emit(): void {}
})();

afterAll(() => {
  rmSync(home, { recursive: true, force: true });
});

async function seedCompletedRun(orgId: string, runId: string, threadId: string): Promise<void> {
  const now = new Date().toISOString();
  const agentId = `agent-${runId}`;
  const session = await provider.openOrg(orgId);
  await session.kysely
    .insertInto('agents')
    .values({
      id: agentId,
      org_id: orgId,
      name: agentId,
      role: 'worker',
      instructions: '',
      model: 'test',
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
      status: 'completed',
      created_at: now,
      updated_at: now,
    })
    .execute();
}

test('terminal-run cleanup pages through more than 50 pending approvals', async () => {
  const orgId = crypto.randomUUID();
  const total = 55;
  for (let index = 0; index < total; index += 1) {
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    await seedCompletedRun(orgId, runId, threadId);
    await approvals.request(orgId, {
      runId,
      agentId: `agent-${runId}`,
      threadId,
      interruptId: `perm/terminal/${index}`,
      kind: 'tool',
      question: 'allow?',
      options: ['approve', 'deny'],
      context: { source: 'permission' },
      targetActorId: null,
    });
  }
  const reconcile = createApprovalReconcile({
    provider,
    orgId,
    approvals,
    approvalEvents: events,
  });

  await reconcile.reconcile();
  await reconcile.reconcile();

  const rows = await approvals.list(orgId, { limit: 500 });
  expect(rows).toHaveLength(total);
  expect(rows.every((row) => row.status === 'cancelled')).toBe(true);
});
