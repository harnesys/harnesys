import type { Logger } from '@harnesys/brix';
import type {
  AutomationAdminPort,
  BoardWatchdogPort,
  CapabilityScope,
  DirectoryPort,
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
import { dashboardsToolsDeps } from '../../../application/dashboards/dashboard-tools.holder.ts';
import type { AddThreadAgentUseCase } from '../../../application/threads/add-thread-agent.use-case.ts';
import type { RemoveThreadAgentUseCase } from '../../../application/threads/remove-thread-agent.use-case.ts';
import type { ThreadAuthoringDeps } from '../../../application/threads/thread-authoring.executor.ts';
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
import type { ModelQuotaFactoryPort } from '../../../domain/model-quota/model-quota-factory.port.ts';
import { PermissionRuleStorePort } from '../../../domain/permissions/permission-rule-store.port.ts';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { PlanEventsPort } from '../../../domain/plan/plan-events.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { isHostWired, orgPackNames } from '../../../domain/runtime/org-pack-list.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../../domain/skills/org-settings.port.ts';
import { SourceLocationPort } from '../../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { TerminalSessionsPort } from '../../../domain/terminal/terminal-session.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadMemberRepositoryPort } from '../../../domain/thread/thread-member-repository.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import type { PersistenceProvider } from '../../persistence/persistence-provider.ts';
import { requireHostToolScope } from '../host-tool-scope.ts';
import { ModelCatalog } from '../model-catalog.ts';
import type { OrgPluginRuntimeSource } from '../org-plugin-wiring.ts';
import type { BrowserLoginRuntimeDeps, OrgRuntimeDeps } from '../org-runtime.types.ts';
import { hostAgentWrites } from './org-agent-writes.ts';
import type { OrgAgentsCatalogWrites } from './org-agents-catalog.port.ts';
import { OrgAgentsCatalogPort } from './org-agents-catalog.port.ts';
import type { OrgIssueDeps } from './org-issue.port.ts';
import type { OrgKnowledgeDeps } from './org-knowledge.port.ts';
import type { OrgManagerDeps } from './org-manager.port.ts';
import { registrationForPack } from './org-pack-registrations.ts';
import { isPackSatisfied } from './org-pack-requirements.ts';
import { selfAdminDepsOf } from './org-self-admin-wiring.ts';
import type { OrgSkillsDeps } from './org-skills.pack.port.ts';
import type { OrgSourcesDeps } from './org-sources.pack.port.ts';
import type { SignalToolsDeps } from './signal-tools.holder.ts';
import { terminalExitReportOf } from './terminal-exit-report.ts';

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
  threadMembers?: ThreadMemberRepositoryPort;
  actors?: ActorDirectoryPort;
  transactions?: OrgTransactionPort;
  executor?: LocalExecutorPort;
  events?: RunEventStore;
  deskEvents?: DeskEventsPort;
  triggerInstances?: TriggerInstanceRepositoryPort;
  automations?: AutomationAdminPort;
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
  signals?: SignalToolsDeps;
  manager?: OrgManagerDeps;
  knowledge?: OrgKnowledgeDeps;
  sources?: SourceRegistryPort;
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
  browserLogin?: BrowserLoginRuntimeDeps;
  modelQuotaFactory?: ModelQuotaFactoryPort;
  reportJobExit?: (record: ProcessJobRecord) => void;
  logger?: Logger;
}

export interface WireOrgPackFilter {
  persistence?: PersistenceProvider;
  threads?: ThreadRepositoryPort;
  threadMembers?: ThreadMemberRepositoryPort;
  actors?: ActorDirectoryPort;
  automations?: AutomationAdminPort;
  lsp?: LspPort;
  deskEvents?: DeskEventsPort;
  issues?: OrgIssueDeps;
  issueTracker?: IssueTrackerPort;
  boardWatchdog?: BoardWatchdogPort;
  directory?: DirectoryPort;
  orgAdmin?: OrgAdminPort;
  inbox?: InboxToolPort;
  signals?: SignalToolsDeps;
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
  jobs: ProcessJobRegistry;
}

export { PLACED_AGENT_WRITES_UNAVAILABLE_REASON } from './org-agent-writes.ts';

