import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ApprovalRequester } from '../../application/approvals/approval-request.service.ts';
import type { ApprovalEvent } from '../../domain/approval/approval-events.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStoreAdapter } from '../approvals/approval-store.adapter.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { createApprovalReconcile } from './approval-reconcile.ts';
import { requestRunParkApprovals } from './request-approval-for-park.ts';

const home = mkdtempSync(join(tmpdir(), 'harnesys-approval-reconcile-workflow-'));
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
      throw new Error(`approval ${result.id} missing`);
    }
    if (result.created) {
      events.emit(orgId, { type: 'requested', approval });
    }
    return { approval, created: result.created };
  },
};

afterAll(() => {
  rmSync(home, { recursive: true, force: true });
});

async function seedParkedRun(input: {
  orgId: string;
  runId: string;
  threadId: string;
  kind: 'workflow' | 'chat';
  askId: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const session = await provider.openOrg(input.orgId);
  const agentId = `agent-${input.runId}`;
  await session.kysely
    .insertInto('agents')
    .values({
      id: agentId,
      org_id: input.orgId,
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
      id: input.threadId,
      org_id: input.orgId,
      title: 'Thread',
      kind: input.kind,
      created_at: now,
      updated_at: now,
    })
    .execute();
  await session.kysely
    .insertInto('runs')
    .values({
      run_id: input.runId,
      org_id: input.orgId,
      thread_id: input.threadId,
      agent_id: agentId,
      agent_name: 'Agent',
      status: 'needs_input',
      created_at: now,
      updated_at: now,
    })
    .execute();
  await session.kysely
    .insertInto('run_events')
    .values({
      org_id: input.orgId,
      thread_id: input.threadId,
      thread_seq: 1,
      run_id: input.runId,
      seq: 1,
      type: 'ask',
      timestamp: 1,
      metadata: JSON.stringify({
        askId: input.askId,
        source: 'permission',
        prompt: 'allow read /etc/hostname?',
      }),
    })
    .execute();
}

describe('approval guards for hidden workflow threads', () => {
  test('reconcile neither restores nor keeps pending approvals for workflow step runs', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const askId = 'perm/wf/0';
    await seedParkedRun({ orgId, runId, threadId, kind: 'workflow', askId });
    const reconcile = createApprovalReconcile({
      provider,
      orgId,
      approvals,
      approvalRequests: requests,
      approvalEvents: events,
    });

    await reconcile.reconcile();
    expect(await approvals.getByRunInterrupt(orgId, runId, askId)).toBeNull();

    const stale = await approvals.request(orgId, {
      runId,
      agentId: `agent-${runId}`,
      threadId,
      interruptId: askId,
      kind: 'file_access',
      question: 'allow read /etc/hostname?',
      options: ['deny', 'approve_once', 'approve'],
      context: { source: 'permission' },
      targetActorId: null,
    });
    await reconcile.reconcile();
    expect((await approvals.get(orgId, stale.id))?.status).toBe('cancelled');
  });

  test('local park dispatch creates no approval for a workflow step thread', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const askId = 'perm/wf/local';
    await seedParkedRun({ orgId, runId, threadId, kind: 'workflow', askId });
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
          prompt: 'allow read /etc/hostname?',
        },
      ],
    });

    expect(await approvals.getByRunInterrupt(orgId, runId, askId)).toBeNull();
    expect(emitted.filter((type) => type === 'requested').length).toBe(before);
  });

  test('regular chat threads still create park approvals', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const threadId = crypto.randomUUID();
    const askId = 'perm/chat/0';
    await seedParkedRun({ orgId, runId, threadId, kind: 'chat', askId });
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
          prompt: 'allow read /etc/hostname?',
        },
      ],
    });
    expect((await approvals.getByRunInterrupt(orgId, runId, askId))?.status).toBe('pending');
  });
});
