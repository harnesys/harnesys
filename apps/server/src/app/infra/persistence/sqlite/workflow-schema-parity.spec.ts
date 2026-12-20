import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { CREATE_WORKFLOWS_SQL } from '../../org-sqlite/org-sql-workflows.ts';
import * as schema from '../../org-sqlite/schema/index.ts';
import type { OrgDB } from '../schema/org-db.ts';
import { createBunSqliteKysely } from './bun-sqlite-dialect.ts';

const NOW = '2026-12-03T00:00:00.000Z';
const ORG_ID = 'org-workflow-parity';

describe('workflow Kysely/Drizzle/SQLite parity', () => {
  test('drizzle writes are read back through kysely and kysely writes through drizzle', async () => {
    const sqlite = new Database(':memory:');
    try {
      sqlite.exec('PRAGMA foreign_keys = ON');
      sqlite.exec(CREATE_WORKFLOWS_SQL);
      const db = drizzle(sqlite, { schema });
      const kysely = createBunSqliteKysely<OrgDB>(sqlite);

      db.insert(schema.workflowDefinitionsTable)
        .values({
          id: 'def-1',
          orgId: ORG_ID,
          slug: 'audit',
          name: 'Audit',
          status: 'active',
          createdAt: NOW,
          updatedAt: NOW,
        })
        .run();
      db.insert(schema.workflowVersionsTable)
        .values({
          id: 'ver-1',
          orgId: ORG_ID,
          definitionId: 'def-1',
          versionNumber: 1,
          status: 'published',
          specJson: '{}',
          contentHash: 'hash',
          createdAt: NOW,
        })
        .run();

      const definition = await kysely
        .selectFrom('workflow_definitions')
        .selectAll()
        .where('org_id', '=', ORG_ID)
        .where('id', '=', 'def-1')
        .executeTakeFirstOrThrow();
      expect(definition).toMatchObject({
        org_id: ORG_ID,
        slug: 'audit',
        name: 'Audit',
        description: '',
        tags_json: '[]',
        status: 'active',
        active_version_id: null,
      });

      const version = await kysely
        .selectFrom('workflow_versions')
        .selectAll()
        .where('org_id', '=', ORG_ID)
        .where('id', '=', 'ver-1')
        .executeTakeFirstOrThrow();
      expect(version).toMatchObject({
        definition_id: 'def-1',
        version_number: 1,
        status: 'published',
        spec_json: '{}',
        input_schema_json: '{}',
        output_schema_json: '{}',
        capabilities_json: '{}',
        content_hash: 'hash',
        change_note: null,
      });

      const run = await kysely
        .insertInto('workflow_runs')
        .values({
          id: 'run-1',
          org_id: ORG_ID,
          definition_id: 'def-1',
          version_id: 'ver-1',
          origin: 'ui',
          status: 'queued',
          created_at: NOW,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      expect(run).toMatchObject({
        origin_ref_json: '{}',
        inputs_json: '{}',
        budget_json: '{}',
        usage_usd: 0,
        usage_tokens: 0,
        usage_steps: 0,
        usage_agent_calls: 0,
        usage_cache_read_tokens: 0,
        usage_cache_write_tokens: 0,
        lease_epoch: 0,
        outcome: null,
      });
      expect(run.outputs_json).toBeNull();

      const step = await kysely
        .insertInto('workflow_steps')
        .values({
          id: 'step-1',
          org_id: ORG_ID,
          run_id: 'run-1',
          path_key: 'root/agent:a',
          node_id: 'a',
          node_type: 'agent',
          status: 'running',
          input_hash: 'hash',
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      expect(step).toMatchObject({
        current_attempt: 0,
        input_json: '{}',
        artifact_refs_json: '[]',
        output_json: null,
        pending_idempotency_key: null,
      });

      db.update(schema.workflowStepsTable)
        .set({ pendingIdempotencyKey: 'idem-step-1' })
        .where(eq(schema.workflowStepsTable.id, 'step-1'))
        .run();
      const stepWithPendingKey = await kysely
        .selectFrom('workflow_steps')
        .select(['pending_idempotency_key'])
        .where('id', '=', 'step-1')
        .executeTakeFirstOrThrow();
      expect(stepWithPendingKey.pending_idempotency_key).toBe('idem-step-1');

      const drizzleRun = db
        .select()
        .from(schema.workflowRunsTable)
        .where(eq(schema.workflowRunsTable.id, 'run-1'))
        .get();
      expect(drizzleRun?.orgId).toBe(ORG_ID);
      expect(drizzleRun?.usageUsd).toBe(0);
      expect(drizzleRun?.leaseEpoch).toBe(0);
      const drizzleStep = db
        .select()
        .from(schema.workflowStepsTable)
        .where(eq(schema.workflowStepsTable.id, 'step-1'))
        .get();
      expect(drizzleStep?.pathKey).toBe('root/agent:a');
      expect(drizzleStep?.artifactRefsJson).toBe('[]');
      expect(drizzleStep?.pendingIdempotencyKey).toBe('idem-step-1');

      const event = await kysely
        .insertInto('workflow_events')
        .values({
          id: 'event-1',
          org_id: ORG_ID,
          run_id: 'run-1',
          seq: 1,
          type: 'run.queued',
          created_at: NOW,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      expect(event.payload_json).toBe('{}');
      const drizzleEvent = db
        .select()
        .from(schema.workflowEventsTable)
        .where(eq(schema.workflowEventsTable.runId, 'run-1'))
        .get();
      expect(drizzleEvent?.seq).toBe(1);
      expect(drizzleEvent?.payloadJson).toBe('{}');

      await kysely.deleteFrom('workflow_runs').where('org_id', '=', ORG_ID).execute();
      expect(db.select().from(schema.workflowStepsTable).all()).toEqual([]);
      expect(db.select().from(schema.workflowEventsTable).all()).toEqual([]);
    } finally {
      sqlite.close();
    }
  });
});
