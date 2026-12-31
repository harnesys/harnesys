import type { ActorRef, WorkspaceRef } from '@harnesys/contracts';
import type {
  Event,
  RequestPlan,
  RequestSection,
  RunLifecycleStatus,
  SessionEvent,
  SessionEventType,
  Snapshot,
} from 'harnesys';

export type { Event, RequestPlan, RequestSection, SessionEvent, SessionEventType, Snapshot };
export const THREAD_KINDS = ['direct', 'chat', 'group', 'issue', 'workflow', 'subagent'] as const;
export type ThreadKind = (typeof THREAD_KINDS)[number];
export type ThreadOrigin = 'user' | 'automation' | 'eval';
export type ThreadVisibility = 'org' | 'members';
export type ThreadHistoryMode = 'full' | 'none' | 'last';
export interface ThreadContextFile {
  path: string;
  enabled: boolean;
}
export interface ThreadPolicy {
  version: 1 | 2;
  historyMode?: ThreadHistoryMode;
  historyLast?: number;
  historyFromRunId?: string;
  historyFromSeq?: number;
  mentionGating?: boolean;
  responderMode?: 'auto' | 'mention';
  contextFiles?: ThreadContextFile[];
  messageFeedback?: boolean;
}

/**
 * Context files injected into every run when a thread has not chosen its own
 * list. A thread with `contextFiles: []` opts out of this default explicitly.
 */
export const DEFAULT_CONTEXT_FILES: readonly ThreadContextFile[] = [
  { path: 'AGENTS.md', enabled: true },
];
export interface ThreadMemberRef {
  actor: ActorRef;
  agentId: string | null;
  role: 'owner' | 'member';
  joinedAt: string;
  mutedAt: string | null;
}
export interface ThreadParticipantRef {
  id: string;
  provider: string;
  providerUserId: string;
  displayName: string;
  username: string | null;
  role: 'member' | 'blocked';
  lastSeenAt: string | null;
}
export interface ThreadActiveRun {
  runId: string;
  status: RunLifecycleStatus;
  leaseExpired?: boolean;
  startedByUserId?: string;
  startedByName?: string;
  via?: 'direct' | 'agent';
  onNodeId?: string | null;
  onNodeName?: string;
}
export interface ThreadLastError {
  runId: string;
  message: string;
  at: string;
}
export interface ThreadRecord {
  id: string;
  title: string;
  agentId: string | null;
  members: ThreadMemberRef[];
  autoReplyAgentId: string | null;
  policy: ThreadPolicy;
  participants: ThreadParticipantRef[];
  projectId: string;
  kind: ThreadKind;
  origin: ThreadOrigin;
  evalBenchId?: string;
  evalBenchTitle?: string;
  workflowRunId?: string;
  visibility: ThreadVisibility;
  issueId: string | null;
  parentThreadId: string | null;
  forkAt: string | null;
  inheritedEventCount: number;
  createdAt: string;
  updatedAt: string;
  lastSeenAt: string | null;
  mutedAt: string | null;
  unread: boolean;
  pinned: boolean;
  archivedAt: string | null;
  runMode?: string;
  runProfileId: string | null;
  workspaceRef: WorkspaceRef | null;
  bindingLocked: boolean;
  events: SessionEvent[];
  activeRun: ThreadActiveRun | null;
  lastError?: ThreadLastError | null;
  icon: string | null;
  color: string | null;
}
export interface ThreadAgentRef {
  members: readonly ThreadMemberRef[];
  autoReplyAgentId?: string | null;
  kind: ThreadKind;
}
export type ThreadSummary = Pick<
  ThreadRecord,
  | 'id'
  | 'title'
  | 'agentId'
  | 'members'
  | 'autoReplyAgentId'
  | 'policy'
  | 'participants'
  | 'projectId'
  | 'kind'
  | 'origin'
  | 'evalBenchId'
  | 'evalBenchTitle'
  | 'workflowRunId'
  | 'visibility'
  | 'issueId'
  | 'parentThreadId'
  | 'forkAt'
  | 'inheritedEventCount'
  | 'createdAt'
  | 'updatedAt'
  | 'lastSeenAt'
  | 'mutedAt'
  | 'unread'
  | 'pinned'
  | 'archivedAt'
  | 'runMode'
  | 'runProfileId'
  | 'workspaceRef'
  | 'bindingLocked'
  | 'activeRun'
  | 'lastError'
  | 'icon'
  | 'color'
>;
function agentRefIdOf(member: ThreadMemberRef): string | undefined {
  return member.agentId ?? undefined;
}
export function threadsForAgent<T extends ThreadAgentRef>(
  threads: readonly T[],
  agentId: string,
): T[] {
  return threads.filter(
    (thread) =>
      thread.kind !== 'group' && thread.members.some((member) => agentRefIdOf(member) === agentId),
  );
}
export function primaryAgentIdOf(thread: ThreadAgentRef): string | undefined {
  const autoReply = thread.autoReplyAgentId ?? undefined;
  if (autoReply && thread.members.some((member) => agentRefIdOf(member) === autoReply)) {
    return autoReply;
  }
  return thread.members.map(agentRefIdOf).find((agentId) => agentId !== undefined);
}
export interface RunAcceptedResponse {
  status: 'queued' | 'waiting' | 'failed';
  runId: string;
  threadId: string;
  waitingForProfileId?: string;
}
export type StoredMessageReason = 'duplicate' | 'deferred' | 'no_responder';
export interface StoredMessageResponse {
  status: 'stored';
  reason: StoredMessageReason;
  threadId: string;
  threadSeq: number;
  message?: string;
}
export type AcceptedRunResponse = RunAcceptedResponse | StoredMessageResponse;
export type CompactThreadSkipReason =
  | 'invalid-output-reserve'
  | 'near-threshold'
  | 'empty-history'
  | 'resume-pending'
  | 'run-paused'
  | 'already-covered'
  | 'no-cut-plan'
  | 'hook-blocked'
  | 'empty-window'
  | 'breaker-open'
  | 'rapid-refill'
  | 'compaction-in-progress'
  | 'cancelled';
export type CompactThreadResponse =
  | {
      compacted: true;
      id: string;
      coveredFrom: number;
      coveredUntil: number;
      tokensBefore: number;
      tokensAfter: number;
    }
  | {
      compacted: false;
      reason?: CompactThreadSkipReason;
    };
export const COMPACT_FAILED_FALLBACK = 'Compact failed';
