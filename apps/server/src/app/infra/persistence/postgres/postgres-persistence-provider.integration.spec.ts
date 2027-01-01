// biome-ignore-all lint/style/noExcessiveLinesPerFile: integration coverage for the full migrated schema
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from 'kysely';
import type { OrgSession } from '../persistence-provider.ts';
import {
  captureThrown,
  insertEvent,
  insertRun,
  insertThread,
  providerAt,
  uniqueId,
} from './postgres-persistence-provider.fixture.ts';
import type { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

const DATABASE_URL = process.env.DATABASE_URL?.trim() ?? '';
const RUN_POSTGRES = /^postgres(ql)?:\/\//.test(DATABASE_URL);
const describePostgres = RUN_POSTGRES ? describe : describe.skip;

describePostgres('PostgresPersistenceProvider against Postgres', () => {
  const createdOrgIds: string[] = [];
  let provider: PostgresPersistenceProvider;
  let session: OrgSession;

  function orgId(label: string): string {
    const id = uniqueId(label);
    createdOrgIds.push(id);
    return id;
  }

  beforeAll(async () => {
    provider = providerAt(DATABASE_URL);
    session = await provider.openOrg(orgId('main'));
  });

  afterAll(async () => {
    if (createdOrgIds.length > 0) {
      await session.kysely
        .deleteFrom('event_claims')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely.deleteFrom('run_events').where('org_id', 'in', createdOrgIds).execute();
      await session.kysely.deleteFrom('attachments').where('org_id', 'in', createdOrgIds).execute();
      await session.kysely
        .deleteFrom('thread_plans')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely.deleteFrom('runs').where('org_id', 'in', createdOrgIds).execute();
      await session.kysely
        .deleteFrom('issue_script_runs')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('issue_workflow_runs')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_events')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_artifacts')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_human_tasks')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_step_attempts')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_steps')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_run_amendments')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_runs')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_versions')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_definitions')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely
        .deleteFrom('workflow_templates')
        .where('org_id', 'in', createdOrgIds)
        .execute();
      await session.kysely.deleteFrom('threads').where('org_id', 'in', createdOrgIds).execute();
    }
    await provider.onModuleDestroy();
  });

  test('openOrg returns the Postgres session shape', () => {
    expect(session.dialect).toBe('postgres');
    expect(session.kysely).toBeDefined();
    expect(session.kyselyReader).toBe(session.kysely);
    expect(session.sqlite).toBeUndefined();
    expect(session.db).toBeUndefined();
  });

  test('applies the org schema once and a second provider is a no-op', async () => {
    const first = await sql<{ version: string; applied_at: Date }>`
      SELECT version, applied_at FROM org_schema_migrations ORDER BY version
    `.execute(session.kysely);
    expect(first.rows.map((row) => row.version)).toEqual([
      '0001_org_run_path',
      '0002_thread_agents_source_materializations',
      '0003_thread_log_deletions',
      '0004_thread_message_queue',
      '0005_thread_peripherals',
      '0006_thread_participants',
      '0007_org_scoped_keys',
      '0008_secrets',
      '0009_usage',
      '0010_notifications',
      '0011_org_ticket_keys',
      '0013_orgs_nodes',
      '0014_sources_worktrees_permissions',
      '0015_issues_boards',
      '0016_plans_approvals_mode_presets',
      '0017_agents_departments',
      '0018_llm_providers_models',
      '0019_execution_profiles',
      '0020_run_snapshots_org_audit',
      '0021_model_quota_usage',
      '0022_runtime_aux',
      '0023_hosts',
      '0024_apps_browser',
      '0025_plugins',
      '0026_dashboards_hooks',
      '0027_addons_org',
      '0028_addon_triggers',
      '0029_addon_transport',
      '0030_node_commands_acks',
      '0031_pending_placement_run_events',
      '0032_execution_replica_invites',
      '0033_manager_tail',
      '0034_worker_operation_receipts',
      '0035_knowledge',
      '0036_knowledge_search',
      '0037_knowledge_vectors',
      '0038_memory_core',
      '0039_memory_reflection',
      '0040_memory_promotions',
      '0041_memory_settings',
      '0042_actors',
      '0043_structure',
      '0044_notifications',
      '0045_assignments',
      '0046_escalations',
      '0047_rule_targets',
      '0048_threads',
      '0049_escalation_seed_state',
      '0050_queue_mentions',
      '0051_agent_ownership',
      '0052_graph_models',
      '0053_thread_issue_titles',
      '0054_thread_kinds',
      '0055_thread_origin',
      '0056_run_thread_locators',
      '0057_drop_delta_events',
      '0058_actors_org_kind_ref_unique',
      '0059_actor_last_seen',
      '0059_addon_trigger_client_key',
      '0060_addon_trigger_once_archive',
      '0061_org_settings',
      '0062_usage_analytics',
      '0063_agent_changes',
      '0064_mode_preset_tools',
      '0065_memory_archive',
      '0066_memory_retrievals',
      '0066_run_stop_reason',
      '0067_issue_reliability',
      '0068_escalation_status_aged',
      '0069_sources_paths_backup',
      '0070_sources_default',
      '0071_issue_start_date',
      '0072_issue_hierarchy_types',
      '0073_issue_verdict',
      '0074_run_concurrency',
      '0075_model_concurrency_leases',
      '0076_model_concurrency_leases_owner',
      '0077_org_settings_content_guard',
      '0077_run_started_at',
      '0078_issue_execution_unique',
      '0078_usage_ledger',
      '0079_content_guard_findings',
      '0080_provider_rate_limits',
      '0081_notification_delivery',
      '0082_notification_delivery_v2',
      '0083_eval_bench',
      '0084_eval_lab',
      '0085_eval_scorecards',
      '0086_eval_participant_runner_options',
      '0087_board_scripts',
      '0088_board_scripts_settlement',
      '0089_archive',
      '0090_archive_orphan_eval_threads',
      '0091_workflows',
      '0092_workflow_steps_pending_idempotency',
      '0093_sidebar_archive',
      '0094_prompts',
      '0095_memory_facts_promoted',
      '0096_memory_promoted_backfill',
      '0097_memory_triage_rubric_reset',
      '0098_feeds',
      '0099_feeds_user_prefs',
      '0100_thread_message_ratings',
      '0101_feeds_archive',
      '0102_partial_unique_indexes',
      '0103_perf_indexes',
      '0104_thread_search_fts',
      '0105_execution_sandbox_policy',
      '0105_prompt_skills',
      '0106_issue_search_fts',
      '0106_node_os_sandbox_available',
      '0107_org_settings_prompt_enhancer',
      '0108_addon_trigger_fire_details',
    ]);

    const secondProvider = providerAt(DATABASE_URL);
    const secondSession = await secondProvider.openOrg(orgId('migration-probe'));
    const second = await sql<{ version: string; applied_at: Date }>`
      SELECT version, applied_at FROM org_schema_migrations ORDER BY version
    `.execute(secondSession.kysely);
    expect(second.rows).toHaveLength(111);
    expect(second.rows[0]?.applied_at.toISOString()).toBe(first.rows[0]?.applied_at.toISOString());
    await secondProvider.onModuleDestroy();
  });

  test('creates the converted tables and org-scoped indexes', async () => {
    const tables = await sql<{ table_name: string }>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'threads',
          'runs',
          'run_events',
          'event_claims',
          'org_schema_migrations',
          'org_ticket_keys',
          'thread_members',
          'thread_read_states',
          'source_materializations',
          'thread_log_deletions',
          'thread_message_queue',
          'thread_participants',
          'attachments',
          'thread_plans',
          'secrets',
          'issue_boards',
          'board_statuses',
          'board_rules',
          'issues',
          'issue_labels',
          'issue_comments',
          'issue_dependencies',
          'issue_attachments',
          'issue_executions',
          'issue_script_runs',
          'issue_workflow_runs',
          'node_commands',
          'node_snapshot_acks',
          'worker_org_operation_receipts',
          'pending_placements',
          'pending_run_events',
          'org_execution_replica',
          'invites',
          'agents',
          'departments',
          'run_snapshots',
          'org_audit',
          'signals',
          'compaction_requests',
          'source_operation_grants',
          'source_write_leases',
          'org_config_revisions',
          'model_quota_windows',
          'model_quota_reservations',
          'host_connections',
          'host_jobs',
          'apps',
          'app_accounts',
          'browser_credentials',
          'browser_login_attempts',
          'plugins',
          'plugin_approvals',
          'plugin_server_state',
          'dashboards',
          'dashboard_widgets',
          'dashboard_widget_state',
          'hook_runs',
          'org_addons',
          'addon_config',
          'addon_bindings',
          'addon_job_state',
          'addon_trigger_instances',
          'addon_trigger_fires',
          'addon_trigger_script_runs',
          'addon_trigger_pending_posts',
          'addon_trigger_deferred_posts',
          'addon_transport_bindings',
          'addon_transport_sessions',
          'addon_transport_outbound',
          'addon_worker_leases',
          'knowledge_chunks',
          'knowledge_files',
          'knowledge_index_state',
          'knowledge_roots',
          'knowledge_settings',
          'knowledge_vectors',
          'memory_pins',
          'memory_facts',
          'memory_consolidations',
          'memory_reflects',
          'memory_promotions',
          'memory_retrievals',
          'memory_traces',
          'org_memory_settings',
          'org_settings',
          'eval_benches',
          'eval_events',
          'eval_participants',
          'eval_promotions',
          'eval_runs',
          'eval_scorecards',
          'eval_scores',
          'eval_suite_versions',
          'eval_suites',
          'eval_trial_artifacts',
          'eval_trials',
          'eval_variants',
          'workflow_artifacts',
          'workflow_definitions',
          'workflow_events',
          'workflow_human_tasks',
          'workflow_run_amendments',
          'workflow_runs',
          'workflow_step_attempts',
          'workflow_steps',
          'workflow_templates',
          'workflow_versions'
        )
      ORDER BY table_name
    `.execute(session.kysely);
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      'addon_bindings',
      'addon_config',
      'addon_job_state',
      'addon_transport_bindings',
      'addon_transport_outbound',
      'addon_transport_sessions',
      'addon_trigger_deferred_posts',
      'addon_trigger_fires',
      'addon_trigger_instances',
      'addon_trigger_pending_posts',
      'addon_trigger_script_runs',
      'addon_worker_leases',
      'agents',
      'app_accounts',
      'apps',
      'attachments',
      'board_rules',
      'board_statuses',
      'browser_credentials',
      'browser_login_attempts',
      'compaction_requests',
      'dashboard_widget_state',
      'dashboard_widgets',
      'dashboards',
      'departments',
      'eval_benches',
      'eval_events',
      'eval_participants',
      'eval_promotions',
      'eval_runs',
      'eval_scorecards',
      'eval_scores',
      'eval_suite_versions',
      'eval_suites',
      'eval_trial_artifacts',
      'eval_trials',
      'eval_variants',
      'event_claims',
      'hook_runs',
      'host_connections',
      'host_jobs',
      'invites',
      'issue_attachments',
      'issue_boards',
      'issue_comments',
      'issue_dependencies',
      'issue_executions',
      'issue_labels',
      'issue_script_runs',
      'issue_workflow_runs',
      'issues',
      'knowledge_chunks',
      'knowledge_files',
      'knowledge_index_state',
      'knowledge_roots',
      'knowledge_settings',
      'knowledge_vectors',
      'memory_consolidations',
      'memory_facts',
      'memory_pins',
      'memory_promotions',
      'memory_reflects',
      'memory_retrievals',
      'memory_traces',
      'model_quota_reservations',
      'model_quota_windows',
      'node_commands',
      'node_snapshot_acks',
      'org_addons',
      'org_audit',
      'org_config_revisions',
      'org_execution_replica',
      'org_memory_settings',
      'org_schema_migrations',
      'org_settings',
      'org_ticket_keys',
      'pending_placements',
      'pending_run_events',
      'plugin_approvals',
      'plugin_server_state',
      'plugins',
      'prompts',
      'run_events',
      'run_snapshots',
      'runs',
      'secrets',
      'signals',
      'source_materializations',
      'source_operation_grants',
      'source_write_leases',
      'thread_members',
      'thread_read_states',
      'thread_log_deletions',
      'thread_message_queue',
      'thread_participants',
      'thread_plans',
      'threads',
      'worker_org_operation_receipts',
      'workflow_artifacts',
      'workflow_definitions',
      'workflow_events',
      'workflow_human_tasks',
      'workflow_run_amendments',
      'workflow_runs',
      'workflow_step_attempts',
      'workflow_steps',
      'workflow_templates',
      'workflow_versions',
    ]);

    const indexes = await sql<{ indexname: string }>`
      SELECT indexname FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname IN (
          'runs_active_root_idx',
          'runs_claim_idx',
          'runs_ask_ttl_idx',
          'runs_wait_fire_idx',
          'runs_wake_key_idx',
          'runs_thread_idx',
          'runs_parent_idx',
          'event_claims_node_idx',
          'event_claims_lease_idx',
          'run_events_run_seq_idx',
          'run_events_client_idx',
          'run_events_client_lookup_idx',
          'run_events_conversation_idx',
          'run_events_thread_run_idx',
          'run_events_tail_idx',
          'node_commands_node_idx',
          'node_commands_status_idx',
          'pending_placements_profile_idx',
          'pending_run_events_run_idx',
          'pending_run_events_delivery_idx',
          'invites_code_hash_unique',
          'thread_log_deletions_thread_idx',
          'thread_message_queue_client_idx',
          'thread_message_queue_thread_idx',
          'thread_message_queue_target_idx',
          'thread_participants_identity_idx',
          'thread_participants_thread_idx',
          'thread_members_actor_idx',
          'threads_dm_key_unique',
          'attachments_thread_idx',
          'thread_plans_thread_idx',
          'thread_plans_org_idx',
          'issue_boards_org_idx',
          'board_statuses_board_key_idx',
          'board_statuses_board_order_idx',
          'board_rules_board_idx',
          'issues_org_idx',
          'issues_board_idx',
          'issues_assignee_idx',
          'issues_parent_idx',
          'issue_labels_org_idx',
          'issue_labels_title_idx',
          'issue_comments_issue_idx',
          'issue_dependencies_issue_idx',
          'issue_dependencies_depends_on_idx',
          'issue_attachments_issue_idx',
          'issue_executions_active_issue_unique',
          'issue_executions_org_correlation_unique',
          'issue_executions_run_idx',
          'issue_script_runs_issue_idx',
          'issue_script_runs_status_idx',
          'issue_script_runs_idempotency_key_unique',
          'issue_script_runs_active_step_unique',
          'issue_script_runs_unhandled_idx',
          'agents_org_id_name_unique',
          'departments_org_id_name_unique',
          'run_snapshots_org_session_idx',
          'org_audit_org_at_idx',
          'org_audit_at_idx',
          'model_quota_reservations_org_key_idx',
          'compaction_requests_org_thread_idx',
          'compaction_requests_org_run_idx',
          'source_operation_grants_org_node',
          'host_connections_org_name',
          'host_jobs_org_idx',
          'host_jobs_host_idx',
          'host_jobs_org_host_running',
          'apps_org_kind',
          'app_accounts_org_kind',
          'app_accounts_org_app',
          'app_accounts_identity_unique',
          'browser_credentials_org_name',
          'browser_login_attempts_active_idx',
          'plugins_org_id_name_unique',
          'dashboard_widgets_org_dashboard_idx',
          'hook_runs_agent_created_idx',
          'addon_bindings_account',
          'addon_trigger_instances_addon',
          'addon_trigger_script_runs_instance',
          'addon_trigger_pending_posts_instance',
          'addon_transport_sessions_open',
          'addon_transport_sessions_chat',
          'knowledge_roots_org_source',
          'knowledge_files_org_source_status',
          'knowledge_chunks_org_id_unique',
          'knowledge_chunks_org_source',
          'knowledge_chunks_org_source_uri',
          'knowledge_chunks_search_gin',
          'knowledge_vectors_org_source_model',
          'memory_facts_lookup_idx',
          'memory_facts_thread_idx',
          'memory_promotions_org_agent_fact_idx',
          'memory_traces_org_agent_created_idx',
          'memory_traces_org_agent_fact_idx',
          'eval_benches_org_created_idx',
          'eval_participants_org_bench_idx',
          'eval_runs_active_unique',
          'eval_runs_attempt_idx',
          'eval_runs_bench_status_idx',
          'eval_runs_trial_attempt_unique',
          'eval_variants_org_hash_idx',
          'eval_variants_org_source_agent_idx',
          'eval_trials_org_bench_idx',
          'eval_scores_org_trial_idx',
          'eval_scores_org_bench_idx',
          'eval_trial_artifacts_org_run_idx',
          'eval_promotions_org_variant_idx',
          'eval_scorecards_org_created_idx',
          'eval_scorecards_org_agent_idx',
          'eval_scorecards_org_variant_hash_idx',
          'workflow_definitions_org_slug_unique',
          'workflow_definitions_org_updated_idx',
          'workflow_versions_definition_version_unique',
          'workflow_versions_org_definition_idx',
          'workflow_templates_org_updated_idx',
          'workflow_runs_org_idempotency_key_unique',
          'workflow_runs_org_status_idx',
          'workflow_runs_org_definition_idx',
          'workflow_runs_org_created_idx',
          'workflow_runs_parent_idx',
          'workflow_runs_lease_idx',
          'workflow_steps_run_path_unique',
          'workflow_steps_org_run_idx',
          'workflow_step_attempts_step_attempt_unique',
          'workflow_step_attempts_org_step_idx',
          'workflow_run_amendments_org_run_idx',
          'workflow_human_tasks_org_status_idx',
          'workflow_human_tasks_run_step_idx',
          'workflow_artifacts_org_run_idx',
          'workflow_events_run_seq_unique',
          'issue_workflow_runs_org_idempotency_key_unique',
          'issue_workflow_runs_active_step_unique',
          'issue_workflow_runs_issue_idx',
          'issue_workflow_runs_workflow_idx',
          'issue_workflow_runs_unhandled_idx'
        )
      ORDER BY indexname
    `.execute(session.kysely);
    expect(indexes.rows).toHaveLength(134);
  });

  test('inserts and reads a thread, run, and event with org_id', async () => {
    const org = orgId('read');
    const threadId = uniqueId('thread');
    const runId = uniqueId('run');
    const timestamp = 1_700_000_000_456;

    await insertThread(session.kysely, org, threadId);
    await insertRun(session.kysely, org, threadId, runId);
    await insertEvent(session.kysely, org, threadId, runId, timestamp);

    const thread = await session.kysely
      .selectFrom('threads')
      .selectAll()
      .where('org_id', '=', org)
      .where('id', '=', threadId)
      .executeTakeFirstOrThrow();
    const run = await session.kysely
      .selectFrom('runs')
      .selectAll()
      .where('org_id', '=', org)
      .where('run_id', '=', runId)
      .executeTakeFirstOrThrow();
    const event = await session.kysely
      .selectFrom('run_events')
      .selectAll()
      .where('org_id', '=', org)
      .where('thread_id', '=', threadId)
      .where('thread_seq', '=', 1)
      .executeTakeFirstOrThrow();

    expect(thread.org_id).toBe(org);
    expect(thread.kind).toBe('chat');
    expect(run.org_id).toBe(org);
    expect(run.attempt).toBe(1);
    expect(run.lease_epoch).toBe(0);
    expect(run.last_seq).toBe(0);
    expect(run.via).toBe('direct');
    expect(typeof run.wait_fire_at).toBe('number');
    expect(run.wait_fire_at).toBe(1_700_000_000_123);
    expect(event.org_id).toBe(org);
    expect(typeof event.timestamp).toBe('number');
    expect(event.timestamp).toBe(timestamp);
  });

  test('keeps two orgs isolated', async () => {
    const orgA = orgId('isolation-a');
    const orgB = orgId('isolation-b');
    const threadA = uniqueId('thread-a');
    const threadB = uniqueId('thread-b');

    await insertThread(session.kysely, orgA, threadA);
    await insertThread(session.kysely, orgB, threadB);

    const rowsA = await session.kysely
      .selectFrom('threads')
      .select('id')
      .where('org_id', '=', orgA)
      .execute();
    const rowsB = await session.kysely
      .selectFrom('threads')
      .select('id')
      .where('org_id', '=', orgB)
      .execute();

    expect(rowsA.map((row) => row.id)).toEqual([threadA]);
    expect(rowsB.map((row) => row.id)).toEqual([threadB]);
  });

  test('commits a Kysely transaction', async () => {
    const org = orgId('commit');
    const threadId = uniqueId('thread');

    await session.kysely.transaction().execute(async (transaction) => {
      await insertThread(transaction, org, threadId);
    });

    const row = await session.kysely
      .selectFrom('threads')
      .select('id')
      .where('org_id', '=', org)
      .where('id', '=', threadId)
      .executeTakeFirst();
    expect(row?.id).toBe(threadId);
  });

  test('rolls back a Kysely transaction', async () => {
    const org = orgId('rollback');
    const threadId = uniqueId('thread');

    const error = await captureThrown(() =>
      session.kysely.transaction().execute(async (transaction) => {
        await insertThread(transaction, org, threadId);
        throw new Error('rollback probe');
      }),
    );

    expect(error).toBeInstanceOf(Error);
    const row = await session.kysely
      .selectFrom('threads')
      .select('id')
      .where('org_id', '=', org)
      .where('id', '=', threadId)
      .executeTakeFirst();
    expect(row).toBeUndefined();
  });

  test('closes the pool on module destroy', async () => {
    const closingProvider = providerAt(DATABASE_URL);
    const closingSession = await closingProvider.openOrg(orgId('pool-close'));
    await closingSession.kysely.selectFrom('threads').select('id').limit(1).execute();

    await closingProvider.onModuleDestroy();
    await closingProvider.onModuleDestroy();

    const error = await captureThrown(() =>
      closingSession.kysely.selectFrom('threads').select('id').limit(1).execute(),
    );
    expect(error).toBeInstanceOf(Error);
  });
});
