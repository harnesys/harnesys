import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ApprovalRequestInput } from '../../domain/approval/approval.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ApprovalStoreAdapter } from './approval-store.adapter.ts';

function input(overrides: Partial<ApprovalRequestInput> = {}): ApprovalRequestInput {
  return {
    runId: crypto.randomUUID(),
    agentId: crypto.randomUUID(),
    threadId: crypto.randomUUID(),
    interruptId: 'perm/1/0',
    kind: 'tool',
    question: 'allow tool:write_file?',
    options: ['approve', 'approve_once', 'deny'],
    context: { source: 'permission', ops: ['tool:write_file'] },
    targetActorId: null,
    ...overrides,
  };
}

function changeInput(runId: string): ApprovalRequestInput {
  return input({
    runId,
    interruptId: crypto.randomUUID(),
    kind: 'agent_change',
    context: { source: 'agent_change' },
  });
}

describe('ApprovalStoreAdapter run scope', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-approvals-scope-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const store = new ApprovalStoreAdapter(provider, transactions);

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  test('change-set approvals of one run coexist instead of superseding each other', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const first = await store.request(orgId, changeInput(runId));
    const second = await store.request(orgId, changeInput(runId));
    expect((await store.get(orgId, first.id))?.status).toBe('pending');
    expect((await store.get(orgId, second.id))?.status).toBe('pending');
  });

  test('a change-set request leaves a pending park approval of the same run alone', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const park = await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    await store.request(orgId, changeInput(runId));
    expect((await store.get(orgId, park.id))?.status).toBe('pending');
  });

  test('markRunCancelled keeps asynchronous agent_change approvals pending', async () => {
    const orgId = crypto.randomUUID();
    const runId = crypto.randomUUID();
    const park = await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    const change = await store.request(orgId, changeInput(runId));
    const cancelled = await store.markRunCancelled(orgId, runId);
    expect(cancelled.map((row) => row.id)).toEqual([park.id]);
    expect((await store.get(orgId, park.id))?.status).toBe('cancelled');
    expect((await store.get(orgId, change.id))?.status).toBe('pending');
  });
});
