import type { ThreadVisibility, WorkspaceRef } from '@harnesys/contracts';
import type {
  ThreadActiveRun,
  ThreadKind,
  ThreadLastError,
  ThreadMemberRef,
  ThreadOrigin,
  ThreadParticipantRef,
  ThreadPolicy,
} from '@harnesys/studio-shared';
export interface Thread {
  id: string;
  agentId: string | null;
  members: ThreadMemberRef[];
  autoReplyAgentId?: string | null;
  policy?: ThreadPolicy;
  participants?: ThreadParticipantRef[];
  orgId?: string;
  title: string;
  kind: ThreadKind;
  origin?: ThreadOrigin;
  evalBenchId?: string;
  evalBenchTitle?: string;
  workflowRunId?: string;
  visibility?: ThreadVisibility;
  issueId?: string | null;
  parentThreadId?: string | null;
  forkAt?: string | null;
  inheritedEventCount?: number;
  createdAt?: string;
  updatedAt: string;
  lastSeenAt?: string | null;
  mutedAt?: string | null;
  unread: boolean;
  pinned?: boolean;
  archivedAt?: string | null;
  runMode?: string;
  runProfileId?: string | null;
  workspaceRef: WorkspaceRef | null;
  bindingLocked?: boolean;
  activeRunId?: string | null;
  activeRun?: ThreadActiveRun | null;
  lastError?: ThreadLastError | null;
  icon?: string | null;
  color?: string | null;
}
export function latestThread(threads: Thread[]): Thread | undefined {
  return [...threads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}
export function threadMembersOfKind(
  thread: Thread | undefined,
  kind: 'user' | 'agent',
): ThreadMemberRef[] {
  return (thread?.members ?? []).filter((member) => member.actor.kind === kind);
}
export function otherPersonOf(
  thread: Thread | undefined,
  viewerActorId: string | null,
): ThreadMemberRef | null {
  const people = threadMembersOfKind(thread, 'user');
  return people.find((member) => member.actor.id !== viewerActorId) ?? people[0] ?? null;
}
export function viewerMutedIn(thread: Thread | undefined): boolean {
  return (thread?.mutedAt ?? null) !== null;
}
