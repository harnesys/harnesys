import type { ActorsTable } from './org-db.actors.ts';
import type {
  AddonBindingsTable,
  AddonConfigTable,
  AddonJobStateTable,
  AddonTables,
  AddonTransportBindingsTable,
  AddonTransportOutboundTable,
  AddonTransportSessionsTable,
  AddonTriggerDeferredPostsTable,
  AddonTriggerFiresTable,
  AddonTriggerInstancesTable,
  AddonTriggerPendingPostsTable,
  AddonTriggerScriptRunsTable,
  AddonWorkerLeasesTable,
  OrgAddonsTable,
} from './org-db.addons.ts';
import type {
  AgentChangesTable,
  AgentOwnerBackfillStateTable,
  AgentsTable,
  DepartmentMembersTable,
  DepartmentsTable,
  TeamBootstrapRunsTable,
} from './org-db.agents.ts';
import type {
  AppAccountsTable,
  AppsTable,
  BrowserCredentialsTable,
  BrowserLoginAttemptsTable,
} from './org-db.apps.ts';
import type {
  DashboardsTable,
  DashboardWidgetStateTable,
  DashboardWidgetsTable,
} from './org-db.dashboards.ts';
import type {
  EscalationEventsTable,
  EscalationPoliciesTable,
  EscalationSeedStateTable,
  EscalationStepsTable,
} from './org-db.escalation.ts';
import type { EvalTables } from './org-db.eval.ts';
import type {
  InvitesTable,
  NodeCommandsTable,
  NodeSnapshotAcksTable,
  OrgExecutionReplicaTable,
  PendingPlacementsTable,
  PendingRunEventsTable,
  RunAdmissionLeasesTable,
  WorkerOrgOperationReceiptsTable,
} from './org-db.fleet.ts';
import type { GuardTables } from './org-db.guard.ts';
import type { HookRunsTable } from './org-db.hooks.ts';
import type { HostConnectionsTable, HostJobsTable } from './org-db.hosts.ts';
import type {
  BoardRulesTable,
  BoardStatusesTable,
  IssueAssignmentsTable,
  IssueAttachmentsTable,
  IssueBoardsTable,
  IssueCommentsTable,
  IssueDependenciesTable,
  IssueExecutionsTable,
  IssueLabelsTable,
  IssueScriptRunsTable,
  IssuesTable,
} from './org-db.issues.ts';
import type {
  KnowledgeChunksTable,
  KnowledgeFilesTable,
  KnowledgeIndexStateTable,
  KnowledgeRootsTable,
  KnowledgeSettingsTable,
  KnowledgeVectorsTable,
} from './org-db.knowledge.ts';
import type { NodesTable, OrgsTable, OrgTicketKeysTable } from './org-db.machine.ts';
import type {
  MemoryConsolidationsTable,
  MemoryFactsTable,
  MemoryPinsTable,
  MemoryPromotionsTable,
  MemoryReflectsTable,
  MemoryRetrievalsTable,
  MemoryTracesTable,
  OrgMemorySettingsTable,
} from './org-db.memory.ts';
import type { ApprovalsTable, ModePresetsTable } from './org-db.plans.ts';
import type {
  PluginApprovalsTable,
  PluginServerStateTable,
  PluginsTable,
} from './org-db.plugins.ts';
import type { PromptsTable } from './org-db.prompts.ts';

export type { PromptsTable } from './org-db.prompts.ts';

import type {
  ExecutionProfileNodesTable,
  ExecutionProfilesTable,
  LlmModelsTable,
  LlmProvidersTable,
  OrgExecutionSettingsTable,
} from './org-db.providers.ts';
import type {
  AttachmentsTable,
  CompactionRequestsTable,
  EventClaimsTable,
  ModelUsageTables,
  OrgAuditTable,
  OrgConfigRevisionsTable,
  RunEventsTable,
  RunSnapshotsTable,
  RunsTable,
  SignalsTable,
  SourceOperationGrantsTable,
  SourceWriteLeasesTable,
  ThreadLogDeletionsTable,
  ThreadMembersTable,
  ThreadMessageQueueTable,
  ThreadParticipantsTable,
  ThreadPlansTable,
  ThreadReadStatesTable,
  ThreadsTable,
} from './org-db.runtime.ts';
import type { OrgSettingsTable } from './org-db.settings.ts';
import type {
  PermissionRulesTable,
  RepositoryWorktreesTable,
  SourceBackupSelectionTable,
  SourceMaterializationProjectionsTable,
  SourceMaterializationsTable,
  SourcePathLocksTable,
  SourcesTable,
} from './org-db.sources.ts';
import type {
  BudgetMarksTable,
  NotificationsTable,
  NotificationTables,
  PriceOverridesTable,
  SecretsTable,
  UsageTable,
} from './org-db.usage.ts';
import type { WorkflowTables } from './org-db.workflows.ts';

