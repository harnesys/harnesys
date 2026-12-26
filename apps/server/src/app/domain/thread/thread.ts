import type {
  ThreadKind as ContractThreadKind,
  ThreadPolicy,
  ThreadVisibility,
  WorkspaceRef,
} from '@harnesys/contracts';

export type ServerThreadKind = ContractThreadKind | 'workflow';
export type ThreadKind = ServerThreadKind;
export const WORKFLOW_THREAD_KIND = 'workflow' as const;
export const SUBAGENT_THREAD_KIND = 'subagent' as const;
export const HIDDEN_THREAD_KINDS: readonly ServerThreadKind[] = [
  WORKFLOW_THREAD_KIND,
  SUBAGENT_THREAD_KIND,
];
export function isHiddenThreadKind(kind: string): boolean {
  return HIDDEN_THREAD_KINDS.includes(kind as ServerThreadKind);
}
/** Hidden threads without a dedicated read path of their own. Subagent child threads are readable via their parent thread access. */
export function isHiddenNonWorkflowThreadKind(kind: string): boolean {
  return isHiddenThreadKind(kind) && kind !== WORKFLOW_THREAD_KIND && kind !== SUBAGENT_THREAD_KIND;
}

export interface ThreadRecord {
  id: string;
  orgId: string;
  title: string;
  kind: ContractThreadKind;
  visibility: ThreadVisibility;
  dmKey: string | null;
  autoReplyAgentId: string | null;
  policy: ThreadPolicy;
  lastThreadSeq: number;
  conversationCount: number;
  parentThreadId: string | null;
  forkAt: string | null;
  inheritedEventCount: number;
  metadata: Record<string, unknown>;
  issueId?: string | null;
  runProfileId: string | null;
  workspaceRef: WorkspaceRef | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ThreadInsert = Omit<
  ThreadRecord,
  | 'autoReplyAgentId'
  | 'policy'
  | 'lastThreadSeq'
  | 'conversationCount'
  | 'workspaceRef'
  | 'visibility'
  | 'dmKey'
  | 'archivedAt'
> &
  Partial<
    Pick<
      ThreadRecord,
      | 'autoReplyAgentId'
      | 'policy'
      | 'lastThreadSeq'
      | 'conversationCount'
      | 'workspaceRef'
      | 'visibility'
      | 'dmKey'
      | 'archivedAt'
    >
  >;

export function toThreadRecord(rec: ThreadInsert): ThreadRecord {
  return {
    ...rec,
    visibility: rec.visibility ?? 'org',
    dmKey: rec.dmKey ?? null,
    autoReplyAgentId: rec.autoReplyAgentId ?? null,
    policy: rec.policy ?? { version: 1 },
    lastThreadSeq: rec.lastThreadSeq ?? 0,
    conversationCount: rec.conversationCount ?? 0,
    workspaceRef: rec.workspaceRef ?? null,
    archivedAt: rec.archivedAt ?? null,
  };
}

export function isMultiAgentThreadKind(kind: ServerThreadKind): boolean {
  return kind === 'group';
}

export type ThreadMemberRole = 'owner' | 'member';

export interface ThreadMemberRecord {
  orgId: string;
  threadId: string;
  actorId: string;
  role: ThreadMemberRole;
  joinedAt: string;
}

export interface ThreadMemberInsert extends ThreadMemberRecord {}

export interface ThreadReadStateRecord {
  orgId: string;
  threadId: string;
  actorId: string;
  lastSeenAt: string;
  mutedAt: string | null;
}

export function dmKeyOf(actorIds: readonly string[]): string {
  const sorted = [...actorIds].sort((left, right) => left.localeCompare(right));
  return sorted.join(':');
}

export function isThreadUnreadForActor(input: {
  threadUpdatedAt: string;
  threadCreatedAt: string;
  actorCreatedAt: string | null;
  lastSeenAt: string | null;
  mutedAt: string | null;
}): boolean {
  if (input.mutedAt !== null) {
    return false;
  }
  const baseline =
    input.lastSeenAt ??
    maxTimestamp(input.threadCreatedAt, input.actorCreatedAt ?? input.threadCreatedAt);
  return input.threadUpdatedAt > baseline;
}

function maxTimestamp(left: string, right: string): string {
  return left > right ? left : right;
}

export type ThreadActiveRunStatus = 'queued' | 'running' | 'needs_input' | 'waiting';

export interface ThreadActiveRun {
  runId: string;
  threadId: string;
  status: ThreadActiveRunStatus;
  leaseExpiresAt?: number;
  startedByUserId?: string;
  via?: 'direct' | 'agent';
  onNodeId?: string | null;
}

export type ThreadPatch = Partial<{
  title: string;
  kind: ContractThreadKind;
  visibility: ThreadVisibility;
  autoReplyAgentId: string | null;
  policy: ThreadPolicy;
  metadata: Record<string, unknown>;
  issueId: string | null;
  runProfileId: string | null;
  workspaceRef: WorkspaceRef | null;
  archivedAt: string | null;
}>;

export interface ThreadAgentRecord {
  threadId: string;
  agentId: string;
  createdAt: string;
}

export type ThreadParticipantRole = 'member' | 'blocked';

export interface ThreadParticipantRecord {
  id: string;
  orgId: string;
  threadId: string;
  provider: string;
  providerUserId: string;
  displayName: string;
  username: string | null;
  role: ThreadParticipantRole;
  firstSeenAt: string;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadParticipantInsert {
  id: string;
  orgId: string;
  threadId: string;
  provider: string;
  providerUserId: string;
  displayName: string;
  username?: string | null;
  role?: ThreadParticipantRole;
  firstSeenAt: string;
  lastSeenAt?: string | null;
  createdAt: string;
  updatedAt: string;
}
