import {
  backfillThreadsResponderMode,
  CREATE_ADDONS_SQL,
  CREATE_AGENT_MEMORY_SQL,
  CREATE_AGENTS_SQL,
  CREATE_APPROVALS_SQL,
  CREATE_ATTACHMENTS_SQL,
  CREATE_BOARD_RULES_SQL,
  CREATE_BOARD_STATUSES_SQL,
  CREATE_BROWSER_CREDENTIALS_SQL,
  CREATE_BROWSER_LOGIN_ATTEMPTS_SQL,
  CREATE_COMPACTION_REQUESTS_SQL,
  CREATE_DEPARTMENTS_SQL,
  CREATE_EXECUTION_PROFILE_NODES_SQL,
  CREATE_EXECUTION_PROFILES_SQL,
  CREATE_ISSUE_ATTACHMENTS_SQL,
  CREATE_ISSUE_BOARDS_SQL,
  CREATE_ISSUE_COMMENTS_SQL,
  CREATE_ISSUE_DEPENDENCIES_SQL,
  CREATE_ISSUE_EXECUTIONS_SQL,
  CREATE_ISSUE_LABELS_SQL,
  CREATE_ISSUES_SQL,
  CREATE_KNOWLEDGE_SQL,
  CREATE_LLM_MODELS_SQL,
  CREATE_LLM_PROVIDERS_SQL,
  CREATE_MEMORY_CONSOLIDATIONS_SQL,
  CREATE_MEMORY_PROMOTIONS_SQL,
  CREATE_MEMORY_REFLECTS_SQL,
  CREATE_MODE_PRESETS_SQL,
  CREATE_MODEL_QUOTA_WINDOWS_SQL,
  CREATE_NODES_SQL,
  CREATE_NOTIFICATIONS_SQL,
  CREATE_ORG_EXECUTION_SETTINGS_SQL,
  CREATE_ORG_MEMORY_SETTINGS_SQL,
  CREATE_ORGS_SQL,
  CREATE_PLUGINS_SQL,
  CREATE_RUN_EVENTS_SQL,
  CREATE_RUN_SNAPSHOTS_SQL,
  CREATE_RUNS_SQL,
  CREATE_SECRETS_SQL,
  CREATE_SIGNALS_SQL,
  CREATE_THREAD_AGENTS_SQL,
  CREATE_THREAD_LOG_DELETIONS_SQL,
  CREATE_THREAD_MESSAGE_QUEUE_SQL,
  CREATE_THREAD_PARTICIPANTS_SQL,
  CREATE_THREAD_PLANS_SQL,
  CREATE_THREADS_ISSUE_IDX_SQL,
  CREATE_THREADS_SQL,
  CREATE_USAGE_SQL,
  DROP_LEGACY_TRIGGERS_SQL,
  ensureKnowledgeFts,
  ensureSourcesSchema,
  migrateAgentsDepartmentColumn,
  migrateAgentsExecutionProfileColumn,
  migrateAgentsPolicyColumns,
  migrateApprovalsResumeStateColumn,
  migrateApprovalsTable,
  migrateBrowserCredentialPreLoginColumn,
  migrateExecutionProfileIsolation,
  migrateIssueExecutionCorrelationIndex,
  migrateNodesDockerColumn,
  migrateSourcesVcsColumns,
  migrateThreadLogDeletionsClosedRange,
  migrateThreadPlansTable,
  migrateThreadsInheritedEventCount,
  migrateUsageTable,
} from './org-sql.ts';
import {
  ensureAddonsPlatformSchema,
  migrateTriggerFireJournalColumns,
  migrateTriggerInstructionsColumn,
} from './org-sql-addons-platform.ts';
import { ensureAppsSchema } from './org-sql-apps.ts';
import {
  CREATE_DASHBOARDS_SQL,
  migrateDashboardPresentationColumns,
} from './org-sql-dashboards.ts';
import {
  CREATE_INVITES_INDEX_SQL,
  CREATE_INVITES_SQL,
  ensureFleetSchema,
  migrateInvitesCodeHash,
  migratePendingRunEventsAttributionColumns,
} from './org-sql-fleet.ts';
import {
  assertIssuesStatusKey,
  assertRunEventsThreadScoped,
  assertRunsAgentSnapshot,
  assertThreadsKindIsConversation,
  assertThreadsOwnMembership,
  assertThreadsThreadSeq,
} from './org-sql-guards.ts';
import { CREATE_HOOK_RUNS_SQL } from './org-sql-hooks.ts';
import {
  CREATE_INTEGRATION_EVENTS_DELIVERY_IDX_SQL,
  CREATE_INTEGRATION_EVENTS_SQL,
} from './org-sql-integration-events.ts';
import {
  CREATE_INTEGRATION_OAUTH_SESSIONS_IDX_SQL,
  CREATE_INTEGRATION_OAUTH_SESSIONS_SQL,
} from './org-sql-integration-sessions.ts';
import { CREATE_INTEGRATIONS_SQL } from './org-sql-integrations.ts';
import {
  migrateBoardRulesGuardsColumn,
  migrateBoardRulesNameColumn,
  migrateIssuesDispatchColumns,
} from './org-sql-issue-migrations.ts';
import {
  type ColumnInfo,
  migrateIssuesBranchColumns,
  migrateModePresetToolColumns,
  migratePendingPlacementsEnvironmentColumn,
  migrateRunsAttributionColumns,
  migrateRunsEnvironmentColumn,
  migrateRunsPurposeColumn,
  migrateRunsWakeKeyColumn,
  migrateThreadMessageQueueModeColumn,
  migrateThreadMessageQueueQuoteColumn,
  migrateThreadMessageQueueTargetRunColumn,
  migrateThreadsBindingColumns,
  migrateThreadsPolicyContextWindow,
  migrateThreadsWorkspaceRefColumn,
  migrateWorkspaceModeSandboxToThread,
} from './org-sql-migrations.ts';
import { CREATE_PERMISSION_RULES_SQL, migratePermissionRules } from './org-sql-permission-rules.ts';

export function migrateAgentMemoryConsolidationColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(memory_facts)').map((col) => col.name));
  const columns = [
    { name: 'importance', ddl: 'INTEGER NOT NULL DEFAULT 5' },
    { name: 'last_accessed_at', ddl: 'TEXT' },
    { name: 'access_count', ddl: 'INTEGER NOT NULL DEFAULT 0' },
    { name: 'superseded_by', ddl: 'TEXT' },
  ];
  for (const column of columns) {
    if (!present.has(column.name)) {
      exec(`ALTER TABLE memory_facts ADD COLUMN ${column.name} ${column.ddl}`);
    }
  }
}

export function migrateAgentMemoryEmbeddingColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(memory_facts)').map((col) => col.name));
  const columns = [
    { name: 'embedding', ddl: 'BLOB' },
    { name: 'embedding_model', ddl: 'TEXT' },
    { name: 'embed_error', ddl: 'TEXT' },
  ];
  for (const column of columns) {
    if (!present.has(column.name)) {
      exec(`ALTER TABLE memory_facts ADD COLUMN ${column.name} ${column.ddl}`);
    }
  }
}

export function migrateKnowledgeChunksEmbedModel(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(knowledge_chunks)').map((col) => col.name));
  if (present.size > 0 && !present.has('embed_model')) {
    exec('ALTER TABLE knowledge_chunks ADD COLUMN embed_model TEXT');
  }
}

function ensureKnowledgeSchema(exec: (sql: string) => void, all?: (sql: string) => ColumnInfo[]): void {
  exec(CREATE_KNOWLEDGE_SQL);
  if (all) {
    migrateKnowledgeChunksEmbedModel(exec, all);
  }
}

export function cleanupMemoryFactsOrphanThreads(exec: (sql: string) => void): void {
  exec(
    'DELETE FROM memory_facts WHERE thread_id IS NOT NULL AND thread_id NOT IN (SELECT id FROM threads)',
  );
}

