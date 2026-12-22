import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import type { CancelRunResponse, RetryRunResponse, RunAcceptedResponse } from '@harnesys/contracts';
import type { RunEventStore, RunLifecycleStore, SessionHandle } from 'harnesys';
import { AutomationAdminPort, InboxToolPort } from 'harnesys';
import { RunTriggerScriptsUseCase } from '../../application/addons/triggers/run-trigger-scripts.use-case.ts';
import { AgentChangeRevertService } from '../../application/agents/agent-change-revert.service.ts';
import { ListAgentChangesUseCase } from '../../application/agents/list-agent-changes.use-case.ts';
import { ApprovalRequestService } from '../../application/approvals/approval-request.service.ts';
import { RecordBrowserLoginResultUseCase } from '../../application/browser-login/record-browser-login-result.use-case.ts';
import { AddThreadAgentUseCase } from '../../application/threads/add-thread-agent.use-case.ts';
import { RemoveThreadAgentUseCase } from '../../application/threads/remove-thread-agent.use-case.ts';
import { ThreadWorkspaceService } from '../../application/threads/thread-workspace.service.ts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { HookRunStorePort } from '../../domain/agent/hook-run-store.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { BrowserHostPort } from '../../domain/browser/browser-host.port.ts';
import { CredentialResolvePort } from '../../domain/browser/credential-resolve.port.ts';
import { EgressProxyPort } from '../../domain/browser/egress-proxy.port.ts';
import { BrowserLoginAttemptPort } from '../../domain/browser/login-attempt.port.ts';
import { PackRegistryPort } from '../../domain/capabilities/pack-registry.port.ts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { SshMasterPort } from '../../domain/host/ssh-master.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueThreadRunGatePort } from '../../domain/issue/issue-thread-run-gate.port.ts';
import { KnowledgeSearchPort } from '../../domain/knowledge/knowledge-search.port.ts';
import { KnowledgeStorePort } from '../../domain/knowledge/knowledge-store.port.ts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgMcpPort } from '../../domain/mcp/org-mcp.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';
import { PermissionRuleStorePort } from '../../domain/permissions/permission-rule-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { PlanEventsPort } from '../../domain/plan/plan-events.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { SourceSkillsPort } from '../../domain/skills/source-skills.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { WorktreeEventsPort } from '../../domain/source/worktree-events.port.ts';
import { TerminalSessionsPort } from '../../domain/terminal/terminal-session.port.ts';
import {
  type CompactThreadResult,
  type EnqueueLocalThreadMessageInput,
  type EnqueueLocalThreadMessageResult,
  type SendLocalRunInput,
  type ThreadQueueDrainResult,
  type ThreadWorkState,
} from '../../domain/thread/local-executor.port.ts';
import { RunNotFoundException } from '../../domain/thread/thread.error.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { WaitTickerGatePort } from '../../domain/thread/wait-ticker-gate.port.ts';
import { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { browserLoginDepsOf, engineSnapshotDepsOf } from './browser-login-runtime.deps.ts';
import { LocalExecutorRuntimeTail } from './local-executor-runtime-tail.ts';
import { sendInputOf } from './local-executor-send.ts';
import { ModelCatalog } from './model-catalog.ts';
import { runtimeMcpManageOf } from './org-mcp-runtime-manage.ts';
import { openOrgRuntime } from './org-runtime.ts';
import type { OrgRuntime } from './org-runtime.types.ts';
import {
  type OrgRuntimeCache,
  registerRuntimeTeardown,
  runtimeUseOf,
  storeRuntime,
} from './org-runtime-cache.ts';
import { orgAdminToolsDeps } from './packs/org-admin-tools.holder.ts';
import { OrgDirectoryPort } from './packs/org-directory.port.ts';
import { packToolsDeps } from './packs/pack-tools-deps.ts';
import { threadAuthoringDeps } from './packs/thread-authoring.holder.ts';
import { recoverOrphanedRunsOnBoot } from './recover-orphaned-runs-on-boot.ts';
@Injectable()
export class LocalExecutorAdapter
  extends LocalExecutorRuntimeTail
  implements ModuleInitHook, ModuleDestroyHook
{
  protected readonly runtimes: OrgRuntimeCache = new Map();
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly orgs: OrgMachineStore,
    private readonly transactions: OrgTransactionPort,
    protected readonly persistence: PersistenceProvider,
    private readonly threads: ThreadRepositoryPort,
    private readonly threadWorkspace: ThreadWorkspaceService,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly participants: ThreadParticipantRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly directory: OrgDirectoryPort,
    private readonly modes: ModePresetRegistryPort,
    private readonly sources: SourceRegistryPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly secrets: SecretStorePort,
    private readonly plugins: PluginRuntimePort,
    private readonly packRegistry: PackRegistryPort,
    private readonly sourceSkills: SourceSkillsPort,
    private readonly orgSettings: OrgSettingsPort,
    private readonly approvals: ApprovalStorePort,
    private readonly approvalRequests: ApprovalRequestService,
    private readonly agentChangeStore: AgentChangeStorePort,
    private readonly agentChangeRevert: AgentChangeRevertService,
    private readonly agentChangeList: ListAgentChangesUseCase,
    private readonly inbox: InboxToolPort,
    private readonly approvalEvents: ApprovalEventsPort,
    private readonly permissionRules: PermissionRuleStorePort,
    private readonly planEvents: PlanEventsPort,
    private readonly threadEvents: ThreadEventsPort,
    private readonly deskEvents: DeskEventsPort,
    private readonly terminalSessions: TerminalSessionsPort,
    private readonly toolchain: ToolchainPort,
    private readonly triggerInstances: TriggerInstanceRepositoryPort,
    private readonly automations: AutomationAdminPort,
    private readonly knowledgeSearch: KnowledgeSearchPort,
    private readonly knowledgeStore: KnowledgeStorePort,
    private readonly waitGate: WaitTickerGatePort,
    private readonly issueExecutions: IssueExecutionPort,
    private readonly issueEvents: IssueEventsPort,
    private readonly executionJournal: IssueExecutionJournalPort,
    private readonly issueThreadGate: IssueThreadRunGatePort,
    private readonly worktreeEvents: WorktreeEventsPort,
    private readonly containers: WorkspaceContainerPort,
    private readonly nodes: NodeRepository,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly hookRuns: HookRunStorePort,
    private readonly sourceDriver: SourceDriverPort,
    private readonly fileRules: FileAccessRulePort,
    private readonly mcpConfig: OrgMcpPort,
    private readonly claims: EventClaimPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly log: Logger,
    private readonly triggerScripts: RunTriggerScriptsUseCase,
    private readonly addThreadAgent: AddThreadAgentUseCase,
    private readonly removeThreadAgent: RemoveThreadAgentUseCase,
    private readonly hostConnections: HostConnectionRepositoryPort,
    private readonly sshMaster: SshMasterPort,
    private readonly browserHost?: BrowserHostPort,
    private readonly lsp?: LspPort,
    private readonly modelGateFactory?: ModelGateFactoryPort,
    private readonly browserResolve?: CredentialResolvePort,
    private readonly browserEgress?: EgressProxyPort,
    private readonly browserAttempts?: BrowserLoginAttemptPort,
    private readonly orgAudit?: OrgAudit,
    private readonly recordLoginResult?: RecordBrowserLoginResultUseCase,
    private readonly fleetHub?: FleetHubPort,
  ) {
    super();
    registerRuntimeTeardown(this.layout, this.runtimes);
  }
  onModuleInit = (): void => {
    void recoverOrphanedRunsOnBoot({
      orgs: this.orgs,
      threads: this.threads,
      ensureRuntime: (orgId) => this.ensure(orgId),
      logger: this.log,
    });
  };
  onModuleDestroy = (): Promise<void> => this.disposeRuntimes();
  protected async ensure(orgId: string): Promise<OrgRuntime> {
    for (;;) {
      const revision = this.packRegistry.revision();
      const use = runtimeUseOf(this.runtimes, orgId, revision);
      if (use === undefined) {
        return this.startRuntime(orgId, revision);
      }
      if (use.kind === 'ready') {
        return use.runtime;
      }
      await use.done;
    }
  }

  private startRuntime(orgId: string, revision: number): Promise<OrgRuntime> {
    const browserLogin = browserLoginDepsOf({
      resolve: this.browserResolve,
      egress: this.browserEgress,
      attempts: this.browserAttempts,
      audit: this.orgAudit,
      recordLoginResult: this.recordLoginResult,
    });
    const engineSnapshotDeps = engineSnapshotDepsOf(this.browserHost);
    const vaultLookup = (key: string) => this.secrets.get(orgId, key);
    const mcp = runtimeMcpManageOf({
      orgId,
      config: this.mcpConfig,
      invalidateBundle: () => this.plugins.invalidate(orgId),
      vaultLookup,
      warn: (message) => this.log.warn({}, message),
    });
    const pending = openOrgRuntime({
      orgId,
      logger: this.log.child('org-runtime'),
      layout: this.layout,
      machineConfig: this.machineConfig,
      ...(this.modelGateFactory ? { modelGateFactory: this.modelGateFactory } : {}),
      containers: this.containers,
      nodes: this.nodes,
      threads: this.threads,
      threadWorkspace: this.threadWorkspace,
      threadMembers: this.threadMembers,
      participants: this.participants,
      actors: this.actors,
      agents: this.agents,
      directory: this.directory,
      ...(orgAdminToolsDeps() === undefined ? {} : { orgAdmin: orgAdminToolsDeps() }),
      inbox: this.inbox,
      hookRuns: this.hookRuns,
      modes: this.modes,
      sources: this.sources,
      sourceLocation: this.sourceLocation,
      materializations: this.materializations,
      worktrees: this.worktrees,
      sourceDriver: this.sourceDriver,
      providers: this.providers,
      models: this.models,
      catalog: new ModelCatalog(orgId, this.providers, this.models),
      profiles: this.profiles,
      secrets: this.secrets,
      fileRules: this.fileRules,
      permissionRules: this.permissionRules,
      plugins: this.plugins,
      packRegistry: this.packRegistry,
      sourceSkills: this.sourceSkills,
      orgSettings: this.orgSettings,
      mcpManage: mcp.manage,
      ...(engineSnapshotDeps !== undefined ? { browserEngines: engineSnapshotDeps } : {}),
      approvals: this.approvals,
      approvalRequests: this.approvalRequests,
      agentChangeStore: this.agentChangeStore,
      agentChangeRevert: this.agentChangeRevert,
      agentChangeList: this.agentChangeList,
      ...(this.orgAudit === undefined ? {} : { orgAudit: this.orgAudit }),
      approvalEvents: this.approvalEvents,
      claims: this.claims,
      commands: this.commands,
      ...(this.fleetHub === undefined ? {} : { hub: this.fleetHub }),
      issueThreadGate: this.issueThreadGate,
      planEvents: this.planEvents,
      threadEvents: this.threadEvents,
      deskEvents: this.deskEvents,
      terminalSessions: this.terminalSessions,
      toolchain: this.toolchain,
      hostConnections: this.hostConnections,
      sshMaster: this.sshMaster,
      triggerInstances: this.triggerInstances,
      triggerScripts: this.triggerScripts,
      automations: this.automations,
      threadMembership: { add: this.addThreadAgent, remove: this.removeThreadAgent },
      threadAuthoring: threadAuthoringDeps(),
      knowledge: {
        search: this.knowledgeSearch,
        store: this.knowledgeStore,
        sources: this.sources,
      },
      waitGate: this.waitGate,
      issueExecutions: this.issueExecutions,
      issueEvents: this.issueEvents,
      journal: this.executionJournal,
      worktreeEvents: this.worktreeEvents,
      ...packToolsDeps(this),
      ...(this.lsp ? { lsp: this.lsp } : {}),
      transactions: this.transactions,
      persistence: this.persistence,
      ...(browserLogin !== undefined ? { browserLogin } : {}),
    });
    pending.then((runtime) => mcp.attach(runtime)).catch(() => {});
    storeRuntime(this.runtimes, orgId, pending, revision);
    return pending;
  }
  lifecycle = async (orgId: string): Promise<RunLifecycleStore> =>
    (await this.currentRuntime(orgId)).lifecycle;
  events = async (orgId: string): Promise<RunEventStore> =>
    (await this.currentRuntime(orgId)).events;
  async sessionFor(orgId: string, threadId: string, agentId: string): Promise<SessionHandle> {
    return (await this.ensure(orgId)).sessionFor(threadId, agentId);
  }
  async send(input: SendLocalRunInput): Promise<RunAcceptedResponse> {
    const rt = await this.ensure(input.orgId);
    return rt.send(sendInputOf(input));
  }
  async enqueueThreadMessage(
    orgId: string,
    input: EnqueueLocalThreadMessageInput,
  ): Promise<EnqueueLocalThreadMessageResult> {
    const rt = await this.ensure(orgId);
    return rt.enqueueMessage(input);
  }
  async compact(
    orgId: string,
    threadId: string,
    signal?: AbortSignal,
    onRun?: (runId: string) => void,
  ): Promise<CompactThreadResult> {
    return (await this.ensure(orgId)).compact(threadId, signal, onRun);
  }
  async drainMessageQueue(orgId: string, threadId: string): Promise<ThreadQueueDrainResult> {
    return (await this.ensure(orgId)).drainMessageQueue(threadId);
  }
  override async threadWorkState(orgId: string, threadId: string): Promise<ThreadWorkState> {
    return (await this.currentRuntime(orgId)).threadWorkState(threadId);
  }
  async cancel(orgId: string, runId: string, reason?: string): Promise<CancelRunResponse> {
    const rt = await this.currentRuntime(orgId);
    const rec = await rt.lifecycle.get(runId);
    if (!rec) {
      throw new RunNotFoundException(runId);
    }
    await rt.cancel(runId, reason);
    return { ok: true };
  }

  async retry(orgId: string, runId: string): Promise<RetryRunResponse> {
    const rt = await this.currentRuntime(orgId);
    const rec = await rt.lifecycle.get(runId);
    if (!rec) {
      throw new RunNotFoundException(runId);
    }
    return rt.retry(runId);
  }
}
