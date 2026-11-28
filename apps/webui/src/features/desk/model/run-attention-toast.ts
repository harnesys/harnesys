import type { EventsWatchApprovalRecord } from '@harnesys/studio-shared';
import { useThreadStore } from '@/entities/thread';
import { useIdeStore } from '@/features/ide/model/ide.store';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';
import { useDeskStore } from './desk.store';

export interface RunToastNav {
  isViewing: (threadId: string) => boolean;
  openThread: (threadId: string) => void;
  openInbox: () => void;
}

export function createRunToastNav(orgId: string, navigate: (to: string) => void): RunToastNav {
  return {
    isViewing: (threadId) =>
      document.visibilityState === 'visible' &&
      useDeskStore.getState().focusedThreadId === threadId,
    openThread: (threadId) => {
      const thread = useThreadStore.getState().byId(threadId);
      if (!thread) {
        void navigate(studioPath.inbox(orgId));
        return;
      }
      const projectId = thread.orgId ?? orgId;
      useIdeStore.getState().openThread(projectId, thread.agentId, threadId);
      useDeskStore.getState().setFocusedThreadId(threadId);
      void navigate(studioPath.thread(orgId, projectId, threadId));
    },
    openInbox: () => {
      void navigate(studioPath.inbox(orgId));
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
  if (nav.isViewing(threadId)) {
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
  if (nav.isViewing(threadId)) {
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
  if (nav.isViewing(threadId)) {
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
  const threadId = approval.threadId;
  if (threadId && nav.isViewing(threadId)) {
    return;
  }
  if (threadId && !shouldToast(`await:${threadId}:${approval.runId}`)) {
    return;
  }
  const open = () => (threadId ? nav.openThread(threadId) : nav.openInbox());
  toast.add({
    title: 'Approval needed',
    description: approval.question || (threadId ? threadLabel(threadId) : undefined),
    type: 'warning',
    timeout: TOAST_DEDUPE_WINDOW_MS,
    actionProps: { children: threadId ? 'Open' : 'Open inbox', onClick: open },
    data: { onClick: open },
  });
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
