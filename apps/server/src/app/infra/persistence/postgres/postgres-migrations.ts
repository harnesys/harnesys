import type { Kysely } from 'kysely';
import type { OrgDB } from '../schema/org-db.ts';
import { ORG_ACTOR_MIGRATIONS } from './postgres-actors-migrations.ts';
import { ORG_ADDONS_MIGRATIONS } from './postgres-addons-migrations.ts';
import { ORG_AGENT_OWNERSHIP_MIGRATIONS } from './postgres-agent-ownership-migrations.ts';
import { ORG_ARCHIVE_MIGRATION } from './postgres-archive-migration.ts';
import { ORG_ARCHIVE_ORPHAN_EVAL_MIGRATION } from './postgres-archive-orphan-eval-migration.ts';
import { ORG_ASSIGNMENTS_MIGRATIONS } from './postgres-assignments-migrations.ts';
import { ORG_CONTENT_GUARD_MIGRATIONS } from './postgres-content-guard-migrations.ts';
import { ORG_CORE_MIGRATIONS } from './postgres-core-migrations.ts';
import { ORG_ESCALATION_SEED_MIGRATIONS } from './postgres-escalation-seed-migrations.ts';
import { ORG_ESCALATION_STATUS_AGED_MIGRATION } from './postgres-escalation-status-aged-migration.ts';
import { ORG_ESCALATIONS_MIGRATIONS } from './postgres-escalations-migrations.ts';
import { ORG_EVAL_BENCH_MIGRATION } from './postgres-eval-bench-migration.ts';
import { ORG_EVAL_LAB_MIGRATION } from './postgres-eval-lab-migration.ts';
import { ORG_EVAL_PARTICIPANT_RUNNER_OPTIONS_MIGRATION } from './postgres-eval-participant-runner-options-migration.ts';
import { ORG_EVAL_SCORECARD_MIGRATION } from './postgres-eval-scorecard-migration.ts';
import { ORG_EXECUTION_SANDBOX_POLICY_MIGRATION } from './postgres-execution-sandbox-policy-migration.ts';
import { ORG_FEEDS_ARCHIVE_MIGRATION } from './postgres-feeds-archive-migration.ts';
import { ORG_FEEDS_MIGRATION } from './postgres-feeds-migration.ts';
import { ORG_FEEDS_USER_PREFS_MIGRATION } from './postgres-feeds-user-prefs-migration.ts';
import { ORG_FLEET_MIGRATIONS } from './postgres-fleet-migrations.ts';
import { ORG_GRAPH_MODELS_MIGRATIONS } from './postgres-graph-models-migrations.ts';
import { ORG_ISSUE_EXECUTION_UNIQUE_MIGRATION } from './postgres-issue-execution-unique-migration.ts';
import { ORG_ISSUE_HIERARCHY_TYPES_MIGRATION } from './postgres-issue-hierarchy-types-migration.ts';
import { ORG_ISSUE_RELIABILITY_MIGRATION } from './postgres-issue-reliability-migration.ts';
import { ORG_ISSUE_SCRIPTS_MIGRATION } from './postgres-issue-scripts-migration.ts';
import { ORG_ISSUE_SCRIPTS_SETTLEMENT_MIGRATION } from './postgres-issue-scripts-settlement-migration.ts';
import { ORG_ISSUE_SEARCH_MIGRATION } from './postgres-issue-search-migration.ts';
import { ORG_ISSUE_START_DATE_MIGRATION } from './postgres-issue-start-date-migration.ts';
import { ORG_ISSUE_VERDICT_MIGRATION } from './postgres-issue-verdict-migration.ts';
import { ORG_KNOWLEDGE_MIGRATIONS } from './postgres-knowledge-migrations.ts';
import { ORG_MEMORY_MIGRATIONS } from './postgres-memory-migrations.ts';
import { type PostgresMigration, runPostgresMigrations } from './postgres-migration-runner.ts';
import { ORG_MODEL_CONCURRENCY_MIGRATION } from './postgres-model-concurrency-migration.ts';
import { ORG_MODEL_CONCURRENCY_OWNER_MIGRATION } from './postgres-model-concurrency-owner-migration.ts';
import { ORG_NODE_OS_SANDBOX_AVAILABLE_MIGRATION } from './postgres-node-os-sandbox-available-migration.ts';
import { ORG_NOTIFICATION_DELIVERY_MIGRATION } from './postgres-notification-delivery-migration.ts';
import { ORG_NOTIFICATION_DELIVERY_V2_MIGRATION } from './postgres-notification-delivery-v2-migration.ts';
import { ORG_NOTIFICATIONS_MIGRATIONS } from './postgres-notifications-migrations.ts';
import { ORG_PARTIAL_UNIQUE_INDEXES_MIGRATION } from './postgres-partial-unique-indexes-migration.ts';
import { ORG_PERF_INDEXES_MIGRATION } from './postgres-perf-indexes-migration.ts';
import { ORG_PROMPT_SKILLS_MIGRATION } from './postgres-prompt-skills-migration.ts';
import { ORG_PROMPTS_MIGRATION } from './postgres-prompts-migration.ts';
import { ORG_PROVIDER_RATE_LIMITS_MIGRATION } from './postgres-provider-rate-limits-migration.ts';
import { ORG_RULE_TARGETS_MIGRATIONS } from './postgres-rule-targets-migrations.ts';
import { ORG_RUN_CONCURRENCY_MIGRATION } from './postgres-run-concurrency-migration.ts';
import { ORG_RUN_STARTED_AT_MIGRATION } from './postgres-run-started-at-migration.ts';
import { ORG_RUN_STOP_REASON_MIGRATION } from './postgres-run-stop-reason-migration.ts';
import { ORG_RUN_TRIGGER_INSTANCE_MIGRATION } from './postgres-run-trigger-instance-migration.ts';
import { ORG_SETTINGS_MIGRATIONS } from './postgres-settings-migrations.ts';
import { ORG_SIDEBAR_ARCHIVE_MIGRATION } from './postgres-sidebar-archive-migration.ts';
import { ORG_SOURCES_DEFAULT_MIGRATION } from './postgres-sources-default-migration.ts';
import { ORG_SOURCES_PATHS_BACKUP_MIGRATION } from './postgres-sources-paths-backup-migration.ts';
import { ORG_STRUCTURE_MIGRATIONS } from './postgres-structure-migrations.ts';
import { ORG_SURFACE_MIGRATIONS } from './postgres-surfaces-migrations.ts';
import { ORG_THREAD_MESSAGE_RATINGS_MIGRATION } from './postgres-thread-message-ratings-migration.ts';
import { ORG_THREAD_SEARCH_MIGRATION } from './postgres-thread-search-migration.ts';
import { ORG_THREADS_MIGRATIONS } from './postgres-threads-migrations.ts';
import { ORG_USAGE_MIGRATIONS } from './postgres-usage-migrations.ts';
import { ORG_WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION } from './postgres-workflow-steps-pending-idempotency-migration.ts';
import { ORG_WORKFLOWS_MIGRATION } from './postgres-workflows-migration.ts';

