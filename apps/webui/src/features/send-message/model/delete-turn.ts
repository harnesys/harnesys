import type { DeleteThreadEventResponse } from '@harnesys/contracts';
import { useSessionStore } from '@/entities/session';
import { toClientThread, useThreadStore } from '@/entities/thread';
import { useReplyTargetStore } from '@/features/message-quote';
import { deleteThreadUserEvent, toStudioSummary } from '@/shared/api';

export async function deleteUserMessage(threadId: string, threadSeq: number): Promise<void> {
  useSessionStore.getState().abortRun(threadId);
  const response = await deleteThreadUserEvent(threadId, threadSeq);
  useReplyTargetStore.getState().clear(threadId);
  applyDeleteResponse(threadId, response);
}

export async function deleteErrorEvent(threadId: string, threadSeq: number): Promise<void> {
  const response = await deleteThreadUserEvent(threadId, threadSeq);
  applyDeleteResponse(threadId, response);
}

function applyDeleteResponse(threadId: string, response: DeleteThreadEventResponse): void {
  useThreadStore.getState().upsert(toClientThread(toStudioSummary(response.summary)));
  const session = useSessionStore.getState();
  session.setHistoryCursor(threadId, response.cursor);
  if (response.kind === 'truncated') {
    session.applyDeletions(threadId, [{ from: response.fromThreadSeq, to: 0 }]);
    return;
  }
  session.applyDeletions(threadId, [{ from: response.threadSeq, to: response.threadSeq }]);
}

export function deleteOptimisticUserMessage(threadId: string, clientEventId: string): void {
  useSessionStore.getState().removeEventByClientEventId(threadId, clientEventId);
}
