import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { sql } from 'kysely';
import {
  type ArchiveHarness,
  CUTOFF,
  createArchiveRetentionHarness,
  NOW,
  OLD,
  ORG,
  seedWorkflow,
} from './archive-retention.adapter.fixture.ts';

describe('ArchiveRetentionAdapter workflow and trigger cleanup', () => {
  let h: ArchiveHarness;

  beforeEach(async () => {
    h = await createArchiveRetentionHarness();
  });

  afterEach(() => {
    h.dispose();
  });

  test('hard-deletes archived workflow runs with children but keeps live runs', async () => {
    const { db, adapter } = h;
    await seedWorkflow(db, ORG, 'definition-1');
    await db
      .insertInto('workflow_runs')
      .values([
        {
          id: 'run-old',
          org_id: ORG,
          definition_id: 'definition-1',
          version_id: 'version-1',
          origin: 'api',
          status: 'completed',
          created_at: NOW,
        },
        {
          id: 'run-live',
          org_id: ORG,
          definition_id: 'definition-1',
          version_id: 'version-1',
          origin: 'api',
          status: 'running',
          created_at: NOW,
        },
      ])
      .execute();
    await sql`UPDATE workflow_runs SET archived_at = ${OLD} WHERE id = 'run-old'`.execute(db);
    await db
      .insertInto('workflow_steps')
      .values([
        {
          id: 'step-old',
          org_id: ORG,
          run_id: 'run-old',
          path_key: 'root',
          node_id: 'node-1',
          node_type: 'agent',
          status: 'completed',
          input_hash: 'h',
        },
        {
          id: 'step-live',
          org_id: ORG,
          run_id: 'run-live',
          path_key: 'root',
          node_id: 'node-1',
          node_type: 'agent',
          status: 'running',
          input_hash: 'h',
        },
      ])
      .execute();
    await db
      .insertInto('workflow_step_attempts')
      .values([
        {
          id: 'attempt-old',
          org_id: ORG,
          step_id: 'step-old',
          attempt: 1,
          status: 'completed',
          started_at: NOW,
        },
        {
          id: 'attempt-live',
          org_id: ORG,
          step_id: 'step-live',
          attempt: 1,
          status: 'running',
          started_at: NOW,
        },
      ])
      .execute();
    await db
      .insertInto('workflow_events')
      .values([
        { id: 'event-old', org_id: ORG, run_id: 'run-old', seq: 1, type: 'run', created_at: NOW },
        { id: 'event-live', org_id: ORG, run_id: 'run-live', seq: 1, type: 'run', created_at: NOW },
      ])
      .execute();
    await db
      .insertInto('workflow_artifacts')
      .values([
        {
          id: 'artifact-old',
          org_id: ORG,
          run_id: 'run-old',
          storage_ref: 'ref-1',
          bytes: 1,
          content_type: 'text/plain',
          retention: 'keep',
          created_at: NOW,
        },
        {
          id: 'artifact-live',
          org_id: ORG,
          run_id: 'run-live',
          storage_ref: 'ref-2',
          bytes: 1,
          content_type: 'text/plain',
          retention: 'keep',
          created_at: NOW,
        },
      ])
      .execute();
    await db
      .insertInto('workflow_run_amendments')
      .values({
        id: 'amend-old',
        org_id: ORG,
        run_id: 'run-old',
        base_version_id: 'version-1',
        derived_spec_json: '{}',
        created_at: NOW,
      })
      .execute();
    await db
      .insertInto('issue_workflow_runs')
      .values({
        id: 'issue-wf-old',
        org_id: ORG,
        board_id: 'board-1',
        issue_id: 'issue-1',
        rule_id: null,
        step: 'step',
        workflow_id: 'definition-1',
        workflow_version_id: 'version-1',
        run_id: 'run-old',
        phase: 'script',
        requested_status: 'done',
        status: 'completed',
        idempotency_key: 'idem',
        created_at: NOW,
        updated_at: NOW,
      })
      .execute();

    expect(await adapter.purgeArchivedWorkflowRuns(ORG, CUTOFF)).toBe(1);
    expect(await adapter.purgeArchivedWorkflowRuns(ORG, CUTOFF)).toBe(0);

    expect((await db.selectFrom('workflow_runs').select('id').execute()).map((r) => r.id)).toEqual([
      'run-live',
    ]);
    expect((await db.selectFrom('workflow_steps').select('id').execute()).map((r) => r.id)).toEqual(
      ['step-live'],
    );
    expect(
      (await db.selectFrom('workflow_step_attempts').select('id').execute()).map((r) => r.id),
    ).toEqual(['attempt-live']);
    expect(
      (await db.selectFrom('workflow_events').select('id').execute()).map((r) => r.id),
    ).toEqual(['event-live']);
    expect(
      (await db.selectFrom('workflow_artifacts').select('id').execute()).map((r) => r.id),
    ).toEqual(['artifact-live']);
    expect(await db.selectFrom('workflow_run_amendments').select('id').execute()).toEqual([]);
    expect(await db.selectFrom('issue_workflow_runs').select('id').execute()).toEqual([]);
    expect(h.deletedArtifactRefs).toEqual(['ref-1']);
  });

  test('hard-deletes archived definitions with versions and their runs', async () => {
    const { db, adapter } = h;
    await seedWorkflow(db, ORG, 'definition-old', 'version-old');
    await seedWorkflow(db, ORG, 'definition-live', 'version-live');
    await db
      .insertInto('workflow_runs')
      .values([
        {
          id: 'run-of-old-def',
          org_id: ORG,
          definition_id: 'definition-old',
          version_id: 'version-old',
          origin: 'api',
          status: 'completed',
          created_at: NOW,
        },
        {
          id: 'run-of-live-def',
          org_id: ORG,
          definition_id: 'definition-live',
          version_id: 'version-live',
          origin: 'api',
          status: 'completed',
          created_at: NOW,
        },
      ])
      .execute();
    await sql`UPDATE workflow_definitions SET archived_at = ${OLD} WHERE id = 'definition-old'`.execute(
      db,
    );
    await sql`UPDATE workflow_runs SET archived_at = ${OLD} WHERE id = 'run-of-old-def'`.execute(
      db,
    );

    expect(await adapter.purgeArchivedWorkflowDefinitions(ORG, CUTOFF)).toBe(1);
    expect(await adapter.purgeArchivedWorkflowDefinitions(ORG, CUTOFF)).toBe(0);
    expect(
      (await db.selectFrom('workflow_definitions').select('id').execute()).map((r) => r.id),
    ).toEqual(['definition-live']);
    expect(
      (await db.selectFrom('workflow_versions').select('id').execute()).map((r) => r.id),
    ).toEqual(['version-live']);
    expect((await db.selectFrom('workflow_runs').select('id').execute()).map((r) => r.id)).toEqual([
      'run-of-live-def',
    ]);
    expect(h.deletedArtifactRefs).toEqual([]);
  });

  test('purges trigger instance artifacts by keyed instance id', async () => {
    const { db, adapter } = h;
    const key = `${ORG}/trigger-1`;
    await db
      .insertInto('addon_trigger_fires')
      .values({
        org_id: ORG,
        instance_id: key,
        run_key: 'run-key',
        fired_at: 1,
        outcome: null,
        reason: null,
        run_id: null,
      })
      .execute();
    await db
      .insertInto('addon_trigger_script_runs')
      .values({
        id: 'script-run-1',
        org_id: ORG,
        instance_id: key,
        addon_id: 'acme',
        stage: 'pre',
        run_id: null,
        status: 'completed',
        exit_code: 0,
        duration_ms: 1,
        cwd: '/tmp',
        gate_verdict: null,
        summary: null,
        stdout_tail: '',
        stderr_tail: '',
        created_at: NOW,
      })
      .execute();
    await db
      .insertInto('addon_trigger_pending_posts')
      .values({
        run_id: 'run-1',
        org_id: ORG,
        instance_id: key,
        addon_id: 'acme',
        cwd: '/tmp',
        post_json: '{}',
        context_json: '{}',
        created_at: NOW,
      })
      .execute();

    await adapter.purgeTriggerInstanceArtifacts(ORG, 'trigger-1');
    expect(await db.selectFrom('addon_trigger_fires').selectAll().execute()).toEqual([]);
    expect(await db.selectFrom('addon_trigger_script_runs').selectAll().execute()).toEqual([]);
    expect(await db.selectFrom('addon_trigger_pending_posts').selectAll().execute()).toEqual([]);
  });
});
