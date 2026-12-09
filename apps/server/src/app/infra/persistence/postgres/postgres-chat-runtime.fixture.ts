import type { SkillRegistry, SkillSummary } from 'harnesys';
import { AppConfigSchema } from '../../../../config.schema.ts';
import { CreateRelayOrgUseCase } from '../../../application/org-machine/create-relay-org.use-case.ts';
import { EnsureWorkspaceUseCase } from '../../../application/source/ensure-workspace.use-case.ts';
import { SendThreadMessageUseCase } from '../../../application/threads/send-thread-message.use-case.ts';
import { ThreadMentionNotifier } from '../../../application/threads/thread-mention.notifier.ts';
import { PackRegistryPort } from '../../../domain/capabilities/pack-registry.port.ts';
import {
  type HostConnectionRecord,
  HostConnectionRepositoryPort,
} from '../../../domain/host/host-connection-repository.port.ts';
import {
  type MembershipRecord,
  MembershipRepository,
} from '../../../domain/identity/membership-repository.port.ts';
import type { UpsertMembershipInput } from '../../../domain/identity/user-repository.port.ts';
import { PluginRuntimePort } from '../../../domain/plugin/plugin-runtime.port.ts';
import {
  type WorkspaceContainerEnsureInput,
  WorkspaceContainerPort,
  type WorkspaceContainerRef,
} from '../../../domain/process-runtime/workspace-container.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { AgentRegistryAdapter } from '../../agent/agent-registry.adapter.ts';
import { ApprovalStoreAdapter } from '../../approvals/approval-store.adapter.ts';
import { DeskEventsAdapter } from '../../desk/desk-events.adapter.ts';
import { ExecutionProfileAdapter } from '../../execution-profile/execution-profile.adapter.ts';
import { FileAccessRuleAdapter } from '../../file-access/file-access-rule.adapter.ts';
import { HostFsLayoutAdapter } from '../../fs-layout/host-fs-layout.adapter.ts';
import { MachineConfigAdapter } from '../../machine-json/machine-config.adapter.ts';
import { OrgMachineStoreAdapter } from '../../machine-json/org-machine-store.adapter.ts';
import { ModePresetRegistryAdapter } from '../../mode-presets/mode-preset-registry.adapter.ts';
import { ActorDirectoryAdapter } from '../../org-sqlite/actor-directory.adapter.ts';
import { EventClaimAdapter } from '../../org-sqlite/event-claim.adapter.ts';
import { NodeRepositoryAdapter } from '../../org-sqlite/node-repository.adapter.ts';
import { OrgAuditAdapter } from '../../org-sqlite/org-audit.adapter.ts';
import { RepositoryWorktreeAdapter } from '../../org-sqlite/repository-worktree.adapter.ts';
import { PermissionRuleStoreAdapter } from '../../permissions/permission-rule-store.adapter.ts';
import { OrgDbAdapter } from '../../persistence/org-db.adapter.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { LlmModelAdapter } from '../../provider/llm-model.adapter.ts';
import { LlmProviderAdapter } from '../../provider/llm-provider.adapter.ts';
import { ModelCatalog } from '../../runtime/model-catalog.ts';
import { openOrgRuntime } from '../../runtime/org-runtime.ts';
import type { OrgRuntime } from '../../runtime/org-runtime.types.ts';
import { OrgSettingsAdapter } from '../../skills/org-settings.adapter.ts';
import { SourceSkillsAdapter } from '../../skills/source-skills.adapter.ts';
import { SourceLocationAdapter } from '../../source/source-location.adapter.ts';
import { SourceMaterializationAdapter } from '../../source/source-materialization.adapter.ts';
import { SourceRegistryAdapter } from '../../source/source-registry.adapter.ts';
import { ThreadEventsAdapter } from '../../thread/thread-events.adapter.ts';
import { ThreadMemberRepositoryAdapter } from '../../thread/thread-member-repository.adapter.ts';
import { ThreadMessageQueueAdapter } from '../../thread/thread-message-queue.adapter.ts';
import { ThreadParticipantRepositoryAdapter } from '../../thread/thread-participant-repository.adapter.ts';
import { ThreadRepositoryAdapter } from '../../thread/thread-repository.adapter.ts';
import { PostgresPersistenceProvider } from './postgres-persistence-provider.ts';

class RuntimeExecutor {
  constructor(private readonly runtimeOf: (orgId: string) => Promise<OrgRuntime>) {}

