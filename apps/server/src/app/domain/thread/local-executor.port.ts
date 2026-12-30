import type {
  CancelRunResponse,
  MessageQuote,
  RetryRunResponse,
  RunAcceptedResponse,
  RunEnvironment,
} from '@harnesys/contracts';
import type {
  Attachment,
  CompactionCompleted,
  CompactionSkipReason,
  McpServerInfo,
  PermissionGrantsPort,
  PermissionMap,
  RunAttribution,
  RunEventStore,
  RunLifecycleStore,
  SessionEvent,
  SessionHandle,
  SkillRegistry,
  ToolDefinition,
  TruncateThreadResult,
} from 'harnesys';
import type { ApprovalResumePlan } from '../approval/approval.ts';
import type { RunIsolation } from '../fleet/placement.ts';
import type {
  WorkflowToolCallOutcome,
  WorkflowToolCallRequest,
} from '../workflow/run/workflow-integration.port.ts';

export type ThreadQueueDrainResult =
  | { status: 'delivered'; runId: string }
  | { status: 'empty' }
  | { status: 'busy'; reason?: 'pending_ask' };

export interface SendLocalRunInput {
  orgId: string;
  runId?: string;
  threadId: string;
  text?: string;
  mode?: string;
  attachments?: Attachment[];
  skills?: string[];
  quote?: MessageQuote;
  mentionedActorIds?: string[];
  clientEventId?: string;
  origin?: string;
  correlationId?: string;
  environment?: RunEnvironment;
  isolation?: RunIsolation;
  branch?: string;
  attribution?: RunAttribution;
  triggerInstanceId?: string;
  agentId: string;
  triggerThreadSeq?: number;
}

export type CompactSkipReason =
  | CompactionSkipReason
  | 'compaction-in-progress'
  | 'run-paused'
  | 'cancelled';

export type CompactThreadResult =
  | ({ compacted: true } & CompactionCompleted)
  | { compacted: false; reason?: CompactSkipReason };

export interface EnqueueLocalThreadMessageAuthor {
  provider: string;
  providerUserId: string;
  displayName: string;
  actorId?: string;
}

export const APPROVAL_WAKE_ORIGIN = 'approval';

export interface DelegatedApprovalResumeInput {
  orgId: string;
  runId: string;
  interruptId: string;
  plan: ApprovalResumePlan;
  note?: string;
}

export interface LocalToolScopeInput {
  orgId: string;
  agentId: string;
  threadId?: string;
  runId?: string;
}

export interface LocalToolScope {
  registry: Map<string, ToolDefinition>;
  cwd: string;
  threadDir?: string;
  permissions: PermissionMap;
  permissionGrants?: PermissionGrantsPort;
  skills?: SkillRegistry;
  exposure?: Record<string, 'direct' | 'deferred'>;
  runId?: string;
}

export interface EnqueueLocalThreadMessageInput {
  threadId: string;
  threadSeq?: number | null;
  text: string;
  attachments?: Attachment[] | null;
  origin?: string | null;
  clientEventId?: string | null;
  mode?: string | null;
  quote?: MessageQuote | null;
  author?: EnqueueLocalThreadMessageAuthor | null;
  targetAgentIds?: string[];
  mentionedActorIds?: string[];
  threadScoped?: boolean;
  targetRunId?: string | null;
}

export interface EnqueueLocalThreadMessageResult {
  threadSeq: number | null;
  itemIds: string[];
  duplicate: boolean;
}

export interface QueuedThreadMessage {
  itemId: string;
  threadId: string;
  targetAgentId: string | null;
  targetRunId: string | null;
  text: string;
  attachments?: Attachment[] | null;
  origin: string | null;
  clientEventId: string | null;
  mode?: string | null;
  quote?: MessageQuote | null;
  mentionedActorIds: string[];
  queuedAt: string;
  deliveredAt: string | null;
}

/**
 * Snapshot of work still in flight for a thread. A thread is quiescent when
 * activeRunId is null and every counter is zero.
 */
export interface ThreadWorkState {
  activeRunId: string | null;
  runningSubagents: number;
  runningBackgroundJobs: number;
  queuedMessages: number;
  pendingReports: number;
}

export const EMPTY_THREAD_WORK_STATE: ThreadWorkState = {
  activeRunId: null,
  runningSubagents: 0,
  runningBackgroundJobs: 0,
  queuedMessages: 0,
  pendingReports: 0,
};

export abstract class LocalExecutorPort {
  abstract lifecycle(orgId: string): Promise<RunLifecycleStore>;
  abstract events(orgId: string): Promise<RunEventStore>;
  abstract sessionFor(orgId: string, threadId: string, agentId: string): Promise<SessionHandle>;
  abstract send(input: SendLocalRunInput): Promise<RunAcceptedResponse>;
  abstract enqueueThreadMessage(
    orgId: string,
    input: EnqueueLocalThreadMessageInput,
  ): Promise<EnqueueLocalThreadMessageResult>;
  abstract compact(
    orgId: string,
    threadId: string,
    signal?: AbortSignal,
    onRun?: (runId: string) => void,
  ): Promise<CompactThreadResult>;
  abstract undoThreadCompact(orgId: string, threadId: string): Promise<SessionEvent>;
  abstract drainMessageQueue(orgId: string, threadId: string): Promise<ThreadQueueDrainResult>;
  listThreadQueue(
    _orgId: string,
    _threadId: string,
    _limit?: number,
  ): Promise<QueuedThreadMessage[]> {
    return Promise.resolve([]);
  }
  threadWorkState(_orgId: string, _threadId: string): Promise<ThreadWorkState> {
    return Promise.resolve(EMPTY_THREAD_WORK_STATE);
  }
  abstract cancel(orgId: string, runId: string, reason?: string): Promise<CancelRunResponse>;
  stopDelegatedThread(
    _orgId: string,
    _parentThreadId: string,
    _childThreadId: string,
  ): Promise<boolean> {
    return Promise.resolve(false);
  }
  abstract retry(orgId: string, runId: string): Promise<RetryRunResponse>;
  abstract truncateThreadFrom(
    orgId: string,
    threadId: string,
    threadSeq: number,
  ): Promise<TruncateThreadResult>;
  abstract removeThreadEvent(
    orgId: string,
    threadId: string,
    threadSeq: number,
  ): Promise<SessionEvent>;
  abstract stream(
    orgId: string,
    runId: string,
    fromSeq?: number,
  ): Promise<AsyncIterable<SessionEvent>>;
  publishLive(
    _orgId: string,
    _threadId: string,
    _runId: string,
    _events: SessionEvent[],
  ): Promise<void> {
    return Promise.resolve();
  }
  abstract tickWaitTimers(orgId: string): Promise<number>;
  abstract wakeRuns(orgId: string, wakeKey: string, agentId?: string): Promise<number>;
  resumeDelegatedApproval(_input: DelegatedApprovalResumeInput): Promise<boolean> {
    return Promise.resolve(false);
  }
  abstract countWaitingTimers(orgId: string): Promise<number>;
  abstract listMcpServers(orgId: string): Promise<McpServerInfo[]>;
  invokeTool(_input: WorkflowToolCallRequest): Promise<WorkflowToolCallOutcome> {
    return Promise.resolve({ status: 'unavailable', message: 'tool invocation is unavailable' });
  }
  resolveToolScope(_input: LocalToolScopeInput): Promise<LocalToolScope | null> {
    return Promise.resolve(null);
  }
}
