import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  createPassHarness,
  PASS_AGENT_NAME,
  PASS_ORG_ID,
  PASS_STAMP,
  PASS_THREAD_ID,
  type PassHarness,
} from './agent-memory-pass.fixture.ts';

describe('AgentMemoryPassAdapter.threadRunRatings', () => {
  let pass: PassHarness;

  beforeEach(async () => {
    pass = await createPassHarness();
  });

  afterEach(() => {
    pass.harness.dispose();
  });

  test('aggregates likes and dislikes per run for the requested agent only', async () => {
    const db = pass.session.kysely;
    await db
      .insertInto('agents')
      .values([
        {
          id: 'agent-1',
          org_id: PASS_ORG_ID,
          name: PASS_AGENT_NAME,
          role: 'worker',
          instructions: '',
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
        {
          id: 'agent-2',
          org_id: PASS_ORG_ID,
          name: 'agent-2',
          role: 'worker',
          instructions: '',
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
      ])
      .execute();
    await db
      .insertInto('threads')
      .values({
        id: PASS_THREAD_ID,
        org_id: PASS_ORG_ID,
        title: 'thread',
        created_at: PASS_STAMP,
        updated_at: PASS_STAMP,
      })
      .execute();
    await db
      .insertInto('actors')
      .values([
        {
          id: 'rater-1',
          org_id: PASS_ORG_ID,
          kind: 'user',
          ref_id: 'user-1',
          display_name: 'Rater 1',
          status: 'active',
          listed: 1,
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
        {
          id: 'rater-2',
          org_id: PASS_ORG_ID,
          kind: 'user',
          ref_id: 'user-2',
          display_name: 'Rater 2',
          status: 'active',
          listed: 1,
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
      ])
      .execute();
    await db
      .insertInto('runs')
      .values([
        {
          run_id: 'run-1',
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          agent_id: 'agent-1',
          agent_name: PASS_AGENT_NAME,
          status: 'completed',
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
        {
          run_id: 'run-2',
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          agent_id: 'agent-2',
          agent_name: 'agent-2',
          status: 'completed',
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
      ])
      .execute();
    await db
      .insertInto('run_events')
      .values([
        {
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          thread_seq: 1,
          run_id: 'run-1',
          seq: 1,
          type: 'run.completed',
          timestamp: 1,
        },
        {
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          thread_seq: 2,
          run_id: 'run-1',
          seq: 2,
          type: 'run.completed',
          timestamp: 2,
        },
        {
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          thread_seq: 3,
          run_id: 'run-2',
          seq: 1,
          type: 'run.completed',
          timestamp: 3,
        },
      ])
      .execute();
    await db
      .insertInto('thread_message_ratings')
      .values([
        {
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          thread_seq: 1,
          actor_id: 'rater-1',
          value: 1,
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
        {
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          thread_seq: 1,
          actor_id: 'rater-2',
          value: 1,
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
        {
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          thread_seq: 2,
          actor_id: 'rater-1',
          value: 0,
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
        {
          org_id: PASS_ORG_ID,
          thread_id: PASS_THREAD_ID,
          thread_seq: 3,
          actor_id: 'rater-1',
          value: 1,
          created_at: PASS_STAMP,
          updated_at: PASS_STAMP,
        },
      ])
      .execute();

    expect(await pass.adapter.threadRunRatings(PASS_ORG_ID, PASS_THREAD_ID, 'agent-1')).toEqual([
      { runId: 'run-1', likes: 2, dislikes: 1 },
    ]);
  });
});