export type * from './org-db.eval.ts';
export type * from './org-db.issues.ts';
export type * from './org-db.usage.ts';
export type * from './org-db.workflows.ts';
export type {
  ActorsTable,
  AddonBindingsTable,
  AddonConfigTable,
  AddonJobStateTable,
  AddonTables,
  AddonTransportBindingsTable,
  AddonTransportOutboundTable,
  AddonTransportSessionsTable,
  AddonTriggerDeferredPostsTable,
  AddonTriggerFiresTable,
  AddonTriggerInstancesTable,
  AddonTriggerPendingPostsTable,
  AddonTriggerScriptRunsTable,
  AddonWorkerLeasesTable,
  AgentChangesTable,
  AgentOwnerBackfillStateTable,
  AgentsTable,
  AppAccountsTable,
  ApprovalsTable,
  AppsTable,
  AttachmentsTable,
  BrowserCredentialsTable,
  BrowserLoginAttemptsTable,
  CompactionRequestsTable,
  DashboardsTable,
  DashboardWidgetStateTable,
  DashboardWidgetsTable,
  DepartmentMembersTable,
  DepartmentsTable,
  EscalationEventsTable,
  EscalationPoliciesTable,
  EscalationSeedStateTable,
  EscalationStepsTable,
  EventClaimsTable,
  ExecutionProfileNodesTable,
  ExecutionProfilesTable,
  HookRunsTable,
  HostConnectionsTable,
  HostJobsTable,
  InvitesTable,
  KnowledgeChunksTable,
  KnowledgeFilesTable,
  KnowledgeIndexStateTable,
  KnowledgeRootsTable,
  KnowledgeSettingsTable,
  KnowledgeVectorsTable,
  LlmModelsTable,
  LlmProvidersTable,
  MemoryConsolidationsTable,
  MemoryFactsTable,
  MemoryPinsTable,
  MemoryPromotionsTable,
  MemoryReflectsTable,
  MemoryTracesTable,
  ModelUsageTables,
  ModePresetsTable,
  NodeCommandsTable,
  NodeSnapshotAcksTable,
  NodesTable,
  OrgAddonsTable,
  OrgAuditTable,
  OrgConfigRevisionsTable,
  OrgExecutionReplicaTable,
  OrgExecutionSettingsTable,
  OrgMemorySettingsTable,
  OrgSettingsTable,
  OrgsTable,
  OrgTicketKeysTable,
  PendingPlacementsTable,
  PendingRunEventsTable,
  PermissionRulesTable,
  PluginApprovalsTable,
  PluginServerStateTable,
  PluginsTable,
  RepositoryWorktreesTable,
  RunAdmissionLeasesTable,
  RunEventsTable,
  RunSnapshotsTable,
  RunsTable,
  SignalsTable,
  SourceBackupSelectionTable,
  SourceMaterializationProjectionsTable,
  SourceMaterializationsTable,
  SourceOperationGrantsTable,
  SourcePathLocksTable,
  SourcesTable,
  SourceWriteLeasesTable,
  TeamBootstrapRunsTable,
  ThreadLogDeletionsTable,
  ThreadMembersTable,
  ThreadMessageQueueTable,
  ThreadParticipantsTable,
  ThreadPlansTable,
  ThreadReadStatesTable,
  ThreadsTable,
  WorkerOrgOperationReceiptsTable,
};
export interface OrgDB extends AddonTables, ModelUsageTables, GuardTables, NotificationTables {
  actors: ActorsTable;
  runs: RunsTable;
  run_events: RunEventsTable;
  event_claims: EventClaimsTable;
  run_snapshots: RunSnapshotsTable;
  org_audit: OrgAuditTable;
  memory_pins: MemoryPinsTable;
  memory_facts: MemoryFactsTable;
  memory_consolidations: MemoryConsolidationsTable;
  memory_reflects: MemoryReflectsTable;
  memory_promotions: MemoryPromotionsTable;
  memory_traces: MemoryTracesTable;
  memory_retrievals: MemoryRetrievalsTable;
  org_memory_settings: OrgMemorySettingsTable;
  org_settings: OrgSettingsTable;
  signals: SignalsTable;
  compaction_requests: CompactionRequestsTable;
  source_operation_grants: SourceOperationGrantsTable;
  source_write_leases: SourceWriteLeasesTable;
  org_config_revisions: OrgConfigRevisionsTable;
  threads: ThreadsTable;
  attachments: AttachmentsTable;
  thread_members: ThreadMembersTable;
  thread_read_states: ThreadReadStatesTable;
  thread_participants: ThreadParticipantsTable;
  thread_plans: ThreadPlansTable;
  approvals: ApprovalsTable;
  mode_presets: ModePresetsTable;
  thread_log_deletions: ThreadLogDeletionsTable;
  thread_message_queue: ThreadMessageQueueTable;
  sources: SourcesTable;
  source_materializations: SourceMaterializationsTable;
  source_materialization_projections: SourceMaterializationProjectionsTable;
  repository_worktrees: RepositoryWorktreesTable;
  source_path_locks: SourcePathLocksTable;
  source_backup_selection: SourceBackupSelectionTable;
  permission_rules: PermissionRulesTable;
  secrets: SecretsTable;
  usage: UsageTable;
  budget_marks: BudgetMarksTable;
  price_overrides: PriceOverridesTable;
  notifications: NotificationsTable;
  agents: AgentsTable;
  agent_changes: AgentChangesTable;
  agent_owner_backfill_state: AgentOwnerBackfillStateTable;
  team_bootstrap_runs: TeamBootstrapRunsTable;
  departments: DepartmentsTable;
  department_members: DepartmentMembersTable;
  escalation_policies: EscalationPoliciesTable;
  escalation_steps: EscalationStepsTable;
  escalation_events: EscalationEventsTable;
  escalation_seed_state: EscalationSeedStateTable;
  org_ticket_keys: OrgTicketKeysTable;
  llm_providers: LlmProvidersTable;
  llm_models: LlmModelsTable;
  execution_profiles: ExecutionProfilesTable;
  execution_profile_nodes: ExecutionProfileNodesTable;
  org_execution_settings: OrgExecutionSettingsTable;
  orgs: OrgsTable;
  nodes: NodesTable;
  issue_boards: IssueBoardsTable;
  board_statuses: BoardStatusesTable;
  board_rules: BoardRulesTable;
  issues: IssuesTable;
  issue_assignments: IssueAssignmentsTable;
  issue_labels: IssueLabelsTable;
  issue_comments: IssueCommentsTable;
  issue_dependencies: IssueDependenciesTable;
  issue_attachments: IssueAttachmentsTable;
  issue_executions: IssueExecutionsTable;
  issue_script_runs: IssueScriptRunsTable;
  node_commands: NodeCommandsTable;
  node_snapshot_acks: NodeSnapshotAcksTable;
  worker_org_operation_receipts: WorkerOrgOperationReceiptsTable;
  pending_placements: PendingPlacementsTable;
  run_admission_leases: RunAdmissionLeasesTable;
  org_execution_replica: OrgExecutionReplicaTable;
  pending_run_events: PendingRunEventsTable;
  invites: InvitesTable;
  host_connections: HostConnectionsTable;
  host_jobs: HostJobsTable;
  apps: AppsTable;
  app_accounts: AppAccountsTable;
  browser_credentials: BrowserCredentialsTable;
  browser_login_attempts: BrowserLoginAttemptsTable;
  plugins: PluginsTable;
  plugin_approvals: PluginApprovalsTable;
  plugin_server_state: PluginServerStateTable;
  prompts: PromptsTable;
  dashboards: DashboardsTable;
  dashboard_widgets: DashboardWidgetsTable;
  dashboard_widget_state: DashboardWidgetStateTable;
  hook_runs: HookRunsTable;
  knowledge_roots: KnowledgeRootsTable;
  knowledge_files: KnowledgeFilesTable;
  knowledge_chunks: KnowledgeChunksTable;
  knowledge_index_state: KnowledgeIndexStateTable;
  knowledge_settings: KnowledgeSettingsTable;
  knowledge_vectors: KnowledgeVectorsTable;
}
export interface OrgDB extends EvalTables, WorkflowTables {}
