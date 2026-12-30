import type { Logger } from '@harnesys/brix';
import type {
  AutomationAdminPort,
  AutomationWorkspacePort,
  BoardWatchdogPort,
  CapabilityScope,
  ContentGuardAdminPort,
  DirectoryPort,
  EvalLabToolsPort,
  HostEngineEntry,
  InboxToolPort,
  IssueTrackerPort,
  McpManagePort,
  OrgAdminPort,
  PackRegistration,
  ProcessJobRecord,
  ProcessJobRegistry,
  RunEventStore,
  ToolDefinition,
} from 'harnesys';
import { createProcessJobRegistry } from 'harnesys';
import type { AgentChangeRevertService } from '../../../application/agents/agent-change-revert.service.ts';
import type { ListAgentChangesUseCase } from '../../../application/agents/list-agent-changes.use-case.ts';
import type { ApprovalRequester } from '../../../application/approvals/approval-request.service.ts';
import type { OrgDashboardsDeps } from '../../../application/dashboards/dashboard-tools.holder.ts';
import type { OrgFeedsToolDeps } from '../../../application/feeds/feed-tools.holder.ts';
import type { AddThreadAgentUseCase } from '../../../application/threads/add-thread-agent.use-case.ts';
import type { RemoveThreadAgentUseCase } from '../../../application/threads/remove-thread-agent.use-case.ts';
import type { ThreadAuthoringDeps } from '../../../application/threads/thread-authoring.executor.ts';
import type { ThreadWorkspaceService } from '../../../application/threads/thread-workspace.service.ts';
import { ActorDirectoryPort } from '../../../domain/actor/actor-directory.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AgentChangeStorePort } from '../../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../../domain/agent/agent-registry.port.ts';
import { ApprovalStorePort } from '../../../domain/approval/approval-store.port.ts';
import { PackRegistryPort } from '../../../domain/capabilities/pack-registry.port.ts';
import { DeskEventsPort } from '../../../domain/desk/desk-events.port.ts';
import { ExecutionProfilePort } from '../../../domain/execution-profile/execution-profile.port.ts';
import { OrgAudit } from '../../../domain/fleet/org-audit.port.ts';
import { HostConnectionRepositoryPort } from '../../../domain/host/host-connection-repository.port.ts';
import { SshMasterPort } from '../../../domain/host/ssh-master.port.ts';
import { LspPort } from '../../../domain/lsp/lsp.port.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../../domain/mode-presets/mode-preset-registry.port.ts';
import type { ModelGateFactoryPort } from '../../../domain/model-quota/model-gate.port.ts';
import { PermissionRuleStorePort } from '../../../domain/permissions/permission-rule-store.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { PlanEventsPort } from '../../../domain/plan/plan-events.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { orgPackNames } from '../../../domain/runtime/org-pack-list.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import type { RepositoryWorktreePort } from '../../../domain/source/repository-worktree.port.ts';
import { SourceLocationPort } from '../../../domain/source/source-location.port.ts';
import type { SourceMaterializationPort } from '../../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { TerminalSessionsPort } from '../../../domain/terminal/terminal-session.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { requireHostToolScope } from '../host-tool-scope.ts';
import { ModelCatalog } from '../model-catalog.ts';
import type { OrgPluginRuntimeSource } from '../org-plugin-wiring.ts';
import type { BrowserLoginRuntimeDeps } from '../org-runtime.types.ts';
import type { OrgAgentsCatalogWrites } from './org-agents-catalog.port.ts';
import { OrgAgentsCatalogPort } from './org-agents-catalog.port.ts';
import { createOrgAgentPaths } from './org-agents-paths.ts';
import { createOrgAutomationsWorkspace } from './org-automations-workspace.ts';
import type { OrgIssueDeps } from './org-issue.port.ts';
import type { OrgKnowledgeDeps } from './org-knowledge.port.ts';
import type { OrgManagerDeps } from './org-manager.port.ts';
import { registrationForPack } from './org-pack-registrations.ts';
import { isPackSatisfied } from './org-pack-requirements.ts';
import { selfAdminDepsOf } from './org-self-admin-wiring.ts';
import type { OrgSkillsDeps } from './org-skills.pack.port.ts';
import type { OrgSourcesDeps } from './org-sources.pack.port.ts';
import { mergePackRegistry } from './wire-org-packs.inputs.ts';

