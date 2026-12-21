import type {
  AcceptedRunResponse as ContractAcceptedRun,
  ThreadSummary as ContractThreadSummary,
  CreateThreadBody,
  ListThreadsResponse,
  MessageQuote,
  ThreadDeleteImpact,
  ThreadPublic,
  ThreadSyncResponse,
  WorkspaceRef,
} from '@harnesys/contracts';
import type {
  SessionEvent,
  ThreadPlanRecord,
  ThreadRecord,
  ThreadSummary,
} from '@harnesys/studio-shared';
import { getActiveOrgId } from './active-org';
import { listThreadsQuery } from './list-threads-query';
import { toStudioSummary } from './thread-summary';

export { toStudioSummary } from './thread-summary';

import { ApiError, apiJson, apiUrl } from './client';
import { authenticatedFetch } from './session';

export interface CreateThreadInput {
  title?: string;
  icon?: string;
  color?: string;
  agentId?: string;
  memberActorIds?: string[];
  kind?: 'chat' | 'group' | 'issue';
  origin?: 'user' | 'automation' | 'eval';
  issueId?: string;
  parentThreadId?: string;
  forkAt?: string;
  policy?: {
    historyMode?: 'full' | 'none' | 'last';
    historyLast?: number;
    historyFromRunId?: string;
  };
}

export function requireOrgId(): string {
  const orgId = getActiveOrgId();
  if (!orgId) {
    throw new ApiError(400, 'No active organization');
  }
  return orgId;
}

export function threadsBase(orgId: string): string {
  return `/api/orgs/${encodeURIComponent(orgId)}/threads`;
}

export function toStudioRecord(record: ThreadPublic): ThreadRecord {
  return {
    ...toStudioSummary(record),
    inheritedEventCount: record.inheritedEventCount,
    events: record.events as SessionEvent[],
  };
}

export function listThreads(
  orgId: string,
  options: { includeArchived?: boolean; includeWorkflows?: boolean } = {},
): Promise<ThreadSummary[]> {
  const resolved = getActiveOrgId() ?? orgId;
  return apiJson<ListThreadsResponse>(`${threadsBase(resolved)}${listThreadsQuery(options)}`).then(
    (res) => res.items.map(toStudioSummary),
  );
}

export function getThreadEvent(id: string, threadSeq: number): Promise<SessionEvent> {
  const orgId = requireOrgId();
  return apiJson<{ event: SessionEvent }>(
    `${threadsBase(orgId)}/${encodeURIComponent(id)}/events/${threadSeq}`,
  ).then((res) => res.event);
}

export function syncThreadEvents(id: string, afterThreadSeq: number): Promise<ThreadSyncResponse> {
  const orgId = requireOrgId();
  return apiJson<ThreadSyncResponse>(
    `${threadsBase(orgId)}/${encodeURIComponent(id)}/sync?afterThreadSeq=${afterThreadSeq}`,
  );
}

export function createThreadRecord(body: CreateThreadInput): Promise<ThreadRecord> {
  const orgId = requireOrgId();
  const payload: CreateThreadBody = {
    ...(body.agentId ? { agentId: body.agentId } : {}),
    ...(body.memberActorIds?.length ? { memberActorIds: body.memberActorIds } : {}),
    ...(body.title ? { title: body.title } : {}),
    ...(body.icon ? { icon: body.icon } : {}),
    ...(body.color ? { color: body.color } : {}),
    ...(body.kind ? { kind: body.kind } : {}),
    ...(body.origin ? { origin: body.origin } : {}),
    ...(body.issueId ? { issueId: body.issueId } : {}),
    ...(body.parentThreadId ? { parentThreadId: body.parentThreadId } : {}),
    ...(body.forkAt ? { forkAt: body.forkAt } : {}),
    ...(body.policy ? { policy: body.policy } : {}),
  };
  return apiJson<ThreadPublic>(threadsBase(orgId), {
    method: 'POST',
    body: JSON.stringify(payload),
  }).then(toStudioRecord);
}

export function createDirectThread(actorId: string, title?: string): Promise<ThreadRecord> {
  const orgId = requireOrgId();
  return apiJson<ThreadPublic>(`${threadsBase(orgId)}/dm`, {
    method: 'POST',
    body: JSON.stringify({ actorId, ...(title ? { title } : {}) }),
  }).then(toStudioRecord);
}

export interface SendThreadRunOptions {
  id: string;
  text: string;
  quote?: MessageQuote;
  attachmentIds?: string[];
  mode?: string;
  skills?: string[];
  clientEventId?: string;
  workspaceRef?: WorkspaceRef;
  mentionedActorIds?: string[];
}

