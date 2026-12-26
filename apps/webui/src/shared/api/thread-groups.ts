import type { ThreadSummary as ContractThreadSummary, ThreadVisibility } from '@harnesys/contracts';
import type { ThreadContextFile, ThreadHistoryMode, ThreadSummary } from '@harnesys/studio-shared';
import { getActiveOrgId } from './active-org';
import { apiJson } from './client';
import { threadsBase, toStudioSummary } from './threads';

export interface UpdateThreadPolicyInput {
  autoReplyAgentId?: string | null;
  mentionGating?: boolean;
  responderMode?: 'auto' | 'mention';
  historyMode?: ThreadHistoryMode;
  historyLast?: number | null;
  historyFromRunId?: string | null;
  historyFromSeq?: number | null;
  contextFiles?: ThreadContextFile[] | null;
  messageFeedback?: boolean;
}

function requireOrgId(): string {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new Error('No active organization');
  }
  return orgId;
}

function threadMutation(
  threadId: string,
  path: string,
  method: 'POST' | 'DELETE' | 'PATCH',
  body?: unknown,
): Promise<ThreadSummary> {
  const orgId = requireOrgId();
  return apiJson<ContractThreadSummary>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}${path}`,
    {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    },
  ).then(toStudioSummary);
}

export function updateThreadPolicy(
  threadId: string,
  input: UpdateThreadPolicyInput,
): Promise<ThreadSummary> {
  return threadMutation(threadId, '/policy', 'PATCH', input);
}

export interface UpdateThreadMetaInput {
  title?: string;
  icon?: string | null;
  color?: string | null;
  runMode?: string;
}

export function updateThreadMeta(
  threadId: string,
  input: UpdateThreadMetaInput,
): Promise<ThreadSummary> {
  return threadMutation(threadId, '/meta', 'PATCH', input);
}

export type ThreadMemberRole = 'owner' | 'member';

export function addThreadMember(
  threadId: string,
  actorId: string,
  role?: ThreadMemberRole,
): Promise<ThreadSummary> {
  return threadMutation(threadId, '/members', 'POST', {
    actorId,
    ...(role ? { role } : {}),
  });
}

export function removeThreadMember(threadId: string, actorId: string): Promise<ThreadSummary> {
  return threadMutation(threadId, `/members/${encodeURIComponent(actorId)}`, 'DELETE');
}

export function updateThreadMember(
  threadId: string,
  actorId: string,
  role: ThreadMemberRole,
): Promise<ThreadSummary> {
  return threadMutation(threadId, `/members/${encodeURIComponent(actorId)}`, 'PATCH', { role });
}

export function leaveThread(threadId: string): Promise<ThreadSummary> {
  return threadMutation(threadId, '/leave', 'POST');
}

export function updateThreadVisibility(
  threadId: string,
  visibility: ThreadVisibility,
): Promise<ThreadSummary> {
  return threadMutation(threadId, '/visibility', 'PATCH', { visibility });
}

export function updateThreadReadState(
  threadId: string,
  input: { read?: boolean; muted?: boolean },
): Promise<ThreadSummary> {
  return threadMutation(threadId, '/read-state', 'PATCH', input);
}

export function addThreadParticipant(threadId: string, userId: string): Promise<ThreadSummary> {
  return threadMutation(threadId, '/participants', 'POST', { userId });
}

export function removeThreadParticipant(
  threadId: string,
  participantId: string,
): Promise<ThreadSummary> {
  return threadMutation(threadId, `/participants/${encodeURIComponent(participantId)}`, 'DELETE');
}
