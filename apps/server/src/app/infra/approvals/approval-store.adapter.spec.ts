import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApprovalNotFoundException } from '../../domain/approval/approval.error.ts';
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
    question: 'allow fs.write?',
    options: ['approve', 'approve_once', 'deny'],
    context: { source: 'permission', ops: ['fs.write'] },
    ...overrides,
  };
}

describe('ApprovalStoreAdapter decisionSeq fencing', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-approvals-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  let orgId = '';
  let store: ApprovalStoreAdapter;

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(() => {
    orgId = crypto.randomUUID();
    store = new ApprovalStoreAdapter(provider, transactions);
  });

  test('double decide converges once', async () => {
    const req = input();
    const { id } = await store.request(orgId, req);
    const first = await store.decide(orgId, {
      approvalId: id,
      decision: 'approve',
      surface: 'web',
    });
    const second = await store.decide(orgId, {
      approvalId: id,
      decision: 'deny',
      surface: 'telegram',
    });
    expect(first).toEqual({ winner: true, status: 'approved' });
    expect(second).toEqual({ winner: false, status: 'approved' });
    const row = await store.get(orgId, id);
    expect(row?.status).toBe('approved');
    expect(row?.decisionSeq).toBe(1);
  });

  test('two concurrent resolvers produce exactly one winner', async () => {
    const { id } = await store.request(orgId, input());
    const results = await Promise.all([
      store.decide(orgId, { approvalId: id, decision: 'approve', surface: 'web' }),
      store.decide(orgId, { approvalId: id, decision: 'deny', surface: 'telegram' }),
    ]);
    expect(results.filter((result) => result.winner)).toHaveLength(1);
    const row = await store.get(orgId, id);
    expect(row?.decisionSeq).toBe(1);
    expect(row?.resumeState).toBe('decided');
  });

  test('the table carries no ttl column — nothing promises expiration', async () => {
    const { id } = await store.request(orgId, input());
    const row = await store.get(orgId, id);
    expect(row).not.toBeNull();
    expect(Object.keys(row ?? {}).some((key) => key.toLowerCase().includes('ttl'))).toBe(false);
  });

  test('decide on an unknown approval reports not found instead of a fake expiry', async () => {
    await expect(
      store.decide(orgId, {
        approvalId: crypto.randomUUID(),
        decision: 'approve',
        surface: 'web',
      }),
    ).rejects.toThrow(ApprovalNotFoundException);
  });

  test('repeated request for same park returns same id', async () => {
    const req = input();
    const first = await store.request(orgId, req);
    const second = await store.request(orgId, req);
    expect(second.id).toBe(first.id);
    expect(await store.list(orgId)).toHaveLength(1);
  });

  test('request with new interruptId supersedes pending approval of same run', async () => {
    const runId = crypto.randomUUID();
    const first = await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    const second = await store.request(orgId, input({ runId, interruptId: 'perm/2/0' }));
    expect(second.id).not.toBe(first.id);
    expect((await store.get(orgId, first.id))?.status).toBe('superseded');
    expect((await store.get(orgId, second.id))?.status).toBe('pending');
    expect((await store.get(orgId, first.id))?.decisionSeq).toBe(0);
  });

  test('winner decision stores note and override; seq counts only winners', async () => {
    const runId = crypto.randomUUID();
    const { id } = await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    await store.decide(orgId, { approvalId: id, decision: 'deny', surface: 'web' });
    const decided = await store.decide(orgId, {
      approvalId: id,
      decision: 'approve',
      surface: 'web',
      note: 'ok',
    });
    expect(decided.winner).toBe(false);
    const winner = await store.request(orgId, input({ runId, interruptId: 'perm/3/0' }));
    await store.decide(orgId, {
      approvalId: winner.id,
      decision: 'approve',
      surface: 'web',
      note: 'go',
    });
    const row = await store.get(orgId, winner.id);
    expect(row?.decisionSeq).toBe(1);
    expect(row?.context).toMatchObject({ note: 'go', override: { ops: ['fs.write'] } });
  });

  test('getByRunInterrupt returns pending row for matching run and interruptId', async () => {
    const runId = crypto.randomUUID();
    const { id } = await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    const found = await store.getByRunInterrupt(orgId, runId, 'perm/1/0');
    expect(found?.id).toBe(id);
    expect(found?.status).toBe('pending');
  });

  test('getByRunInterrupt returns null when interruptId does not match', async () => {
    const runId = crypto.randomUUID();
    await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    const found = await store.getByRunInterrupt(orgId, runId, 'perm/2/0');
    expect(found).toBeNull();
  });

  test('getByRunInterrupt returns null when approval is not pending', async () => {
    const runId = crypto.randomUUID();
    const { id } = await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    await store.decide(orgId, { approvalId: id, decision: 'deny', surface: 'web' });
    const found = await store.getByRunInterrupt(orgId, runId, 'perm/1/0');
    expect(found).toBeNull();
  });

  test('markRunCancelled closes only pending rows of the run', async () => {
    const runId = crypto.randomUUID();
    const decided = await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    await store.decide(orgId, { approvalId: decided.id, decision: 'approve', surface: 'web' });
    const pending = await store.request(orgId, input({ runId, interruptId: 'perm/2/0' }));
    const cancelled = await store.markRunCancelled(orgId, runId);
    expect(cancelled.map((row) => row.id)).toEqual([pending.id]);
    expect((await store.get(orgId, pending.id))?.status).toBe('cancelled');
    expect((await store.get(orgId, decided.id))?.status).toBe('approved');
  });

  test('listResumable and markResumeApplied follow the decided state', async () => {
    const { id } = await store.request(orgId, input());
    await store.decide(orgId, { approvalId: id, decision: 'approve', surface: 'web' });
    const future = new Date(Date.now() + 60_000).toISOString();
    const resumable = await store.listResumable(orgId, future, 10);
    expect(resumable.map((row) => row.id)).toEqual([id]);
    const applied = await store.markResumeApplied(orgId, id);
    expect(applied?.resumeState).toBe('applied');
    expect(await store.listResumable(orgId, future, 10)).toEqual([]);
  });
});