export { orgPackInputs } from './wire-org-packs.inputs.ts';

export interface WireOrgPacksDeps {
  orgId: string;
  layout?: HostFsLayoutPort;
  persistence?: PersistenceProvider;
  agents: AgentRegistryPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
  catalog: ModelCatalog;
  profiles?: ExecutionProfilePort;
  secrets?: SecretStorePort;
  threads?: ThreadRepositoryPort;
  threadWorkspace?: ThreadWorkspaceService;
  threadMembers?: ThreadMemberRepositoryPort;
  actors?: ActorDirectoryPort;
  transactions?: OrgTransactionPort;
  executor?: LocalExecutorPort;
  events?: RunEventStore;
  deskEvents?: DeskEventsPort;
  triggerInstances?: TriggerInstanceRepositoryPort;
  automations?: AutomationAdminPort;
  contentGuard?: ContentGuardAdminPort;
  threadMembership?: {
    add: AddThreadAgentUseCase;
    remove: RemoveThreadAgentUseCase;
  };
  threadAuthoring?: ThreadAuthoringDeps;
  issues?: OrgIssueDeps;
  issueTracker?: IssueTrackerPort;
  boardWatchdog?: BoardWatchdogPort;
  directory?: DirectoryPort;
  orgAdmin?: OrgAdminPort;
  inbox?: InboxToolPort;
  manager?: OrgManagerDeps;
  evalLab?: EvalLabToolsPort;
  knowledge?: OrgKnowledgeDeps;
  sources?: SourceRegistryPort;
  materializations?: SourceMaterializationPort;
  worktrees?: RepositoryWorktreePort;
  automationWorkspace?: AutomationWorkspacePort;
  sourceLocation?: SourceLocationPort;
  machineConfig?: MachineConfigPort;
  planEvents?: PlanEventsPort;
  lsp?: LspPort;
  jobs?: ProcessJobRegistry;
  terminalSessions?: TerminalSessionsPort;
  hostConnections?: HostConnectionRepositoryPort;
  sshMaster?: SshMasterPort;
  permissionRules?: PermissionRuleStorePort;
  skills?: OrgSkillsDeps;
  orgSettings?: OrgSettingsPort;
  mcpManage?: McpManagePort;
  modes?: ModePresetRegistryPort;
  sourcesPack?: OrgSourcesDeps;
  writes: OrgAgentsCatalogWrites;
  agentChangeStore?: AgentChangeStorePort;
  agentChangeRevert?: AgentChangeRevertService;
  agentChangeList?: ListAgentChangesUseCase;
  approvalRequests?: ApprovalRequester;
  approvals?: ApprovalStorePort;
  orgAudit?: OrgAudit;
  plugins?: OrgPluginRuntimeSource;
  baseRegistry?: () => Map<string, ToolDefinition>;
  engineSnapshot?: HostEngineEntry[];
  packRegistry?: PackRegistryPort;
  dashboards?: OrgDashboardsDeps;
  feeds?: OrgFeedsToolDeps;
  browserLogin?: BrowserLoginRuntimeDeps;
  modelGateFactory?: ModelGateFactoryPort;
  reportJobExit?: (record: ProcessJobRecord) => void;
  logger: Logger;
}

