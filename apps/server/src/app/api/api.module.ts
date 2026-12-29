import { APP_GUARD, Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../application/actors/actor.use-case.module.ts';
import { DepartureRepairUseCaseModule } from '../application/actors/departure-repair.use-case.module.ts';
import { AgentUseCaseModule } from '../application/agents/agent.use-case.module.ts';
import { AgentBundleUseCaseModule } from '../application/agents/agent-bundle.use-case.module.ts';
import { ApprovalUseCaseModule } from '../application/approvals/approval.use-case.module.ts';
import { AppsUseCaseModule } from '../application/apps/apps.use-case.module.ts';
import { AutomationUseCaseModule } from '../application/automations/automation.use-case.module.ts';
import { BrowserLoginUseCaseModule } from '../application/browser-login/browser-login.use-case.module.ts';
import { CapabilitiesUseCaseModule } from '../application/capabilities/capabilities.use-case.module.ts';
import { CapacityUseCaseModule } from '../application/capacity/capacity.use-case.module.ts';
import { ContentUseCaseModule } from '../application/content/content.use-case.module.ts';
import { ContentGuardUseCaseModule } from '../application/content-guard/content-guard.use-case.module.ts';
import { DashboardsUseCaseModule } from '../application/dashboards/dashboards.use-case.module.ts';
import { DepartmentUseCaseModule } from '../application/departments/department.use-case.module.ts';
import { EscalationUseCaseModule } from '../application/escalation/escalation.use-case.module.ts';
import { EulaUseCaseModule } from '../application/eula/eula.use-case.module.ts';
import { EvalUseCaseModule } from '../application/eval/eval.use-case.module.ts';
import { ExecutionProfileUseCaseModule } from '../application/execution-profile/execution-profile.use-case.module.ts';
import { FeedsUseCaseModule } from '../application/feeds/feeds.use-case.module.ts';
import { FileAccessUseCaseModule } from '../application/file-access/file-access.use-case.module.ts';
import { FleetUseCaseModule } from '../application/fleet/fleet.use-case.module.ts';
import { WorkerOrgOpsModule } from '../application/fleet/worker-org-ops.module.ts';
import { HookUseCaseModule } from '../application/hooks/hook.use-case.module.ts';
import { HostDoctorUseCaseModule } from '../application/hosts/host-doctor.use-case.module.ts';
import { HostJobUseCaseModule } from '../application/hosts/host-job.use-case.module.ts';
import { HostsUseCaseModule } from '../application/hosts/hosts.use-case.module.ts';
import { IdentityUseCaseModule } from '../application/identity/identity.use-case.module.ts';
import { IssueUseCaseModule } from '../application/issues/issue.use-case.module.ts';
import { IssueToolsModule } from '../application/issues/issue-tools.module.ts';
import { KnowledgeUseCaseModule } from '../application/knowledge/knowledge.use-case.module.ts';
import { LspUseCaseModule } from '../application/lsp/lsp.use-case.module.ts';
import { ManagerUseCaseModule } from '../application/manager/manager.use-case.module.ts';
import { McpUseCaseModule } from '../application/mcp/mcp.use-case.module.ts';
import { MemoryUseCaseModule } from '../application/memory/memory.use-case.module.ts';
import { ModePresetsUseCaseModule } from '../application/mode-presets/mode-presets.use-case.module.ts';
import { AudioUseCaseModule } from '../application/model-execution/audio.use-case.module.ts';
import { ImageUseCaseModule } from '../application/model-execution/image.use-case.module.ts';
import { NotificationsUseCaseModule } from '../application/notifications/notifications-use-case.module.ts';
import { OrgMachineUseCaseModule } from '../application/org-machine/org-machine.use-case.module.ts';
import { PluginsUseCaseModule } from '../application/plugins/plugins.use-case.module.ts';
import { PresetUseCaseModule } from '../application/presets/preset.use-case.module.ts';
import { PreviewUseCaseModule } from '../application/preview/preview.use-case.module.ts';
import { PromptsUseCaseModule } from '../application/prompts/prompts.use-case.module.ts';
import { ProviderUseCaseModule } from '../application/providers/provider.use-case.module.ts';
import { ReleaseUseCaseModule } from '../application/release/release.use-case.module.ts';
import { SkillsUseCaseModule } from '../application/skills/skills.use-case.module.ts';
import { SourceUseCaseModule } from '../application/source/source.use-case.module.ts';
import { TeamsUseCaseModule } from '../application/teams/teams.use-case.module.ts';
import { TerminalUseCaseModule } from '../application/terminal/terminal.use-case.module.ts';
import { ThreadUseCaseModule } from '../application/threads/thread.use-case.module.ts';
import { ToolchainUseCaseModule } from '../application/toolchain/toolchain.use-case.module.ts';
import { UsageUseCaseModule } from '../application/usage/usage.use-case.module.ts';
import { BrowserUseCaseModule } from '../application/use-cases/browser/browser.use-case.module.ts';
import { VaultUseCaseModule } from '../application/vault/vault.use-case.module.ts';
import { WorkflowDefinitionsUseCaseModule } from '../application/workflows/definitions/workflow-definitions.use-case.module.ts';
import { A2AInfraModule } from '../infra/a2a/a2a.module.ts';
import { ActorModule } from '../infra/actor/actor.module.ts';
import { AddonWiringModule } from '../infra/addons/wiring/addons-wiring.module.ts';
import { AgentChangeModule } from '../infra/agent/agent-change.module.ts';
import { AgentMemoryModule } from '../infra/agent-memory/agent-memory.module.ts';
import { ArchiveRetentionModule } from '../infra/archive/archive-retention.module.ts';
import { AutomationsModule } from '../infra/automations/automations.module.ts';
import { ContentModule } from '../infra/content/content.module.ts';
import { ContentGuardModule } from '../infra/content-guard/content-guard.module.ts';
import { DashboardsInfraModule } from '../infra/dashboards/dashboards.module.ts';
import { DeskModule } from '../infra/desk/desk.module.ts';
import { EscalationInfraModule } from '../infra/escalation/escalation.module.ts';
import { EulaInfraModule } from '../infra/eula/eula.module.ts';
import { EvalInfraModule } from '../infra/eval/eval.module.ts';
import { EventsWatchModule } from '../infra/events-watch/events-watch.module.ts';
import { ExecutionProfileModule } from '../infra/execution-profile/execution-profile.module.ts';
import { FeedDigestInfraModule } from '../infra/feeds/feed-digest.module.ts';
import { FeedsInfraModule } from '../infra/feeds/feeds.module.ts';
import { FleetHubModule } from '../infra/fleet-hub/fleet-hub.module.ts';
import { FleetWorkerModule } from '../infra/fleet-hub/fleet-worker.module.ts';
import { HarnessInfraModule } from '../infra/harness/harness.module.ts';
import { HostsModule } from '../infra/hosts/hosts.module.ts';
import { HostsProvisionModule } from '../infra/hosts/provision/provision.module.ts';
import { SftpModule } from '../infra/hosts/sftp/sftp.module.ts';
import { SshModule } from '../infra/hosts/ssh/ssh.module.ts';
import { IdentitySqliteModule } from '../infra/identity-sqlite/identity-sqlite.module.ts';
import { IssueInfraModule } from '../infra/issues/issue.module.ts';
import { IssueReconcilerModule } from '../infra/issues/issue-reconciler.module.ts';
import { LegacyPortsModule } from '../infra/legacy-ports/legacy-ports.module.ts';
import { MachineHomeModule } from '../infra/machine-home/machine-home.module.ts';
import { ManagerInfraModule } from '../infra/manager/manager.module.ts';
import {
  McpServerController,
  McpTokenAdminController,
} from '../infra/mcp-server/mcp-http.controller.ts';
import { McpServerModule } from '../infra/mcp-server/mcp-server.module.ts';
import { McpOrgToolHostPort } from '../infra/mcp-server/tool-host.types.ts';
import { AudioModule } from '../infra/model-execution/audio.module.ts';
import { ImageModule } from '../infra/model-execution/image.module.ts';
import { ProbeModule } from '../infra/model-execution/probe.module.ts';
import { TextModule } from '../infra/model-execution/text.module.ts';
import { ModelConcurrencyModule } from '../infra/model-quota/model-concurrency.module.ts';
import { ModelQuotaModule } from '../infra/model-quota/model-quota.module.ts';
import { NotificationsInfraModule } from '../infra/notifications/notifications.module.ts';
import { PersistenceModule } from '../infra/persistence/persistence.module.ts';
import { PresenceModule } from '../infra/presence/presence.module.ts';
import { PresetsModule } from '../infra/presets/presets.module.ts';
import { PreviewModule } from '../infra/preview/preview.module.ts';
import { PromptsModule } from '../infra/prompts/prompts.module.ts';
import { ReleaseModule } from '../infra/release/release.module.ts';
import { RunAdmissionModule } from '../infra/run-admission/run-admission.module.ts';
import { RuntimeMcpOrgToolHostPort } from '../infra/runtime/mcp-org-tool-host.port.ts';
import { AgentDeletionToolsModule } from '../infra/runtime/packs/agent-deletion-tools.module.ts';
import { OrgWorkflowsToolsModule } from '../infra/runtime/packs/workflows/org-workflows-tools.module.ts';
import { RuntimeModule } from '../infra/runtime/runtime.module.ts';
import { SkillsModule } from '../infra/skills/skills.module.ts';
import { CloudSyncBackModule } from '../infra/source/drivers/cloud/cloud-sync-back.module.ts';
import { SourceWatchModule } from '../infra/source/source-watch.module.ts';
import { TerminalModule } from '../infra/terminal/terminal.module.ts';
import { UsageModule } from '../infra/usage/usage.module.ts';
import { WorkflowDefinitionsInfraModule } from '../infra/workflows/definitions/workflow-definitions.module.ts';
import { WorkflowRuntimeModule } from '../infra/workflows/runtime/workflow-runtime.module.ts';
import { API_CONTROLLERS } from './api.controllers.ts';
import { SessionGuard } from './guards/session.guard.ts';
@Module({
  imports: [
    OrgMachineUseCaseModule,
    EulaUseCaseModule,
    ReleaseModule,
    ReleaseUseCaseModule,
    FleetUseCaseModule,
    ExecutionProfileUseCaseModule,
    WorkerOrgOpsModule,
    SourceUseCaseModule,
    AutomationUseCaseModule,
    ContentUseCaseModule,
    DashboardsUseCaseModule,
    FeedsUseCaseModule,
    ProviderUseCaseModule,
    ImageUseCaseModule,
    AudioUseCaseModule,
    IssueUseCaseModule,
    IssueToolsModule,
    IssueInfraModule,
    IssueReconcilerModule,
    DeskModule,
    EventsWatchModule,
    LegacyPortsModule,
    AgentMemoryModule,
    ContentGuardUseCaseModule,
    ContentGuardModule,
    ActorModule,
    A2AInfraModule,
    McpServerModule.register({
      toolHostPort: { provide: McpOrgToolHostPort, useClass: RuntimeMcpOrgToolHostPort },
    }),
    AutomationsModule,
    CloudSyncBackModule,
    ContentModule,
    EulaInfraModule,
    AudioModule,
    ImageModule,
    ProbeModule,
    TextModule,
    ModelQuotaModule,
    ModelConcurrencyModule,
    ExecutionProfileModule,
    FleetWorkerModule,
    HarnessInfraModule,
    HostsModule,
    HostDoctorUseCaseModule,
    HostsUseCaseModule,
    HostJobUseCaseModule,
    SshModule,
    SftpModule,
    HostsProvisionModule,
    IdentitySqliteModule,
    ManagerInfraModule,
    PresetsModule,
    UsageModule,
    ManagerUseCaseModule,
    KnowledgeUseCaseModule,
    VaultUseCaseModule,
    BrowserLoginUseCaseModule,
    CapacityUseCaseModule,
    AgentUseCaseModule,
    AgentBundleUseCaseModule,
    AgentDeletionToolsModule,
    AgentChangeModule,
    ActorUseCaseModule,
    DepartureRepairUseCaseModule,
    DepartmentUseCaseModule,
    EscalationUseCaseModule,
    EscalationInfraModule,
    FileAccessUseCaseModule,
    HookUseCaseModule,
    CapabilitiesUseCaseModule,
    SkillsUseCaseModule,
    TerminalUseCaseModule,
    TerminalModule,
    McpUseCaseModule,
    ModePresetsUseCaseModule,
    PluginsUseCaseModule,
    PromptsUseCaseModule,
    PromptsModule,
    PresetUseCaseModule,
    PreviewUseCaseModule,
    PreviewModule,
    LspUseCaseModule,
    ToolchainUseCaseModule,
    BrowserUseCaseModule,
    ThreadUseCaseModule,
    EvalInfraModule,
    EvalUseCaseModule,
    ApprovalUseCaseModule,
    AppsUseCaseModule,
    TeamsUseCaseModule,
    IdentityUseCaseModule,
    UsageUseCaseModule,
    MemoryUseCaseModule,
    RuntimeModule,
    RunAdmissionModule,
    SkillsModule,
    SourceWatchModule,
    FleetHubModule,
    MachineHomeModule,
    PersistenceModule,
    DashboardsInfraModule,
    FeedsInfraModule,
    FeedDigestInfraModule,
    AddonWiringModule,
    ArchiveRetentionModule,
    NotificationsInfraModule,
    NotificationsUseCaseModule,
    WorkflowDefinitionsInfraModule,
    WorkflowDefinitionsUseCaseModule,
    WorkflowRuntimeModule,
    OrgWorkflowsToolsModule,
    PresenceModule,
  ],
  controllers: [...API_CONTROLLERS, McpServerController, McpTokenAdminController],
  providers: [{ provide: APP_GUARD, useClass: SessionGuard }],
})
export class ApiModule {}
