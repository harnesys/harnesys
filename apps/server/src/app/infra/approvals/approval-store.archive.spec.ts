import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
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

describe('ApprovalStoreAdapter archive', () => {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-approvals-archive-'));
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
        id: 'actor-1',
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

  test('archive hides approvals by default, includeArchived returns all, and unarchive restores', async () => {
    const active = await store.request(orgId, input({ interruptId: 'perm/archive/0' }));
    const archived = await store.request(orgId, input({ interruptId: 'perm/archive/1' }));

    const stamped = await store.setArchived(orgId, archived.id, true);
    expect(stamped?.archivedAt).toEqual(expect.any(String));
    expect(stamped?.status).toBe('pending');
    expect((await store.get(orgId, archived.id))?.archivedAt).toBe(stamped?.archivedAt ?? null);

    expect((await store.list(orgId)).map((row) => row.id)).toEqual([active.id]);
    expect((await store.list(orgId, { archived: true })).map((row) => row.id)).toEqual([
      archived.id,
    ]);
    expect(
      (await store.list(orgId, { includeArchived: true })).map((row) => row.id).sort(),
    ).toEqual([active.id, archived.id].sort());

    const stamp = stamped?.archivedAt ?? '';
    await Bun.sleep(5);
    expect((await store.setArchived(orgId, archived.id, true))?.archivedAt).toBe(stamp);

    const restored = await store.setArchived(orgId, archived.id, false);
    expect(restored?.archivedAt).toBeNull();
    expect((await store.list(orgId)).map((row) => row.id).sort()).toEqual(
      [active.id, archived.id].sort(),
    );

    const decided = await store.decide(orgId, {
      approvalId: archived.id,
      decision: 'approve',
      surface: 'web',
      decidedByActorId: 'actor-1',
    });
    expect(decided).toEqual({ winner: true, status: 'approved' });
    await store.setArchived(orgId, archived.id, true);
    expect((await store.list(orgId, { archived: true })).map((row) => row.id)).toEqual([
      archived.id,
    ]);
    expect(await store.setArchived(orgId, crypto.randomUUID(), true)).toBeNull();
  });
});
