import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import {
  assertOrgSchemaSupported,
  ensureOrgMigrationLedger,
  runOrgMigration,
} from './org-migration-runner.ts';
import { ORG_SQLITE_MIGRATION_VERSIONS, runOrgMigrations } from './org-migrations.ts';
import { CREATE_ACTORS_SQL } from './org-sql-actors.ts';
import { ensureOrgSchema } from './org-sql-ensure.ts';

function tableExists(sqlite: Database, name: string): boolean {
  const row = sqlite
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name) as { name: string } | null;
  return row !== null;
}

describe('org migration ledger', () => {
  test('applies the actor step once and a second run is a no-op', () => {
    const sqlite = new Database(':memory:');
    try {
      ensureOrgSchema((sql) => sqlite.exec(sql));
      runOrgMigrations(sqlite, 'org-1');
      runOrgMigrations(sqlite, 'org-1');

      expect(tableExists(sqlite, 'actors')).toBe(true);
      const ledger = sqlite
        .query('SELECT version FROM org_schema_migrations ORDER BY version')
        .all() as Array<{ version: string }>;
      expect(ledger).toEqual([
        { version: '0042_actors' },
        { version: '0043_structure' },
        { version: '0044_notifications' },
        { version: '0045_assignments' },
        { version: '0046_escalations' },
        { version: '0047_rule_targets' },
        { version: '0048_threads' },
        { version: '0049_escalation_seed_state' },
        { version: '0050_queue_mentions' },
        { version: '0051_agent_ownership' },
        { version: '0052_graph_models' },
        { version: '0053_thread_issue_titles' },
        { version: '0054_thread_kinds' },
        { version: '0055_thread_origin' },
        { version: '0056_run_thread_locators' },
        { version: '0057_drop_delta_events' },
        { version: '0059_actor_last_seen' },
        { version: '0067_issue_reliability' },
        { version: '0071_issue_start_date' },
        { version: '0072_issue_hierarchy_types' },
        { version: '0073_issue_verdict' },
        { version: '0074_run_concurrency' },
        { version: '0075_model_concurrency_leases' },
        { version: '0076_model_concurrency_leases_owner' },
        { version: '0077_run_started_at' },
        { version: '0078_issue_execution_unique' },
        { version: '0080_provider_rate_limits' },
        { version: '0081_notification_delivery' },
        { version: '0082_notification_delivery_v2' },
        { version: '0083_eval_bench' },
        { version: '0084_eval_lab' },
        { version: '0085_eval_scorecards' },
        { version: '0086_eval_participant_runner_options' },
        { version: '0087_board_scripts' },
        { version: '0088_board_scripts_settlement' },
        { version: '0089_archive' },
        { version: '0090_archive_orphan_eval_threads' },
        { version: '0091_workflows' },
        { version: '0092_workflow_steps_pending_idempotency' },
        { version: '0093_sidebar_archive' },
        { version: '0094_prompts' },
        { version: '0095_memory_facts_promoted' },
        { version: '0096_memory_promoted_backfill' },
        { version: '0097_memory_triage_rubric_reset' },
        { version: '0098_feeds' },
        { version: '0099_feeds_user_prefs' },
        { version: '0100_thread_message_ratings' },
        { version: '0101_feeds_archive' },
        { version: '0102_partial_unique_indexes' },
        { version: '0104_thread_search_fts' },
        { version: '0105_prompt_skills' },
        { version: '0106_issue_search_fts' },
      ]);
    } finally {
      sqlite.close();
    }
  });

  test('returns no-op without executing work for an applied version', () => {
    const sqlite = new Database(':memory:');
    try {
      let runs = 0;
      const request = {
        sqlite,
        orgId: 'org-1',
        version: '0042_actors',
        knownVersions: ORG_SQLITE_MIGRATION_VERSIONS,
      };
      expect(
        runOrgMigration(request, () => {
          runs += 1;
          sqlite.exec(CREATE_ACTORS_SQL);
        }),
      ).toEqual({ applied: true });
      expect(
        runOrgMigration(request, () => {
          runs += 1;
        }),
      ).toEqual({ applied: false });
      expect(runs).toBe(1);
    } finally {
      sqlite.close();
    }
  });

  test('refuses an org whose stored version is newer than the code', () => {
    const sqlite = new Database(':memory:');
    try {
      ensureOrgMigrationLedger(sqlite);
      sqlite.run(
        `INSERT INTO org_schema_migrations (version, applied_at)
         VALUES ('9999_future', '2026-12-03T00:00:00.000Z')`,
      );

      expect(() =>
        assertOrgSchemaSupported(sqlite, 'org-1', ORG_SQLITE_MIGRATION_VERSIONS),
      ).toThrow(/Org org-1 uses schema version 9999_future/);
      expect(() => runOrgMigrations(sqlite, 'org-1')).toThrow(/newer than this server supports/);
    } finally {
      sqlite.close();
    }
  });

  test('restores foreign_keys=ON after a destructive step', () => {
    const sqlite = new Database(':memory:');
    try {
      const result = runOrgMigration(
        {
          sqlite,
          orgId: 'org-1',
          version: '0042_actors',
          knownVersions: ORG_SQLITE_MIGRATION_VERSIONS,
          destructive: true,
        },
        () => {
          sqlite.exec(CREATE_ACTORS_SQL);
        },
      );
      expect(result).toEqual({ applied: true });
      expect(sqlite.query('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
    } finally {
      sqlite.close();
    }
  });
});
