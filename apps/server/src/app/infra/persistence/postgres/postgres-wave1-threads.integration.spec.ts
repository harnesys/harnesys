import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { uniqueId } from './postgres-persistence-provider.fixture.ts';
import { WAVE1_ROUNDTRIP_NOW, Wave1RoundTripHarness } from './postgres-wave1-roundtrip.fixture.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres('Wave 1 threads and notifications on Postgres', () => {
  const harness = new Wave1RoundTripHarness(DATABASE_URL);

  beforeAll(async () => {
    await harness.open();
  });

  afterAll(async () => {
    await harness.close();
  });

  test('round-trips thread members, read state and queue mention ids', async () => {
    const db = harness.session.kysely;
    const { orgId, userActorId, agentActorId, threadId } = harness.ids;
    await db
      .insertInto('thread_members')
      .values([
        {
          org_id: orgId,
          thread_id: threadId,
          actor_id: userActorId,
          role: 'owner',
          joined_at: WAVE1_ROUNDTRIP_NOW,
        },
        {
          org_id: orgId,
          thread_id: threadId,
          actor_id: agentActorId,
          role: 'member',
          joined_at: WAVE1_ROUNDTRIP_NOW,
        },
      ])
      .execute();
    await db
      .insertInto('thread_read_states')
      .values({
        org_id: orgId,
        thread_id: threadId,
        actor_id: userActorId,
        last_seen_at: WAVE1_ROUNDTRIP_NOW,
        muted_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    const itemId = uniqueId('wave1-queue');
    await db
      .insertInto('thread_message_queue')
      .values({
        item_id: itemId,
        org_id: orgId,
        thread_id: threadId,
        thread_seq: null,
        target_agent_id: null,
        text: 'round-trip mention',
        attachments: null,
        origin: null,
        client_event_id: null,
        mode: null,
        quote: null,
        mentioned_actor_ids: JSON.stringify([userActorId, agentActorId]),
        target_run_id: null,
        queued_at: WAVE1_ROUNDTRIP_NOW,
        delivered_at: null,
      })
      .execute();

    const members = await db
      .selectFrom('thread_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .orderBy('role')
      .execute();
    expect(members.map((row) => [row.actor_id, row.role])).toEqual([
      [agentActorId, 'member'],
      [userActorId, 'owner'],
    ]);

    const readState = await db
      .selectFrom('thread_read_states')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .executeTakeFirstOrThrow();
    expect(readState).toMatchObject({
      actor_id: userActorId,
      last_seen_at: WAVE1_ROUNDTRIP_NOW,
      muted_at: WAVE1_ROUNDTRIP_NOW,
    });

    const queue = await db
      .selectFrom('thread_message_queue')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('item_id', '=', itemId)
      .executeTakeFirstOrThrow();
    expect(queue.mentioned_actor_ids).toBe(JSON.stringify([userActorId, agentActorId]));
  });

  test('round-trips notification and approval actor columns', async () => {
    const db = harness.session.kysely;
    const { orgId, userActorId, agentId, threadId, issueId } = harness.ids;
    const notificationId = uniqueId('wave1-notification');
    await db
      .insertInto('notifications')
      .values({
        id: notificationId,
        org_id: orgId,
        channel: 'inbox',
        title: 'Wave 1 notification',
        text: 'round-trip',
        fields_json: '[]',
        read_at: null,
        created_at: WAVE1_ROUNDTRIP_NOW,
        source_instance_id: null,
        recipient_actor_id: userActorId,
        kind: 'assignment',
        source_kind: 'issue',
        source_id: issueId,
        dedupe_key: 'assignment:wave1',
        delivered_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    const approvalId = uniqueId('wave1-approval');
    await db
      .insertInto('approvals')
      .values({
        id: approvalId,
        org_id: orgId,
        run_id: uniqueId('wave1-run'),
        agent_id: agentId,
        thread_id: threadId,
        interrupt_id: uniqueId('wave1-interrupt'),
        kind: 'permission',
        question: 'Allow?',
        options: '["approve","deny"]',
        context: '{}',
        status: 'approved',
        decided_by: 'web',
        decided_at: WAVE1_ROUNDTRIP_NOW,
        decision_seq: 1,
        resume_state: 'applied',
        created_at: WAVE1_ROUNDTRIP_NOW,
        target_actor_id: userActorId,
        decided_by_actor_id: userActorId,
      })
      .execute();

    const notification = await db
      .selectFrom('notifications')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', notificationId)
      .executeTakeFirstOrThrow();
    expect(notification).toMatchObject({
      recipient_actor_id: userActorId,
      kind: 'assignment',
      source_kind: 'issue',
      source_id: issueId,
      dedupe_key: 'assignment:wave1',
      delivered_at: WAVE1_ROUNDTRIP_NOW,
      read_at: null,
    });

    const approval = await db
      .selectFrom('approvals')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', approvalId)
      .executeTakeFirstOrThrow();
    expect(approval).toMatchObject({
      target_actor_id: userActorId,
      decided_by_actor_id: userActorId,
      status: 'approved',
      decision_seq: 1,
      resume_state: 'applied',
    });
  });
});
