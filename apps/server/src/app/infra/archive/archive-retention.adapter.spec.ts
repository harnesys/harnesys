import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { type Kysely, sql } from 'kysely';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import {
  type ArchiveHarness,
  CUTOFF,
  createArchiveRetentionHarness,
  NOW,
  OLD,
  ORG,
  RECENT,
} from './archive-retention.adapter.fixture.ts';

describe('ArchiveRetentionAdapter', () => {
  let h: ArchiveHarness;

  beforeEach(async () => {
    h = await createArchiveRetentionHarness();
  });

  afterEach(() => {
    h.dispose();
  });

  test('lists only archived ids older than the cutoff', async () => {
    const { db, adapter } = h;
    await db
      .insertInto('threads')
      .values([
        {
          id: 't-old',
          org_id: ORG,
          title: 'old',
          archived_at: OLD,
          created_at: NOW,
          updated_at: NOW,
        },
        {
          id: 't-recent',
          org_id: ORG,
          title: 'recent',
          archived_at: RECENT,
          created_at: NOW,
          updated_at: NOW,
        },
        {
          id: 't-live',
          org_id: ORG,
          title: 'live',
          archived_at: null,
          created_at: NOW,
          updated_at: NOW,
        },
      ])
      .execute();
    await db
      .insertInto('dashboards')
      .values([
        { id: 'd-old', org_id: ORG, name: 'old', created_at: NOW, updated_at: NOW },
        { id: 'd-recent', org_id: ORG, name: 'recent', created_at: NOW, updated_at: NOW },
        { id: 'd-live', org_id: ORG, name: 'live', created_at: NOW, updated_at: NOW },
      ])
      .execute();
    await sql`UPDATE dashboards SET archived_at = ${OLD} WHERE id = 'd-old'`.execute(db);
    await sql`UPDATE dashboards SET archived_at = ${RECENT} WHERE id = 'd-recent'`.execute(db);
    await seedTrigger(db, `${ORG}/trigger-old`, OLD);
    await seedTrigger(db, `${ORG}/trigger-recent`, RECENT);

    expect(await adapter.listArchivedThreadIds(ORG, CUTOFF)).toEqual(['t-old']);
    expect(await adapter.listArchivedDashboardIds(ORG, CUTOFF)).toEqual(['d-old']);
    expect(await adapter.listArchivedTriggerInstanceIds(ORG, CUTOFF)).toEqual([
      `${ORG}/trigger-old`,
    ]);
  });

  test('purges archived inbox rows and notification delivery queue entries', async () => {
    const { db, adapter } = h;
    await db
      .insertInto('notifications')
      .values([
        {
          id: 'n-old',
          org_id: ORG,
          channel: 'inbox',
          title: 'old',
          text: 'old',
          created_at: NOW,
        },
        {
          id: 'n-recent',
          org_id: ORG,
          channel: 'inbox',
          title: 'recent',
          text: 'recent',
          created_at: NOW,
        },
        {
          id: 'n-live',
          org_id: ORG,
          channel: 'inbox',
          title: 'live',
          text: 'live',
          created_at: NOW,
        },
      ])
      .execute();
    await sql`UPDATE notifications SET archived_at = ${OLD} WHERE id = 'n-old'`.execute(db);
    await sql`UPDATE notifications SET archived_at = ${RECENT} WHERE id = 'n-recent'`.execute(db);
    await db
      .insertInto('actors')
      .values({
        id: 'a1',
        org_id: ORG,
        kind: 'user',
        ref_id: 'a1',
        display_name: 'Actor',
        status: 'active',
        listed: 1,
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();
    await db
      .insertInto('notification_delivery_queue')
      .values([
        {
          org_id: ORG,
          id: 'q-old',
          notification_id: 'n-old',
          delivery_key: 'k1',
          actor_id: 'a1',
          channel: 'inbox',
          snapshot_json: '{}',
          next_attempt_at: NOW,
          created_at: NOW,
        },
        {
          org_id: ORG,
          id: 'q-live',
          notification_id: 'n-live',
          delivery_key: 'k2',
          actor_id: 'a1',
          channel: 'inbox',
          snapshot_json: '{}',
          next_attempt_at: NOW,
          created_at: NOW,
        },
      ])
      .execute();
    await db
      .insertInto('approvals')
      .values([
        {
          id: 'a-old',
          org_id: ORG,
          run_id: 'run-1',
          agent_id: 'agent-1',
          thread_id: null,
          interrupt_id: 'i1',
          kind: 'tool_approval',
          question: 'q',
          options: '[]',
          created_at: NOW,
        },
        {
          id: 'a-recent',
          org_id: ORG,
          run_id: 'run-2',
          agent_id: 'agent-1',
          thread_id: null,
          interrupt_id: 'i2',
          kind: 'tool_approval',
          question: 'q',
          options: '[]',
          created_at: NOW,
        },
      ])
      .execute();
    await sql`UPDATE approvals SET archived_at = ${OLD} WHERE id = 'a-old'`.execute(db);
    await sql`UPDATE approvals SET archived_at = ${RECENT} WHERE id = 'a-recent'`.execute(db);

    expect(await adapter.purgeArchivedInbox(ORG, CUTOFF)).toEqual({
      notifications: 1,
      approvals: 1,
    });
    expect(await adapter.purgeArchivedInbox(ORG, CUTOFF)).toEqual({
      notifications: 0,
      approvals: 0,
    });
    expect(
      (await db.selectFrom('notifications').select('id').orderBy('id').execute()).map((r) => r.id),
    ).toEqual(['n-live', 'n-recent']);
    expect(
      (await db.selectFrom('approvals').select('id').orderBy('id').execute()).map((r) => r.id),
    ).toEqual(['a-recent']);
    expect(
      (await db.selectFrom('notification_delivery_queue').select('id').execute()).map((r) => r.id),
    ).toEqual(['q-live']);
  });
});

async function seedTrigger(db: Kysely<OrgDB>, id: string, archivedAt: string): Promise<void> {
  await db
    .insertInto('addon_trigger_instances')
    .values({
      id,
      org_id: ORG,
      addon_id: 'acme',
      trigger_id: 'feed',
      label: id,
      config_json: '{}',
      instructions: '',
      target_json: '{}',
      enabled: 0,
      once: 0,
      archived_at: archivedAt,
      archived_from_enabled: 1,
      client_key: null,
      created_by_user_id: null,
      created_at: NOW,
      updated_at: NOW,
    })
    .execute();
}
