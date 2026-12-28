import type {
  CancelRunResponse,
  NodeStatus,
  RetryRunResponse,
  RunAcceptedResponse,
} from '@harnesys/contracts';
import type {
  McpServerInfo,
  RunEventStore,
  RunLifecycleStore,
  SessionEvent,
  SessionHandle,
  TruncateThreadResult,
} from 'harnesys';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import {
  EventClaimPort,
  type EventClaimRecord,
  type GrantEventClaimInput,
} from '../../domain/fleet/event-claim.port.ts';
import type {
  FleetPresenceNode,
  PresencePingInput,
  ProxyHttpResult,
} from '../../domain/fleet/fleet-hub.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import type {
  ModePresetInsert,
  ModePresetPatch,
  ModePresetRecord,
} from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type {
  CompactThreadResult,
  SendLocalRunInput,
} from '../../domain/thread/local-executor.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import type {
  ThreadActiveRun,
  ThreadInsert,
  ThreadPatch,
  ThreadRecord,
} from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { StubApprovalAuthority } from '../approvals/approval-authority.fakes.ts';
import {
  MemoryApprovalEvents,
  MemoryApprovalStore,
  MemoryPermissionRules,
  StubFileRules,
  StubMachineConfig,
  StubSourceLocation,
} from '../approvals/approval-fakes.ts';
import {
  makeThread,
  StubLifecycle,
  StubOrgTransactions,
  StubRunEventStore,
  StubSession,
  THREAD_ID,
} from './respond-run.use-case.fixtures.ts';
import { RespondRunUseCase } from './respond-run.use-case.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export {
  APPROVAL_ID,
  ASK_ID,
  makeApproval,
  ORG,
  RUN_ID,
  StubOrgTransactions,
  THREAD_ID,
} from './respond-run.use-case.fixtures.ts';

class StubThreads extends ThreadRepositoryPort {
  async findById(_orgId: string, id: string): Promise<ThreadRecord | undefined> {
    return id === THREAD_ID ? makeThread() : undefined;
  }
  async findByDmKey(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async findLatestChatWithAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async listByOrg(): Promise<ThreadRecord[]> {
    return [];
  }
  async listActiveRuns(): Promise<ThreadActiveRun[]> {
    return [];
  }
  async findActiveRun(): Promise<ThreadActiveRun | undefined> {
    return undefined;
  }
  async insert(_rec: ThreadInsert): Promise<ThreadRecord> {
    throw new Error('not used');
  }
  async patch(_orgId: string, _id: string, _patch: ThreadPatch): Promise<ThreadRecord> {
    throw new Error('not used');
  }
  async updateTitle(): Promise<ThreadRecord> {
    throw new Error('not used');
  }
  async touch(): Promise<void> {}
  async delete(): Promise<void> {}
  async deleteByAgent(): Promise<void> {}
  async listByIssue(): Promise<ThreadRecord[]> {
    return [];
  }
  async findByIssueAndAgent(): Promise<ThreadRecord | undefined> {
    return undefined;
  }

  async threadIdsWithRuns(): Promise<Set<string>> {
    return new Set();
  }

  async threadHasRuns(_orgId: string, threadId: string): Promise<boolean> {
    return (await this.threadIdsWithRuns()).has(threadId);
  }

  async lockForDeletion(): Promise<void> {}
}
export class StubExecutor extends LocalExecutorPort {
  readonly sessionCalls: { threadId: string; agentId: string }[] = [];
  readonly respondCalls: { threadId: string; agentId: string }[] = [];
  readonly rejectCalls: { threadId: string; agentId: string }[] = [];
  runEvents: SessionEvent[] = [];
  respondHandler?: () => Promise<void> | void;
  rejectHandler?: () => Promise<void> | void;

