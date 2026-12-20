import { migrateExistingIssueScriptRuns } from './org-migrations.issue-scripts-settlement.ts';
import {
  CREATE_ADDONS_SQL,
  CREATE_AGENT_CHANGES_SQL,
  CREATE_AGENT_MEMORY_SQL,
  CREATE_AGENTS_SQL,
  CREATE_APPROVALS_SQL,
  CREATE_ATTACHMENTS_SQL,
  CREATE_BOARD_RULES_SQL,
  CREATE_BOARD_STATUSES_SQL,
  CREATE_COMPACTION_REQUESTS_SQL,
  CREATE_DEPARTMENT_MEMBERS_SQL,
  CREATE_DEPARTMENTS_SQL,
  CREATE_EXECUTION_PROFILE_NODES_SQL,
  CREATE_EXECUTION_PROFILES_SQL,
  CREATE_ISSUE_ASSIGNMENTS_SQL,
  CREATE_ISSUE_ATTACHMENTS_SQL,
  CREATE_ISSUE_BOARDS_SQL,
  CREATE_ISSUE_COMMENTS_SQL,
  CREATE_ISSUE_DEPENDENCIES_SQL,
  CREATE_ISSUE_EXECUTIONS_SQL,
  CREATE_ISSUE_LABELS_SQL,
  CREATE_ISSUE_SCRIPT_RUNS_SQL,
  CREATE_ISSUES_SQL,
  CREATE_LLM_MODELS_SQL,
  CREATE_LLM_PROVIDERS_SQL,
  CREATE_MEMORY_CONSOLIDATIONS_SQL,
  CREATE_MEMORY_PROMOTIONS_SQL,
  CREATE_MEMORY_REFLECTS_SQL,
  CREATE_MODE_PRESETS_SQL,
  CREATE_MODEL_CONCURRENCY_LEASES_SQL,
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
  CREATE_THREAD_LOG_DELETIONS_SQL,
  CREATE_THREAD_MESSAGE_QUEUE_SQL,
  CREATE_THREAD_PLANS_SQL,
  CREATE_USAGE_SQL,
  DROP_LEGACY_TRIGGERS_SQL,
  ensureSourcesSchema,
  migrateAgentsExecutionProfileColumn,
  migrateAgentsPolicyColumns,
  migrateApprovalsResumeStateColumn,
  migrateApprovalsTable,
  migrateExecutionProfileIsolation,
  migrateIssueExecutionCorrelationIndex,
  migrateNodesDockerColumn,
  migrateSourcesVcsColumns,
  migrateStructureColumns,
  migrateThreadLogDeletionsClosedRange,
  migrateThreadPlansTable,
  migrateUsageTable,
} from './org-sql.ts';
import { CREATE_ACTORS_SQL } from './org-sql-actors.ts';
import { ensureAddonsPlatformSchema } from './org-sql-addons-platform.ts';
import { ensureNotificationDeliverySchema } from './org-sql-approvals-notifications.ts';
import { ensureAppsSchema } from './org-sql-apps.ts';
import { ensureBrowserSchema } from './org-sql-browser.ts';
import {
  CREATE_DASHBOARDS_SQL,
  migrateDashboardPresentationColumns,
} from './org-sql-dashboards.ts';
import {
  CREATE_ESCALATION_EVENTS_SQL,
  CREATE_ESCALATION_POLICIES_SQL,
  CREATE_ESCALATION_SEED_STATE_SQL,
  CREATE_ESCALATION_STEPS_SQL,
} from './org-sql-escalation.ts';
import { migrateEscalationPolicyStatusAgedColumns } from './org-sql-escalation-migrations.ts';
import {
  CREATE_INVITES_INDEX_SQL,
  CREATE_INVITES_SQL,
  ensureFleetSchema,
  migrateInvitesCodeHash,
  migratePendingRunEventsAttributionColumns,
} from './org-sql-fleet.ts';
import {
  CREATE_GUARD_FINDINGS_SQL,
  migrateGuardFindingColumns,
  migrateGuardReleaseColumns,
} from './org-sql-guard.ts';
import {
  assertIssuesStatusKey,
  assertRunEventsThreadScoped,
  assertRunsAgentSnapshot,
} from './org-sql-guards.ts';
import { CREATE_HOOK_RUNS_SQL } from './org-sql-hooks.ts';
import { CREATE_HOST_CONNECTIONS_SQL, CREATE_HOST_JOBS_SQL } from './org-sql-hosts.ts';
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
import { ensureKnowledgeSchema } from './org-sql-knowledge.ts';
import { ensureKnowledgeFts } from './org-sql-knowledge-schema.ts';
import {
  CREATE_MEMORY_TRACES_SQL,
  migrateAgentMemoryArchiveColumn,
  migrateAgentMemoryConsolidationColumns,
  migrateAgentMemoryEmbeddingColumns,
  migrateMemoryTraceFactIndex,
  migrateMemoryTracesInstructionsColumn,
} from './org-sql-memory.ts';
import {
  type ColumnInfo,
  migrateIssueColumns,
  migrateModePresetToolColumns,
  migratePendingPlacementsEnvironmentColumn,
  migrateRunsAttributionColumns,
  migrateRunsEnvironmentColumn,
  migrateRunsPurposeColumn,
  migrateRunsStopReasonColumn,
  migrateRunsWakeKeyColumn,
  migrateThreadMessageQueueModeColumn,
  migrateThreadMessageQueueQuoteColumn,
  migrateThreadMessageQueueTargetRunColumn,
  migrateThreadsPolicyContextWindow,
  migrateWorkspaceModeSandboxToThread,
} from './org-sql-migrations.ts';
import { CREATE_PERMISSION_RULES_SQL, migratePermissionRules } from './org-sql-permission-rules.ts';
import {
  CREATE_ORG_SETTINGS_SQL,
  migrateOrgSettingsContentGuardColumn,
} from './org-sql-settings.ts';
import { ensureThreadsSchema } from './org-sql-thread-schema.ts';
import {
  CREATE_WORKFLOWS_SQL,
  migrateWorkflowStepsPendingIdempotencyColumn,
} from './org-sql-workflows.ts';

