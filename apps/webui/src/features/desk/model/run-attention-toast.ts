import type { NotificationKind, NotificationRecord } from '@harnesys/contracts';
import { isRunScopedApprovalKind } from '@harnesys/contracts';
import type { EventsWatchApprovalRecord } from '@harnesys/studio-shared';
import { useThreadStore } from '@/entities/thread';
import { openApprovalDialog, openNotificationDialog } from '@/features/manage-inbox';
import {
  openIssueSubject,
  openThreadSubject,
  openWorkflowRunSubject,
} from '@/features/manage-inbox/model/inbox-subjects';
import { toast } from '@/shared/ui/toast';
import { useDeskStore } from './desk.store';

export interface RunToastNav {
  isViewing: (threadId: string) => boolean;
  isThreadMuted: (threadId: string) => boolean;
  openThread: (threadId: string) => void;
  openIssue: (issueId: string) => void;
  openApproval: (approvalId: string) => void;
  openWorkflowRun: (
    notification: Pick<NotificationRecord, 'sourceKind' | 'sourceId' | 'fields'>,
  ) => void;
  openNotification: (notification: NotificationRecord) => void;
}

export function createRunToastNav(orgId: string, navigate: (to: string) => void): RunToastNav {
  const go = (to: string) => {
    void navigate(to);
  };
  return {
    isViewing: (threadId) =>
      document.visibilityState === 'visible' &&
      useDeskStore.getState().focusedThreadId === threadId,
    isThreadMuted: (threadId) => useThreadStore.getState().isMuted(threadId),
    openThread: (threadId) => {
      openThreadSubject(orgId, threadId, go);
    },
    openIssue: (issueId) => {
      openIssueSubject(orgId, issueId, go);
    },
    openApproval: (approvalId) => {
      openApprovalDialog(approvalId);
    },
    openWorkflowRun: (notification) => {
      openWorkflowRunSubject(orgId, notification, go);
    },
    openNotification: (notification) => {
      openNotificationDialog(notification);
    },
  };
}

const TOAST_DEDUPE_WINDOW_MS = 10_000;
const TOAST_KEYS_MAX = 100;
const lastToastByKey = new Map<string, number>();

export function toastRunFinished(
  threadId: string,
  runId: string,
  status: 'completed' | 'cancelled',
  nav: RunToastNav,
): void {
  if (nav.isViewing(threadId) || nav.isThreadMuted(threadId)) {
    return;
  }
  if (!shouldToast(`finished:${threadId}:${runId}`)) {
    return;
  }
  const title = status === 'completed' ? 'Run finished' : 'Run cancelled';
  const open = () => nav.openThread(threadId);
  toast.add({
    title,
    description: threadLabel(threadId),
    type: status === 'completed' ? 'success' : 'info',
    actionProps: { children: 'Open', onClick: open },
    data: { onClick: open },
  });
}

export function toastRunFailed(
  threadId: string,
  runId: string,
  message: string,
  nav: RunToastNav,
): void {
  if (nav.isViewing(threadId) || nav.isThreadMuted(threadId)) {
    return;
  }
  if (!shouldToast(`failed:${threadId}:${runId}`)) {
    return;
  }
  const open = () => nav.openThread(threadId);
  toast.add({
    title: 'Run failed',
    description: message || threadLabel(threadId),
    type: 'error',
    timeout: TOAST_DEDUPE_WINDOW_MS,
    actionProps: { children: 'Open', onClick: open },
    data: { onClick: open },
  });
}

export function toastRunWaiting(threadId: string, runId: string, nav: RunToastNav): void {
  if (nav.isViewing(threadId) || nav.isThreadMuted(threadId)) {
    return;
  }
  if (!shouldToast(`await:${threadId}:${runId}`)) {
    return;
  }
  const open = () => nav.openThread(threadId);
  toast.add({
    title: 'Waiting for your input',
    description: threadLabel(threadId),
    type: 'warning',
    timeout: TOAST_DEDUPE_WINDOW_MS,
    actionProps: { children: 'Open', onClick: open },
    data: { onClick: open },
  });
}