export const ORG_SCHEMA_MIGRATIONS: readonly PostgresMigration[] = [
  ...ORG_CORE_MIGRATIONS,
  ...ORG_SURFACE_MIGRATIONS,
  ...ORG_ADDONS_MIGRATIONS,
  ...ORG_FLEET_MIGRATIONS,
  ...ORG_KNOWLEDGE_MIGRATIONS,
  ...ORG_MEMORY_MIGRATIONS,
  ...ORG_ACTOR_MIGRATIONS,
  ...ORG_STRUCTURE_MIGRATIONS,
  ...ORG_NOTIFICATIONS_MIGRATIONS,
  ...ORG_ASSIGNMENTS_MIGRATIONS,
  ...ORG_ESCALATIONS_MIGRATIONS,
  ...ORG_RULE_TARGETS_MIGRATIONS,
  ...ORG_THREADS_MIGRATIONS,
  ...ORG_ESCALATION_SEED_MIGRATIONS,
  ...ORG_AGENT_OWNERSHIP_MIGRATIONS,
  ...ORG_GRAPH_MODELS_MIGRATIONS,
  ...ORG_SETTINGS_MIGRATIONS,
  ...ORG_USAGE_MIGRATIONS,
  ORG_RUN_STOP_REASON_MIGRATION,
  ORG_RUN_TRIGGER_INSTANCE_MIGRATION,
  ORG_ISSUE_RELIABILITY_MIGRATION,
  ORG_ESCALATION_STATUS_AGED_MIGRATION,
  ORG_SOURCES_PATHS_BACKUP_MIGRATION,
  ORG_SOURCES_DEFAULT_MIGRATION,
  ORG_ISSUE_START_DATE_MIGRATION,
  ORG_ISSUE_HIERARCHY_TYPES_MIGRATION,
  ORG_ISSUE_VERDICT_MIGRATION,
  ORG_RUN_CONCURRENCY_MIGRATION,
  ORG_MODEL_CONCURRENCY_MIGRATION,
  ORG_MODEL_CONCURRENCY_OWNER_MIGRATION,
  ORG_RUN_STARTED_AT_MIGRATION,
  ORG_ISSUE_EXECUTION_UNIQUE_MIGRATION,
  ...ORG_CONTENT_GUARD_MIGRATIONS,
  ORG_PROVIDER_RATE_LIMITS_MIGRATION,
  ORG_NOTIFICATION_DELIVERY_MIGRATION,
  ORG_NOTIFICATION_DELIVERY_V2_MIGRATION,
  ORG_EVAL_BENCH_MIGRATION,
  ORG_EVAL_LAB_MIGRATION,
  ORG_EVAL_SCORECARD_MIGRATION,
  ORG_EVAL_PARTICIPANT_RUNNER_OPTIONS_MIGRATION,
  ORG_ISSUE_SCRIPTS_MIGRATION,
  ORG_ISSUE_SCRIPTS_SETTLEMENT_MIGRATION,
  ORG_ARCHIVE_MIGRATION,
  ORG_ARCHIVE_ORPHAN_EVAL_MIGRATION,
  ORG_WORKFLOWS_MIGRATION,
  ORG_WORKFLOW_STEPS_PENDING_IDEMPOTENCY_MIGRATION,
  ORG_SIDEBAR_ARCHIVE_MIGRATION,
  ORG_PROMPTS_MIGRATION,
  ORG_FEEDS_MIGRATION,
  ORG_FEEDS_USER_PREFS_MIGRATION,
  ORG_THREAD_MESSAGE_RATINGS_MIGRATION,
  ORG_FEEDS_ARCHIVE_MIGRATION,
  ORG_PARTIAL_UNIQUE_INDEXES_MIGRATION,
  ORG_PERF_INDEXES_MIGRATION,
  ORG_THREAD_SEARCH_MIGRATION,
  ORG_EXECUTION_SANDBOX_POLICY_MIGRATION,
  ORG_NODE_OS_SANDBOX_AVAILABLE_MIGRATION,
  ORG_PROMPT_SKILLS_MIGRATION,
  ORG_ISSUE_SEARCH_MIGRATION,
];
export async function migrateOrgSchema(database: Kysely<OrgDB>): Promise<void> {
  await runPostgresMigrations(
    database,
    'org_schema_migrations',
    'harnesys_org_schema_migrations',
    ORG_SCHEMA_MIGRATIONS,
  );
}