export function migrateOrgMemorySettingsModelColumns(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(org_memory_settings)').map((col) => col.name));
  if (present.size === 0) {
    return;
  }
  if (!present.has('embed_model_id')) {
    exec('ALTER TABLE org_memory_settings ADD COLUMN embed_model_id TEXT');
  }
  if (!present.has('decision_model_id')) {
    exec('ALTER TABLE org_memory_settings ADD COLUMN decision_model_id TEXT');
  }
  if (!present.has('embed_provider')) {
    return;
  }
  exec(`UPDATE org_memory_settings SET embed_model_id = (
    SELECT m.id
    FROM llm_models m
    JOIN llm_providers p ON p.id = m.provider_id
    WHERE m.name = org_memory_settings.embed_model
      AND p.name = org_memory_settings.embed_provider
    LIMIT 1
  )`);
  exec('ALTER TABLE org_memory_settings DROP COLUMN embed_provider');
  exec('ALTER TABLE org_memory_settings DROP COLUMN embed_model');
}

export function ensureOrgSchema(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
): number {
  exec(CREATE_ORGS_SQL);
  exec(CREATE_NODES_SQL);
  migrateNodesDockerColumn(exec, all);
  exec(CREATE_INVITES_SQL);
  if (all) {
    migrateInvitesCodeHash(exec, all);
  }
  exec(CREATE_INVITES_INDEX_SQL);
  exec(CREATE_SECRETS_SQL);
  const worktreeBranchDupes = ensureSourcesSchema(exec, all);
  migrateSourcesVcsColumns(exec, all);
  exec(CREATE_INTEGRATIONS_SQL);
  exec(CREATE_INTEGRATION_EVENTS_SQL);
  exec(CREATE_INTEGRATION_EVENTS_DELIVERY_IDX_SQL);
  exec(CREATE_INTEGRATION_OAUTH_SESSIONS_SQL);
  exec(CREATE_INTEGRATION_OAUTH_SESSIONS_IDX_SQL);
  ensureAppsSchema(exec, all);
  exec(CREATE_LLM_PROVIDERS_SQL);
  exec(CREATE_LLM_MODELS_SQL);
  exec(CREATE_AGENTS_SQL);
  exec(CREATE_HOOK_RUNS_SQL);
  migrateAgentsPolicyColumns(exec, all);
  migrateAgentsExecutionProfileColumn(exec, all);
  migrateAgentsDepartmentColumn(exec, all);
  exec(CREATE_DEPARTMENTS_SQL);
  exec(CREATE_MODE_PRESETS_SQL);
  migrateModePresetToolColumns(exec, all);
  exec(CREATE_PLUGINS_SQL);
  exec(CREATE_ADDONS_SQL);
  ensureAddonsPlatformSchema(exec);
  if (all) {
    migrateTriggerInstructionsColumn(exec, all);
    migrateTriggerFireJournalColumns(exec, all);
  }
  ensureKnowledgeSchema(exec, all);
  ensureKnowledgeFts(exec);
  exec(CREATE_THREADS_SQL);
  assertThreadsOwnMembership(all);
  assertThreadsKindIsConversation(all);
  migrateThreadsInheritedEventCount(exec, all);
  if (all) {
    migrateThreadsBindingColumns(exec, all);
    migrateThreadsWorkspaceRefColumn(exec, all);
  }
  assertThreadsThreadSeq(all);
  exec(CREATE_THREAD_AGENTS_SQL);
  exec(CREATE_THREAD_PARTICIPANTS_SQL);
  exec(CREATE_THREADS_ISSUE_IDX_SQL);
  backfillThreadsResponderMode(exec);
  exec(CREATE_ISSUE_BOARDS_SQL);
  exec(CREATE_BOARD_STATUSES_SQL);
  exec(CREATE_BOARD_RULES_SQL);
  migrateBoardRulesGuardsColumn(exec, all);
  migrateBoardRulesNameColumn(exec, all);
  exec(CREATE_ISSUE_LABELS_SQL);
  exec(CREATE_ISSUES_SQL);
  assertIssuesStatusKey(all);
  if (all) {
    migrateIssuesBranchColumns(exec, all);
  }
  migrateIssuesDispatchColumns(exec, all);
  exec(CREATE_ISSUE_COMMENTS_SQL);
  exec(CREATE_ISSUE_DEPENDENCIES_SQL);
  exec(CREATE_ISSUE_ATTACHMENTS_SQL);
  exec(CREATE_ISSUE_EXECUTIONS_SQL);
  exec(CREATE_SIGNALS_SQL);
  if (all) {
    migrateIssueExecutionCorrelationIndex(exec, all);
  }
  if (all) {
    migrateRunsWakeKeyColumn(exec, all);
  }
  exec(CREATE_RUNS_SQL);
  assertRunsAgentSnapshot(all);
  if (all) {
    migrateRunsAttributionColumns(exec, all);
    migrateRunsEnvironmentColumn(exec, all);
    migrateRunsPurposeColumn(exec, all);
  }
  exec(CREATE_RUN_EVENTS_SQL);
  assertRunEventsThreadScoped(all);
  exec(CREATE_THREAD_LOG_DELETIONS_SQL);
  migrateThreadLogDeletionsClosedRange(exec);
  exec(CREATE_RUN_SNAPSHOTS_SQL);
  exec(CREATE_ATTACHMENTS_SQL);
  exec(CREATE_THREAD_MESSAGE_QUEUE_SQL);
  exec(CREATE_COMPACTION_REQUESTS_SQL);
  exec(CREATE_BROWSER_CREDENTIALS_SQL);
  migrateBrowserCredentialPreLoginColumn(exec, all);
  exec(CREATE_BROWSER_LOGIN_ATTEMPTS_SQL);
  exec(CREATE_APPROVALS_SQL);
  exec(CREATE_NOTIFICATIONS_SQL);
  if (all) {
    migrateApprovalsTable(exec, all);
    migrateApprovalsResumeStateColumn(exec, all);
  }
  exec(DROP_LEGACY_TRIGGERS_SQL);
  exec(CREATE_PERMISSION_RULES_SQL);
  if (all) {
    migratePermissionRules(exec, all);
  }
  if (all) {
    migrateThreadsPolicyContextWindow(exec, all);
    migrateThreadMessageQueueModeColumn(exec, all);
    migrateThreadMessageQueueTargetRunColumn(exec, all);
    migrateThreadMessageQueueQuoteColumn(exec, all);
  }
  exec(CREATE_THREAD_PLANS_SQL);
  if (all) {
    migrateThreadPlansTable(exec, all);
  }
  exec(CREATE_AGENT_MEMORY_SQL);
  exec(CREATE_MEMORY_CONSOLIDATIONS_SQL);
  exec(CREATE_MEMORY_REFLECTS_SQL);
  exec(CREATE_MEMORY_PROMOTIONS_SQL);
  if (all) {
    migrateAgentMemoryConsolidationColumns(exec, all);
    migrateAgentMemoryEmbeddingColumns(exec, all);
  }
  cleanupMemoryFactsOrphanThreads(exec);
  exec(CREATE_USAGE_SQL);
  if (all) {
    migrateUsageTable(exec, all);
  }
  exec(CREATE_EXECUTION_PROFILES_SQL);
  migrateExecutionProfileIsolation(exec, all);
  exec(CREATE_EXECUTION_PROFILE_NODES_SQL);
  exec(CREATE_ORG_EXECUTION_SETTINGS_SQL);
  exec(CREATE_ORG_MEMORY_SETTINGS_SQL);
  if (all) {
    migrateOrgMemorySettingsModelColumns(exec, all);
  }
  exec(CREATE_MODEL_QUOTA_WINDOWS_SQL);
  ensureFleetSchema(exec);
  migratePendingRunEventsAttributionColumns(exec, all);
  if (all) {
    migratePendingPlacementsEnvironmentColumn(exec, all);
    migrateWorkspaceModeSandboxToThread(exec, all);
  }
  exec(CREATE_DASHBOARDS_SQL);
  migrateDashboardPresentationColumns(exec, all);
  return worktreeBranchDupes;
}
