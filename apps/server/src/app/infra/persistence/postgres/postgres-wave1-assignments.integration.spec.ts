import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { uniqueId } from './postgres-persistence-provider.fixture.ts';
import { WAVE1_ROUNDTRIP_NOW, Wave1RoundTripHarness } from './postgres-wave1-roundtrip.fixture.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres('Wave 1 assignments on Postgres', () => {
  const harness = new Wave1RoundTripHarness(DATABASE_URL);

  beforeAll(async () => {
    await harness.open();
  });

  afterAll(async () => {
    await harness.close();
  });

  test('round-trips actors, unit membership and the assignment ledger', async () => {
    const db = harness.session.kysely;
    const { orgId, userId, userActorId, agentActorId, unitId, issueId } = harness.ids;
    await db
      .insertInto('department_members')
      .values({
        org_id: orgId,
        department_id: unitId,
        actor_id: agentActorId,
        role: 'lead',
        is_primary: 1,
        joined_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('issue_assignments')
      .values({
        id: uniqueId('wave1-assignment'),
        org_id: orgId,
        issue_id: issueId,
        from_actor_id: null,
        to_actor_id: userActorId,
        by_actor_id: agentActorId,
        reason: 'manual',
        rule_id: null,
        escalation_event_id: null,
        note: 'round-trip',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();

    const actor = await db
      .selectFrom('actors')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', userActorId)
      .executeTakeFirstOrThrow();
    expect(actor).toMatchObject({
      kind: 'user',
      ref_id: userId,
      display_name: 'Wave User',
      status: 'active',
      listed: 1,
    });

    const membership = await db
      .selectFrom('department_members')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('department_id', '=', unitId)
      .executeTakeFirstOrThrow();
    expect(membership).toMatchObject({
      actor_id: agentActorId,
      role: 'lead',
      is_primary: 1,
      joined_at: WAVE1_ROUNDTRIP_NOW,
    });

    const assignment = await db
      .selectFrom('issue_assignments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('issue_id', '=', issueId)
      .executeTakeFirstOrThrow();
    expect(assignment).toMatchObject({
      from_actor_id: null,
      to_actor_id: userActorId,
      by_actor_id: agentActorId,
      reason: 'manual',
      note: 'round-trip',
      created_at: WAVE1_ROUNDTRIP_NOW,
    });
  });

  test('round-trips escalation policies, steps, events and the seed marker', async () => {
    const db = harness.session.kysely;
    const { orgId, userActorId, issueId } = harness.ids;
    const policyId = uniqueId('wave1-policy');
    const stepId = uniqueId('wave1-step');
    const eventId = uniqueId('wave1-event');
    await db
      .insertInto('escalation_policies')
      .values({
        id: policyId,
        org_id: orgId,
        department_id: null,
        name: 'Wave 1 policy',
        event: 'issue.unassigned',
        enabled: 1,
        effective_from: WAVE1_ROUNDTRIP_NOW,
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('escalation_steps')
      .values({
        id: stepId,
        org_id: orgId,
        policy_id: policyId,
        position: 0,
        after_minutes: 120,
        target_kind: 'subject-lead',
        target_id: null,
        action_kind: 'notify',
        action_config: '{"text":"round-trip"}',
      })
      .execute();
    await db
      .insertInto('escalation_events')
      .values({
        id: eventId,
        org_id: orgId,
        policy_id: policyId,
        policy_name: 'Wave 1 policy',
        step_id: stepId,
        step_position: 0,
        subject_kind: 'issue',
        subject_id: issueId,
        anchor_at: WAVE1_ROUNDTRIP_NOW,
        state: 'done',
        attempts: 1,
        action_kind: 'notify',
        target_actor_id: userActorId,
        detail: '{"targets":1}',
        last_error: null,
        claimed_at: WAVE1_ROUNDTRIP_NOW,
        finished_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('escalation_seed_state')
      .values({ org_id: orgId, seeded_at: WAVE1_ROUNDTRIP_NOW })
      .execute();

    const policy = await db
      .selectFrom('escalation_policies')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', policyId)
      .executeTakeFirstOrThrow();
    expect(policy).toMatchObject({
      department_id: null,
      event: 'issue.unassigned',
      enabled: 1,
      effective_from: WAVE1_ROUNDTRIP_NOW,
    });

    const step = await db
      .selectFrom('escalation_steps')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('policy_id', '=', policyId)
      .executeTakeFirstOrThrow();
    expect(step).toMatchObject({
      position: 0,
      after_minutes: 120,
      target_kind: 'subject-lead',
      action_kind: 'notify',
      action_config: '{"text":"round-trip"}',
    });

    const event = await db
      .selectFrom('escalation_events')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', eventId)
      .executeTakeFirstOrThrow();
    expect(event).toMatchObject({
      subject_kind: 'issue',
      subject_id: issueId,
      state: 'done',
      target_actor_id: userActorId,
      detail: '{"targets":1}',
      finished_at: WAVE1_ROUNDTRIP_NOW,
    });

    const seed = await db
      .selectFrom('escalation_seed_state')
      .selectAll()
      .where('org_id', '=', orgId)
      .executeTakeFirstOrThrow();
    expect(seed.seeded_at).toBe(WAVE1_ROUNDTRIP_NOW);
  });
});