export interface WireOrgPackFilter {
  persistence?: PersistenceProvider;
  threads?: ThreadRepositoryPort;
  threadMembers?: ThreadMemberRepositoryPort;
  actors?: ActorDirectoryPort;
  automations?: AutomationAdminPort;
  contentGuard?: ContentGuardAdminPort;
  lsp?: LspPort;
  deskEvents?: DeskEventsPort;
  issues?: OrgIssueDeps;
  issueTracker?: IssueTrackerPort;
  boardWatchdog?: BoardWatchdogPort;
  directory?: DirectoryPort;
  orgAdmin?: OrgAdminPort;
  inbox?: InboxToolPort;
  manager?: OrgManagerDeps;
  knowledge?: OrgKnowledgeDeps;
  skills?: OrgSkillsDeps;
  orgSettings?: OrgSettingsPort;
  mcpManage?: McpManagePort;
  sources?: SourceRegistryPort;
  secrets?: SecretStorePort;
  sourcesPack?: OrgSourcesDeps;
}

export interface WiredOrgPacks {
  registrations: PackRegistration[];
  hostRegistrations: PackRegistration[];
  jobs: ProcessJobRegistry;
}

export { PLACED_AGENT_WRITES_UNAVAILABLE_REASON } from './org-agent-writes.ts';

export function wireOrgPacks(deps: WireOrgPacksDeps): WiredOrgPacks {
  const jobs = deps.jobs ?? deps.terminalSessions?.jobRegistry() ?? createProcessJobRegistry();
  const hostRegistrations: PackRegistration[] = [];
  const currentPackRegistrations = (): PackRegistration[] =>
    mergePackRegistry(hostRegistrations, deps.packRegistry);
  const selfAdmin = selfAdminDepsOf(
    {
      ...deps,
      threadWorkspace: deps.threadWorkspace,
    },
    currentPackRegistrations,
  );
  const stubScope = (): CapabilityScope => ({
    orgId: deps.orgId,
    agentId: '_',
    sourceIds: [],
    threadId: '_',
  });
  const liveScope = (): CapabilityScope => requireHostToolScope();

  const pathDeps =
    deps.layout !== undefined &&
    deps.sources !== undefined &&
    deps.materializations !== undefined &&
    deps.worktrees !== undefined
      ? {
          orgId: deps.orgId,
          layout: deps.layout,
          sources: deps.sources,
          materializations: deps.materializations,
          worktrees: deps.worktrees,
        }
      : undefined;
  const agentPaths = pathDeps === undefined ? undefined : createOrgAgentPaths(pathDeps);
  const automationWorkspace =
    deps.automationWorkspace ??
    (pathDeps === undefined ? undefined : createOrgAutomationsWorkspace(pathDeps));
  const wiredDeps: WireOrgPacksDeps =
    automationWorkspace === undefined ? deps : { ...deps, automationWorkspace };

  const agentsPort = new OrgAgentsCatalogPort({
    orgId: deps.orgId,
    agents: deps.agents,
    ...(deps.threads !== undefined ? { threads: deps.threads } : {}),
    providers: deps.providers,
    models: deps.models,
    writes: deps.writes,
    ...(deps.plugins !== undefined ? { plugins: deps.plugins } : {}),
    ...(deps.modes !== undefined ? { modes: deps.modes } : {}),
    ...(deps.profiles !== undefined ? { profiles: deps.profiles } : {}),
    ...(selfAdmin !== undefined ? { selfAdmin } : {}),
    packRegistrations: currentPackRegistrations,
    ...(deps.baseRegistry !== undefined ? { baseRegistry: deps.baseRegistry } : {}),
    ...(agentPaths !== undefined ? { agentPaths } : {}),
  });

  const ctx = {
    deps: wiredDeps,
    jobs,
    agentsPort,
    stubScope,
    liveScope,
    lsp: deps.lsp,
    engineSnapshot: deps.engineSnapshot,
  };
  const registrations = orgPackNames().flatMap((packName): PackRegistration[] => {
    const registration = registrationForPack(packName, ctx) as PackRegistration | undefined;
    return registration === undefined ? [] : [registration];
  });
  hostRegistrations.push(...registrations);

  const merged = mergePackRegistry(hostRegistrations, deps.packRegistry);
  return { registrations: merged, hostRegistrations, jobs };
}

export function wireOrgPackNames(deps: WireOrgPackFilter): string[] {
  return orgPackNames().filter((packName) => isPackSatisfied(packName, deps));
}
