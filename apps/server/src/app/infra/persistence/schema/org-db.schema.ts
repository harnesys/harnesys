import type {
  InvitesTable,
  NodeCommandsTable,
  NodeSnapshotAcksTable,
  OrgExecutionReplicaTable,
  PendingPlacementsTable,
  PendingRunEventsTable,
  WorkerOrgOperationReceiptsTable,
} from './org-db.fleet.ts';
import type {
  AgentsTable,
  ApprovalsTable,
  AttachmentsTable,
  BoardRulesTable,
  BoardStatusesTable,
  BudgetMarksTable,
  CompactionRequestsTable,
  DepartmentsTable,
  EventClaimsTable,
  ExecutionProfileNodesTable,
  ExecutionProfilesTable,
  IssueAttachmentsTable,
  IssueBoardsTable,
  IssueCommentsTable,
  IssueDependenciesTable,
  IssueExecutionsTable,
  IssueLabelsTable,
  IssuesTable,
  LlmModelsTable,
  LlmProvidersTable,
  ModelQuotaReservationsTable,
  ModelQuotaWindowsTable,
  ModePresetsTable,
  NodesTable,
  NotificationsTable,
  OrgAuditTable,
  OrgConfigRevisionsTable,
  OrgExecutionSettingsTable,
  OrgsTable,
  OrgTicketKeysTable,
  PermissionRulesTable,
  PriceOverridesTable,
  RepositoryWorktreesTable,
  RunEventsTable,
  RunSnapshotsTable,
  RunsTable,
  SecretsTable,
  SignalsTable,
  SourceMaterializationProjectionsTable,
  SourceMaterializationsTable,
  SourceOperationGrantsTable,
  SourcesTable,
  SourceWriteLeasesTable,
  ThreadAgentsTable,
  ThreadLogDeletionsTable,
  ThreadMessageQueueTable,
  ThreadParticipantsTable,
  ThreadPlansTable,
  ThreadsTable,
  UsageTable,
} from './org-db.ts';

export interface OrgDB {
  runs: RunsTable;
  run_events: RunEventsTable;
  event_claims: EventClaimsTable;
  run_snapshots: RunSnapshotsTable;
  org_audit: OrgAuditTable;
  signals: SignalsTable;
  compaction_requests: CompactionRequestsTable;
  source_operation_grants: SourceOperationGrantsTable;
  source_write_leases: SourceWriteLeasesTable;
  org_config_revisions: OrgConfigRevisionsTable;
  model_quota_windows: ModelQuotaWindowsTable;
  model_quota_reservations: ModelQuotaReservationsTable;
  threads: ThreadsTable;
  attachments: AttachmentsTable;
  thread_agents: ThreadAgentsTable;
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
  permission_rules: PermissionRulesTable;
  secrets: SecretsTable;
  usage: UsageTable;
  budget_marks: BudgetMarksTable;
  price_overrides: PriceOverridesTable;
  notifications: NotificationsTable;
  agents: AgentsTable;
  departments: DepartmentsTable;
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
  issue_labels: IssueLabelsTable;
  issue_comments: IssueCommentsTable;
  issue_dependencies: IssueDependenciesTable;
  issue_attachments: IssueAttachmentsTable;
  issue_executions: IssueExecutionsTable;
  node_commands: NodeCommandsTable;
  node_snapshot_acks: NodeSnapshotAcksTable;
  worker_org_operation_receipts: WorkerOrgOperationReceiptsTable;
  pending_placements: PendingPlacementsTable;
  org_execution_replica: OrgExecutionReplicaTable;
  pending_run_events: PendingRunEventsTable;
  invites: InvitesTable;
}
