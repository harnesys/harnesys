import type {
  ThreadSummary as ContractThreadSummary,
  DeleteThreadEventResponse,
  UndoCompactResponse,
} from '@harnesys/contracts';
import type { ThreadSummary } from '@harnesys/studio-shared';
import { apiJson } from './client';
import { requireOrgId, threadsBase, toStudioSummary } from './threads';

export function deleteThreadUserEvent(
  threadId: string,
  threadSeq: number,
): Promise<DeleteThreadEventResponse> {
  const orgId = requireOrgId();
  return apiJson<DeleteThreadEventResponse>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/events/${encodeURIComponent(String(threadSeq))}`,
    { method: 'DELETE' },
  );
}

export function stopDelegateThread(threadId: string, delegateThreadId: string): Promise<void> {
  const orgId = requireOrgId();
  return apiJson<void>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/delegates/${encodeURIComponent(delegateThreadId)}/stop`,
    { method: 'POST' },
  );
}

export function undoThreadCompact(threadId: string): Promise<UndoCompactResponse> {
  return apiJson<UndoCompactResponse>(`/api/threads/${encodeURIComponent(threadId)}/compact/undo`, {
    method: 'POST',
  });
}

export function setThreadArchived(threadId: string, archived: boolean): Promise<ThreadSummary> {
  const orgId = requireOrgId();
  const action = archived ? 'archive' : 'unarchive';
  return apiJson<ContractThreadSummary>(
    `${threadsBase(orgId)}/${encodeURIComponent(threadId)}/${action}`,
    { method: 'PATCH' },
  ).then(toStudioSummary);
}
