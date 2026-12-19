import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { toClientAgentFromPublic, useAgentStore } from '@/entities/agent';
import { isThreadOpen, useSessionStore } from '@/entities/session';
import { toClientThread, useThreadStore } from '@/entities/thread';
import { syncRunStateFromThread } from '@/features/send-message/model/sync-run-state';
import {
  dispatchThreadEvents,
  resyncThreadEvents,
} from '@/features/send-message/model/thread-events';
import { appMetaQuery } from '@/shared/api';
import { watchDeskEvents, watchThreadEvents, watchThreadLogChanged } from '@/shared/api/events';
import { rememberSelfNode } from '@/shared/api/fleet';
import { applyDeskEvent } from './apply-desk-event';
import { deskAgentsQuery, deskThreadsQuery } from './desk-queries';
import { refreshThread } from './refresh-thread';
import { useThreadViewerSync } from './use-thread-viewer-sync';

/**
 * Lightweight org-scoped synchronization for detached assistant windows.
 * It hydrates agents/threads for one organization and keeps the visible chat
 * live without taking ownership of global notifications, badges or toasts.
 */
export function useAssistantWindowSync(orgId: string): boolean {
  const queryClient = useQueryClient();
  const agentsQuery = useQuery(deskAgentsQuery(orgId));
  const threadsQuery = useQuery(deskThreadsQuery(orgId));
  const metaQuery = useQuery(appMetaQuery(orgId));

  useEffect(() => {
    const nodeId = metaQuery.data?.nodeId;
    if (nodeId) {
      rememberSelfNode(nodeId);
    }
  }, [metaQuery.data?.nodeId]);

  useEffect(() => {
    if (!agentsQuery.data) {
      return;
    }
    useAgentStore
      .getState()
      .replaceOrg(
        orgId,
        agentsQuery.data.items
          .filter((item) => item.status !== 'archived')
          .map(toClientAgentFromPublic),
      );
  }, [orgId, agentsQuery.data]);

  useEffect(() => {
    if (!threadsQuery.data) {
      return;
    }
    const store = useThreadStore.getState();
    store.replaceOrg(orgId, threadsQuery.data.map(toClientThread));
    for (const thread of threadsQuery.data) {
      syncRunStateFromThread(thread.id, thread.activeRun ?? null);
    }
  }, [orgId, threadsQuery.data]);

  useThreadViewerSync(orgId);

  useEffect(
    () =>
      watchDeskEvents(orgId, (event) => {
        switch (event.type) {
          case 'agent':
          case 'agent-deleted':
          case 'thread':
          case 'thread-deleted':
          case 'plan':
          case 'plan-deleted':
            applyDeskEvent(event, { orgId, navigate: () => undefined, queryClient });
            break;
          default:
            break;
        }
      }),
    [orgId, queryClient],
  );

  useEffect(
    () =>
      watchThreadEvents(orgId, (frame) => dispatchThreadEvents(frame, { quiet: true }), {
        onOpen: () => {
          void resyncThreadEvents(orgId);
        },
      }),
    [orgId],
  );

  useEffect(
    () =>
      watchThreadLogChanged(orgId, (frame) => {
        useSessionStore.getState().applyDeletions(frame.threadId, frame.deletions);
        const session = useSessionStore.getState();
        if (session.history[frame.threadId] === undefined || !isThreadOpen(frame.threadId)) {
          return;
        }
        session.setHistoryCursor(frame.threadId, frame.serverMax);
        void refreshThread(frame.threadId);
      }),
    [orgId],
  );

  const agentsSettled = agentsQuery.isSuccess || agentsQuery.isError;
  const threadsSettled = threadsQuery.isSuccess || threadsQuery.isError;
  return agentsSettled && threadsSettled;
}
