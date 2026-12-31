import { A2AController } from './rest/a2a.controller.ts';
import { A2AAdminController } from './rest/a2a-admin.controller.ts';
import { AccountSecurityController } from './rest/account-security.controller.ts';
import { AccountsController } from './rest/accounts.controller.ts';
import { ActorsController } from './rest/actors.controller.ts';
import { AddonPublicRoutesController } from './rest/addon-public-routes.controller.ts';
import { AddonRoutesController } from './rest/addon-routes.controller.ts';
import { AddonViewersController } from './rest/addon-viewers.controller.ts';
import { AddonsDiagnosticsController } from './rest/addons-diagnostics.controller.ts';
import { AddonsEventsController } from './rest/addons-events.controller.ts';
import { AddonsOrgController } from './rest/addons-org.controller.ts';
import { AddonsOrgJobsController } from './rest/addons-org-jobs.controller.ts';
import { AddonsOrgSourcesController } from './rest/addons-org-sources.controller.ts';
import { AddonsOrgTriggersController } from './rest/addons-org-triggers.controller.ts';
import { AddonsPackagesController } from './rest/addons-packages.controller.ts';
import { AgUiController } from './rest/ag-ui.controller.ts';
import { AgentHooksController } from './rest/agent-hooks.controller.ts';
import { AgentsController } from './rest/agents.controller.ts';
import { ApprovalsController } from './rest/approvals.controller.ts';
import { AppsController } from './rest/apps.controller.ts';
import { AppsCatalogController } from './rest/apps-catalog.controller.ts';
import { AppsConnectPublicController } from './rest/apps-connect-public.controller.ts';
import { AppsHookController } from './rest/apps-hook.controller.ts';
import { AppsOAuthCallbackController } from './rest/apps-oauth-callback.controller.ts';
import { AuditController } from './rest/audit.controller.ts';
import { AutomationsController } from './rest/automations.controller.ts';
import { BoardsController } from './rest/boards.controller.ts';
import { BrowserController } from './rest/browser.controller.ts';
import { CapabilitiesController } from './rest/capabilities.controller.ts';
import { CapacityController } from './rest/capacity.controller.ts';
import { CatalogController } from './rest/catalog.controller.ts';
import { ConnectController } from './rest/connect.controller.ts';
import { ContentController } from './rest/content.controller.ts';
import { ContentGuardController } from './rest/content-guard.controller.ts';
import { ContentSearchController } from './rest/content-search.controller.ts';
import { DashboardsController } from './rest/dashboards.controller.ts';
import { DepartmentsController } from './rest/departments.controller.ts';
import { DiscoveryController } from './rest/discovery.controller.ts';
import { EscalationEventsController } from './rest/escalation-events.controller.ts';
import { EscalationPoliciesController } from './rest/escalation-policies.controller.ts';
import { EulaController } from './rest/eula.controller.ts';
import { EvalBenchController } from './rest/eval-bench.controller.ts';
import { EvalBenchLifecycleController } from './rest/eval-bench-lifecycle.controller.ts';
import { EvalParticipantController } from './rest/eval-participant.controller.ts';
import { EvalReportController } from './rest/eval-report.controller.ts';
import { EvalScorecardController } from './rest/eval-scorecard.controller.ts';
import { EvalSuiteController } from './rest/eval-suite.controller.ts';
import { EvalVariantController } from './rest/eval-variant.controller.ts';
import { EventsCatalogController } from './rest/events-catalog.controller.ts';
import { EventsWatchController } from './rest/events-watch.controller.ts';
import { FeedsController } from './rest/feeds.controller.ts';
import { FileRulesController } from './rest/file-rules.controller.ts';
import { FleetController } from './rest/fleet.controller.ts';
import { FleetNodesController } from './rest/fleet-nodes.controller.ts';
import { HarnessController } from './rest/harness.controller.ts';
import { HealthController } from './rest/health.controller.ts';
import { HostBrowseController } from './rest/host-browse.controller.ts';
import { HostDoctorController } from './rest/host-doctor.controller.ts';
import { HostFsController } from './rest/host-fs.controller.ts';
import { HostJobsController } from './rest/host-jobs.controller.ts';
import { HostSkillsController } from './rest/host-skills.controller.ts';
import { HostsController } from './rest/hosts.controller.ts';
import { IdentityLinksController } from './rest/identity-links.controller.ts';
import { InboxController } from './rest/inbox.controller.ts';
import { IssueAssignmentsController } from './rest/issue-assignments.controller.ts';
import { IssueDispatchController } from './rest/issue-dispatch.controller.ts';
import { IssueEscalationsController } from './rest/issue-escalations.controller.ts';
import { IssuesController } from './rest/issues.controller.ts';
import { KnowledgeController } from './rest/knowledge.controller.ts';
import { KnowledgeOrgController } from './rest/knowledge-org.controller.ts';
import { LabelsController } from './rest/labels.controller.ts';
import { LspController } from './rest/lsp.controller.ts';
import { McpController } from './rest/mcp.controller.ts';
import { InvitesController, MembersController } from './rest/members.controller.ts';
import { MemoryController, MemoryStatusController } from './rest/memory.controller.ts';
import { ModePresetsController } from './rest/mode-presets.controller.ts';
import { ModelImageController } from './rest/model-image.controller.ts';
import { ModelSpeechController } from './rest/model-speech.controller.ts';
import { ModelTranscriptionController } from './rest/model-transcription.controller.ts';
import { ModelVoicesController } from './rest/model-voices.controller.ts';
import { NotificationSettingsController } from './rest/notification-settings.controller.ts';
import {
  NotificationChannelsController,
  NotificationsController,
} from './rest/notifications.controller.ts';
import { OrgBackupController } from './rest/org-backup.controller.ts';
import { OrgGitController } from './rest/org-git.controller.ts';
import { OrgsController } from './rest/orgs.controller.ts';
import { PermissionRulesController } from './rest/permission-rules.controller.ts';
import { PersonalSkillsController } from './rest/personal-skills.controller.ts';
import { PlacementQueueController } from './rest/placement-queue.controller.ts';
import {
  PluginCatalogController,
  PluginRegistriesController,
} from './rest/plugin-registries.controller.ts';
import { PluginsController } from './rest/plugins.controller.ts';
import { PresetsController } from './rest/presets.controller.ts';
import { PreviewController } from './rest/preview.controller.ts';
import { PromptsController } from './rest/prompts.controller.ts';
import { ProvidersController } from './rest/providers.controller.ts';
import { PushRotationController } from './rest/push-rotation.controller.ts';
import { SessionController } from './rest/session.controller.ts';
import { SkillProposalsController } from './rest/skill-proposals.controller.ts';
import { SkillsController } from './rest/skills.controller.ts';
import { SkillsSearchController } from './rest/skills-search.controller.ts';
import { SourceGitController } from './rest/source-git.controller.ts';
import { SourceGitCredentialController } from './rest/source-git-credential.controller.ts';
import { SourceGitHooksController } from './rest/source-git-hooks.controller.ts';
import { SourceGitRefsController } from './rest/source-git-refs.controller.ts';
import { SourceMaterializeController } from './rest/source-materialize.controller.ts';
import { SourceVcsController } from './rest/source-vcs.controller.ts';
import { SourceWorktreesController } from './rest/source-worktrees.controller.ts';
import { SourcesController } from './rest/sources.controller.ts';
import { OrgTerminalsController, TerminalsController } from './rest/terminals.controller.ts';
import { ThreadArchiveController } from './rest/thread-archive.controller.ts';
import { ThreadAttachmentsController } from './rest/thread-attachments.controller.ts';
import { ThreadCompactController } from './rest/thread-compact.controller.ts';
import { ThreadDeleteImpactController } from './rest/thread-delete-impact.controller.ts';
import { ThreadExportController } from './rest/thread-export.controller.ts';
import { ThreadFilesController } from './rest/thread-files.controller.ts';
import { ThreadHistoryController } from './rest/thread-history.controller.ts';
import { ThreadIssueController } from './rest/thread-issue.controller.ts';
import { ThreadMembersController } from './rest/thread-members.controller.ts';
import { ThreadMessageQueueController } from './rest/thread-message-queue.controller.ts';
import { ThreadMessageRatingsController } from './rest/thread-message-ratings.controller.ts';
import { ThreadRawModelRequestsController } from './rest/thread-raw-model-requests.controller.ts';
import { ThreadSyncController } from './rest/thread-sync.controller.ts';
import { ThreadsController } from './rest/threads.controller.ts';
import { ToolchainController } from './rest/toolchain.controller.ts';
import { UsageController } from './rest/usage.controller.ts';
import { VaultController } from './rest/vault.controller.ts';
import { WorkflowArtifactsController } from './rest/workflow-artifacts.controller.ts';
import { WorkflowHumanTasksController } from './rest/workflow-human.controller.ts';
import { WorkflowRunsController } from './rest/workflow-runs.controller.ts';
import { WorkflowsController } from './rest/workflows.controller.ts';
import { WorkspaceController } from './rest/workspace.controller.ts';

