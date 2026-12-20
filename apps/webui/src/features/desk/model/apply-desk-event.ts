import type { ThreadSummary as ContractThreadSummary, ThreadBroadcast } from '@harnesys/contracts';
import type { DeskEvent, ThreadSummary } from '@harnesys/studio-shared';
import type { QueryClient } from '@tanstack/react-query';
import { toClientAgentFromPublic, useAgentStore } from '@/entities/agent';
import { toClientDepartment, useDepartmentStore } from '@/entities/department';
import { useIssueBoardStore, useIssueLabelStore, useIssueStore } from '@/entities/issue';
import { usePlanStore } from '@/entities/plan';
import { isThreadOpen, useSessionStore } from '@/entities/session';
import { toClientThread, useThreadStore } from '@/entities/thread';
import { useIssueDrawerStore } from '@/features/manage-issues/model/issue-drawer.store';
import { useThreadQueueStore } from '@/features/message-queue';
import { syncRunStateFromThread } from '@/features/send-message/model/sync-run-state';
import { getActiveOrgId } from '@/shared/api/active-org';
import { toStudioSummary } from '@/shared/api/thread-summary';
import { studioPath } from '@/shared/config/routes';
import { playNotifySound } from '@/shared/lib/notification-sound';
import { toast } from '@/shared/ui/toast';
import { useAgentsDisplayStore } from './agents-display.store';
import { useDeskStore } from './desk.store';
import { refreshThread } from './refresh-thread';

export interface DeskEventNavigation {
  orgId: string;
  navigate: (to: string) => void;
  queryClient?: QueryClient;
}

function broadcastSummary(
  thread: ThreadBroadcast,
  existing: { unread?: boolean; lastSeenAt?: string | null; mutedAt?: string | null } | undefined,
): ContractThreadSummary {
  return {
    ...thread,
    unread: existing?.unread ?? false,
    lastSeenAt: existing?.lastSeenAt ?? null,
    mutedAt: existing?.mutedAt ?? null,
  };
}

function patchDeskThreads(queryClient: QueryClient | undefined, thread: ThreadSummary): void {
  if (!queryClient || thread.projectId !== getActiveOrgId()) {
    return;
  }
  queryClient.setQueriesData<ThreadSummary[]>({ queryKey: ['desk', 'threads'] }, (items) => {
    if (!items) {
      return items;
    }
    return items.some((item) => item.id === thread.id)
      ? items.map((item) => (item.id === thread.id ? thread : item))
      : [...items, thread];
  });
}

function removeDeskThread(
  queryClient: QueryClient | undefined,
  orgId: string,
  threadId: string,
): void {
  if (!queryClient || orgId !== getActiveOrgId()) {
    return;
  }
  queryClient.setQueriesData<ThreadSummary[]>({ queryKey: ['desk', 'threads'] }, (items) =>
    items ? items.filter((item) => item.id !== threadId) : items,
  );
}

