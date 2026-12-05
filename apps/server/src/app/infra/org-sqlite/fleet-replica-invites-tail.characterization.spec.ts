import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  bindOrgTransactions,
  unbindOrgTransactions,
} from '../../domain/persistence/transaction-context.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import {
  type FleetHarness,
  fleetPostgresHarness,
  fleetSqliteHarness,
  RUN_POSTGRES,
  snapshotAt,
  tempFleetHome,
} from './fleet-adapters.fixture.ts';
import { InviteRepositoryAdapter } from './invite-repository.adapter.ts';
import { ManagerTailAdapter } from './manager-tail.adapter.ts';
import { OrgExecutionReplicaAdapter } from './org-execution-replica.adapter.ts';

const HOME = tempFleetHome('replica-invites-tail');
const NOW = '2026-12-02T00:00:00.000Z';
const TOMORROW = '2026-12-03T00:00:00.000Z';

function replicaInvitesTailSuite(createHarness: () => FleetHarness): void {
  let harness: FleetHarness;
  let replica: OrgExecutionReplicaAdapter;
  let invites: InviteRepositoryAdapter;
  let tail: ManagerTailAdapter;
  const orgIds: string[] = [];

  async function org(label: string): Promise<string> {
    const orgId = await harness.createOrg(label);
    orgIds.push(orgId);
    return orgId;
  }

  beforeAll(() => {
    harness = createHarness();
    bindOrgTransactions(new OrgTransactionStore(harness.provider, harness.logger));
    replica = new OrgExecutionReplicaAdapter(harness.provider);
    invites = new InviteRepositoryAdapter(harness.provider);
    tail = new ManagerTailAdapter(harness.provider);
  });

  afterAll(async () => {
    unbindOrgTransactions();
    await harness.cleanup(orgIds);
  });

  test('an accepted execution replica roundtrips and tracks the accepted revision', async () => {
    const orgId = await org('replica');
    const applied = await replica.apply(orgId, snapshotAt(7));
    expect(applied).toMatchObject({ status: 'accepted', revision: 7 });
    expect((await replica.get(orgId))?.revision).toBe(7);
    expect(await replica.acceptedRevision(orgId)).toBe(7);
    expect(await replica.isCompatible(orgId)).toBe(true);
    expect(await replica.isReadyForRevision(orgId, 7)).toBe(true);
    expect(await replica.isReadyForRevision(orgId, 6)).toBe(false);

    await replica.apply(orgId, { ...snapshotAt(8), schemaVersion: 99 as never });
    expect(await replica.get(orgId)).toBeNull();
    expect(await replica.acceptedRevision(orgId)).toBeNull();
    expect(await replica.isCompatible(orgId)).toBe(false);
  });

  test('replica rows are per org', async () => {
    const orgA = await org('replica-a');
    const orgB = await org('replica-b');
    await replica.apply(orgA, snapshotAt(1));
    await replica.apply(orgB, snapshotAt(2));
    expect((await replica.get(orgA))?.revision).toBe(1);
    expect((await replica.get(orgB))?.revision).toBe(2);
  });

  test('invite accept is conditional and revoke consumes an unused invite once', async () => {
    const orgId = await org('invites');
    await invites.insert(orgId, {
      id: 'invite-1',
      code: 'CODE-1',
      nodeName: 'worker-1',
      expiresAt: TOMORROW,
      createdAt: NOW,
    });
    expect(await invites.findByCode(orgId, 'CODE-1')).toMatchObject({ id: 'invite-1' });
    expect((await invites.listActive(orgId, NOW)).map((row) => row.id)).toEqual(['invite-1']);

    const [first, second] = await Promise.all([
      invites.markUsed(orgId, 'invite-1', NOW),
      invites.markUsed(orgId, 'invite-1', NOW),
    ]);
    expect([first, second].filter((value) => value)).toHaveLength(1);
    expect(await invites.markUsed(orgId, 'invite-1', NOW)).toBe(false);
    expect(await invites.listActive(orgId, NOW)).toEqual([]);

    await invites.insert(orgId, {
      id: 'invite-2',
      code: 'CODE-2',
      nodeName: 'worker-2',
      expiresAt: TOMORROW,
      createdAt: NOW,
    });
    expect(await invites.revoke(orgId, 'invite-2', NOW)).toBe(true);
    expect(await invites.revoke(orgId, 'invite-2', NOW)).toBe(false);
  });

  test('an expired invite cannot be consumed', async () => {
    const orgId = await org('invite-expired');
    await invites.insert(orgId, {
      id: 'invite-expired',
      code: 'CODE-EXPIRED',
      nodeName: 'worker-1',
      expiresAt: '2026-12-01T00:00:00.000Z',
      createdAt: '2026-11-30T00:00:00.000Z',
    });
    expect(await invites.markUsed(orgId, 'invite-expired', NOW)).toBe(false);
  });

  test('the same invite id and code stay isolated between orgs', async () => {
    const orgA = await org('invites-a');
    const orgB = await org('invites-b');
    for (const orgId of [orgA, orgB]) {
      await invites.insert(orgId, {
        id: 'invite-shared',
        code: 'CODE-SHARED',
        nodeName: 'worker',
        expiresAt: TOMORROW,
        createdAt: NOW,
      });
    }
    expect(await invites.markUsed(orgA, 'invite-shared', NOW)).toBe(true);
    expect((await invites.findByCode(orgA, 'CODE-SHARED'))?.usedAt).toBe(NOW);
    expect((await invites.findByCode(orgB, 'CODE-SHARED'))?.usedAt).toBeNull();
  });

  test('manager tail reads the journal by org and excludes stream deltas', async () => {
    const orgA = await org('tail-a');
    const orgB = await org('tail-b');
    await insertThread(orgA, 'thread-a');
    await insertThread(orgB, 'thread-b');
    await insertEvent({
      orgId: orgA,
      threadId: 'thread-a',
      threadSeq: 1,
      type: 'user',
      seq: 1,
      metadata: { text: 'a' },
    });
    await insertEvent({
      orgId: orgA,
      threadId: 'thread-a',
      threadSeq: 2,
      type: 'text-delta',
      seq: 2,
      metadata: { text: 'chunk' },
    });
    await insertEvent({
      orgId: orgA,
      threadId: 'thread-a',
      threadSeq: 3,
      type: 'run.completed',
      seq: 3,
      metadata: { text: 'done' },
    });
    await insertEvent({
      orgId: orgB,
      threadId: 'thread-b',
      threadSeq: 1,
      type: 'user',
      seq: 1,
      metadata: { text: 'b' },
    });

    const items = await tail.tail(orgA, 'thread-a', 10);
    expect(items.map((item) => item.kind)).toEqual(['user', 'run.completed']);
    expect(items.map((item) => item.preview)).toEqual(['a', 'done']);
    expect(await tail.tail(orgA, 'thread-b', 10)).toEqual([]);
    expect((await tail.tail(orgB, 'thread-b', 10)).map((item) => item.preview)).toEqual(['b']);
  });

  async function insertThread(orgId: string, threadId: string): Promise<void> {
    const session = await harness.provider.openOrg(orgId);
    await session.kysely
      .insertInto('threads')
      .values({
        id: threadId,
        org_id: orgId,
        title: threadId,
        auto_reply_agent_id: null,
        parent_thread_id: null,
        fork_at: null,
        issue_id: null,
        run_profile_id: null,
        run_directory: null,
        workspace_ref: null,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
  }

  async function insertEvent(input: {
    orgId: string;
    threadId: string;
    threadSeq: number;
    type: string;
    seq: number;
    metadata: Record<string, unknown>;
  }): Promise<void> {
    const { orgId, threadId, threadSeq, type, seq, metadata } = input;
    const session = await harness.provider.openOrg(orgId);
    await session.kysely
      .insertInto('run_events')
      .values({
        org_id: orgId,
        thread_id: threadId,
        thread_seq: threadSeq,
        run_id: null,
        seq,
        type,
        timestamp: Date.parse('2026-12-02T00:00:00.000Z') + threadSeq,
        metadata: JSON.stringify(metadata),
        client_event_id: null,
      })
      .execute();
  }
}

describe('fleet replica, invites and manager tail on SQLite', () => {
  replicaInvitesTailSuite(() => fleetSqliteHarness(HOME));
});

const describePostgres = RUN_POSTGRES ? describe : describe.skip;
describePostgres('fleet replica, invites and manager tail on Postgres', () => {
  replicaInvitesTailSuite(fleetPostgresHarness);
});