export const API_CONTROLLERS = [
  HealthController,
  HarnessController,
  AgUiController,
  A2AController,
  A2AAdminController,
  EulaController,
  AgentHooksController,
  OrgsController,
  OrgBackupController,
  SessionController,
  AccountSecurityController,
  MembersController,
  AuditController,
  InvitesController,
  IdentityLinksController,
  OrgGitController,
  AutomationsController,
  AppsCatalogController,
  AppsController,
  AccountsController,
  ConnectController,
  AppsOAuthCallbackController,
  AppsConnectPublicController,
  AppsHookController,
  FleetController,
  FleetNodesController,
  PlacementQueueController,
  DiscoveryController,
  HostBrowseController,
  HostDoctorController,
  HostFsController,
  HostJobsController,
  HostsController,
  SourcesController,
  SourceVcsController,
  SourceGitController,
  SourceGitRefsController,
  SourceGitHooksController,
  SourceGitCredentialController,
  SourceMaterializeController,
  SourceWorktreesController,
  TerminalsController,
  OrgTerminalsController,
  ContentController,
  ContentSearchController,
  ProvidersController,
  KnowledgeController,
  KnowledgeOrgController,
  VaultController,
  WorkflowsController,
  WorkflowRunsController,
  WorkflowHumanTasksController,
  WorkflowArtifactsController,
  WorkspaceController,
  AgentsController,
  ActorsController,
  DepartmentsController,
  EscalationPoliciesController,
  EscalationEventsController,
  FileRulesController,
  PermissionRulesController,
  CapabilitiesController,
  CapacityController,
  CatalogController,
  SkillsController,
  PersonalSkillsController,
  SkillProposalsController,
  SkillsSearchController,
  HostSkillsController,
  McpController,
  ModePresetsController,
  PromptsController,
  PluginsController,
  PluginRegistriesController,
  PluginCatalogController,
  PresetsController,
  PreviewController,
  LspController,
  ToolchainController,
  AddonsPackagesController,
  AddonsOrgController,
  AddonsOrgTriggersController,
  AddonsOrgJobsController,
  AddonsOrgSourcesController,
  AddonsDiagnosticsController,
  AddonsEventsController,
  AddonRoutesController,
  AddonPublicRoutesController,
  AddonViewersController,
  BrowserController,
  ThreadsController,
  ThreadArchiveController,
  ThreadDeleteImpactController,
  ThreadMembersController,
  ThreadSyncController,
  ThreadHistoryController,
  ThreadIssueController,
  ThreadAttachmentsController,
  ThreadFilesController,
  ThreadCompactController,
  ThreadExportController,
  ThreadMessageQueueController,
  ThreadMessageRatingsController,
  ThreadRawModelRequestsController,
  ApprovalsController,
  BoardsController,
  IssuesController,
  IssueAssignmentsController,
  IssueDispatchController,
  IssueEscalationsController,
  LabelsController,
  EvalVariantController,
  EvalSuiteController,
  EvalScorecardController,
  EvalReportController,
  EvalBenchController,
  EvalBenchLifecycleController,
  EvalParticipantController,
  EventsCatalogController,
  EventsWatchController,
  UsageController,
  ContentGuardController,
  MemoryController,
  MemoryStatusController,
  ModelImageController,
  ModelSpeechController,
  ModelTranscriptionController,
  ModelVoicesController,
  DashboardsController,
  FeedsController,
  NotificationsController,
  NotificationChannelsController,
  NotificationSettingsController,
  PushRotationController,
  InboxController,
];