export {
  migrateAgentMemoryArchiveColumn,
  migrateAgentMemoryConsolidationColumns,
  migrateAgentMemoryEmbeddingColumns,
  migrateMemoryTracesInstructionsColumn,
} from './org-sql-memory.ts';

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

export function migrateOrgMemorySettingsTriageRubricColumn(
  exec: (sql: string) => void,
  all: (sql: string) => ColumnInfo[],
): void {
  const present = new Set(all('PRAGMA table_info(org_memory_settings)').map((col) => col.name));
  if (present.size > 0 && !present.has('triage_rubric')) {
    exec('ALTER TABLE org_memory_settings ADD COLUMN triage_rubric TEXT');
  }
}

export function ensureOrgSchema(
  exec: (sql: string) => void,
  all?: (sql: string) => ColumnInfo[],
  orgId = '',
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
  exec(CREATE_ACTORS_SQL);
  migrateStructureColumns(exec, all);
  exec(CREATE_AGENTS_SQL);
  exec(CREATE_AGENT_CHANGES_SQL);
  exec(CREATE_HOOK_RUNS_SQL);
  exec(CREATE_GUARD_FINDINGS_SQL);
  if (all) {
    migrateGuardFindingColumns(exec, all);
    migrateGuardReleaseColumns(exec, all);
  }
  migrateAgentsPolicyColumns(exec, all);
  migrateAgentsExecutionProfileColumn(exec, all);
  exec(CREATE_DEPARTMENTS_SQL);
  exec(CREATE_DEPARTMENT_MEMBERS_SQL);
  exec(CREATE_MODE_PRESETS_SQL);
  migrateModePresetToolColumns(exec, all);
  exec(CREATE_PLUGINS_SQL);
  exec(CREATE_ADDONS_SQL);
  ensureAddonsPlatformSchema(exec, all);
  ensureKnowledgeSchema(exec, all, orgId);
  ensureKnowledgeFts(exec);
  ensureThreadsSchema(exec, all);
  exec(CREATE_ISSUE_BOARDS_SQL);
  exec(CREATE_BOARD_STATUSES_SQL);
  exec(CREATE_BOARD_RULES_SQL);
  migrateBoardRulesGuardsColumn(exec, all);
  migrateBoardRulesNameColumn(exec, all);
  exec(CREATE_ISSUE_LABELS_SQL);
  exec(CREATE_ISSUES_SQL);
  assertIssuesStatusKey(all);
  if (all) {
    migrateIssueColumns(exec, all);
  }
  migrateIssuesDispatchColumns(exec, all);
  exec(CREATE_ISSUE_ASSIGNMENTS_SQL);
  exec(CREATE_ISSUE_COMMENTS_SQL);
  exec(CREATE_ISSUE_DEPENDENCIES_SQL);
  exec(CREATE_ISSUE_ATTACHMENTS_SQL);
  exec(CREATE_ISSUE_EXECUTIONS_SQL);
  migrateExistingIssueScriptRuns(exec, all);
  exec(CREATE_ISSUE_SCRIPT_RUNS_SQL);
  exec(CREATE_ESCALATION_POLICIES_SQL);
  if (all) {
    migrateEscalationPolicyStatusAgedColumns(exec, all);
  }
  exec(CREATE_ESCALATION_STEPS_SQL);
  exec(CREATE_ESCALATION_EVENTS_SQL);
  exec(CREATE_ESCALATION_SEED_STATE_SQL);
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
    migrateRunsStopReasonColumn(exec, all);
  }
  exec(CREATE_RUN_EVENTS_SQL);
  assertRunEventsThreadScoped(all);
  exec(CREATE_THREAD_LOG_DELETIONS_SQL);
  migrateThreadLogDeletionsClosedRange(exec);
  exec(CREATE_RUN_SNAPSHOTS_SQL);
  exec(CREATE_ATTACHMENTS_SQL);
  exec(CREATE_THREAD_MESSAGE_QUEUE_SQL);
  exec(CREATE_COMPACTION_REQUESTS_SQL);
  ensureBrowserSchema(exec, all, orgId);
  exec(CREATE_APPROVALS_SQL);
  exec(CREATE_NOTIFICATIONS_SQL);
  ensureNotificationDeliverySchema(exec, all);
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
  exec(CREATE_MEMORY_TRACES_SQL);
  if (all) {
    migrateAgentMemoryConsolidationColumns(exec, all);
    migrateAgentMemoryEmbeddingColumns(exec, all);
    migrateAgentMemoryArchiveColumn(exec, all);
    migrateMemoryTracesInstructionsColumn(exec, all);
    migrateMemoryTraceFactIndex(exec);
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
  exec(CREATE_ORG_SETTINGS_SQL);
  if (all) {
    migrateOrgMemorySettingsModelColumns(exec, all);
    migrateOrgMemorySettingsTriageRubricColumn(exec, all);
    migrateOrgSettingsContentGuardColumn(exec, all);
  }
  exec(CREATE_MODEL_QUOTA_WINDOWS_SQL);
  exec(CREATE_MODEL_CONCURRENCY_LEASES_SQL);
  ensureFleetSchema(exec, all);
  exec(CREATE_HOST_CONNECTIONS_SQL);
  exec(CREATE_HOST_JOBS_SQL);
  migratePendingRunEventsAttributionColumns(exec, all);
  if (all) {
    migratePendingPlacementsEnvironmentColumn(exec, all);
    migrateWorkspaceModeSandboxToThread(exec, all);
  }
  exec(`${CREATE_DASHBOARDS_SQL}\n${CREATE_WORKFLOWS_SQL}`);
  migrateWorkflowStepsPendingIdempotencyColumn(exec, all);
  migrateDashboardPresentationColumns(exec, all);
  return worktreeBranchDupes;
}