export function sendThreadRun(options: SendThreadRunOptions): Promise<ContractAcceptedRun> {
  const orgId = requireOrgId();
  const {
    id,
    text,
    quote,
    mode,
    skills,
    clientEventId,
    attachmentIds,
    workspaceRef,
    mentionedActorIds,
  } = options;
  return apiJson<ContractAcceptedRun>(`${threadsBase(orgId)}/${encodeURIComponent(id)}/runs`, {
    method: 'POST',
    body: JSON.stringify({
      text,
      ...(quote ? { quote } : {}),
      mode,
      clientEventId,
      ...(skills?.length ? { skills } : {}),
      ...(attachmentIds?.length ? { attachmentIds } : {}),
      ...(workspaceRef ? { workspaceRef } : {}),
      ...(mentionedActorIds?.length ? { mentionedActorIds } : {}),
    }),
  }).then((accepted) =>
    accepted.status === 'stored'
      ? {
          status: 'stored',
          reason: accepted.reason,
          threadId: accepted.threadId,
          threadSeq: accepted.threadSeq,
        }
      : {
          status: accepted.status,
          runId: accepted.runId,
          threadId: accepted.threadId,
          ...(accepted.waitingForProfileId
            ? { waitingForProfileId: accepted.waitingForProfileId }
            : {}),
        },
  );
}
export function getThreadPlan(threadId: string): Promise<ThreadPlanRecord | null> {
  const orgId = requireOrgId();
  return apiJson<ThreadPlanRecord | null>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/plan`,
  );
}

export function deleteThreadPlan(threadId: string): Promise<void> {
  const orgId = requireOrgId();
  return apiJson<void>(`${threadsBase(orgId)}/${encodeURIComponent(threadId)}/plan`, {
    method: 'DELETE',
  });
}

export interface RespondRunOptions {
  clientEventId?: string;
}

export function respondToRun(
  threadId: string,
  runId: string,
  body: { askId: string; payload: unknown; clientEventId?: string },
): Promise<void> {
  const orgId = requireOrgId();
  return apiJson<void>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/runs/${encodeURIComponent(runId)}/respond`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

export function rejectRun(
  threadId: string,
  runId: string,
  body: { askId: string; note?: string; clientEventId?: string },
): Promise<void> {
  const orgId = requireOrgId();
  return apiJson<void>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/runs/${encodeURIComponent(runId)}/reject`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    },
  );
}

export interface RetryRunResponse {
  runId: string;
}

export function retryRun(threadId: string, runId: string): Promise<RetryRunResponse> {
  const orgId = requireOrgId();
  return apiJson<RetryRunResponse>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/runs/${encodeURIComponent(runId)}/retry`,
    { method: 'POST' },
  );
}

export async function compactThreadStream(id: string, signal?: AbortSignal): Promise<Response> {
  const url = apiUrl(`/api/threads/${id}/compact`);
  const headers = new Headers({ Accept: 'text/event-stream' });
  const orgId = getActiveOrgId();
  if (orgId) {
    headers.set('X-Org-Id', orgId);
  }
  const response = await authenticatedFetch(url, { method: 'POST', headers, signal });
  if (!response.ok) {
    let message = response.statusText || 'Compact failed';
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) {
        message = body.error;
      }
    } catch {}
    throw new ApiError(response.status, message);
  }
  return response;
}

export async function getRunEventsStream(
  threadId: string,
  runId: string,
  fromSeq?: number,
  signal?: AbortSignal,
): Promise<Response> {
  const orgId = requireOrgId();
  const qs = fromSeq != null ? `?fromSeq=${fromSeq}` : '';
  const url = apiUrl(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/runs/${encodeURIComponent(runId)}/events${qs}`,
  );
  const headers = new Headers({ Accept: 'text/event-stream' });
  headers.set('X-Org-Id', orgId);
  const response = await authenticatedFetch(url, { method: 'GET', headers, signal });
  if (!response.ok) {
    let message = response.statusText || 'Stream connection failed';
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) {
        message = body.error;
      }
    } catch {}
    throw new ApiError(response.status, message);
  }
  return response;
}

export function cancelRun(threadId: string, runId: string): Promise<void> {
  const orgId = requireOrgId();
  return apiJson<void>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/runs/${encodeURIComponent(runId)}/cancel`,
    { method: 'POST' },
  );
}

export function markThreadRead(id: string): Promise<ThreadSummary> {
  const orgId = requireOrgId();
  return apiJson<ContractThreadSummary>(`${threadsBase(orgId)}/${encodeURIComponent(id)}/read`, {
    method: 'POST',
  }).then(toStudioSummary);
}

export interface ThreadWorkspacePath {
  path: string | null;
}

export function getThreadWorkspacePath(
  orgId: string,
  threadId: string,
  hostId?: string,
): Promise<ThreadWorkspacePath> {
  const qs = hostId ? `?hostId=${encodeURIComponent(hostId)}` : '';
  return apiJson<ThreadWorkspacePath>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/workspace-path${qs}`,
  );
}
export interface UpdateThreadBindingInput {
  runProfileId?: string | null;
  workspaceRef?: WorkspaceRef | null;
}

export function updateThreadBinding(
  threadId: string,
  body: UpdateThreadBindingInput,
): Promise<ThreadSummary> {
  const orgId = requireOrgId();
  return apiJson<ContractThreadSummary>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/binding`,
    { method: 'PATCH', body: JSON.stringify(body) },
  ).then(toStudioSummary);
}

export function updateThreadIssue(
  threadId: string,
  issueId: string | null,
): Promise<ThreadSummary> {
  const orgId = requireOrgId();
  return apiJson<ContractThreadSummary>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/issue`,
    { method: 'PATCH', body: JSON.stringify({ issueId }) },
  ).then(toStudioSummary);
}

export function deleteThreadRecord(id: string): Promise<void> {
  const orgId = requireOrgId();
  return apiJson<void>(`${threadsBase(orgId)}/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function threadDeleteImpact(id: string): Promise<ThreadDeleteImpact> {
  const orgId = requireOrgId();
  return apiJson<ThreadDeleteImpact>(
    `${threadsBase(orgId)}/${encodeURIComponent(id)}/delete-impact`,
  );
}
