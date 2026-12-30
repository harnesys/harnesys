import type { Logger } from '@harnesys/brix';
import type { RunAcceptedResponse, RunEnvironment } from '@harnesys/contracts';
import type {
  Attachment,
  AutomationAdminPort,
  BoardWatchdogPort,
  ContentGuardAdminPort,
  DirectoryPort,
  EvalLabToolsPort,
  HarnessRuntimePort,
  HostEngineEntry,
  InboxToolPort,
  McpManagePort,
  McpServerInfo,
  OrgAdminPort,
  RunAttribution,
  RunEventFeed,
  RunEventStore,
  RunLifecycleStore,
  SessionEvent,
  SessionHandle,
  StdioEntry,
  TruncateThreadResult,
  UrlEntry,
} from 'harnesys';
import type { AgentChangeRevertService } from '../../application/agents/agent-change-revert.service.ts';
import type { ListAgentChangesUseCase } from '../../application/agents/list-agent-changes.use-case.ts';
import type { ApprovalRequester } from '../../application/approvals/approval-request.service.ts';
import type { AddThreadAgentUseCase } from '../../application/threads/add-thread-agent.use-case.ts';
import type { RemoveThreadAgentUseCase } from '../../application/threads/remove-thread-agent.use-case.ts';
import type { ThreadAuthoringDeps } from '../../application/threads/thread-authoring.executor.ts';
import type { ThreadWorkspaceService } from '../../application/threads/thread-workspace.service.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { HookRunStorePort } from '../../domain/agent/hook-run-store.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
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
import type { RunIsolation } from '../../domain/fleet/placement.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { SshMasterPort } from '../../domain/host/ssh-master.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueThreadRunGatePort } from '../../domain/issue/issue-thread-run-gate.port.ts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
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
import type {
  LocalToolScope,
  LocalToolScopeInput,
} from '../../domain/thread/local-executor.port.ts';
import {
  type CompactThreadResult,
  type EnqueueLocalThreadMessageInput,
  type EnqueueLocalThreadMessageResult,
  LocalExecutorPort,
  type QueuedThreadMessage,
  type ThreadQueueDrainResult,
  type ThreadWorkState,
} from '../../domain/thread/local-executor.port.ts';
import { ThreadEventsPort } from '../../domain/thread/thread-events.port.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadMessageRatingRepositoryPort } from '../../domain/thread/thread-message-rating-repository.port.ts';
import { ThreadParticipantRepositoryPort } from '../../domain/thread/thread-participant-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { WaitTickerGatePort } from '../../domain/thread/wait-ticker-gate.port.ts';
import type { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import type {
  WorkflowToolCallOutcome,
  WorkflowToolCallRequest,
} from '../../domain/workflow/run/workflow-integration.port.ts';
import type { PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { CapabilityHosts } from './capabilities/capability-hosts.ts';
import type { DelegatedApprovalHub } from './delegated-approval-hub.ts';
import type { ModelCatalog } from './model-catalog.ts';
import type { OrgIssueDeps } from './packs/org-issue.port.ts';
import type { OrgKnowledgeDeps } from './packs/org-knowledge.port.ts';
import type { OrgManagerDeps } from './packs/org-manager.port.ts';
import type { OrgSkillsDeps } from './packs/org-skills.pack.port.ts';
import type { OrgSourcesDeps } from './packs/org-sources.pack.port.ts';
import type { PendingThreadReports } from './pending-thread-reports.ts';

export interface OrgRuntimeSendInput {
  threadId: string;
  runId?: string;
  text?: string;
  mode?: string;
  attachments?: Attachment[];
  skills?: string[];
  clientEventId?: string;
  origin?: string;
  correlationId?: string;
  author?: {
    provider: string;
    providerUserId: string;
    displayName: string;
    actorId?: string;
  };
  environment?: RunEnvironment;
  isolation?: RunIsolation;
  branch?: string;
  attribution?: RunAttribution;
  triggerInstanceId?: string;
  agentId: string;
  triggerThreadSeq?: number;
}

export interface OrgRuntime {
  orgId: string;
  lifecycle: RunLifecycleStore;
  events: RunEventStore;
  feed: RunEventFeed;
  sessionFor(threadId: string, agentId: string): Promise<SessionHandle>;
  send(input: OrgRuntimeSendInput): Promise<RunAcceptedResponse>;
  enqueueMessage(input: EnqueueLocalThreadMessageInput): Promise<EnqueueLocalThreadMessageResult>;
  listThreadQueue(threadId: string, limit?: number): Promise<QueuedThreadMessage[]>;
  threadWorkState(threadId: string): Promise<ThreadWorkState>;
  compact(
    threadId: string,
    signal?: AbortSignal,
    onRun?: (runId: string) => void,
  ): Promise<CompactThreadResult>;
  undoThreadCompact(threadId: string): Promise<SessionEvent>;
  drainMessageQueue(threadId: string): Promise<ThreadQueueDrainResult>;
  kick?(): void;
  cancel(runId: string, reason?: string): Promise<void>;
  stopDelegateThread(parentThreadId: string, childThreadId: string): Promise<boolean>;
  retry(runId: string): Promise<{ runId: string }>;
  truncateThread(threadId: string, threadSeq: number): Promise<TruncateThreadResult>;
  removeThreadEvent(threadId: string, threadSeq: number): Promise<SessionEvent>;
  stream(runId: string, fromSeq?: number): AsyncIterable<SessionEvent>;
  tickWaitTimers(): Promise<number>;
  wakeRuns(wakeKey: string, agentId?: string): Promise<number>;
  listMcpServers(): Promise<McpServerInfo[]>;
  reloadMcp(serverId: string, entry: StdioEntry | UrlEntry | null): Promise<void>;
  invokeTool(input: WorkflowToolCallRequest): Promise<WorkflowToolCallOutcome>;
  resolveToolScope(input: LocalToolScopeInput): Promise<LocalToolScope | null>;
  delegatedApprovals?: DelegatedApprovalHub;
  close(): Promise<void>;
  closeWhenIdle(): Promise<void>;
}

export interface OrgStoreScope {
  orgId: string;
  transactions: OrgTransactionPort;
  persistence: PersistenceProvider;
}

export interface OrgRuntimeDeps extends OrgStoreScope {
  logger: Logger;
  capabilities: CapabilityHosts;
  layout: HostFsLayoutPort;
  machineConfig: MachineConfigPort;
  containers: WorkspaceContainerPort;
  nodes?: NodeRepository;
  threads: ThreadRepositoryPort;
  threadWorkspace?: ThreadWorkspaceService;
  threadMembers: ThreadMemberRepositoryPort;
  threadRatings?: ThreadMessageRatingRepositoryPort;
  participants: ThreadParticipantRepositoryPort;
  actors: ActorDirectoryPort;
  agents: AgentRegistryPort;
  directory?: DirectoryPort;
  orgAdmin?: OrgAdminPort;
  inbox?: InboxToolPort;
  hookRuns?: HookRunStorePort;
  modes: ModePresetRegistryPort;
  sources: SourceRegistryPort;
  sourceLocation: SourceLocationPort;
  materializations: SourceMaterializationPort;
  worktrees?: RepositoryWorktreePort;
  worktreeEvents?: WorktreeEventsPort;
  sourceDriver?: SourceDriverPort;
  providers: LlmProviderPort;
  models: LlmModelPort;
  catalog: ModelCatalog;
  profiles: ExecutionProfilePort;
  secrets: SecretStorePort;
  fileRules: FileAccessRulePort;
  permissionRules?: PermissionRuleStorePort;
  plugins: PluginRuntimePort;
  packRegistry: PackRegistryPort;
  sourceSkills: SourceSkillsPort;
  orgSettings: OrgSettingsPort;
  mcpManage?: McpManagePort;
  browserEngines?: { snapshot: () => Promise<HostEngineEntry[]> };
  lsp?: LspPort;
  approvals?: ApprovalStorePort;
  approvalRequests?: ApprovalRequester;
  approvalEvents?: ApprovalEventsPort;
  agentChangeStore?: AgentChangeStorePort;
  agentChangeRevert?: AgentChangeRevertService;
  agentChangeList?: ListAgentChangesUseCase;
  orgAudit?: OrgAudit;
  claims?: EventClaimPort;
  commands?: NodeCommandQueuePort;
  hub?: FleetHubPort;
  planEvents?: PlanEventsPort;
  threadEvents?: ThreadEventsPort;
  deskEvents?: DeskEventsPort;
  terminalSessions?: TerminalSessionsPort;
  toolchain?: ToolchainPort;
  hostConnections?: HostConnectionRepositoryPort;
  sshMaster?: SshMasterPort;
  triggerInstances?: TriggerInstanceRepositoryPort;
  triggerScripts: { deliverDeferredPost(orgId: string, itemId: string, runId: string): void };
  automations?: AutomationAdminPort;
  contentGuard?: ContentGuardAdminPort;
  threadMembership?: {
    add: AddThreadAgentUseCase;
    remove: RemoveThreadAgentUseCase;
  };
  threadAuthoring?: ThreadAuthoringDeps;
  executor?: LocalExecutorPort;
  knowledge?: OrgKnowledgeDeps;
  issues?: OrgIssueDeps;
  issueExecutions?: IssueExecutionPort;
  issueEvents?: IssueEventsPort;
  journal?: IssueExecutionJournalPort;
  issueThreadGate?: IssueThreadRunGatePort;
  manager?: OrgManagerDeps;
  evalLab?: EvalLabToolsPort;
  skills?: OrgSkillsDeps;
  sourcesPack?: OrgSourcesDeps;
  waitGate?: WaitTickerGatePort;
  modelGateFactory?: ModelGateFactoryPort;
  browserLogin?: BrowserLoginRuntimeDeps;
  boardWatchdog?: BoardWatchdogPort;
  pendingThreadReports?: PendingThreadReports;
  harnessRuntime?: HarnessRuntimePort;
}

export interface BrowserLoginRuntimeDeps {
  resolve: CredentialResolvePort;
  egress: EgressProxyPort;
  attempts: BrowserLoginAttemptPort;
  audit: OrgAudit;
  loginResult: (input: {
    orgId: string;
    credentialId: string;
    ok: boolean;
    targetOrigin: string;
  }) => Promise<void>;
}
