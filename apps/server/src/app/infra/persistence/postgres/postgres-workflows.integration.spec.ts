// biome-ignore-all lint/style/noExcessiveLinesPerFile: integration coverage for the workflow schema
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { uniqueId } from './postgres-persistence-provider.fixture.ts';
import { WAVE1_ROUNDTRIP_NOW, Wave1RoundTripHarness } from './postgres-wave1-roundtrip.fixture.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres('Workflows schema on Postgres', () => {
  const harness = new Wave1RoundTripHarness(DATABASE_URL);

  beforeAll(async () => {
    await harness.open();
  });

  afterAll(async () => {
    await harness.close();
  });

  test('round-trips definitions, versions, runs, steps, attempts and amendments', async () => {
    const db = harness.session.kysely;
    const { orgId } = harness.ids;
    const definitionId = uniqueId('wf-def');
    const versionId = uniqueId('wf-ver');
    const runId = uniqueId('wf-run');
    const stepId = uniqueId('wf-step');
    const attemptId = uniqueId('wf-attempt');
    const amendmentId = uniqueId('wf-amendment');

    await db
      .insertInto('workflow_definitions')
      .values({
        id: definitionId,
        org_id: orgId,
        slug: 'audit',
        name: 'Audit',
        status: 'active',
        active_version_id: versionId,
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await expect(
      db
        .insertInto('workflow_definitions')
        .values({
          id: uniqueId('wf-def-dup'),
          org_id: orgId,
          slug: 'audit',
          name: 'Duplicate',
          status: 'draft',
          created_at: WAVE1_ROUNDTRIP_NOW,
          updated_at: WAVE1_ROUNDTRIP_NOW,
        })
        .execute(),
    ).rejects.toThrow();

    await db
      .insertInto('workflow_versions')
      .values({
        id: versionId,
        org_id: orgId,
        definition_id: definitionId,
        version_number: 1,
        status: 'published',
        spec_json: '{"meta":{"name":"Audit"}}',
        content_hash: 'hash-1',
        published_at: WAVE1_ROUNDTRIP_NOW,
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await expect(
      db
        .insertInto('workflow_versions')
        .values({
          id: uniqueId('wf-ver-dup'),
          org_id: orgId,
          definition_id: definitionId,
          version_number: 1,
          status: 'draft',
          spec_json: '{}',
          content_hash: 'hash-2',
          created_at: WAVE1_ROUNDTRIP_NOW,
        })
        .execute(),
    ).rejects.toThrow();

    await db
      .insertInto('workflow_runs')
      .values({
        id: runId,
        org_id: orgId,
        definition_id: definitionId,
        version_id: versionId,
        origin: 'ui',
        status: 'running',
        inputs_json: '{"path":"."}',
        idempotency_key: 'wf-idem-1',
        created_at: WAVE1_ROUNDTRIP_NOW,
        started_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await expect(
      db
        .insertInto('workflow_runs')
        .values({
          id: uniqueId('wf-run-dup'),
          org_id: orgId,
          definition_id: definitionId,
          version_id: versionId,
          origin: 'ui',
          status: 'queued',
          idempotency_key: 'wf-idem-1',
          created_at: WAVE1_ROUNDTRIP_NOW,
        })
        .execute(),
    ).rejects.toThrow();

    await db
      .insertInto('workflow_steps')
      .values({
        id: stepId,
        org_id: orgId,
        run_id: runId,
        path_key: 'root/agent:a',
        node_id: 'a',
        node_type: 'agent',
        status: 'running',
        current_attempt: 1,
        input_hash: 'input-hash',
        started_at: WAVE1_ROUNDTRIP_NOW,
        pending_idempotency_key: 'step-idem-1',
      })
      .execute();
    await db
      .insertInto('workflow_step_attempts')
      .values({
        id: attemptId,
        org_id: orgId,
        step_id: stepId,
        attempt: 1,
        status: 'ok',
        idempotency_key: 'attempt-idem-1',
        started_at: WAVE1_ROUNDTRIP_NOW,
        settled_at: WAVE1_ROUNDTRIP_NOW,
        duration_ms: 12,
      })
      .execute();
    await db
      .insertInto('workflow_run_amendments')
      .values({
        id: amendmentId,
        org_id: orgId,
        run_id: runId,
        base_version_id: versionId,
        derived_spec_json: '{}',
        patch_json: '[{"op":"replace","path":"/meta/name","value":"Audit 2"}]',
        reason: 'rename',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();

    const run = await db
      .selectFrom('workflow_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', runId)
      .executeTakeFirstOrThrow();
    expect(run).toMatchObject({
      definition_id: definitionId,
      version_id: versionId,
      origin: 'ui',
      status: 'running',
      inputs_json: '{"path":"."}',
      idempotency_key: 'wf-idem-1',
      lease_epoch: 0,
      usage_usd: 0,
      usage_tokens: 0,
    });
    const step = await db
      .selectFrom('workflow_steps')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', stepId)
      .executeTakeFirstOrThrow();
    expect(step).toMatchObject({
      run_id: runId,
      path_key: 'root/agent:a',
      node_type: 'agent',
      status: 'running',
      current_attempt: 1,
      artifact_refs_json: '[]',
      pending_idempotency_key: 'step-idem-1',
    });
    const attempt = await db
      .selectFrom('workflow_step_attempts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', attemptId)
      .executeTakeFirstOrThrow();
    expect(attempt).toMatchObject({
      step_id: stepId,
      attempt: 1,
      status: 'ok',
      duration_ms: 12,
      cost_usd: 0,
      tokens: 0,
    });
    const amendment = await db
      .selectFrom('workflow_run_amendments')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', amendmentId)
      .executeTakeFirstOrThrow();
    expect(amendment.base_version_id).toBe(versionId);
    expect(amendment.reason).toBe('rename');
  });

  test('round-trips templates, human tasks, artifacts, events and issue workflow runs', async () => {
    const db = harness.session.kysely;
    const { orgId, boardId, issueId } = harness.ids;
    const definitionId = uniqueId('wf2-def');
    const versionId = uniqueId('wf2-ver');
    const runId = uniqueId('wf2-run');
    const stepId = uniqueId('wf2-step');
    const taskId = uniqueId('wf2-task');
    const artifactId = uniqueId('wf2-artifact');
    const eventId = uniqueId('wf2-event');
    const issueRunId = uniqueId('wf2-issue-run');
    const templateId = uniqueId('wf2-template');

    await db
      .insertInto('workflow_definitions')
      .values({
        id: definitionId,
        org_id: orgId,
        slug: 'review',
        name: 'Review',
        status: 'draft',
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_versions')
      .values({
        id: versionId,
        org_id: orgId,
        definition_id: definitionId,
        version_number: 1,
        status: 'draft',
        spec_json: '{}',
        content_hash: 'hash',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_templates')
      .values({
        id: templateId,
        org_id: orgId,
        name: 'Review template',
        tags_json: '["review"]',
        spec_json: '{}',
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_runs')
      .values({
        id: runId,
        org_id: orgId,
        definition_id: definitionId,
        version_id: versionId,
        origin: 'api',
        status: 'waiting',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_steps')
      .values({
        id: stepId,
        org_id: orgId,
        run_id: runId,
        path_key: 'root/human:approve',
        node_id: 'approve',
        node_type: 'human',
        status: 'waiting',
        input_hash: 'hash',
      })
      .execute();
    await db
      .insertInto('workflow_human_tasks')
      .values({
        id: taskId,
        org_id: orgId,
        run_id: runId,
        step_id: stepId,
        path_key: 'root/human:approve',
        kind: 'approval',
        payload_json: '{"title":"Approve"}',
        status: 'pending',
        deadline_at: WAVE1_ROUNDTRIP_NOW,
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_artifacts')
      .values({
        id: artifactId,
        org_id: orgId,
        run_id: runId,
        step_id: stepId,
        storage_ref: 'workflows/org/run/artifact',
        bytes: 42,
        content_type: 'application/json',
        retention: 'ephemeral',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_events')
      .values({
        id: eventId,
        org_id: orgId,
        run_id: runId,
        seq: 1,
        type: 'human.requested',
        payload_json: '{"taskId":"task"}',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('issue_workflow_runs')
      .values({
        id: issueRunId,
        org_id: orgId,
        board_id: boardId,
        issue_id: issueId,
        step: 'gate',
        workflow_id: definitionId,
        workflow_version_id: versionId,
        run_id: runId,
        phase: 'gate',
        requested_status: 'in_progress',
        status: 'running',
        idempotency_key: 'issue-wf-idem-1',
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();

    const template = await db
      .selectFrom('workflow_templates')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', templateId)
      .executeTakeFirstOrThrow();
    expect(template.tags_json).toBe('["review"]');
    const task = await db
      .selectFrom('workflow_human_tasks')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', taskId)
      .executeTakeFirstOrThrow();
    expect(task).toMatchObject({ kind: 'approval', status: 'pending', answered_at: null });
    const artifact = await db
      .selectFrom('workflow_artifacts')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', artifactId)
      .executeTakeFirstOrThrow();
    expect(artifact).toMatchObject({
      bytes: 42,
      content_type: 'application/json',
      retention: 'ephemeral',
      path_key: null,
    });
    const event = await db
      .selectFrom('workflow_events')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', eventId)
      .executeTakeFirstOrThrow();
    expect(event).toMatchObject({ seq: 1, type: 'human.requested' });
    const issueRun = await db
      .selectFrom('issue_workflow_runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', issueRunId)
      .executeTakeFirstOrThrow();
    expect(issueRun).toMatchObject({
      board_id: boardId,
      issue_id: issueId,
      phase: 'gate',
      status: 'running',
      outcome: null,
      handled_at: null,
    });
  });

  test('cascades child rows when a workflow run is deleted', async () => {
    const db = harness.session.kysely;
    const { orgId } = harness.ids;
    const definitionId = uniqueId('wf3-def');
    const versionId = uniqueId('wf3-ver');
    const runId = uniqueId('wf3-run');
    const stepId = uniqueId('wf3-step');

    await db
      .insertInto('workflow_definitions')
      .values({
        id: definitionId,
        org_id: orgId,
        slug: 'cascade',
        name: 'Cascade',
        status: 'draft',
        created_at: WAVE1_ROUNDTRIP_NOW,
        updated_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_versions')
      .values({
        id: versionId,
        org_id: orgId,
        definition_id: definitionId,
        version_number: 1,
        status: 'draft',
        spec_json: '{}',
        content_hash: 'hash',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_runs')
      .values({
        id: runId,
        org_id: orgId,
        definition_id: definitionId,
        version_id: versionId,
        origin: 'ui',
        status: 'completed',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();
    await db
      .insertInto('workflow_steps')
      .values({
        id: stepId,
        org_id: orgId,
        run_id: runId,
        path_key: 'root/end',
        node_id: 'end',
        node_type: 'end',
        status: 'ok',
        input_hash: 'hash',
      })
      .execute();
    await db
      .insertInto('workflow_events')
      .values({
        id: uniqueId('wf3-event'),
        org_id: orgId,
        run_id: runId,
        seq: 1,
        type: 'run.settled',
        created_at: WAVE1_ROUNDTRIP_NOW,
      })
      .execute();

    await db
      .deleteFrom('workflow_runs')
      .where('org_id', '=', orgId)
      .where('id', '=', runId)
      .execute();
    expect(
      await db
        .selectFrom('workflow_steps')
        .select('id')
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .execute(),
    ).toEqual([]);
    expect(
      await db
        .selectFrom('workflow_events')
        .select('id')
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .execute(),
    ).toEqual([]);
  });
});