export function orgPackInputs(
  deps: OrgRuntimeDeps,
  engineSnapshot?: HostEngineEntry[],
  events?: RunEventStore,
): WireOrgPacksDeps {
  const dashboards = dashboardsToolsDeps();
  const reportJobExit = terminalExitReportOf({
    orgId: deps.orgId,
    executor: deps.executor,
    threadMembers: deps.threadMembers,
    actors: deps.actors,
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  });
  return {
    orgId: deps.orgId,
    ...(dashboards === undefined ? {} : { dashboards }),
    ...(engineSnapshot !== undefined ? { engineSnapshot } : {}),
    layout: deps.layout,
    persistence: deps.persistence,
    agents: deps.agents,
    threads: deps.threads,
    threadMembers: deps.threadMembers,
    actors: deps.actors,
    transactions: deps.transactions,
    ...(events !== undefined ? { events } : {}),
    providers: deps.providers,
    models: deps.models,
    catalog: deps.catalog,
    profiles: deps.profiles,
    sources: deps.sources,
    sourceLocation: deps.sourceLocation,
    machineConfig: deps.machineConfig,
    planEvents: deps.planEvents,
    ...optionalInputs(deps),
    writes: hostAgentWrites(deps),
    ...(deps.agentChangeStore === undefined ? {} : { agentChangeStore: deps.agentChangeStore }),
    ...(deps.agentChangeRevert === undefined ? {} : { agentChangeRevert: deps.agentChangeRevert }),
    ...(deps.agentChangeList === undefined ? {} : { agentChangeList: deps.agentChangeList }),
    ...(deps.approvalRequests === undefined ? {} : { approvalRequests: deps.approvalRequests }),
    ...(deps.approvals === undefined ? {} : { approvals: deps.approvals }),
    ...(deps.orgAudit === undefined ? {} : { orgAudit: deps.orgAudit }),
    plugins: deps.plugins,
    orgSettings: deps.orgSettings,
    mcpManage: deps.mcpManage,
    modes: deps.modes,
    ...(deps.packRegistry !== undefined ? { packRegistry: deps.packRegistry } : {}),
    ...(deps.browserLogin !== undefined ? { browserLogin: deps.browserLogin } : {}),
    ...(reportJobExit === undefined ? {} : { reportJobExit }),
    ...(deps.logger === undefined ? {} : { logger: deps.logger }),
  };
}

function sshHostInputs(deps: OrgRuntimeDeps): Partial<WireOrgPacksDeps> {
  return {
    ...(deps.hostConnections === undefined ? {} : { hostConnections: deps.hostConnections }),
    ...(deps.sshMaster === undefined ? {} : { sshMaster: deps.sshMaster }),
  };
}

function triggerInputs(deps: OrgRuntimeDeps): Partial<WireOrgPacksDeps> {
  return {
    ...(deps.triggerInstances ? { triggerInstances: deps.triggerInstances } : {}),
    ...(deps.automations ? { automations: deps.automations } : {}),
    ...(deps.threadMembership ? { threadMembership: deps.threadMembership } : {}),
    ...(deps.threadAuthoring ? { threadAuthoring: deps.threadAuthoring } : {}),
  };
}

function optionalInputs(deps: OrgRuntimeDeps): Partial<WireOrgPacksDeps> {
  return {
    ...(deps.modelQuotaFactory === undefined ? {} : { modelQuotaFactory: deps.modelQuotaFactory }),
    ...(deps.permissionRules !== undefined ? { permissionRules: deps.permissionRules } : {}),
    ...(deps.terminalSessions !== undefined ? { terminalSessions: deps.terminalSessions } : {}),
    ...sshHostInputs(deps),
    ...triggerInputs(deps),
    ...(deps.deskEvents ? { deskEvents: deps.deskEvents } : {}),
    ...(deps.secrets ? { secrets: deps.secrets } : {}),
    ...(deps.knowledge ? { knowledge: deps.knowledge } : {}),
    ...(deps.issues ? { issues: deps.issues } : {}),
    ...(deps.boardWatchdog ? { boardWatchdog: deps.boardWatchdog } : {}),
    directory: deps.directory,
    orgAdmin: deps.orgAdmin,
    inbox: deps.inbox,
    ...(deps.manager ? { manager: deps.manager } : {}),
    ...(deps.skills ? { skills: deps.skills } : {}),
    ...(deps.sourcesPack ? { sourcesPack: deps.sourcesPack } : {}),
    ...(deps.lsp ? { lsp: deps.lsp } : {}),
    ...(deps.signals ? { signals: deps.signals } : {}),
    ...(deps.executor ? { executor: deps.executor } : {}),
  };
}

export function wireOrgPacks(deps: WireOrgPacksDeps): WiredOrgPacks {
  const jobs = deps.jobs ?? deps.terminalSessions?.jobRegistry() ?? createProcessJobRegistry();
  const packRegistryBox: { registrations: PackRegistration[] } = { registrations: [] };
  const selfAdmin = selfAdminDepsOf(deps, packRegistryBox);
  const stubScope = (): CapabilityScope => ({
    orgId: deps.orgId,
    agentId: '_',
    sourceIds: [],
    threadId: '_',
  });
  const liveScope = (): CapabilityScope => requireHostToolScope();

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
    packRegistrations: () => packRegistryBox.registrations,
    ...(deps.baseRegistry !== undefined ? { baseRegistry: deps.baseRegistry } : {}),
  });

  const ctx = {
    deps,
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

  const merged = mergePackRegistry(registrations, deps.packRegistry);
  packRegistryBox.registrations = merged;
  return { registrations: merged, jobs };
}

/**
 * Add-on tool packs are registered dynamically in the shared {@link PackRegistryPort}
 * (`tool-pack` family), not by the host pack list. Merge them into the run-time set so
 * an agent that grants an add-on pack actually receives its tools.
 */
function mergePackRegistry(
  host: PackRegistration[],
  registry: PackRegistryPort | undefined,
): PackRegistration[] {
  if (registry === undefined) {
    return host;
  }
  const addons = registry
    .registrations()
    .filter((registration) => !isHostWired(registration.pack.name));
  return [...host, ...addons];
}

export function wireOrgPackNames(deps: WireOrgPackFilter): string[] {
  return orgPackNames().filter((packName) => isPackSatisfied(packName, deps));
}