  async drainMessageQueue(orgId: string, threadId: string) {
    return (await this.runtimeOf(orgId)).drainMessageQueue(threadId);
  }
}

class NoopSkills implements SkillRegistry {
  async list(): Promise<SkillSummary[]> {
    return [];
  }
  async load(): Promise<unknown> {
    return null;
  }
  async loadFile(): Promise<never> {
    throw new Error('no skills');
  }
  reload(): void {}
}

class FakePluginRuntime extends PluginRuntimePort {
  async bundle() {
    return {
      entries: [],
      skills: new NoopSkills(),
      mcpJson: { mcpServers: {} },
      agents: [],
      lspServers: [],
    };
  }
  invalidate(): void {}
}

class FakePackRegistry extends PackRegistryPort {
  register(): void {}
  unregister(): void {}
  registrations() {
    return [];
  }
  find() {
    return undefined;
  }
  revision(): number {
    return 0;
  }
}

class FakeSecrets extends SecretStorePort {
  async get(): Promise<string | null> {
    return null;
  }
  async set(): Promise<void> {}
  async delete(): Promise<void> {}
  async listKeys(): Promise<string[]> {
    return [];
  }
}

class FakeContainers extends WorkspaceContainerPort {
  async ensure(_input: WorkspaceContainerEnsureInput): Promise<WorkspaceContainerRef> {
    throw new Error('containers are not used by the chat e2e');
  }
  async release(): Promise<void> {}
  async reconcile(): Promise<void> {}
  async probe(): Promise<boolean> {
    return false;
  }
  async describe(): Promise<null> {
    return null;
  }
}

class FakeMemberships extends MembershipRepository {
  async upsert(_membership: UpsertMembershipInput): Promise<void> {}
  async upsertSync(_membership: MembershipRecord): Promise<void> {}
  async findByUserAndOrg(): Promise<MembershipRecord | null> {
    return null;
  }
  async listByUser(): Promise<MembershipRecord[]> {
    return [];
  }
  async listByOrg(): Promise<MembershipRecord[]> {
    return [];
  }
  async remove(): Promise<void> {}
}

class FakeHostConnections extends HostConnectionRepositoryPort {
  async list(): Promise<HostConnectionRecord[]> {
    return [];
  }
  async findById(): Promise<HostConnectionRecord | null> {
    return null;
  }
  async findByName(): Promise<HostConnectionRecord | null> {
    return null;
  }
  async insert(): Promise<never> {
    throw new Error('host connections are not used by the chat e2e');
  }
  async update(): Promise<never> {
    throw new Error('host connections are not used by the chat e2e');
  }
  async remove(): Promise<void> {}
  async setNodeId(): Promise<void> {}
  async setStatus(): Promise<void> {}
  async setFacts(): Promise<void> {}
  async setFleet(): Promise<void> {}
  async setHostKeys(): Promise<void> {}
}

export interface ChatRuntimeHarness {
  readonly orgId: string;
  readonly home: string;
  readonly provider: PostgresPersistenceProvider;
  readonly transactions: OrgTransactionStore;
  readonly layout: HostFsLayoutAdapter;
  readonly machineConfig: MachineConfigAdapter;
  readonly orgs: OrgMachineStoreAdapter;
  readonly threads: ThreadRepositoryAdapter;
  readonly threadMembers: ThreadMemberRepositoryAdapter;
  readonly actors: ActorDirectoryAdapter;
  readonly agents: AgentRegistryAdapter;
  readonly profiles: ExecutionProfileAdapter;
  readonly sources: SourceRegistryAdapter;
  readonly materializations: SourceMaterializationAdapter;
  readonly orgDb: OrgDbAdapter;
  readonly createOrg: CreateRelayOrgUseCase;
  readonly ensureWorkspace: EnsureWorkspaceUseCase;
  readonly audit: OrgAuditAdapter;
  readonly threadEvents: ThreadEventsAdapter;
  readonly runtime: OrgRuntime;
  readonly sendMessage: SendThreadMessageUseCase;
  close(): Promise<void>;
}

export interface ChatRuntimeOptions {
  readonly databaseUrl: string;
  readonly home: string;
  readonly name: string;
  readonly userId?: string;
}