export function applyDeskEvent(event: DeskEvent, nav?: DeskEventNavigation): void {
  switch (event.type) {
    case 'agent': {
      useAgentStore.getState().upsert(toClientAgentFromPublic(event.agent));
      return;
    }
    case 'agent-deleted': {
      dropAgent(event.id);
      return;
    }
    case 'department': {
      useDepartmentStore.getState().upsert(toClientDepartment(event.department));
      return;
    }
    case 'department-deleted': {
      useDepartmentStore.getState().remove(event.id);
      return;
    }
    case 'thread': {
      if (event.thread.kind === 'workflow') {
        return;
      }
      const existing = useThreadStore.getState().byId(event.thread.id);
      const summary = broadcastSummary(event.thread, existing);
      const studio = {
        ...toStudioSummary(summary),
        inheritedEventCount: existing?.inheritedEventCount ?? 0,
      };
      useThreadStore.getState().upsert(toClientThread(studio));
      syncRunStateFromThread(event.thread.id, studio.activeRun ?? null);
      patchDeskThreads(nav?.queryClient, studio);
      if (
        isThreadOpen(event.thread.id) &&
        useSessionStore.getState().history[event.thread.id] !== undefined
      ) {
        void refreshThread(event.thread.id);
      }
      if (useThreadQueueStore.getState().items[event.thread.id]?.length) {
        void useThreadQueueStore.getState().refresh(event.thread.id);
      }
      return;
    }
    case 'thread-deleted': {
      dropThread(event.threadId, nav?.queryClient, nav?.orgId ?? '');
      return;
    }
    case 'plan': {
      usePlanStore.getState().upsert(event.plan);
      return;
    }
    case 'plan-deleted': {
      usePlanStore.getState().removeForThread(event.threadId);
      return;
    }
    case 'issue': {
      useIssueStore.getState().upsert(event.issue);
      if (event.change === 'comment' || event.change === 'attachment') {
        useIssueStore.getState().bumpDetail(event.issue.id);
      }
      return;
    }
    case 'issue-deleted': {
      useIssueStore.getState().remove(event.issueId);
      dropIssueThreads(event.issueId);
      return;
    }
    case 'issue-board': {
      useIssueBoardStore.getState().upsert(event.board);
      return;
    }
    case 'issue-board-deleted': {
      useIssueBoardStore.getState().remove(event.boardId);
      return;
    }
    case 'issue-label': {
      useIssueLabelStore.getState().upsert(event.label);
      return;
    }
    case 'issue-label-deleted': {
      useIssueLabelStore.getState().remove(event.labelId);
      return;
    }
    case 'run-finish': {
      return;
    }
    case 'issue-rule-notification': {
      playNotifySound({ kind: 'board-rule-raised', issueId: event.issueId, text: event.text });
      const issue = useIssueStore.getState().byId(event.issueId);
      const open = () => {
        if (nav) {
          nav.navigate(studioPath.board(nav.orgId, event.boardId));
          useIssueDrawerStore.getState().openIssue(event.issueId);
        }
      };
      toast.add({
        title: issue?.title ?? 'Board rule',
        description: event.text,
        ...(nav
          ? {
              actionProps: { children: 'Open', onClick: open },
              data: { onClick: open },
            }
          : {}),
      });
      return;
    }
    case 'terminal': {
      return;
    }
    default: {
      const _exhaustive: never = event;
      void _exhaustive;
      return;
    }
  }
}
function dropThread(threadId: string, queryClient: QueryClient | undefined, orgId: string): void {
  useSessionStore.getState().removeForThreads([threadId]);
  usePlanStore.getState().removeForThread(threadId);
  useThreadQueueStore.getState().clear(threadId);
  useThreadStore.getState().remove(threadId);
  const desk = useDeskStore.getState();
  if (desk.focusedThreadId === threadId) {
    desk.setFocusedThreadId(null);
  }
  removeDeskThread(queryClient, orgId, threadId);
}

function dropAgent(agentId: string): void {
  const threadIds = useThreadStore
    .getState()
    .items.filter((item) => item.kind !== 'group' && item.agentId === agentId)
    .map((item) => item.id);
  useSessionStore.getState().removeForThreads(threadIds);
  for (const threadId of threadIds) {
    usePlanStore.getState().removeForThread(threadId);
    useThreadStore.getState().remove(threadId);
  }
  useAgentStore.getState().remove(agentId);
  const desk = useDeskStore.getState();
  if (desk.focusedThreadId && threadIds.includes(desk.focusedThreadId)) {
    desk.setFocusedThreadId(null);
  }
  useAgentsDisplayStore.getState().forget(agentId);
}
function dropIssueThreads(issueId: string): void {
  const threadIds = useThreadStore
    .getState()
    .items.filter((item) => item.issueId === issueId)
    .map((item) => item.id);
  if (threadIds.length === 0) {
    return;
  }
  useSessionStore.getState().removeForThreads(threadIds);
  for (const threadId of threadIds) {
    usePlanStore.getState().removeForThread(threadId);
    useThreadStore.getState().remove(threadId);
  }
  const desk = useDeskStore.getState();
  if (desk.focusedThreadId && threadIds.includes(desk.focusedThreadId)) {
    desk.setFocusedThreadId(null);
  }
}
