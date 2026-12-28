import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ApprovalPublicSchema } from '@harnesys/contracts';
import { toApprovalPublic } from '../../application/approvals/approval.helpers.ts';
import { ApprovalNotFoundException } from '../../domain/approval/approval.error.ts';
import type { ApprovalRequestInput } from '../../domain/approval/approval.ts';
import { createTestLayout } from '../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { deferred } from '../persistence/transaction/org-transaction.fixture.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { ApprovalStoreAdapter } from './approval-store.adapter.ts';

const ACTOR_ID = 'actor-1';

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

describe('ApprovalStoreAdapter decisionSeq fencing', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-approvals-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  let orgId = '';
  let store: ApprovalStoreAdapter;

  afterAll(() => {
    rmSync(home, { recursive: true, force: true });
  });

  beforeEach(async () => {
    orgId = crypto.randomUUID();
    store = new ApprovalStoreAdapter(provider, transactions);
    const session = await provider.openOrg(orgId);
    const now = new Date().toISOString();
    await session.kysely
      .insertInto('actors')
      .values({
        id: ACTOR_ID,
        org_id: orgId,
        kind: 'user',
        ref_id: 'user-1',
        display_name: 'User One',
        handle: null,
        avatar: null,
        color: null,
        status: 'active',
        listed: 1,
        created_at: now,
        updated_at: now,
      })
      .execute();
  });

  test('double decide converges once', async () => {
    const req = input();
    const { id } = await store.request(orgId, req);
    const first = await store.decide(orgId, {
      approvalId: id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: 'actor-1',
    });
    const second = await store.decide(orgId, {
      approvalId: id,
      decision: 'deny',
      surface: 'telegram',
      decidedByActorId: 'actor-1',
    });
    expect(first).toEqual({ winner: true, status: 'approved' });
    expect(second).toEqual({ winner: false, status: 'approved' });
    const row = await store.get(orgId, id);
    expect(row?.status).toBe('approved');
    expect(row?.decidedByActorId).toBe('actor-1');
    expect(row?.decisionSeq).toBe(1);
  });

  test('two concurrent resolvers produce exactly one winner', async () => {
    const { id } = await store.request(orgId, input());
    const results = await Promise.all([
      store.decide(orgId, {
        approvalId: id,
        decision: 'approve',
        surface: 'web',
        decidedByActorId: 'actor-1',
      }),
      store.decide(orgId, {
        approvalId: id,
        decision: 'deny',
        surface: 'telegram',
        decidedByActorId: 'actor-1',
      }),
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
        decidedByActorId: 'actor-1',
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

  test('a cancelled approval does not block a fresh request for the same park', async () => {
    const runId = crypto.randomUUID();
    const req = input({ runId, interruptId: 'perm/1/0' });
    const first = await store.request(orgId, req);
    await store.markRunCancelled(orgId, runId);
    const second = await store.request(orgId, req);
    expect(second.id).not.toBe(first.id);
    expect((await store.get(orgId, first.id))?.status).toBe('superseded');
    expect((await store.get(orgId, second.id))?.status).toBe('pending');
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
    await store.decide(orgId, {
      approvalId: id,
      decision: 'deny',
      surface: 'web',
      decidedByActorId: 'actor-1',
    });
    const decided = await store.decide(orgId, {
      approvalId: id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: 'actor-1',
      note: 'ok',
    });
    expect(decided.winner).toBe(false);
    const winner = await store.request(orgId, input({ runId, interruptId: 'perm/3/0' }));
    await store.decide(orgId, {
      approvalId: winner.id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: 'actor-1',
      note: 'go',
    });
    const row = await store.get(orgId, winner.id);
    expect(row?.decisionSeq).toBe(1);
    expect(row?.context).toMatchObject({ note: 'go', override: { ops: ['tool:write_file'] } });
  });

  test('budget and file context survive the store and the public mapper', async () => {
    const budget = { kind: 'steps' as const, limit: 40, used: 40, defaultExtend: 10 };
    const file = {
      host: 'host-1',
      canonicalPath: '/w/keep.ts',
      requestedPath: 'keep.ts',
      action: 'edit' as const,
      runtime: 'host' as const,
    };
    const { id } = await store.request(
      orgId,
      input({ kind: 'spend', context: { source: 'budget', budget, file } }),
    );
    const row = await store.get(orgId, id);
    if (row === null) {
      throw new Error('approval missing after request');
    }
    const publicRow = ApprovalPublicSchema.parse(toApprovalPublic(row));
    expect(publicRow.context.budget).toEqual(budget);
    expect(publicRow.context.file).toEqual(file);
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
    await store.decide(orgId, {
      approvalId: id,
      decision: 'deny',
      surface: 'web',
      decidedByActorId: 'actor-1',
    });
    const found = await store.getByRunInterrupt(orgId, runId, 'perm/1/0');
    expect(found).toBeNull();
    const latest = await store.findLatestByRunInterrupt(orgId, runId, 'perm/1/0');
    expect(latest?.id).toBe(id);
    expect(latest?.status).toBe('denied');
  });

  test('markRunCancelled closes only pending rows of the run', async () => {
    const runId = crypto.randomUUID();
    const decided = await store.request(orgId, input({ runId, interruptId: 'perm/1/0' }));
    await store.decide(orgId, {
      approvalId: decided.id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: 'actor-1',
    });
    const pending = await store.request(orgId, input({ runId, interruptId: 'perm/2/0' }));
    const cancelled = await store.markRunCancelled(orgId, runId);
    expect(cancelled.map((row) => row.id)).toEqual([pending.id]);
    expect((await store.get(orgId, pending.id))?.status).toBe('cancelled');
    expect((await store.get(orgId, pending.id))?.decidedBy).toBe('system');
    expect((await store.get(orgId, pending.id))?.decidedByActorId).toBeNull();
    expect((await store.get(orgId, decided.id))?.status).toBe('approved');
  });

  test('listResumable and markResumeApplied follow the decided state', async () => {
    const { id } = await store.request(orgId, input());
    await store.decide(orgId, {
      approvalId: id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: 'actor-1',
    });
    const future = new Date(Date.now() + 60_000).toISOString();
    const resumable = await store.listResumable(orgId, future, 10);
    expect(resumable.map((row) => row.id)).toEqual([id]);
    const applied = await store.markResumeApplied(orgId, id);
    expect(applied?.resumeState).toBe('applied');
    expect(await store.listResumable(orgId, future, 10)).toEqual([]);
  });

  test('resume writes outside a transaction wait for the held org transaction', async () => {
    const cancelledRunId = crypto.randomUUID();
    const appliedRunId = crypto.randomUUID();
    const resumeCancelledRunId = crypto.randomUUID();
    const cancelled = await store.request(
      orgId,
      input({ runId: cancelledRunId, interruptId: 'perm/1/0' }),
    );
    const applied = await store.request(
      orgId,
      input({ runId: appliedRunId, interruptId: 'perm/2/0' }),
    );
    const resumeCancelled = await store.request(
      orgId,
      input({ runId: resumeCancelledRunId, interruptId: 'perm/3/0' }),
    );
    await store.decide(orgId, {
      approvalId: applied.id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: 'actor-1',
    });
    await store.decide(orgId, {
      approvalId: resumeCancelled.id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: 'actor-1',
    });

    const started = deferred();
    const release = deferred();
    const holding = transactions.runInTransaction(orgId, async () => {
      started.resolve();
      await release.promise;
    });
    await started.promise;

    let settled = 0;
    const errors: unknown[] = [];
    const track = <T>(work: Promise<T>): Promise<T | null> =>
      work.then(
        (value) => {
          settled += 1;
          return value;
        },
        (error: unknown) => {
          settled += 1;
          errors.push(error);
          return null;
        },
      );
    const cancelledPromise = track(store.markRunCancelled(orgId, cancelledRunId));
    const appliedPromise = track(store.markResumeApplied(orgId, applied.id));
    const resumeCancelledPromise = track(store.markResumeCancelled(orgId, resumeCancelled.id));
    await Bun.sleep(20);
    expect(settled).toBe(0);

    release.resolve();
    await holding;
    const cancelledRows = await cancelledPromise;
    const appliedRow = await appliedPromise;
    const resumeCancelledRow = await resumeCancelledPromise;

    expect(errors).toEqual([]);
    expect(cancelledRows?.map((row) => row.id)).toEqual([cancelled.id]);
    expect(appliedRow?.resumeState).toBe('applied');
    expect(resumeCancelledRow?.status).toBe('cancelled');
    expect(resumeCancelledRow?.resumeState).toBe('applied');
  });
});