  async lifecycle(): Promise<RunLifecycleStore> {
    return new StubLifecycle();
  }
  async sessionFor(_orgId: string, threadId: string, agentId: string): Promise<SessionHandle> {
    this.sessionCalls.push({ threadId, agentId });
    return new StubSession(
      async () => {
        this.respondCalls.push({ threadId, agentId });
        await this.respondHandler?.();
      },
      async () => {
        this.rejectCalls.push({ threadId, agentId });
        await this.rejectHandler?.();
      },
    );
  }
  async events(): Promise<RunEventStore> {
    return new StubRunEventStore(this.runEvents);
  }
  send(_input: SendLocalRunInput): Promise<RunAcceptedResponse> {
    throw new Error('not used');
  }
  enqueueThreadMessage(): never {
    throw new Error('not used');
  }
  compact = (): Promise<CompactThreadResult> => Promise.reject(new Error('not used'));
  undoThreadCompact = (): Promise<SessionEvent> => Promise.reject(new Error('not used'));
  drainMessageQueue = (): Promise<never> => Promise.reject(new Error('not used'));
  steerMessageQueue = (): Promise<never> => Promise.reject(new Error('not used'));
  cancel(): Promise<CancelRunResponse> {
    throw new Error('not used');
  }
  retry(): Promise<RetryRunResponse> {
    throw new Error('not used');
  }
  truncateThreadFrom(): Promise<TruncateThreadResult> {
    throw new Error('not used');
  }
  removeThreadEvent(): Promise<SessionEvent> {
    throw new Error('not used');
  }
  stream(): Promise<AsyncIterable<SessionEvent>> {
    throw new Error('not used');
  }
  tickWaitTimers(): Promise<number> {
    throw new Error('not used');
  }
  wakeRuns(): Promise<number> {
    throw new Error('not used');
  }
  countWaitingTimers(): Promise<number> {
    throw new Error('not used');
  }
  listMcpServers(): Promise<McpServerInfo[]> {
    throw new Error('not used');
  }
}

class StubClaims extends EventClaimPort {
  async grant(_input: GrantEventClaimInput): Promise<EventClaimRecord | null> {
    return null;
  }
  async findByRun(): Promise<EventClaimRecord | null> {
    return null;
  }
  async findActiveByNode(): Promise<EventClaimRecord[]> {
    return [];
  }
  async countActiveByNode(): Promise<number> {
    return 0;
  }
  async renew(): Promise<boolean> {
    return false;
  }
  async markDone(): Promise<boolean> {
    return false;
  }
  async findExpired(): Promise<[]> {
    return [];
  }
  async releaseExpired(): Promise<number> {
    return 0;
  }
}
class StubHub extends FleetHubPort {
  async listPresence(): Promise<FleetPresenceNode[]> {
    return [];
  }
  async notePing(_input: PresencePingInput): Promise<NodeStatus | null> {
    return null;
  }
  async sweepOffline(): Promise<void> {}
  start(): void {}
  stop(): void {}
  attachPeer(): string {
    return 'conn';
  }
  detachPeer(): void {}
  hasPeer(): boolean {
    return false;
  }
  peerNodeIds(): string[] {
    return [];
  }
  broadcastToOrg(): number {
    return 0;
  }
  sendToPeer(): boolean {
    return false;
  }
  async routeCommand(_orgId: string, _nodeId: string, _command: WorkerCommand): Promise<void> {}
  requestHttpProxy(): Promise<ProxyHttpResult> {
    return Promise.reject(new Error('not used'));
  }
  resolveProxyResult(): boolean {
    return false;
  }
}
class StubAgents extends AgentRegistryPort {
  async list(): Promise<AgentRecord[]> {
    return [];
  }
  async findById(): Promise<AgentRecord | undefined> {
    return undefined;
  }
  async findByName(): Promise<AgentRecord | undefined> {
    return undefined;
  }
  async insert(_rec: AgentRecord): Promise<AgentRecord> {
    throw new Error('not used');
  }
  async update(_orgId: string, _id: string, _patch: AgentPatch): Promise<AgentRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
}
class StubModes extends ModePresetRegistryPort {
  async list(): Promise<ModePresetRecord[]> {
    return [];
  }
  async findById(): Promise<ModePresetRecord | undefined> {
    return undefined;
  }
  async insert(_rec: ModePresetInsert): Promise<ModePresetRecord> {
    throw new Error('not used');
  }
  async update(_orgId: string, _id: string, _patch: ModePresetPatch): Promise<ModePresetRecord> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
  async ensureSeeded(): Promise<void> {}
}

export interface BuildRespondRunOptions {
  executor?: StubExecutor;
  rules?: MemoryPermissionRules;
  authority?: ApprovalAuthorityPort;
  transactions?: OrgTransactionPort;
}

export function buildUseCaseWith(
  store: MemoryApprovalStore,
  events: MemoryApprovalEvents,
  opts: BuildRespondRunOptions = {},
) {
  return new RespondRunUseCase(
    new StubThreads(),
    opts.executor ?? new StubExecutor(),
    new StubClaims(),
    new StubHub(),
    new StubAgents(),
    new StubModes(),
    store,
    events,
    opts.authority ?? new StubApprovalAuthority(),
    opts.rules ?? new MemoryPermissionRules(),
    new StubFileRules(),
    new StubMachineConfig(),
    new StubSourceLocation(),
    Object.create(ThreadAccessService.prototype) as ThreadAccessService,
    opts.transactions ?? new StubOrgTransactions(),
  );
}

export function buildUseCase(
  store: MemoryApprovalStore,
  events: MemoryApprovalEvents,
  executor: StubExecutor = new StubExecutor(),
  rules: MemoryPermissionRules = new MemoryPermissionRules(),
  authority: ApprovalAuthorityPort = new StubApprovalAuthority(),
) {
  return buildUseCaseWith(store, events, { executor, rules, authority });
}