export function toastApprovalRequested(
  approval: EventsWatchApprovalRecord,
  nav: RunToastNav,
): void {
  const surfaceThreadId = approvalToastThreadId(approval);
  if (
    surfaceThreadId !== null &&
    (nav.isViewing(surfaceThreadId) || nav.isThreadMuted(surfaceThreadId))
  ) {
    return;
  }
  if (surfaceThreadId !== null && !shouldToast(`await:${surfaceThreadId}:${approval.runId}`)) {
    return;
  }
  const open = () =>
    surfaceThreadId !== null ? nav.openThread(surfaceThreadId) : nav.openApproval(approval.id);
  toast.add({
    title: 'Approval needed',
    description:
      approval.question || (surfaceThreadId !== null ? threadLabel(surfaceThreadId) : undefined),
    type: 'warning',
    timeout: TOAST_DEDUPE_WINDOW_MS,
    actionProps: {
      children: surfaceThreadId !== null ? 'Open' : 'Review approval',
      onClick: open,
    },
    data: { onClick: open },
  });
}

export function approvalToastThreadId(approval: EventsWatchApprovalRecord): string | null {
  if (approval.threadId === null) {
    return null;
  }
  if (approval.kind === 'agent_change') {
    return approval.threadId;
  }
  return isRunScopedApprovalKind(approval.kind) ? approval.threadId : null;
}

interface NotificationToastCopy {
  title: string;
  type: 'info' | 'warning';
}

const NOTIFICATION_TOAST_COPY: Partial<Record<NotificationKind, NotificationToastCopy>> = {
  assignment: { title: 'Assigned to you', type: 'info' },
  mention: { title: 'You were mentioned', type: 'info' },
  escalation: { title: 'Escalation alert', type: 'warning' },
  agent: { title: 'Agent run needs attention', type: 'warning' },
  workflow: { title: 'Workflow update', type: 'info' },
  skill_update: { title: 'Skill update needs approval', type: 'info' },
};

export function toastNotification(notification: NotificationRecord, nav: RunToastNav): void {
  const copy = NOTIFICATION_TOAST_COPY[notification.kind];
  if (!copy) {
    return;
  }
  if (
    notification.sourceKind === 'thread' &&
    notification.sourceId !== null &&
    notification.kind !== 'mention' &&
    nav.isThreadMuted(notification.sourceId)
  ) {
    return;
  }
  if (!shouldToast(`notification:${notification.id}`)) {
    return;
  }
  const open = notificationOpen(notification, nav);
  toast.add({
    title: copy.title,
    description: notification.title,
    type: copy.type,
    timeout: TOAST_DEDUPE_WINDOW_MS,
    actionProps: { children: 'Open', onClick: open },
    data: { onClick: open },
  });
}

function notificationOpen(notification: NotificationRecord, nav: RunToastNav): () => void {
  const sourceId = notification.sourceId;
  if (sourceId === null) {
    return () => nav.openNotification(notification);
  }
  if (notification.sourceKind === 'issue') {
    return () => nav.openIssue(sourceId);
  }
  if (notification.sourceKind === 'thread') {
    return () => nav.openThread(sourceId);
  }
  if (notification.sourceKind === 'workflow_run') {
    return () => nav.openWorkflowRun(notification);
  }
  if (notification.sourceKind === 'feed') {
    return () => nav.openNotification(notification);
  }
  return () => nav.openNotification(notification);
}

function threadLabel(threadId: string): string | undefined {
  return useThreadStore.getState().byId(threadId)?.title;
}

function shouldToast(key: string): boolean {
  const now = Date.now();
  const last = lastToastByKey.get(key);
  if (last !== undefined && now - last < TOAST_DEDUPE_WINDOW_MS) {
    return false;
  }
  lastToastByKey.set(key, now);
  if (lastToastByKey.size > TOAST_KEYS_MAX) {
    for (const [mapKey, at] of lastToastByKey) {
      if (now - at >= TOAST_DEDUPE_WINDOW_MS) {
        lastToastByKey.delete(mapKey);
      }
    }
  }
  return true;
}