export async function openChatRuntime(options: ChatRuntimeOptions): Promise<ChatRuntimeHarness> {
  const config = AppConfigSchema.parse({
    server: {},
    app: { name: 'Harnesys', version: 'test' },
    harnesys: { home: options.home },
    storage: { mode: '', databaseUrl: options.databaseUrl },
  });
  const provider = new PostgresPersistenceProvider(config);
  const logger = new RecordingLogger();
  const transactions = new OrgTransactionStore(provider, logger);
  const layout = new HostFsLayoutAdapter(config);
  const machineConfig = new MachineConfigAdapter(layout, config);
  const orgs = new OrgMachineStoreAdapter(layout);
  const nodes = new NodeRepositoryAdapter(layout, provider);
  const threads = new ThreadRepositoryAdapter(provider);
  const threadMembers = new ThreadMemberRepositoryAdapter(provider);
  const actors = new ActorDirectoryAdapter(provider);
  const participants = new ThreadParticipantRepositoryAdapter(provider);
  const deskEvents = new DeskEventsAdapter();
  const agents = new AgentRegistryAdapter(provider, transactions, deskEvents);
  const modes = new ModePresetRegistryAdapter(provider);
  const sources = new SourceRegistryAdapter(provider, orgs, logger);
  const materializations = new SourceMaterializationAdapter(provider);
  const sourceLocation = new SourceLocationAdapter(
    sources,
    materializations,
    layout,
    new FakeHostConnections(),
  );
  const worktrees = new RepositoryWorktreeAdapter(provider);
  const providers = new LlmProviderAdapter(provider);
  const models = new LlmModelAdapter(provider);
  const profiles = new ExecutionProfileAdapter(provider, transactions);
  const secrets = new FakeSecrets();
  const fileRules = new FileAccessRuleAdapter(provider);
  const permissionRules = new PermissionRuleStoreAdapter(provider);
  const approvals = new ApprovalStoreAdapter(provider, transactions);
  const claims = new EventClaimAdapter(provider);
  const threadEvents = new ThreadEventsAdapter();
  const audit = new OrgAuditAdapter(provider);
  const orgSettings = new OrgSettingsAdapter(layout, provider, transactions, logger);
  const sourceSkills = new SourceSkillsAdapter();
  const orgDb = new OrgDbAdapter(layout, machineConfig, provider, transactions, nodes, logger);
  const ensureWorkspace = new EnsureWorkspaceUseCase(
    layout,
    sources,
    materializations,
    machineConfig,
    transactions,
  );
  const createOrg = new CreateRelayOrgUseCase(
    orgs,
    orgDb,
    ensureWorkspace,
    profiles,
    machineConfig,
    new FakeMemberships(),
    orgSettings,
  );

  const entry = await createOrg.execute({
    name: options.name,
    userId: options.userId ?? 'user-1',
  });
  const orgId = entry.orgId;

  const runtime = await openOrgRuntime({
    orgId,
    transactions,
    persistence: provider,
    layout,
    machineConfig,
    containers: new FakeContainers(),
    nodes,
    threads,
    threadMembers,
    participants,
    actors,
    agents,
    modes,
    sources,
    sourceLocation,
    materializations,
    worktrees,
    providers,
    models,
    catalog: new ModelCatalog(orgId, providers, models),
    profiles,
    secrets,
    fileRules,
    permissionRules,
    plugins: new FakePluginRuntime(),
    packRegistry: new FakePackRegistry(),
    sourceSkills,
    orgSettings,
    approvals,
    claims,
    threadEvents,
    deskEvents,
    triggerScripts: { deliverDeferredPost: () => {} },
  });

  const executor = new RuntimeExecutor(async () => runtime);
  const notifier = Object.create(ThreadMentionNotifier.prototype) as ThreadMentionNotifier;
  notifier.notify = async () => {};
  const sendMessage = new SendThreadMessageUseCase(
    new ThreadMessageQueueAdapter(transactions, provider),
    threads,
    executor as never,
    audit,
    threadEvents,
    notifier,
    { canStartRun: async () => true },
  );

  return {
    orgId,
    home: options.home,
    provider,
    transactions,
    layout,
    machineConfig,
    orgs,
    threads,
    threadMembers,
    actors,
    agents,
    profiles,
    sources,
    materializations,
    orgDb,
    createOrg,
    ensureWorkspace,
    audit,
    threadEvents,
    runtime,
    sendMessage,
    async close() {
      await runtime.close();
      await provider.onModuleDestroy();
    },
  };
}
